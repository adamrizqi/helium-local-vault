// Holds a just-submitted credential briefly in session storage so the
// save offer can survive the redirect that usually follows a login.
// The offer expires after two minutes; once the user accepts it, the
// pending credential expires after ten minutes or when the browser closes.
import { isAlreadySaved, matchingEntries } from "./src/autofill.js";
import {
  decryptVault,
  encryptEntries,
  importVaultKey,
} from "./src/crypto.js";
import { hostMatches, isSecureAutofillUrl, normalizeHost } from "./src/host.js";
import {
  OFFER_TTL_MS,
  PENDING_TTL_MS,
  hostsRelated,
  isExpired,
  isOfferFor,
} from "./src/offer.js";

const OFFER_KEY = "offerCredential";
const PENDING_KEY = "pendingCredential";
const STORAGE_KEY = "heliumLocalVault";
const AUTO_UNLOCK_KEY = "autoUnlockKey";

// With auto-unlock on, the derived key lives in this browser profile
// (opt-in, off by default), so the background worker can open the vault
// without the master password and offer accounts on login pages.
async function loadUnlocked() {
  const stored = await chrome.storage.local.get([STORAGE_KEY, AUTO_UNLOCK_KEY]);
  const vault = stored[STORAGE_KEY];
  const encodedKey = stored[AUTO_UNLOCK_KEY];
  if (!vault || !encodedKey) return null;
  try {
    const key = await importVaultKey(encodedKey);
    const { salt, entries } = await decryptVault(key, vault);
    return { key, salt, entries, vault };
  } catch {
    return null;
  }
}

function senderHost(sender) {
  try {
    return new URL(sender.url).hostname;
  } catch {
    return "";
  }
}

async function loadOffer() {
  const stored = await chrome.storage.session.get(OFFER_KEY);
  const offer = stored[OFFER_KEY] || null;
  if (offer && isExpired(offer)) {
    await chrome.storage.session.remove(OFFER_KEY);
    return null;
  }
  return offer;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  const hostname = senderHost(sender);

  (async () => {
    if (message?.type === "offer-credential") {
      const credential = message.credential;
      if (
        typeof tabId !== "number" ||
        !credential ||
        typeof credential.site !== "string" ||
        typeof credential.password !== "string" ||
        !credential.password ||
        hostname !== credential.site
      ) {
        sendResponse({ ok: false });
        return;
      }
      const unlocked = await loadUnlocked();
      if (unlocked && isAlreadySaved(unlocked.entries, credential)) {
        sendResponse({ ok: false, alreadySaved: true });
        return;
      }
      await chrome.storage.session.set({
        [OFFER_KEY]: {
          site: credential.site,
          username: String(credential.username || ""),
          password: credential.password,
          tabId,
          expiresAt: Date.now() + OFFER_TTL_MS,
        },
      });
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "get-offer") {
      const offer = await loadOffer();
      if (!isOfferFor(offer, { tabId, hostname })) {
        sendResponse({ ok: false });
        return;
      }
      // The page only needs enough to label the banner, never the password.
      sendResponse({
        ok: true,
        credential: { site: offer.site, username: offer.username },
      });
      return;
    }

    if (message?.type === "accept-offer") {
      const offer = await loadOffer();
      if (!isOfferFor(offer, { tabId, hostname })) {
        sendResponse({ ok: false });
        return;
      }
      const unlocked = await loadUnlocked();
      if (unlocked) {
        const existing = unlocked.entries.find(
          (entry) =>
            normalizeHost(entry.site) === normalizeHost(offer.site) &&
            entry.username === offer.username,
        );
        if (existing) {
          existing.password = offer.password;
        } else {
          unlocked.entries.push({
            id: crypto.randomUUID(),
            site: normalizeHost(offer.site),
            username: offer.username,
            password: offer.password,
            notes: "",
            createdAt: new Date().toISOString(),
          });
        }
        const vault = await encryptEntries(
          unlocked.key,
          unlocked.salt,
          unlocked.entries,
          unlocked.vault.kdf.iterations,
        );
        await chrome.storage.local.set({ [STORAGE_KEY]: vault });
        await chrome.storage.session.remove(OFFER_KEY);
        sendResponse({ ok: true, saved: true, updated: Boolean(existing) });
        return;
      }
      await chrome.storage.session.set({
        [PENDING_KEY]: {
          site: offer.site,
          username: offer.username,
          password: offer.password,
          expiresAt: Date.now() + PENDING_TTL_MS,
        },
      });
      await chrome.storage.session.remove(OFFER_KEY);
      await chrome.action.setBadgeText({ text: "1" });
      await chrome.action.setBadgeBackgroundColor({ color: "#111114" });
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "get-autofill") {
      if (!isSecureAutofillUrl(sender.url)) {
        sendResponse({ ok: false, accounts: [] });
        return;
      }
      const unlocked = await loadUnlocked();
      if (!unlocked || !hostname) {
        sendResponse({ ok: false, accounts: [] });
        return;
      }
      // Usernames only, so the page can label the card. The password is
      // released by fill-account after the user picks an account, and
      // only to a page whose host matches the saved site.
      sendResponse({
        ok: true,
        accounts: matchingEntries(unlocked.entries, hostname).map((entry) => ({
          id: entry.id,
          site: entry.site,
          username: entry.username,
        })),
      });
      return;
    }

    if (message?.type === "fill-account") {
      if (!isSecureAutofillUrl(sender.url)) {
        sendResponse({ ok: false });
        return;
      }
      const unlocked = await loadUnlocked();
      const entry = unlocked?.entries.find((item) => item.id === message.id);
      if (!entry || !hostMatches(entry.site, `https://${hostname}`)) {
        sendResponse({ ok: false });
        return;
      }
      sendResponse({
        ok: true,
        username: entry.username,
        password: entry.password,
      });
      return;
    }

    if (message?.type === "discard-offer") {
      const offer = await loadOffer();
      if (offer && offer.tabId === tabId && hostsRelated(offer.site, hostname)) {
        await chrome.storage.session.remove(OFFER_KEY);
      }
      sendResponse({ ok: true });
    }
  })();

  return true;
});
