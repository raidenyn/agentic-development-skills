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
// The top-level metadata header, in every form the publisher keeps: a plain, double-quoted or
// single-quoted key, with an optional trailing comment.
const METADATA = /^(?:metadata|"metadata"|'metadata'):(?:[ \t]+#.*)?[ \t]*$/;
// A stamp value is double-quoted, single-quoted or plain. The key is a marketplace name, never a pattern.
const STAMP = new RegExp(`^${OPENCODE_STAMP_KEY}:[ \\t]*(?:"([^"]*)"|'([^']*)'|(\\S+))[ \\t]*$`);

const indentOf = (line: string): number => line.search(/[^ \t]/);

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

// The indentation of the metadata mapping's first child, or -1 when the block holds none. Blank and
// comment lines say nothing about the block, and the next top-level key ends it.
function childIndent(lines: string[], start: number, end: number): number {
  for (let i = start; i < end; i += 1) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    return /^[ \t]/.test(line) ? indentOf(line) : -1;
  }
  return -1;
}

// A stamp counts only as a direct child of the metadata mapping: a nested mapping or a block scalar's
// content sits deeper than the first child, and the next top-level key ends the block.
function stampInBlock(lines: string[], start: number, end: number): string | undefined {
  const indent = childIndent(lines, start, end);
  if (indent === -1) return undefined;
  for (let i = start; i < end; i += 1) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    if (!/^[ \t]/.test(line)) return undefined;
    if (indentOf(line) !== indent) continue;
    const match = STAMP.exec(line.slice(indent));
    if (match !== null) return match[1] ?? match[2] ?? match[3];
  }
  return undefined;
}

// Only the frontmatter's top-level `metadata:` block counts: a `metadata:` in the body and a
// stamp-shaped line outside the frontmatter say nothing about the release.
function stampOf(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return undefined;
  const end = lines.indexOf('---', 1);
  if (end === -1) return undefined;
  const header = lines.findIndex((line, i) => i > 0 && i < end && METADATA.test(line));
  if (header === -1) return undefined;
  return stampInBlock(lines, header + 1, end);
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
