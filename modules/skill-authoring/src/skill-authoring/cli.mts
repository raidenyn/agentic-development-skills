// skill-authoring CLI: creates a skill from the template and checks skills folders against the
// Agent Skills conventions. It runs from the skill folder; nothing is installed.
//   node <skill>/assets/skill-authoring/cli.mjs new <skills-dir> <name> <description>
//   node <skill>/assets/skill-authoring/cli.mjs check <skills-dir> [--json]
import { realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Io } from './cli.types.mts';
import type { Finding } from './lib/check.types.mts';
import { checkSkills } from './lib/check.mts';
import { newSkill } from './lib/new.mts';

const USAGE = [
  'usage: node cli.mjs new <skills-dir> <name> <description>',
  '       node cli.mjs check <skills-dir> [--json]',
];

const print = (write: (s: string) => unknown, lines: string[]): void => {
  for (const line of lines) write(`${line}\n`);
};

function runNew([dir, name, description]: string[], io: Io): number {
  const result = newSkill(dir!, name!, description!);
  if (result.code === 0) print(io.out, result.messages);
  else
    print(
      io.err,
      result.messages.map((message) => `error: ${message}`),
    );
  return result.code;
}

/** Findings as lines, warnings first, then errors, then the summary line. */
function report(findings: Finding[], skills: number): string[] {
  const line = (finding: Finding): string => `${finding.level}: ${finding.path}: ${finding.message}`;
  const warnings = findings.filter((finding) => finding.level === 'warning');
  const errors = findings.filter((finding) => finding.level === 'error');
  const summary = `${skills} skill(s), ${errors.length} error(s), ${warnings.length} warning(s)`;
  return [...warnings.map(line), ...errors.map(line), summary];
}

function runCheck(dir: string, json: boolean, io: Io): number {
  const shown = relative(process.cwd(), resolve(dir)) || '.';
  const { findings, skills } = checkSkills(dir, shown);
  if (json) io.out(`${JSON.stringify(findings, null, 2)}\n`);
  else print(io.out, report(findings, skills));
  return findings.some((finding) => finding.level === 'error') ? 1 : 0;
}

/** Runs one command; exit 0 on success, 1 on a refused skill or an error finding, 2 on a bad command line. */
export function main(
  argv: string[],
  { out = (s: string) => process.stdout.write(s), err = (s: string) => process.stderr.write(s) }: Partial<Io> = {},
): number {
  const io: Io = { out, err };
  const [command, ...rest] = argv;
  if (command === 'new' && rest.length === 3) return runNew(rest, io);
  const json = rest[1] === '--json';
  if (command === 'check' && rest.length >= 1 && rest.length === (json ? 2 : 1)) return runCheck(rest[0]!, json, io);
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
