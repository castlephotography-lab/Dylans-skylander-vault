import assert from "node:assert/strict";
import {
  applyOutbox,
  clearMembership,
  loadMembership,
  loadOutbox,
  queueChange,
  queueStatusDiff,
  removeQueuedChange,
  rowsToStatuses,
  saveMembership,
} from "../sync-core.js";

class MemoryStorage {
  data = new Map();
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}

const storage = new MemoryStorage();
queueChange(storage, "spyro-adventure-spyro", "owned", "2026-01-01T00:00:00.000Z");
queueChange(storage, "giants-tree-rex", null, "2026-01-02T00:00:00.000Z");
assert.deepEqual(applyOutbox(
  { "giants-tree-rex": "wanted" },
  loadOutbox(storage),
), { "spyro-adventure-spyro": "owned" });

assert.equal(removeQueuedChange(storage, "spyro-adventure-spyro", "wrong-version"), false, "a newer queued edit must not be removed");
assert.equal(removeQueuedChange(storage, "spyro-adventure-spyro", "2026-01-01T00:00:00.000Z"), true);

queueStatusDiff(storage, { one: "owned", two: "wanted" }, { one: "wanted", three: "owned" });
const diff = loadOutbox(storage);
assert.equal(diff.one.status, "wanted");
assert.equal(diff.two.status, null);
assert.equal(diff.three.status, "owned");

assert.deepEqual(rowsToStatuses([
  { item_id: "safe-id", status: "wanted" },
  { item_id: "unsafe id", status: "owned" },
  { item_id: "also-safe", status: "invalid" },
]), { "safe-id": "wanted" });

saveMembership(storage, { role: "editor", email: "dylan@example.com", displayName: "Dylan" });
assert.deepEqual(loadMembership(storage), { role: "editor", email: "dylan@example.com", displayName: "Dylan" });
clearMembership(storage);
assert.equal(loadMembership(storage), null);

console.log("Live-sync queue and membership tests OK.");
