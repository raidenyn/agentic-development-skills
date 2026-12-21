// The skill-text rules: a skill names and links only skills its module may reach, in the published layout.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { Finding } from './finding.types.mts';
import type { ModuleSet } from './manifest.types.mts';
import { MODULES_DIR } from './manifest.mts';

interface SkillFile {
  module: string;
  skill: string;
  /** Path inside the skill folder. */
  inner: string;
  /** Repo-relative path. */
  file: string;
}

function skillsDir(module: string): string {
  return `${MODULES_DIR}/${module}/skills`;
}

function subdirs(root: string, rel: string): string[] {
  if (!existsSync(join(root, rel))) return [];
  return readdirSync(join(root, rel), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

export function skillOwners(set: ModuleSet): Map<string, string> {
  const owners = new Map<string, string>();
  for (const module of [...set.modules.keys()].sort()) {
    for (const skill of subdirs(set.root, skillsDir(module))) owners.set(skill, module);
  }
  return owners;
}

function walk(root: string, rel: string, inner: string, out: string[]): void {
  for (const entry of readdirSync(join(root, rel, inner), { withFileTypes: true })) {
    const child = posix.join(inner, entry.name);
    if (entry.isDirectory()) {
      if (child !== 'assets') walk(root, rel, child, out);
    } else out.push(child);
  }
}

function skillFiles(set: ModuleSet): SkillFile[] {
  const files: SkillFile[] = [];
  for (const [skill, module] of skillOwners(set)) {
    const rel = `${skillsDir(module)}/${skill}`;
    const inner: string[] = [];
    walk(set.root, rel, '', inner);
    for (const path of inner.sort()) files.push({ module, skill, inner: path, file: `${rel}/${path}` });
  }
  return files;
}

export function mentions(text: string, name: string): boolean {
  return new RegExp(`(?<![a-z0-9-])${name}(?![a-z0-9-])`).test(text);
}

export function checkSkillNames(set: ModuleSet): Finding[] {
  const owners = skillOwners(set);
  const findings: Finding[] = [];
  for (const sf of skillFiles(set)) {
    const uses = set.modules.get(sf.module)!.uses;
    const text = readFileSync(join(set.root, sf.file), 'utf8');
    for (const [skill, owner] of owners) {
      if (owner === sf.module || uses.includes(owner) || !mentions(text, skill)) continue;
      findings.push({ rule: 'skill-name', file: sf.file, target: skill, module: owner });
    }
  }
  return findings;
}

const LINK = /\]\(([^)\s]+)\)/g;

function isRelative(target: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('/') && !target.startsWith('#');
}

// The link's target in the published layout, where skill folders are siblings: `<skill>/<rest>`.
function published(sf: SkillFile, target: string): string {
  const path = target.replace(/[?#].*$/s, '');
  return posix.normalize(posix.join(sf.skill, posix.dirname(sf.inner), path));
}

function checkLink(set: ModuleSet, owners: Map<string, string>, sf: SkillFile, target: string): Finding[] {
  const resolved = published(sf, target);
  const [skill, ...rest] = resolved.split('/');
  const owner = resolved.startsWith('../') ? undefined : owners.get(skill!);
  const exists = owner !== undefined && existsSync(join(set.root, skillsDir(owner), skill!, ...rest));
  if (!exists) return [{ rule: 'link-broken', file: sf.file, target, ...(owner ? { module: owner } : {}) }];
  return skill === sf.skill ? [] : [{ rule: 'link', file: sf.file, target, module: owner }];
}

export function checkLinks(set: ModuleSet): Finding[] {
  const owners = skillOwners(set);
  const findings: Finding[] = [];
  for (const sf of skillFiles(set).filter((f) => f.inner.endsWith('.md'))) {
    const text = readFileSync(join(set.root, sf.file), 'utf8');
    for (const match of text.matchAll(LINK)) {
      const target = match[1]!;
      if (isRelative(target)) findings.push(...checkLink(set, owners, sf, target));
    }
  }
  return findings;
}
