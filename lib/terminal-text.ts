import { stripVTControlCharacters } from "node:util";

const OSC8_RE = /\x1b\]8;(?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\)/g;
const TERMINAL_SEQUENCE_RE =
  /\x1b[\]_](?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\)|\x1b[PX^](?:[^\x1b]|\x1b(?!\\))*\x1b\\|\x1b\[[0-?]*[ -/]*[@-~]/g;
const C1_CONTROL_RE = /[\x90\x98\x9b\x9d\x9e\x9f]/;

/** Remove only OSC 8 hyperlinks (BEL or ST terminated, with or without params), keeping SGR styling. */
export function stripOsc8(text: string): string {
  if (!text || !text.includes("\x1b]8;")) return text;
  return text.replace(OSC8_RE, "");
}

/**
 * Strip all terminal escape sequences (OSC, APC/Kitty graphics, DCS/SOS/PM, CSI, and 2-byte/C1 VT).
 * Pre-strips ECMA-48 string and CSI sequences because node:util's stripVTControlCharacters
 * misses Kitty APC graphics, leaves DCS payloads behind, and splits spaced OSC 0 titles.
 */
export function stripTerminalText(text: string): string {
  if (!text) return "";
  if (!text.includes("\x1b") && !C1_CONTROL_RE.test(text)) return text;
  return stripVTControlCharacters(text.replace(TERMINAL_SEQUENCE_RE, ""));
}
