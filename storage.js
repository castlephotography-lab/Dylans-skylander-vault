export const STORAGE_KEY = "dylans-skylander-vault-v1";
export const BACKUP_KEY = "dylans-skylander-vault-last-import-backup-v1";
export const EXPORT_FORMAT = "skylander-vault";
export const EXPORT_SCHEMA_VERSION = 2;

const VALID_STATUSES = new Set(["owned", "wanted"]);
const SAFE_ID = /^[a-zA-Z0-9._:-]{1,200}$/;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_STATUS_ENTRIES = 5000;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function sanitizeStatuses(value) {
  if (!isPlainObject(value)) return {};
  const clean = {};
  let inspected = 0;
  for (const [id, status] of Object.entries(value)) {
    inspected += 1;
    if (inspected > MAX_STATUS_ENTRIES) break;
    if (SAFE_ID.test(id) && VALID_STATUSES.has(status)) clean[id] = status;
  }
  return clean;
}

export function loadStatuses(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
    return sanitizeStatuses(isPlainObject(parsed?.statuses) ? parsed.statuses : parsed);
  } catch {
    return {};
  }
}

export function saveStatuses(storage, statuses) {
  const clean = sanitizeStatuses(statuses);
  storage.setItem(STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

export function parseImport(text, validIds = new Set()) {
  if (typeof text !== "string" || new Blob([text]).size > MAX_IMPORT_BYTES) {
    throw new Error("The backup is larger than 5 MB.");
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }

  let rawStatuses;
  let format;
  if (parsed?.format === "skylander-vault-v1" && isPlainObject(parsed.statuses)) {
    rawStatuses = parsed.statuses;
    format = "legacy-v1";
  } else if (parsed?.format === EXPORT_FORMAT && parsed.schemaVersion === EXPORT_SCHEMA_VERSION && isPlainObject(parsed.statuses)) {
    rawStatuses = parsed.statuses;
    format = "v2";
  } else {
    throw new Error("This is not a compatible Skylander Vault backup.");
  }

  const rawEntries = Object.entries(rawStatuses);
  if (rawEntries.length > MAX_STATUS_ENTRIES) throw new Error("The backup contains too many status records.");

  const statuses = sanitizeStatuses(rawStatuses);
  const acceptedCount = Object.keys(statuses).length;
  if (acceptedCount !== rawEntries.length) throw new Error("The backup contains invalid item IDs or statuses.");

  let knownCount = 0;
  for (const id of Object.keys(statuses)) if (validIds.has(id)) knownCount += 1;
  return {
    format,
    statuses,
    knownCount,
    unknownCount: acceptedCount - knownCount,
    totalCount: acceptedCount,
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : null,
    catalogVersion: typeof parsed.catalogVersion === "string" ? parsed.catalogVersion : null,
  };
}

export function mergeStatuses(current, incoming, mode) {
  if (mode === "replace") return sanitizeStatuses(incoming);
  if (mode !== "merge") throw new Error("Import mode must be merge or replace.");
  return sanitizeStatuses({ ...current, ...incoming });
}

export function createImportBackup(storage, statuses) {
  storage.setItem(BACKUP_KEY, JSON.stringify({
    createdAt: new Date().toISOString(),
    statuses: sanitizeStatuses(statuses),
  }));
}

export function loadImportBackup(storage) {
  try {
    const value = JSON.parse(storage.getItem(BACKUP_KEY) || "null");
    if (!isPlainObject(value) || !isPlainObject(value.statuses)) return null;
    return { createdAt: value.createdAt || null, statuses: sanitizeStatuses(value.statuses) };
  } catch {
    return null;
  }
}

export function clearImportBackup(storage) {
  storage.removeItem(BACKUP_KEY);
}

export function createExport(statuses, catalogVersion) {
  return {
    format: EXPORT_FORMAT,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    catalogVersion,
    statuses: sanitizeStatuses(statuses),
  };
}
