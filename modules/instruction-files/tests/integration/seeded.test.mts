// The seeded run (design D9): this repository's real `.agents/harness.json`, `AGENTS.md` and
// `CLAUDE.md`, copied into a `tempRepo()` with the root file padded one line past the configured cap,
// through the built `lint`. The cap is read from the real config, so a config change moves the fixture
// with it; nothing is installed, so the file runs in `test:tools` and on the Node 24 floor. The real
// files are read and written into the temp repo, never committed as a fixture (design D9).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';

const CLI = join(ASSETS.instructionFiles, 'cli.mjs');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const CONFIG = '.agents/harness.json';
const ROOT_FILE = 'AGENTS.md';

type Cleanup = () => Promise<void> | void;
const cleanups: Cleanup[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

/** A file of this repository, read as the seeded run copies it. */
function real(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

/** The real config's `instruction-files.root.cap`; a config without one cannot seed this test. */
function cap(): number {
  const config = JSON.parse(real(CONFIG)) as { 'instruction-files'?: { root?: { cap?: number } } };
  const value = config['instruction-files']?.root?.cap;
  if (typeof value !== 'number') throw new Error(`${CONFIG}: no instruction-files.root.cap`);
  return value;
}

/** The text padded with non-blank lines to exactly `lines` lines, one trailing newline. */
function pad(text: string, lines: number): string {
  const padded = (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
  assert.ok(padded.length < lines, `${ROOT_FILE} already has ${padded.length} lines; cannot pad to ${lines}`);
  while (padded.length < lines) padded.push(`padding line ${padded.length + 1}`);
  return `${padded.join('\n')}\n`;
}

/** The nested node files the root file's node map lists, each with its `CLAUDE.md`, as this repository holds them. */
function nodeFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [, dir] of real(ROOT_FILE).matchAll(/^- `([^`]+)\/`/gm)) {
    for (const name of ['AGENTS.md', 'CLAUDE.md']) files[`${dir}/${name}`] = real(`${dir}/${name}`);
  }
  return files;
}

/** A temp repo holding the real config, CLAUDE.md and node files with the given root file. */
async function seed(agents: string) {
  const r = await tempRepo({
    files: { [CONFIG]: real(CONFIG), 'CLAUDE.md': real('CLAUDE.md'), ...nodeFiles(), [ROOT_FILE]: agents },
  });
  cleanups.push(r.cleanup);
  return r;
}

const lint = (dir: string) => runNode(CLI, ['lint', '--repo', dir], { cwd: dir });

test('the seeded root file one line over the cap names its line count and the cap', async () => {
  const over = cap() + 1;
  const r = await seed(pad(real(ROOT_FILE), over));
  const out = await lint(r.dir);
  assert.equal(out.code, 1, out.stderr);
  assert.equal(out.stdout, `error ${ROOT_FILE}: has ${over} lines; the cap is ${over - 1} lines\n`);
  assert.equal(out.stderr, '');
});

test('the same seeded files unpadded pass', async () => {
  const r = await seed(real(ROOT_FILE));
  const out = await lint(r.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.equal(out.stdout, 'instruction-files: ok\n');
  assert.equal(out.stderr, '');
});
