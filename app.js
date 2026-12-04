import {
  BACKUP_KEY,
  clearImportBackup,
  createExport,
  createImportBackup,
  loadImportBackup,
  loadStatuses,
  mergeStatuses,
  parseImport,
  saveStatuses,
} from "./storage.js";
import { VaultSync } from "./sync.js";
import { getPhoto, photoKeys, playChime, removePhoto, savePhoto } from "./vault-polish.js";

const PAGE_SIZE = 80;
const PREFS_KEY = "dylans-skylander-vault-preferences-v1";
const SOUND_KEY = "dylans-skylander-vault-chime-v1";
const photos = new Set();
const photoUrls = new Set();
let currentPhoto = null;
let dialogUrl;
let soundEnabled = false;
try { soundEnabled = localStorage.getItem(SOUND_KEY) === "on"; } catch { /* optional */ }
const GAME_ORDER = ["Spyro's Adventure", "Giants", "SWAP Force", "Trap Team", "SuperChargers", "Imaginators"];
const TYPE_LABELS = {
  figure: "Figures",
  vehicle: "Vehicles",
  trap: "Traps",
  "creation-crystal": "Creation Crystals",
  "adventure-item": "Adventure items",
  "magic-item": "Magic items",
  trophy: "Trophies",
  "mystery-chest": "Mystery Chests",
  "custom-creation": "Custom creations",
};

const $ = (id) => document.getElementById(id);
const state = {
  catalog: null,
  items: [],
  statuses: loadStatuses(localStorage),
  shown: PAGE_SIZE,
  pendingImport: null,
  sync: null,
  syncState: {
    configured: false,
    mode: "unconfigured",
    role: null,
    email: "",
    displayName: "",
    pending: 0,
    canEdit: true,
    message: "",
  },
};

function readPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function savePreferences() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ completionSet: $("completionSet").value }));
  } catch {
    // Status saving reports storage failures; preferences are non-critical.
  }
}

function setMessage(text, isError = false) {
  $("message").textContent = text;
  $("message").style.color = isError ? "#ffd1d1" : "";
}

function labelType(type) {
  return TYPE_LABELS[type] || type.replaceAll("-", " ");
}

function statusFor(id) {
  return state.statuses[id] || "missing";
}

function selectedScope() {
  const scope = $("completionSet").value;
  if (scope === "review") return state.items.filter((item) => item.validationStatus === "needs-review");
  if (scope === "all-variants") return state.items.filter((item) => item.releaseStatus === "released");
  return state.items.filter((item) => item.completionClass === "standard");
}

function filteredItems() {
  const query = $("search").value.trim().toLocaleLowerCase();
  const game = $("game").value;
  const type = $("type").value;
  const status = $("status").value;
  return selectedScope().filter((item) => {
    if (game && item.game !== game) return false;
    if (type && item.type !== type) return false;
    if (status && statusFor(item.id) !== status) return false;
    if (!query) return true;
    const haystack = [item.name, item.game, item.type, item.subtype, item.edition, item.element, item.line].filter(Boolean).join(" ").toLocaleLowerCase();
    return haystack.includes(query);
  });
}

function updateStats() {
  const scope = selectedScope();
  const owned = scope.filter((item) => statusFor(item.id) === "owned").length;
  const wanted = scope.filter((item) => statusFor(item.id) === "wanted").length;
  const mode = $("completionSet").value;
  $("ownedCount").textContent = String(owned);
  $("wantedCount").textContent = String(wanted);

  if (mode === "review") {
    $("progressLabel").textContent = "Review items (excluded from completion)";
    $("progressCount").textContent = String(scope.length);
    $("progressBar").style.width = "0%";
  } else {
    $("progressLabel").textContent = mode === "standard" ? "Standard completion" : "All-variant completion";
    $("progressCount").textContent = `${owned} / ${scope.length}`;
    $("progressBar").style.width = scope.length ? `${(owned / scope.length) * 100}%` : "0%";
  }
}

function makeTag(text, className = "") {
  const span = document.createElement("span");
  span.className = `tag ${className}`.trim();
  span.textContent = text;
  return span;
}

function createStatusButton(item, value, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.id = item.id;
  button.dataset.status = value;
  button.textContent = label;
  button.disabled = !state.syncState.canEdit;
  button.setAttribute("aria-label", `${label} status for ${item.name}`);
  button.setAttribute("aria-pressed", String(statusFor(item.id) === value));
  return button;
}

function releaseCardPhotoUrls() {
  for (const url of photoUrls) URL.revokeObjectURL(url);
  photoUrls.clear();
}

function setCardPhoto(button, item, blob) {
  if (button.dataset.photoUrl) {
    URL.revokeObjectURL(button.dataset.photoUrl);
    photoUrls.delete(button.dataset.photoUrl);
    delete button.dataset.photoUrl;
  }
  button.replaceChildren();
  button.dataset.hasPhoto = String(Boolean(blob));
  button.setAttribute("aria-label", `${blob ? "View" : "Add"} photo for ${item.name}`);
  if (blob) {
    const url = URL.createObjectURL(blob);
    photoUrls.add(url);
    button.dataset.photoUrl = url;
    const image = document.createElement("img");
    image.src = url;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    button.append(image);
  } else {
    const sigil = document.createElement("span");
    sigil.setAttribute("aria-hidden", "true");
    sigil.textContent = "✦";
    button.append(sigil);
  }
}

function renderPhotoDialog(blob) {
  if (dialogUrl) URL.revokeObjectURL(dialogUrl);
  dialogUrl = blob ? URL.createObjectURL(blob) : undefined;
  const image = $("photoPreview");
  image.alt = currentPhoto ? `Photo of ${currentPhoto.name}` : "";
  if (dialogUrl) image.src = dialogUrl;
  else image.removeAttribute("src");
  image.classList.toggle("hidden", !blob);
  $("photoPlaceholder").classList.toggle("hidden", Boolean(blob));
  $("deletePhoto").classList.toggle("hidden", !blob);
  $("choosePhoto").textContent = blob ? "Replace photo" : "Choose photo";
}

function photoBusy(busy) {
  $("choosePhoto").disabled = busy;
  $("deletePhoto").disabled = busy;
}

async function openPhoto(item) {
  currentPhoto = item;
  renderPhotoDialog();
  $("photoTitle").textContent = item.name;
  $("photoMessage").textContent = "";
  $("photoDialog").showModal();
  if (!photos.has(item.id)) return;
  photoBusy(true);
  try {
    const blob = await getPhoto(item.id);
    if (currentPhoto === item) renderPhotoDialog(blob);
  } catch {
    if (currentPhoto === item) $("photoMessage").textContent = "The photo couldn’t be opened.";
  } finally { if (currentPhoto === item) photoBusy(false); }
}

async function editPhoto(file, remove = false) {
  const item = currentPhoto;
  if (!item || (!file && !remove)) return;
  photoBusy(true);
  $("photoMessage").textContent = remove ? "Removing…" : "Saving photo…";
  try {
    const blob = remove ? (await removePhoto(item.id), undefined) : await savePhoto(item.id, file);
    if (blob) photos.add(item.id); else photos.delete(item.id);
    const button = document.querySelector(`[data-item-id="${CSS.escape(item.id)}"] .figure-photo`);
    if (button) setCardPhoto(button, item, blob);
    if (currentPhoto === item) {
      renderPhotoDialog(blob);
      $("photoMessage").textContent = blob ? "Photo saved on this device." : "Photo removed.";
    }
  } catch (error) {
    if (currentPhoto === item) $("photoMessage").textContent = error.message || "Photo storage isn’t available.";
  } finally {
    if (currentPhoto === item) photoBusy(false);
  }
}

function reflectSound() {
  $("soundToggle").setAttribute("aria-pressed", String(soundEnabled));
  $("soundToggle").querySelector("span").textContent = soundEnabled ? "on" : "off";
}

function celebrateOwned(name, anchor) {
  $("collectFeedback").textContent = `${name} added to your collection.`;
  if (soundEnabled) playChime();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !anchor) return;
  document.querySelector(".collect-burst")?.remove();
  const effect = document.createElement("div");
  effect.className = "collect-burst";
  effect.setAttribute("aria-hidden", "true");
  effect.style.setProperty("--burst-x", `${anchor.x + anchor.width / 2}px`);
  effect.style.setProperty("--burst-y", `${anchor.y + anchor.height / 2}px`);
  const label = document.createElement("span");
  label.textContent = "Collected";
  effect.append(label);
  for (let i = 0; i < 9; i++) {
    const spark = document.createElement("i");
    const angle = 2 * Math.PI * i / 9;
    spark.style.setProperty("--dx", `${Math.sin(angle) * 48}px`);
    spark.style.setProperty("--dy", `${Math.cos(angle) * 35}px`);
    effect.append(spark);
  }
  document.body.append(effect);
  setTimeout(() => effect.remove(), 940);
}

function createCard(item) {
  const card = document.createElement("article");
  card.className = "item-card";
  card.dataset.itemId = item.id;
  card.dataset.element = (item.element || "").toLowerCase();
  card.dataset.owned = String(statusFor(item.id) === "owned");

  const photo = document.createElement("button");
  photo.type = "button";
  photo.className = "figure-photo";
  photo.title = "Figure photo";
  setCardPhoto(photo, item);
  photo.onclick = () => openPhoto(item);
  if (photos.has(item.id)) {
    getPhoto(item.id).then((blob) => {
      if (photo.isConnected && blob) setCardPhoto(photo, item, blob);
    }).catch(() => {});
  }

  const details = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = item.name;
  details.append(title);

  const meta = document.createElement("p");
  meta.className = "item-meta";
  meta.append(makeTag(item.game));
  if (item.element) meta.append(makeTag(item.element));
  if (item.type !== "figure") meta.append(makeTag(labelType(item.type)));
  if (item.edition && item.edition !== "Standard") meta.append(makeTag(item.edition));
  if (item.variantClass === "chase") meta.append(makeTag("Chase", "chase"));
  if (item.validationStatus === "needs-review") meta.append(makeTag(item.releaseStatus, "review"));
  details.append(meta);

  const controls = document.createElement("div");
  controls.className = "status-control";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", `Collection status for ${item.name}`);
  controls.append(
    createStatusButton(item, "owned", "Own"),
    createStatusButton(item, "wanted", "Want"),
    createStatusButton(item, "missing", "Clear"),
  );

  card.append(photo, details, controls);
  return card;
}

function render() {
  const filtered = filteredItems();
  const visible = filtered.slice(0, state.shown);
  releaseCardPhotoUrls();
  $("items").replaceChildren(...visible.map(createCard));
  $("resultCount").textContent = `${filtered.length.toLocaleString()} matching items · ${Math.min(visible.length, filtered.length).toLocaleString()} shown`;
  $("showMore").classList.toggle("hidden", visible.length >= filtered.length);
  $("showMore").textContent = `Show more (${(filtered.length - visible.length).toLocaleString()} remaining)`;
  updateStats();
  const activeFilters = ["game", "type", "status"].filter((id) => $(id).value).length + Number($("completionSet").value !== "standard");
  $("filterSummary").textContent = activeFilters ? `More filters (${activeFilters} active)` : "More filters";
}

function renderFromStart() {
  state.shown = PAGE_SIZE;
  render();
}

function persistStatuses() {
  try {
    state.statuses = saveStatuses(localStorage, state.statuses);
    if (!state.syncState.configured) $("saveState").textContent = "Saved on this device";
    return true;
  } catch {
    $("saveState").textContent = "Save failed";
    setMessage("This browser could not save the collection. Check site storage settings and export a backup.", true);
    return false;
  }
}

function setItemStatus(id, status, anchor) {
  if (!state.syncState.canEdit) {
    setMessage("Open an editor invite link on this device to change the shared collection.", true);
    return;
  }
  const previous = state.statuses[id] || "missing";
  if (status === "missing") delete state.statuses[id];
  else state.statuses[id] = status;
  if (!persistStatuses()) {
    if (previous === "missing") delete state.statuses[id];
    else state.statuses[id] = previous;
    return;
  }
  try {
    state.sync?.recordChange(id, status);
  } catch (error) {
    if (previous === "missing") delete state.statuses[id];
    else state.statuses[id] = previous;
    persistStatuses();
    setMessage(error.message, true);
    renderFromStart();
    return;
  }
  if (status === "owned" && previous !== "owned") {
    celebrateOwned(state.items.find((item) => item.id === id)?.name || "Figure", anchor);
  }
  if ($("status").value) {
    renderFromStart();
    ($("advancedFilters").open ? $("status") : $("filterSummary")).focus({ preventScroll: true });
    return;
  }
  const card = document.querySelector(`[data-item-id="${CSS.escape(id)}"]`);
  if (card) card.dataset.owned = String(status === "owned");
  card?.querySelectorAll("button[data-status]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.status === status));
  });
  updateStats();
}

function downloadJson(value, filename) {
  const blob = new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportBackup() {
  try {
    downloadJson(createExport(state.statuses, state.catalog.catalogVersion), "dylans-skylander-vault-backup.json");
    setMessage(`Backup exported with ${Object.keys(state.statuses).length.toLocaleString()} marked items.`);
  } catch {
    setMessage("The browser could not create the backup file.", true);
  }
}

function cancelImport() {
  state.pendingImport = null;
  $("importChoice").classList.add("hidden");
  $("importFile").value = "";
}

function applyImport(mode) {
  if (!state.pendingImport) return;
  if (!state.syncState.canEdit) {
    setMessage("Open an editor invite link on this device to import into the shared collection.", true);
    return;
  }
  try {
    const previous = { ...state.statuses };
    createImportBackup(localStorage, state.statuses);
    state.statuses = mergeStatuses(state.statuses, state.pendingImport.statuses, mode);
    persistStatuses();
    state.sync?.recordStatusDiff(previous, state.statuses);
    const count = state.pendingImport.totalCount;
    cancelImport();
    $("undoImport").classList.remove("hidden");
    renderFromStart();
    setMessage(`${mode === "merge" ? "Merged" : "Replaced with"} ${count.toLocaleString()} status records. Unknown future IDs were preserved.`);
  } catch {
    setMessage("The import could not be saved on this device.", true);
  }
}

function undoImport() {
  if (!state.syncState.canEdit) {
    setMessage("Open an editor invite link on this device to change the shared collection.", true);
    return;
  }
  const backup = loadImportBackup(localStorage);
  if (!backup) {
    setMessage("No import backup is available.", true);
    return;
  }
  const previous = { ...state.statuses };
  state.statuses = backup.statuses;
  if (persistStatuses()) {
    state.sync?.recordStatusDiff(previous, state.statuses);
    clearImportBackup(localStorage);
    $("undoImport").classList.add("hidden");
    renderFromStart();
    setMessage("The collection was restored to its state before the last import.");
  }
}

async function readImport(file) {
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error("The backup is larger than 5 MB.");
    const validIds = new Set(state.items.map((item) => item.id));
    state.pendingImport = parseImport(await file.text(), validIds);
    const { knownCount, unknownCount, totalCount, format } = state.pendingImport;
    $("importSummary").textContent = `${totalCount.toLocaleString()} marked items found (${knownCount.toLocaleString()} in this catalog${unknownCount ? `, ${unknownCount.toLocaleString()} preserved for another catalog version` : ""}). Format: ${format}.`;
    $("importChoice").classList.remove("hidden");
    $("importChoice").scrollIntoView({ behavior: "smooth", block: "nearest" });
    setMessage("Choose whether to merge or replace. Nothing has changed yet.");
  } catch (error) {
    cancelImport();
    setMessage(`Import failed: ${error.message}`, true);
  }
}

async function shareWishlist() {
  const wanted = state.items.filter((item) => statusFor(item.id) === "wanted");
  const text = wanted.length
    ? `Dylan's Skylander wishlist (${wanted.length})\n\n${wanted.map((item) => `${item.name} — ${item.game}${item.edition === "Standard" ? "" : ` — ${item.edition}`}`).join("\n")}`
    : "Dylan's Skylander wishlist is empty.";
  try {
    if (navigator.share) {
      await navigator.share({ title: "Dylan's Skylander wishlist", text });
      setMessage("Wishlist shared.");
    } else {
      await navigator.clipboard.writeText(text);
      setMessage("Wishlist copied to the clipboard.");
    }
  } catch (error) {
    if (error?.name !== "AbortError") setMessage("The wishlist could not be shared. Export a backup instead.", true);
  }
}

function populateFilters() {
  for (const game of GAME_ORDER) {
    if (!state.items.some((item) => item.game === game)) continue;
    const option = document.createElement("option");
    option.value = game;
    option.textContent = game;
    $("game").append(option);
  }
  const types = [...new Set(state.items.map((item) => item.type))].sort((a, b) => labelType(a).localeCompare(labelType(b)));
  for (const type of types) {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = labelType(type);
    $("type").append(option);
  }
}

function updateCoverage() {
  const coverage = state.catalog.coverage;
  $("coverageText").textContent = `${coverage.listedItems.toLocaleString()} distinct entries listed; ${coverage.crossCheckedItems.toLocaleString()} cross-checked against NFC IDs; ${coverage.reviewItems.toLocaleString()} held outside completion totals for review. Full coverage is not yet claimed.`;
}

function renderSyncState(nextState) {
  state.syncState = nextState;
  const configured = nextState.configured;
  const needsInvite = nextState.mode === "needs-invite";
  const hasAccount = configured && Boolean(nextState.role) && !needsInvite;
  $("syncSetup").classList.toggle("hidden", configured);
  $("inviteNeeded").classList.toggle("hidden", !configured || !needsInvite);
  $("syncAccount").classList.toggle("hidden", !hasAccount);
  $("syncStatus").textContent = nextState.message || (configured ? "Preparing live sync…" : "Device-only saving is active. Live sharing is ready for its one-time database connection.");

  const badge = $("syncBadge");
  badge.className = "sync-badge";
  if (!configured) badge.textContent = "Device only";
  else if (nextState.mode === "live") {
    badge.textContent = nextState.role === "editor" ? "Live · Editor" : "Live · Viewer";
    badge.classList.add("live");
  } else if (nextState.mode === "syncing") {
    badge.textContent = `${nextState.pending} pending`;
    badge.classList.add("pending");
  } else if (nextState.mode === "offline") {
    badge.textContent = nextState.pending ? `Offline · ${nextState.pending} pending` : "Offline";
    badge.classList.add("pending");
  } else if (needsInvite) badge.textContent = "Private link needed";
  else badge.textContent = "Connecting…";

  if (hasAccount) {
    $("accountName").textContent = nextState.displayName || "Connected device";
    $("accountRole").textContent = nextState.role === "editor" ? "Can update the live collection" : "Live view only";
  }

  for (const id of ["importButton", "mergeImport", "replaceImport", "undoImport"]) {
    $(id).disabled = !nextState.canEdit;
  }

  if (!configured) $("saveState").textContent = "Saved on this device";
  else if (nextState.mode === "live") $("saveState").textContent = "Live — synced";
  else if (nextState.mode === "syncing") $("saveState").textContent = "Saving for everyone…";
  else if (nextState.mode === "offline" && nextState.pending) $("saveState").textContent = `${nextState.pending} change${nextState.pending === 1 ? "" : "s"} pending`;
  else if (needsInvite) $("saveState").textContent = "Private link needed";
  else $("saveState").textContent = "Connecting…";

  if (state.catalog) render();
}

function replaceStatusesFromSync(statuses) {
  state.statuses = statuses;
  persistStatuses();
  if (state.catalog) renderFromStart();
}

function bindEvents() {
  const narrow = matchMedia("(max-width: 720px)");
  const updateFilterLayout = () => { $("advancedFilters").open = !narrow.matches; };
  updateFilterLayout();
  narrow.addEventListener?.("change", updateFilterLayout);
  $("items").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-id][data-status]");
    if (button) setItemStatus(button.dataset.id, button.dataset.status, button.getBoundingClientRect());
  });
  reflectSound();
  $("openSettings").addEventListener("click", () => {
    $("vaultSettings").open = true;
    $("vaultSettings").querySelector("summary").focus({ preventScroll: true });
  });
  $("soundToggle").addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    try { localStorage.setItem(SOUND_KEY, soundEnabled ? "on" : "off"); } catch { /* optional */ }
    reflectSound();
    if (soundEnabled) playChime();
  });
  $("photoDialog").addEventListener("close", () => {
    currentPhoto = null;
    renderPhotoDialog();
    $("figurePhotoFile").value = "";
    photoBusy(false);
  });
  $("choosePhoto").addEventListener("click", () => $("figurePhotoFile").click());
  $("deletePhoto").addEventListener("click", () => editPhoto(null, true));
  $("figurePhotoFile").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    editPhoto(file);
  });
  $("search").addEventListener("input", renderFromStart);
  for (const id of ["completionSet", "game", "type", "status"]) {
    $(id).addEventListener("change", () => {
      if (id === "completionSet") savePreferences();
      renderFromStart();
    });
  }
  $("clearFilters").addEventListener("click", () => {
    $("search").value = "";
    $("game").value = "";
    $("type").value = "";
    $("status").value = "";
    renderFromStart();
  });
  $("showReview").addEventListener("click", () => {
    $("completionSet").value = "review";
    $("advancedFilters").open = true;
    savePreferences();
    renderFromStart();
    $("catalogHeading").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  });
  $("showMore").addEventListener("click", () => {
    state.shown += PAGE_SIZE;
    render();
  });
  $("exportButton").addEventListener("click", exportBackup);
  $("importButton").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", (event) => readImport(event.target.files?.[0]));
  $("mergeImport").addEventListener("click", () => applyImport("merge"));
  $("replaceImport").addEventListener("click", () => applyImport("replace"));
  $("cancelImport").addEventListener("click", cancelImport);
  $("undoImport").addEventListener("click", undoImport);
  $("shareWanted").addEventListener("click", shareWishlist);
  $("disconnectButton").addEventListener("click", async () => {
    try {
      await state.sync?.disconnect();
    } catch (error) {
      setMessage(`Disconnect failed: ${error.message}`, true);
    }
  });
}

async function start() {
  bindEvents();
  try {
    const response = await fetch("./data/catalog.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`Catalog request failed (${response.status})`);
    state.catalog = await response.json();
    if (!Array.isArray(state.catalog.items)) throw new Error("Catalog data is invalid");
    state.items = state.catalog.items;
    populateFilters();
    updateCoverage();
    const preferredSet = readPreferences().completionSet;
    if (["standard", "all-variants", "review"].includes(preferredSet)) $("completionSet").value = preferredSet;
    $("undoImport").classList.toggle("hidden", !localStorage.getItem(BACKUP_KEY));
    $("catalogRegion").setAttribute("aria-busy", "false");
    $("saveState").textContent = "Saved on this device";
    render();
    state.sync = new VaultSync({
      storage: localStorage,
      getStatuses: () => ({ ...state.statuses }),
      replaceStatuses: replaceStatusesFromSync,
      onState: renderSyncState,
    });
    photoKeys().then((ids) => {
      for (const id of ids) photos.add(id);
      for (const card of $("items").children) {
        if (!photos.has(card.dataset.itemId)) continue;
        const item = state.items.find((entry) => entry.id === card.dataset.itemId);
        getPhoto(item.id).then((blob) => {
          const button = card.querySelector(".figure-photo");
          if (button?.isConnected && blob) setCardPhoto(button, item, blob);
        }).catch(() => {});
      }
    }).catch(() => {});
    await state.sync.initialize();
  } catch (error) {
    $("catalogRegion").setAttribute("aria-busy", "false");
    $("catalogError").textContent = `The catalog could not load: ${error.message}. Reload the page or check the connection.`;
    $("catalogError").classList.remove("hidden");
    $("resultCount").textContent = "Catalog unavailable";
    $("saveState").textContent = "Catalog unavailable";
  }
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
}

start();
