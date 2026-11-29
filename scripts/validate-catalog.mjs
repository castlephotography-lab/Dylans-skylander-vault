import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const catalogUrl = new URL("../data/catalog.json", import.meta.url);
const catalog = JSON.parse(await readFile(catalogUrl, "utf8"));
const items = catalog.items;

assert.equal(catalog.schemaVersion, 1, "catalog schema version must be 1");
assert.equal(catalog.coverage.status, "research-in-progress", "catalog must not claim full validation yet");
assert.match(catalog.coverage.claim, /not yet claimed/i, "coverage claim must remain explicit");
assert.equal(items.length, 603, "current reconciled research snapshot should contain 603 entries");
assert.equal(catalog.coverage.listedItems, items.length, "coverage listed count must match the data");

const sourceIds = new Set(catalog.sources.map((source) => source.id));
const ids = new Set();
const validGames = new Set(["Spyro's Adventure", "Giants", "SWAP Force", "Trap Team", "SuperChargers", "Imaginators"]);
const validStatuses = new Set(["released", "unreleased", "disputed"]);
const validCompletion = new Set(["standard", "all-variants", "excluded"]);
const needsElement = new Set(["figure", "trap", "creation-crystal"]);

for (const item of items) {
  assert.match(item.id, /^[a-z0-9-]+$/, `unsafe ID: ${item.id}`);
  assert(!ids.has(item.id), `duplicate ID: ${item.id}`);
  ids.add(item.id);
  assert(item.name && typeof item.name === "string", `${item.id} is missing a name`);
  assert(validGames.has(item.game), `${item.id} has an invalid game`);
  assert(item.type && item.subtype && item.edition, `${item.id} is missing classification fields`);
  assert(validStatuses.has(item.releaseStatus), `${item.id} has an invalid release status`);
  assert(validCompletion.has(item.completionClass), `${item.id} has an invalid completion class`);
  assert(Array.isArray(item.sourceIds) && item.sourceIds.length > 0, `${item.id} needs a source`);
  for (const sourceId of item.sourceIds) assert(sourceIds.has(sourceId), `${item.id} references unknown source ${sourceId}`);
  if (needsElement.has(item.type)) assert(item.element, `${item.id} must identify an element`);
  if (item.releaseStatus !== "released") assert.equal(item.completionClass, "excluded", `${item.id} must stay out of completion totals`);
  if (item.completionClass === "all-variants") assert.equal(item.variantClass, "chase", `${item.id} must be a chase variant`);
}

const originalIds = [
  "spyro-adventure-spyro", "spyro-adventure-gill-grunt", "spyro-adventure-trigger-happy", "spyro-adventure-stealth-elf",
  "spyro-adventure-ignitor", "spyro-adventure-chop-chop", "spyro-adventure-whirlwind", "spyro-adventure-terrafin",
  "giants-tree-rex", "giants-eye-brawl", "giants-shroomboom", "giants-hot-head", "giants-thumpback", "giants-bouncer",
  "giants-crusher", "giants-swarm", "swap-force-wash-buckler", "swap-force-blast-zone", "swap-force-magna-charge",
  "swap-force-free-ranger", "trap-team-snap-shot", "trap-team-food-fight", "trap-team-knight-light", "trap-team-thunderbolt",
  "trap-team-bushwhack", "trap-team-wallop", "superchargers-spitfire", "superchargers-hot-streak",
  "superchargers-supershot-stealth-elf", "imaginators-king-pen", "imaginators-golden-queen", "imaginators-kaos",
];
for (const id of originalIds) assert(ids.has(id), `prototype ID was not preserved: ${id}`);

const standardCount = items.filter((item) => item.completionClass === "standard").length;
const releasedCount = items.filter((item) => item.releaseStatus === "released").length;
const reviewCount = items.filter((item) => item.validationStatus === "needs-review").length;
assert.equal(standardCount, 521, "standard completion denominator changed unexpectedly");
assert.equal(releasedCount, 596, "all-variant completion denominator changed unexpectedly");
assert.equal(reviewCount, 7, "review queue count changed unexpectedly");

console.log(`Catalog OK: ${items.length} entries, ${standardCount} standard, ${releasedCount} released, ${reviewCount} under review.`);
