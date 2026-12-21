// The module boundary check and the module map: `check`, `check --write-crossings`, `map`, `map --check`.
import { checkShrink, gitRun, resolveBase } from './modules/base.mts';
import type { GitRun } from './modules/base.types.mts';
import { applyCrossings, checkMisplaced, readCrossings, writeCrossings } from './modules/crossings.mts';
import type { CrossingList } from './modules/crossings.types.mts';
import type { Finding } from './modules/finding.types.mts';
import { checkImports } from './modules/imports.mts';
import { loadModules } from './modules/manifest.mts';
import type { ModuleSet } from './modules/manifest.types.mts';
import { checkMap, writeMap } from './modules/map.mts';
import { checkLinks, checkSkillNames } from './modules/skill-text.mts';
import { checkCycles, checkFiles, checkSpecOwners } from './modules/structure.mts';

const USAGE = 'usage: node scripts/modules.mts check [--write-crossings] | map [--check]';

export interface Deps {
  root: string;
  env: NodeJS.ProcessEnv;
  run: GitRun;
  err: (line: string) => void;
}

export function formatFinding(f: Finding): string {
  return `${f.rule}: ${f.file} -> ${f.target}${f.module === undefined ? '' : ` (${f.module})`}`;
}

function boundaryFindings(set: ModuleSet): Finding[] {
  return [
    ...set.findings,
    ...checkFiles(set),
    ...checkSpecOwners(set),
    ...checkCycles(set),
    ...checkImports(set),
    ...checkSkillNames(set),
    ...checkLinks(set),
  ];
}

// The list to apply: read it, or with --write-crossings rewrite it from the findings and read it back.
function crossingList(root: string, findings: Finding[], write: boolean): CrossingList | Finding {
  const list = readCrossings(root, { allowMissing: write });
  if (!write || !('crossings' in list)) return list;
  writeCrossings(root, findings, list);
  return readCrossings(root, { allowMissing: false });
}

export function runCheck(
  root: string,
  opts: { writeCrossings: boolean; env: NodeJS.ProcessEnv; run: GitRun },
): Finding[] {
  const set = loadModules(root);
  const found = boundaryFindings(set);
  const read = crossingList(root, found, opts.writeCrossings);
  const list: CrossingList = 'crossings' in read ? read : { crossings: [] };
  const findings = 'crossings' in read ? applyCrossings(found, list) : [...found, read];
  findings.push(...checkMisplaced(set));
  findings.push(...checkShrink(set, opts.run, resolveBase(opts.run, opts.env)));
  findings.push(...checkMap(set, list));
  return findings;
}

export function runMap(root: string, check: boolean): Finding[] {
  const set = loadModules(root);
  const read = readCrossings(root, { allowMissing: true });
  const list: CrossingList = 'crossings' in read ? read : { crossings: [] };
  return [...set.findings, ...(check ? checkMap(set, list) : writeMap(set, list))];
}

function dispatch(argv: string[], deps: Deps): Finding[] | null {
  const [command, ...flags] = argv;
  const flag = flags.join(' ');
  if (command === 'check' && (flag === '' || flag === '--write-crossings')) {
    return runCheck(deps.root, { writeCrossings: flag !== '', env: deps.env, run: deps.run });
  }
  if (command === 'map' && (flag === '' || flag === '--check')) return runMap(deps.root, flag !== '');
  return null;
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  let findings: Finding[] | null;
  try {
    findings = dispatch(argv, deps);
  } catch (error) {
    deps.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (findings === null) {
    deps.err(USAGE);
    return 2;
  }
  for (const f of findings) deps.err(formatFinding(f));
  return findings.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  const root = process.cwd();
  process.exitCode = await main(process.argv.slice(2), {
    root,
    env: process.env,
    run: gitRun(root),
    err: (line) => console.error(line),
  });
}
