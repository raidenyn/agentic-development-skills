// skill-authoring CLI: creates a skill from the template, checks skills folders against the Agent Skills
// conventions and scans them for security risks. It runs from the skill folder; nothing is installed.
//   node <skill>/assets/skill-authoring/cli.mjs new <skills-dir> <name> <description> [--license <license>]
//   node <skill>/assets/skill-authoring/cli.mjs check <skills-dir> [--json]
//   node <skill>/assets/skill-authoring/cli.mjs scan <skills-dir> [--json] [--sarif <file>]
import { realpathSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Io } from './cli.types.mts';
import type { Finding } from './lib/check.types.mts';
import { checkSkills } from './lib/check.mts';
import { newSkill } from './lib/new.mts';
import { toSarif } from './lib/sarif.mts';
import { RULES, scanSkills } from './lib/scan.mts';
import type { ScanFinding } from './lib/scan.types.mts';

const USAGE = [
  'usage: node cli.mjs new <skills-dir> <name> <description> [--license <license>]',
  '       node cli.mjs check <skills-dir> [--json]',
  '       node cli.mjs scan <skills-dir> [--json] [--sarif <file>]',
];

const print = (write: (s: string) => unknown, lines: string[]): void => {
  for (const line of lines) write(`${line}\n`);
};

function runNew([dir, name, description, , license]: string[], io: Io): number {
  const result = newSkill(dir!, name!, description!, license);
  if (result.code === 0) print(io.out, result.messages);
  else
    print(
      io.err,
      result.messages.map((message) => `error: ${message}`),
    );
  return result.code;
}

type Listed = Finding | ScanFinding;

/** One finding as a line; a scan finding names its line and rule. */
const line = (finding: Listed): string =>
  'rule' in finding
    ? `${finding.level}: ${finding.path}:${finding.line}: ${finding.message} [${finding.rule}]`
    : `${finding.level}: ${finding.path}: ${finding.message}`;

/** Findings as lines, warnings first, then errors, then the summary line. */
function report(findings: Listed[], skills: number): string[] {
  const warnings = findings.filter((finding) => finding.level === 'warning');
  const errors = findings.filter((finding) => finding.level === 'error');
  const summary = `${skills} skill(s), ${errors.length} error(s), ${warnings.length} warning(s)`;
  return [...warnings.map(line), ...errors.map(line), summary];
}

const shownDir = (dir: string): string => relative(process.cwd(), resolve(dir)) || '.';

/** Prints the findings and gives the exit code. */
function finish(findings: Listed[], skills: number, json: boolean, io: Io): number {
  if (json) io.out(`${JSON.stringify(findings, null, 2)}\n`);
  else print(io.out, report(findings, skills));
  return findings.some((finding) => finding.level === 'error') ? 1 : 0;
}

function runCheck(dir: string, json: boolean, io: Io): number {
  const { findings, skills } = checkSkills(dir, shownDir(dir));
  return finish(findings, skills, json, io);
}

type ScanOptions = { json: boolean; sarif: string | null };

/** The options after the folder in any order; null on anything else. */
function scanOptions(rest: string[]): ScanOptions | null {
  const options: ScanOptions = { json: false, sarif: null };
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--json') options.json = true;
    else if (rest[i] === '--sarif' && rest[i + 1] !== undefined) options.sarif = rest[++i]!;
    else return null;
  }
  return options;
}

function runScan(dir: string, options: ScanOptions, io: Io): number {
  const { findings, skills } = scanSkills(dir, shownDir(dir));
  if (options.sarif !== null) writeFileSync(options.sarif, `${JSON.stringify(toSarif(findings, RULES), null, 2)}\n`);
  return finish(findings, skills, options.json, io);
}

/** `scan <dir> [options]`, or null when the command line is not that. */
function scanCommand([command, dir, ...rest]: string[], io: Io): number | null {
  if (command !== 'scan' || dir === undefined || dir.startsWith('--')) return null;
  const options = scanOptions(rest);
  return options === null ? null : runScan(dir, options, io);
}

/** `new <dir> <name> <description>`, alone or followed by `--license <license>`. */
const isNew = (rest: string[]): boolean => rest.length === 3 || (rest.length === 5 && rest[3] === '--license');

/** Runs one command; exit 0 on success, 1 on a refused skill or an error finding, 2 on a bad command line. */
export function main(
  argv: string[],
  { out = (s: string) => process.stdout.write(s), err = (s: string) => process.stderr.write(s) }: Partial<Io> = {},
): number {
  const io: Io = { out, err };
  const [command, ...rest] = argv;
  if (command === 'new' && isNew(rest)) return runNew(rest, io);
  const json = rest[1] === '--json';
  if (command === 'check' && rest.length >= 1 && rest.length === (json ? 2 : 1)) return runCheck(rest[0]!, json, io);
  const scanned = scanCommand(argv, io);
  if (scanned !== null) return scanned;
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
