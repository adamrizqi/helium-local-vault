import test from "node:test";
import assert from "node:assert/strict";
import { createVault, generatePassword, unlockVault } from "../src/crypto.js";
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
