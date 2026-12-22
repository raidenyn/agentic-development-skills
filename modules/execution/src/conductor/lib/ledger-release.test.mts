import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
  issueKey,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore, fakeStore } from '../../../tests/support/conductor/fakes.mts';
import type {
  CancelPurpose,
  ClaimFacts,
  Deps,
  FieldIds,
  Intent,
  Ledger,
  ReleaseEntry,
  OrdinaryInput,
  RunRecord,
  Transition,
} from './conductor.types.mts';
import { cancelKey, cancelReason } from './cancel.mts';
import { emptyLedger, onEndAction, readRelease, releaseDecision, releaseOnCancel } from './ledger.mts';
import { recordKey } from './run-record.mts';
import { expectedSnapshot } from './snapshot.mts';

const READY = '2026-12-13T04:19:46Z';
const CLAIMED_AT = '2026-12-13T04:30:00Z';
const NOW = '2026-12-13T05:00:00Z';
const BRANCH = 'feat/1-add-a-greet-function';
const AGENT = 'agent-bot';
const RUN = 'run-1';
const NONCE = 'n1';
const CLAIM: Transition[] = ['assign', 'status', 'attempt', 'phase', 'branch'];
const README = ['<!-- project-conductor -->', '```text', 'conductor: server:env-1', '```'].join('\n');
const TEMPLATES = new URL('../../../skills/project-conductor/templates', import.meta.url).pathname;

interface World {
  state: FakeBoardState;
  gh: ReturnType<typeof fakeGitHub>;
  deps: Deps;
  facts: ClaimFacts;
  events: string[];
  threads: { threadId: string; title: string }[];
  /** The workflow store: the run record and the cancel entry. */
  keys: ReturnType<typeof fakeKeyStore>;
}

function fieldIds(state: FakeBoardState): FieldIds {
  const field = (name: string) => state.fields.find((f) => f.name === name)!;
  const option = (name: string, opt: string) => field(name).options!.find((o) => o.name === opt)!.id;
  return {
    status: field('Status').id,
    ready: option('Status', 'Ready'),
    inProgress: option('Status', 'In progress'),
    runPhase: field('Run phase').id,
    plan: option('Run phase', 'plan'),
    implement: option('Run phase', 'implement'),
    care: option('Run phase', 'care'),
    attempt: field('Attempt').id,
    runThread: field('Run thread').id,
  };
}

/** The claim facts as `look` took them from the unclaimed item of `state`. */
function factsOf(state: FakeBoardState): ClaimFacts {
  const repo = state.repo.nameWithOwner;
  return {
    itemId: state.item.id,
    issueId: state.item.issue.id,
    projectId: state.projectId,
    repo,
    owner: state.repo.owner,
    issue: 1,
    attempt: 1,
    agent: AGENT,
    defaultBranch: 'main',
    branch: BRANCH,
    launchKey: `${repo}#1 attempt 1`,
    project: '/work/r',
    fields: fieldIds(state),
    revision: { bodySha256: 'unused', lastEditId: null },
    before: {
      assignees: [],
      status: 'Ready',
      statusStamp: READY,
      attempt: null,
      runPhase: null,
      runThread: null,
      branches: [],
    },
  };
}

/** A board as `look` saw it: Status Ready with the facts' stamp, nothing claimed. `clock` drives `deps.now`. */
function world(...clock: string[]): World {
  const state = boardState({ readme: README, now: NOW });
  state.item.fields.status = { name: 'Ready', updatedAt: READY };
  const gh = fakeGitHub(state);
  const events: string[] = [];
  const threads: World['threads'] = [];
  const deps: Deps = {
    gh: async (args, opts) => {
      const before = gh.writes().length;
      const r = await gh(args, opts);
      if (gh.writes().length > before) events.push('gh');
      return r;
    },
    git: fakeCaller([]),
    t3: fakeCaller([[/^thread list --project \/work\/r --json$/, () => ({ stdout: JSON.stringify(threads) })]]),
    readFile: async (path) =>
      path.endsWith('environment-id') ? 'env-1\n' : path.startsWith(TEMPLATES) ? readFile(path, 'utf8') : '',
    now: fakeClock(...(clock.length > 0 ? clock : ['2026-12-13T04:59:00Z'])),
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: TEMPLATES,
    nonce: () => NONCE,
  };
  const w: World = { state, gh, deps, facts: factsOf(state), events, threads, keys: fakeKeyStore() };
  // A run that reached its ledger wrote its record first; a test that needs no record removes it again.
  w.keys.values.set(recordKey(RUN), recordOf(w));
  return w;
}

/** The run's input, as the run created its record. */
function inputOf(w: World): OrdinaryInput {
  return {
    board: `https://github.com/users/${w.state.repo.owner}/projects/1`,
    repo: w.facts.repo,
    issue: w.facts.issue,
    attempt: 1,
    ready: READY,
    project: '/work/r',
  };
}

/** A run record for the run, stored in the workflow store. */
function recordOf(w: World, over: Partial<RunRecord> = {}): RunRecord {
  const { board, repo, issue, attempt } = inputOf(w);
  const launchKey = w.facts.launchKey;
  return {
    board,
    repo,
    issue,
    attempt,
    ready: READY,
    launchKey,
    acquired: [],
    isRestart: false,
    claim: 'none',
    ...over,
  };
}

/** The run's record in its store entry. */
function storeRecord(w: World, record = recordOf(w)): RunRecord {
  w.keys.values.set(recordKey(RUN), record);
  return record;
}

/** The tick's cancel: its entry and the reason naming the entry's purpose and nonce. */
function cancelAs(w: World, purpose: CancelPurpose, nonce = NONCE): string {
  w.keys.values.set(cancelKey(RUN), { purpose, nonce });
  return cancelReason(purpose, nonce);
}

/** Releases with the tick's `released` purpose, the only purpose that decides a release. */
function releaseAs(w: World, store: ReturnType<typeof fakeStore>): Promise<string> {
  return releaseOnCancel(w.deps, store, w.keys, RUN, cancelAs(w, 'released')) as Promise<string>;
}

/** The owner's cancel: no cancel entry, or one whose reason the engine never named. */
function ownerCancels(w: World, store: ReturnType<typeof fakeStore>): Promise<string> {
  return releaseOnCancel(w.deps, store, w.keys, RUN, undefined) as Promise<string>;
}

/** Every claim write made on the board: agent assigned, In progress, Attempt 1, Run phase plan, the branch linked. */
function claimAll(w: World): void {
  w.state.item.issue.assignees = [AGENT];
  w.state.item.fields.status = { name: 'In progress', updatedAt: CLAIMED_AT };
  w.state.item.fields.attempt = { number: 1 };
  w.state.item.fields.runPhase = { name: 'plan', updatedAt: CLAIMED_AT };
  w.state.heads[BRANCH] = 'sha-main';
  w.state.item.issue.linkedBranches = [BRANCH];
}

const ledgerOf = (w: World, intents: Intent[], release: Partial<Ledger['release']> = {}): Ledger => ({
  ...emptyLedger(),
  facts: w.facts,
  intents,
  release: { ...emptyLedger().release, ...release },
});

/** A store whose updates and removal land in `events`, keeping every stored value in `history`. */
function trackedStore(w: World, initial: Ledger | null) {
  const store = fakeStore(initial);
  const update = store.update.bind(store);
  const remove = store.remove.bind(store);
  const history: Ledger[] = [];
  store.update = async (f) => {
    w.events.push('store');
    const next = await update(f);
    history.push(structuredClone(next));
    return next;
  };
  store.remove = async () => {
    w.events.push('remove');
    await remove();
  };
  return Object.assign(store, { history });
}

function writeLines(w: World) {
  const { repo } = w.facts;
  const { itemId, projectId, fields } = w.facts;
  const edit = `project item-edit --id ${itemId} --project-id ${projectId} --field-id`;
  return {
    r1: `api -X DELETE repos/${repo}/git/refs/heads/${BRANCH}`,
    r2: `${edit} ${fields.runPhase} --clear`,
    r3: `${edit} ${fields.attempt} --clear`,
    r4a: `${edit} ${fields.status} --clear`,
    r4b: `${edit} ${fields.status} --single-select-option-id ${fields.ready}`,
    r6: `issue edit 1 --repo ${repo} --remove-assignee ${AGENT}`,
  };
}

const pr = (over: Partial<FakePr>): FakePr => ({
  number: 5,
  state: 'OPEN',
  headRefName: BRANCH,
  headRepository: 'raidenyn-shadow/conductor-workflow-scratch',
  isCrossRepository: false,
  body: '',
  url: 'https://github.com/raidenyn-shadow/conductor-workflow-scratch/pull/5',
  author: { login: AGENT },
  authorAssociation: 'OWNER',
  mergedAt: null,
  closes: false,
  ...over,
});

const ALL_INTENTS: Intent[] = ['facts', ...CLAIM];

// ---- Cancel before any commit ----

test('cancel before any commit deletes the branch, resets Run phase, Attempt and Status, and removes the assignee', async () => {
  const w = world('2026-12-13T04:59:00Z');
  claimAll(w);
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await releaseAs(w, store), 'released');
  const lines = writeLines(w);
  assert.deepEqual(w.gh.writes(), [lines.r1, lines.r2, lines.r3, lines.r4a, lines.r4b, lines.r6]);
  const write = ['store', 'gh', 'store'];
  assert.deepEqual(w.events, ['store', ...Array(6).fill(write).flat(), 'remove']);
  assert.deepEqual(store.history[0]?.release, {
    baseline: {
      snapshot: expectedSnapshot(
        w.facts,
        CLAIM.map((t) => ({ t })),
      ),
      acquired: CLAIM,
    },
    entries: [],
    stamp: null,
  });
  const last = store.history.at(-1)!;
  assert.deepEqual(
    last.release.entries.map((e) => [e.write, e.state]),
    ['r1', 'r2', 'r3', 'r4a', 'r4b', 'r6'].map((write) => [write, 'done']),
  );
  assert.equal(last.release.stamp, NOW);
  assert.equal(store.value, null);
  assert.deepEqual(w.state.item.fields.status, { name: 'Ready', updatedAt: NOW });
  assert.deepEqual(w.state.item.issue.assignees, []);
  assert.equal(w.state.heads[BRANCH], undefined);
});

// ---- a claim kept before the baseline ----

const KEPT: [string, (w: World) => void, string][] = [
  [
    'commits on the branch',
    (w) => (w.state.compare[BRANCH] = { aheadBy: 1, files: [] }),
    `the branch ${BRANCH} has 1 commit beyond main`,
  ],
  ['a Run thread', (w) => (w.state.item.fields.runThread = { text: 'thread-1' }), 'Run thread is set: thread-1'],
  [
    'a launch-key thread',
    (w) => w.threads.push({ threadId: 'thread-1', title: w.facts.launchKey }),
    'a thread is titled raidenyn-shadow/conductor-workflow-scratch#1 attempt 1',
  ],
  [
    'Status Backlog',
    (w) => (w.state.item.fields.status = { name: 'Backlog', updatedAt: CLAIMED_AT }),
    'Status is "Backlog", expected "Ready" or "In progress"',
  ],
  [
    'a pull request from the branch that does not close the issue',
    (w) => w.state.prs.push(pr({})),
    `a pull request from ${BRANCH}`,
  ],
  [
    'a closing pull request with no branch',
    (w) => w.state.prs.push(pr({ headRefName: 'fix/other', closes: true })),
    'closing pull request #5 is not cross-repository',
  ],
  [
    'ten cross-repository closing pull requests of eleven',
    (w) => {
      for (let n = 10; n <= 20; n++) {
        const fork = `fork-${n}/conductor-workflow-scratch`;
        w.state.prs.push(
          pr({ number: n, headRefName: `patch-${n}`, headRepository: fork, isCrossRepository: true, closes: true }),
        );
      }
    },
    'the closing pull requests overflow',
  ],
];

test('a claim the board does not explain is kept with no write, and the ledger is deleted', async () => {
  for (const [name, arrange, reason] of KEPT) {
    const w = world();
    claimAll(w);
    arrange(w);
    const decided = releaseDecision(ledgerOf(w, ALL_INTENTS), await readRelease(w.deps, w.facts));
    assert.deepEqual(decided, { kind: 'keep', reason, keepLedger: false }, name);
    const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
    assert.equal(await releaseAs(w, store), 'kept', name);
    assert.deepEqual(w.gh.writes(), [], name);
    assert.deepEqual(w.events, ['remove'], name);
    assert.equal(store.value, null, name);
  }
});

// ---- Cancel during planning with commits ----

test('commits on an unlinked branch with the branch intent keep the claim with no write', async () => {
  const w = world();
  w.state.item.issue.assignees = [AGENT];
  w.state.heads[BRANCH] = 'sha-b';
  w.state.compare[BRANCH] = { aheadBy: 1, files: [] };
  const store = trackedStore(w, ledgerOf(w, ['facts', 'assign', 'branch']));
  assert.equal(await releaseAs(w, store), 'kept');
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(store.value, null);
  assert.equal(w.state.heads[BRANCH], 'sha-b');
});

// ---- Cancel right after the assignee write ----

test('cancel right after the assignee write renews Status and removes the assignee, with no branch call', async () => {
  const w = world();
  w.state.item.issue.assignees = [AGENT];
  const store = trackedStore(w, ledgerOf(w, ['facts', 'assign']));
  assert.equal(await releaseAs(w, store), 'released');
  const lines = writeLines(w);
  assert.deepEqual(w.gh.writes(), [lines.r4a, lines.r4b, lines.r6]);
  assert.ok(!w.gh.calls.some((c) => c.startsWith('api -X DELETE') || c.includes('createLinkedBranch')));
  assert.deepEqual(w.state.item.fields.status, { name: 'Ready', updatedAt: NOW });
  assert.notEqual(NOW, READY);
  assert.deepEqual(w.state.item.issue.assignees, []);
  assert.equal(store.value, null);
});

// ---- Cancel before any claim write ----

test('cancel before any claim write writes nothing, keeps the stamp and deletes the ledger', async () => {
  const w = world();
  const store = trackedStore(w, ledgerOf(w, ['facts', 'assign']));
  assert.equal(await releaseAs(w, store), 'nothing');
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.events, ['remove']);
  assert.equal(store.value, null);
  assert.deepEqual(w.state.item.fields.status, { name: 'Ready', updatedAt: READY });
});

test('no ledger, or one without facts, writes nothing and deletes the ledger', async () => {
  for (const initial of [null, emptyLedger()]) {
    const w = world();
    const store = trackedStore(w, initial);
    assert.equal(await releaseAs(w, store), 'nothing');
    assert.deepEqual(w.gh.calls, []);
    assert.equal(store.value, null);
  }
});

// ---- Cleanup stopped between clearing and setting Status ----

test('a resume between r4a and r4b finds Status empty, guards again and sets Ready', async () => {
  const w = world('2026-12-13T04:59:30Z');
  w.state.item.issue.assignees = [AGENT];
  w.state.item.fields.status = null;
  const done = (write: ReleaseEntry['write']): ReleaseEntry => ({ write, state: 'done', at: '2026-12-13T04:58:00Z' });
  const baseline = {
    snapshot: expectedSnapshot(w.facts, [{ t: 'assign' }, { t: 'status' }]),
    acquired: CLAIM.slice(0, 2),
  };
  const entries: ReleaseEntry[] = [done('r4a'), { write: 'r4b', state: 'started', at: '2026-12-13T04:58:10Z' }];
  const store = trackedStore(w, ledgerOf(w, ['facts', 'assign', 'status'], { baseline, entries }));
  assert.equal(await releaseAs(w, store), 'released');
  const lines = writeLines(w);
  assert.deepEqual(w.gh.writes(), [lines.r4b, lines.r6]);
  const firstWrite = w.gh.calls.indexOf(lines.r4b);
  assert.ok(
    w.gh.calls.slice(0, firstWrite).some((c) => c.startsWith('pr list')),
    'the release guard read again',
  );
  assert.equal(store.history.find((l) => writeOf(l, 'r4b')?.state === 'started')?.release.entries.length, 2);
  assert.equal(store.history.at(-1)?.release.stamp, NOW);
  assert.equal(store.value, null);
});

const writeOf = (l: Ledger, write: ReleaseEntry['write']) => l.release.entries.find((e) => e.write === write);

/** A ledger after r4a, with r4b started at 04:58:10 and the assignment and Status acquired. */
function r4bStarted(w: World) {
  const done = (write: ReleaseEntry['write']): ReleaseEntry => ({ write, state: 'done', at: '2026-12-13T04:58:00Z' });
  const baseline = {
    snapshot: expectedSnapshot(w.facts, [{ t: 'assign' }, { t: 'status' }]),
    acquired: CLAIM.slice(0, 2),
  };
  const entries: ReleaseEntry[] = [done('r4a'), { write: 'r4b', state: 'started', at: '2026-12-13T04:58:10Z' }];
  w.state.item.issue.assignees = [AGENT];
  return trackedStore(w, ledgerOf(w, ['facts', 'assign', 'status'], { baseline, entries }));
}

test('a resume that finds the started r4b made stores its Ready stamp without writing it again', async () => {
  const w = world('2026-12-13T04:59:30Z');
  const made = '2026-12-13T04:58:12Z';
  w.state.item.fields.status = { name: 'Ready', updatedAt: made };
  const store = r4bStarted(w);
  assert.equal(await releaseAs(w, store), 'released');
  const lines = writeLines(w);
  assert.deepEqual(w.gh.writes(), [lines.r6]);
  const doneR4b = store.history.find((l) => writeOf(l, 'r4b')?.state === 'done');
  assert.equal(doneR4b?.release.stamp, made);
  assert.equal(store.value, null);
});

test('a resume that finds the started r4b neither made nor at its before-state keeps the ledger with no write', async () => {
  const w = world('2026-12-13T04:59:30Z');
  w.state.item.fields.status = { name: 'Backlog', updatedAt: '2026-12-13T04:58:20Z' };
  const store = r4bStarted(w);
  assert.equal(await releaseAs(w, store), 'kept-ledger');
  assert.deepEqual(w.gh.writes(), []);
  assert.ok(!w.events.includes('remove'));
  assert.equal(writeOf(store.value!, 'r4b')?.state, 'started');
});

test('a read error after the baseline rejects and leaves the stored ledger as it was', async () => {
  const w = world();
  claimAll(w);
  const baseline = {
    snapshot: expectedSnapshot(
      w.facts,
      CLAIM.map((t) => ({ t })),
    ),
    acquired: CLAIM,
  };
  const entries: ReleaseEntry[] = [{ write: 'r1', state: 'done', at: '2026-12-13T04:58:00Z' }];
  const initial = ledgerOf(w, ALL_INTENTS, { baseline, entries });
  const gh = w.deps.gh;
  w.deps.gh = async (args, opts) =>
    args.join(' ').includes('projectItems')
      ? { code: 1, stdout: '', stderr: 'HTTP 502', timedOut: false }
      : gh(args, opts);
  const store = trackedStore(w, structuredClone(initial));
  await assert.rejects(releaseAs(w, store), /gh api graphql: exit 1/);
  assert.deepEqual(store.value, initial);
  assert.deepEqual(w.events, []);
  assert.deepEqual(w.gh.writes(), []);
});

// ---- Owner moved the task after the baseline ----

test('Status moved to Backlog after the baseline stops before r3 and keeps the ledger', async () => {
  const w = world();
  claimAll(w);
  let edits = 0;
  w.state.hooks = {
    'item-edit': (s) => {
      if (edits++ === 0) s.item.fields.status = { name: 'Backlog', updatedAt: NOW };
    },
  };
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await releaseAs(w, store), 'kept-ledger');
  const lines = writeLines(w);
  assert.deepEqual(w.gh.writes(), [lines.r1, lines.r2]);
  assert.ok(!w.events.includes('remove'));
  assert.notEqual(store.value?.release.baseline, null);
  assert.deepEqual(
    store.value?.release.entries.map((e) => [e.write, e.state]),
    [
      ['r1', 'done'],
      ['r2', 'done'],
    ],
  );
});

// ---- read errors and a bad ledger ----

test('a failed first reread rejects and leaves the store unchanged', async () => {
  const w = world();
  claimAll(w);
  const gh = w.deps.gh;
  let failed = false;
  w.deps.gh = async (args, opts) => {
    if (!failed && args.join(' ').includes('projectItems')) {
      failed = true;
      return { code: 1, stdout: '', stderr: 'HTTP 502', timedOut: false };
    }
    return gh(args, opts);
  };
  const initial = ledgerOf(w, ALL_INTENTS);
  const store = trackedStore(w, structuredClone(initial));
  await assert.rejects(releaseAs(w, store), /gh api graphql: exit 1/);
  assert.deepEqual(store.value, initial);
  assert.deepEqual(w.events, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('a ledger that does not decode rejects and the entry stays', async () => {
  const w = world();
  const bad = { facts: 'x' } as unknown as Ledger;
  const store = trackedStore(w, bad);
  await assert.rejects(releaseAs(w, store), /not a conductor ledger/);
  assert.deepEqual(store.value, { facts: 'x' });
  assert.deepEqual(w.events, []);
  assert.deepEqual(w.gh.calls, []);
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'released', nonce: NONCE });
});

// ---- Cancel purposes ----

const recordAt = async (w: World): Promise<RunRecord> => (await w.keys.get(recordKey(RUN))) as RunRecord;
const releaseWrites = (w: World): string[] => w.gh.writes().filter((line) => !line.startsWith('issue comment'));

test('Cancelled for release: the record holds the purpose after the entry is deleted', async () => {
  const w = world();
  claimAll(w);
  storeRecord(w);
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await releaseAs(w, store), 'released');
  assert.deepEqual(w.gh.writes(), Object.values(writeLines(w)));
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  const record = await recordAt(w);
  assert.equal(record.cancelPurpose, 'released');
  assert.notEqual(record.ownerCancel, true);
});

test("Owner's cancel keeps the claim, marks the record and posts the takeover record", async () => {
  const w = world();
  claimAll(w);
  w.state.compare[BRANCH] = { aheadBy: 1, files: [] };
  storeRecord(w);
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await ownerCancels(w, store), 'kept');
  assert.deepEqual(releaseWrites(w), []);
  assert.equal(w.gh.writes().length, 1);
  assert.match(w.gh.writes()[0]!, /^issue comment 1 --repo \S+ --body-file -$/);
  assert.deepEqual(
    w.state.issueComments[issueKey(w.facts.repo, w.facts.issue)]?.map((c) => [c.author, c.body]),
    [[AGENT, 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.']],
  );
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  assert.equal(store.value, null);
  const record = await recordAt(w);
  assert.equal(record.ownerCancel, true);
  assert.equal(record.cancelPurpose, undefined);
});

test('Cancelled for a restart: nothing is released and the claim is kept', async () => {
  const w = world();
  claimAll(w);
  storeRecord(w);
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, cancelAs(w, 'restart', 'r1')), 'kept');
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(store.value, null);
  assert.equal((await recordAt(w)).cancelPurpose, 'restart');
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
});

test('Owner cancels an empty claim: nothing is released and the takeover record is posted', async () => {
  const w = world();
  claimAll(w);
  storeRecord(w);
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await ownerCancels(w, store), 'kept');
  assert.deepEqual(releaseWrites(w), []);
  assert.equal(w.gh.writes().length, 1);
  assert.equal((await recordAt(w)).ownerCancel, true);
  assert.equal(store.value, null);
});

test('Cancel entry deleted by someone: work that is not empty is never released', async () => {
  const w = world();
  claimAll(w);
  w.state.item.fields.runThread = { text: 'thread-1' };
  storeRecord(w);
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, cancelReason('released', NONCE)), 'kept');
  assert.deepEqual(releaseWrites(w), []);
  assert.equal(w.gh.writes().length, 1);
  const record = await recordAt(w);
  assert.equal(record.ownerCancel, true);
  assert.equal(record.cancelPurpose, undefined);
});

test('Owner cancels while a restart purpose is left over', async () => {
  const w = world();
  claimAll(w);
  w.state.item.fields.runThread = { text: 'thread-1' };
  storeRecord(w);
  cancelAs(w, 'restart');
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
  assert.deepEqual(releaseWrites(w), []);
  assert.equal(w.gh.writes().length, 1);
  assert.equal((await recordAt(w)).ownerCancel, true);
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
});

// ---- the cleanup retries after a failed record write or a failed takeover read ----

/** Makes the store's next update answer the failure value, as a store outage does. */
function failNextUpdate(store: ReturnType<typeof fakeKeyStore>): void {
  const update = store.update.bind(store);
  let left = 1;
  store.update = async (key, fn) => {
    if (left-- > 0) return { failed: 'store down' };
    return update(key, fn);
  };
}

test('a failed record write keeps the ledger and the cancel entry for the retry', async () => {
  const w = world();
  claimAll(w);
  storeRecord(w);
  w.keys.values.set(cancelKey(RUN), { purpose: 'restart', nonce: 'n1' });
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  failNextUpdate(w.keys);
  await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, undefined), /store down/);
  assert.deepEqual(store.value, ledgerOf(w, ALL_INTENTS));
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'restart', nonce: 'n1' });
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
  assert.equal(store.value, null);
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  assert.equal(w.gh.writes().length, 1);
});

test('a takeover read that throws keeps the claim evidence for the retry', async () => {
  const w = world();
  claimAll(w);
  storeRecord(w);
  w.keys.values.set(cancelKey(RUN), { purpose: 'restart', nonce: 'n1' });
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  const readFile = w.deps.readFile;
  let fail = true;
  w.deps.readFile = async (path) => {
    if (fail && path.startsWith(TEMPLATES)) throw new Error('template unreadable');
    return readFile(path);
  };
  await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, undefined), /template unreadable/);
  assert.deepEqual(store.value, ledgerOf(w, ALL_INTENTS));
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'restart', nonce: 'n1' });
  fail = false;
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
  assert.equal(store.value, null);
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  assert.equal(w.gh.writes().length, 1);
  assert.match(w.gh.writes()[0]!, /^issue comment 1 --repo \S+ --body-file -$/);
});

test('a released cancel records its purpose before the entry is deleted, and the retry resumes', async () => {
  const w = world();
  claimAll(w);
  storeRecord(w);
  w.keys.values.set(cancelKey(RUN), { purpose: 'released', nonce: NONCE });
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  failNextUpdate(w.keys);
  await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, cancelReason('released', NONCE)), /store down/);
  assert.deepEqual(w.gh.writes(), Object.values(writeLines(w)));
  assert.notEqual(store.value, null);
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'released', nonce: NONCE });
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, cancelReason('released', NONCE)), 'released');
  assert.deepEqual(w.gh.writes(), Object.values(writeLines(w)));
  assert.equal((await recordAt(w)).cancelPurpose, 'released');
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  assert.equal(store.value, null);
});

test('a missing record keeps the claim evidence for the retry', async () => {
  const w = world();
  claimAll(w);
  w.keys.values.delete(recordKey(RUN));
  w.keys.values.set(cancelKey(RUN), { purpose: 'restart', nonce: 'n1' });
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, undefined), /the run record run-1 is missing/);
  assert.deepEqual(store.value, ledgerOf(w, ALL_INTENTS));
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'restart', nonce: 'n1' });
  storeRecord(w);
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
  assert.equal(store.value, null);
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  assert.equal(w.gh.writes().length, 1);
});

test('a malformed record keeps the claim evidence for the retry', async () => {
  const w = world();
  claimAll(w);
  w.keys.values.set(recordKey(RUN), {});
  w.keys.values.set(cancelKey(RUN), { purpose: 'restart', nonce: 'n1' });
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, undefined), /the run record run-1 is malformed/);
  assert.deepEqual(store.value, ledgerOf(w, ALL_INTENTS));
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'restart', nonce: 'n1' });
  storeRecord(w);
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
  assert.equal(store.value, null);
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  assert.equal(w.gh.writes().length, 1);
});

test('a failed record read keeps the claim evidence for the retry', async () => {
  const w = world();
  claimAll(w);
  w.keys.values.set(cancelKey(RUN), { purpose: 'restart', nonce: 'n1' });
  const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
  const get = w.keys.get.bind(w.keys);
  let fail = true;
  w.keys.get = async (key) => (fail && key === recordKey(RUN) ? { failed: 'store down' } : get(key));
  await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, undefined), /store down/);
  assert.deepEqual(store.value, ledgerOf(w, ALL_INTENTS));
  assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'restart', nonce: 'n1' });
  fail = false;
  assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
  assert.equal(store.value, null);
  assert.equal(await w.keys.get(cancelKey(RUN)), null);
  assert.equal(w.gh.writes().length, 1);
});

for (const [label, degrade] of [
  ['vanishes', (w: World) => w.keys.values.delete(recordKey(RUN))],
  ['turns malformed', (w: World) => w.keys.values.set(recordKey(RUN), {})],
] as const) {
  test(`a record that ${label} between the read and the update keeps the claim evidence`, async () => {
    const w = world();
    claimAll(w);
    w.keys.values.set(cancelKey(RUN), { purpose: 'restart', nonce: 'n1' });
    const store = trackedStore(w, ledgerOf(w, ALL_INTENTS));
    const update = w.keys.update.bind(w.keys);
    let once = true;
    w.keys.update = async (key, fn) => {
      if (once && key === recordKey(RUN)) {
        once = false;
        degrade(w);
      }
      return update(key, fn);
    };
    await assert.rejects(releaseOnCancel(w.deps, store, w.keys, RUN, undefined), /the run record run-1 is not usable/);
    assert.deepEqual(store.value, ledgerOf(w, ALL_INTENTS));
    assert.deepEqual(await w.keys.get(cancelKey(RUN)), { purpose: 'restart', nonce: 'n1' });
    storeRecord(w);
    assert.equal(await releaseOnCancel(w.deps, store, w.keys, RUN, undefined), 'kept');
    assert.equal(store.value, null);
    assert.equal(await w.keys.get(cancelKey(RUN)), null);
    assert.equal(w.gh.writes().length, 1);
  });
}

// ---- onEnd ----

test('onEndAction releases a cancelled run, deletes the ledger of a completed, stopped or skipped one, and keeps it otherwise', () => {
  assert.equal(onEndAction('completed'), 'delete');
  assert.equal(onEndAction('stopped'), 'delete');
  assert.equal(onEndAction('skipped'), 'delete');
  assert.equal(onEndAction('cancelled'), 'release');
  assert.equal(onEndAction('failed'), 'keep');
  assert.equal(onEndAction(''), 'keep');
});
