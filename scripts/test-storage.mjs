import assert from "node:assert/strict";
import {
  createExport,
  loadStatuses,
  mergeStatuses,
  parseImport,
  saveStatuses,
  STORAGE_KEY,
} from "../storage.js";

class MemoryStorage {
  data = new Map();
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}

const storage = new MemoryStorage();
storage.setItem(STORAGE_KEY, JSON.stringify({ "spyro-adventure-spyro": "owned", "giants-tree-rex": "wanted" }));
assert.deepEqual(loadStatuses(storage), { "spyro-adventure-spyro": "owned", "giants-tree-rex": "wanted" }, "legacy local statuses must load unchanged");

const clean = saveStatuses(storage, { "spyro-adventure-spyro": "owned", unsafe: "nope" });
assert.deepEqual(clean, { "spyro-adventure-spyro": "owned" }, "invalid statuses must not be persisted");

const exported = createExport({ "spyro-adventure-spyro": "owned" }, "2026-11-29.1");
const parsedV2 = parseImport(JSON.stringify(exported), new Set(["spyro-adventure-spyro"]));
assert.equal(parsedV2.knownCount, 1);
assert.equal(parsedV2.unknownCount, 0);

const legacy = parseImport(JSON.stringify({
  format: "skylander-vault-v1",
  statuses: { "future-catalog-id": "wanted" },
}), new Set());
assert.equal(legacy.format, "legacy-v1");
assert.equal(legacy.unknownCount, 1, "future IDs must be preserved during import");

assert.deepEqual(
  mergeStatuses({ one: "owned", two: "wanted" }, { two: "owned", three: "wanted" }, "merge"),
  { one: "owned", two: "owned", three: "wanted" },
  "merge should preserve existing IDs and apply imported values",
);
assert.deepEqual(mergeStatuses({ one: "owned" }, { two: "wanted" }, "replace"), { two: "wanted" });

assert.throws(() => parseImport("not json", new Set()), /valid JSON/);
assert.throws(() => parseImport(JSON.stringify({ format: "other", statuses: {} }), new Set()), /compatible/);
assert.throws(() => parseImport(JSON.stringify({ format: "skylander-vault", schemaVersion: 2, statuses: { safe: "invalid" } }), new Set()), /invalid/);

console.log("Storage migration and import/export tests OK.");
