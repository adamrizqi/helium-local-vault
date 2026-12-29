// Detects a submitted login form and offers to save the password.
// The credential never leaves the browser: it is handed to the extension's
// background worker before the page can navigate away, kept briefly in
// session storage, and only saved after the user confirms in the popup.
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
            <strong></strong>
            <p></p>
          </div>
        </div>
        <div class="actions">
          <button class="later" type="button">Jangan sekarang</button>
          <button class="save" type="button">Simpan</button>
        </div>
      </div>`;
    root.querySelector("strong").textContent =
      `Simpan password untuk ${credential.site}?`;
    root.querySelector("p").textContent =
      `${credential.username || "Akun ini"} · tersimpan hanya di perangkat Anda.`;
    const [later, save] = root.querySelectorAll("button");
    later.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "discard-offer" });
      // Let the same login offer again if the user retries on this page.
      lastPromptKey = "";
      removeBanner();
    });
    save.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "accept-offer" }, (response) => {
        const text = root.querySelector("p");
        const title = root.querySelector("strong");
        if (response?.ok && response.saved) {
          title.textContent = response.updated
            ? "Password berhasil diperbarui."
            : "Password berhasil disimpan.";
          text.textContent = "Tersimpan hanya di perangkat Anda.";
        } else if (response?.ok) {
          title.textContent = "Hampir selesai.";
          text.textContent =
            "Klik ikon Local Vault di bilah browser untuk menyelesaikan penyimpanan.";
        } else {
          title.textContent = "Tawaran simpan sudah kedaluwarsa.";
          text.textContent = "Masuk sekali lagi untuk menampilkan tawaran ini.";
        }
        root.querySelector(".actions").remove();
        const host = bannerHost;
        setTimeout(() => {
          if (bannerHost === host) removeBanner();
        }, 6000);
      });
    });
    document.documentElement.append(bannerHost);
    const host = bannerHost;
    setTimeout(() => {
      // Only this banner expires; a newer one keeps its own timer.
      if (bannerHost === host) {
        lastPromptKey = "";
        removeBanner();
      }
    }, 30000);
  }

  function handleForm(form) {
    if (!form) return;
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
    // Hand the credential to the background worker immediately, before a
    // redirect can destroy this page. If the page stays put, show the
    // banner here; if it navigates, the next page asks for the offer.
    chrome.runtime.sendMessage(
      { type: "offer-credential", credential },
      (response) => {
        if (response?.ok) {
          setTimeout(
            () => showBanner({ site: credential.site, username: credential.username }),
            900,
          );
        }
      },
    );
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
      if (button?.form && button.form.checkValidity()) handleForm(button.form);
    },
    true,
  );

  // Many modern logins have no <form> at all: a type="button" control or
  // the Enter key drives a script instead. Catch those too, using the
  // filled password field already on the page as the anchor.
  const LOGIN_ACTION =
    /\b(masuk|login|log in|sign in|daftar|sign up|register|lanjutkan|continue)\b/i;

  function containerFor(passwordField) {
    let node = passwordField.parentElement;
    for (let depth = 0; node && depth < 8; depth += 1) {
      if (
        node.querySelector(
          'input[type="email"], input[type="text"], input[type="tel"], input:not([type])',
        )
      ) {
        return node;
      }
      node = node.parentElement;
    }
    return passwordField.parentElement || document.body;
  }

  function handleFormlessLogin() {
    const passwordField = pickPassword(document);
    if (passwordField) handleForm(containerFor(passwordField));
  }

  document.addEventListener(
    "click",
    (event) => {
      const control = event.target.closest(
        'button[type="button"], input[type="button"], [role="button"]',
      );
      if (!control || control.form) return;
      const label = `${control.textContent || ""} ${control.value || ""} ${
        control.getAttribute("aria-label") || ""
      }`;
      if (LOGIN_ACTION.test(label)) handleFormlessLogin();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        event.key === "Enter" &&
        event.target.matches?.('input[type="password"]') &&
        !event.target.form
      ) {
        handleFormlessLogin();
      }
    },
    true,
  );


  // Inline autofill, like a browser password manager: when auto-unlock
  // is on and a saved account matches this host, offer it on the login
  // page itself. One click fills the form; nothing is filled silently.
  let autofillDismissed = false;
  let autofillHost = null;
  let autofillAccounts = null;

  function emptyPasswordField() {
    return [...document.querySelectorAll('input[type="password"]')].find(
      (el) => visible(el) && !el.value,
    );
  }

  function setFieldValue(el, value) {
    if (!el) return;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function removeAutofillCard() {
    autofillHost?.remove();
    autofillHost = null;
  }

  function fillWith(account) {
    chrome.runtime.sendMessage(
      { type: "fill-account", id: account.id },
      (response) => {
        if (!response?.ok) return;
        const passwordField =
          [...document.querySelectorAll('input[type="password"]')].find(visible);
        if (!passwordField) return;
        const container = passwordField.form || containerFor(passwordField);
        const inputs = [...container.querySelectorAll("input")].filter(visible);
        const usernameField =
          inputs.find((el) =>
            /user|email|login/i.test(`${el.name} ${el.id} ${el.autocomplete}`),
          ) || inputs[inputs.indexOf(passwordField) - 1];
        setFieldValue(usernameField, response.username);
        setFieldValue(passwordField, response.password);
        autofillDismissed = true;
        removeAutofillCard();
        passwordField.focus();
      },
    );
  }

  function showAutofillCard(accounts) {
    if (autofillHost || bannerHost || autofillDismissed) return;
    autofillHost = document.createElement("div");
    autofillHost.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483647;";
    const root = autofillHost.attachShadow({ mode: "closed" });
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
        p{margin:2px 0 0;color:#55555e;font-size:13px}
        .accounts{display:grid;gap:8px;margin-top:14px}
        button{cursor:pointer;font:600 13.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
          display:inline-flex;align-items:center;justify-content:center;min-height:38px;border-radius:999px}
        .account{background:#111114;color:#fff;border:1px solid #111114;padding:0 16px;
          justify-content:flex-start;overflow-wrap:anywhere}
        .later{background:#fff;color:#111114;border:1px solid rgba(17,17,20,.2)}
        @media (prefers-color-scheme:dark){
          .card{background:#17171c;color:#f5f5f7;border-color:rgba(255,255,255,.14)}
          p{color:#a1a1aa}.later{background:#17171c;color:#f5f5f7;border-color:rgba(255,255,255,.25)}
          .account{background:#f5f5f7;color:#111114;border-color:#f5f5f7}}
      </style>
      <div class="card" role="dialog" aria-label="Isi otomatis">
        <div class="row">
          <div class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="10" width="16" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div>
          <div>
            <strong></strong>
            <p>Pilih akun untuk mengisi formulir masuk.</p>
          </div>
        </div>
        <div class="accounts"></div>
      </div>`;
    root.querySelector("strong").textContent =
      `Isi otomatis untuk ${location.hostname}?`;
    const list = root.querySelector(".accounts");
    for (const account of accounts) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "account";
      button.textContent = account.username || account.site;
      button.addEventListener("click", () => fillWith(account));
      list.append(button);
    }
    const later = document.createElement("button");
    later.type = "button";
    later.className = "later";
    later.textContent = "Nanti";
    later.addEventListener("click", () => {
      autofillDismissed = true;
      removeAutofillCard();
    });
    list.append(later);
    document.documentElement.append(autofillHost);
  }

  function maybeShowAutofill() {
    if (autofillDismissed || autofillHost || bannerHost) return;
    if (autofillAccounts && !autofillAccounts.length) return;
    if (!emptyPasswordField()) return;
    if (autofillAccounts) {
      if (autofillAccounts.length) showAutofillCard(autofillAccounts);
      return;
    }
    chrome.runtime.sendMessage({ type: "get-autofill" }, (response) => {
      autofillAccounts = response?.ok ? response.accounts : [];
      if (autofillAccounts.length && emptyPasswordField()) {
        showAutofillCard(autofillAccounts);
      }
    });
  }

  document.addEventListener("focusin", (event) => {
    if (event.target.matches?.('input[type="password"], input[type="email"], input[type="text"]')) {
      maybeShowAutofill();
    }
  });
  // Login forms often appear later (modals, SPA routes).
  new MutationObserver(() => maybeShowAutofill()).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  setTimeout(maybeShowAutofill, 600);

  // A login usually redirects, so ask whether this tab has a fresh offer
  // waiting from the page that just submitted the form.
  chrome.runtime.sendMessage({ type: "get-offer" }, (response) => {
    if (response?.ok && response.credential) {
      setTimeout(() => showBanner(response.credential), 350);
    }
  });
})();
