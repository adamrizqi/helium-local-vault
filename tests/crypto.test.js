import test from "node:test";
import assert from "node:assert/strict";
import {
  createVault,
  decryptVault,
  exportVaultKey,
  generatePassword,
  importVaultKey,
  unlockVault,
  validateVault,
} from "../src/crypto.js";
import { isAlreadySaved, matchingEntries } from "../src/autofill.js";
import { hostMatches, isSecureAutofillUrl, normalizeHost } from "../src/host.js";
import { isExpired, isOfferFor } from "../src/offer.js";

test("vault round-trip keeps entries and hides plaintext", async () => {
  const entries = [
    { id: "1", site: "example.com", username: "adam", password: "rahasia-123" },
  ];
  const { vault } = await createVault("master-password-panjang", entries);
  assert.equal(JSON.stringify(vault).includes("rahasia-123"), false);

  const unlocked = await unlockVault("master-password-panjang", vault);
  assert.deepEqual(unlocked.entries, entries);
});

test("wrong master password cannot unlock the vault", async () => {
  const { vault } = await createVault("master-password-panjang", []);
  await assert.rejects(() => unlockVault("password-yang-salah", vault));
});

test("tampered ciphertext cannot unlock the vault", async () => {
  const { vault } = await createVault("master-password-panjang", []);
  const tampered = { ...vault, ciphertext: `${vault.ciphertext.slice(0, -4)}AAAA` };
  await assert.rejects(() => unlockVault("master-password-panjang", tampered));
});

test("generated passwords have the requested length", () => {
  assert.equal(generatePassword(24).length, 24);
  assert.throws(() => generatePassword(4));
});

test("autofill host matching rejects look-alike domains", () => {
  assert.equal(normalizeHost("https://Example.com/login"), "example.com");
  assert.equal(hostMatches("example.com", "https://example.com/login"), true);
  assert.equal(hostMatches("example.com", "https://accounts.example.com/login"), true);
  assert.equal(hostMatches("example.com", "https://example.com.evil.test/login"), false);
  assert.equal(hostMatches("example.com", "https://evil-example.com/login"), false);
});

test("backup validation rejects absurd KDF iterations before deriving", async () => {
  const { vault } = await createVault("master-password-panjang", []);
  const hostile = structuredClone(vault);
  hostile.kdf.iterations = 999_999_999;
  assert.throws(() => validateVault(hostile));
  await assert.rejects(() => unlockVault("master-password-panjang", hostile));
  const weakened = structuredClone(vault);
  weakened.kdf.iterations = 1;
  assert.throws(() => validateVault(weakened));
});

test("backup validation rejects malformed shapes", async () => {
  const { vault } = await createVault("master-password-panjang", []);
  assert.throws(() => validateVault({ version: 1, ciphertext: "AAAA" }));
  const badIv = structuredClone(vault);
  badIv.cipher.iv = "AAAA";
  assert.throws(() => validateVault(badIv));
  assert.equal(validateVault(vault), vault);
});

test("trailing-dot hosts still match for autofill", () => {
  assert.equal(normalizeHost("example.com."), "example.com");
  assert.equal(hostMatches("example.com", "https://example.com./login"), true);
});

test("save-offer wiring: content script, background worker, pending card", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
  assert.equal(manifest.background.service_worker, "background.js");
  assert.deepEqual(manifest.content_scripts[0].js, ["content.js"]);
  const content = await readFile("content.js", "utf8");
  assert.match(content, /offer-credential/);
  assert.match(content, /get-offer/);
  assert.doesNotMatch(content, /<p>\$\{credential\.username/);
  assert.match(content, /attachShadow\(\{ mode: "closed" \}\)/);
  // Formless (SPA) logins: login-labelled button or Enter in the password
  // field, and banner timers that only expire their own banner.
  assert.match(content, /handleFormlessLogin/);
  assert.match(content, /event\.key === "Enter"/);
  assert.match(content, /bannerHost === host/);
  const background = await readFile("background.js", "utf8");
  assert.match(background, /storage\.session/);
  assert.match(background, /get-autofill/);
  assert.match(background, /fill-account/);
  assert.match(content, /get-autofill/);
  assert.match(content, /fill-account/);
  const popup = await readFile("popup.html", "utf8");
  assert.match(popup, /id="pendingSave"/);
  assert.match(popup, /id="autoUnlockToggle"/);
});

test("save offer only returns to the same tab and a related host before expiry", () => {
  const offer = {
    site: "accounts.example.com",
    tabId: 7,
    expiresAt: 2_000,
  };
  assert.equal(isOfferFor(offer, { tabId: 7, hostname: "example.com", now: 1_000 }), true);
  assert.equal(isOfferFor(offer, { tabId: 8, hostname: "example.com", now: 1_000 }), false);
  assert.equal(isOfferFor(offer, { tabId: 7, hostname: "example.com.evil.test", now: 1_000 }), false);
  assert.equal(isOfferFor(offer, { tabId: 7, hostname: "example.com", now: 2_000 }), false);
  assert.equal(isExpired({ expiresAt: 2_000 }, 1_999), false);
  assert.equal(isExpired({}, 1_000), true);
});

test("auto-unlock key opens the vault without the master password", async () => {
  const entries = [
    { id: "1", site: "tiktok.com", username: "adam", password: "rahasia-123" },
  ];
  const { key, vault } = await createVault("master-password-panjang", entries);
  const restored = await importVaultKey(await exportVaultKey(key));
  const opened = await decryptVault(restored, vault);
  assert.deepEqual(opened.entries, entries);
  await assert.rejects(() => importVaultKey("AAAA"));
});

test("inline autofill only offers accounts for the matching host", () => {
  const entries = [
    { id: "1", site: "tiktok.com", username: "adam", password: "a" },
    { id: "2", site: "google.com", username: "adam", password: "b" },
  ];
  assert.deepEqual(
    matchingEntries(entries, "www.tiktok.com").map((entry) => entry.id),
    ["1"],
  );
  assert.deepEqual(matchingEntries(entries, "tiktok.com.evil.test"), []);
  assert.equal(
    isAlreadySaved(entries, { site: "tiktok.com", username: "adam", password: "a" }),
    true,
  );
  assert.equal(
    isAlreadySaved(entries, { site: "tiktok.com", username: "adam", password: "baru" }),
    false,
  );
});

test("inline autofill never releases a password on plain HTTP", () => {
  assert.equal(isSecureAutofillUrl("https://www.tiktok.com/login"), true);
  assert.equal(isSecureAutofillUrl("http://www.tiktok.com/login"), false);
  assert.equal(isSecureAutofillUrl("http://localhost:3000/login"), true);
  assert.equal(isSecureAutofillUrl("http://127.0.0.1:8080/login"), true);
  assert.equal(isSecureAutofillUrl("bukan-url"), false);
});

test("a bare public suffix never matches as a saved host", () => {
  assert.equal(hostMatches("com", "https://example.com/login"), false);
  assert.equal(hostMatches("co", "https://example.co/login"), false);
  assert.equal(hostMatches("localhost", "http://localhost:3000/login"), true);
});

test("locking the vault also removes the auto-unlock key", async () => {
  const { readFile } = await import("node:fs/promises");
  const popup = await readFile("popup.js", "utf8");
  const lockHandler = popup.slice(popup.indexOf('$("lockButton")'));
  assert.match(lockHandler, /storage\.local\.remove\(AUTO_UNLOCK_KEY\)/);
  const background = await readFile("background.js", "utf8");
  assert.match(background, /isSecureAutofillUrl\(sender\.url\)/);
});
