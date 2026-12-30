// Creates <skills-dir>/<name>/SKILL.md from the shared template. Every check runs before anything is
// written, so a refused skill leaves the file system as it was.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkName } from '../../../api/lib/conventions.mts';
import { checkNewDescription, renderTemplate } from '../../../api/lib/template.mts';

/** The failures that refuse a new skill; empty when it may be written. */
function failures(folder: string, name: string, description: string, license: string | undefined): string[] {
  const errors: string[] = [];
  checkName(name, 'name', errors);
  // NAME_RE accepts one trailing line break for the validator's sake; a folder name must not have one.
  if (name.endsWith('\n')) errors.push('name must not end with a line break');
  checkNewDescription(description, errors);
  if (license !== undefined && license.trim() === '') errors.push('license must not be blank');
  if (existsSync(folder)) errors.push(`${folder} already exists`);
  return errors;
}

/** Writes the new skill, creating skillsDir when needed; code 1 and every failure when refused. */
export function newSkill(
  skillsDir: string,
  name: string,
  description: string,
  license?: string,
): { code: number; messages: string[]; path?: string } {
  const folder = join(skillsDir, name);
  const errors = failures(folder, name, description, license);
  if (errors.length > 0) return { code: 1, messages: errors };
  const path = join(folder, 'SKILL.md');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path, renderTemplate(name, description, license), { encoding: 'utf8', flag: 'wx' });
  return { code: 0, messages: [`Created ${path}`], path };
}
