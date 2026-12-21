// Scaffolds modules/<module>/skills/<name>/SKILL.md from template/SKILL.md and adds the matching
// marketplace entry, a port of Python's skills.new. Errors go to stdout as `error: …`, like the
// reference, and every check runs before anything is written.
import { mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { asciiJson } from './pyformat.mts';
import { checkName, moduleNames, skillDirs, skillFolder } from './validate.mts';

const MARKET_REL = '.claude-plugin/marketplace.json';
const MAX_DESCRIPTION = 1024;

type MarketEntry = { name: string; source: string; description: string; category: string };

/** Python's str.replace: every occurrence of both placeholders, name first. */
function renderTemplate(template: string, name: string, description: string): string {
  return template.replaceAll('{{name}}', name).replaceAll('{{description}}', asciiJson(JSON.stringify(description)));
}

/** Python's list.sort(key=lambda p: p["name"]): code-unit order, never locale order. */
function byName(left: MarketEntry, right: MarketEntry): number {
  if (left.name < right.name) return -1;
  return left.name > right.name ? 1 : 0;
}

function checkDescription(description: string, errors: string[]): void {
  if ([...description].length > MAX_DESCRIPTION || description.includes('<') || description.includes('>')) {
    errors.push("description must be at most 1024 characters with no '<' or '>'");
  }
}

/** An empty or unknown module is an error that lists the modules there are. */
function checkModule(root: string, module: string, errors: string[]): void {
  const modules = moduleNames(root);
  if (!modules.includes(module)) errors.push(`--module must name one of: ${modules.join(', ')}`);
}

/** A skill of the same name in any module, including the target one, is an existing skill. */
function checkExisting(root: string, name: string, errors: string[]): void {
  const existing = skillDirs(root).find((skill) => skill.name === name);
  if (existing !== undefined) errors.push(`${skillFolder(existing.module, name)} already exists`);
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
  category: string,
  root: string,
  module: string,
  log: (line: string) => void = console.log,
): Promise<number> {
  const errors: string[] = [];
  checkName(name, 'name', errors);
  checkDescription(description, errors);
  checkModule(root, module, errors);
  checkExisting(root, name, errors);
  if (errors.length > 0) {
    for (const error of errors) log(`error: ${error}`);
    return 1;
  }

  const rel = skillFolder(module, name);
  const target = join(root, rel);
  const template = await readFile(join(root, 'template', 'SKILL.md'), 'utf8');
  mkdirSync(target, { recursive: true });
  await writeFile(join(target, 'SKILL.md'), renderTemplate(template, name, description), 'utf8');
  await addPlugin(root, { name, source: `./${rel}`, description, category });
  log(`Created ${rel}/SKILL.md and added it to ${MARKET_REL}`);
  return 0;
}
