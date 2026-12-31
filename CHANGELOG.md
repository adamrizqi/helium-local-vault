# Changelog

All notable changes to Helium Local Vault are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- This changelog, so each release's changes are easy to scan without
  reading the commit history.

### Verified

- Manual check on 2026-12-31: the save offer and one-click autofill cards
  both appear and work on TikTok's login page.

## [0.3.1] - 2026-12-29

### Added

- Optional auto-unlock (off by default): store the vault key in this
  browser profile so the vault opens without the master password, saved
  accounts are offered directly on matching login pages for one-click
  filling, and the save offer completes without opening the popup.
- Save offer after submitting a login form, including formless logins and
  the usual post-login redirect. The offer lives only in session storage
  and expires on its own.

### Fixed

- Inline autofill only releases a password on HTTPS pages (or localhost),
  never on plain HTTP.
- Locking the vault disables auto-unlock.
- Suffix-only hosts are rejected, so look-alike domains such as
  `example.com.evil.test` never match a saved login.

## Earlier development - 2026-12-28

- First release of the local encrypted vault: AES-256-GCM encryption with
  a PBKDF2-HMAC-SHA-256 derived key (600,000 iterations), host-matched
  autofill, a strong password generator, and encrypted export/import.
- Popup redesign with plain, formal everyday language, a flat logo
  without glow, and a 6-character minimum master password.
- Backups are validated before import, and autofill results are reported
  honestly when a fill does not take.
