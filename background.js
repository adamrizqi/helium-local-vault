// Holds a just-submitted credential in session storage (cleared when the
// browser closes) until the user confirms saving it inside the popup.
const PENDING_KEY = "pendingCredential";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "pending-credential") return;
  const credential = message.credential;
  if (
    !credential ||
    typeof credential.site !== "string" ||
    typeof credential.password !== "string" ||
    !credential.password
  ) {
    sendResponse({ ok: false });
    return;
  }
  // Only accept credentials from the page that actually submitted them.
  try {
    if (new URL(sender.url).hostname !== credential.site) {
      sendResponse({ ok: false });
      return;
    }
  } catch {
    sendResponse({ ok: false });
    return;
  }
  chrome.storage.session
    .set({
      [PENDING_KEY]: {
        site: credential.site,
        username: String(credential.username || ""),
        password: credential.password,
      },
    })
    .then(async () => {
      await chrome.action.setBadgeText({ text: "1" });
      await chrome.action.setBadgeBackgroundColor({ color: "#111114" });
      sendResponse({ ok: true });
    });
  return true;
});
