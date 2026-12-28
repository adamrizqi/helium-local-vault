// Detects a submitted login form and offers to save the password.
// The credential never leaves the browser: it is handed to the extension's
// background worker, which keeps it in session storage until the user
// confirms inside the extension popup (where the vault is unlocked).
(() => {
  if (window.top !== window) return;
  if (!/^https?:$/.test(location.protocol)) return;

  let lastPromptKey = "";
  let bannerHost = null;

  function visible(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !el.disabled;
  }

  function pickPassword(form) {
    const fields = [...form.querySelectorAll('input[type="password"]')].filter(
      (el) => visible(el) && el.value,
    );
    if (!fields.length) return null;
    return (
      fields.find((el) => el.autocomplete === "new-password") ||
      fields.find((el) => el.autocomplete === "current-password") ||
      fields[0]
    );
  }

  function pickUsername(form, passwordField) {
    const candidates = [
      ...form.querySelectorAll(
        'input[type="email"], input[type="text"], input[type="tel"], input:not([type])',
      ),
    ].filter((el) => visible(el) && el.value.trim());
    if (!candidates.length) return "";
    const byAutocomplete = candidates.find((el) =>
      /username|email/.test(el.autocomplete || ""),
    );
    if (byAutocomplete) return byAutocomplete.value.trim();
    const before = candidates.filter(
      (el) =>
        el.compareDocumentPosition(passwordField) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    );
    return (before.at(-1) || candidates[0]).value.trim();
  }

  function removeBanner() {
    bannerHost?.remove();
    bannerHost = null;
  }

  function showBanner(credential) {
    removeBanner();
    bannerHost = document.createElement("div");
    bannerHost.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483647;";
    const root = bannerHost.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        .card{width:320px;box-sizing:border-box;background:#fff;color:#111114;
          border:1px solid rgba(17,17,20,.12);border-radius:18px;padding:16px;
          font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
          box-shadow:0 16px 40px -16px rgba(17,17,20,.35)}
        .row{display:flex;gap:10px;align-items:flex-start}
        .mark{width:34px;height:34px;flex:none;border-radius:10px;background:#111114;
          color:#fff;display:grid;place-items:center}
        .mark svg{width:18px;height:18px}
        strong{display:block;font-size:14.5px;letter-spacing:-.01em}
        p{margin:2px 0 0;color:#55555e;font-size:13px;overflow-wrap:anywhere}
        .actions{display:flex;gap:8px;margin-top:14px}
        button{flex:1;min-height:38px;border-radius:999px;cursor:pointer;
          font:600 13.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
          display:inline-flex;align-items:center;justify-content:center}
        .save{background:#111114;color:#fff;border:1px solid #111114}
        .later{background:#fff;color:#111114;border:1px solid rgba(17,17,20,.2)}
        @media (prefers-color-scheme:dark){
          .card{background:#17171c;color:#f5f5f7;border-color:rgba(255,255,255,.14)}
          p{color:#a1a1aa}.later{background:#17171c;color:#f5f5f7;border-color:rgba(255,255,255,.25)}
          .save{background:#f5f5f7;color:#111114;border-color:#f5f5f7}}
      </style>
      <div class="card" role="dialog" aria-label="Simpan password">
        <div class="row">
          <div class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="10" width="16" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div>
          <div>
            <strong>Simpan password untuk ${credential.site}?</strong>
            <p>${credential.username || "Akun ini"} · tersimpan hanya di perangkat Anda.</p>
          </div>
        </div>
        <div class="actions">
          <button class="later" type="button">Jangan sekarang</button>
          <button class="save" type="button">Simpan</button>
        </div>
      </div>`;
    const [later, save] = root.querySelectorAll("button");
    later.addEventListener("click", removeBanner);
    save.addEventListener("click", () => {
      chrome.runtime.sendMessage(
        { type: "pending-credential", credential },
        () => {
          const text = root.querySelector("p");
          const title = root.querySelector("strong");
          title.textContent = "Hampir selesai.";
          text.textContent =
            "Klik ikon Local Vault di bilah browser untuk menyelesaikan penyimpanan.";
          root.querySelector(".actions").remove();
          setTimeout(removeBanner, 6000);
        },
      );
    });
    document.documentElement.append(bannerHost);
    setTimeout(() => {
      if (bannerHost) removeBanner();
    }, 30000);
  }

  function handleForm(form) {
    if (!form || form.dataset.localVaultSeen === "1") return;
    const passwordField = pickPassword(form);
    if (!passwordField) return;
    const credential = {
      site: location.hostname,
      username: pickUsername(form, passwordField),
      password: passwordField.value,
    };
    const key = `${credential.site}|${credential.username}|${credential.password}`;
    if (key === lastPromptKey) return;
    lastPromptKey = key;
    // Let the login proceed first; the offer appears right after submit.
    setTimeout(() => showBanner(credential), 350);
  }

  document.addEventListener(
    "submit",
    (event) => handleForm(event.target),
    true,
  );
  document.addEventListener(
    "click",
    (event) => {
      const button = event.target.closest(
        'button[type="submit"], input[type="submit"], button:not([type])',
      );
      if (button?.form) handleForm(button.form);
    },
    true,
  );
})();
