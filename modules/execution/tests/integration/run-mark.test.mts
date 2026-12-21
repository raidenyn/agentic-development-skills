// The `task-run` refresh command of `run-mark.md`: it changes only the mark's review cell, and only in plan.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fenceStartingWith, runFence } from '../support/doc-fence.mts';

const REFERENCE = path.join(
  fileURLToPath(new URL('../../../..', import.meta.url)),
  'modules',
  'execution',
  'skills',
  'task-run',
  'references',
  'run-mark.md',
);

/** A mark in phase `plan`, as `task-run` writes it before a review refresh changes it. */
const MARK = {
  issue: 'https://github.com/o/r/issues/7',
  launchKey: 'o/r#7 attempt 1',
  attempt: 1,
  run: '8a0d',
  phase: 'plan',
  reviewModel: 'a/b#high',
  reviewRounds: 5,
  handoff: null,
  question: null,
};

/** Make the temp folder a git repository and write the fixture mark where the fence reads it. */
async function prepareRepo(dir: string, mark: Record<string, unknown>): Promise<void> {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  const file = path.join(dir, '.git', 'agent-harness', 'conductor-run.json');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(mark));
}

/** Run the documented refresh command on `mark` with the review cell `model`; return its bytes after. */
async function refreshMark(
  model: string,
  mark: Record<string, unknown> = MARK,
): Promise<{ code: number; mark: string }> {
  const run = await runFence(
    fenceStartingWith(await readFile(REFERENCE, 'utf8'), 'refreshed='),
    { '<Review model>': model },
    {},
    { prepare: (dir) => prepareRepo(dir, mark) },
  );
  try {
    const file = path.join(run.dir, '.git', 'agent-harness', 'conductor-run.json');
    return { code: run.code, mark: await readFile(file, 'utf8') };
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
}

test('the refresh command changes only reviewModel', async () => {
  const run = await refreshMark('c/d#low');
  assert.equal(run.code, 0);
  assert.deepEqual(JSON.parse(run.mark), { ...MARK, reviewModel: 'c/d#low' });
});

test('the refresh command writes null for none', async () => {
  const run = await refreshMark('none');
  assert.equal(run.code, 0);
  assert.deepEqual(JSON.parse(run.mark), { ...MARK, reviewModel: null });
});

test('the refresh command keeps a waiting run waiting', async () => {
  const waiting = { ...MARK, handoff: 'step-question', question: 'Which?' };
  const run = await refreshMark('c/d#low', waiting);
  assert.equal(run.code, 0);
  assert.deepEqual(JSON.parse(run.mark), { ...waiting, reviewModel: 'c/d#low' });
});

test('the refresh command keeps the mark of an implement phase and of a finished plan', async () => {
  for (const stopped of [
    { ...MARK, phase: 'implement' },
    { ...MARK, handoff: 'step-done' },
  ]) {
    const run = await refreshMark('c/d#low', stopped);
    assert.notEqual(run.code, 0);
    assert.equal(run.mark, JSON.stringify(stopped));
  }
});
