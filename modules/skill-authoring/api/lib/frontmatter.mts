// Reads a SKILL.md frontmatter block without a YAML parser. It reads only forms whose meaning no YAML
// reader disputes: top-level `key: value` lines, plain single-line values that start with a letter and
// are no YAML 1.1 boolean or null word, double-quoted values with the JSON escapes, single-quoted
// values, and one indented level of those under `metadata`. Anything else is `unreadable`; it never guesses.
// Its callers are the tool's check, and the repository's validator and release stamp read-back. It takes
// the text and reads no file.
import type { FrontmatterResult } from './frontmatter.types.mts';

/** The message for each result that is not a reading, the same for every caller. */
export const FRONTMATTER_PROBLEMS: { missing: string; unreadable: string } = {
  missing: "frontmatter is missing or not delimited by '---'",
  unreadable: 'frontmatter uses YAML this check does not read',
};

const MISSING: FrontmatterResult = { ok: false, reason: 'missing' };
const UNREADABLE: FrontmatterResult = { ok: false, reason: 'unreadable' };

const TOP = /^([A-Za-z][A-Za-z0-9_-]*):(?: +(.*))?$/;
const NESTED = /^( +)([A-Za-z][A-Za-z0-9_-]*):(?: +(.*))?$/;
const DOUBLE = /^"(?:[^"\\]|\\.)*"$/;
const SINGLE = /^'(?:[^']|'')*'$/;
const YAML_WORDS = new Set(['y', 'n', 'yes', 'no', 'on', 'off', 'true', 'false', 'null']);

type Map = Record<string, unknown>;

/** A key YAML 1.1 reads as a string: no boolean or null word. */
function isKey(key: string): boolean {
  return !YAML_WORDS.has(key.toLowerCase());
}

function plain(raw: string): string | null {
  if (!/^\p{L}/u.test(raw) || YAML_WORDS.has(raw.toLowerCase())) return null;
  if (raw.includes(': ') || raw.includes(' #') || raw.endsWith(':')) return null;
  return raw;
}

function doubleQuoted(raw: string): string | null {
  if (!DOUBLE.test(raw)) return null;
  try {
    return JSON.parse(raw) as string;
  } catch {
    return null;
  }
}

/** One value in a supported form, with trailing spaces already cut; null when it is not one. */
function readValue(raw: string): string | null {
  if (raw.startsWith('"')) return doubleQuoted(raw);
  if (raw.startsWith("'")) return SINGLE.test(raw) ? raw.slice(1, -1).replaceAll("''", "'") : null;
  return plain(raw);
}

/** Sets key to the value of raw in map, refusing a duplicate key, a YAML word key or an unread value. */
function setValue(map: Map, key: string, raw: string): boolean {
  if (!isKey(key) || Object.hasOwn(map, key)) return false;
  const value = readValue(raw);
  if (value === null) return false;
  map[key] = value;
  return true;
}

/** The indented `key: value` lines from start, all at one indent; null on anything else or none. */
function readNested(lines: string[], start: number): { map: Map; next: number } | null {
  const map: Map = {};
  let indent: string | null = null;
  let i = start;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (line === '') continue;
    if (!line.startsWith(' ')) break;
    const match = NESTED.exec(line);
    if (match === null || match[3] === undefined) return null;
    indent ??= match[1]!;
    if (match[1] !== indent || !setValue(map, match[2]!, match[3])) return null;
  }
  return indent === null ? null : { map, next: i };
}

/** Reads the top-level line at i into data; the index of the next line, or -1 when it is not supported. */
function readLine(lines: string[], i: number, data: Map): number {
  const line = lines[i]!;
  if (line === '') return i + 1;
  const match = TOP.exec(line);
  if (match === null) return -1;
  if (match[2] !== undefined) return setValue(data, match[1]!, match[2]) ? i + 1 : -1;
  if (match[1] !== 'metadata' || Object.hasOwn(data, 'metadata')) return -1;
  const nested = readNested(lines, i + 1);
  if (nested === null) return -1;
  data.metadata = nested.map;
  return nested.next;
}

/** The block's lines as a map; null when any line is not a supported form. */
function readLines(lines: string[]): Map | null {
  const data: Map = {};
  for (let i = 0; i < lines.length; ) {
    i = readLine(lines, i, data);
    if (i === -1) return null;
  }
  return data;
}

/** The lines between the opening and closing `---`, trailing spaces cut; a result when there are none. */
function blockLines(text: string): string[] | FrontmatterResult {
  if (text.startsWith('\ufeff')) return UNREADABLE;
  const normalized = text.replaceAll('\r\n', '\n');
  if (!normalized.startsWith('---\n')) return MISSING;
  const lines = normalized.slice(4).split('\n');
  // A closing line counts only after the opening line's line break, so a `---` right after the opening
  // one closes nothing; that first line is then read as content.
  const end = lines.findIndex((line, i) => i > 0 && line.startsWith('---'));
  if (end === -1) return MISSING;
  const block = lines.slice(0, end);
  if (lines[end] !== '---' || block.some((line) => /[\t\r]/.test(line))) return UNREADABLE;
  return block.map((line) => line.replace(/ +$/, ''));
}

/** The frontmatter of a SKILL.md's text: its data, or why it cannot be read. */
export function readFrontmatter(text: string): FrontmatterResult {
  const lines = blockLines(text);
  if (!Array.isArray(lines)) return lines;
  const data = readLines(lines);
  return data === null ? UNREADABLE : { ok: true, data };
}
