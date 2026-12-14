import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveBoard,
  type BoardWorld,
} from '../../tests/support/conductor/fake-driver.mts';
import type { FakeBoard, FakeItem } from '../../tests/support/conductor/fake-github.mts';
import { fakeItem } from '../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../tests/support/conductor/fakes.mts';
import type { BoardResult, Op, RunEnd, TickInput } from './lib/conductor.types.mts';
import { isFailure, listRuns, within } from './lib/ops.mts';
import { boardPool } from './lib/run-key.mts';
import { TASK_WORKFLOW } from './lib/server.mts';
import { NOT_LISTED, handTickKey, tick, tickInput } from './tick.mts';

const PROJECT = 'project-conductor/project/';
const KEEPER_KEY = 'project-conductor/keeper';
/** The shape of each discovery query: none of them may be sent for a hand tick. */
const DISCOVERY_QUERIES = [
  'viewer { login boards: projectsV2(',
  'organizations(first:',
  'repositories(first:',
  'org: organization(login: $login) { boards:',
  'owner: user(login: $login) { boards:',
  'owner: organization(login: $login) { boards:',
];

/** The board of the world's first board, by its URL. */
const boardUrl = (w: BoardWorld): string => `https://github.com/users/${w.state.repo.owner}/projects/1`;
const repo = (w: BoardWorld): string => w.state.repo.nameWithOwner;

/** A world whose board names this server and whose repository has a verified project entry and keeper folder. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  w.store.values.set(`${PROJECT}${repo(w)}`, { folder: '/work/r' });
  return w;
}

/** One board of another account, with the fields and readme of the first. */
function anotherBoard(w: BoardWorld, owner: string, number: number, items: FakeItem[] = []): FakeBoard {
  return {
    url: `https://github.com/users/${owner}/projects/${number}`,
    id: `PVT_${owner}_${number}`,
    kind: 'users',
    owner,
    number,
    readme: README,
    fields: w.state.fields,
    items,
  };
}

/** One tick driven as the run it is, with `input`. */
async function driveOne(w: BoardWorld, input: TickInput): Promise<BoardResult[]> {
  const driven = await driveBoard(w, [() => tick(input, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;
  assert.equal(end.outcome, 'completed', JSON.stringify(end));
  return end.results;
}

const agentOps = (ops: Op[]): Op[] => ops.filter((op) => op.op === 'agent');

test('handTickKey names the canonical board and differs with the nonce', () => {
  const now = new Date('2026-12-14T09:30:00.000Z');
  const first = handTickKey('https://github.com/Users/Owner/Projects/001/views/1/', now, 'a');
  const second = handTickKey('https://github.com/users/owner/projects/1', now, 'b');
  assert.equal(first, 'hand/https://github.com/users/owner/projects/1/2026-12-14T09:30:00.000Z/a');
  assert.notEqual(first, second);
  assert.throws(() => handTickKey('https://example.com/x', now, 'a'), /not a GitHub Project board URL/);
});

test('tickInput maps the timer, the delivery and the command line', () => {
  assert.deepEqual(tickInput({ scheduledAt: '2026-12-14T09:30:00.000Z' }), { trigger: 'timer' });
  const request = { method: 'POST', headers: { a: 'b' }, query: {}, body: '{}' };
  assert.deepEqual(tickInput(request), { trigger: 'webhook', request });
  assert.deepEqual(tickInput({ manual: true, board: 'https://github.com/users/o/projects/1' }), {
    trigger: 'hand',
    board: 'https://github.com/users/o/projects/1',
  });
  assert.deepEqual(
    tickInput({
      manual: true,
      board: 'b',
      issue: 'o/r#7',
      restart: { repo: 'o/r', issue: 7, attempt: 2 },
    }),
    { trigger: 'hand', board: 'b', issue: 'o/r#7', restart: { repo: 'o/r', issue: 7, attempt: 2 } },
  );
  assert.throws(() => tickInput({ nothing: true }), /names no trigger/);
  assert.throws(() => tickInput({ manual: true }), /needs the board/);
});

test('Idle board: a timer tick writes nothing, sends no notice and starts no run', async () => {
  const w = world();
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;
  assert.equal(end.outcome, 'completed');
  assert.equal(end.results.length, 1);
  assert.equal(end.results[0]?.failed, undefined);
  // The order of the spec, with the end-of-board check, the missed-event condition and the sweep's place kept even
  // though the later tasks fill them in: a timer tick with no missed event runs no trigger check.
  assert.deepEqual(end.results[0]?.phases, [
    'preflight',
    'read',
    'repair',
    'settle',
    'read-again',
    'identity-again',
    'projects',
    'end-of-board',
    'reconcile',
    'stuck',
    'start',
    'parked',
    'missed-event',
    'sweep',
  ]);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 0);
  assert.deepEqual(agentOps(driven.scripts[0]?.ops ?? []), []);
  assert.deepEqual(w.sent, []);
});

test('Hand tick for one board: nothing is read or started on the other', async () => {
  const w = world();
  const second = anotherBoard(w, 'other-account', 2);
  second.items = [fakeItem(5, { fields: { status: { name: 'Ready', updatedAt: '2026-12-13T04:00:00Z' } } })];
  w.state.boards.push(second);
  const results = await driveOne(w, { trigger: 'hand', board: boardUrl(w) });
  assert.equal(results.length, 1);
  assert.deepEqual(results[0]?.phases.slice(-2), ['listed', 'sweep']);
  // A hand tick runs no discovery: none of the enumeration queries of design D4 is sent, and the other board is
  // neither read nor started.
  for (const enumeration of DISCOVERY_QUERIES) {
    assert.ok(!w.gh.calls.some((call) => call.includes(enumeration)), `${enumeration} was sent`);
  }
  assert.ok(!w.gh.calls.some((call) => call.includes('number=2')), w.gh.calls.join('\n'));
  assert.ok(!w.gh.calls.some((call) => call.startsWith('project view 2 ')));
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(second.items[0]?.fields.attempt, null);
});

test('Board names a conductor thread: nothing more of it is read and nothing is written', async () => {
  const w = world();
  w.state.readme = README.replace('server:env-1', 'thread-1');
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results[0]?.phases.length, 1);
  assert.ok((results[0]?.notes.join('\n') ?? '').includes('does not name this server'));
  assert.ok(!w.gh.calls.some((call) => call.includes('items(first:')));
  assert.deepEqual(w.gh.writes(), []);
});

test('Board renamed to another server: the next tick does not conduct it', async () => {
  const w = world();
  w.state.readme = README.replace('server:env-1', 'server:env-2');
  const results = await driveOne(w, { trigger: 'timer' });
  assert.ok((results[0]?.notes.join('\n') ?? '').includes('does not name this server'));
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 0);
});

test('One readme cannot be read: the other board is conducted and the failure is reported', async () => {
  const w = world();
  const second = anotherBoard(w, 'other-account', 2, [fakeItem(5, { issue: { repository: repo(w) } })]);
  w.state.boards.push(second);
  w.state.readmeBroken = [second.url];
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results.length, 2);
  const broken = results.find((r) => r.board === second.url);
  const kept = results.find((r) => r.board === boardUrl(w));
  assert.match(broken?.failed ?? '', /Server Error/);
  assert.equal(kept?.failed, undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('A board field is missing: nothing is started and Settle still runs', async () => {
  const w = world();
  w.state.fields = w.state.fields.filter((f) => f.name !== 'Run thread');
  const results = await driveOne(w, { trigger: 'timer' });
  assert.ok((results[0]?.gaps.join('\n') ?? '').includes('Run thread'));
  assert.ok(results[0]?.phases.includes('settle'));
  assert.deepEqual(w.gh.writes(), []);
});

test('Repository with two projects: its tasks are not started and the gap names both', async () => {
  const w = world();
  w.store.values.delete(`${PROJECT}${repo(w)}`);
  w.answers.agent = anyAgent(() => ({
    outcome: 'done',
    value: {
      done: true,
      projects: [
        { folder: '/one', repository: repo(w) },
        { folder: '/two', repository: repo(w) },
      ],
    },
  }));
  const results = await driveOne(w, { trigger: 'timer' });
  const gaps = results[0]?.gaps.join('\n') ?? '';
  assert.ok(gaps.includes('/one') && gaps.includes('/two'), gaps);
  assert.deepEqual(w.gh.writes(), []);
});

/** The calls that read a board, which happen inside its lock; discovery runs before it and is not one of them. */
const boardCalls = (calls: string[]): string[] =>
  calls.filter(
    (call) =>
      !['boards: projectsV2', 'organizations(first:', 'repositories(first:'].some((part) => call.includes(part)),
  );

test('Two ticks of one board run one after the other inside the lock', async () => {
  const solo = world();
  await driveOne(solo, { trigger: 'timer' });
  const once = boardCalls([...solo.gh.calls]);
  const w = world();
  const driven = await driveBoard(w, [
    () => tick({ trigger: 'timer' }, 'run-1', w.deps),
    () => tick({ trigger: 'timer' }, 'run-2', w.deps),
  ]);
  assert.deepEqual(
    driven.scripts.map((s) => (s.end as RunEnd).outcome),
    ['completed', 'completed'],
  );
  assert.deepEqual(boardCalls(w.gh.calls), [...once, ...once]);
  assert.deepEqual(w.gh.writes(), []);
});

test('Two forms of one board URL use the same pool', async () => {
  const w = world();
  const urls = [
    `https://github.com/users/${w.state.repo.owner}/projects/1/views/1/`,
    `https://github.com/Users/${w.state.repo.owner}/Projects/001`,
  ];
  const driven = await driveBoard(
    w,
    urls.map((board) => () => tick({ trigger: 'hand', board }, 'run-1', w.deps)),
  );
  const pools = driven.scripts.map((s) => {
    const op = s.ops.find((o) => o.op === 'within');
    return op === undefined ? '' : op.pool;
  });
  assert.deepEqual(pools, [boardPool(urls[0]!), boardPool(urls[0]!)]);
  assert.equal(pools[0], `project-conductor/board/https://github.com/users/${w.state.repo.owner}/projects/1`);
});

test('a tick that sends no notice and whose repositories have a verified project entry yields no agent operation', async () => {
  const w = world();
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  assert.deepEqual(agentOps(driven.scripts[0]?.ops ?? []), []);
  assert.deepEqual(w.sent, []);
});

test('A step of the tick fails inside the lock: the board part ends with the failure and the run is not paused', async () => {
  const w = world();
  w.state.readmeBroken = [boardUrl(w)];
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;
  assert.equal(end.outcome, 'completed');
  assert.match(end.results[0]?.failed ?? '', /Server Error/);
  assert.equal(w.cos.get('script-1')?.done, true);
  assert.deepEqual(w.gh.writes(), []);

  // The primitive behind `runs` answers with its failure as a value, so the board's part ends without a pause.
  const other = boardWorld();
  other.failures.add('runs');
  const script = function* (): Generator<Op, RunEnd, unknown> {
    return yield* within(boardPool('https://github.com/users/u/projects/1'), function* () {
      const runs = yield* listRuns('runs-1', { workflow: TASK_WORKFLOW, statuses: [] });
      return isFailure(runs)
        ? { outcome: 'stopped', reason: runs.failed }
        : { outcome: 'skipped', reason: 'the runs were read' };
    });
  };
  const drivenOther = await driveBoard(other, [script]);
  assert.deepEqual(drivenOther.scripts[0]?.end, { outcome: 'stopped', reason: 'runs failed' });
  assert.equal(other.cos.get('script-1')?.done, true);
});

test('Board of the repository owner account: the tick conducts it', async () => {
  const w = boardWorld();
  w.state.readme = README;
  w.state.repo = { ...w.state.repo, nameWithOwner: 'another-account/repo', owner: 'another-account' };
  w.state.item.issue.repository = 'another-account/repo';
  w.state.boards = [anotherBoard(w, 'another-account', 1, [w.state.item])];
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results.length, 1);
  assert.equal(results[0]?.board, 'https://github.com/users/another-account/projects/1');
  assert.equal(results[0]?.failed, undefined);
  assert.ok(results[0]?.phases.includes('preflight'));
});

test('Linked board of a third account: the tick conducts it', async () => {
  const w = boardWorld();
  w.state.readme = README;
  w.state.repo = { ...w.state.repo, nameWithOwner: 'third/repo', owner: 'third' };
  w.state.boards = [anotherBoard(w, 'acct', 3, [fakeItem(9, { issue: { repository: 'third/repo' } })])];
  const results = await driveOne(w, { trigger: 'timer' });
  assert.deepEqual(
    results.map((r) => [r.board, r.failed]),
    [['https://github.com/users/acct/projects/3', undefined]],
  );
});

test('Unlinked board of a third account: the hand tick conducts it and names the link', async () => {
  const w = boardWorld();
  const board = anotherBoard(w, 'third', 10, [fakeItem(11, { issue: { repository: 'third/other' } })]);
  w.state.boards.push(board);
  w.answers.agent = anyAgent(() => ({ outcome: 'done', value: { done: true, projects: [] } }));
  const results = await driveOne(w, { trigger: 'hand', board: board.url });
  assert.equal(results.length, 1);
  assert.deepEqual(results[0]?.notes, [NOT_LISTED]);
});

test('a hand tick of a URL that is not a board stops before any read', async () => {
  const w = world();
  const driven = await driveBoard(w, [
    () => tick({ trigger: 'hand', board: 'https://example.com/not-a-board' }, 'run-1', w.deps),
  ]);
  const end = driven.scripts[0]?.end as RunEnd;
  assert.equal(end.outcome, 'stopped');
  assert.match((end as { reason: string }).reason, /cannot be read: not a GitHub Project board URL/);
  assert.deepEqual(w.gh.calls, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('a repository gap of the preflight is kept, and its project runs no helper turn', async () => {
  const w = world();
  w.state.repo.push = false;
  w.store.values.delete(`${PROJECT}${repo(w)}`);
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;
  const gaps = end.results[0]?.gaps.join('\n') ?? '';
  assert.ok(gaps.includes('push'), gaps);
  assert.deepEqual(
    driven.scripts[0]?.ops.filter((op) => op.op === 'agent'),
    [],
  );
  assert.equal(w.store.values.has(`${PROJECT}${repo(w)}`), false);
});

test('a board renamed during the tick is rechecked and drives no further write', async () => {
  const w = world();
  w.store.values.delete(`${PROJECT}${repo(w)}`);
  // The first board read is the preflight's, the second the tick's, the third the read again.
  let reads = 0;
  w.state.hooks = {
    'board-items': (state) => {
      reads += 1;
      if (reads === 3) state.readme = README.replace('server:env-1', 'server:env-2');
    },
  };
  w.answers.agent = anyAgent(() => ({ outcome: 'done', value: { done: true, projects: [] } }));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.ok((results[0]?.notes.join('\n') ?? '').includes('no longer names this server'));
  assert.ok(!results[0]?.phases.includes('projects'));
  // An early stop leaves the sweep to the next tick.
  assert.deepEqual(results[0]?.phases.slice(-1), ['identity-again']);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.store.values.has(`${PROJECT}${repo(w)}`), false);
});

test('no sweep runs after a failed read again, and the board part stops there', async () => {
  const w = world();
  let reads = 0;
  w.state.hooks = {
    'board-items': () => {
      reads += 1;
      if (reads === 3) throw new Error('the board read broke');
    },
  };
  const results = await driveOne(w, { trigger: 'timer' });
  assert.match(results[0]?.failed ?? '', /the board read broke/);
  assert.ok(!results[0]?.phases.includes('read-again'));
  assert.ok(!results[0]?.phases.includes('projects'));
  assert.ok(!results[0]?.phases.includes('sweep'));
  assert.deepEqual(results[0]?.phases.slice(-1), ['settle']);
});

test('a t3 command that fails for the keeper check stops the board, and no helper turn runs', async () => {
  const w = world();
  w.store.values.delete(`${PROJECT}${repo(w)}`);
  // A diagnostic a loose classifier reads as "no project": the whole message decides, and this one is no project fact.
  w.deps.t3 = fakeCaller([[/thread list --project/, { code: 1, stderr: 'cannot access database: permission denied' }]]);
  w.answers.agent = anyAgent(() => ({ outcome: 'done', value: { done: true, projects: [] } }));
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;
  assert.match(end.results[0]?.failed ?? '', /cannot access database: permission denied/);
  assert.deepEqual(
    driven.scripts[0]?.ops.filter((op) => op.op === 'agent'),
    [],
  );
  assert.ok(!end.results[0]?.phases.includes('sweep'));
  assert.deepEqual(w.gh.writes(), []);
});

test('a store failure ends the board part at its first read, with no helper turn and no write', async () => {
  const w = world();
  w.store.values.delete(`${PROJECT}${repo(w)}`);
  w.failures.add('store');
  w.answers.agent = anyAgent(() => ({ outcome: 'done', value: { done: true, projects: [] } }));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.match(results[0]?.failed ?? '', /store failed/);
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  assert.equal((driven.scripts[0]?.ops ?? []).filter((op) => op.op === 'agent').length, 0);
  assert.deepEqual(w.gh.writes(), []);
  assert.ok(!results[0]?.phases.includes('start'));
});

test('a failed discoverability check ends the board part of a hand tick', async () => {
  const w = world();
  const inner = w.deps.gh;
  w.deps.gh = async (args, opts) => {
    const line = args.join(' ');
    if (line.includes('viewer { login }')) return { code: 1, stdout: '', stderr: 'down', timedOut: false };
    return inner(args, opts);
  };
  const results = await driveOne(w, { trigger: 'hand', board: boardUrl(w) });
  assert.match(results[0]?.failed ?? '', /down/);
  assert.ok(!results[0]?.phases.includes('listed'));
  assert.deepEqual(w.gh.writes(), []);
});

for (const { name, error } of [
  {
    name: 'RATE_LIMITED on the organization',
    error: { type: 'RATE_LIMITED', path: ['organization'], message: 'API rate limit exceeded' },
  },
  {
    name: 'NOT_FOUND on the membership field',
    error: { type: 'NOT_FOUND', path: ['organization', 'viewerIsAMember'], message: 'Membership field not found' },
  },
  {
    name: 'NOT_FOUND with an empty path',
    error: { type: 'NOT_FOUND', path: [], message: 'Path is empty' },
  },
  {
    name: 'NOT_FOUND without a path',
    error: { type: 'NOT_FOUND', message: 'Path is absent' },
  },
]) {
  test(`a hand tick reports ${name} as a failure, not non-membership`, async () => {
    const w = boardWorld();
    const board: FakeBoard = {
      url: 'https://github.com/orgs/acct/projects/5',
      id: 'PVT_acct_5',
      kind: 'orgs',
      owner: 'acct',
      number: 5,
      readme: README,
      fields: w.state.fields,
      items: [fakeItem(12, { issue: { repository: 'acct/repo' } })],
    };
    w.state.boards = [board];
    w.state.orgErrors['acct'] = error;
    const results = await driveOne(w, { trigger: 'hand', board: board.url });
    assert.ok(results[0]?.failed?.includes(error.message), JSON.stringify(results[0]));
    assert.ok(!results[0]?.phases.includes('listed'));
    assert.deepEqual(w.gh.writes(), []);
  });
}

test('a failed listing ends the tick with a status line and no write', async () => {
  const w = world();
  w.deps.gh = fakeCaller([[/./, { code: 1, stderr: 'gh: Server Error (HTTP 500)' }]]);
  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as RunEnd;
  assert.equal(end.outcome, 'stopped');
  assert.match((end as { reason: string }).reason, /board listing failed/);
  assert.deepEqual(w.gh.writes(), []);
});
