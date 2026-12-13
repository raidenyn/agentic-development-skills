import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { CommandError } from './github.mts';
import { claimEntries, environmentId, startRun, t3Home, threadShow, threadsTitled, unfinishedRuns } from './server.mts';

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

test('threadShow decodes the fixture', async () => {
  const t3 = fakeCaller([[/^thread show thread-1 --json --messages 4$/, { stdout: fixture('t3-thread-show.json') }]]);
  const show = await threadShow(t3, 'thread-1');
  assert.equal(show.id, 'thread-1');
  assert.equal(show.title, 'o/r#1 attempt 1');
  assert.equal(show.branch, 'task/1-example');
  assert.equal(show.archived, false);
  assert.equal(show.providerInstanceId, 'claudeAgent');
  assert.equal(show.activeRunId, null);
  assert.equal(show.pendingBackgroundTasks, 0);
  assert.equal(show.pendingRequestCount, 0);
  assert.deepEqual(
    show.messages.map((m) => m.role),
    ['user', 'assistant'],
  );
});

test('threadShow fails closed', async () => {
  await assert.rejects(threadShow(fakeCaller([[/./, { code: 1, stderr: 'down' }]]), 'x'), CommandError);
});

test('threadsTitled matches the title exactly', async () => {
  const t3 = fakeCaller([[/^thread list --project \/p --json$/, { stdout: fixture('t3-thread-list.json') }]]);
  assert.deepEqual(await threadsTitled(t3, '/p', 'o/r#1 attempt 1'), ['thread-1']);
  assert.deepEqual(await threadsTitled(t3, '/p', 'o/r#15 attempt 1'), []);
  await assert.rejects(threadsTitled(fakeCaller([[/./, { code: 1 }]]), '/p', 't'), CommandError);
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

test('startRun passes the input as one argument and returns trimmed stdout', async () => {
  const t3 = fakeCaller([[/./, { stdout: 'run abc started\n' }]]);
  const input = { board: 'b', repo: 'o/r', issue: 1, attempt: 1, ready: 'Ready', project: '/p' };
  assert.equal(await startRun(t3, input, 'k1'), 'run abc started');
  assert.equal(t3.calls[0], `workflow start project-conductor-task --input ${JSON.stringify(input)} --key k1`);
  await assert.rejects(startRun(fakeCaller([[/./, { code: 1 }]]), input, 'k'), CommandError);
});
