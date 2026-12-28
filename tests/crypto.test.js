import test from "node:test";
import assert from "node:assert/strict";
import { createVault, generatePassword, unlockVault, validateVault } from "../src/crypto.js";
import { hostMatches, normalizeHost } from "../src/host.js";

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
  assert.match(content, /pending-credential/);
  assert.match(content, /attachShadow\(\{ mode: "closed" \}\)/);
  const background = await readFile("background.js", "utf8");
  assert.match(background, /storage\.session/);
  assert.doesNotMatch(background, /storage\.local/);
  const popup = await readFile("popup.html", "utf8");
  assert.match(popup, /id="pendingSave"/);
});
