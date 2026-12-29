import {
  createVault,
  decryptVault,
  encryptEntries,
  exportVaultKey,
  generatePassword,
  importVaultKey,
  unlockVault,
  validateVault,
} from "./src/crypto.js";
import { hostMatches, normalizeHost } from "./src/host.js";
import { isExpired } from "./src/offer.js";

const STORAGE_KEY = "heliumLocalVault";
const AUTO_UNLOCK_KEY = "autoUnlockKey";
const $ = (id) => document.getElementById(id);

let state = { key: null, salt: null, entries: [], vault: null, pending: null };

function setStatus(message = "") {
  $("status").textContent = message;
}

function show(viewId) {
  for (const id of ["setupView", "unlockView", "vaultView"]) {
    $(id).classList.toggle("hidden", id !== viewId);
  }
  $("lockButton").classList.toggle("hidden", viewId !== "vaultView");
}

async function loadStoredVault() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return stored[STORAGE_KEY] || null;
}

async function saveEntries() {
  state.vault = await encryptEntries(state.key, state.salt, state.entries);
  await chrome.storage.local.set({ [STORAGE_KEY]: state.vault });
}

function renderEntries() {
  const query = $("search").value.trim().toLowerCase();
  const container = $("entries");
  container.replaceChildren();

  const visible = state.entries.filter((entry) =>
    `${entry.site} ${entry.username}`.toLowerCase().includes(query),
  );

  if (!visible.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.entries.length
      ? "Tidak ada hasil untuk pencarian itu."
      : "Vault masih kosong. Tambahkan password pertamamu di bawah.";
    container.append(empty);
    return;
  }

  visible.forEach((entry, index) => {
    const card = document.createElement("article");
    card.className = "entry";
    card.style.animationDelay = `${Math.min(index, 8) * 45}ms`;

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = (entry.site.trim()[0] || "?").toUpperCase();

    const body = document.createElement("div");
    body.className = "entryBody";
    const title = document.createElement("strong");
    title.textContent = entry.site;
    const subtitle = document.createElement("span");
    subtitle.className = "username";
    subtitle.textContent = entry.username;

    const actions = document.createElement("div");
    actions.className = "actions";

    const fill = document.createElement("button");
    fill.type = "button";
    fill.className = "fill";
    fill.textContent = "Isi otomatis";
    fill.addEventListener("click", () => autofill(entry));

    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Salin password";
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(entry.password);
      setStatus("Password berhasil disalin.");
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "danger";
    remove.textContent = "Hapus";
    remove.addEventListener("click", async () => {
      if (!confirm(`Hapus password untuk ${entry.site}?`)) return;
      state.entries = state.entries.filter((item) => item.id !== entry.id);
      await saveEntries();
      renderEntries();
      setStatus("Password dihapus dari vault.");
    });

    actions.append(fill, copy, remove);
    body.append(title, subtitle, actions);
    card.append(avatar, body);
    container.append(card);
  });
}

async function autofill(entry) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    setStatus("Halaman saat ini tidak dapat diakses.");
    return;
  }
  if (!hostMatches(entry.site, tab.url)) {
    setStatus(`Pengisian otomatis ditolak: halaman ini bukan ${normalizeHost(entry.site)}.`);
    return;
  }

  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [entry.username, entry.password],
    func: (username, password) => {
      const visible = (el) => {
        const style = getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden" && !el.disabled;
      };
      const passwordInput = [...document.querySelectorAll('input[type="password"]')].find(visible);
      if (!passwordInput) return false;

      const inputs = [...document.querySelectorAll("input")].filter(visible);
      const usernameInput =
        inputs.find((el) => /user|email|login/i.test(`${el.name} ${el.id} ${el.autocomplete}`)) ||
        inputs[inputs.indexOf(passwordInput) - 1];

      const setValue = (el, value) => {
        if (!el) return;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter ? setter.call(el, value) : (el.value = value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };

      setValue(usernameInput, username);
      setValue(passwordInput, password);
      passwordInput.focus();
      return true;
    },
  });
  setStatus(
    injection?.result
      ? "Formulir masuk berhasil diisi. Silakan periksa kembali sebelum masuk."
      : "Kolom password tidak ditemukan pada halaman ini.",
  );
}

async function clearPending() {
  state.pending = null;
  await chrome.storage.session.remove("pendingCredential");
  await chrome.action.setBadgeText({ text: "" });
  renderPending();
}

function renderPending() {
  const pending = state.pending;
  $("pendingView").classList.toggle("hidden", !pending);
  if (!pending) return;
  const existing = state.key
    ? state.entries.find(
        (entry) =>
          normalizeHost(entry.site) === normalizeHost(pending.site) &&
          entry.username === pending.username,
      )
    : null;
  $("pendingTitle").textContent = existing
    ? `Perbarui password ${pending.site}?`
    : `Simpan password ${pending.site}?`;
  $("pendingDetail").textContent = state.key
    ? pending.username || "Akun yang baru saja Anda gunakan."
    : `${pending.username || "Akun yang baru saja Anda gunakan."} Buka vault Anda terlebih dahulu untuk menyimpannya.`;
  $("pendingSave").disabled = !state.key;
  $("pendingSave").textContent = existing ? "Perbarui" : "Simpan";
}

async function init() {
  state.vault = await loadStoredVault();
  const session = await chrome.storage.session.get("pendingCredential");
  state.pending = session.pendingCredential || null;
  if (state.pending && isExpired(state.pending)) {
    state.pending = null;
    await chrome.storage.session.remove("pendingCredential");
    await chrome.action.setBadgeText({ text: "" });
  }
  const auto = await chrome.storage.local.get(AUTO_UNLOCK_KEY);
  $("autoUnlockToggle").checked = Boolean(auto[AUTO_UNLOCK_KEY]);
  if (state.vault && auto[AUTO_UNLOCK_KEY]) {
    try {
      const key = await importVaultKey(auto[AUTO_UNLOCK_KEY]);
      const unlocked = await decryptVault(key, state.vault);
      state = { ...state, ...unlocked };
      show("vaultView");
      renderEntries();
      renderPending();
      return;
    } catch {
      await chrome.storage.local.remove(AUTO_UNLOCK_KEY);
      $("autoUnlockToggle").checked = false;
    }
  }
  show(state.vault ? "unlockView" : "setupView");
  renderPending();
  $(state.vault ? "unlockPassword" : "setupPassword").focus();
}

$("pendingDismiss").addEventListener("click", clearPending);
$("pendingSave").addEventListener("click", async () => {
  const pending = state.pending;
  if (!pending || !state.key) return;
  const existing = state.entries.find(
    (entry) =>
      normalizeHost(entry.site) === normalizeHost(pending.site) &&
      entry.username === pending.username,
  );
  if (existing) {
    existing.password = pending.password;
  } else {
    state.entries.push({
      id: crypto.randomUUID(),
      site: normalizeHost(pending.site),
      username: pending.username,
      password: pending.password,
      notes: "",
      createdAt: new Date().toISOString(),
    });
  }
  await saveEntries();
  await clearPending();
  renderEntries();
  setStatus(
    existing
      ? `Password ${pending.site} berhasil diperbarui.`
      : `Password ${pending.site} berhasil disimpan.`,
  );
});

$("setupButton").addEventListener("click", async () => {
  const password = $("setupPassword").value;
  if (password.length < 6) return setStatus("Master password minimal 6 karakter.");
  if (password !== $("setupPassword2").value) return setStatus("Master password yang dimasukkan belum sama.");

  setStatus("Membuat vault…");
  const created = await createVault(password, []);
  state = { ...created, entries: [], pending: state.pending };
  await chrome.storage.local.set({ [STORAGE_KEY]: state.vault });
  show("vaultView");
  renderEntries();
  renderPending();
  setStatus("Vault berhasil dibuat. Silakan unduh file cadangan Anda.");
});

$("unlockButton").addEventListener("click", async () => {
  try {
    setStatus("Membuka vault…");
    const unlocked = await unlockVault($("unlockPassword").value, state.vault);
    state = { ...state, ...unlocked };
    $("unlockPassword").value = "";
    show("vaultView");
    renderEntries();
    renderPending();
    setStatus("");
  } catch {
    setStatus("Master password salah atau vault rusak.");
  }
});

$("unlockPassword").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("unlockButton").click();
});

$("lockButton").addEventListener("click", async () => {
  // Locking must actually lock: with auto-unlock on, the stored key would
  // reopen the vault on the next popup open and keep offering accounts on
  // login pages, so remove it too.
  await chrome.storage.local.remove(AUTO_UNLOCK_KEY);
  $("autoUnlockToggle").checked = false;
  state = { ...state, key: null, salt: null, entries: [] };
  show("unlockView");
  renderPending();
  setStatus("Vault terkunci. Buka otomatis juga dimatikan, jadi master password akan diminta lagi.");
});

$("autoUnlockToggle").addEventListener("change", async (event) => {
  if (!state.key) return;
  if (event.target.checked) {
    await chrome.storage.local.set({
      [AUTO_UNLOCK_KEY]: await exportVaultKey(state.key),
    });
    setStatus("Buka otomatis aktif. Vault akan terbuka tanpa master password di browser ini.");
  } else {
    await chrome.storage.local.remove(AUTO_UNLOCK_KEY);
    setStatus("Buka otomatis nonaktif. Master password akan diminta kembali.");
  }
});

$("search").addEventListener("input", renderEntries);
$("generateButton").addEventListener("click", () => {
  $("entryPassword").value = generatePassword(20);
});

$("addButton").addEventListener("click", async () => {
  const site = normalizeHost($("entrySite").value);
  const username = $("entryUsername").value.trim();
  const password = $("entryPassword").value;
  if (!site || !username || !password) {
    return setStatus("Situs, username, dan password wajib diisi.");
  }

  state.entries.push({
    id: crypto.randomUUID(),
    site,
    username,
    password,
    notes: $("entryNotes").value.trim(),
    createdAt: new Date().toISOString(),
  });
  await saveEntries();
  for (const id of ["entrySite", "entryUsername", "entryPassword", "entryNotes"]) $(id).value = "";
  renderEntries();
  setStatus("Password berhasil disimpan.");
});

$("exportButton").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state.vault, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "helium-local-vault-backup.json";
  link.click();
  URL.revokeObjectURL(url);
  setStatus("File cadangan berhasil diunduh. Simpan file ini di tempat yang aman.");
});

$("importFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (!confirm("Impor akan mengganti vault di browser ini. Lanjutkan?")) return;
  try {
    const imported = validateVault(JSON.parse(await file.text()));
    // Prove the backup actually opens before it replaces the current vault,
    // so a wrong or corrupt file can never destroy the only copy.
    const backupPassword = prompt("Masukkan master password file cadangan ini. Vault Anda saat ini belum diganti:");
    if (!backupPassword) return setStatus("Impor dibatalkan. Vault Anda tidak berubah.");
    await unlockVault(backupPassword, imported);
    await chrome.storage.local.set({ [STORAGE_KEY]: imported });
    await chrome.storage.local.remove(AUTO_UNLOCK_KEY);
    $("autoUnlockToggle").checked = false;
    state = { key: null, salt: null, entries: [], vault: imported, pending: state.pending };
    show("unlockView");
    setStatus("Cadangan berhasil diimpor. Silakan buka dengan master password cadangan tersebut.");
  } catch {
    setStatus("File cadangan tidak dapat dibuka atau master password salah. Vault Anda tidak berubah.");
  } finally {
    event.target.value = "";
  }
});

init().catch(() => setStatus("Vault tidak dapat dibaca. Silakan coba lagi."));
