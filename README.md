# Helium Local Vault

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A local, encrypted password-manager extension for [Helium](https://helium.computer/)
and other Chromium browsers.

Helium intentionally ships without a built-in password manager and recommends
using a dedicated one through an extension. This project is a small, auditable
answer to that gap: **no account, no server, and no sync** — the vault lives
encrypted on your own device and opens with your master password (or, only
if you explicitly turn it on, an auto-unlock key stored in this browser
profile — see below).

> ⚠️ **Early-stage project.** This is a learning/portfolio project and has not
> had an independent security audit. Review the code, keep an encrypted backup,
> and do not make it the only copy of passwords you cannot afford to lose.

## Features (v0.3.1)

- Create a vault protected by a master password
- AES-256-GCM encryption with a PBKDF2-HMAC-SHA-256 derived key (600,000 iterations)
- Add, search, copy, and delete logins
- Strong password generator (rejection sampling, no modulo bias)
- Autofill that only runs on the saved host or its subdomains —
  look-alike domains such as `example.com.evil.test` are rejected
- Save offer after you submit a login form: a small card asks whether to
  save the password, including after the usual post-login redirect, then
  you confirm inside the popup after unlocking. The offer lives only in
  session storage for up to two minutes (ten once accepted), and the
  credential never leaves the browser
- Optional auto-unlock (off by default): store the vault key in this browser
  profile so the vault opens without the master password, saved accounts are
  offered directly on matching login pages for one-click filling, and the
  save offer completes without opening the popup. Anyone who can open this
  browser can then use your passwords, like a browser password manager with
  verification turned off. The backup file never contains the stored key and
  still needs the master password
- Export/import an encrypted backup file (the backup still needs the master password)
- Works in Helium and other Chromium browsers (Manifest V3)

## Install in Helium (developer mode)

1. Clone this repository.
2. Open `helium://extensions` (or `chrome://extensions` in another Chromium browser).
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select this folder.
5. Pin **Helium Local Vault**, open it, and create your vault.

## How it works

```text
master password ──PBKDF2-HMAC-SHA-256 (600k, random salt)──▶ AES-256 key
vault JSON ──AES-256-GCM (random IV per save)──▶ chrome.storage.local
```

The master password is never stored. By default the derived key is not
stored either: closing the popup drops it from memory, so the vault must be
unlocked again next time. The only exception is the opt-in auto-unlock
above, which stores the derived key in this browser profile until you turn
it off or lock the vault. Inline autofill only releases a password on HTTPS
pages (or localhost), never on plain HTTP.

## Development

No build step and no dependencies. The extension is plain HTML/CSS/JS.

```bash
npm test        # crypto + host-matching tests (Node's built-in runner)
npm run check   # syntax + manifest sanity check
```

Release history lives in [CHANGELOG.md](CHANGELOG.md).

## Roadmap

- [ ] TOTP (2FA) codes in the same vault
- [ ] Secure notes and cards
- [ ] Breach check with k-anonymity (only a hash prefix leaves the device)
- [ ] Optional end-to-end encrypted sync
- [ ] Passkey support research

## Security notes

- There is **no password recovery**. A forgotten master password means a
  permanently locked vault — by design.
- Export an encrypted backup regularly; uninstalling the extension or clearing
  browser data can delete the local vault.
- Autofill checks the tab's host against the saved host before filling, and
  never submits the form for you.
- Found a security issue? Please open an issue without including real passwords.

## License

MIT © Adam Rizqi Firdausi
