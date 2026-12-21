// Checks every folder directly under a skills folder as one skill: its SKILL.md, its frontmatter as
// this tool's reader reads it, and the shared convention checks. Symlinked folders are followed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { checkFrontmatter } from '../../../api/lib/conventions.mts';
import type { Report } from '../../../api/lib/conventions.types.mts';
import type { Finding } from './check.types.mts';
import { readFrontmatter } from './frontmatter.mts';

const REASONS = {
  missing: "frontmatter is missing or not delimited by '---'",
  unreadable: 'frontmatter uses YAML this check does not read',
};

function tryStat(path: string): ReturnType<typeof statSync> | null {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

const isDirectory = (path: string): boolean => tryStat(path)?.isDirectory() ?? false;
const isFile = (path: string): boolean => tryStat(path)?.isFile() ?? false;
const error = (path: string, message: string): Finding => ({ level: 'error', path, message });

/** Python str() of the values a message shows: None, the string itself, or a list of strings. */
function show(value: unknown): string {
  if (value === undefined || value === null) return 'None';
  if (Array.isArray(value)) return `[${value.map((item) => `'${String(item)}'`).join(', ')}]`;
  return String(value);
}

/** The shared check's messages as findings, with the `<path>: ` prefix moved into the path. */
function findings(report: Report, where: string): Finding[] {
  const strip = (message: string): string => message.slice(where.length + 2);
  return [
    ...report.warnings.map((message): Finding => ({ level: 'warning', path: where, message: strip(message) })),
    ...report.errors.map((message) => error(where, strip(message))),
  ];
}

/** Checks one skill folder into out; true when its frontmatter was read and checked. */
function checkSkill(dir: string, name: string, shown: string, out: Finding[]): boolean {
  const skillMd = join(dir, 'SKILL.md');
  if (!isFile(skillMd)) {
    out.push(error(shown, 'missing SKILL.md'));
    return false;
  }
  const where = join(shown, 'SKILL.md');
  const text = readFileSync(skillMd, 'utf8');
  const frontmatter = readFrontmatter(text);
  if (!frontmatter.ok) {
    out.push(error(where, REASONS[frontmatter.reason]));
    return false;
  }
  const report: Report = { errors: [], warnings: [] };
  checkFrontmatter(frontmatter.data, name, where, text.replaceAll('\r\n', '\n'), report, show);
  out.push(...findings(report, where));
  return true;
}

/** Every skill under skillsDir, in name order; `shown` is how a finding's path names skillsDir. */
export function checkSkills(skillsDir: string, shown: string): { findings: Finding[]; skills: number } {
  if (!isDirectory(skillsDir)) return { findings: [error(shown, 'not a directory')], skills: 0 };
  const out: Finding[] = [];
  let skills = 0;
  const names = readdirSync(skillsDir)
    .filter((name) => isDirectory(join(skillsDir, name)))
    .sort();
  for (const name of names) {
    if (checkSkill(join(skillsDir, name), name, join(shown, name), out)) skills++;
  }
  return { findings: out, skills };
}
