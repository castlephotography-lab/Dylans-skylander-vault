import { sanitizeStatuses } from "./storage.js";

export const OUTBOX_KEY = "dylans-skylander-vault-sync-outbox-v1";
export const MEMBERSHIP_KEY = "dylans-skylander-vault-sync-membership-v1";

const VALID_STATUSES = new Set(["owned", "wanted", null]);
const SAFE_ID = /^[a-zA-Z0-9._:-]{1,200}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function loadOutbox(storage) {
  try {
    const value = JSON.parse(storage.getItem(OUTBOX_KEY) || "{}");
    if (!isPlainObject(value)) return {};
    const clean = {};
    for (const [id, operation] of Object.entries(value)) {
      if (!SAFE_ID.test(id) || !isPlainObject(operation) || !VALID_STATUSES.has(operation.status)) continue;
      clean[id] = {
        status: operation.status,
        changedAt: typeof operation.changedAt === "string" ? operation.changedAt : new Date(0).toISOString(),
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export function queueChange(storage, id, status, changedAt = new Date().toISOString()) {
  if (!SAFE_ID.test(id) || !VALID_STATUSES.has(status)) throw new Error("Invalid sync change.");
  const outbox = loadOutbox(storage);
  outbox[id] = { status, changedAt };
  storage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  return outbox[id];
}

export function removeQueuedChange(storage, id, changedAt) {
  const outbox = loadOutbox(storage);
  if (!outbox[id] || outbox[id].changedAt !== changedAt) return false;
  delete outbox[id];
  if (Object.keys(outbox).length) storage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  else storage.removeItem(OUTBOX_KEY);
  return true;
}

export function applyOutbox(statuses, outbox) {
  const next = { ...sanitizeStatuses(statuses) };
  for (const [id, operation] of Object.entries(outbox)) {
    if (operation.status === null) delete next[id];
    else next[id] = operation.status;
  }
  return sanitizeStatuses(next);
}

export function rowsToStatuses(rows) {
  const statuses = {};
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row && SAFE_ID.test(row.item_id) && VALID_STATUSES.has(row.status) && row.status !== null) {
      statuses[row.item_id] = row.status;
    }
  }
  return sanitizeStatuses(statuses);
}

export function queueStatusDiff(storage, previous, next) {
  const before = sanitizeStatuses(previous);
  const after = sanitizeStatuses(next);
  const ids = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const id of ids) {
    if (before[id] !== after[id]) queueChange(storage, id, after[id] || null);
  }
  return loadOutbox(storage);
}

export function saveMembership(storage, membership) {
  if (!membership || !["editor", "viewer"].includes(membership.role)) {
    storage.removeItem(MEMBERSHIP_KEY);
    return null;
  }
  const clean = {
    role: membership.role,
    email: typeof membership.email === "string" ? membership.email.slice(0, 320) : "",
    displayName: typeof membership.displayName === "string" ? membership.displayName.slice(0, 100) : "",
  };
  storage.setItem(MEMBERSHIP_KEY, JSON.stringify(clean));
  return clean;
}

export function loadMembership(storage) {
  try {
    const value = JSON.parse(storage.getItem(MEMBERSHIP_KEY) || "null");
    if (!isPlainObject(value) || !["editor", "viewer"].includes(value.role)) return null;
    return saveMembership(storage, value);
  } catch {
    return null;
  }
}

export function clearMembership(storage) {
  storage.removeItem(MEMBERSHIP_KEY);
}
