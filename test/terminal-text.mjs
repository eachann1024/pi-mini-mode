import assert from "node:assert/strict";
import { plain } from "../lib/agent-state.ts";
import { hideStatus } from "../lib/footer-tidy.ts";
import { stripOsc8, stripTerminalText } from "../lib/terminal-text.ts";
import { clean } from "../lib/transcript-notices.ts";
import { checkRepo, checkTerminalTextSource } from "../scripts/check-terminal-text.mjs";

const cases = [
  ["plain text", "hello world", "hello world"],
  ["empty string", "", ""],
  ["SGR colors", "\x1b[1;38;2;94;156;255mhello\x1b[0m", "hello"],
  ["CSI private sync update", "\x1b[?2026lhello\x1b[?2026h", "hello"],
  ["CSI cursor save/restore", "\x1b[shello\x1b[u", "hello"],
  ["CSI erase screen", "\x1b[2Jclean", "clean"],
  ["OSC 8 BEL", "\x1b]8;;https://example.com\x07link\x1b]8;;\x07", "link"],
  ["OSC 8 ST", "\x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\", "link"],
  ["OSC 8 params ST", "\x1b]8;id=abc;file:///a%20b\x1b\\click\x1b]8;;\x1b\\", "click"],
  ["two ST OSC 8 links", "\x1b]8;;https://a\x1b\\one\x1b]8;;\x1b\\ and \x1b]8;;https://b\x1b\\two\x1b]8;;\x1b\\", "one and two"],
  ["OSC 0 BEL with spaces", "\x1b]0;window title\x07body", "body"],
  ["OSC 0 ST with spaces", "\x1b]0;window title\x1b\\body", "body"],
  ["Kitty APC graphic", "\x1b_Ga=T,f=100;iVBORw0KGgo=\x1b\\after", "after"],
  ["Pi cursor marker APC", "\x1b_pi:c\x07text", "text"],
  ["DCS Sixel", "\x1bPq#0;2;0;0;0\x1b\\text", "text"],
  ["2-byte ESC", "\x1b(Bhello\x1b7", "hello"],
  ["C1 CSI", "\x9b31mred\x9b0m", "red"],
];

for (const [label, input, expected] of cases) {
  assert.equal(stripTerminalText(input), expected, label);
}

assert.equal(
  stripOsc8("\x1b[31m\x1b]8;id=1;https://example.com\x1b\\red link\x1b]8;;\x1b\\\x1b[0m"),
  "\x1b[31mred link\x1b[0m",
  "stripOsc8 removes ST-terminated parameterized links while keeping SGR",
);
assert.equal(
  stripOsc8("\x1b[32m\x1b]8;;file:///tmp/a.png\x07img\x1b]8;;\x07\x1b[0m"),
  "\x1b[32mimg\x1b[0m",
  "stripOsc8 removes BEL-terminated links while keeping SGR",
);

// Regressions for real past bugs caught when unifying escape stripping:
assert.equal(
  plain("\x1b]8;;https://example.com\x1b\\hello\x1b]8;;\x1b\\"),
  "hello",
  "agent-state plain() must not swallow visible text inside ST-terminated OSC 8 links",
);
assert.equal(
  plain("\x1b_Ga=T,f=100;AAAA\x1b\\done"),
  "done",
  "agent-state plain() strips Kitty APC graphics",
);
assert.equal(
  hideStatus("custom", "\x1b]8;;file:///tmp/x\x07 · \x1b]8;;\x07"),
  true,
  "footer-tidy hideStatus() treats OSC 8 links around punctuation-only text as empty",
);
assert.equal(
  hideStatus("custom", "\x1b[2K · "),
  true,
  "footer-tidy hideStatus() strips non-SGR CSI sequences before checking emptiness",
);
assert.equal(
  clean("\x1b]0;window title\x07\x1b_Ga=T;AAAA\x1b\\ready"),
  "ready",
  "transcript-notices clean() strips spaced OSC 0 titles and Kitty APC sequences",
);

// Prove the lint rule catches every real historical weed pattern and names the fix:
const historicalWeeds = [
  [
    "lib/agent-state.ts",
    'export const plain = (text: string) => text.replace(/\\x1b\\][^\\x07]*(?:\\x07|\\x1b\\\\)/g, "").replace(/\\x1b\\[[0-?]*[ -/]*[@-~]/g, "").trim();',
    2,
  ],
  [
    "lib/footer-tidy.ts",
    'function stripAnsi(text: string): string {\n  return String(text || "").replace(/\\x1b\\[[0-9;]*m/g, "");\n}',
    2,
  ],
  [
    "extensions/footer-status.ts",
    'const hideStartupLine = (line: string) => line.replace(/\\x1b\\[[0-9;]*m/g, "").includes("No models match pattern");',
    1,
  ],
  [
    "lib/update-banner.ts",
    'function stripOsc8(text: string): string {\n  return text.replace(/\\x1b\\]8;;[^\\x07]*\\x07/g, "");\n}',
    2,
  ],
  [
    "lib/input-editor-paths.ts",
    'leading => leading.replace(/\\x1b\\]8;[^\\x07\\x1b]*(?:\\x07|\\x1b\\\\)/g, "")',
    1,
  ],
  [
    "lib/footer-line.ts",
    'import { stripVTControlCharacters } from "node:util";',
    1,
  ],
];

for (const [file, snippet, expectedCount] of historicalWeeds) {
  const violations = checkTerminalTextSource(file, snippet);
  assert.equal(violations.length, expectedCount, `${file} should trigger ${expectedCount} violation(s)`);
  for (const v of violations) {
    assert.match(v.message, /terminal-text\.ts/, `${file} violation message must name the fix`);
  }
}

// Legitimate targeted SGR styling/restoration and the canonical module itself must pass:
assert.deepEqual(
  checkTerminalTextSource(
    "lib/minimal-markdown.ts",
    'const emphasis = (text: string) => base.heading(text.replace(/\\x1b\\[(?:38;(?:2;\\d+;\\d+;\\d+|5;\\d+)|3[0-9]|9[0-7])m/g, ""));',
  ),
  [],
  "targeted foreground SGR stripping is allowed",
);
assert.deepEqual(
  checkTerminalTextSource(
    "lib/link-hover.ts",
    'let label = highlight(slice.replace(/\\x1b\\[(?:4[0-9]|10[0-7]|48;(?:2;\\d+;\\d+;\\d+|5;\\d+))m/g, ""));',
  ),
  [],
  "targeted background SGR stripping is allowed",
);
assert.deepEqual(
  checkTerminalTextSource(
    "lib/minimal-theme.ts",
    'return background + line.replace(/\\x1b\\[(?:0|49)?m/g, reset => reset + background) + "\\x1b[49m";',
  ),
  [],
  "reset-replaying SGR transforms are allowed",
);
assert.deepEqual(
  checkTerminalTextSource(
    "lib/terminal-text.ts",
    'import { stripVTControlCharacters } from "node:util";\nexport function stripOsc8(t: string) { return t; }',
  ),
  [],
  "canonical module is exempt",
);
assert.deepEqual(checkRepo(), [], "repository has zero terminal-escape stripping violations");

console.log("terminal-text check ok");
