// Validates modules/<module>/skills/<name>/SKILL.md and .claude-plugin/marketplace.json, a port of
// Python's skills.validate. The frontmatter reader and the convention checks come from the
// skill-authoring module's api/; this file keeps the marketplace and duplicate checks.
// Skill folders are found with statSync, so a symlinked folder is followed.
import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { checkFrontmatter, checkLicense, checkName } from '../../modules/skill-authoring/api/lib/conventions.mts';
import type { Report } from '../../modules/skill-authoring/api/lib/conventions.types.mts';
import { FRONTMATTER_PROBLEMS, readFrontmatter } from '../../modules/skill-authoring/api/lib/frontmatter.mts';
import { checkGroups, isGroupEntry } from './groups.mts';
import { isMapping, pyStr } from './pyformat.mts';
import type { SkillDir } from './validate.types.mts';

const MODULES_REL = 'modules';
const MARKET_REL = '.claude-plugin/marketplace.json';

export { checkName };

type MarketEntry = { name?: unknown; source?: unknown; description?: unknown };

/** Python truthiness, for the marketplace description check. */
function truthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isMapping(value)) return Object.keys(value).length > 0;
  return true;
}

function tryStat(path: string): ReturnType<typeof statSync> | null {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

function isDirectory(path: string): boolean {
  return tryStat(path)?.isDirectory() ?? false;
}

function isFile(path: string): boolean {
  return tryStat(path)?.isFile() ?? false;
}

/** The repo-relative folder of a skill, as messages and marketplace sources name it. */
export function skillFolder(module: string, name: string): string {
  return `${MODULES_REL}/${module}/skills/${name}`;
}

/** Checks one skill folder, returning true when it counts towards the summary. */
async function checkSkill(skill: SkillDir, report: Report): Promise<boolean> {
  const rel = skillFolder(skill.module, skill.name);
  const where = `${rel}/SKILL.md`;
  const skillMd = join(skill.dir, 'SKILL.md');
  if (!isFile(skillMd)) {
    report.errors.push(`${rel}: missing SKILL.md`);
    return false;
  }
  const text = await readFile(skillMd, 'utf8');
  const frontmatter = readFrontmatter(text);
  if (!frontmatter.ok) {
    report.errors.push(`${where}: ${FRONTMATTER_PROBLEMS[frontmatter.reason]}`);
    return false;
  }
  checkFrontmatter(frontmatter.data, skill.name, where, text.replaceAll('\r\n', '\n'), report, pyStr);
  checkLicense(frontmatter.data.license, where, report.errors);
  return true;
}

/** The entries of dir that are directories, sorted; a symlinked folder counts. */
function subdirs(dir: string): string[] {
  if (!isDirectory(dir)) return [];
  return readdirSync(dir)
    .filter((name) => isDirectory(join(dir, name)))
    .sort();
}

/** The module folder names under modules/, sorted. */
export function moduleNames(root: string): string[] {
  return subdirs(join(root, MODULES_REL));
}

/** Every skill folder at modules/<module>/skills/<name>, sorted by module, then name. */
export function skillDirs(root: string): SkillDir[] {
  return moduleNames(root).flatMap((module) => {
    const skills = join(root, MODULES_REL, module, 'skills');
    return subdirs(skills).map((name) => ({ module, name, dir: join(skills, name) }));
  });
}

/** Reports every skill name found in more than one module, naming each path. */
function checkDuplicates(skills: SkillDir[], errors: string[]): void {
  const paths = new Map<string, string[]>();
  for (const { module, name } of skills) paths.set(name, [...(paths.get(name) ?? []), skillFolder(module, name)]);
  for (const [name, found] of paths) {
    if (found.length > 1) errors.push(`skill '${name}' is in two modules: ${found.join(' and ')}`);
  }
}

/** `groups` would collide with the OpenCode group catalogs under opencode/groups/. */
function checkReserved(skills: SkillDir[], errors: string[]): void {
  if (skills.some((skill) => skill.name === 'groups')) {
    errors.push("skill name 'groups' is reserved: the OpenCode group catalogs use opencode/groups/");
  }
}

/** Checks every skill folder; returns each counted skill's name mapped to its first module. */
async function collectSkills(root: string, report: Report): Promise<Map<string, string>> {
  const modules = new Map<string, string>();
  const skills = skillDirs(root);
  for (const skill of skills) {
    if ((await checkSkill(skill, report)) && !modules.has(skill.name)) modules.set(skill.name, skill.module);
  }
  checkDuplicates(skills, report.errors);
  checkReserved(skills, report.errors);
  return modules;
}

async function readMarketplace(root: string, errors: string[]): Promise<any> {
  try {
    return JSON.parse(await readFile(join(root, MARKET_REL), 'utf8'));
  } catch (error) {
    errors.push(`${MARKET_REL}: cannot read: ${error instanceof Error ? error.message : String(error)}`);
    return { plugins: [] };
  }
}

/** A skill entry names its skill folder; a group entry is checked by checkGroups and lists no skill. */
function checkSkillSource(
  entry: MarketEntry,
  where: string,
  skills: Map<string, string>,
  listed: Set<string>,
  errors: string[],
): void {
  const name = entry.name;
  if (typeof name === 'string') listed.add(name);
  const module = typeof name === 'string' ? skills.get(name) : undefined;
  if (module === undefined) {
    // With no folder there is no module to name, so the source cannot be checked.
    errors.push(`${where}: no skill directory ${MODULES_REL}/*/skills/${pyStr(name)}/`);
    return;
  }
  const expected = `./${skillFolder(module, name as string)}`;
  if (entry.source !== expected) {
    errors.push(`${where}: source must be '${expected}', found '${pyStr(entry.source)}'`);
  }
}

function checkEntry(
  entry: MarketEntry,
  index: number,
  skills: Map<string, string>,
  listed: Set<string>,
  errors: string[],
): void {
  const where = `${MARKET_REL} plugins[${index}]`;
  checkName(entry.name, where, errors);
  if (!isGroupEntry(entry)) checkSkillSource(entry, where, skills, listed, errors);
  if (!truthy(entry.description)) errors.push(`${where}: description is required`);
  if (Object.hasOwn(entry, 'version')) {
    errors.push(`${where}: remove 'version'; release versions exist only in the generated Pages marketplace`);
  }
}

function checkMarketplace(root: string, market: any, skills: Map<string, string>, errors: string[]): void {
  const entries: MarketEntry[] = market?.plugins ?? [];
  const counts = new Map<unknown, number>();
  const listed = new Set<string>();
  entries.forEach((entry, index) => {
    // Python keys the count by the raw value, so null and the string "None" stay apart.
    const key = entry.name ?? null;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    checkEntry(entry, index, skills, listed, errors);
  });
  for (const [name, count] of counts) {
    if (count > 1) errors.push(`${MARKET_REL}: plugin '${pyStr(name)}' is listed ${count} times`);
  }
  const unlisted = [...skills.keys()].filter((name) => !listed.has(name)).sort();
  for (const name of unlisted) {
    errors.push(
      `${skillFolder(skills.get(name)!, name)}/: not listed in ${MARKET_REL} (add an entry, or create skills with: node scripts/skills.mts new)`,
    );
  }
  checkGroups(root, market, errors);
}

/** Validates root, logging warnings, then errors, then the summary; returns 1 on any error. */
export async function validate(root: string, log: (line: string) => void = console.log): Promise<number> {
  const report: Report = { errors: [], warnings: [] };
  const skills = await collectSkills(root, report);
  const market = await readMarketplace(root, report.errors);
  checkMarketplace(root, market, skills, report.errors);
  for (const warning of report.warnings) log(`warning: ${warning}`);
  for (const error of report.errors) log(`error: ${error}`);
  log(`${skills.size} skill(s), ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
  return report.errors.length > 0 ? 1 : 0;
}
