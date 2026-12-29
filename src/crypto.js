// Vault cryptography for Helium Local Vault.
// The master password never leaves the device. A key is derived with
// PBKDF2-HMAC-SHA-256 and the vault JSON is encrypted with AES-256-GCM.

export const KDF_ITERATIONS = 600_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function deriveKey(masterPassword, salt, iterations = KDF_ITERATIONS) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(masterPassword),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

export async function createVault(masterPassword, entries = []) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(masterPassword, salt);
  const vault = await encryptEntries(key, salt, entries);
  return { key, salt, vault };
}

export async function encryptEntries(key, salt, entries, iterations = KDF_ITERATIONS) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify({ version: 1, entries }));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext),
  );
  return {
    version: 1,
    kdf: {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations,
      salt: bytesToBase64(salt),
    },
    cipher: { name: "AES-GCM", iv: bytesToBase64(iv) },
    ciphertext: bytesToBase64(ciphertext),
  };
}

const MIN_KDF_ITERATIONS = 100_000;
const MAX_KDF_ITERATIONS = 2_000_000;

// A backup file is untrusted input: check its shape and bounds before it is
// allowed to replace the stored vault or drive key derivation. In particular
// a huge iteration count would otherwise hang unlock for a very long time.
export function validateVault(vault) {
  if (!vault || vault.version !== 1) throw new Error("Format vault tidak dikenal");
  const { kdf, cipher, ciphertext } = vault;
  if (kdf?.name !== "PBKDF2" || kdf?.hash !== "SHA-256") {
    throw new Error("Format vault tidak dikenal");
  }
  if (
    !Number.isInteger(kdf.iterations) ||
    kdf.iterations < MIN_KDF_ITERATIONS ||
    kdf.iterations > MAX_KDF_ITERATIONS
  ) {
    throw new Error("Parameter vault di luar batas aman");
  }
  if (cipher?.name !== "AES-GCM") throw new Error("Format vault tidak dikenal");
  let salt; let iv; let body;
  try {
    salt = base64ToBytes(kdf.salt);
    iv = base64ToBytes(cipher.iv);
    body = base64ToBytes(ciphertext);
  } catch {
    throw new Error("Format vault tidak dikenal");
  }
  if (salt.length < 16 || salt.length > 64 || iv.length !== 12 || body.length === 0) {
    throw new Error("Format vault tidak dikenal");
  }
  return vault;
}

export async function decryptVault(key, vault) {
  validateVault(vault);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(vault.cipher.iv) },
    key,
    base64ToBytes(vault.ciphertext),
  );
  const data = JSON.parse(decoder.decode(plaintext));
  if (!Array.isArray(data.entries)) throw new Error("Isi vault rusak");
  return { key, salt: base64ToBytes(vault.kdf.salt), entries: data.entries };
}

export async function unlockVault(masterPassword, vault) {
  validateVault(vault);
  const salt = base64ToBytes(vault.kdf.salt);
  const key = await deriveKey(masterPassword, salt, vault.kdf.iterations);
  return decryptVault(key, vault);
}

// Optional auto-unlock: the user may store the derived key in this
// browser profile so the vault opens without the master password, like
// a browser password manager with verification turned off. The backup
// file never contains this key and still needs the master password.
export async function exportVaultKey(key) {
  return bytesToBase64(new Uint8Array(await crypto.subtle.exportKey("raw", key)));
}

export async function importVaultKey(base64) {
  const bytes = base64ToBytes(base64);
  if (bytes.length !== 32) throw new Error("Kunci tidak dikenal");
  return crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, true, [
    "encrypt",
    "decrypt",
  ]);
}

const PASSWORD_CHARS =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*()-_=+";

export function generatePassword(length = 20) {
  if (!Number.isInteger(length) || length < 8 || length > 128) {
    throw new Error("Panjang password harus 8 sampai 128 karakter");
  }
  let result = "";
  // Rejection sampling avoids modulo bias.
  const limit = Math.floor(256 / PASSWORD_CHARS.length) * PASSWORD_CHARS.length;
  while (result.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    for (const byte of bytes) {
      if (byte < limit && result.length < length) {
        result += PASSWORD_CHARS[byte % PASSWORD_CHARS.length];
      }
    }
  }
  return result;
}
