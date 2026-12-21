import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardState, type FakeBoardState, fakeGitHub } from '../../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeStore } from '../../../../../tests/support/conductor/fakes.mts';
import { assignOp, factsOp, judgeLook, ownedCheck, ownedOp, readLook, runOwned, transitionSpec } from './claim.mts';
import type {
  BoardItem,
  ClaimFacts,
  Deps,
  Done,
  Ledger,
  OwnedResult,
  Resolved,
  OrdinaryInput,
  Transition,
} from './conductor.types.mts';
import { emptyLedger } from './ledger.mts';

const READY = '2026-12-13T04:19:46Z';
const THREAD = 'thread-1';
const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'model.plan: p/m#high',
  'model.implement: p/m#high',
  'model.switch: p/m#high',
  '```',
].join('\n');
const RESOLVED = { ok: true, value: {} as Resolved } as const;

interface World {
  state: FakeBoardState;
  gh: ReturnType<typeof fakeGitHub>;
  deps: Deps;
  input: OrdinaryInput;
  events: string[];
}

function world(thread: { title?: string; branch?: string; archived?: boolean } = {}): World {
  const state = boardState({ readme: README });
  state.item.fields.status = { name: 'Ready', updatedAt: READY };
  state.item.issue.body = '<!-- task: o/rfc/1 -->\nGoal: greet.';
  const events: string[] = [];
  const gh = fakeGitHub(state);
  const input: OrdinaryInput = {
    board: 'https://github.com/orgs/raidenyn-shadow/projects/1',
    repo: state.repo.nameWithOwner,
    issue: 1,
    attempt: 1,
    ready: READY,
    project: '/work/r',
  };
  const show = () => ({
    stdout: JSON.stringify({
      thread: {
        threadId: THREAD,
        title: thread.title ?? `${input.repo}#1 attempt 1`,
        branch: thread.branch ?? 'feat/1-add-a-greet-function',
        archived: thread.archived ?? false,
        providerInstanceId: 'claudeAgent',
        model: 'm',
      },
      messages: [],
    }),
  });
  const deps: Deps = {
    gh: async (args, opts) => {
      const r = await gh(args, opts);
      if (gh.writes().length > events.filter((e) => e.startsWith('gh:')).length) events.push(`gh:${args[0]}`);
      return r;
    },
    git: fakeCaller([[/remote get-url origin/, { stdout: `https://github.com/${input.repo}.git\n` }]]),
    t3: fakeCaller([
      [/^thread list/, { stdout: '[]' }],
      [/^thread show/, show],
    ]),
    readFile: async (path) => (path.endsWith('environment-id') ? 'env-1\n' : JSON.stringify({ providers: [] })),
    now: () => new Date('2026-12-13T05:00:00Z'),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: '/templates',
  };
  return { state, gh, deps, input, events };
}

async function factsOf(w: World): Promise<ClaimFacts> {
  const read = await readLook(w.deps, w.input);
  const out = judgeLook({ ...read, models: { plan: RESOLVED, implement: RESOLVED, switch: RESOLVED } }, w.input);
  assert.ok(out.ok, out.ok ? '' : out.reason);
  return out.facts;
}

/** A store whose updates land in `events`, so their order against the writes shows. */
function trackedStore(w: World, initial: Ledger | null = null) {
  const store = fakeStore(initial);
  const update = store.update.bind(store);
  let updates = 0;
  store.update = async (f) => {
    updates++;
    w.events.push('store:update');
    return update(f);
  };
  return Object.assign(store, { updates: () => updates });
}

const ledgerOf = (facts: ClaimFacts, ...intents: Ledger['intents']): Ledger => ({ ...emptyLedger(), facts, intents });

async function runOp(store: ReturnType<typeof fakeStore>, op: ReturnType<typeof ownedOp>): Promise<OwnedResult> {
  return runOwned(store, op.guard, op.check, op.intent, op.write, op.record);
}

const CLAIM: [string, Transition][] = [
  ['claim-assign', 'assign'],
  ['claim-status', 'status'],
  ['claim-attempt', 'attempt'],
  ['claim-phase', 'phase'],
  ['claim-branch', 'branch'],
];

/** Runs claim-facts and the five claim writes; returns the done transitions. */
async function claimAll(w: World, facts: ClaimFacts, store: ReturnType<typeof trackedStore>): Promise<Done[]> {
  assert.equal((await runOp(store, factsOp(facts))).action, 'write');
  const done: Done[] = [];
  for (const [name, t] of CLAIM) {
    const op = t === 'assign' ? assignOp(name, facts, done, w.deps, w.input) : ownedOp(name, t, facts, done, w.deps);
    const r = await runOp(store, op);
    assert.equal(r.action, 'write', `${name}: ${r.detail}`);
    done.push({ t });
  }
  return done;
}

test('before-state writes, and the intent is recorded before the write', async () => {
  const w = world();
  const facts = await factsOf(w);
  const store = trackedStore(w, ledgerOf(facts, 'facts'));
  const r = await runOp(store, assignOp('claim-assign', facts, [], w.deps, w.input));
  assert.deepEqual(r, { action: 'write', detail: 'assign' });
  assert.deepEqual(w.events, ['store:update', 'gh:issue']);
  assert.deepEqual(store.value?.intents, ['facts', 'assign']);
  assert.deepEqual(w.state.item.issue.assignees, ['agent-bot']);
});

test('the claim writes run in order and read back; Run thread then follows', async () => {
  const w = world();
  const facts = await factsOf(w);
  const store = trackedStore(w);
  const done = await claimAll(w, facts, store);
  assert.deepEqual(store.value?.intents, ['facts', 'assign', 'status', 'attempt', 'phase', 'branch']);
  assert.equal(w.state.item.fields.status?.name, 'In progress');
  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(w.state.item.fields.runPhase?.name, 'plan');
  assert.deepEqual(w.state.item.issue.linkedBranches, [facts.branch]);
  const r = await runOp(store, ownedOp('run-thread', 'run-thread', facts, done, w.deps, THREAD));
  assert.deepEqual(r, { action: 'write', detail: 'run-thread' });
  assert.equal(w.state.item.fields.runThread?.text, THREAD);
});

test('a field at its target with the intent recorded is skipped (Stop between two writes)', async () => {
  const w = world();
  const facts = await factsOf(w);
  const store = trackedStore(w);
  await runOp(store, factsOp(facts));
  const assign = () => assignOp('claim-assign', facts, [], w.deps, w.input);
  const status = () => ownedOp('claim-status', 'status', facts, [{ t: 'assign' }], w.deps);
  assert.equal((await runOp(store, assign())).action, 'write');
  assert.equal((await runOp(store, status())).action, 'write');
  const writes = w.gh.writes().length;
  assert.deepEqual(await runOp(store, status()), { action: 'skip', detail: 'status' });
  const attempt = ownedOp('claim-attempt', 'attempt', facts, [{ t: 'assign' }, { t: 'status' }], w.deps);
  assert.deepEqual(await runOp(store, attempt), { action: 'write', detail: 'attempt' });
  assert.deepEqual(w.gh.writes().slice(writes), [
    `project item-edit --id ${facts.itemId} --project-id ${facts.projectId} --field-id ${facts.fields.attempt} --number 1`,
  ]);
});

test('a field at its target with no intent is taken: no intent, no write', async () => {
  const w = world();
  const facts = await factsOf(w);
  w.state.item.fields.status = { name: 'In progress', updatedAt: '2026-12-13T05:00:00Z' };
  w.state.item.issue.assignees = ['agent-bot'];
  const store = trackedStore(w, ledgerOf(facts, 'facts', 'assign'));
  const r = await runOp(store, ownedOp('claim-status', 'status', facts, [{ t: 'assign' }], w.deps));
  assert.equal(r.action, 'stop');
  assert.match(r.detail, /^taken: Status changed by someone else$/);
  assert.deepEqual(store.value?.intents, ['facts', 'assign']);
  assert.equal(store.updates(), 0);
  assert.deepEqual(w.gh.writes(), []);
});

test('someone else assigns the agent after look: stop as taken, nothing recorded or written', async () => {
  const w = world();
  const facts = await factsOf(w);
  w.state.item.issue.assignees = ['agent-bot'];
  const store = trackedStore(w, ledgerOf(facts, 'facts'));
  const r = await runOp(store, assignOp('claim-assign', facts, [], w.deps, w.input));
  assert.equal(r.action, 'stop');
  assert.match(r.detail, /^taken: /);
  assert.equal(store.updates(), 0);
  assert.deepEqual(w.gh.writes(), []);
});

test('a guard read error or a store read error rejects and leaves the store unchanged', async () => {
  const w = world();
  const facts = await factsOf(w);
  const before = ledgerOf(facts, 'facts');
  const store = trackedStore(w, structuredClone(before));
  w.state.hooks = {
    reread: () => {
      throw new Error('gh down');
    },
  };
  await assert.rejects(runOp(store, ownedOp('claim-status', 'status', facts, [{ t: 'assign' }], w.deps)), /gh down/);
  assert.deepEqual(store.value, before);
  store.failReads = true;
  const guard = async () => ({ kind: 'pass' as const, item: null });
  await assert.rejects(
    runOwned(
      store,
      guard,
      () => ({ action: 'write', detail: 'x' }),
      'status',
      async () => {},
    ),
    /store read failed/,
  );
  assert.deepEqual(store.value, before);
  assert.equal(store.updates(), 0);
  assert.deepEqual(w.gh.writes(), []);
});

test('an assign intent recorded with the set still at the facts is written again (Intent recorded, write lost)', async () => {
  const w = world();
  const facts = await factsOf(w);
  const store = trackedStore(w, ledgerOf(facts, 'facts', 'assign'));
  const r = await runOp(store, assignOp('claim-assign', facts, [], w.deps, w.input));
  assert.deepEqual(r, { action: 'write', detail: 'assign' });
  assert.deepEqual(store.value?.intents, ['facts', 'assign']);
  assert.deepEqual(w.state.item.issue.assignees, ['agent-bot']);
});

test('claim-assign after a body edit since look stops with nothing recorded (Body edited after look)', async () => {
  const w = world();
  const facts = await factsOf(w);
  w.state.item.issue.body += '\nMore.';
  const store = trackedStore(w, ledgerOf(facts, 'facts'));
  const r = await runOp(store, assignOp('claim-assign', facts, [], w.deps, w.input));
  assert.deepEqual(r, { action: 'stop', detail: 'the issue body changed since the look' });
  assert.equal(store.updates(), 0);
  assert.deepEqual(w.gh.writes(), []);
});

test('claim-assign at the target with its intent skips; a new blocker stops it', async () => {
  const w = world();
  const facts = await factsOf(w);
  w.state.item.issue.assignees = ['agent-bot'];
  const store = trackedStore(w, ledgerOf(facts, 'facts', 'assign'));
  const op = () => assignOp('claim-assign', facts, [], w.deps, w.input);
  assert.deepEqual(await runOp(store, op()), { action: 'skip', detail: 'assign' });
  w.state.item.issue.blockedBy = [{ number: 4, state: 'OPEN' }];
  assert.deepEqual(await runOp(store, op()), { action: 'stop', detail: 'blocker open: #4' });
  assert.equal(store.updates(), 0);
  assert.deepEqual(w.gh.writes(), []);
});

test('run-thread stops when Run thread holds another value (Run thread set by someone else)', async () => {
  const w = world();
  const facts = await factsOf(w);
  const store = trackedStore(w);
  const done = await claimAll(w, facts, store);
  w.state.item.fields.runThread = { text: 'other' };
  const writes = w.gh.writes().length;
  const r = await runOp(store, ownedOp('run-thread', 'run-thread', facts, done, w.deps, THREAD));
  assert.equal(r.action, 'stop');
  assert.equal(w.gh.writes().length, writes);
  assert.equal(store.value?.intents.includes('run-thread'), false);
});

test('run-thread stops when the thread is on another branch (Plan thread on another branch)', async () => {
  const w = world({ branch: 'feat/other' });
  const facts = await factsOf(w);
  const store = trackedStore(w);
  const done = await claimAll(w, facts, store);
  const writes = w.gh.writes().length;
  const r = await runOp(store, ownedOp('run-thread', 'run-thread', facts, done, w.deps, THREAD));
  assert.equal(r.action, 'stop');
  assert.match(r.detail, /branch/);
  assert.equal(w.gh.writes().length, writes);
  assert.equal(w.state.item.fields.runThread, null);
});

test('factsOp stores the facts once in one update; its guard reads nothing', async () => {
  const w = world();
  const facts = await factsOf(w);
  const store = trackedStore(w);
  const op = factsOp(facts);
  const calls = w.gh.calls.length;
  assert.deepEqual(await op.guard(emptyLedger()), { kind: 'pass', item: null });
  assert.equal(w.gh.calls.length, calls);
  assert.deepEqual(await runOp(store, op), { action: 'write', detail: 'facts' });
  assert.equal(store.updates(), 1);
  assert.deepEqual(store.value?.facts, facts);
  assert.deepEqual(store.value?.intents, ['facts']);
  assert.deepEqual(await runOp(store, op), { action: 'skip', detail: 'facts' });
  assert.equal(store.updates(), 1);
  assert.equal(w.gh.calls.length, calls);
});

test('a merged guard keeps the pull request number and records and writes nothing', async () => {
  const store = fakeStore();
  let wrote = false;
  const r = await runOwned(
    store,
    async () => ({ kind: 'merged', url: 'https://github.com/o/r/pull/12', number: 12 }),
    () => ({ action: 'write', detail: 'x' }),
    'phase-care',
    async () => {
      wrote = true;
    },
  );
  assert.deepEqual(r, { action: 'merged', detail: '12' });
  assert.equal(store.value, null);
  assert.equal(wrote, false);
});

test('ownedCheck: before writes, target with intent skips, target without intent or other values stop', () => {
  const facts = { attempt: 1 } as ClaimFacts;
  const spec = transitionSpec('attempt', facts);
  const plain = ledgerOf(facts);
  const recorded = ledgerOf(facts, 'attempt');
  const none = { totalCount: 0, nodes: [] };
  const itemWith = (n: number | null): BoardItem =>
    ({
      status: null,
      attempt: n === null ? null : { number: n },
      runPhase: null,
      runThread: null,
      content: { assignees: none, linkedBranches: none },
    }) as unknown as BoardItem;
  assert.deepEqual(ownedCheck(spec, recorded, itemWith(null)), { action: 'write', detail: 'attempt' });
  assert.deepEqual(ownedCheck(spec, recorded, itemWith(1)), { action: 'skip', detail: 'attempt' });
  assert.deepEqual(ownedCheck(spec, plain, itemWith(1)), {
    action: 'stop',
    detail: 'taken: Attempt changed by someone else',
  });
  assert.equal(ownedCheck(spec, recorded, itemWith(2)).action, 'stop');
  assert.deepEqual(ownedCheck(spec, plain, null), { action: 'stop', detail: 'no board item read' });
});
