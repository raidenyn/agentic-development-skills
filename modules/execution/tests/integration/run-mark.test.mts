// The commands of `run-mark.md` that write the run mark and its hand-offs, run in a temp folder with `git init`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fenceStartingWith, runFence } from '../../../../tests/support/doc-fence.mts';

const REFERENCE = path.join(import.meta.dirname, '..', '..', 'skills', 'task-run', 'references', 'run-mark.md');
const mark = () => readFile(REFERENCE, 'utf8');
/** The values the stop hook takes for a phase that was handed off, and the only ones `task-run` writes. */
const HANDOFFS = ['plan-reported', 'waiting', 'pr-armed', 'item-closed'];

const MARK_FILE = ['.git', 'agent-harness', 'conductor-run.json'];

async function prepareRepo(dir: string, existing?: Record<string, unknown>): Promise<void> {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  if (existing === undefined) return;
  const file = path.join(dir, ...MARK_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(existing));
}

const START_FILL = {
  '<Issue>': 'https://github.com/o/r/issues/7',
  '<Launch key>': 'o/r#7 attempt 1',
  '<Run>': '8a0d',
  '<Review model>': 'a/b#high',
  '<Review rounds>': '5',
};

/** Run a fence of run-mark.md and return the mark it leaves, parsed. */
async function runMark(first: string, fill: Record<string, string>, existing?: Record<string, unknown>) {
  const run = await runFence(
    fenceStartingWith(await mark(), first),
    fill,
    {},
    { prepare: (d) => prepareRepo(d, existing) },
  );
  try {
    assert.equal(run.code, 0);
    return JSON.parse(await readFile(path.join(run.dir, ...MARK_FILE), 'utf8')) as Record<string, unknown>;
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
}

for (const phase of ['plan', 'implement']) {
  test(`the run= command writes a ${phase} mark with run`, async () => {
    const written = await runMark("run='<Run>';", { ...START_FILL, '<plan|implement>': phase });
    const { phaseStartedAt, ...rest } = written;
    assert.match(String(phaseStartedAt), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.deepEqual(rest, {
      issue: 'https://github.com/o/r/issues/7',
      launchKey: 'o/r#7 attempt 1',
      attempt: 1,
      run: '8a0d',
      phase,
      reviewModel: 'a/b#high',
      reviewRounds: 5,
      handoff: null,
      question: null,
    });
  });
}

const MARKED = { run: '8a0d', phase: 'plan', handoff: null, question: null };

test('Plain-text question recorded: the mark waits with the question, with a quote written as the text says', async () => {
  const written = await runMark("asked='<Question>';", { '<Question>': "Which one isn'\\''t done?" }, MARKED);
  assert.equal(written.handoff, 'waiting');
  assert.equal(written.question, "Which one isn't done?");
  assert.equal(written.run, '8a0d');
});

test('the reset command sets handoff and question to null', async () => {
  const written = await runMark('reset=null;', {}, { ...MARKED, handoff: 'waiting', question: 'Which?' });
  assert.deepEqual(written, MARKED);
});

test('a launch key without an attempt keeps the old mark', async () => {
  const run = await runFence(
    fenceStartingWith(await mark(), "run='<Run>';"),
    { ...START_FILL, '<Launch key>': 'o/r#7', '<plan|implement>': 'plan' },
    {},
    { prepare: (d) => prepareRepo(d, MARKED) },
  );
  try {
    assert.notEqual(run.code, 0);
    assert.deepEqual(JSON.parse(await readFile(path.join(run.dir, ...MARK_FILE), 'utf8')), MARKED);
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

for (const handoff of HANDOFFS) {
  test(`the hand-off ${handoff} is recorded, keeps the phase start and clears an answered question`, async () => {
    const written = await runMark(
      'handoff=<',
      { [`<${HANDOFFS.join('|')}>`]: handoff },
      { ...MARKED, phaseStartedAt: '2026-12-30T10:00:00Z', handoff: 'waiting', question: 'Which?' },
    );
    assert.deepEqual(written, { ...MARKED, phaseStartedAt: '2026-12-30T10:00:00Z', handoff });
  });
}

test('the reference lists the four hand-offs and no other', async () => {
  const rows = [...(await mark()).matchAll(/^\| `([a-z-]+)` +\|/gm)].map((m) => m[1]);
  assert.deepEqual(rows, HANDOFFS);
});
