// Which saved accounts may be offered on the current page, and whether
// a just-submitted login is already saved exactly as-is.
import { hostMatches, normalizeHost } from "./host.js";

export function matchingEntries(entries, hostname) {
  if (!Array.isArray(entries) || !hostname) return [];
  return entries.filter((entry) => hostMatches(entry.site, `https://${hostname}`));
}

export function isAlreadySaved(entries, credential) {
  if (!Array.isArray(entries) || !credential) return false;
  return entries.some(
    (entry) =>
      normalizeHost(entry.site) === normalizeHost(credential.site) &&
      entry.username === String(credential.username || "") &&
      entry.password === credential.password,
  );
}
