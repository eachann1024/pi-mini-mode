import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LruCache } from "../lib/lru-cache.ts";
import { clearPrintAgentCaches, locatePrintSession } from "../lib/print-agent.ts";
import { checkBoundedCacheSource, checkRepo } from "../scripts/check-bounded-cache.mjs";

for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
  assert.throws(() => new LruCache(bad), RangeError, `invalid maxSize ${bad} must throw`);
}

// True LRU: hitting an older key promotes it so the untouched key is evicted first.
const cache = new LruCache(2);
cache.set("a", 1);
cache.set("b", 2);
assert.equal(cache.get("a"), 1, "reading 'a' refreshes its recency");
cache.set("c", 3);
assert.equal(cache.size, 2);
assert.equal(cache.has("a"), true, "hot key 'a' survives eviction");
assert.equal(cache.has("b"), false, "least-recently-used key 'b' is evicted");
assert.equal(cache.get("c"), 3);

// Updating an existing key refreshes recency without growing size.
cache.set("a", 10);
cache.set("d", 4);
assert.equal(cache.size, 2);
assert.equal(cache.get("a"), 10);
assert.equal(cache.has("c"), false);
assert.equal(cache.get("d"), 4);

// Null and undefined values remain distinguishable from misses and refresh recency.
const nullable = new LruCache(2);
nullable.set("miss", null);
nullable.set("undef", undefined);
assert.equal(nullable.has("miss"), true);
assert.equal(nullable.get("miss"), null);
assert.equal(nullable.has("undef"), true);
nullable.set("hit", "uuid");
assert.equal(nullable.has("miss"), true, "get() on null value refreshed recency");
assert.equal(nullable.has("undef"), false);

assert.equal(nullable.delete("miss"), true);
assert.equal(nullable.delete("miss"), false);
nullable.clear();
assert.equal(nullable.size, 0);

// clearPrintAgentCaches clears locatedBySegment / lastScanBySegment too.
const dir = mkdtempSync(join(tmpdir(), "pi-lru-print-"));
try {
  const sessionPath = join(dir, "child.jsonl");
  writeFileSync(sessionPath, JSON.stringify({ type: "session", id: "s1" }) + "\n");
  const inv = { prompt: "check", session: sessionPath };
  assert.equal(locatePrintSession(inv, dir, undefined, undefined, "seg-1", true), sessionPath);
  rmSync(sessionPath);
  assert.equal(
    locatePrintSession(inv, dir, undefined, undefined, "seg-1", true),
    sessionPath,
    "cached path is returned before clearPrintAgentCaches",
  );
  clearPrintAgentCaches();
  assert.equal(
    locatePrintSession(inv, dir, undefined, undefined, "seg-1", true),
    undefined,
    "clearPrintAgentCaches clears locatedBySegment and lastScanBySegment",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Prove the lint catches every real historical weed pattern from main and names the fix:
const historicalWeeds = [
  ["lib/agent-state.ts", "const childSessionCache = new Map<string, ChildSessionInfo>();", 1],
  ["lib/print-agent.ts", "const locatedBySegment = new Map<string, string>();\nconst lastScanBySegment = new Map<string, number>();", 2],
  ["lib/file-links.ts", "  const first = linkToolFilesCache.keys().next().value;", 1],
  ["lib/minimal-output.ts", "function lruGet<K, V>(map: Map<K, V>, key: K): V | undefined { return map.get(key); }\nfunction lruSet<K, V>(map: Map<K, V>, key: K, val: V) {\n  const first = map.keys().next().value;\n}", 3],
  ["extensions/footer-status.ts", "const globalCache = new Map<string, string>();", 1],
];

for (const [file, snippet, expectedCount] of historicalWeeds) {
  const violations = checkBoundedCacheSource(file, snippet);
  assert.equal(violations.length, expectedCount, `${file} should trigger ${expectedCount} violation(s)`);
  for (const v of violations) {
    assert.match(v.message, /lru-cache\.ts/, `${file} violation message must name the fix`);
  }
}

// Legitimate function-scoped Maps, WeakMaps, and lib/lru-cache.ts itself must pass:
assert.deepEqual(
  checkBoundedCacheSource(
    "lib/agent-state.ts",
    "const callSnaps = new WeakMap<object, CallSnap>();\nfunction index() {\n  const byRun = new Map<string, number>();\n  return byRun;\n}",
  ),
  [],
  "WeakMaps and function-scoped Maps are allowed",
);
assert.deepEqual(
  checkBoundedCacheSource(
    "lib/lru-cache.ts",
    "const entries = new Map();\nconst oldest = entries.keys().next();",
  ),
  [],
  "canonical LruCache module is exempt",
);
assert.deepEqual(checkRepo(), [], "repository has zero bounded-cache violations");

console.log("lru-cache check ok");
