import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ALLOWED_FILE = "lib/terminal-text.ts";

const DIRECT_STRIP_VT_RE = /import\b[^;\n]*\bstripVTControlCharacters\b[^;\n]*from\s+["'](?:node:)?util["']/;
const LOCAL_STRIP_HELPER_RE = /\b(?:function\s+(?:stripAnsi|stripOsc8)\b|(?:const|let|var)\s+(?:stripAnsi|stripOsc8)\s*=)/;
const REPLACE_EMPTY_RE = /\.replace(?:All)?\(\s*\/((?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n])+)\/[dgimsuvy]*\s*,\s*(?:""|''|``)\s*\)/g;
const ESC_TOKEN_RE = /\\x1b|\\u001b|\\033/;
const OSC_APC_DCS_RE = /(?:\\x1b|\\u001b|\\033)(?:\\\]|_|\\\[\\\]_|\[\\\]_|\[PX\^)/;
const GENERAL_CSI_RE = /(?:\\x1b|\\u001b|\\033)\\\[[^\n]*(?:\[0-9;\]|\[;0-9\]|\[0-\?\]|\[@-~\])/;
const TARGETED_COLOR_SGR_RE = /(?:38;|3\[0-9\]|9\[0-7\]|48;|4\[0-9\]|10\[0-7\])/;

function importTarget(normalizedPath) {
  return normalizedPath.startsWith("lib/") ? "./terminal-text.ts" : "../lib/terminal-text.ts";
}

export function checkTerminalTextSource(filePath, source) {
  const normalized = filePath.replace(/\\/g, "/");
  if (normalized === ALLOWED_FILE) return [];
  const target = importTarget(normalized);
  const violations = [];
  const lines = source.split(/\r?\n/);

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    const lineNumber = index + 1;

    if (DIRECT_STRIP_VT_RE.test(line)) {
      violations.push({
        file: normalized,
        line: lineNumber,
        rule: "direct-strip-vt",
        message: `Do not import stripVTControlCharacters directly (it misses Kitty APC, DCS, and spaced OSC 0 titles). Import stripTerminalText from "${target}" instead.`,
      });
    }

    if (LOCAL_STRIP_HELPER_RE.test(line)) {
      violations.push({
        file: normalized,
        line: lineNumber,
        rule: "local-strip-helper",
        message: `Do not reimplement stripAnsi/stripOsc8 locally. Import stripTerminalText or stripOsc8 from "${target}" instead.`,
      });
    }

    REPLACE_EMPTY_RE.lastIndex = 0;
    for (const match of line.matchAll(REPLACE_EMPTY_RE)) {
      const pattern = match[1];
      if (!ESC_TOKEN_RE.test(pattern)) continue;
      if (OSC_APC_DCS_RE.test(pattern)) {
        const helper = /(?:\\x1b|\\u001b|\\033)\\\]8;/.test(pattern) ? "stripOsc8" : "stripTerminalText";
        violations.push({
          file: normalized,
          line: lineNumber,
          rule: "inline-escape-strip",
          message: `Hand-rolled OSC/APC/DCS stripping regex. Import ${helper} from "${target}" instead so BEL/ST terminators and parameters are handled consistently.`,
        });
        continue;
      }
      if (GENERAL_CSI_RE.test(pattern) && !TARGETED_COLOR_SGR_RE.test(pattern)) {
        violations.push({
          file: normalized,
          line: lineNumber,
          rule: "inline-escape-strip",
          message: `Hand-rolled ANSI/CSI stripping regex. Import stripTerminalText from "${target}" instead so OSC, CSI, DCS, and APC sequences are all stripped.`,
        });
      }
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
    violations.push(...checkTerminalTextSource(rel, source));
  }
  return violations;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  const violations = checkRepo();
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.file}:${v.line}: [${v.rule}] ${v.message}`);
    }
    console.error(`\nFound ${violations.length} terminal-escape stripping violation(s).`);
    process.exit(1);
  }
}
