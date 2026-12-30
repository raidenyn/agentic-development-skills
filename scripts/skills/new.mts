// Scaffolds modules/<module>/skills/<name>/SKILL.md from the skill-authoring template and adds the
// matching marketplace entry, a port of Python's skills.new. Errors go to stdout as `error: …`, like
// the reference, and every check runs before anything is written.
import { mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { checkNewDescription, renderTemplate } from '../../modules/skill-authoring/api/lib/template.mts';
import { addToGroup } from './groups.mts';
import { checkName, moduleNames, skillDirs, skillFolder } from './validate.mts';

const MARKET_REL = '.claude-plugin/marketplace.json';
// Every skill of this repository is published under the repository's licence.
const LICENSE = 'MIT';

type MarketEntry = { name: string; source: string; description: string; category: string };

/** Python's list.sort(key=lambda p: p["name"]): code-unit order, never locale order. */
function byName(left: MarketEntry, right: MarketEntry): number {
  if (left.name < right.name) return -1;
  return left.name > right.name ? 1 : 0;
}

/** An empty or unknown module is an error that lists the modules there are. */
function checkModule(root: string, module: string, errors: string[]): void {
  const modules = moduleNames(root);
  if (!modules.includes(module)) errors.push(`--module must name one of: ${modules.join(', ')}`);
}

/** A skill of the same name in any module, a plugin of that name, or the reserved name is refused. */
function checkExisting(root: string, name: string, entries: MarketEntry[], errors: string[]): void {
  const existing = skillDirs(root).find((skill) => skill.name === name);
  if (existing !== undefined) errors.push(`${skillFolder(existing.module, name)} already exists`);
  else if (entries.some((entry) => entry.name === name)) {
    errors.push(`a plugin named '${name}' is already in ${MARKET_REL}`);
  }
  if (name === 'groups') {
    errors.push("skill name 'groups' is reserved: the OpenCode group catalogs use opencode/groups/");
  }
}

async function marketEntries(root: string): Promise<MarketEntry[]> {
  return JSON.parse(await readFile(join(root, MARKET_REL), 'utf8')).plugins ?? [];
}

/** The category the listed skills of the module share, else the module's name. */
function moduleCategory(entries: MarketEntry[], module: string): string {
  const prefix = `./modules/${module}/skills/`;
  const found = new Set(
    entries
      .filter((entry) => typeof entry.source === 'string' && entry.source.startsWith(prefix))
      .map((entry) => entry.category),
  );
  const [only] = found;
  return found.size === 1 && only !== undefined ? only : module;
}

/** Appends the plugin entry, sorts by name, and writes the marketplace with a trailing newline. */
async function addPlugin(root: string, entry: MarketEntry): Promise<void> {
  const path = join(root, MARKET_REL);
  const market: any = JSON.parse(await readFile(path, 'utf8'));
  if (!Object.hasOwn(market, 'plugins')) market.plugins = [];
  market.plugins.push(entry);
  market.plugins.sort(byName);
  await writeFile(path, `${JSON.stringify(market, null, 2)}\n`, 'utf8');
}

/** Scaffolds a skill folder in a module and its marketplace entry, returning 1 on any validation error. */
export async function newSkill(
  name: string,
  description: string,
  category: string | undefined,
  root: string,
  module: string,
  log: (line: string) => void = console.log,
): Promise<number> {
  const errors: string[] = [];
  checkName(name, 'name', errors);
  checkNewDescription(description, errors);
  checkModule(root, module, errors);
  const entries = await marketEntries(root);
  checkExisting(root, name, entries, errors);
  if (errors.length > 0) {
    for (const error of errors) log(`error: ${error}`);
    return 1;
  }

  const rel = skillFolder(module, name);
  const target = join(root, rel);
  mkdirSync(target, { recursive: true });
  await writeFile(join(target, 'SKILL.md'), renderTemplate(name, description, LICENSE), 'utf8');
  const chosen = category ?? moduleCategory(entries, module);
  await addPlugin(root, { name, source: `./${rel}`, description, category: chosen });
  await addToGroup(root, chosen, name);
  log(`Created ${rel}/SKILL.md and added it to ${MARKET_REL}`);
  return 0;
}
