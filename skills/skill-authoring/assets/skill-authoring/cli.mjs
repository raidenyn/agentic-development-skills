// Generated from modules/skill-authoring/src/skill-authoring/cli.mts by scripts/build.mts. Do not edit.
// skill-authoring CLI: creates a skill from the template and checks skills folders against the
// Agent Skills conventions. It runs from the skill folder; nothing is installed.
//   node <skill>/assets/skill-authoring/cli.mjs new <skills-dir> <name> <description>
//   node <skill>/assets/skill-authoring/cli.mjs check <skills-dir> [--json]
import { realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkSkills } from './lib/check.mjs';
import { newSkill } from './lib/new.mjs';

const USAGE = [
  'usage: node cli.mjs new <skills-dir> <name> <description>',
  '       node cli.mjs check <skills-dir> [--json]',
];

const print = (write, lines) => {
  for (const line of lines) write(`${line}\n`);
};

function runNew([dir, name, description], io) {
  const result = newSkill(dir, name, description);
  if (result.code === 0) print(io.out, result.messages);
  else
    print(
      io.err,
      result.messages.map((message) => `error: ${message}`),
    );
  return result.code;
}

/** Findings as lines, warnings first, then errors, then the summary line. */
function report(findings, skills) {
  const line = (finding) => `${finding.level}: ${finding.path}: ${finding.message}`;
  const warnings = findings.filter((finding) => finding.level === 'warning');
  const errors = findings.filter((finding) => finding.level === 'error');
  const summary = `${skills} skill(s), ${errors.length} error(s), ${warnings.length} warning(s)`;
  return [...warnings.map(line), ...errors.map(line), summary];
}

function runCheck(dir, json, io) {
  const shown = relative(process.cwd(), resolve(dir)) || '.';
  const { findings, skills } = checkSkills(dir, shown);
  if (json) io.out(`${JSON.stringify(findings, null, 2)}\n`);
  else print(io.out, report(findings, skills));
  return findings.some((finding) => finding.level === 'error') ? 1 : 0;
}

/** Runs one command; exit 0 on success, 1 on a refused skill or an error finding, 2 on a bad command line. */
export function main(argv, { out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s) } = {}) {
  const io = { out, err };
  const [command, ...rest] = argv;
  if (command === 'new' && rest.length === 3) return runNew(rest, io);
  const json = rest[1] === '--json';
  if (command === 'check' && rest.length >= 1 && rest.length === (json ? 2 : 1)) return runCheck(rest[0], json, io);
  print(io.err, USAGE);
  return 2;
}

const isScript = (() => {
  try {
    return process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isScript) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`skill-authoring: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
