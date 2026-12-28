// Holds a just-submitted credential briefly in session storage so the
// save offer can survive the redirect that usually follows a login.
// The offer expires after two minutes; once the user accepts it, the
// pending credential expires after ten minutes or when the browser closes.
import {
  OFFER_TTL_MS,
  PENDING_TTL_MS,
  hostsRelated,
  isExpired,
  isOfferFor,
} from "./src/offer.js";

const OFFER_KEY = "offerCredential";
const PENDING_KEY = "pendingCredential";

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
