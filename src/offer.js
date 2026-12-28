export const OFFER_TTL_MS = 2 * 60 * 1000;
export const PENDING_TTL_MS = 10 * 60 * 1000;

function cleanHost(host) {
  return String(host || "").trim().toLowerCase().replace(/\.$/, "");
}

export function hostsRelated(a, b) {
  const left = cleanHost(a);
  const right = cleanHost(b);
  return Boolean(
    left &&
      right &&
      (left === right || left.endsWith(`.${right}`) || right.endsWith(`.${left}`)),
  );
}

export function isExpired(item, now = Date.now()) {
  return !item || typeof item.expiresAt !== "number" || item.expiresAt <= now;
}

export function isOfferFor(offer, { tabId, hostname, now = Date.now() } = {}) {
  return Boolean(
    offer &&
      !isExpired(offer, now) &&
      offer.tabId === tabId &&
      hostsRelated(offer.site, hostname),
  );
}
