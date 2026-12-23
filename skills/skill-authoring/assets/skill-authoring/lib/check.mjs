// Generated from modules/skill-authoring/src/skill-authoring/lib/check.mts by scripts/build.mts. Do not edit.
// Checks every folder directly under a skills folder as one skill: its SKILL.md, its frontmatter as
// the shared reader reads it, and the shared convention checks. Symlinked folders are followed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { checkFrontmatter } from './conventions.mjs';
import { FRONTMATTER_PROBLEMS, readFrontmatter } from './frontmatter.mjs';

function tryStat(path) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

const isDirectory = (path) => tryStat(path)?.isDirectory() ?? false;
const isFile = (path) => tryStat(path)?.isFile() ?? false;
const error = (path, message) => ({ level: 'error', path, message });

/** Python str() of the values a message shows: None, the string itself, or a list of strings. */
function show(value) {
  if (value === undefined || value === null) return 'None';
  if (Array.isArray(value)) return `[${value.map((item) => `'${String(item)}'`).join(', ')}]`;
  return String(value);
}

/** The shared check's messages as findings, with the `<path>: ` prefix moved into the path. */
function findings(report, where) {
  const strip = (message) => message.slice(where.length + 2);
  return [
    ...report.warnings.map((message) => ({ level: 'warning', path: where, message: strip(message) })),
    ...report.errors.map((message) => error(where, strip(message))),
  ];
}

/** Checks one skill folder into out; true when its frontmatter was read and checked. */
function checkSkill(dir, name, shown, out) {
  const skillMd = join(dir, 'SKILL.md');
  if (!isFile(skillMd)) {
    out.push(error(shown, 'missing SKILL.md'));
    return false;
  }
  const where = join(shown, 'SKILL.md');
  const text = readFileSync(skillMd, 'utf8');
  const frontmatter = readFrontmatter(text);
  if (!frontmatter.ok) {
    out.push(error(where, FRONTMATTER_PROBLEMS[frontmatter.reason]));
    return false;
  }
  const report = { errors: [], warnings: [] };
  checkFrontmatter(frontmatter.data, name, where, text.replaceAll('\r\n', '\n'), report, show);
  out.push(...findings(report, where));
  return true;
}

/** Every skill under skillsDir, in name order; `shown` is how a finding's path names skillsDir. */
export function checkSkills(skillsDir, shown) {
  if (!isDirectory(skillsDir)) return { findings: [error(shown, 'not a directory')], skills: 0 };
  const out = [];
  let skills = 0;
  const names = readdirSync(skillsDir)
    .filter((name) => isDirectory(join(skillsDir, name)))
    .sort();
  for (const name of names) {
    if (checkSkill(join(skillsDir, name), name, join(shown, name), out)) skills++;
  }
  return { findings: out, skills };
}
