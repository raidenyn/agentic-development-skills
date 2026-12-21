// Loads modules/<name>/module.json and modules/repo.json and checks exactly the fields, types and
// values the module-structure spec gives. Every problem is a `files` finding naming the field.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding } from './finding.types.mts';
import type { Manifest, ModuleSet, RepoManifest } from './manifest.types.mts';

export const MODULES_DIR = 'modules';
export const REPO_FILE = 'modules/repo.json';
export const LAYERS = ['foundation', 'checks', 'workflow', 'onboarding'] as const;

const TOP_FIELDS = ['name', 'description', 'layer', 'uses', 'external', 'offers', 'specs', 'tools', 'misplaced'];
const OFFER_FIELDS = ['api', 'contracts', 'extensionPoints'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const hasExactly = (v: Record<string, unknown>, keys: readonly string[], optional: readonly string[] = []): boolean =>
  keys.every((k) => k in v) && Object.keys(v).every((k) => keys.includes(k) || optional.includes(k));

/** Reads a JSON file; undefined when it does not parse. */
function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/** Folder names under modules/ that hold a module.json. */
export function moduleFolders(root: string): string[] {
  const dir = join(root, MODULES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory() && existsSync(join(dir, name, 'module.json')))
    .sort();
}

function checkTop(m: Record<string, unknown>, folder: string, bad: (target: string) => void): void {
  for (const key of Object.keys(m)) if (!TOP_FIELDS.includes(key)) bad(key);
  if (typeof m.name !== 'string' || m.name !== folder) bad('name');
  if (typeof m.description !== 'string') bad('description');
  if (!(LAYERS as readonly string[]).includes(m.layer as string)) bad('layer');
  for (const key of ['uses', 'external', 'specs']) if (!isStrings(m[key])) bad(key);
}

function checkOffers(offers: unknown, bad: (target: string) => void): void {
  if (!isObject(offers) || !hasExactly(offers, OFFER_FIELDS)) {
    bad('offers');
    return;
  }
  if (!isStrings(offers.api)) bad('offers.api');
  if (!isStrings(offers.contracts)) bad('offers.contracts');
  const points = offers.extensionPoints;
  const pointOk = (p: unknown) =>
    isObject(p) &&
    hasExactly(p, ['name', 'description']) &&
    typeof p.name === 'string' &&
    typeof p.description === 'string';
  if (!Array.isArray(points) || !points.every(pointOk)) bad('offers.extensionPoints');
}

function checkTools(tools: unknown, bad: (target: string) => void): void {
  if (!isObject(tools)) {
    bad('tools');
    return;
  }
  for (const [tool, entry] of Object.entries(tools)) {
    const ok =
      isObject(entry) &&
      hasExactly(entry, ['skill', 'copy']) &&
      typeof entry.skill === 'string' &&
      isStrings(entry.copy);
    if (!ok) bad(`tools.${tool}`);
  }
}

function checkMisplaced(list: unknown, bad: (target: string) => void): void {
  const entryOk = (e: unknown) =>
    isObject(e) &&
    hasExactly(e, ['path', 'target', 'reason'], ['marker']) &&
    typeof e.path === 'string' &&
    typeof e.target === 'string' &&
    typeof e.reason === 'string' &&
    (e.marker === undefined || typeof e.marker === 'string');
  if (!Array.isArray(list) || !list.every(entryOk)) bad('misplaced');
}

/** Validates one parsed manifest; returns the targets of its problems. */
function validateManifest(value: unknown, folder: string): string[] {
  const problems: string[] = [];
  const bad = (target: string) => problems.push(target);
  if (!isObject(value)) return ['json'];
  checkTop(value, folder, bad);
  checkOffers(value.offers, bad);
  checkTools(value.tools, bad);
  checkMisplaced(value.misplaced, bad);
  return problems;
}

function loadRepo(root: string, findings: Finding[]): RepoManifest {
  const value = readJson(join(root, REPO_FILE));
  const bad = (target: string) => findings.push({ rule: 'files', file: REPO_FILE, target });
  if (value === undefined) {
    if (existsSync(join(root, REPO_FILE))) bad('json');
    return { specs: [] };
  }
  if (!isObject(value)) {
    bad('json');
    return { specs: [] };
  }
  for (const key of Object.keys(value)) if (key !== 'specs') bad(key);
  if (!isStrings(value.specs)) {
    bad('specs');
    return { specs: [] };
  }
  return { specs: value.specs };
}

/** Flags `uses` and `misplaced` targets that name no module. */
function checkReferences(modules: Map<string, Manifest>, folders: string[], findings: Finding[]): void {
  for (const [folder, m] of modules) {
    const file = `${MODULES_DIR}/${folder}/module.json`;
    for (const use of m.uses) if (!folders.includes(use)) findings.push({ rule: 'files', file, target: use });
    for (const entry of m.misplaced) {
      if (!folders.includes(entry.target)) findings.push({ rule: 'files', file, target: entry.target });
    }
  }
}

/** Loads every module manifest and modules/repo.json under `root`. */
export function loadModules(root: string): ModuleSet {
  const findings: Finding[] = [];
  const modules = new Map<string, Manifest>();
  const folders = moduleFolders(root);
  for (const folder of folders) {
    const file = `${MODULES_DIR}/${folder}/module.json`;
    const value = readJson(join(root, file));
    const problems = value === undefined ? ['json'] : validateManifest(value, folder);
    for (const target of problems) findings.push({ rule: 'files', file, target });
    if (problems.length === 0) modules.set(folder, value as Manifest);
  }
  checkReferences(modules, folders, findings);
  const repo = loadRepo(root, findings);
  return { root, modules, repo, findings };
}
