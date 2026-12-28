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
  return current === saved || current.endsWith(`.${saved}`);
}
