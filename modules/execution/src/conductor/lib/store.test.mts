import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { CommandError } from './github.mts';
import { commandRuns, commandStore } from './store.mts';

const KEY = 'project-conductor/run/run-1';

test('get reads the entry under its exact key', async () => {
  const rows = [
    { key: KEY, value: { a: 1 } },
    { key: `${KEY}-other`, value: 2 },
  ];
  const t3 = fakeCaller([
    [/^workflow store list /, { stdout: JSON.stringify(rows) }],
    [/./, { stdout: '[]' }],
  ]);
  assert.deepEqual(await commandStore(t3).get(KEY), { a: 1 });
  assert.equal(await commandStore(t3).get('project-conductor/run/none'), null);
});

test('put passes the value as one JSON argument', async () => {
  const t3 = fakeCaller([[/./, {}]]);
  await commandStore(t3).put(KEY, { b: [1, 2] });
  assert.deepEqual(t3.calls, [`workflow store set ${KEY} {"b":[1,2]}`]);
});

test('delete deletes the entry', async () => {
  const t3 = fakeCaller([[/./, {}]]);
  await commandStore(t3).delete(KEY);
  assert.deepEqual(t3.calls, [`workflow store delete ${KEY}`]);
});

test('the store fails closed and refuses update', async () => {
  const down = fakeCaller([[/./, { code: 1, stderr: 'down' }]]);
  await assert.rejects(commandStore(down).get(KEY), CommandError);
  await assert.rejects(commandStore(down).put(KEY, 1), CommandError);
  await assert.rejects(commandStore(down).delete(KEY), CommandError);
  await assert.rejects(commandStore(down).entries('project-conductor/'), CommandError);
  await assert.rejects(
    commandStore(down).update(KEY, (v) => v),
    /start a tick/,
  );
});

test('entries lists the prefix', async () => {
  const rows = [{ key: KEY, value: { a: 1 } }];
  const t3 = fakeCaller([[/^workflow store list project-conductor\/run\/ --json$/, { stdout: JSON.stringify(rows) }]]);
  assert.deepEqual(await commandStore(t3).entries('project-conductor/run/'), rows);
  assert.deepEqual(t3.calls, ['workflow store list project-conductor/run/ --json']);
});

test('entries are sorted by key', async () => {
  const rows = [
    { key: 'project-conductor/run/b', value: 2 },
    { key: 'project-conductor/run/a', value: 1 },
  ];
  const t3 = fakeCaller([[/^workflow store list project-conductor\/run\/ --json$/, { stdout: JSON.stringify(rows) }]]);
  const found = await commandStore(t3).entries('project-conductor/run/');
  assert.equal(Array.isArray(found), true);
  assert.deepEqual(
    (found as { key: string }[]).map((row) => row.key),
    ['project-conductor/run/a', 'project-conductor/run/b'],
  );
});

test('runs of another workflow are left out', async () => {
  const rows = [
    { runId: 'run-1', workflow: 'project-conductor-task', status: 'running' },
    { runId: 'run-2', workflow: 'project-conductor-tick', status: 'running' },
  ];
  const t3 = fakeCaller([[/./, { stdout: JSON.stringify(rows) }]]);
  assert.deepEqual(
    (await commandRuns(t3)({ workflow: 'project-conductor-task', statuses: [] })).map((run) => run.id),
    ['run-1'],
  );
});

test('runs queries each status with the tag and maps the rows', async () => {
  const row = {
    runId: 'run-1',
    workflow: 'project-conductor-task',
    title: 'o/r#7 attempt 1',
    status: 'running',
    detail: null,
    startedAt: '2026-01-01T00:00:00.000Z',
    endedAt: null,
  };
  const t3 = fakeCaller([
    [
      /--status (\w+).*--json$/,
      (args) => ({
        stdout: JSON.stringify([
          { ...row, runId: `run-${args[args.indexOf('--status') + 1]}`, status: args[args.indexOf('--status') + 1] },
        ]),
      }),
    ],
  ]);
  const runs = await commandRuns(t3)({
    workflow: 'project-conductor-task',
    tag: 'https://github.com/orgs/o/projects/1',
    statuses: ['running', 'waiting'],
  });
  assert.deepEqual(runs, [
    {
      id: 'run-running',
      key: '',
      title: 'o/r#7 attempt 1',
      status: 'running',
      tags: [],
      startedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'run-waiting',
      key: '',
      title: 'o/r#7 attempt 1',
      status: 'waiting',
      tags: [],
      startedAt: '2026-01-01T00:00:00.000Z',
    },
  ]);
  assert.deepEqual(t3.calls, [
    'workflow list --status running --tag https://github.com/orgs/o/projects/1 --json',
    'workflow list --status waiting --tag https://github.com/orgs/o/projects/1 --json',
  ]);
});

test('an empty status list asks one unfiltered snapshot then once per status and keeps one row per id', async () => {
  const row = {
    id: 'run-1',
    workflow: 'project-conductor-task',
    key: 'k',
    title: 't',
    status: 'completed',
    detail: 'queue p',
    tags: ['a'],
    startedAt: 's',
    endedAt: 'e',
  };
  const statuses = ['running', 'waiting', 'paused', 'completed', 'stopped', 'skipped', 'cancelled'];
  // A run moving between statuses is seen only by the unfiltered snapshot; an old one only by its status query.
  const moving = { ...row, id: 'run-moving', status: 'running' };
  const t3 = fakeCaller([
    [
      /^workflow list( --status (\w+))? --json$/,
      (args) => ({
        stdout: JSON.stringify(args[3] === undefined ? [moving] : args[3] === 'completed' ? [row, row] : []),
      }),
    ],
  ]);
  assert.deepEqual(await commandRuns(t3)({ workflow: 'project-conductor-task', statuses: [] }), [
    {
      id: 'run-moving',
      key: 'k',
      title: 't',
      status: 'running',
      detail: 'queue p',
      tags: ['a'],
      startedAt: 's',
      endedAt: 'e',
    },
    {
      id: 'run-1',
      key: 'k',
      title: 't',
      status: 'completed',
      detail: 'queue p',
      tags: ['a'],
      startedAt: 's',
      endedAt: 'e',
    },
  ]);
  assert.deepEqual(t3.calls, [
    'workflow list --json',
    ...statuses.map((status) => `workflow list --status ${status} --json`),
  ]);
});

test('the run reader refuses a key prefix and fails closed', async () => {
  const t3 = fakeCaller([[/./, { stdout: '[]' }]]);
  await assert.rejects(commandRuns(t3)({ workflow: 'w', keyPrefix: 'k', statuses: [] }), /key prefix/);
  await assert.rejects(
    commandRuns(fakeCaller([[/./, { code: 1, stderr: 'down' }]]))({ workflow: 'w', statuses: [] }),
    CommandError,
  );
});
