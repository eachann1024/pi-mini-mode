import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ALLOWED_FILE = "lib/lru-cache.ts";

const MODULE_MAP_RE = /^(?:export\s+)?(?:const|let|var)\s+\w+(?:\s*:\s*[^=]+)?\s*=\s*new\s+Map\b/;
const MANUAL_EVICT_RE = /\.keys\(\)\.next\(\)/;
const LOCAL_LRU_HELPER_RE = /\b(?:function\s+lru(?:Get|Set)\b|(?:const|let|var)\s+lru(?:Get|Set)\s*=)/;

function importTarget(normalizedPath) {
  return normalizedPath.startsWith("lib/") ? "./lru-cache.ts" : "../lib/lru-cache.ts";
}

export function checkBoundedCacheSource(filePath, source) {
  const normalized = filePath.replace(/\\/g, "/");
  if (normalized === ALLOWED_FILE) return [];
  const target = importTarget(normalized);
  const violations = [];
  const lines = source.split(/\r?\n/);

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    const lineNumber = index + 1;

    if (MODULE_MAP_RE.test(line)) {
      violations.push({
        file: normalized,
        line: lineNumber,
        rule: "unbounded-module-map",
        message: `Do not store unbounded module-level Map state. Use new LruCache<K, V>(maxSize) from "${target}" instead.`,
      });
    }

    if (MANUAL_EVICT_RE.test(line)) {
      violations.push({
        file: normalized,
        line: lineNumber,
        rule: "manual-map-eviction",
        message: `Do not hand-roll Map eviction with .keys().next(). Use LruCache from "${target}" so recency promotion and capacity bounds stay consistent.`,
      });
    }

    if (LOCAL_LRU_HELPER_RE.test(line)) {
      violations.push({
        file: normalized,
        line: lineNumber,
        rule: "local-lru-helper",
        message: `Do not reimplement lruGet/lruSet locally. Use LruCache from "${target}" instead.`,
      });
    }
  });

  return violations;
}

function collectTsFiles(directory) {
  const results = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) results.push(...collectTsFiles(fullPath));
    else if (entry.isFile() && entry.name.endsWith(".ts")) results.push(fullPath);
  }
  return results.sort();
}

export function checkRepo(repoRoot = root) {
  const files = ["extensions", "lib"].flatMap(dir => collectTsFiles(resolve(repoRoot, dir)));
  const violations = [];
  for (const fullPath of files) {
    const rel = relative(repoRoot, fullPath);
    const source = readFileSync(fullPath, "utf8");
    violations.push(...checkBoundedCacheSource(rel, source));
  }
  return violations;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  const violations = checkRepo();
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.file}:${v.line}: [${v.rule}] ${v.message}`);
    }
    console.error(`\nFound ${violations.length} bounded-cache violation(s).`);
    process.exit(1);
  }
}
