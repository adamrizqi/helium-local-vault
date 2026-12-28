import {
  createVault,
  encryptEntries,
  generatePassword,
  unlockVault,
  validateVault,
} from "./src/crypto.js";
import { hostMatches, normalizeHost } from "./src/host.js";

const STORAGE_KEY = "heliumLocalVault";
const $ = (id) => document.getElementById(id);

let state = { key: null, salt: null, entries: [], vault: null };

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
    fill.textContent = "Autofill";
    fill.addEventListener("click", () => autofill(entry));

    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy password";
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(entry.password);
      setStatus("Password tersalin. Clipboard tidak dibersihkan otomatis di versi ini.");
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
    setStatus("Tab aktif tidak bisa diakses.");
    return;
  }
  if (!hostMatches(entry.site, tab.url)) {
    setStatus(`Autofill ditolak: tab ini bukan ${normalizeHost(entry.site)}.`);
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
      ? "Form login terisi. Periksa dulu sebelum menekan tombol login."
      : "Tidak ada kolom password yang terlihat di tab ini, jadi belum ada yang terisi.",
  );
}

async function init() {
  state.vault = await loadStoredVault();
  show(state.vault ? "unlockView" : "setupView");
  $(state.vault ? "unlockPassword" : "setupPassword").focus();
}

$("setupButton").addEventListener("click", async () => {
  const password = $("setupPassword").value;
  if (password.length < 10) return setStatus("Master password minimal 10 karakter.");
  if (password !== $("setupPassword2").value) return setStatus("Ulangi master password belum sama.");

  setStatus("Membuat vault terenkripsi…");
  const created = await createVault(password, []);
  state = { ...created, entries: [] };
  await chrome.storage.local.set({ [STORAGE_KEY]: state.vault });
  show("vaultView");
  renderEntries();
  setStatus("Vault dibuat. Export backup terenkripsinya ya.");
});

$("unlockButton").addEventListener("click", async () => {
  try {
    setStatus("Membuka vault…");
    const unlocked = await unlockVault($("unlockPassword").value, state.vault);
    state = { ...state, ...unlocked };
    $("unlockPassword").value = "";
    show("vaultView");
    renderEntries();
    setStatus("");
  } catch {
    setStatus("Master password salah atau vault rusak.");
  }
});

$("unlockPassword").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("unlockButton").click();
});

$("lockButton").addEventListener("click", () => {
  state = { key: null, salt: null, entries: [], vault: state.vault };
  show("unlockView");
  setStatus("Vault terkunci.");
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
    return setStatus("Domain, username, dan password wajib diisi.");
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
  setStatus("Password tersimpan terenkripsi.");
});

$("exportButton").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state.vault, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "helium-local-vault-backup.json";
  link.click();
  URL.revokeObjectURL(url);
  setStatus("Backup terenkripsi terdownload. File ini tetap butuh master password.");
});

$("importFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (!confirm("Import akan mengganti vault di browser ini. Lanjutkan?")) return;
  try {
    const imported = validateVault(JSON.parse(await file.text()));
    // Prove the backup actually opens before it replaces the current vault,
    // so a wrong or corrupt file can never destroy the only copy.
    const backupPassword = prompt("Master password backup ini (vault sekarang belum diganti):");
    if (!backupPassword) return setStatus("Import dibatalkan, vault sekarang tidak berubah.");
    await unlockVault(backupPassword, imported);
    await chrome.storage.local.set({ [STORAGE_KEY]: imported });
    state = { key: null, salt: null, entries: [], vault: imported };
    show("unlockView");
    setStatus("Backup terimport. Buka dengan master password backup tersebut.");
  } catch {
    setStatus("File backup tidak valid atau master password-nya salah. Vault sekarang tidak berubah.");
  } finally {
    event.target.value = "";
  }
});

init().catch(() => setStatus("Extension gagal membaca storage browser."));
