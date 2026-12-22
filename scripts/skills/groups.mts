// What a skill group is: a marketplace entry whose source is ./groups/<name>, with a manifest there that
// depends on the skills whose category is the group's name (design D1 to D3 of group-marketplace-skills).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Group } from './groups.types.mts';
import { isMapping, pyStr } from './pyformat.mts';

export const GROUPS_REL = 'groups';
const MARKET_REL = '.claude-plugin/marketplace.json';
const SOURCE_PREFIX = `./${GROUPS_REL}/`;

type Entry = { name?: unknown; source?: unknown; category?: unknown; description?: unknown };

/** The repo-relative path of a group's manifest. */
export const groupManifest = (name: string): string => `${GROUPS_REL}/${name}/.claude-plugin/plugin.json`;

export function isGroupEntry(entry: { source?: unknown }): boolean {
  return typeof entry?.source === 'string' && entry.source.startsWith(SOURCE_PREFIX);
}

const entriesOf = (market: any): Entry[] => market?.plugins ?? [];

/** The names of the skills in the group, sorted by code unit. */
function membersOf(market: any, group: string): string[] {
  return entriesOf(market)
    .filter((entry) => !isGroupEntry(entry) && entry.category === group)
    .map((entry) => String(entry.name))
    .sort();
}

/** The groups of a marketplace, in the order of their entries. */
export function marketGroups(market: any): Group[] {
  return entriesOf(market)
    .filter(isGroupEntry)
    .map((entry) => {
      const name = String(entry.name);
      return { name, description: String(entry.description ?? ''), skills: membersOf(market, name) };
    });
}

/** The manifest as parsed JSON, or the reason it cannot be read. */
function readManifest(root: string, name: string): { value: unknown } | { reason: string } {
  try {
    return { value: JSON.parse(readFileSync(join(root, groupManifest(name)), 'utf8')) };
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
}

const holdsExactly = (value: unknown): value is Record<string, unknown> =>
  isMapping(value) && Object.keys(value).sort().join() === 'dependencies,name';

/** Checks the manifest of a group whose members are `members`; an empty list skips the comparison. */
function checkManifest(root: string, name: string, members: string[], errors: string[]): void {
  const path = groupManifest(name);
  const read = readManifest(root, name);
  if ('reason' in read) {
    errors.push(`${path}: cannot read: ${read.reason}`);
    return;
  }
  if (!holdsExactly(read.value)) {
    errors.push(`${path}: must hold exactly 'name' and 'dependencies'`);
    return;
  }
  if (read.value.name !== name) errors.push(`${path}: name must be '${name}'`);
  if (members.length > 0 && JSON.stringify(read.value.dependencies) !== JSON.stringify(members)) {
    errors.push(`${path}: dependencies must be the skills with the category '${name}': ${members.join(', ')}`);
  }
}

function checkGroup(root: string, market: any, entry: Entry, where: string, errors: string[]): void {
  // A name that is no string is already reported, and there is no manifest to name.
  if (typeof entry.name !== 'string') return;
  const name = entry.name;
  if (entry.source !== `${SOURCE_PREFIX}${name}`) {
    errors.push(`${where}: source must be '${SOURCE_PREFIX}${name}', found '${pyStr(entry.source)}'`);
  }
  if (entry.category !== name) errors.push(`${where}: category must be '${name}'`);
  const members = membersOf(market, name);
  if (members.length === 0) errors.push(`${where}: no skill has the category '${name}'`);
  checkManifest(root, name, members, errors);
}

/** The folder names under groups/, sorted; none when there is no groups/. */
function groupFolders(root: string): string[] {
  const dir = join(root, GROUPS_REL);
  try {
    return readdirSync(dir)
      .filter((name) => statSync(join(dir, name)).isDirectory())
      .sort();
  } catch {
    return [];
  }
}

/** Adds a finding for every group entry that breaks a rule and every group folder without an entry. */
export function checkGroups(root: string, market: any, errors: string[]): void {
  const listed = new Set<unknown>();
  entriesOf(market).forEach((entry, index) => {
    if (!isGroupEntry(entry)) return;
    listed.add(entry.name);
    checkGroup(root, market, entry, `${MARKET_REL} plugins[${index}]`, errors);
  });
  for (const name of groupFolders(root)) {
    if (!listed.has(name)) errors.push(`${GROUPS_REL}/${name}/: not listed in ${MARKET_REL}`);
  }
}

/** Adds the skill to the group's manifest; a category that names no group has none. */
export async function addToGroup(root: string, category: string, skill: string): Promise<void> {
  const path = join(root, groupManifest(category));
  if (!existsSync(path)) return;
  const manifest: any = JSON.parse(await readFile(path, 'utf8'));
  manifest.dependencies = [...manifest.dependencies, skill].sort();
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}
