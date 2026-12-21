// Validates modules/<module>/skills/<name>/SKILL.md and .claude-plugin/marketplace.json, a port of
// Python's skills.validate. Skill folders are found with statSync, so a symlinked folder is followed.
import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readFrontmatter } from './frontmatter.mts';
import { isMapping, pyStr } from './pyformat.mts';
import type { SkillDir } from './validate.types.mts';

const MODULES_REL = 'modules';
const MARKET_REL = '.claude-plugin/marketplace.json';

export const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*\n?$/;
export const SPEC_KEYS = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
export const RESERVED_PREFIXES = ['claude-', 'anthropic-', 'anthropics-', 'cc-plugin-'];
export const RESERVED_NAMES = new Set(['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods']);
export const MAX_SKILL_LINES = 500;

type Report = { errors: string[]; warnings: string[] };
type MarketEntry = { name?: unknown; source?: unknown; description?: unknown };

/** Python len() of a string: code points, not UTF-16 units. */
function length(value: string): number {
  return [...value].length;
}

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

/** Python's check_name: required, code-point length, character set, then the reserved names. */
export function checkName(name: unknown, where: string, errors: string[]): void {
  if (typeof name !== 'string' || name === '') {
    errors.push(`${where}: name is required`);
    return;
  }
  if (length(name) > 64) errors.push(`${where}: name '${name}' is longer than 64 characters`);
  if (!NAME_RE.test(name)) {
    errors.push(
      `${where}: name '${name}' must be lowercase a-z, 0-9 and single hyphens, with no leading or trailing hyphen`,
    );
  }
  if (RESERVED_NAMES.has(name) || RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) {
    errors.push(`${where}: name '${name}' is reserved by Claude Code for plugins`);
  }
}

function checkDescription(desc: unknown, where: string, errors: string[]): void {
  if (typeof desc !== 'string' || desc.trim() === '') {
    errors.push(`${where}: description is required`);
    return;
  }
  const chars = length(desc);
  if (chars > 1024) errors.push(`${where}: description is ${chars} characters (max 1024)`);
  if (desc.includes('<') || desc.includes('>')) {
    errors.push(`${where}: description must not contain '<' or '>'`);
  }
  if (!desc.startsWith('Use when')) errors.push(`${where}: description must start with "Use when"`);
}

function checkMetadata(meta: unknown, where: string, errors: string[]): void {
  if (meta === null || meta === undefined) return;
  const stringValues = isMapping(meta) && Object.values(meta).every((value) => typeof value === 'string');
  if (!stringValues) errors.push(`${where}: metadata must be a map of string values (quote numbers)`);
}

function checkFrontmatter(
  fm: Record<string, unknown>,
  dirName: string,
  where: string,
  text: string,
  report: Report,
): void {
  const { errors, warnings } = report;
  checkName(fm.name, where, errors);
  if (fm.name !== dirName) {
    errors.push(`${where}: name '${pyStr(fm.name)}' must match its directory '${dirName}'`);
  }
  checkDescription(fm.description, where, errors);
  checkMetadata(fm.metadata, where, errors);
  const extra = Object.keys(fm)
    .filter((key) => !SPEC_KEYS.has(key))
    .sort();
  if (extra.length > 0) {
    warnings.push(
      `${where}: non-spec keys ${pyStr(extra)} work in Claude Code but are rejected by claude.ai and the Skills API`,
    );
  }
  const lines = text.split('\n').length;
  if (lines > MAX_SKILL_LINES) {
    warnings.push(
      `${where}: ${lines} lines; consider moving detail into references/ (guideline is under ${MAX_SKILL_LINES})`,
    );
  }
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
  const frontmatter = await readFrontmatter(skillMd);
  if (frontmatter.error !== null || frontmatter.data === null) {
    report.errors.push(`${where}: ${frontmatter.error}`);
    return false;
  }
  checkFrontmatter(frontmatter.data, skill.name, where, frontmatter.text, report);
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

/** Checks every skill folder; returns each counted skill's name mapped to its first module. */
async function collectSkills(root: string, report: Report): Promise<Map<string, string>> {
  const modules = new Map<string, string>();
  const skills = skillDirs(root);
  for (const skill of skills) {
    if ((await checkSkill(skill, report)) && !modules.has(skill.name)) modules.set(skill.name, skill.module);
  }
  checkDuplicates(skills, report.errors);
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

function checkEntry(
  entry: MarketEntry,
  index: number,
  skills: Map<string, string>,
  listed: Set<string>,
  errors: string[],
): void {
  const name = entry.name;
  const where = `${MARKET_REL} plugins[${index}]`;
  checkName(name, where, errors);
  if (typeof name === 'string') listed.add(name);
  const module = typeof name === 'string' ? skills.get(name) : undefined;
  if (module === undefined) {
    // With no folder there is no module to name, so the source cannot be checked.
    errors.push(`${where}: no skill directory ${MODULES_REL}/*/skills/${pyStr(name)}/`);
  } else {
    const expected = `./${skillFolder(module, name as string)}`;
    if (entry.source !== expected) {
      errors.push(`${where}: source must be '${expected}', found '${pyStr(entry.source)}'`);
    }
  }
  if (!truthy(entry.description)) errors.push(`${where}: description is required`);
  if (Object.hasOwn(entry, 'version')) {
    errors.push(`${where}: remove 'version'; release versions exist only in the generated Pages marketplace`);
  }
}

function checkMarketplace(market: any, skills: Map<string, string>, errors: string[]): void {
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
}

/** Validates root, logging warnings, then errors, then the summary; returns 1 on any error. */
export async function validate(root: string, log: (line: string) => void = console.log): Promise<number> {
  const report: Report = { errors: [], warnings: [] };
  const skills = await collectSkills(root, report);
  const market = await readMarketplace(root, report.errors);
  checkMarketplace(market, skills, report.errors);
  for (const warning of report.warnings) log(`warning: ${warning}`);
  for (const error of report.errors) log(`error: ${error}`);
  log(`${skills.size} skill(s), ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
  return report.errors.length > 0 ? 1 : 0;
}
