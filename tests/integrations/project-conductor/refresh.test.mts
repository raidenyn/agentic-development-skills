import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DOC, type FenceRun, fenceStartingWith, runFence } from '../../support/doc-fence.mts';

const REFERENCE = path.join(
  fileURLToPath(new URL('../../..', import.meta.url)),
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
  conductorThread: 'conductor',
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
  const waiting = { ...MARK, handoff: 'waiting', question: 'Which?' };
  const run = await refreshMark('c/d#low', waiting);
  assert.equal(run.code, 0);
  assert.deepEqual(JSON.parse(run.mark), { ...waiting, reviewModel: 'c/d#low' });
});

test('the refresh command keeps the mark of an implement phase and of a reported plan', async () => {
  for (const stopped of [
    { ...MARK, phase: 'implement' },
    { ...MARK, handoff: 'plan-reported' },
  ]) {
    const run = await refreshMark('c/d#low', stopped);
    assert.notEqual(run.code, 0);
    assert.equal(run.mark, JSON.stringify(stopped));
  }
});

const CONDUCTOR = 'conductor';
const G = 'o-r-7';
const KEY = 'o/r#7 attempt 1';

interface RefreshFixture {
  /** `.model.review` of the wake's settings block; `null` writes a null cell. */
  review: string | null;
  /** Fields that override the default thread of the saved read. */
  thread?: Record<string, unknown>;
  /** The saved thread reads, one page each; the default is one page holding the message at position 0. */
  pages?: unknown[][];
  /** The request ids of the `t3_pending_request` list Stuck saved; the default is none. */
  pending?: string[];
}

interface RefreshCase extends RefreshFixture {
  name: string;
  out: string;
}

/** The thread of a planning run, working, as a saved `t3_thread_read` answer reports it. */
const DEFAULT_THREAD = {
  title: KEY,
  archived: false,
  pendingRequestCount: 0,
  activeRunId: 'run-1',
  pendingBackgroundTasks: [],
};

/** The text of a conductor message that names the launch key in `phase` and tells `cell`. */
function instruction(cell: string, phase = 'plan'): string {
  return `Launch key: ${KEY}\nPhase: ${phase}\nReview model: ${cell}\n`;
}

/** One message of a saved `t3_thread_read` answer, from `sender`, or from no thread when it is null. */
function threadMessage(position: number, text: string, sender: string | null = CONDUCTOR): Record<string, unknown> {
  const message = { id: `m${position}`, position, type: 'user_message', text };
  return sender === null ? message : { ...message, senderThreadId: sender };
}

/** Run the documented refresh fence on `c`'s saved settings and thread reads. */
async function refresh(c: RefreshFixture): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "cat > <work>/refresh.jq <<'EOF'");
  const thread = { ...DEFAULT_THREAD, ...c.thread };
  const pages = c.pages ?? [[threadMessage(0, instruction('a/b#high'))]];
  const files: Record<string, string> = {
    'settings.json': JSON.stringify({ model: { review: c.review } }),
    [`pending-${G}.json`]: JSON.stringify({ requestIds: c.pending ?? [] }),
  };
  for (const [index, items] of pages.entries()) {
    files[`refresh-${G}-${index + 1}.json`] = JSON.stringify({ thread, items });
  }
  return runFence(script, { '<f>': G, '<conductor id>': CONDUCTOR, '<launch key>': KEY }, files);
}

const refreshCases: RefreshCase[] = [
  { name: 'a changed cell', review: 'c/d#low', out: 'send a/b#high -> c/d#low' },
  { name: 'the same cell', review: 'a/b#high', out: 'same a/b#high' },
  {
    name: 'a refresh message at position 9 with the new cell',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('a/b#high')), threadMessage(9, instruction('c/d#low'))]],
    out: 'same c/d#low',
  },
  {
    name: 'changed back: told the new cell, then the board has the old one',
    review: 'a/b#high',
    pages: [[threadMessage(0, instruction('a/b#high')), threadMessage(9, instruction('c/d#low'))]],
    out: 'send c/d#low -> a/b#high',
  },
  {
    name: 'two pages, the later position holding the newest cell',
    review: 'c/d#low',
    pages: [[threadMessage(120, instruction('c/d#low'))], [threadMessage(0, instruction('a/b#high'))]],
    out: 'same c/d#low',
  },
  { name: 'no model.review line', review: null, out: 'send a/b#high -> none' },
  {
    name: 'model.review none, told none',
    review: 'none',
    pages: [[threadMessage(0, instruction('none'))]],
    out: 'same none',
  },
  {
    name: 'a cell with shell characters',
    review: "x/y'$(id)#low",
    out: "send a/b#high -> x/y'$(id)#low",
  },
  {
    name: 'CRLF line ends in the message',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('a/b#high').replaceAll('\n', '\r\n'))]],
    out: 'send a/b#high -> c/d#low',
  },
  {
    name: 'a told cell with trailing whitespace',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('c/d#low '))]],
    out: 'same c/d#low',
  },
  {
    name: 'no active run, one background task',
    review: 'c/d#low',
    thread: { activeRunId: null, pendingBackgroundTasks: ['task-1'] },
    out: 'send a/b#high -> c/d#low',
  },
  {
    name: 'no active run, no background task',
    review: 'c/d#low',
    thread: { activeRunId: null },
    out: 'wait the thread is not working',
  },
  {
    name: 'no active run, no background task, waiting on a thread',
    review: 'c/d#low',
    thread: { activeRunId: null, blockedOnThreadWait: true },
    out: 'send a/b#high -> c/d#low',
  },
  {
    name: 'one pending request',
    review: 'c/d#low',
    thread: { pendingRequestCount: 1 },
    out: 'wait pending request',
  },
  {
    name: 'count 0, one listed request',
    review: 'c/d#low',
    pending: ['req-1'],
    out: 'wait pending request',
  },
  {
    name: 'an archived thread',
    review: 'c/d#low',
    thread: { archived: true },
    out: 'wait the thread is archived or renamed',
  },
  {
    name: 'a thread with another title',
    review: 'c/d#low',
    thread: { title: 'renamed by the owner' },
    out: 'wait the thread is archived or renamed',
  },
  {
    name: 'the newest message is an apply instruction',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('a/b#high')), threadMessage(9, instruction('a/b#high', 'implement'))]],
    out: 'wait the apply instruction was sent',
  },
  {
    name: 'the message is from another thread',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('a/b#high'), 'other-thread')]],
    out: 'unknown no instruction with a review model found',
  },
  {
    name: 'the message is from no thread',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('a/b#high'), null)]],
    out: 'unknown no instruction with a review model found',
  },
  {
    name: 'the message is of another attempt',
    review: 'c/d#low',
    pages: [[threadMessage(0, instruction('a/b#high').replace(KEY, `${KEY}0`))]],
    out: 'unknown no instruction with a review model found',
  },
];

for (const c of refreshCases) {
  test(`refresh fence: ${c.name}`, async () => {
    const run = await refresh(c);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** The fenced `text` block naming the refresh message, with each key of `fill` replaced literally. */
function filledRefreshMessage(doc: string, fill: Record<string, string>): string {
  return Object.entries(fill).reduce(
    (text, [key, value]) => text.replaceAll(key, () => value),
    fenceStartingWith(doc, "The board's review model changed", 'text'),
  );
}

test('the refresh message is not an instruction', async () => {
  const text = fenceStartingWith(await readFile(DOC, 'utf8'), "The board's review model changed", 'text');
  const lines = text.split('\n');
  assert.ok(!lines.some((line) => line.startsWith('Head:')), text);
  assert.ok(!lines.includes('Phase: implement'), text);
  assert.ok(!text.includes('phase-done'), text);
  assert.ok(!['/', '$'].includes(text.charAt(0)), text);
});

test('a filled refresh message is found by the fence', async () => {
  const text = filledRefreshMessage(await readFile(DOC, 'utf8'), {
    '<start review sentence>': ' Use c/d#low for review.',
    '<launch key>': KEY,
    '<model.review cell, or none>': 'c/d#low',
  });
  assert.ok(text.split('\n')[0]?.endsWith('Use c/d#low for review.'), text);
  const run = await refresh({ review: 'c/d#low', pages: [[threadMessage(9, text)]] });
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'same c/d#low');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});
