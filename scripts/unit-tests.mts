// Runs unit test files with the unit preload in a few node:test processes at once, each with
// `--test-isolation=none`, so the TypeScript stripper and the preload load once per process
// instead of once per file. Files are packed into the processes by the duration each took last
// time (node_modules/.cache/unit-durations.json), longest first, so a file that waits on real
// timers gets a process of its own. Children share a compile cache under node_modules/.cache, which
// saves most of the type stripping on a warm run. Output is printed per process after all finish.
//
// Usage: node scripts/unit-tests.mts [--results=<file>] <file or glob>...
// --results writes one `pass|fail <tab> <absolute path> <tab> <ms>` line per file that ran.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(import.meta.dirname, '..');
const REPORTER = fileURLToPath(new URL('./verify-reporter.mts', import.meta.url));
const DURATIONS = join(REPO, 'node_modules', '.cache', 'unit-durations.json');
const UNKNOWN_MS = 300;

interface BinResult {
  code: number | null;
  output: string;
  lines: string[];
}

function readDurations(): Record<string, number> {
  try {
    const value = JSON.parse(readFileSync(DURATIONS, 'utf8'));
    return typeof value === 'object' && value !== null ? value : {};
  } catch {
    return {};
  }
}

/** Packs files into at most `count` bins, longest first, each into the lightest bin. */
export function pack(files: readonly string[], weights: Record<string, number>, count: number): string[][] {
  const bins = Array.from({ length: Math.max(1, Math.min(count, files.length)) }, () => ({
    load: 0,
    files: [] as string[],
  }));
  const weight = (file: string): number => weights[file] ?? UNKNOWN_MS;
  for (const file of [...files].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b))) {
    const bin = bins.reduce((light, next) => (next.load < light.load ? next : light));
    bin.files.push(file);
    bin.load += weight(file);
  }
  return bins.map((bin) => bin.files.sort()).filter((files) => files.length > 0);
}

function runBin(files: string[], results: string): Promise<BinResult> {
  const argv = [
    '--disable-warning=ExperimentalWarning',
    '--import',
    './tests/support/unit-preload.mts',
    '--test',
    '--test-isolation=none',
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    `--test-reporter=${REPORTER}`,
    `--test-reporter-destination=${results}`,
    ...files,
  ];
  return new Promise((done) => {
    const env = { NODE_COMPILE_CACHE: join(REPO, 'node_modules', '.cache', 'node-compile'), ...process.env };
    const child = spawn(process.execPath, argv, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk));
    child.on('close', (code) => {
      let text = '';
      try {
        text = readFileSync(results, 'utf8');
      } catch {}
      done({ code, output, lines: text.split('\n').filter(Boolean) });
    });
  });
}

function expand(args: readonly string[]): string[] {
  const files = new Set<string>();
  for (const arg of args) for (const file of globSync(arg)) files.add(file.replaceAll('\\', '/'));
  return [...files].sort();
}

function saveDurations(results: BinResult[]): void {
  const durations = readDurations();
  for (const line of results.flatMap((result) => result.lines)) {
    const [, file, ms] = line.split('\t');
    if (file && ms) durations[relative(REPO, file).replaceAll('\\', '/')] = Number(ms);
  }
  try {
    mkdirSync(join(REPO, 'node_modules', '.cache'), { recursive: true });
    writeFileSync(DURATIONS, `${JSON.stringify(durations, null, 1)}\n`);
  } catch {}
}

async function main(argv: string[]): Promise<number> {
  const resultsArg = argv.find((arg) => arg.startsWith('--results='));
  const files = expand(argv.filter((arg) => !arg.startsWith('--')));
  if (files.length === 0) {
    console.error('unit-tests: no test file matches');
    return 1;
  }
  const bins = pack(files, readDurations(), availableParallelism());
  const scratch = join(tmpdir(), `unit-tests-${process.pid}`);
  mkdirSync(scratch, { recursive: true });
  const results = await Promise.all(bins.map((bin, i) => runBin(bin, join(scratch, `${i}.txt`))));
  rmSync(scratch, { recursive: true, force: true });
  for (const result of results) process.stdout.write(result.output);
  saveDurations(results);
  if (resultsArg) writeFileSync(resultsArg.slice('--results='.length), results.flatMap((r) => r.lines).join('\n'));
  return results.every((result) => result.code === 0) ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
