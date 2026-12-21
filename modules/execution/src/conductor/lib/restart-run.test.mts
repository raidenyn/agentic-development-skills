import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { issueKey } from '../../../../../tests/support/conductor/fake-github.mts';
import {
  BRANCH,
  HEAD,
  RUN_ID,
  type RunWorld,
  runWorld,
  type ShownThread,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { releaseOnCancel } from './ledger.mts';
import { readLedger } from './ledger.mts';
import { proveRestart, restartLabelDecision } from './restart-run.mts';
import { newRecord, recordKey, readRecord } from './run-record.mts';
import { launchKey, restartKey } from './run-key.mts';
import type {
  Io,
  IssueComment,
  LabelEvent,
  RestartInput,
  RestartLabelRead,
  RunInfo,
  RunsQuery,
  RunsReader,
} from './conductor.types.mts';

const RESTART_ID = 555;
const COMMENT_AT = '2026-12-13T06:00:00Z';
const ATTEMPT = 2;
const PR_URL = 'https://github.com/o/r/pull/9';

/** The four lines of the agent's restart comment for attempt 2. */
const RESTART_COMMENT = [
  'Run restarted by the conductor.',
  `Attempt: ${ATTEMPT}`,
  'Previous thread: thread-1.',
  'Reason: dead',
].join('\n');

function restartPayload(over: Partial<RestartInput> = {}): RestartInput {
  return {
    board: 'https://github.com/orgs/o/projects/1',
    repo: 'o/r',
    issue: 7,
    attempt: ATTEMPT,
    project: '/work/r',
    resume: 'implement',
    restart: RESTART_ID,
    branch: BRANCH,
    ...over,
  };
}

function runsReader(runs: RunInfo[]): RunsReader {
  return async (q: RunsQuery) =>
    runs
      .filter((run) => q.statuses.length === 0 || q.statuses.includes(run.status))
      .filter((run) => q.tag === undefined || run.tags.includes(q.tag))
      .filter((run) => q.keyPrefix === undefined || run.key.startsWith(q.keyPrefix));
}

/** This run, unfinished, under its restart key. */
function thisRun(over: Partial<RunInfo> = {}): RunInfo {
  return {
    id: RUN_ID,
    key: restartKey('o/r', 7, ATTEMPT, RESTART_ID, 1),
    title: launchKey('o/r', 7, ATTEMPT),
    status: 'running',
    tags: [],
    startedAt: COMMENT_AT,
    ...over,
  };
}

/** The restarted claim on the board: attempt 2, In progress, the agent assigned, `resume`'s Run phase and its branch. */
function claimState(w: RunWorld, resume: RestartInput['resume'] = 'implement'): RunWorld {
  const { state } = w;
  state.item.fields.status = { name: 'In progress', updatedAt: '2026-12-13T05:00:00Z' };
  state.item.fields.attempt = { number: ATTEMPT };
  state.item.fields.runPhase = { name: resume };
  state.item.fields.runThread = null;
  state.item.issue.assignees = ['agent-bot'];
  state.item.issue.labels = ['blocked'];
  state.item.issue.linkedBranches = [BRANCH];
  state.heads[BRANCH] = HEAD;
  state.now = '2026-12-13T08:00:00Z';
  state.issueComments[issueKey('o/r', 7)] = [
    { id: RESTART_ID, author: 'agent-bot', body: RESTART_COMMENT, createdAt: COMMENT_AT },
  ];
  state.labelEvents[issueKey('o/r', 7)] = [
    { actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T05:59:00Z' },
  ];
  state.compare[BRANCH] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
  };
  return w;
}

/** A world mid-restart, with this run listed and its record created. */
function restartWorld(over: Partial<RestartInput> = {}): RunWorld {
  const w = claimState(runWorld(), over.resume);
  w.runs.push(thisRun());
  const payload = restartPayload(over);
  w.keys.values.set(recordKey(RUN_ID), newRecord(payload));
  return w;
}

function ioOf(w: RunWorld): Io {
  return { store: w.keys, runs: runsReader(w.runs) };
}

/** The pull request #9 of the branch, open or in another state. */
function addPr(w: RunWorld, state: 'OPEN' | 'CLOSED' | 'MERGED' = 'OPEN'): void {
  w.state.prs.push({
    number: 9,
    state,
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    body: '',
    url: PR_URL,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: state === 'MERGED' ? COMMENT_AT : null,
    closes: true,
    headRefOid: HEAD,
  });
}

/** A `git` that answers from `entries`: the project's worktrees, a worktree's status and its head. */
function gitState(w: RunWorld, worktrees: { path: string; head: string; branch: string }[], status = ''): void {
  const list = worktrees.map((t) => `worktree ${t.path}\nHEAD ${t.head}\nbranch refs/heads/${t.branch}\n`).join('\n');
  w.deps.git = fakeCaller([
    [/remote get-url origin/, { stdout: 'https://github.com/o/r.git\n' }],
    [/worktree list --porcelain/, { stdout: list }],
    [/status --porcelain/, { stdout: status }],
  ]);
}

/** The main checkout and the branch's worktree on `head`. */
function worktreeAt(w: RunWorld, head = HEAD, status = ''): void {
  gitState(
    w,
    [
      { path: '/work/r', head: 'main-head', branch: 'main' },
      { path: '/work/r-7', head, branch: BRANCH },
    ],
    status,
  );
}

const refused = (p: Awaited<ReturnType<typeof proveRestart>>): string => {
  assert.equal(p.ok, false);
  return p.ok ? '' : p.reason;
};

function comment(over: Partial<IssueComment> = {}): IssueComment {
  return {
    id: 10,
    author: 'agent-bot',
    body: 'Question from the task thread.\nWhy?',
    createdAt: '2026-12-13T06:30:00Z',
    ...over,
  };
}

function event(over: Partial<LabelEvent> = {}): LabelEvent {
  return { actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T05:59:00Z', ...over };
}

/** Another account's change of the label after the restart comment. */
function foreignEvent(over: Partial<LabelEvent> = {}): LabelEvent {
  return event({ actor: 'o', action: 'labeled', createdAt: '2026-12-13T06:30:00Z', ...over });
}

function labelRead(over: Partial<RestartLabelRead> = {}): RestartLabelRead {
  return { comments: [], labels: ['blocked'], events: [event()], ...over };
}
const restart = { id: RESTART_ID, author: 'agent-bot', body: RESTART_COMMENT, createdAt: COMMENT_AT };

describe('proveRestart', () => {
  it('passes an implement restart and records the facts, the established claim and the held label', async () => {
    const w = restartWorld();
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    if (!proof.ok) return;
    assert.equal(proof.label, 'held');
    assert.equal(proof.facts.attempt, ATTEMPT);
    assert.equal(proof.facts.branch, BRANCH);
    assert.equal(proof.facts.agent, 'agent-bot');
    assert.equal(proof.head, HEAD);
    assert.equal(proof.change, 'greet');
    assert.equal(proof.folder, 'openspec/changes/greet/');
    assert.equal(proof.model.engine.model, 'claude-opus-5-5');
    const ledger = await readLedger(w.keys, RUN_ID);
    assert.deepEqual([...(ledger?.established ?? [])].sort(), [
      'assign',
      'attempt',
      'branch',
      'phase-implement',
      'status',
    ]);
    assert.equal(ledger?.facts?.attempt, ATTEMPT);
    assert.equal(ledger?.restartLabel, 'held');
    const record = await readRecord(w.keys, RUN_ID);
    assert.equal(record?.claim, 'complete');
    assert.deepEqual(record?.acquired, ['assign', 'status', 'attempt', 'phase', 'branch']);
    assert.deepEqual(w.gh.writes(), []);
  });

  it('records Run phase care as the established transition of a care restart', async () => {
    const w = claimState(runWorld(), 'care');
    w.runs.push(thisRun());
    addPr(w);
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'care' }), RUN_ID);
    assert.equal(proof.ok, true);
    const ledger = await readLedger(w.keys, RUN_ID);
    assert.ok(ledger?.established.includes('phase-care'));
    assert.ok(!ledger?.established.includes('phase-implement'));
  });

  it('refuses an attempt below 2 before any read', async () => {
    const w = restartWorld();
    const p = await proveRestart(w.deps, ioOf(w), restartPayload({ attempt: 1 }), RUN_ID);
    assert.match(refused(p), /at least 2/);
    assert.deepEqual(w.gh.calls, []);
  });

  it('refuses a restart comment the issue does not hold', async () => {
    const w = restartWorld();
    const p = await proveRestart(w.deps, ioOf(w), restartPayload({ restart: 999 }), RUN_ID);
    assert.match(refused(p), /restart comment/);
    assert.deepEqual(w.gh.writes(), []);
  });

  it('refuses a restart whose completion comment exists', async () => {
    const w = restartWorld();
    w.state.issueComments[issueKey('o/r', 7)]!.push({
      id: 556,
      author: 'agent-bot',
      body: `Run restart complete.\nAttempt: ${ATTEMPT}\nThread: thread-2`,
      createdAt: '2026-12-13T06:10:00Z',
    });
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /completion comment/);
  });

  it('refuses a takeover record for the attempt the payload does not list', async () => {
    const w = restartWorld();
    const takeover = {
      id: 557,
      author: 'agent-bot',
      body: `Taken over by the owner.\nAttempt: ${ATTEMPT}.\nRun: run-0.`,
      createdAt: '2026-12-13T06:10:00Z',
    };
    w.state.issueComments[issueKey('o/r', 7)]!.push(takeover);
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /takeover record/);
    const listed = await proveRestart(w.deps, ioOf(w), restartPayload({ takeoversSeen: [557] }), RUN_ID);
    assert.equal(listed.ok, true);
  });

  it('refuses resume plan while the board holds another Run phase', async () => {
    const w = restartWorld();
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'plan' }), RUN_ID)), /Run phase/);
  });

  it('refuses an untrusted edit after the first claim', async () => {
    const w = restartWorld();
    w.state.item.issue.edits = [{ id: 'edit-1', editor: 'stranger', deletedAt: null }];
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /^untrusted/);
  });
});

describe('proveRestart: the run and the slots', () => {
  it('refuses when the board is full without this run and its item', async () => {
    const w = restartWorld();
    w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 1');
    w.state.boards[0]!.items.push({
      ...w.state.item,
      id: 'PVTI_item_8',
      issue: { ...w.state.item.issue, id: 'I_issue_8', number: 8, assignees: ['agent-bot'] },
    });
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /no free slot/);
  });

  it('refuses another unfinished run under the launch key', async () => {
    const w = restartWorld();
    w.runs.push(thisRun({ id: 'run-2', key: restartKey('o/r', 7, ATTEMPT, RESTART_ID, 2) }));
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /another unfinished run/);
  });

  it('refuses a run whose key is not the restart key of that comment', async () => {
    const w = restartWorld();
    w.runs[0] = thisRun({ key: `o/r#7 attempt 2 ready x` });
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /restart key/);
  });

  for (const key of [
    `o/r#7 attempt 2 restart ${RESTART_ID} try x`,
    `o/r#7 attempt 2 restart ${RESTART_ID} try 01`,
    `o/r#7 attempt 2 restart ${RESTART_ID} try `,
    `o/r#7 attempt 2 restart ${RESTART_ID} try 1 extra`,
  ]) {
    it(`refuses the malformed restart key ${JSON.stringify(key)}`, async () => {
      const w = restartWorld();
      w.runs[0] = thisRun({ key });
      assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /restart key/);
    });
  }

  it('does not match an unfinished run of attempt 20', async () => {
    const w = restartWorld();
    w.runs.push(thisRun({ id: 'run-20', key: `o/r#7 attempt 20 restart ${RESTART_ID} try 1` }));
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
  });

  it('refuses a live thread already titled with the launch key', async () => {
    const w = restartWorld();
    w.deps.t3 = fakeCaller([
      [/^thread list/, { stdout: JSON.stringify([{ threadId: 'thread-9', title: `o/r#7 attempt ${ATTEMPT}` }]) }],
      [/^thread show/, { stdout: '{}' }],
    ]);
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /taken: thread/);
  });

  it('refuses a payload branch that is not the claimed branch', async () => {
    const w = restartWorld();
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ branch: 'fix/7-other' }), RUN_ID)),
      /claimed branch/,
    );
  });
});

describe('proveRestart: the claimed branch', () => {
  it('keeps the verified claimed branch when the issue title changed', async () => {
    const w = restartWorld();
    w.state.item.issue.title = 'Fix something else entirely';
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    if (proof.ok) assert.equal(proof.facts.branch, BRANCH);
    assert.equal((await readRecord(w.keys, RUN_ID))?.facts?.branch, BRANCH);
  });
});

describe('proveRestart: the launch-only checks', () => {
  it('refuses a named worktree that is the main checkout', async () => {
    const w = restartWorld();
    // The main checkout holds the claimed branch, so only the launch-only check can refuse it.
    gitState(w, [{ path: '/work/r', head: HEAD, branch: BRANCH }]);
    const p = await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/work/r' }), RUN_ID);
    assert.match(refused(p), /main checkout/);
  });
});

describe('proveRestart: the project worktree', () => {
  it('refuses a project whose origin names another repository', async () => {
    const w = restartWorld();
    w.deps.git = fakeCaller([[/remote get-url origin/, { stdout: 'https://github.com/other/repo.git\n' }]]);
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /origin does not name/);
  });

  it('refuses a named worktree that is not a worktree of the project', async () => {
    const w = restartWorld();
    worktreeAt(w);
    const p = await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/elsewhere/r-7' }), RUN_ID);
    assert.match(refused(p), /not a worktree/);
  });

  it('refuses a dirty named worktree', async () => {
    const w = restartWorld();
    worktreeAt(w, HEAD, ' M src/greet.ts\n');
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/work/r-7' }), RUN_ID)),
      /clean/,
    );
  });

  it('refuses an implement worktree off the remote head', async () => {
    const w = restartWorld();
    worktreeAt(w, 'b'.repeat(40));
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/work/r-7' }), RUN_ID)),
      /remote head/,
    );
  });

  it('passes a plan restart whose worktree holds unpushed commits', async () => {
    const w = claimState(runWorld(), 'plan');
    w.runs.push(thisRun());
    worktreeAt(w, 'b'.repeat(40));
    const proof = await proveRestart(
      w.deps,
      ioOf(w),
      restartPayload({ resume: 'plan', worktree: '/work/r-7' }),
      RUN_ID,
    );
    assert.equal(proof.ok, true);
    if (proof.ok) assert.equal(proof.change, null);
  });

  it('refuses a plan restart with no remote head and no worktree holding the branch', async () => {
    const w = claimState(runWorld(), 'plan');
    w.runs.push(thisRun());
    delete w.state.heads[BRANCH];
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'plan' }), RUN_ID)),
      /remote head/,
    );
  });

  it('refuses a branch whose pull requests are all closed', async () => {
    const w = restartWorld();
    addPr(w, 'CLOSED');
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /no open pull request/);
  });

  it('refuses a care restart with no open pull request', async () => {
    const w = claimState(runWorld(), 'care');
    w.runs.push(thisRun());
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'care' }), RUN_ID)),
      /care and the branch has no open pull request/,
    );
    addPr(w);
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'care' }), RUN_ID);
    assert.equal(proof.ok, true);
  });

  it('refuses a branch that adds no change folder', async () => {
    const w = restartWorld();
    w.state.compare[BRANCH] = { aheadBy: 1, files: [{ filename: 'README.md', status: 'added' }] };
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /change folder/);
  });

  it('refuses a branch that adds two change folders', async () => {
    const w = restartWorld();
    w.state.compare[BRANCH] = {
      aheadBy: 2,
      files: [
        { filename: 'openspec/changes/greet/proposal.md', status: 'added' },
        { filename: 'openspec/changes/other/tasks.md', status: 'added' },
      ],
    };
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /2 change folders/);
  });
});

describe('proveRestart: the change folder', () => {
  it('does not count a new file in an existing change folder', async () => {
    const w = restartWorld();
    w.state.compare[BRANCH] = {
      aheadBy: 1,
      mergeBase: 'base-1',
      files: [{ filename: 'openspec/changes/greet/notes.md', status: 'added' }],
    };
    w.state.contents['base-1:openspec/changes/greet'] = true;
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /adds no change folder/);
  });

  it('names a change folder a rename moved into a new one', async () => {
    const w = restartWorld();
    w.state.compare[BRANCH] = {
      aheadBy: 1,
      mergeBase: 'base-1',
      files: [
        {
          filename: 'openspec/changes/new-home/proposal.md',
          previous_filename: 'openspec/changes/greet/proposal.md',
          status: 'renamed',
        },
      ],
    };
    w.state.contents['base-1:openspec/changes/greet'] = true;
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    if (proof.ok) assert.equal(proof.change, 'new-home');
  });

  it('names an archived change folder without its date prefix', async () => {
    const w = restartWorld();
    w.state.compare[BRANCH] = {
      aheadBy: 1,
      files: [{ filename: 'openspec/changes/archive/2026-12-06-add-widget/proposal.md', status: 'added' }],
    };
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    if (proof.ok) {
      assert.equal(proof.change, 'add-widget');
      assert.equal(proof.folder, 'openspec/changes/archive/2026-12-06-add-widget/');
    }
  });

  it('stores foreign for another account’s label event after the restart comment, and never held again', async () => {
    const w = restartWorld();
    w.state.labelEvents[issueKey('o/r', 7)]!.push(foreignEvent({ action: 'unlabeled' }));
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    if (proof.ok) assert.equal(proof.label, 'foreign');
    assert.equal((await readLedger(w.keys, RUN_ID))?.restartLabel, 'foreign');
    w.state.labelEvents[issueKey('o/r', 7)] = [
      { actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T05:59:00Z' },
    ];
    const again = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(again.ok, true);
    if (again.ok) assert.equal(again.label, 'foreign');
    assert.equal((await readLedger(w.keys, RUN_ID))?.restartLabel, 'foreign');
  });

  it('refuses when the launch-key thread search fails, instead of throwing', async () => {
    const w = restartWorld();
    w.deps.t3 = fakeCaller([[/^thread list/, { code: 1, stderr: 'gh: the search failed' }]]);
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /cannot be proven/);
  });

  it('refuses when the worktree cannot be read, instead of throwing', async () => {
    const w = restartWorld();
    w.deps.git = fakeCaller([
      [/remote get-url origin/, { stdout: 'https://github.com/o/r.git\n' }],
      [/worktree list --porcelain/, { code: 128, stderr: 'fatal: not a git repository' }],
    ]);
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/work/r-7' }), RUN_ID)),
      /cannot be proven/,
    );
  });

  it('stores foreign when the label events cannot be read', async () => {
    const w = restartWorld();
    w.state.labelEventsBroken = [issueKey('o/r', 7)];
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    if (proof.ok) assert.equal(proof.label, 'foreign');
  });
});

describe('proveRestart: the order of the refusals', () => {
  /** A board with one slot and another assigned item, so no slot is free for this run. */
  function fullBoard(w: RunWorld): RunWorld {
    w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxParallel: 1');
    w.state.boards[0]!.items.push({
      ...w.state.item,
      id: 'PVTI_item_8',
      issue: { ...w.state.item.issue, id: 'I_issue_8', number: 8, assignees: ['agent-bot'] },
    });
    return w;
  }

  it('refuses an untrusted edit before a restart comment', async () => {
    const w = restartWorld();
    w.state.item.issue.edits = [{ id: 'edit-1', editor: 'stranger', deletedAt: null }];
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload({ restart: 999 }), RUN_ID)), /^untrusted/);
  });

  it('refuses the completion comment before the Run phase', async () => {
    const w = restartWorld();
    w.state.issueComments[issueKey('o/r', 7)]!.push({
      id: 556,
      author: 'agent-bot',
      body: `Run restart complete.\nAttempt: ${ATTEMPT}\nThread: thread-2`,
      createdAt: '2026-12-13T06:10:00Z',
    });
    w.state.item.fields.runPhase = { name: 'plan' };
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /completion comment/);
  });

  it('refuses the restart comment before the origin', async () => {
    const w = restartWorld();
    w.deps.git = fakeCaller([[/remote get-url origin/, { stdout: 'https://github.com/other/repo.git\n' }]]);
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ restart: 999 }), RUN_ID)),
      /restart comment/,
    );
  });

  it('refuses the Run phase before another unfinished run', async () => {
    const w = restartWorld();
    w.state.item.fields.runPhase = { name: 'plan' };
    w.runs.push(thisRun({ id: 'run-2', key: restartKey('o/r', 7, ATTEMPT, RESTART_ID, 2) }));
    assert.match(refused(await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID)), /Run phase/);
  });

  it('refuses a worktree that is not the project’s before the slot', async () => {
    const w = fullBoard(restartWorld());
    worktreeAt(w);
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/elsewhere/r-7' }), RUN_ID)),
      /not a worktree/,
    );
  });

  it('refuses an unresolved model before the launch-only checks', async () => {
    const w = restartWorld();
    w.state.readme = w.state.readme.replace('model.implement: claudeAgent/claude-opus-5-5#high\n', '');
    worktreeAt(w, HEAD, ' M src/greet.ts\n');
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ worktree: '/work/r-7' }), RUN_ID)),
      /^implement model:/,
    );
  });
});

describe('restartLabelDecision', () => {
  it('removes the label when only the agent touched it after the restart comment', () => {
    assert.equal(restartLabelDecision(labelRead(), restart, 'agent-bot'), 'remove');
  });

  it('keeps the label on another account’s event after the restart comment', () => {
    assert.equal(restartLabelDecision(labelRead({ events: [foreignEvent()] }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label when the events cannot be read', () => {
    assert.equal(restartLabelDecision(labelRead({ events: null }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label when the label is not on the issue', () => {
    assert.equal(restartLabelDecision(labelRead({ labels: [] }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label for a conductor stop comment newer than the restart comment', () => {
    const stop = comment({ body: 'Run stopped by the conductor.\nNo thread.', createdAt: '2026-12-13T06:30:00Z' });
    assert.equal(restartLabelDecision(labelRead({ comments: [stop] }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label for an unanswered question newer than the restart comment', () => {
    assert.equal(restartLabelDecision(labelRead({ comments: [comment()] }), restart, 'agent-bot'), 'keep');
  });

  it('removes the label when the newer question was answered', () => {
    const answered = [
      comment(),
      comment({ id: 11, body: 'Answer from the task thread.\n> Why?', createdAt: '2026-12-13T06:40:00Z' }),
    ];
    assert.equal(restartLabelDecision(labelRead({ comments: answered }), restart, 'agent-bot'), 'remove');
  });

  it('ignores a question older than the restart comment', () => {
    const old = comment({ createdAt: '2026-12-13T05:30:00Z' });
    assert.equal(restartLabelDecision(labelRead({ comments: [old] }), restart, 'agent-bot'), 'remove');
  });
});

describe('a cancelled restart run', () => {
  it('releases nothing and posts the takeover record', async () => {
    const w = restartWorld();
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload(), RUN_ID);
    assert.equal(proof.ok, true);
    const writes = w.gh.writes().length;
    const outcome = await releaseOnCancel(w.deps, w.store, w.keys, RUN_ID, undefined);
    assert.equal(outcome, 'kept');
    const after = w.gh.writes().slice(writes);
    assert.ok(
      after.some((line) => line.startsWith('issue comment')),
      'the takeover record is posted',
    );
    assert.ok(!after.some((line) => line.includes('delete') || line.includes('--clear')));
    assert.equal(await w.store.read(), null);
  });
});

/** The thread a restart's first turn returns; unused here but kept beside the world's shape. */
const _shown: Partial<ShownThread> = {};

describe('the pull requests of a care restart', () => {
  it('passes a care restart whose branch has an open and a closed pull request', async () => {
    const w = claimState(runWorld(), 'care');
    w.runs.push(thisRun());
    addPr(w, 'CLOSED');
    addPr(w);
    const proof = await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'care' }), RUN_ID);
    assert.equal(proof.ok, true);
  });

  it('does not stand for the claimed branch’s open pull request in care', async () => {
    const w = claimState(runWorld(), 'care');
    w.runs.push(thisRun());
    addPr(w);
    Object.assign(w.state.prs.at(-1)!, { headRepository: 'fork/r', isCrossRepository: true, closes: false });
    w.state.item.issue.linkedBranches = [BRANCH];
    assert.match(
      refused(await proveRestart(w.deps, ioOf(w), restartPayload({ resume: 'care' }), RUN_ID)),
      /care and the branch has no open pull request/,
    );
  });
});
