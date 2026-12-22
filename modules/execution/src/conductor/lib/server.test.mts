import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { CommandError } from './github.mts';
import {
  claimEntries,
  environmentId,
  pauseOf,
  readThread,
  runView,
  t3Home,
  threadShow,
  threadsTitled,
  unfinishedRuns,
  WORKFLOWS,
} from './server.mts';

const fixture = (name: string): string =>
  readFileSync(new URL(`../../../tests/support/fixtures/conductor/${name}`, import.meta.url), 'utf8');
const run = (runId: string, workflow: string, status: string) => ({ runId, workflow, status });

test('t3Home takes T3CODE_HOME or the home directory', () => {
  assert.equal(t3Home({ T3CODE_HOME: '/x' }, '/h'), '/x');
  assert.equal(t3Home({}, '/h'), '/h/.t3');
});

test('environmentId trims and rejects an empty file', async () => {
  assert.equal(await environmentId(async () => 'abc\n', '/h'), 'abc');
  await assert.rejects(environmentId(async () => '', '/h'));
});

test('environmentId hides the path of a file it cannot read', async () => {
  const missing = async (path: string): Promise<string> => {
    throw new Error(`ENOENT: no such file or directory, open '${path}'`);
  };
  await assert.rejects(environmentId(missing, '/home/someone/.t3'), (e: Error) => {
    assert.equal(e.message, 'the environment id file cannot be read');
    return true;
  });
});

test('Critical 2: pauseOf reads the retry facts under run, and malformed ones decide nothing', async () => {
  const show = (run: unknown) =>
    fakeCaller([[/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run, steps: [] }) }]]);
  const paused = { pauses: 3, resumesAt: null, updatedAt: '2026-12-13T06:00:00.000Z' };
  assert.deepEqual(await pauseOf(show(paused), 'run-1'), {
    pauses: 3,
    resumesAt: null,
    failedAt: '2026-12-13T06:00:00.000Z',
  });
  const waiting = { ...paused, resumesAt: '2026-12-13T06:05:00.000Z' };
  assert.equal((await pauseOf(show(waiting), 'run-1'))?.resumesAt, '2026-12-13T06:05:00.000Z');
  // The recorded answer nests the facts under run; a flat older answer is accepted by the same fallback as runView.
  assert.deepEqual(
    await pauseOf(
      fakeCaller([
        [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ runId: 'run-1', ...paused, steps: [] }) }],
      ]),
      'run-1',
    ),
    { pauses: 3, resumesAt: null, failedAt: '2026-12-13T06:00:00.000Z' },
  );
  // A missing or non-timestamp `resumesAt`, and a missing failure time, are unknown: the run is never counted.
  assert.equal(await pauseOf(show({ ...paused, resumesAt: undefined }), 'run-1'), null);
  assert.equal(await pauseOf(show({ ...paused, resumesAt: 'soon' }), 'run-1'), null);
  assert.equal(await pauseOf(show({ ...paused, updatedAt: undefined }), 'run-1'), null);
  assert.equal(await pauseOf(show({ ...paused, pauses: undefined }), 'run-1'), null);
});

test('threadShow decodes the fixture', async () => {
  const t3 = fakeCaller([[/^thread show thread-1 --json --messages 4$/, { stdout: fixture('t3-thread-show.json') }]]);
  const show = await threadShow(t3, 'thread-1');
  assert.equal(show.id, 'thread-1');
  assert.equal(show.title, 'o/r#1 attempt 1');
  assert.equal(show.branch, 'task/1-example');
  assert.equal(show.archived, false);
  assert.equal(show.settled, false);
  assert.equal(show.status, 'completed');
  assert.equal(show.worktreePath, null);
  assert.equal(show.projectId, 'project-1');
  assert.equal(show.providerInstanceId, 'claudeAgent');
  assert.equal(show.activeRunId, null);
  assert.equal(show.pendingBackgroundTasks, 0);
  assert.equal(show.pendingRequestCount, 0);
  assert.deepEqual(
    show.messages.map((m) => m.role),
    ['user', 'assistant'],
  );
});

test('threadShow decodes a settled thread, its status and its worktree', async () => {
  const shown = JSON.parse(fixture('t3-thread-show.json'));
  shown.thread.settled = true;
  shown.thread.status = 'stopped';
  shown.thread.worktreePath = '/t3/worktrees/r/task-1-example';
  const show = await threadShow(fakeCaller([[/./, { stdout: JSON.stringify(shown) }]]), 'thread-1');
  assert.equal(show.settled, true);
  assert.equal(show.status, 'stopped');
  assert.equal(show.worktreePath, '/t3/worktrees/r/task-1-example');
  assert.equal(show.projectId, 'project-1');
});

test('threadShow fails closed', async () => {
  await assert.rejects(threadShow(fakeCaller([[/./, { code: 1, stderr: 'down' }]]), 'x'), CommandError);
});

test('threadShow fails closed on a missing or non-boolean archived field', async () => {
  const shown = JSON.parse(fixture('t3-thread-show.json'));
  for (const archived of [undefined, 'false', 0, null]) {
    const body = { ...shown, thread: { ...shown.thread, archived } };
    const t3 = fakeCaller([[/./, { stdout: JSON.stringify(body) }]]);
    await assert.rejects(threadShow(t3, 'thread-1'), /t3 thread show: unexpected answer/, String(archived));
  }
  const archived = { ...shown, thread: { ...shown.thread, archived: true } };
  assert.equal(
    (await threadShow(fakeCaller([[/./, { stdout: JSON.stringify(archived) }]]), 'thread-1')).archived,
    true,
  );
});

test('threadsTitled matches the title exactly', async () => {
  const t3 = fakeCaller([[/^thread list --project \/p --json$/, { stdout: fixture('t3-thread-list.json') }]]);
  assert.deepEqual(await threadsTitled(t3, '/p', 'o/r#1 attempt 1'), ['thread-1']);
  assert.deepEqual(await threadsTitled(t3, '/p', 'o/r#15 attempt 1'), []);
  await assert.rejects(threadsTitled(fakeCaller([[/./, { code: 1 }]]), '/p', 't'), CommandError);
});

test('threadsTitled skips near-miss titles', async () => {
  const titles = [
    'o/r#1 attempt 10',
    'o/r#1 attempt 1 ',
    'O/R#1 attempt 1',
    'o/r#1 attempt 1 (copy)',
    'o/r#1 attempt 1',
  ];
  const list = titles.map((title, i) => ({ threadId: `t${i}`, title }));
  const t3 = fakeCaller([[/./, { stdout: JSON.stringify(list) }]]);
  assert.deepEqual(await threadsTitled(t3, '/p', 'o/r#1 attempt 1'), ['t4']);
});

test('unfinishedRuns merges the three status calls', async () => {
  const row = JSON.parse(fixture('t3-workflow-list.json'))[0];
  const answers: Record<string, unknown[]> = {
    running: [{ ...row, runId: 'a', status: 'running' }, run('z', 'other', 'running')],
    waiting: [{ ...row, runId: 'b', status: 'waiting' }],
    paused: [
      { ...row, runId: 'b', status: 'paused' },
      { ...row, runId: 'c', status: 'paused' },
    ],
  };
  const t3 = fakeCaller([
    [
      /--status (\w+) --json/,
      (args) => ({ stdout: JSON.stringify(answers[args[args.indexOf('--status') + 1] as string]) }),
    ],
  ]);
  assert.deepEqual((await unfinishedRuns(t3, 'project-conductor-task')).sort(), ['a', 'b', 'c']);
  assert.deepEqual(
    [...t3.calls].sort(),
    ['running', 'waiting', 'paused'].map((s) => `workflow list --status ${s} --json`).sort(),
  );
});

test('unfinishedRuns is empty for empty answers and throws when a call fails', async () => {
  assert.deepEqual(await unfinishedRuns(fakeCaller([[/./, { stdout: '[]' }]]), 'w'), []);
  const t3 = fakeCaller([
    [/--status paused/, { code: 1, stderr: 'down' }],
    [/./, { stdout: '[]' }],
  ]);
  await assert.rejects(unfinishedRuns(t3, 'w'), CommandError);
});

test('claimEntries lists the keys', async () => {
  const t3 = fakeCaller([
    [/^workflow store list project-conductor\/claim\/ --json$/, { stdout: fixture('t3-store-list.json') }],
  ]);
  assert.deepEqual(await claimEntries(t3), ['project-conductor/claim/fixture']);
  assert.deepEqual(await claimEntries(fakeCaller([[/./, { stdout: '[]' }]])), []);
});

test('runView reads a run’s status and its recorded result', async () => {
  const t3 = fakeCaller([
    [
      /^workflow show run-1 --json$/,
      { stdout: JSON.stringify({ run: { status: 'completed', result: [{ board: 'b' }] }, steps: [] }) },
    ],
    [/^workflow show run-2 --json$/, { stdout: JSON.stringify({ status: 'running' }) }],
  ]);
  assert.deepEqual(await runView(t3, 'run-1'), { status: 'completed', asking: false, result: [{ board: 'b' }] });
  assert.deepEqual(await runView(t3, 'run-2'), { status: 'running', asking: false, result: null });
});

test('runView treats an unfinished ask step as asking, running or waiting, and a finished one as not', async () => {
  const show = (steps: unknown[]) =>
    fakeCaller([[/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run: { status: 'waiting' }, steps }) }]]);
  assert.equal((await runView(show([{ kind: 'ask', status: 'running' }]), 'run-1')).asking, true);
  assert.equal((await runView(show([{ kind: 'ask', status: 'waiting' }]), 'run-1')).asking, true);
  assert.equal((await runView(show([{ kind: 'ask', status: 'completed' }]), 'run-1')).asking, false);
  assert.equal((await runView(show([{ kind: 'pr-wait', status: 'running' }]), 'run-1')).asking, false);
});

test('threadShow takes the last activity from updatedAt and the newest turn from the status', async () => {
  const show = async (over: object) => {
    const body = JSON.parse(fixture('t3-thread-show.json'));
    Object.assign(body.thread, over);
    return threadShow(fakeCaller([[/./, { stdout: JSON.stringify(body) }]]), 'thread-1');
  };
  assert.equal((await show({ updatedAt: '2026-12-22T08:41:09.556Z' })).lastActivityAt, '2026-12-22T08:41:09.556Z');
  assert.equal((await show({ updatedAt: 'soon' })).lastActivityAt, null);
  for (const [status, turn] of [
    ['completed', 'done'],
    ['failed', 'failed'],
    ['running', 'running'],
    ['interrupted', 'stopped'],
    ['cancelled', 'stopped'],
    [undefined, null],
  ] as const) {
    assert.equal((await show({ status })).newestTurn, turn, String(status));
  }
});

test('threadShow keeps every pull request with its state, and counts a missing list as none', async () => {
  const body = JSON.parse(fixture('t3-thread-show.json'));
  const read = () => threadShow(fakeCaller([[/./, { stdout: JSON.stringify(body) }]]), 'thread-1');
  assert.deepEqual((await read()).pullRequests, [
    { number: 11, url: 'https://github.com/o/r/pull/11', state: 'merged' },
    { number: 12, url: 'https://github.com/o/r/pull/12', state: 'open' },
  ]);
  delete body.thread.pullRequests;
  delete body.thread.pendingBackgroundTasks;
  const bare = await read();
  assert.deepEqual([bare.pullRequests, bare.pendingBackgroundTasks], [[], 0]);
});

test('WORKFLOWS holds the task, switch, tick and smoke workflows', () => {
  assert.deepEqual(
    [...WORKFLOWS],
    ['project-conductor-task', 'project-conductor-switch', 'project-conductor-tick', 'project-conductor-smoke'],
  );
});

test('readThread: a thread-specific absence is missing, any other failure is unknown', async () => {
  const kindOf = async (stderr: string) => {
    const read = await readThread(fakeCaller([[/^thread show thread-1\b/, { code: 1, stderr }]]), 'thread-1');
    return read.kind;
  };
  assert.equal(await kindOf('t3: configuration file not found'), 'unknown');
  assert.equal(await kindOf('t3: no such thread thread-10'), 'unknown');
  assert.equal(await kindOf('t3: thread thread-10 not found'), 'unknown');
  assert.equal(await kindOf('t3: thread_not_found'), 'missing');
  assert.equal(await kindOf('t3: thread thread-1 not found'), 'missing');
});
