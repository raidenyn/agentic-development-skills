// Chooses the published release GitHub Pages deploys, a port of scripts/pages_release.py. The
// release workflow runs it after semantic-release; it re-derives the tag from GitHub on every run,
// so a re-run with Pages failed still deploys the newest published release.
//
// The choice is, in order: the highest stable tag merged into origin/main (ignoring the seed tag
// v0.0.0) must have a published GitHub release, because semantic-release pushes the tag before it
// creates the release; otherwise the highest semver tag that is both on origin/main and published.
// An orphan tag exits 1 and writes nothing, so the Pages job leaves the previous deployment.
import { appendFileSync } from 'node:fs';

import { realRun } from './skills/git.mts';
import type { Run } from './skills/git.types.mts';

export const STABLE_RE = /^v(\d+)\.(\d+)\.(\d+)$/;

type Selection = { tag: string | null; error: string | null };

/** The numeric version tuple of a stable tag, used to sort semver rather than list order. */
function versionKey(tag: string): number[] {
  const match = STABLE_RE.exec(tag);
  return match === null ? [] : [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Compares two stable tags by their numeric version tuple. */
function compareVersions(a: string, b: string): number {
  const left = versionKey(a);
  const right = versionKey(b);
  for (let index = 0; index < 3; index += 1) {
    const difference = left[index] - right[index];
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Returns the tag to deploy and an orphan error for the tags on main and the published releases. */
export function selectRelease(tagsOnMain: string[], published: string[]): Selection {
  const stable = [...new Set(tagsOnMain.filter((tag) => STABLE_RE.test(tag) && tag !== 'v0.0.0'))].sort(
    compareVersions,
  );
  const pub = new Set(published.filter((tag) => STABLE_RE.test(tag)));
  const highest = stable.at(-1);
  if (highest !== undefined && !pub.has(highest)) {
    return { tag: null, error: `tag ${highest} on main has no published GitHub release` };
  }
  const candidate = stable.filter((tag) => pub.has(tag)).at(-1);
  return { tag: candidate ?? null, error: null };
}

/** Runs cmd and returns its non-empty stdout lines, throwing on a non-zero status or spawn error. */
export function lines(cmd: string, args: string[], run: Run = realRun): string[] {
  const result = run(cmd, args, { cwd: process.cwd() });
  const status = result.status;
  if (result.error !== undefined || status !== 0) {
    const reason = result.error !== undefined ? result.error.message : `exit status ${status}`;
    throw new Error(`${[cmd, ...args].join(' ')} failed: ${reason}`);
  }
  return result.stdout.split(/\r?\n/).filter((line) => line !== '');
}

/** The output file the workflow gave us, refusing to run without one. */
function outputPath(env: NodeJS.ProcessEnv): string {
  const path = env.GITHUB_OUTPUT;
  if (path === undefined) throw new Error('GITHUB_OUTPUT is not set');
  return path;
}

/** Chooses the release and appends tag=/version= to $GITHUB_OUTPUT, returning the exit code. */
export function main(run: Run = realRun, env: NodeJS.ProcessEnv = process.env): number {
  const tagsOnMain = lines('git', ['tag', '--merged', 'origin/main', '--list', 'v*'], run);
  const published = lines(
    'gh',
    [
      'release',
      'list',
      '--exclude-drafts',
      '--exclude-pre-releases',
      '--limit',
      '1000',
      '--json',
      'tagName',
      '-q',
      '.[].tagName',
    ],
    run,
  );
  const { tag, error } = selectRelease(tagsOnMain, published);
  if (error !== null) {
    console.error(error);
    console.error('See README → Releasing → Recovery');
    return 1;
  }
  // Nothing is written before this decision: an orphan or a failing command leaves no `tag=`.
  if (tag === null) {
    console.log('no published release; nothing to deploy');
    appendFileSync(outputPath(env), 'tag=\n');
    return 0;
  }
  appendFileSync(outputPath(env), `tag=${tag}\nversion=${tag.slice(1)}\n`);
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
