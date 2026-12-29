// Autofill is only allowed on the exact host saved in the vault,
// or on a subdomain of that host. Look-alike hosts never match.

export function normalizeHost(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
}

export function hostMatches(savedValue, currentUrl) {
  const saved = normalizeHost(savedValue);
  const current = normalizeHost(currentUrl);
  if (!saved || !current) return false;
  // A bare public suffix such as "com" or "co" would match every site
  // under it, so a saved host must be a real host name (or localhost).
  if (saved !== "localhost" && !saved.includes(".")) return false;
  return current === saved || current.endsWith(`.${saved}`);
}

// Inline autofill releases a saved password to the page, so it only runs
// on HTTPS pages (or a local dev server). The saved entry does not record
// a scheme, and filling on plain HTTP would hand the password to a page
// anyone on the network path could have spoofed.
export function isSecureAutofillUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}
