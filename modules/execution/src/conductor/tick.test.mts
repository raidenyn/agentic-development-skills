import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveBoard,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../../tests/support/conductor/fake-driver.mts';
import type { FakeBoard, FakeItem, FakeItemOver } from '../../../../tests/support/conductor/fake-github.mts';
import { fakeItem, issueKey } from '../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../../tests/support/conductor/fakes.mts';
import { readBoardItems } from './lib/board.mts';
import type { BoardResult, Op, RunEnd, TickInput } from './lib/conductor.types.mts';
import { ORIGIN_KEY, TRIGGERS_PREFIX } from './lib/hooks.mts';
import { emptyLedger, ledgerKey } from './lib/ledger.mts';
import { isFailure, listRuns, within } from './lib/ops.mts';
import { passKey } from './lib/pace.mts';
import { boardPool, runKey } from './lib/run-key.mts';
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
  // GitHub's own stamp of a write is newer than the tick's clock: the release's renewed Ready is its own.
  w.state.now = '2026-12-13T07:00:02Z';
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

/** Forgets the board's last full pass, as if `reconcileMinutes` had passed: the next timer tick conducts the board. */
function gapPassed(w: BoardWorld): void {
  w.store.values.delete(passKey(boardUrl(w)));
}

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
    'refresh',
    'start',
    'parked',
    'missed-event',
    'sweep',
    'pass',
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
  assert.deepEqual(results[0]?.phases.slice(-3), ['listed', 'sweep', 'pass']);
  // A hand tick runs no discovery: none of the enumeration queries of design D4 is sent, and the other board is
  // neither read nor started.
  for (const enumeration of DISCOVERY_QUERIES) {
    assert.ok(!w.gh.calls.some((call) => call.includes(enumeration)), `${enumeration} was sent`);
  }
  assert.ok(!w.gh.calls.some((call) => call.includes('number=2')), w.gh.calls.join('\n'));
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(second.items[0]?.fields.attempt, null);
});

test('Board names a thread id of an earlier version: it is not this server, nothing more is read or written', async () => {
  const w = world();
  w.state.readme = README.replace('server:env-1', 'thread-1');
  const results = await driveOne(w, { trigger: 'timer' });
  assert.deepEqual(results[0]?.phases, ['preflight']);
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
  // The second tick takes the lock only after the first one's full pass, so it finds that pass and is paced: it reads
  // the readme for `reconcileMinutes` and nothing else.
  const second = (driven.scripts[1]!.end as Extract<RunEnd, { results: BoardResult[] }>).results[0];
  assert.deepEqual(second?.phases, ['pace']);
  assert.match(second?.skipped ?? '', /under reconcileMinutes 30/);
  const after = boardCalls(w.gh.calls).slice(once.length);
  assert.deepEqual(boardCalls(w.gh.calls).slice(0, once.length), once);
  assert.equal(after.length, 1);
  assert.match(after[0] ?? '', /node\(id: \$project\) \{ \.\.\. on ProjectV2 \{ readme \} \}/);
  assert.deepEqual(w.gh.writes(), []);
});

// ---- reconcileMinutes: the per-board gap of timer ticks ----

const PASS_AT = '2026-12-13T07:00:00.000Z';

/** A world whose board had a full pass `minutesAgo` before the clock, with `reconcileMinutes` set to `minutes`. */
function pacedWorld(minutesAgo: number, minutes = 30): BoardWorld {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', `conductor: server:env-1\nreconcileMinutes: ${minutes}`);
  const at = new Date(Date.parse(PASS_AT) - minutesAgo * 60_000).toISOString();
  w.store.values.set(passKey(boardUrl(w)), { at });
  return w;
}

test('reconcileMinutes: a timer tick inside the gap skips the board with no write, no start and no record', async () => {
  const w = pacedWorld(24);
  w.state.boards[0]!.items.push(readyItem(2));
  const before = w.store.values.get(passKey(boardUrl(w)));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.deepEqual(results[0]?.phases, ['pace']);
  assert.equal(results[0]?.skipped, 'the last full pass was 24 minutes ago, under reconcileMinutes 30');
  assert.equal(results[0]?.start, undefined);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 0);
  assert.deepEqual(w.store.values.get(passKey(boardUrl(w))), before);
});

test('reconcileMinutes: a timer tick once the gap has passed conducts the board and records the pass', async () => {
  const w = pacedWorld(30);
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results[0]?.skipped, undefined);
  assert.equal(results[0]?.phases[0], 'preflight');
  assert.equal(results[0]?.phases.at(-1), 'pass');
  assert.deepEqual(w.store.values.get(passKey(boardUrl(w))), { at: PASS_AT });
});

test('reconcileMinutes: the pass is stamped when it started, so the timer tick a gap later conducts it', async () => {
  const w = world();
  const start = Date.parse(PASS_AT);
  let reads = 0;
  // The first read is the start of the board's part; every later read is four minutes on, as in a slow pass.
  w.deps.now = () => new Date(start + (reads++ === 0 ? 0 : 4 * 60_000));
  await driveOne(w, { trigger: 'timer' });
  assert.deepEqual(w.store.values.get(passKey(boardUrl(w))), { at: PASS_AT });
});

test('reconcileMinutes: a timer tick that reaches the board seconds sooner than the last pass still conducts it', async () => {
  // The pass started 29 minutes 54 seconds before this tick reached the board: due, not one timer period away.
  const w = pacedWorld(29.9);
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results[0]?.skipped, undefined);
  assert.equal(results[0]?.phases.at(-1), 'pass');
});

test('reconcileMinutes: the readme value decides the gap', async () => {
  const w = pacedWorld(14, 20);
  assert.match(
    (await driveOne(w, { trigger: 'timer' }))[0]?.skipped ?? '',
    /14 minutes ago, under reconcileMinutes 20/,
  );
  const late = pacedWorld(14, 10);
  assert.equal((await driveOne(late, { trigger: 'timer' }))[0]?.skipped, undefined);
});

test('reconcileMinutes: a hand tick inside the gap conducts the board and records its pass', async () => {
  const w = pacedWorld(1);
  const results = await driveOne(w, { trigger: 'hand', board: boardUrl(w) });
  assert.equal(results[0]?.skipped, undefined);
  assert.ok(results[0]?.phases.includes('start'));
  assert.deepEqual(w.store.values.get(passKey(boardUrl(w))), { at: PASS_AT });
});

test('reconcileMinutes: a board with no pass record is conducted by a timer tick without a readme read for the pace', async () => {
  const w = world();
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results[0]?.skipped, undefined);
  assert.ok(!w.gh.calls.some((call) => call.includes('node(id: $project)')));
  assert.deepEqual(w.store.values.get(passKey(boardUrl(w))), { at: PASS_AT });
});

test('reconcileMinutes: a pace read that fails conducts the board and says so', async () => {
  const w = pacedWorld(1);
  const gh = w.deps.gh;
  w.deps.gh = async (args) =>
    args.some((arg) => arg.includes('node(id: $project)'))
      ? { code: 1, stdout: '', stderr: 'gh: Server Error (HTTP 500)', timedOut: false }
      : gh(args);
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(results[0]?.skipped, undefined);
  assert.ok(results[0]?.notes.some((note) => note.startsWith('the pace read failed, the board is conducted:')));
  assert.equal(results[0]?.phases.at(-1), 'pass');
});

test('reconcileMinutes: a board part that stops early records no pass', async () => {
  const w = world();
  w.state.readme = README.replace('server:env-1', 'server:env-2');
  await driveOne(w, { trigger: 'timer' });
  assert.equal(w.store.values.has(passKey(boardUrl(w))), false);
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

test('Unlinked board of a third account: the hand tick conducts it and names the missing access', async () => {
  const w = boardWorld();
  const board = anotherBoard(w, 'third', 10, [fakeItem(11, { issue: { repository: 'third/other' } })]);
  w.state.boards.push(board);
  w.answers.agent = anyAgent(() => ({ outcome: 'done', value: { done: true, projects: [] } }));
  const results = await driveOne(w, { trigger: 'hand', board: board.url });
  assert.equal(results.length, 1);
  assert.deepEqual(results[0]?.notes, [NOT_LISTED]);
  assert.match(NOT_LISTED, /access to a repository of the board's owner/);
  assert.doesNotMatch(NOT_LISTED, /link/);
});

test('Held board: a timer tick starts nothing and writes nothing on it', async () => {
  const w = world();
  oneSlot(w);
  w.state.readme = README.replace('server:env-1', 'held');
  w.state.boards[0]!.items.push(readyItem(2));
  await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 0);
  assert.deepEqual(w.gh.writes(), []);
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
    w.state.orgErrors.acct = error;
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

// ---- Start on the tick (tasks.md 5.6 and 5.7) ----

const OWNER = 'raidenyn-shadow';
const READY_STAMP = '2026-12-13T04:19:46Z';

/** The run key of one Ready item of the world's repository. */
const readyKeyOf = (w: BoardWorld, issue: number): string =>
  runKey({ repo: repo(w), issue, attempt: 1, ready: READY_STAMP });

/** The world with `maxParallel: 1` in its settings block. */
function oneSlot(w: BoardWorld): void {
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 1');
}

/** One Ready item of the world's repository, with the owner as author. */
function readyItem(n: number, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: { author: OWNER, body: `<!-- task: o/rfc/${n} -->`, ...over.issue },
    fields: { ...over.fields, status: over.fields?.status ?? { name: 'Ready', updatedAt: READY_STAMP } },
  });
}

test('a hand start and a timer tick at once with one free slot start one run', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items.push(readyItem(2), readyItem(3));
  const driven = await driveBoard(w, [
    () => tick({ trigger: 'timer' }, 'run-timer', w.deps),
    () => tick({ trigger: 'hand', board: boardUrl(w) }, 'run-hand', w.deps),
  ]);
  assert.deepEqual(
    driven.scripts.map((s) => (s.end as RunEnd).outcome),
    ['completed', 'completed'],
  );
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#2 attempt 1 ready/);
});

test('a second tick before and after the first claim write starts nothing new', async () => {
  // Before: the tick started a run that has not executed, so no tag and no claim on the board.
  const before = world();
  oneSlot(before);
  before.state.boards[0]!.items.push(readyItem(2), readyItem(3));
  before.runs.set('run-queued', {
    id: 'run-queued',
    workflow: TASK_WORKFLOW,
    key: readyKeyOf(before, 2),
    title: `${repo(before)}#2 attempt 1`,
    status: 'waiting',
    tags: [],
    startedAt: '2026-12-13T07:00:00.000Z',
    end: null,
  });
  await driveOne(before, { trigger: 'timer' });
  assert.equal(before.runs.size, 1);

  // After: the run claimed, so the board itself holds the slot.
  const after = world();
  oneSlot(after);
  after.state.boards[0]!.items.push(readyItem(2), readyItem(3));
  after.runs.set('run-claimed', {
    id: 'run-claimed',
    workflow: TASK_WORKFLOW,
    key: readyKeyOf(after, 2),
    title: `${repo(after)}#2 attempt 1`,
    status: 'running',
    tags: [boardUrl(after)],
    startedAt: '2026-12-13T07:00:00.000Z',
    end: null,
  });
  const claimed = after.state.boards[0]!.items.find((i) => i.issue.number === 2)!;
  claimed.issue.assignees = ['agent-bot'];
  claimed.fields.runThread = { text: 'thread-2' };
  claimed.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  await driveOne(after, { trigger: 'timer' });
  assert.equal(after.runs.size, 1);
});

test('a board with a task, a planning item and a plan item all Ready starts the first by start order', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items.push(
    readyItem(2),
    readyItem(3, { fields: { phase: { name: 'Planning' } } }),
    readyItem(4, { issue: { body: '<!-- plan: scratch-rfc/m1 -->\nPlan.' } }),
  );
  const results = await driveOne(w, { trigger: 'timer' });
  assert.ok(results[0]?.phases.includes('start'));
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#2 attempt 1 ready/);
  const reasons = new Map((results[0]?.start?.report ?? []).map((line) => [line.issue, line.reason]));
  assert.equal(reasons.get(`${repo(w)}#3`), 'no free slot');
  assert.equal(reasons.get(`${repo(w)}#4`), 'no free slot');
});

test('Ready plan item starts on the same terms as a task', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items.push(readyItem(4, { issue: { body: '<!-- plan: scratch-rfc/m1 -->\nPlan.' } }));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#4 attempt 1 ready/);
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#4`],
  );
});

test('Ready planning item with one slot: one starts by start order and the other waits', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items.push(readyItem(2, { fields: { phase: { name: 'Planning' } } }), readyItem(3));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#2 attempt 1 ready/);
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#2`],
  );
  assert.equal(results[0]?.start?.report.find((line) => line.issue === `${repo(w)}#3`)?.reason, 'no free slot');
});

test('Ready outline is started as a run', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items.push(readyItem(2, { fields: { phase: { name: 'Outline' } } }));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#2 attempt 1 ready/);
  assert.ok(results[0]?.start?.started.some((line) => line.issue === `${repo(w)}#2`));
});

test('a hand tick reports the hinted issue first in the board result', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items.push(readyItem(2), readyItem(3));
  const results = await driveOne(w, { trigger: 'hand', board: boardUrl(w), issue: `${repo(w)}#3` });
  assert.equal(w.runs.size, 1);
  assert.deepEqual(results[0]?.start?.report[0], {
    issue: `${repo(w)}#3`,
    started: false,
    reason: 'no free slot',
  });
});

test('a repository the preflight refuses is not started, and the result says why', async () => {
  const w = world();
  oneSlot(w);
  w.state.repo.push = false;
  w.state.boards[0]!.items.push(readyItem(2));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 0);
  assert.equal(
    results[0]?.start?.report.find((line) => line.issue === `${repo(w)}#2`)?.reason,
    `The agent has no write access to ${repo(w)}: give its account permission to push.`,
  );
});

test('a repository with no default branch is not started, and the result gives that gap', async () => {
  const w = world();
  oneSlot(w);
  w.state.repo = { ...w.state.repo, defaultBranch: null as unknown as string };
  w.state.boards[0]!.items.push(readyItem(2));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 0);
  assert.equal(
    results[0]?.start?.report.find((line) => line.issue === `${repo(w)}#2`)?.reason,
    `The repository ${repo(w)} has no default branch: set one on GitHub.`,
  );
});

test('an unresolved required model refuses every start on the board', async () => {
  const w = world();
  oneSlot(w);
  w.state.readme = w.state.readme.replace(
    'model.plan: claudeAgent/claude-opus-5-5#high',
    'model.plan: claudeAgent/not-a-model#high',
  );
  w.state.boards[0]!.items.push(readyItem(2));
  const results = await driveOne(w, { trigger: 'timer' });
  assert.equal(w.runs.size, 0);
  assert.deepEqual(results[0]?.start, { started: [], report: [] });
});

test('an ended board skips Start, and a reopened milestone starts its Ready task', async () => {
  const w = world();
  oneSlot(w);
  w.state.item.issue.milestone = { number: 1, state: 'CLOSED' };
  w.state.milestones[repo(w)] = [{ number: 1, title: 'M1', state: 'closed' }];
  const item = readyItem(2, { issue: { milestone: { number: 1, state: 'CLOSED' } } });
  w.state.boards[0]!.items.push(item);
  const ended = await driveOne(w, { trigger: 'timer' });
  assert.ok(ended[0]?.phases.includes('end-of-board'));
  assert.ok(!ended[0]?.phases.includes('start'));
  assert.equal(ended[0]?.start, undefined);
  assert.equal(w.runs.size, 0);

  item.issue.milestone = { number: 1, state: 'OPEN' };
  w.state.milestones[repo(w)] = [{ number: 1, title: 'M1', state: 'open' }];
  gapPassed(w);
  const reopened = await driveOne(w, { trigger: 'timer' });
  assert.ok(reopened[0]?.phases.includes('start'));
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#2 attempt 1 ready/);
});

test('a queued run under a Ready item holds the board open though it has no tag yet', async () => {
  const w = world();
  oneSlot(w);
  w.state.item.issue.milestone = { number: 1, state: 'CLOSED' };
  w.state.milestones[repo(w)] = [{ number: 1, title: 'M1', state: 'closed' }];
  w.state.boards[0]!.items.push(readyItem(2, { issue: { milestone: { number: 1, state: 'CLOSED' } } }));
  w.runs.set('run-queued', {
    id: 'run-queued',
    workflow: TASK_WORKFLOW,
    key: readyKeyOf(w, 2),
    title: `${repo(w)}#2 attempt 1`,
    status: 'waiting',
    tags: [],
    startedAt: '2026-12-13T07:00:00.000Z',
    end: null,
  });
  const results = await driveOne(w, { trigger: 'timer' });
  assert.ok(results[0]?.phases.includes('end-of-board'));
  assert.ok(results[0]?.phases.includes('start'));
  assert.equal(w.runs.size, 1);
});

// ---- Repair and Settle on the tick (tasks.md 6.2, 6.3 and 6.7) ----

test('a half-made claim is released by Repair, and Start judges it Ready on the new read', async () => {
  const w = world();
  const item = w.state.item;
  // The claim a wake left half-made: assigned, In progress, Attempt 1, Run phase plan, no thread and no branch.
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'plan' };

  const results = await driveOne(w, { trigger: 'timer' });

  assert.deepEqual(results[0]?.phases.slice(0, 5), ['preflight', 'read', 'repair', 'settle', 'read-again']);
  // The release is in the spec's order and the item is Ready again on the board read after Repair.
  assert.equal(item.fields.status?.name, 'Ready');
  assert.equal(item.fields.attempt, null);
  assert.equal(item.fields.runPhase, null);
  assert.deepEqual(item.issue.assignees, []);
  // Start sees the released item on the new read and launches it, so a released claim is not left for a second tick.
  assert.ok(results[0]?.phases.includes('start'));
  assert.equal(w.runs.size, 1);
  assert.match([...w.runs.values()][0]!.key, /#1 attempt 1 ready /);
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#1`],
  );
});

// ---- Reconcile and the leftover release on the tick (tasks.md 6.4 to 6.8) ----

test('Run saw the unassignment first: the tick releases the empty claim through the tick itself', async () => {
  const w = world();
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  // The run's own guard found the agent unassigned after its claim writes and before the thread: the owner had
  // already unassigned it, so nothing is left assigned and the claim is empty.
  item.issue.assignees = [];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'plan' };
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'stopped',
    tags: [boardUrl(w)],
    startedAt: READY_STAMP,
    endedAt: READY_STAMP,
    end: { outcome: 'stopped', reason: 'the guard found the agent unassigned' },
  });
  const board = await readBoardItems(w.deps, boardUrl(w));
  const record = {
    board: boardUrl(w),
    repo: repo(w),
    issue: item.issue.number,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#${item.issue.number} attempt 1`,
    facts: {
      itemId: item.id,
      issueId: item.issue.id,
      projectId: board.ref.id,
      repo: repo(w),
      owner: w.state.repo.owner,
      issue: item.issue.number,
      attempt: 1,
      agent: 'agent-bot',
      defaultBranch: w.state.repo.defaultBranch,
      branch: 'feat/1-greet',
      launchKey: `${repo(w)}#${item.issue.number} attempt 1`,
      project: '/work/r',
      fields: board.fields,
      revision: { bodySha256: 'sha', lastEditId: null },
      before: {
        assignees: [],
        status: 'Ready',
        statusStamp: READY_STAMP,
        attempt: null,
        runPhase: null,
        runThread: null,
        branches: [],
      },
    },
    acquired: ['assign', 'status', 'attempt', 'phase'],
    isRestart: false,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'guard',
  };
  w.store.values.set('project-conductor/run/run-old', record);

  const results = await driveOne(w, { trigger: 'timer' });

  // Reconcile saw the ended run of the current claim and released the empty claim before Start judged the item Ready.
  assert.ok(results[0]?.phases.includes('reconcile'));
  assert.equal(item.fields.status?.name, 'Ready');
  assert.notEqual(item.fields.status?.updatedAt, READY_STAMP);
  assert.equal(item.fields.attempt, null);
  assert.equal(item.fields.runPhase, null);
  assert.deepEqual(item.issue.assignees, []);
  // The release finished, so the sweep at the end of the board's part deleted the record it no longer needs.
  assert.deepEqual(results[0]?.phases.slice(-3), ['missed-event', 'sweep', 'pass']);
  assert.equal(w.store.values.get('project-conductor/run/run-old'), undefined);
  // The release made the item Ready on the read after Repair, so Start launched it under the new stamp.
  assert.equal(w.runs.size, 2);
});

test('Tick waits for a cancelled run: the cancel ends inside the lock and the board goes on', async () => {
  const w = world();
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'Backlog', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'plan' };
  const open = {
    id: 'run-open',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running' as const,
    tags: [boardUrl(w)],
    startedAt: READY_STAMP,
    end: null,
  };
  w.runs.set('run-open', open);
  // The cancel reaches the run, but its end lands only on the second run list read, as a slow `onEnd` does.
  w.failures.add('cancel-late');
  w.lateEnds.set('run-open', { end: { outcome: 'cancelled', reason: 'project-conductor released nonce-1' }, polls: 0 });
  w.store.values.set('project-conductor/run/run-open', {
    board: boardUrl(w),
    repo: repo(w),
    issue: item.issue.number,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#${item.issue.number} attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase'],
    isRestart: false,
    claim: 'complete',
  });

  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;

  assert.equal(end.outcome, 'completed');
  // The run is cancelled with the purpose the table recorded, and the tick waited for it to end inside the lock.
  assert.equal(open.status, 'cancelled');
  const names = w.cos.get('script-1')?.names ?? [];
  // The tick polls until the run has ended: the first look still sees it running, the second its end.
  assert.ok(
    names.some((name) => name.includes('cancel-released') && name.endsWith('wait-runs-0')),
    names.join('\n'),
  );
  assert.ok(
    names.some((name) => name.includes('cancel-released') && name.endsWith('wait-runs-1')),
    names.join('\n'),
  );
  // The cancel entry went with the sweep, and the board's part was not paused inside the lock.
  assert.equal(w.store.values.get('project-conductor/cancel/run-open'), undefined);
  assert.equal(w.cos.get('script-1')?.done, true);
  assert.deepEqual(end.results[0]?.phases.slice(-3), ['missed-event', 'sweep', 'pass']);
});

test('Important 16: a delayed end runs its cleanup under the board lock, which it never takes', async () => {
  const w = world();
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'Backlog', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'plan' };
  const open = {
    id: 'run-open',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running' as const,
    tags: [boardUrl(w)],
    startedAt: READY_STAMP,
    end: null,
  };
  w.runs.set('run-open', open);
  w.failures.add('cancel-late');
  // The end lands only at the tick's second wait poll, and its own cleanup runs outside any lock.
  w.lateEnds.set('run-open', { end: { outcome: 'cancelled', reason: 'project-conductor released nonce-1' }, polls: 0 });
  const key = 'project-conductor/run/run-open';
  const ledger = ledgerKey('run-open');
  w.onEndRuns.add('run-open');
  w.store.values.set(ledger, emptyLedger());
  w.store.values.set(key, {
    board: boardUrl(w),
    repo: repo(w),
    issue: item.issue.number,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#${item.issue.number} attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase'],
    isRestart: false,
    claim: 'complete',
  });
  const cleanup: { status: string; holder: string | undefined }[] = [];
  const remove = w.store.delete;
  w.store.delete = async (target) => {
    if (target === ledger) cleanup.push({ status: open.status, holder: w.holders.get(boardPool(boardUrl(w))) });
    return remove(target);
  };

  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);

  assert.equal(open.status, 'cancelled');
  assert.equal(w.store.values.has(ledger), false);
  assert.deepEqual(cleanup, [{ status: 'cancelled', holder: 'script-1' }]);
  const record = await w.store.get(key);
  assert.partialDeepStrictEqual(record, { outcome: 'cancelled', cancelPurpose: 'released' });
  assert.ok(driven.scripts[0]?.names.some((name) => name.includes('cancel-released') && name.endsWith('wait-runs-1')));
  assert.equal(w.cos.get('script-1')?.done, true);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }> | undefined;
  assert.equal(end?.outcome, 'completed');
});

// ---- the care signal on the tick (tasks.md 3.4) ----

/** Claims the world's item in care with an open run whose record shows the wait `care`. */
function careRun(w: BoardWorld, over: Partial<FakeRun> = {}): FakeRun {
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'care' };
  item.fields.runThread = { text: '' };
  const run: FakeRun = {
    id: 'run-1',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'waiting',
    tags: [boardUrl(w)],
    startedAt: READY_STAMP,
    end: null,
    ...over,
  };
  w.runs.set('run-1', run);
  w.store.values.set('project-conductor/run/run-1', {
    board: boardUrl(w),
    repo: repo(w),
    issue: item.issue.number,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#${item.issue.number} attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase'],
    isRestart: false,
    claim: 'complete',
    waiting: { kind: 'care', pr: 9 },
  });
  return run;
}

test('Comment found on a tick: a run waiting in care is signalled', async () => {
  const w = world();
  careRun(w);
  w.state.prComments[9] = [{ id: 1, body: 'Please address this.' }];
  const results = await driveOne(w, { trigger: 'timer' });

  assert.ok(results[0]?.phases.includes('reconcile'));
  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/care', value: null }]);
  assert.equal(results[0]?.failed, undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('a webhook tick signals a run waiting in care too', async () => {
  const w = world();
  careRun(w);
  withWebhookSecret(w);
  const delivery = closedDelivery(repo(w));
  const request = { method: delivery.method, headers: delivery.headers, query: {}, body: delivery.body };
  const driven = await driveBoard(w, [() => tick({ trigger: 'webhook', request }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;

  assert.equal(end.outcome, 'completed', JSON.stringify(end));
  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/care', value: null }]);
});

test('a failed care signal is reported and the tick goes on', async () => {
  const w = world();
  careRun(w);
  w.failures.add('signal');
  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.ok(results[0]?.phases.includes('reconcile'));
  assert.deepEqual(w.signals, []);
  assert.match(results[0]?.notes.join('\n') ?? '', /care signal for run-1 failed: signal failed/);
});

test('the tick makes no pr view call for the care signal', async () => {
  const w = world();
  careRun(w);
  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/care', value: null }]);
  assert.ok(!w.gh.calls.some((call) => call.startsWith('pr view ')), w.gh.calls.join('\n'));
});

// ---- Stuck and the restart on the tick (tasks.md 7.1 to 7.4) ----

test('an idle thread past the limit is restarted by the tick, which starts the restart run', async () => {
  const w = world();
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  // The claimed branch, its remote head and the one change folder the branch adds.
  item.issue.linkedBranches = ['feat/1-greet'];
  w.state.heads['feat/1-greet'] = 'sha-greet';
  w.state.compare['feat/1-greet'] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
    mergeBase: 'sha-base',
  };
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-greet',
      status: 'idle',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  // The thread's run is in an agent turn whose newest activity is two hours old.
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
  });
  w.answers.agent = anyAgent((name) => {
    if (name.includes('organize archive')) w.threads.get('thread-1')!.archived = true;
    return { outcome: 'done', value: { done: true } };
  });

  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;

  assert.equal(end.outcome, 'completed');
  assert.ok(end.results[0]?.phases.includes('stuck'), end.results[0]?.phases.join(', '));
  // The gate read the dead thread, and Stuck's own write: the restart comment and the two claims' fields.
  const report = end.results[0]?.restarts?.[0];
  assert.equal(report?.outcome, 'restarted', JSON.stringify(report));
  assert.equal(report?.issue, `${repo(w)}#1`);
  assert.equal(report?.attempt, 2);
  assert.equal(item.fields.attempt?.number, 2);
  assert.equal(item.fields.runThread, null);
  assert.deepEqual(item.issue.labels, ['blocked']);
  const started = [...w.runs.values()].find((run) => run.key.includes(' restart '));
  assert.equal(started?.key, `${repo(w)}#1 attempt 2 restart 1 try 1`);
  assert.equal(w.threads.get('thread-1')?.archived, true);
  assert.equal(w.runs.get('run-old')?.status, 'cancelled');
  assert.match(end.results[0]?.notes.join('\n') ?? '', /restart .* attempt 2: restarted/);
});

test('Dead item run: a planning item dead in Run phase plan is restarted with resume plan', async () => {
  const w = world();
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.phase = { name: 'Planning' };
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'plan' };
  item.fields.runThread = { text: 'thread-1' };
  const branch = 'chore/1-add-a-greet-function';
  item.issue.linkedBranches = [branch];
  w.state.heads[branch] = 'sha-item';
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch,
      status: 'idle',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
  });
  w.answers.agent = anyAgent((name) => {
    if (name.includes('organize archive')) w.threads.get('thread-1')!.archived = true;
    return { outcome: 'done', value: { done: true } };
  });

  const driven = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;

  assert.equal(end.outcome, 'completed');
  assert.equal(end.results[0]?.failed, undefined);
  const report = end.results[0]?.restarts?.[0];
  assert.equal(report?.outcome, 'restarted', String(JSON.stringify(report)));
  assert.equal(item.fields.runPhase?.name, 'plan');
  assert.equal(w.threads.get('thread-1')?.archived, true);
  const start = driven.scripts[0]?.ops.find((op) => op.op === 'start') as Extract<Op, { op: 'start' }> | undefined;
  assert.equal((start?.payload as { resume?: string } | undefined)?.resume, 'plan');
});

test('a dead thread with no keeper folder starts no restart, and Start still runs', async () => {
  const w = world();
  // The restart gap: the keeper folder this server's projects are listed in is gone.
  w.store.values.delete(KEEPER_KEY);
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 2');
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-greet',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
  });
  w.state.boards[0]!.items.push(readyItem(2));

  const results = await driveOne(w, { trigger: 'timer' });

  // No restart write for the dead item, and Start launched the other Ready task on the same tick.
  assert.equal(item.fields.attempt?.number, 1);
  assert.equal(item.fields.runThread?.text, 'thread-1');
  assert.deepEqual(item.issue.labels, []);
  assert.equal(w.runs.get('run-old')?.status, 'running');
  assert.equal(w.runs.size, 2);
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#2`],
  );
  assert.match(results[0]?.notes.join('\n') ?? '', /no keeper project/);
});

test('a dead thread with no keeper folder and attempts used up stops, and Start still runs', async () => {
  const w = world();
  w.store.values.delete(KEEPER_KEY);
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 2\nmaxAttempts: 1');
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-greet',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'stopped',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: { outcome: 'stopped', reason: 'the turn failed' },
  });
  // The run's record names its failure, so the ended-run rules send the item to the restart gate.
  w.store.values.set('project-conductor/run/run-old', {
    board: boardUrl(w),
    repo: repo(w),
    issue: item.issue.number,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#${item.issue.number} attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'turn-failed',
  });
  w.state.boards[0]!.items.push(readyItem(2));

  const results = await driveOne(w, { trigger: 'timer' });

  // The exhaustion stop is written for the dead item, the gap is in the notes, and Start launched the other task.
  assert.deepEqual(item.issue.labels, ['blocked']);
  assert.match(
    w.state.issueComments[`${repo(w)}#1`]?.at(-1)?.body ?? '',
    /Step: Restart\.\nReason: attempts used up: 1 of 1/,
  );
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#2`],
  );
  assert.match(results[0]?.notes.join('\n') ?? '', /no keeper project/);
});

test('a merged, completed run settles once and the tick still reaches Start', async () => {
  const w = world();
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.issue.state = 'CLOSED';
  item.issue.closedAt = '2026-12-13T05:00:00Z';
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  w.threads.set('thread-1', fakeThread({ id: 'thread-1', title: `${repo(w)}#1 attempt 1`, branch: 'feat/1-greet' }));
  w.state.prs.push({
    number: 9,
    state: 'MERGED',
    headRefName: 'feat/1-greet',
    headRepository: repo(w),
    isCrossRepository: false,
    body: 'Closes #1',
    url: `https://github.com/${repo(w)}/pull/9`,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: '2026-12-13T05:00:00Z',
    closes: true,
  });
  w.runs.set('run-1', {
    id: 'run-1',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'completed',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00Z',
    end: { outcome: 'completed', issueState: 'CLOSED', pullRequest: `https://github.com/${repo(w)}/pull/9` },
  });
  w.store.values.set('project-conductor/run/run-1', {
    board: boardUrl(w),
    repo: repo(w),
    issue: 1,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#1 attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    outcome: 'completed',
    threadId: 'thread-1',
  });
  w.answers.agent = anyAgent(() => {
    for (const thread of w.threads.values()) thread.settled = true;
    return { outcome: 'done', value: { done: true } };
  });

  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.equal(w.threads.get('thread-1')?.settled, true);
  assert.ok(results[0]?.phases.includes('reconcile'));
  assert.ok(results[0]?.phases.includes('start'));
});

test('an archived thread with no keeper project reports the gap once and Start still runs', async () => {
  const w = world();
  w.store.values.delete(KEEPER_KEY);
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 2');
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  w.threads.set(
    'thread-1',
    fakeThread({ id: 'thread-1', title: `${repo(w)}#1 attempt 1`, branch: 'feat/1-greet', archived: true }),
  );
  w.state.boards[0]!.items.push(readyItem(2));

  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#2`],
  );
  assert.match(results[0]?.notes.join('\n') ?? '', /no keeper project/);
  assert.equal(item.fields.attempt?.number, 1);
  assert.equal(item.fields.runThread?.text, 'thread-1');
  assert.deepEqual(item.issue.labels, []);
});

test('a missing thread on a full board reports no free slot once and the tick finishes', async () => {
  const w = world();
  oneSlot(w);
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  // thread-1 is absent from the world, so T3 answers that it is missing.
  item.issue.linkedBranches = ['feat/1-task'];
  w.state.heads['feat/1-task'] = 'sha-branch';
  w.state.compare['feat/1-task'] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
    mergeBase: 'sha-base',
  };
  w.state.boards[0]!.items.push(
    fakeItem(2, {
      issue: { author: OWNER, body: '<!-- task: o/rfc/2 -->', assignees: ['agent-bot'] },
      fields: {
        status: { name: 'In progress', updatedAt: READY_STAMP },
        attempt: { number: 1 },
        runPhase: { name: 'implement' },
        runThread: { text: 'thread-2' },
      },
    }),
    readyItem(3),
  );
  w.threads.set('thread-2', fakeThread({ id: 'thread-2', title: `${repo(w)}#2 attempt 1`, branch: 'feat/2' }));

  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.ok(results[0]?.phases.includes('start'));
  assert.match(results[0]?.notes.join('\n') ?? '', /no free slot/);
  assert.deepEqual(results[0]?.start?.started, []);
  assert.equal(item.fields.attempt?.number, 1);
  assert.deepEqual(item.issue.labels, []);
});

test('Parked: the tick’s result lists the board’s parked tasks', async () => {
  const w = world();
  w.state.item.issue.labels = ['blocked'];
  w.state.item.issue.assignees = [];
  w.state.item.fields.attempt = null;
  const issue = w.state.item.issue.number;
  w.state.issueComments[issueKey(repo(w), issue)] = [
    {
      id: 1,
      author: 'agent-bot',
      body: 'Question from the task thread.\nResume in phase: implement.\n\nParked: no iPhone is reachable.\nWhich screen?\n',
      createdAt: '2026-12-13T06:59:00Z',
    },
  ];
  const results = await driveOne(w, { trigger: 'hand', board: boardUrl(w) });
  assert.ok(results[0]?.phases.includes('parked'));
  assert.deepEqual(results[0]?.parked, [
    {
      issue: `${repo(w)}#${issue}`,
      attempt: 1,
      reason: 'no iPhone is reachable',
      phase: 'plan',
      takenOver: false,
    },
  ]);
});

// ---- The trigger check on the tick, the tick's order (tasks.md 8.6) ----

const ORIGIN = 'https://conductor.test';
const HOOK_PATH = '/api/hooks/wf-project-conductor-tick.github/hook-token';
const CONDUCTOR = '/installed/project-conductor/conductor.mjs';
const DEFINITION = 'triggers: [T3.every("10 minutes"), T3.webhook("github", { key })]';

/** The world with the installed tick's declaration readable, and this server's hook on the board's repository. */
function withTriggers(w: BoardWorld): void {
  const inner = w.deps.readFile;
  w.deps.readFile = (path: string) => (path === CONDUCTOR ? Promise.resolve(DEFINITION) : inner(path));
  w.deps.installed = { dir: '/installed' };
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  w.state.repoHooks[repo(w)] = [
    {
      id: 3,
      name: 'web',
      active: true,
      events: ['issues', 'pull_request'],
      config: { url: `${ORIGIN}${HOOK_PATH}`, content_type: 'json' },
    },
  ];
  w.state.hookAccess[repo(w)] = 'admin';
}

/** One board item closed twenty minutes before the tick, as a close whose delivery never arrived. */
function closedLongAgo(n: number): FakeItem {
  return fakeItem(n, {
    issue: { state: 'CLOSED', closedAt: '2026-12-13T06:40:00Z' },
    fields: { status: { name: 'Done', updatedAt: READY_STAMP } },
  });
}

/** This server's diagnosis bounds for the board's repository, first conducted an hour ago. */
function boundsFrom(w: BoardWorld): void {
  w.store.values.set(`${TRIGGERS_PREFIX}${repo(w)}`, { firstConducted: '2026-12-13T06:00:00.000Z' });
}

test('a timer tick that found a missed event runs the trigger check and records its time', async () => {
  const w = world();
  withTriggers(w);
  boundsFrom(w);
  w.state.boards[0]!.items.push(closedLongAgo(2));

  const results = await driveOne(w, { trigger: 'timer' });

  assert.ok(results[0]?.phases.includes('missed-event'), results[0]?.phases.join(', '));
  assert.ok(results[0]?.phases.includes('trigger'), results[0]?.phases.join(', '));
  assert.match(results[0]?.notes.join('\n') ?? '', /10 minute timer/);
  // The unattended form's own line: the triggers are right, so only the deliveries are missing.
  assert.match(results[0]?.notes.join('\n') ?? '', new RegExp(`deliveries missing for ${repo(w)}`));
  assert.deepEqual(w.gh.writes(), []);
  const entry = w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { lastCheck?: string };
  assert.equal(entry.lastCheck, '2026-12-13T07:00:00.000Z');
});

test('Store entry lost: the bounds start from this tick, and nothing is written to GitHub', async () => {
  const w = world();
  withTriggers(w);
  w.state.boards[0]!.items.push(closedLongAgo(2));

  const results = await driveOne(w, { trigger: 'timer' });

  // The diagnosis saw the repository for the first time: it cannot call the close missed, and runs no check.
  assert.ok(results[0]?.phases.includes('missed-event'));
  assert.ok(!results[0]?.phases.includes('trigger'));
  const entry = w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { firstConducted?: string };
  assert.equal(entry.firstConducted, '2026-12-13T07:00:00.000Z');
  assert.deepEqual(w.gh.writes(), []);
});

test('one tick over a board that needs every phase yields them in the spec order', async () => {
  const w = world();
  withTriggers(w);
  boundsFrom(w);
  w.state.boards[0]!.items.push(closedLongAgo(2));
  // A Ready task Start launches.
  w.state.boards[0]!.items.push(readyItem(3));
  // A claimed item whose thread is idle past the limit: Stuck restarts it.
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  item.issue.linkedBranches = ['feat/1-greet'];
  w.state.heads['feat/1-greet'] = 'sha-greet';
  w.state.compare['feat/1-greet'] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
    mergeBase: 'sha-base',
  };
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-greet',
      status: 'idle',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
  });
  w.answers.agent = anyAgent((name) => {
    if (name.includes('organize archive')) w.threads.get('thread-1')!.archived = true;
    return { outcome: 'done', value: { done: true } };
  });

  const results = await driveOne(w, { trigger: 'timer' });

  assert.deepEqual(results[0]?.phases, [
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
    'refresh',
    'start',
    'parked',
    'missed-event',
    'trigger',
    'sweep',
    'pass',
  ]);
  // The phases really did their work: a restart was made and a Ready task was started.
  assert.equal(results[0]?.restarts?.[0]?.outcome, 'restarted');
  assert.ok(results[0]?.start?.started.some((line) => line.issue === `${repo(w)}#3`));
  const source = await readFile(new URL('./tick.mts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Task \d+ replaces this/);
});

test('an ended board runs Repair, Settle and reconcile but no Start, no restart and no trigger check', async () => {
  const w = world();
  withTriggers(w);
  boundsFrom(w);
  // The close is older than the end of the board, which is over because its one milestone is closed.
  w.state.boards[0]!.items.push(closedLongAgo(2));
  w.state.item.issue.milestone = { number: 1, state: 'CLOSED' };
  w.state.milestones[repo(w)] = [{ number: 1, title: 'M1', state: 'closed' }];
  w.state.item.fields.status = { name: 'Done', updatedAt: READY_STAMP };
  // A Ready task in the closed milestone; the closed claimed item's live thread would be restarted on a live board.
  w.state.boards[0]!.items.push(readyItem(3, { issue: { milestone: { number: 1, state: 'CLOSED' } } }));
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.closedAt = '2026-12-13T05:30:00Z';
  w.state.item.fields.attempt = { number: 1 };
  w.state.item.fields.runThread = { text: 'thread-1' };
  w.state.item.fields.runPhase = { name: 'implement' };
  w.state.item.issue.assignees = [];
  w.threads.set(
    'thread-1',
    fakeThread({ id: 'thread-1', title: `${repo(w)}#1 attempt 1`, activity: ['2026-12-13T05:00:00.000Z'] }),
  );

  const results = await driveOne(w, { trigger: 'timer' });

  assert.ok(results[0]?.phases.includes('end-of-board'));
  assert.equal(results[0]?.phases.includes('start'), false);
  assert.equal(results[0]?.phases.includes('stuck'), false);
  assert.equal(results[0]?.phases.includes('refresh'), false);
  assert.equal(results[0]?.phases.includes('trigger'), false);
  assert.ok(results[0]?.phases.includes('repair'));
  assert.ok(results[0]?.phases.includes('settle'));
  assert.ok(results[0]?.phases.includes('reconcile'));
  assert.equal(results[0]?.start, undefined);
  assert.deepEqual(results[0]?.restarts, undefined);
  assert.equal(w.runs.size, 0);
});

test('a whole-board gap gives no Start and no restart', async () => {
  const w = world();
  w.state.fields = w.state.fields.filter((field) => field.name !== 'Run thread');
  // A dead claimed thread that the gate would restart when the board itself is sound.
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  w.threads.set(
    'thread-1',
    fakeThread({ id: 'thread-1', title: `${repo(w)}#1 attempt 1`, activity: ['2026-12-13T05:00:00.000Z'] }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
  });
  w.state.boards[0]!.items.push(readyItem(2));

  const results = await driveOne(w, { trigger: 'timer' });

  assert.ok((results[0]?.gaps.join('\n') ?? '').includes('Run thread'));
  // Start runs but starts nothing: the whole-board gap stops it and every restart.
  assert.deepEqual(results[0]?.start?.started, []);
  assert.deepEqual(
    (results[0]?.restarts ?? []).filter((report) => report.outcome === 'restarted'),
    [],
  );
  assert.equal(item.fields.attempt?.number, 1);
  assert.equal(w.runs.size, 1);
  assert.deepEqual(w.gh.writes(), []);
});

test('a missing keeper folder gives Start and no restart, with the gap reported', async () => {
  const w = world();
  w.store.values.delete(KEEPER_KEY);
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 2');
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-greet',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'running',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
  });
  w.state.boards[0]!.items.push(readyItem(2));

  const results = await driveOne(w, { trigger: 'timer' });

  assert.ok(results[0]?.phases.includes('start'));
  assert.equal(results[0]?.phases.includes('stuck'), true);
  assert.deepEqual(
    results[0]?.start?.started.map((line) => line.issue),
    [`${repo(w)}#2`],
  );
  assert.deepEqual(
    (results[0]?.restarts ?? []).filter((report) => report.outcome === 'restarted'),
    [],
  );
  assert.equal(item.fields.attempt?.number, 1);
  const reported = [...(results[0]?.gaps ?? []), ...(results[0]?.notes ?? [])].join('\n');
  assert.match(reported, /no keeper project/);
});

/** The webhook secret the gate reads, as `cli.mjs secret` leaves the file. */
const WEBHOOK_SECRET = 'ab'.repeat(32);

/** The secret file the gate verifies against. */
function withWebhookSecret(w: BoardWorld): void {
  w.deps.open = async () => ({
    stat: async () => ({ isFile: true, uid: 0, mode: 0o600 }),
    read: async () => Buffer.from(WEBHOOK_SECRET),
    close: async () => {},
  });
}

/** One signed, accepted `closed` delivery of `repo`, as GitHub posts it. */
function closedDelivery(repo: string): { method: string; headers: Record<string, string>; body: string } {
  const body = JSON.stringify({
    action: 'closed',
    issue: { closed_at: '2026-12-13T06:55:00Z' },
    repository: { full_name: repo },
  });
  return {
    method: 'POST',
    body,
    headers: {
      'x-github-event': 'issues',
      'x-github-delivery': 'delivery-1',
      'x-github-hook-id': '1',
      'x-hub-signature-256': `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex')}`,
    },
  };
}

test('a webhook tick conducts the board but runs no trigger check', async () => {
  const w = world();
  withTriggers(w);
  withWebhookSecret(w);
  boundsFrom(w);
  w.state.boards[0]!.items.push(closedLongAgo(2));
  const delivery = closedDelivery(repo(w));
  const request = { method: delivery.method, headers: delivery.headers, query: {}, body: delivery.body };
  const driven = await driveBoard(w, [() => tick({ trigger: 'webhook', request }, 'run-1', w.deps)]);
  const end = driven.scripts[0]?.end as Extract<RunEnd, { results: BoardResult[] }>;
  // The delivery passed the gate, so the board is really conducted: not skipped, with the board's own phases.
  assert.equal(end.outcome, 'completed', JSON.stringify(end));
  assert.equal(end.results.length, 1);
  assert.ok(end.results[0]?.phases.includes('preflight'), end.results[0]?.phases.join(', '));
  assert.ok(end.results[0]?.phases.includes('read'));
  // A webhook tick runs neither the diagnosis nor the check, and the hook token stays out of the result.
  assert.equal(end.results[0]?.phases.includes('missed-event'), false);
  assert.equal(end.results[0]?.phases.includes('trigger'), false);
  assert.equal(JSON.stringify(end).includes('hook-token'), false);
  assert.equal(
    (w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { lastCheck?: string } | undefined)?.lastCheck,
    undefined,
  );
});

test('Store wiped: the next tick conducts the same board and writes nothing to GitHub', async () => {
  const w = world();
  withTriggers(w);
  boundsFrom(w);
  // Every cache entry of the previous tick is gone.
  for (const key of [...w.store.values.keys()]) {
    if (/^project-conductor\/(notice|webhook|triggers)\//.test(key)) w.store.values.delete(key);
  }
  const results = await driveOne(w, { trigger: 'timer' });
  assert.deepEqual(
    results.map((result) => result.board),
    [boardUrl(w)],
  );
  assert.ok(results[0]?.phases.includes('preflight'));
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 2: phases after Settle see the items read again, not the claim Repair first read', async () => {
  const w = world();
  const item = fakeItem(2, {
    issue: { author: OWNER, body: '<!-- task: o/rfc/2 -->', assignees: ['agent-bot'] },
    fields: {
      status: { name: 'In progress', updatedAt: READY_STAMP },
      attempt: { number: 1 },
      runPhase: { name: 'implement' },
      runThread: { text: 'thread-2' },
    },
  });
  w.state.boards[0]!.items = [item];
  w.state.item = item;
  w.threads.set(
    'thread-2',
    fakeThread({ id: 'thread-2', title: `${repo(w)}#2 attempt 1`, branch: 'feat/2-task', activity: [READY_STAMP] }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#2 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#2 attempt 1`,
    status: 'stopped',
    tags: [boardUrl(w)],
    startedAt: READY_STAMP,
    end: { outcome: 'stopped', reason: 'the turn failed' },
  });
  w.store.values.set('project-conductor/run/run-old', {
    board: boardUrl(w),
    repo: repo(w),
    issue: 2,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#2 attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'turn-failed',
  });
  let reads = 0;
  w.state.hooks = {
    'board-items': (state) => {
      reads += 1;
      // The owner unassigns the agent after the tick's first board read and before the read again.
      if (reads === 2) state.item.issue.assignees = [];
    },
  };

  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 1);
  assert.equal(results[0]?.restarts, undefined);
});

// ---- Head review round 2: the owner's restart and a recordless released pause ----

/** The world's item claimed for attempt 1 in implement, with its claimed branch readable and `thread-1` named. */
function claimedItem(w: BoardWorld): FakeItem {
  const item = w.state.item;
  item.issue.body = '<!-- task: o/rfc/1 -->';
  item.issue.assignees = ['agent-bot'];
  item.issue.linkedBranches = ['feat/1-task'];
  item.fields.status = { name: 'In progress', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'implement' };
  item.fields.runThread = { text: 'thread-1' };
  w.state.heads['feat/1-task'] = 'sha-branch';
  w.state.compare['feat/1-task'] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
    mergeBase: 'sha-base',
  };
  return item;
}

test('hand restart of an archived thread runs the owner restart once and finishes the tick', async () => {
  const w = world();
  const item = claimedItem(w);
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-task',
      archived: true,
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'stopped',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: { outcome: 'stopped', reason: 'the turn failed' },
  });
  w.store.values.set('project-conductor/run/run-old', {
    board: boardUrl(w),
    repo: repo(w),
    issue: 1,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#1 attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'turn-failed',
  });

  const results = await driveOne(w, {
    trigger: 'hand',
    board: boardUrl(w),
    restart: { repo: repo(w), issue: 1, attempt: 2 },
  });

  assert.equal(results[0]?.failed, undefined);
  assert.equal(item.fields.attempt?.number, 2);
  assert.equal([...w.runs.values()].filter((run) => run.key.includes(' restart ')).length, 1);
  assert.equal(results[0]?.restart?.outcome, 'restarted', JSON.stringify(results[0]?.restart));
  assert.equal(results[0]?.restarts?.length, 1);
});

test('hand restart of a turn-failed run runs the owner restart once and finishes the tick', async () => {
  const w = world();
  const item = claimedItem(w);
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-task',
      status: 'idle',
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'stopped',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: { outcome: 'stopped', reason: 'the turn failed' },
  });
  w.store.values.set('project-conductor/run/run-old', {
    board: boardUrl(w),
    repo: repo(w),
    issue: 1,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#1 attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'turn-failed',
  });
  w.answers.agent = anyAgent((name) => {
    if (name.includes('organize archive')) w.threads.get('thread-1')!.archived = true;
    return { outcome: 'done', value: { done: true } };
  });

  const results = await driveOne(w, {
    trigger: 'hand',
    board: boardUrl(w),
    restart: { repo: repo(w), issue: 1, attempt: 2 },
  });

  assert.equal(results[0]?.failed, undefined);
  assert.equal(item.fields.attempt?.number, 2);
  assert.equal([...w.runs.values()].filter((run) => run.key.includes(' restart ')).length, 1);
  assert.equal(results[0]?.restart?.outcome, 'restarted', JSON.stringify(results[0]?.restart));
  assert.equal(results[0]?.restarts?.length, 1);
});

test('hand restart with a missing keeper reports the gap once and finishes the tick', async () => {
  const w = world();
  w.store.values.delete(KEEPER_KEY);
  const item = claimedItem(w);
  w.threads.set(
    'thread-1',
    fakeThread({
      id: 'thread-1',
      title: `${repo(w)}#1 attempt 1`,
      branch: 'feat/1-task',
      archived: true,
      activity: ['2026-12-13T05:00:00.000Z'],
    }),
  );
  w.runs.set('run-old', {
    id: 'run-old',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: 'stopped',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: { outcome: 'stopped', reason: 'the turn failed' },
  });
  w.store.values.set('project-conductor/run/run-old', {
    board: boardUrl(w),
    repo: repo(w),
    issue: 1,
    attempt: 1,
    ready: READY_STAMP,
    launchKey: `${repo(w)}#1 attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'turn-failed',
  });

  const results = await driveOne(w, {
    trigger: 'hand',
    board: boardUrl(w),
    restart: { repo: repo(w), issue: 1, attempt: 2 },
  });

  assert.equal(results[0]?.failed, undefined);
  assert.equal(item.fields.attempt?.number, 1);
  assert.equal(results[0]?.restart?.outcome, 'reported', JSON.stringify(results[0]?.restart));
  assert.match(results[0]?.restart?.reason ?? '', /no keeper project/);
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 2: a released pause with no record starts under the next try across two timer ticks', async () => {
  const w = world();
  oneSlot(w);
  w.state.boards[0]!.items = [readyItem(2)];
  w.state.item = w.state.boards[0]!.items[0]!;
  w.runs.set('run-paused', {
    id: 'run-paused',
    workflow: TASK_WORKFLOW,
    key: readyKeyOf(w, 2),
    title: `${repo(w)}#2 attempt 1`,
    status: 'paused',
    detail: 'claim-assign: the agent could not be assigned',
    tags: [boardUrl(w)],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: '2026-12-13T05:55:00.000Z',
  });

  const first = (await driveOne(w, { trigger: 'timer' }))[0]!;
  assert.equal(w.runs.get('run-paused')?.status, 'cancelled');
  // The first tick cancelled with `released`, and Start started the next try rather than blaming the owner.
  assert.equal(first.restarts, undefined);
  assert.equal(
    first.start?.report.some((line) => line.reason === 'the owner cancelled or stopped it'),
    false,
    JSON.stringify(first.start?.report),
  );
  const started = [...w.runs.values()].filter((run) => run.id !== 'run-paused');
  assert.deepEqual(
    started.map((run) => run.key),
    [`${readyKeyOf(w, 2)} try 2`],
  );
  // The second tick leaves that unfinished try alone instead of refusing it as the owner's cancel.
  gapPassed(w);
  const second = (await driveOne(w, { trigger: 'timer' }))[0]!;
  assert.equal(
    second.start?.report.some((line) => line.reason === 'the owner cancelled or stopped it'),
    false,
    JSON.stringify(second.start?.report),
  );
  assert.equal([...w.runs.values()].filter((run) => run.id !== 'run-paused').length, 1);
});

// ---- the owner table's first row for item runs (tasks.md 4.5) ----

/** A closed plan item with an open run of its current claim, waiting with `detail` unless `over` says otherwise. */
function closedItemRun(
  w: BoardWorld,
  over: { detail?: string; record?: Record<string, unknown>; status?: string } = {},
): FakeRun {
  const item = w.state.item;
  item.issue.body = '<!-- plan: o/rfc -->\nPlan.';
  item.issue.state = 'CLOSED';
  item.issue.stateReason = 'COMPLETED';
  item.issue.closedAt = READY_STAMP;
  item.issue.assignees = ['agent-bot'];
  item.fields.status = { name: 'Done', updatedAt: READY_STAMP };
  item.fields.attempt = { number: 1 };
  item.fields.runPhase = { name: 'plan' };
  item.fields.runThread = { text: '' };
  const run: FakeRun = {
    id: 'run-1',
    workflow: TASK_WORKFLOW,
    key: `${repo(w)}#1 attempt 1 ready ${READY_STAMP}`,
    title: `${repo(w)}#1 attempt 1`,
    status: over.status ?? 'waiting',
    ...(over.detail === undefined ? {} : { detail: over.detail }),
    tags: [boardUrl(w)],
    startedAt: READY_STAMP,
    end: null,
  };
  w.runs.set('run-1', run);
  w.store.values.set('project-conductor/run/run-1', {
    board: boardUrl(w),
    repo: repo(w),
    issue: 1,
    attempt: 1,
    launchKey: `${repo(w)}#1 attempt 1`,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    ...over.record,
  });
  return run;
}

test('Item run closes its own issue: waiting in an agent turn is not cancelled', async () => {
  const w = world();
  const run = closedItemRun(w, { detail: 'agent turn-1' });
  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.equal(w.store.values.get('project-conductor/cancel/run-1'), undefined);
  assert.equal(run.status, 'waiting');
  assert.deepEqual(w.signals, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('Restarted item run proves itself again: queued after its proof is not cancelled', async () => {
  const w = world();
  const run = closedItemRun(w, {
    detail: `queue project-conductor/board/${boardUrl(w)}`,
    record: { isRestart: true, claim: 'complete' },
  });
  const record = w.store.values.get('project-conductor/run/run-1') as Record<string, unknown>;
  assert.equal(record.claim, 'complete');
  assert.equal(record.isRestart, true);
  assert.equal(record.threadId, undefined);

  const results = await driveOne(w, { trigger: 'timer' });

  assert.equal(results[0]?.failed, undefined);
  assert.equal(w.store.values.get('project-conductor/cancel/run-1'), undefined);
  assert.equal(run.status, 'waiting');
  assert.deepEqual(w.signals, []);
});

for (const state of [
  { name: 'before its first proof', detail: 'queue project-conductor/board/x', claim: 'none' },
  { name: 'at an ask', detail: 'ask-1', claim: 'complete' },
  { name: 'at a turn wait', detail: 'run-1/turn-1', claim: 'complete' },
  { name: 'at a hold', detail: 'hold-1-1', claim: 'complete' },
]) {
  test(`Item run waiting ${state.name} with its issue closed is cancelled settled`, async () => {
    const w = world();
    const run = closedItemRun(w, {
      detail: state.detail,
      record: { isRestart: true, claim: state.claim },
    });

    await driveOne(w, { trigger: 'timer' });

    const end = run.end as { reason?: string } | null;
    assert.match(end?.reason ?? '', /^project-conductor settled /);
    assert.equal(run.status, 'cancelled');
  });
}
