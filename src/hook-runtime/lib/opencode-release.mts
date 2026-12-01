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
const CLOSING = /^---[ \t]*$/;
// The publisher writes the metadata key literally, as plain, double-quoted or single-quoted text; the
// guard in scripts/skills/pages.mts refuses escapes and explicit keys. The colon must end the key, so
// `metadata:legacy:` and `metadata:value` are different keys; the rest of the line (a comment, an
// anchor, a tag, a value) is ignored.
const HEADER = /^(?:"metadata"|'metadata'|metadata)[ \t]*:(?:[ \t]|$)/;
// A node property token (`&anchor`, `!tag`) and the whitespace that ends it.
const PROPERTY = /^[&!][^ \t]*[ \t]*/;
// A stamp value is double-quoted, single-quoted or plain. The key is a marketplace name, never a pattern.
const STAMP = new RegExp(`^${OPENCODE_STAMP_KEY}:[ \\t]*(?:"([^"]*)"|'([^']*)'|(\\S+))[ \\t]*$`);

const indentOf = (line: string): number => line.search(/[^ \t]/);

// The length of the node properties that lead a line's content (`&details owner:` starts its entry at
// 9), so a property-led mapping entry is not mistaken for a standalone property line.
function propertyPrefix(text: string): number {
  let at = 0;
  for (;;) {
    const match = PROPERTY.exec(text.slice(at));
    if (match === null || match[0].length === 0) return at;
    at += match[0].length;
  }
}

// A line's content under the header: 'scalar' for a block scalar or flow value, [indent, body] for a
// mapping entry, undefined for a blank line, a comment or a line holding only node properties.
function contentOf(line: string): 'scalar' | [number, string] | undefined {
  if (BLANK.test(line) || COMMENT.test(line)) return undefined;
  const indent = indentOf(line);
  const rest = line.slice(indent);
  const body = rest.slice(propertyPrefix(rest)).trimEnd();
  if (body === '' || body.startsWith('#')) return undefined;
  return /^[|>{[]/.test(body) ? 'scalar' : [indent, body];
}

// The stamp value on an entry line, or undefined when the line holds another entry.
function stampValue(body: string): string | undefined {
  const match = STAMP.exec(body);
  return match === null ? undefined : (match[1] ?? match[2] ?? match[3]);
}

// The first content line inside the block, with its index, or undefined when a top-level line or the
// end of the frontmatter comes first. Blank and comment lines say nothing, even at column zero; a
// scalar first says the metadata value is not a mapping.
function firstContent(lines: string[], start: number, end: number): [number, number, string] | 'scalar' | undefined {
  for (let i = start; i < end; i += 1) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    if (indentOf(line) === 0) return undefined;
    const content = contentOf(line);
    if (content === undefined) continue;
    return content === 'scalar' ? 'scalar' : [i, content[0], content[1]];
  }
  return undefined;
}

// The stamp on a direct child of the metadata mapping: the first entry line at the indentation of
// the block's first entry. Nested entries, block scalars and flow values are skipped, blank and
// comment lines say nothing, and the next top-level key ends the block.
function stampAmong(lines: string[], start: number, end: number): string | undefined {
  const first = firstContent(lines, start, end);
  if (first === undefined || first === 'scalar') return undefined;
  const [at, indent] = first;
  for (let i = at; i < end; i += 1) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    if (indentOf(line) === 0) return undefined;
    const content = contentOf(line);
    if (content === undefined || content === 'scalar') continue;
    if (content[0] !== indent) continue;
    const release = stampValue(content[1]);
    if (release !== undefined) return release;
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
  const header = lines.findIndex((line, i) => i > 0 && i < end && HEADER.test(line));
  if (header === -1) return undefined;
  return stampAmong(lines, header + 1, end);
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
