// The OpenCode skill cache (design D5): the newest release stamped into a published SKILL.md under
// $XDG_CACHE_HOME/opencode/skills, or undefined when the cache holds no release. Never throws: any
// unreadable folder or file just says nothing about the release.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isRegularFile } from '../../shared/lib/telemetry.mts';
import { SKILL_MARKETPLACE } from './claude-release.mts';
import { newestRelease } from './release.mts';

export const OPENCODE_STAMP_KEY = `${SKILL_MARKETPLACE}-release`;

const SKILL_FILE = 'SKILL.md';
const MAX_CATALOGS = 32;
const MAX_SKILLS = 256;
// One budget for the whole walk: a cache with many catalogs must not turn into unbounded reads.
const MAX_READS = 512;
const MAX_SKILL_BYTES = 65536;

const BLANK = /^[ \t]*$/;
const COMMENT = /^[ \t]*#/;
const EXPLICIT = /^\?(?:[ \t]|$)/;
const CLOSING = /^---[ \t]*$/;
// A node property token: an anchor (`&a`) or a tag (`!!map`).
const PROPERTY = /^[&!][^ \t]*$/;
// A stamp value is double-quoted, single-quoted or plain. The key is a marketplace name, never a pattern.
const STAMP = new RegExp(`^${OPENCODE_STAMP_KEY}:[ \\t]*(?:"([^"]*)"|'([^']*)'|(\\S+))[ \\t]*$`);
const SIMPLE_ESCAPES: Record<string, string> = {
  '\\': '\\',
  '"': '"',
  '/': '/',
  n: '\n',
  t: '\t',
  r: '\r',
  '0': '\0',
};

const indentOf = (line: string): number => line.search(/[^ \t]/);

// The text before a trailing ` # comment`, respecting quoted scalars.
function withoutComment(text: string): string {
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote === '"' && char === '\\') i += 1;
    else if (quote !== '' && char === quote) quote = '';
    else if (quote === '' && (char === '"' || char === "'")) quote = char;
    else if (quote === '' && char === '#' && (i === 0 || /[ \t]/.test(text[i - 1]))) return text.slice(0, i);
  }
  return text;
}

// True when a line holds a standalone node property (`&anchor`, `!!tag`), comment and all. The raw
// text decides: a comment can hold an apostrophe that would unbalance a quoted-scalar scan.
const propertyLine = (line: string): boolean => /^[&!]/.test(line.trimStart());

// True when the text after a key's `:` starts a block mapping: nothing, or only node properties
// before an optional `#` comment. Tokens are read raw for the same reason as a property line.
function startsBlock(rest: string): boolean {
  for (const token of rest.trim().split(/[ \t]+/)) {
    if (token === '') continue;
    if (token.startsWith('#')) return true;
    if (!PROPERTY.test(token)) return false;
  }
  return true;
}

// True when a compact value starts a block mapping entry (`key: …`) rather than a scalar, a block
// scalar indicator (`|`, `>`) or a flow collection.
function compactMapping(text: string): boolean {
  if (/^[|>{[]/.test(text) || text.startsWith('"') || text.startsWith("'")) return false;
  return plainColon(text) !== -1;
}

// A YAML double-quoted escape at `at` (the backslash), as [decoded text, index past the escape].
function decodeEscape(text: string, at: number): [string, number] | undefined {
  const name = text[at + 1];
  const simple = Object.hasOwn(SIMPLE_ESCAPES, name) ? SIMPLE_ESCAPES[name] : undefined;
  if (simple !== undefined) return [simple, at + 2];
  const width = name === 'x' ? 2 : name === 'u' ? 4 : name === 'U' ? 8 : 0;
  const digits = text.slice(at + 2, at + 2 + width);
  if (width === 0 || digits.length !== width || !/^[0-9A-Fa-f]+$/.test(digits)) return undefined;
  const point = Number.parseInt(digits, 16);
  return point <= 0x10ffff ? [String.fromCodePoint(point), at + 2 + width] : undefined;
}

// A quoted scalar at the start of text: [decoded value, index just past the closing quote].
function singleQuoted(text: string): [string, number] | undefined {
  let value = '';
  for (let i = 1; i < text.length; i += 1) {
    if (text[i] !== "'") {
      value += text[i];
      continue;
    }
    if (text[i + 1] !== "'") return [value, i + 1];
    value += "'";
    i += 1;
  }
  return undefined;
}

function doubleQuoted(text: string): [string, number] | undefined {
  let value = '';
  let i = 1;
  while (i < text.length) {
    if (text[i] === '"') return [value, i + 1];
    if (text[i] !== '\\') {
      value += text[i];
      i += 1;
      continue;
    }
    const decoded = decodeEscape(text, i);
    if (decoded === undefined) return undefined;
    value += decoded[0];
    i = decoded[1];
  }
  return undefined;
}

// The index of the `:` that ends a plain key: a colon followed by a blank or the line end.
function plainColon(text: string): number {
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === ':' && (i + 1 === text.length || /[ \t]/.test(text[i + 1]))) return i;
  }
  return -1;
}

// The decoded text of a key written without its `:` on the same line.
function keyText(text: string): string | undefined {
  const body = withoutComment(text).trim();
  if (body === '') return undefined;
  if (!body.startsWith('"') && !body.startsWith("'")) return body;
  return (body.startsWith('"') ? doubleQuoted(body) : singleQuoted(body))?.[0];
}

// An implicit mapping entry at the start of a line: [decoded key, text after its `:`].
function keyValue(line: string): [string, string] | undefined {
  const body = line.slice(Math.max(0, indentOf(line)));
  if (body.startsWith('"') || body.startsWith("'")) {
    const parsed = body.startsWith('"') ? doubleQuoted(body) : singleQuoted(body);
    if (parsed === undefined) return undefined;
    const rest = body.slice(parsed[1]);
    const match = /^[ \t]*:/.exec(rest);
    return match === null ? undefined : [parsed[0], rest.slice(match[0].length)];
  }
  const colon = plainColon(body);
  return colon === -1 ? undefined : [body.slice(0, colon).trimEnd(), body.slice(colon + 1)];
}

// The next line from start that is neither blank nor a comment, or -1.
function nextLine(lines: string[], start: number, end: number): number {
  for (let i = start; i < end; i += 1) {
    if (!BLANK.test(lines[i]) && !COMMENT.test(lines[i])) return i;
  }
  return -1;
}

// An explicit key's decoded text and the line holding its `:`, or undefined when the pair is unreadable.
function explicitPair(lines: string[], at: number, end: number): [string, number] | undefined {
  const inline = withoutComment(lines[at].replace(/^\?/, '')).trim();
  const keyLine = inline === '' ? nextLine(lines, at + 1, end) : at;
  if (keyLine === -1) return undefined;
  const name = keyText(inline === '' ? lines[keyLine] : inline);
  if (name === undefined) return undefined;
  const colon = nextLine(lines, keyLine + 1, end);
  if (colon === -1 || !/^[ \t]*:/.test(lines[colon])) return undefined;
  return [name, colon];
}

// Where an explicit key's value begins: after its `:` line, plus the column a compact first entry
// starts at (or -1 when the first real child decides the indent). Undefined when the value is a
// scalar or a block scalar, which cannot hold mapping children.
function colonChildren(lines: string[], colon: number): [number, number] | undefined {
  const colonAt = lines[colon].indexOf(':');
  const rest = lines[colon].slice(colonAt + 1);
  if (startsBlock(rest)) return [colon + 1, -1];
  if (!compactMapping(withoutComment(rest).trim())) return undefined;
  return [colon + 1, colonAt + 1 + Math.max(0, indentOf(rest))];
}

// What an explicit key at `at` says: the metadata children it holds, the line to resume scanning
// from when it names something else, or undefined when its value is not a block mapping.
function explicitHeader(lines: string[], at: number, end: number): [number, number] | number | undefined {
  const pair = explicitPair(lines, at, end);
  if (pair === undefined) return at + 1;
  if (pair[0] !== 'metadata') return pair[1] + 1;
  return colonChildren(lines, pair[1]);
}

// Where the metadata value's children begin: [first line, child indent or -1 to derive it].
// Undefined when the frontmatter has no top-level metadata key or its value is not a block mapping.
function metadataHeader(lines: string[], end: number): [number, number] | undefined {
  let i = 1;
  while (i < end) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line) || indentOf(line) !== 0) {
      i += 1;
      continue;
    }
    if (EXPLICIT.test(line)) {
      const found = explicitHeader(lines, i, end);
      if (typeof found === 'number') {
        i = found;
        continue;
      }
      return found;
    }
    const entry = keyValue(line);
    if (entry === undefined || entry[0] !== 'metadata') {
      i += 1;
      continue;
    }
    // A flow mapping or a scalar cannot hold the stamp; the publisher refuses to stamp one.
    return startsBlock(entry[1]) ? [i + 1, -1] : undefined;
  }
  return undefined;
}

// The indent of the first real mapping entry in the block, skipping blanks, comments and property
// lines, or -1 when the next top-level key comes first.
function childIndent(lines: string[], start: number, end: number): number {
  for (let i = start; i < end; i += 1) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    const indent = indentOf(line);
    if (indent === 0) return -1;
    if (propertyLine(line)) continue;
    return indent;
  }
  return -1;
}

// A stamp counts only as a direct child of the metadata mapping: a nested mapping or a block scalar's
// content sits deeper than the first entry, and the next top-level key ends the block.
function stampInBlock(lines: string[], start: number, end: number, fixed: number): string | undefined {
  const indent = fixed === -1 ? childIndent(lines, start, end) : fixed;
  if (indent === -1) return undefined;
  for (let i = start; i < end; i += 1) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    const lineIndent = indentOf(line);
    if (lineIndent === 0) return undefined;
    if (propertyLine(line) || lineIndent !== indent) continue;
    const match = STAMP.exec(line.slice(lineIndent));
    if (match !== null) return match[1] ?? match[2] ?? match[3];
  }
  return undefined;
}

// Only the frontmatter's top-level `metadata:` block counts: a `metadata:` in the body and a
// stamp-shaped line outside the frontmatter say nothing about the release.
function stampOf(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return undefined;
  const end = lines.findIndex((line, i) => i > 0 && CLOSING.test(line));
  if (end === -1) return undefined;
  const header = metadataHeader(lines, end);
  if (header === undefined) return undefined;
  return stampInBlock(lines, header[0], end, header[1]);
}

// $XDG_CACHE_HOME when set, else .cache under the home folder (the host's own rule).
function cacheRoot(env: NodeJS.ProcessEnv): string {
  const base = env.XDG_CACHE_HOME || join(env.HOME || homedir(), '.cache');
  return join(base, 'opencode', 'skills');
}

// The folder names under `path`, sorted and capped; an unreadable path, or a file in its place, is empty.
function listDirs(path: string, cap: number): string[] {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .slice(0, cap);
  } catch {
    return [];
  }
}

function readSkill(path: string): string | undefined {
  // A FIFO or device would block the read forever, and a folder or link to one is not a skill file.
  if (!isRegularFile(path)) return undefined;
  try {
    if (statSync(path).size > MAX_SKILL_BYTES) return undefined;
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

function stampedReleases(cache: string): string[] {
  const values: string[] = [];
  let reads = 0;
  for (const catalog of listDirs(cache, MAX_CATALOGS)) {
    for (const skill of listDirs(join(cache, catalog), MAX_SKILLS)) {
      if (reads >= MAX_READS) return values;
      reads += 1;
      const text = readSkill(join(cache, catalog, skill, SKILL_FILE));
      const release = text === undefined ? undefined : stampOf(text);
      if (release !== undefined) values.push(release);
    }
  }
  return values;
}

/** The newest release stamped into a cached SKILL.md, else undefined. Never throws. */
export function opencodeSkillRelease(env: NodeJS.ProcessEnv = process.env): string | undefined {
  try {
    return newestRelease(stampedReleases(cacheRoot(env)));
  } catch {
    return undefined;
  }
}
