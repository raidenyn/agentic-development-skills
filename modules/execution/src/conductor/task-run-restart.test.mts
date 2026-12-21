import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addHook,
  BRANCH,
  careDone,
  carePr,
  type Driven,
  driveWorld,
  HEAD,
  ITEM_BRANCH,
  implementDone,
  itemDone,
  planDone,
  type RunWorld,
  runWorld,
  type Script,
  switchOk,
  type ShownThread,
} from '../../../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../../../tests/support/conductor/fakes.mts';
import { issueKey } from '../../../../tests/support/conductor/fake-github.mts';
import { emptyLedger, ledgerKey, readLedger } from './lib/ledger.mts';
import { patchRecord, readRecord } from './lib/run-record.mts';
import { restartKey } from './lib/run-key.mts';
import type { AgentOutcome, Op, RestartInput, RunInfo, Standing } from './lib/conductor.types.mts';

const ATTEMPT = 2;
const RESTART_ID = 555;
const COMMENT_AT = '2026-12-13T06:00:00Z';
const PR_URL = 'https://github.com/o/r/pull/9';
const IMPLEMENT_HIGH = 'model.implement: claudeAgent/claude-opus-5-5#high';
const IMPLEMENT_MEDIUM = 'model.implement: claudeAgent/claude-opus-5-5#medium';
const OPEN: Standing = { state: 'open', checks: 'passing', url: PR_URL };
const MERGED: Standing = { state: 'merged', checks: 'passing', url: PR_URL };
const RESTART_COMMENT = [
  'Run restarted by the conductor.',
  `Attempt: ${ATTEMPT}`,
  'Previous thread: thread-1.',
  'Reason: dead',
].join('\n');

/** `record` and the proof: a restart run skips look and every claim write. */
const PROVED = ['record', 'restart-proof'];

/** Every proof round's and first guard's fresh name folded, so an exact list stays readable. */
const folded = (names: string[]): string[] =>
  names.map((name) => name.replace(/^restart-proof-.*$/, 'restart-proof').replace(/^(guard-\d+-\d+)-.*$/, '$1'));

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

/** The restarted claim on the board: attempt 2, In progress, the agent assigned, its Run phase and branch. */
function restartedWorld(resume: RestartInput['resume'] = 'implement', over: Partial<RestartInput> = {}): RunWorld {
  const w = runWorld();
  const { state } = w;
  const thread: ShownThread = w.thread;
  thread.title = `o/r#7 attempt ${ATTEMPT}`;
  thread.branch = BRANCH;
  thread.model = 'claude-opus-5-5';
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
  w.input = restartPayload({ resume, ...over });
  const run: RunInfo = {
    id: 'run-1',
    key: restartKey('o/r', 7, ATTEMPT, RESTART_ID, 1),
    title: `o/r#7 attempt ${ATTEMPT}`,
    status: 'running',
    tags: [],
    startedAt: COMMENT_AT,
  };
  w.runs.push(run);
  addPr(w);
  return mergeAfterRead(w);
}

/** An implement restart's first turn `done`, with the waits that end at the merge. */
function script(agent: Record<string, AgentOutcome<unknown>> = {}, more: Partial<Script> = {}): Script {
  return {
    agent: { 'turn-1': implementDone(PR_URL), ...agent },
    prWait: { 'checks-1': OPEN, 'merged-1': MERGED },
    ...more,
  };
}

const opNamed = (d: Driven, name: string): Op | undefined => d.ops.find((o) => 'name' in o && o.name === name);
const stopped = (d: Driven): string => (d.end?.outcome === 'stopped' ? d.end.reason : `not stopped: ${d.end?.outcome}`);
const completed = { outcome: 'completed', issueState: 'CLOSED', pullRequest: PR_URL };
const has = (d: Driven, name: string): boolean => d.names.includes(name);
const comments = (w: RunWorld): { id: number; author: string; body: string }[] =>
  w.state.issueComments[issueKey('o/r', 7)] ?? [];
const takeoverCount = (w: RunWorld): number =>
  comments(w).filter((c) => c.body.startsWith('Taken over by the owner.')).length;

/** After the first read of the care view, the pull request merges and closes the issue. */
function mergeAfterRead(w: RunWorld): RunWorld {
  let reads = 0;
  return addHook(w, 'pr-comments', (s) => {
    if (++reads !== 1) return;
    const pr = s.prs[0];
    if (pr === undefined) return;
    pr.state = 'MERGED';
    pr.mergedAt = '2026-12-13T09:00:00Z';
    s.item.issue.state = 'CLOSED';
    s.item.issue.closedAt = '2026-12-13T09:00:00Z';
  });
}

/** The pull request #9 of the branch, open and reviewed. */
function addPr(w: RunWorld): void {
  w.state.prs.push(carePr());
}

/** A `t3` that lists the run's own thread, whose brief names this run, as the world does after a launch. */
function listOwnThread(w: RunWorld, unreadable = false): void {
  const thread = {
    threadId: 'thread-1',
    title: `o/r#7 attempt ${ATTEMPT}`,
    branch: BRANCH,
    archived: false,
    settled: false,
    status: 'idle',
    worktreePath: null,
    projectId: 'project-1',
    providerInstanceId: 'claudeAgent',
    model: 'claude-opus-5-5',
    activeRunId: null,
    lastActivityAt: null,
    newestTurn: null,
    pendingRequestCount: 0,
    pendingBackgroundTasks: [],
  };
  const messages = [
    { role: 'user', text: `Apply\nRun: run-1\nLaunch key: o/r#7 attempt ${ATTEMPT}` },
    { role: 'assistant', text: 'ready' },
  ];
  w.deps.t3 = fakeCaller([
    [/^thread list/, { stdout: JSON.stringify([{ threadId: 'thread-1', title: thread.title }]) }],
    [
      /^thread show/,
      unreadable
        ? { code: 1, stderr: 'thread inspection unavailable' }
        : { stdout: JSON.stringify({ thread, messages }) },
    ],
  ]);
}

/** A `git` that answers the worktree reads of the restart's proof. */
function gitWorktrees(w: RunWorld, head: string, status = ''): void {
  const list = [
    'worktree /work/r',
    'HEAD main-head',
    'branch refs/heads/main',
    '',
    'worktree /work/r-7',
    `HEAD ${head}`,
    `branch refs/heads/${BRANCH}`,
    '',
  ].join('\n');
  w.deps.git = fakeCaller([
    [/remote get-url origin/, { stdout: 'https://github.com/o/r.git\n' }],
    [/worktree list --porcelain/, { stdout: list }],
    [/status --porcelain/, { stdout: status }],
  ]);
}

test('an implement restart makes no plan turn and no switch, and finishes itself after its first turn', async () => {
  const w = mergeAfterRead(restartedWorld());
  const d = await driveWorld(w, script());
  assert.deepEqual(folded(d.names), [
    ...PROVED,
    'guard-1-1',
    'turn-1',
    'restart-launched',
    'restart-thread-1',
    'restart-guard-1',
    'restart-thread',
    'restart-guard-2',
    'restart-comment',
    'restart-guard-3',
    'restart-label',
    'restart-model-1',
    'check-1',
    'phase-care',
    'care-1',
    'care-1-reviewer',
    'settled-1',
  ]);
  assert.deepEqual(d.end, completed);
  assert.ok(!has(d, 'guard-switch-1') && !has(d, 'switch-1') && !has(d, 'look'));
  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.equal(turn.kind, 'task');
  assert.equal(turn.title, `o/r#7 attempt ${ATTEMPT}`);
  assert.deepEqual(turn.workspace, {
    type: 'worktree',
    baseRef: `origin/${BRANCH}`,
    startFromOrigin: true,
    branch: BRANCH,
  });
  assert.equal(turn.model?.model, 'claude-opus-5-5');
  assert.ok(turn.brief.includes(`Head: ${HEAD}`));
  assert.ok(turn.brief.includes('Change folder: openspec/changes/greet/'));
  assert.ok(!turn.brief.includes('Attempt: 2'));
  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, 'thread-1');
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.ok(comments(w).some((c) => c.body === `Run restart complete.\nAttempt: ${ATTEMPT}\nThread: thread-1`));
  const record = await readRecord(w.keys, 'run-1');
  assert.equal(record?.labelDecision, 'removed');
});

test('an implement restart launches in the worktree its proof found', async () => {
  const w = restartedWorld('implement', { worktree: '/work/r-7' });
  gitWorktrees(w, HEAD);
  const d = await driveWorld(w, script());
  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.deepEqual(turn.workspace, { type: 'existing_worktree', worktreePath: '/work/r-7' });
  assert.deepEqual(d.end, completed);
});

test('a plan restart without a remote ref launches in its worktree', async () => {
  const w = restartedWorld('plan', { worktree: '/work/r-7' });
  delete w.state.heads[BRANCH];
  gitWorktrees(w, 'b'.repeat(40));
  const d = await driveWorld(w, script({ 'turn-1': planDone() }, { prWait: {} }));
  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.deepEqual(turn.workspace, { type: 'existing_worktree', worktreePath: '/work/r-7' });
});

test('a plan restart launches in a claim worktree when its proof found none', async () => {
  const w = restartedWorld('plan');
  w.thread.switch = 1;
  const d = await driveWorld(
    w,
    script({ 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL) }),
  );
  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.deepEqual(turn.workspace, {
    type: 'worktree',
    baseRef: `origin/${BRANCH}`,
    startFromOrigin: true,
    branch: BRANCH,
  });
});

test('the ledger holds the established claim, the held label and no claim intent', async () => {
  const w = mergeAfterRead(restartedWorld());
  const d = await driveWorld(w, script(), undefined);
  assert.ok(d.names.includes('turn-1'));
  // The run's ledger is deleted when it ends, so the record carries the claim state it wrote.
  const record = await readRecord(w.keys, 'run-1');
  assert.equal(record?.claim, 'complete');
  assert.equal(record?.isRestart, true);
  assert.equal(record?.restart, RESTART_ID);
});

test('a care restart expects Run phase care, writes no Run phase and waits for the merge', async () => {
  const w = mergeAfterRead(restartedWorld('care'));
  const d = await driveWorld(w, script());
  assert.ok(!has(d, 'switch-1') && !has(d, 'phase-care') && !has(d, 'phase-implement'));
  assert.deepEqual(d.names.slice(-4), ['check-1', 'care-1', 'care-1-reviewer', 'settled-1']);
  assert.deepEqual(d.end, completed);
});

test('a model.implement changed after the proof ends an implement restart stopped with switch-failed', async () => {
  const w = restartedWorld();
  addHook(w, 'readme-node', (s) => {
    s.readme = s.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
  });
  const d = await driveWorld(w, script({}, { prWait: {} }), undefined);
  assert.deepEqual(folded(d.names), [...PROVED, 'guard-1-1', 'stop-record']);
  assert.equal(stopped(d), 'the implement model changed since the restart launched its thread');
  assert.equal(opNamed(d, 'turn-1'), undefined);
});

test('a model.implement changed after the launch ends the run stopped with switch-failed', async () => {
  const w = restartedWorld();
  // The first guard sees the launch model; the second turn's guard sees the edit.
  let guards = 0;
  addHook(w, 'readme-node', (s) => {
    guards += 1;
    if (guards > 1) s.readme = s.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
  });
  const waiting = {
    outcome: 'done' as const,
    value: { kind: 'waiting', for: 'the owner' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const d = await driveWorld(
    w,
    script({ 'turn-1': waiting }, { prWait: {}, wait: { 'wait-1-1': { go: true } } }),
    undefined,
  );
  assert.equal(stopped(d), 'the implement model changed since the restart launched its thread');
});

test('a successful proof after a replay sends a brief for the new head and change folder', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'turn-1' }));
  // While the server was down the branch got a commit and a new change folder.
  const head = 'c'.repeat(40);
  w.state.heads[BRANCH] = head;
  w.state.compare[BRANCH] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/other/proposal.md', status: 'added' }],
  };
  const second = await driveWorld(w, script({ 'turn-1': implementDone(PR_URL, head) }), first.journal);
  assert.ok(second.names.includes('guard-1-1-nonce-2'), second.names.join(';'));
  const turn = opNamed(second, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.ok(turn.brief.includes(`Head: ${head}`), turn.brief);
  assert.ok(turn.brief.includes('Change folder: openspec/changes/other/'), turn.brief);
});

test('a model.implement edited during a successful apply turn ends the run with switch-failed', async () => {
  const w = mergeAfterRead(restartedWorld());
  let reads = 0;
  addHook(w, 'readme-node', (s) => {
    // The first read is the launch guard's; the edit lands before the model is read again after the turn.
    if (++reads !== 2) return;
    s.readme = s.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
  });
  const d = await driveWorld(w, script({}, { prWait: {} }), undefined);
  assert.ok(d.names.includes('restart-label'));
  assert.ok(d.names.includes('restart-model-1'));
  assert.ok(!has(d, 'check-1'));
  assert.equal(stopped(d), 'the implement model changed since the restart launched its thread');
});

test('a plan restart gives the start instruction with the restarted-attempt paragraph and goes on as an ordinary run', async () => {
  const w = mergeAfterRead(restartedWorld('plan'));
  w.thread.switch = 1;
  const d = await driveWorld(
    w,
    script({ 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL) }),
  );
  assert.deepEqual(folded(d.names).slice(0, 4), [...PROVED, 'guard-1-1', 'turn-1']);
  assert.ok(has(d, 'restart-thread') && has(d, 'restart-label'));
  assert.ok(has(d, 'guard-switch-1') && has(d, 'switch-1') && has(d, 'phase-implement'));
  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.ok(turn.brief.includes("This is attempt 2; the branch keeps the earlier attempts' work."));
});

test('a restarted plan run keeps its launch told cell when the cell changes before a replay', async () => {
  const w = restartedWorld('plan');
  w.thread.switch = 1;
  const first = await driveWorld(w, script({ 'turn-1': planDone() }, { until: 'restart-thread-1' }));
  assert.equal((await readRecord(w.keys, 'run-1'))?.told, 'claudeAgent/claude-opus-5-5#high');
  const newCell = 'openai/gpt-6#low';
  w.state.readme = w.state.readme.replace('model.review: claudeAgent/claude-opus-5-5#high', `model.review: ${newCell}`);
  const second = await driveWorld(w, script({ 'turn-1': planDone() }, { until: 'restart-thread-1' }), first.journal);
  assert.ok(second.names.includes('guard-1-1-nonce-2'), second.names.join(';'));
  const guard = second.journal.get('guard-1-1-nonce-2') as { brief?: string };
  assert.ok(guard.brief?.includes(`Review model: ${newCell}`), guard.brief);
  assert.equal((await readRecord(w.keys, 'run-1'))?.told, 'claudeAgent/claude-opus-5-5#high');
});

test('after takeTold a replayed restarted plan guard does not put told back', async () => {
  const w = restartedWorld('plan');
  w.thread.switch = 1;
  const first = await driveWorld(w, script({ 'turn-1': planDone() }, { until: 'guard-switch-1' }));
  assert.ok(first.names.includes('check-1'), first.names.join(';'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.told, undefined);
  const second = await driveWorld(w, script({ 'turn-1': planDone() }, { until: 'guard-switch-1' }), first.journal);
  assert.ok(second.names.includes('guard-1-1-nonce-2'), second.names.join(';'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.told, undefined);
});

test('a stopped first turn still finishes the restart and then ends stopped with thread-stopped', async () => {
  const w = restartedWorld();
  const stoppedTurn: AgentOutcome<unknown> = {
    outcome: 'done',
    value: { kind: 'stopped', reason: 'the device is gone' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const d = await driveWorld(w, script({ 'turn-1': stoppedTurn }, { prWait: {} }), undefined);
  assert.deepEqual(folded(d.names), [
    ...PROVED,
    'guard-1-1',
    'turn-1',
    'restart-launched',
    'restart-thread-1',
    'restart-guard-1',
    'restart-thread',
    'restart-guard-2',
    'restart-comment',
    'restart-guard-3',
    'restart-label',
    'restart-model-1',
    'stop-record',
  ]);
  assert.equal(stopped(d), 'the device is gone (thread thread-1)');
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('a first turn that asks is routed after step 14, so the question adds the label as its own', async () => {
  const w = restartedWorld();
  const question: AgentOutcome<unknown> = {
    outcome: 'done',
    value: { kind: 'question', text: 'Which device?' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const d = await driveWorld(w, script({ 'turn-1': question }, { prWait: {}, until: 'question-1-record' }));
  assert.ok(d.names.includes('restart-label'), d.names.join(','));
  assert.ok(d.names.indexOf('restart-label') < d.names.indexOf('guard-question-1'));
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('a first turn that fails with no thread writes none of steps 12 to 14 and keeps the label', async () => {
  const w = restartedWorld();
  const failed: AgentOutcome<unknown> = { outcome: 'failed', reason: 'no model' };
  const d = await driveWorld(w, script({ 'turn-1': failed }, { prWait: {} }), undefined);
  assert.deepEqual(folded(d.names), [...PROVED, 'guard-1-1', 'turn-1', 'stop-record']);
  assert.equal(stopped(d), 'the implement turn failed: no model');
  assert.equal(w.state.item.fields.runThread, null);
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
});

test('a first thread on another branch writes none of steps 12 to 14 and stops with check-failed', async () => {
  const w = restartedWorld();
  w.thread.branch = 'fix/7-other';
  const d = await driveWorld(w, script({}, { prWait: {} }), undefined);
  assert.deepEqual(folded(d.names), [
    ...PROVED,
    'guard-1-1',
    'turn-1',
    'restart-launched',
    'restart-thread-1',
    'stop-record',
  ]);
  assert.match(stopped(d), /is on branch fix\/7-other/);
  assert.equal(w.state.item.fields.runThread, null);
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
});

test('an untrusted edit before the restart gives no turn and stops with before-claim', async () => {
  const w = restartedWorld();
  w.state.item.issue.edits = [{ id: 'edit-1', editor: 'stranger', deletedAt: null }];
  const d = await driveWorld(w, script({}, { prWait: {} }), undefined);
  assert.deepEqual(folded(d.names), [...PROVED, 'stop-record']);
  assert.match(stopped(d), /^untrusted: stranger/);
  assert.equal(opNamed(d, 'turn-1'), undefined);
});

test('an implement restart whose branch its pull request unlinked guards on the pull request head', async () => {
  const w = mergeAfterRead(restartedWorld());
  // The closing pull request carries the branch, so the fake no longer lists it as a linked branch.
  w.state.item.issue.linkedBranches = [];
  const d = await driveWorld(w, script());
  assert.deepEqual(d.end, completed);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
});

test('a pull request that merges while an implement restart waits on an answer settles the run', async () => {
  const w = restartedWorld();
  let posted = 0;
  addHook(w, 'issue-comment', (s) => {
    // The completion comment, then the question, then the answer: the merge lands after the answer.
    if (++posted < 3) return;
    const pr = s.prs[0];
    if (pr === undefined) return;
    pr.state = 'MERGED';
    pr.mergedAt = '2026-12-13T09:00:00Z';
    s.item.issue.state = 'CLOSED';
    s.item.issue.closedAt = '2026-12-13T09:00:00Z';
    delete s.heads[BRANCH];
  });
  const question: AgentOutcome<unknown> = {
    outcome: 'done',
    value: { kind: 'question', text: 'Which device?' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const d = await driveWorld(
    w,
    script({ 'turn-1': question }, { prWait: {}, ask: { 'ask-1': { choice: 'answer', reason: 'the phone' } } }),
  );
  assert.ok(d.names.includes('guard-2-1'), d.names.join(','));
  assert.deepEqual(d.end, completed);
});

test('an attempt below 2 gives no turn and stops with before-claim', async () => {
  const w = restartedWorld();
  w.input = { ...restartPayload(), attempt: 1 };
  const d = await driveWorld(w, script({}, { prWait: {} }), undefined);
  assert.deepEqual(folded(d.names), [...PROVED, 'stop-record']);
  assert.match(stopped(d), /at least 2/);
});

test('a foreign label makes the run hold outside the pool, and it proves again once the label is gone', async () => {
  const w = restartedWorld();
  w.state.labelEvents[issueKey('o/r', 7)]!.push({
    actor: 'o',
    label: 'blocked',
    action: 'labeled',
    createdAt: '2026-12-13T06:30:00Z',
  });
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'hold-restart-*' }));
  assert.deepEqual(
    folded(first.names).filter((name) => !name.startsWith('restart-labels-')),
    PROVED,
  );
  assert.equal(opNamed(first, 'turn-1'), undefined);
  assert.equal((await readLedger(w.keys, 'run-1'))?.restartLabel, 'foreign');
  w.state.item.issue.labels = [];
  const second = await driveWorld(w, script(), first.journal);
  assert.ok(second.names.includes('restart-proof-nonce-2'), second.names.join(';'));
  assert.ok(second.names.includes('turn-1'));
});

test('a worktree changed during the hold makes the second proof refuse before any turn', async () => {
  const w = restartedWorld('implement', { worktree: '/work/r-7' });
  gitWorktrees(w, HEAD);
  w.state.labelEvents[issueKey('o/r', 7)]!.push({
    actor: 'o',
    label: 'blocked',
    action: 'labeled',
    createdAt: '2026-12-13T06:30:00Z',
  });
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'hold-restart-*' }));
  assert.equal(opNamed(first, 'turn-1'), undefined);
  gitWorktrees(w, 'b'.repeat(40));
  w.state.item.issue.labels = [];
  const second = await driveWorld(w, script({}, { prWait: {} }), first.journal);
  assert.ok(second.names.includes('restart-proof-nonce-2'), second.names.join(';'));
  assert.equal(opNamed(second, 'turn-1'), undefined);
  assert.match(stopped(second), /remote head/);
});

test('a replay immediately before the launch proves again and launches nothing', async () => {
  const w = restartedWorld('implement', { worktree: '/work/r-7' });
  gitWorktrees(w, HEAD);
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'turn-1' }));
  assert.equal(opNamed(first, 'turn-1'), undefined);
  // A commit landed in the worktree while the server was down.
  gitWorktrees(w, 'b'.repeat(40));
  const second = await driveWorld(w, script(), first.journal);
  assert.ok(second.names.includes('restart-proof-nonce-2'), second.names.join(';'));
  assert.equal(opNamed(second, 'turn-1'), undefined);
  assert.match(stopped(second), /remote head/);
});

test('a first-guard hold proves the restart again before it launches', async () => {
  const w = restartedWorld();
  let comments = 0;
  addHook(w, 'issue-comments', (s) => {
    // The proof reads the comments first; the first guard's read is where the owner's change lands.
    if (++comments !== 2) return;
    s.labelEvents[issueKey('o/r', 7)]!.push({
      actor: 'o',
      label: 'blocked',
      action: 'labeled',
      createdAt: '2026-12-13T06:30:00Z',
    });
  });
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'hold-*' }));
  assert.equal(opNamed(first, 'turn-1'), undefined);
  assert.equal((await readLedger(w.keys, 'run-1'))?.restartLabel, 'foreign');
  w.state.item.issue.labels = [];
  // The resumed run proves again and its first guard is named with the new proof, so no old brief is replayed.
  const second = await driveWorld(w, script(), first.journal);
  assert.ok(second.names.includes('restart-proof-nonce-2'), second.names.join(';'));
  assert.ok(second.names.includes('guard-1-1-nonce-2'), second.names.join(';'));
  assert.ok(second.names.includes('turn-1'));
  assert.deepEqual(second.end, completed);
});

test('a restart interrupted after its launch resumes and routes the pending question', async () => {
  const w = restartedWorld();
  const question = {
    outcome: 'done' as const,
    value: { kind: 'question', text: 'Which device?' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const first = await driveWorld(w, script({ 'turn-1': question }, { prWait: {}, until: 'restart-thread-1' }));
  // The record already names the launched thread, so the resumed run knows the thread is its own.
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, 'thread-1');
  const second = await driveWorld(
    w,
    script({ 'turn-1': question }, { prWait: {}, until: 'question-1-record' }),
    first.journal,
  );
  assert.equal(second.end, null);
  assert.ok(second.names.includes('restart-launched'), second.names.join(';'));
  assert.ok(second.names.includes('restart-label'));
  assert.ok(second.names.includes('guard-question-1'), second.names.join(';'));
});

test('a restart interrupted before its thread is recorded resumes and routes the pending question', async () => {
  const w = restartedWorld();
  const question = {
    outcome: 'done' as const,
    value: { kind: 'question', text: 'Which device?' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const first = await driveWorld(w, script({ 'turn-1': question }, { prWait: {}, until: 'restart-launched' }));
  // The interruption is before the record names the thread.
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, undefined);
  // The launched thread exists and its brief names this run, so the resumed run knows it is its own.
  listOwnThread(w);
  const second = await driveWorld(
    w,
    script({ 'turn-1': question }, { prWait: {}, until: 'question-1-record' }),
    first.journal,
  );
  assert.equal(second.end, null);
  assert.ok(second.names.includes('restart-label'), second.names.join(';'));
  assert.ok(second.names.includes('guard-question-1'), second.names.join(';'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, 'thread-1');
});

test('a resumed launch with a changed implement model ends the run with switch-failed', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'restart-launched' }));
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, undefined);
  listOwnThread(w);
  w.state.readme = w.state.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
  const second = await driveWorld(w, script(), first.journal);
  assert.equal(stopped(second), 'the implement model changed since the restart launched its thread');
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'switch-failed');
});

test('a resumed restart keeps the care cut-off of its launch', async () => {
  const w = careWaitWorld('implement');
  const first = await driveWorld(w, script({}, { until: 'restart-launched' }));
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, undefined);
  listOwnThread(w);
  // A writer's comment arrived after the launch, and the clock moved on before the resume.
  w.state.prComments[9] = [
    {
      id: 1,
      user: { login: 'o' },
      created_at: '2026-12-13T08:00:00Z',
      body: 'Please fix',
      html_url: 'https://github.com/o/r/pull/9#issuecomment-1',
    },
  ];
  w.state.permissions.o = 'write';
  w.deps.now = () => new Date('2026-12-13T09:00:00Z');
  const second = await driveWorld(w, script({ 'turn-2': careDone() }, { until: 'care-2' }), first.journal);
  assert.ok(second.names.includes('turn-2'), second.names.join(';'));
  const round = second.journal.get('care-1') as { action: { kind: string; cases: { key: string }[] } };
  assert.equal(round.action.kind, 'turn');
  assert.ok(
    round.action.cases.some((c) => c.key.startsWith('comment/')),
    JSON.stringify(round.action),
  );
});

test('a failed inspection pauses before treating a possibly own thread as taken', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { until: 'restart-launched' }));
  listOwnThread(w, true);
  await assert.rejects(driveWorld(w, script(), first.journal), /thread inspection unavailable/);
  assert.equal((await readRecord(w.keys, 'run-1'))?.outcome, undefined);

  listOwnThread(w);
  const resumed = await driveWorld(w, script(), first.journal);
  assert.deepEqual(resumed.end, completed);
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, 'thread-1');
});

test('a restart retries phase-care when interrupted after intent but before the board write', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { until: 'phase-care' }));
  w.deps.gh = (args, opts) => {
    if (args[0] === 'project' && args[1] === 'item-edit' && args.includes('--single-select-option-id')) {
      throw new Error('interrupted phase write');
    }
    return w.gh(args, opts);
  };
  await assert.rejects(driveWorld(w, script(), first.journal), /interrupted phase write/);
  assert.ok((await readLedger(w.keys, 'run-1'))?.intents.includes('phase-care'));
  assert.equal(w.state.item.fields.runPhase?.name, 'implement');

  w.deps.gh = w.gh;
  const resumed = await driveWorld(w, script(), first.journal);
  assert.equal(w.state.item.fields.runPhase?.name, 'care', stopped(resumed));
  assert.deepEqual(resumed.end, completed);
});

test('a resume after the run wrote phase-care keeps the run’s own progress', async () => {
  const w = careWaitWorld('implement');
  const first = await driveWorld(w, careScript('implement', { until: 'care-1-wait' }));
  assert.equal(w.state.item.fields.runPhase?.name, 'care');
  const second = await driveWorld(
    w,
    careScript('implement', { wait: { 'care-1-wait': null }, until: 'care-2-wait' }),
    first.journal,
  );
  assert.ok(second.names.includes('care-2'), second.names.join(';'));
  assert.equal(second.end, null, JSON.stringify(second.end));
});

test('an owner who re-added the label during the first turn holds before any of steps 12 to 14', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'turn-1' }));
  // The owner removed and re-added the label while the turn ran.
  w.state.labelEvents[issueKey('o/r', 7)] = [
    ...(w.state.labelEvents[issueKey('o/r', 7)] ?? []),
    { actor: 'o', label: 'blocked', action: 'unlabeled', createdAt: '2026-12-13T06:20:00Z' },
    { actor: 'o', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T06:30:00Z' },
  ];
  const d = await driveWorld(w, script({}, { prWait: {}, until: 'hold-restart-*' }), first.journal);
  // The resumed run proves again, sees the owner's change and holds before it launches anything.
  assert.ok(!has(d, 'restart-thread'));
  assert.equal(w.state.item.fields.runThread, null);
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  assert.equal((await readLedger(w.keys, 'run-1'))?.restartLabel, 'foreign');
});

test('the guard of step 12 holds when the owner changes the label after the first guard', async () => {
  const w = restartedWorld();
  let comments = 0;
  addHook(w, 'issue-comments', (s) => {
    // The proof reads the comments once and the first guard once; step 12's guard is the third read.
    if (++comments !== 3) return;
    s.labelEvents[issueKey('o/r', 7)]!.push({
      actor: 'o',
      label: 'blocked',
      action: 'labeled',
      createdAt: '2026-12-13T06:30:00Z',
    });
  });
  const d = await driveWorld(w, script({}, { prWait: {}, until: 'hold-restart-guard-*' }));
  assert.ok(has(d, 'restart-guard-1'), d.names.join(';'));
  assert.ok(!has(d, 'restart-thread'));
  assert.equal(w.state.item.fields.runThread, null);
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  assert.equal((await readLedger(w.keys, 'run-1'))?.restartLabel, 'foreign');
});

for (const [step, guardName, change] of [
  ['12', 'restart-thread', (w: RunWorld) => (w.state.item.issue.assignees = [])],
  ['13', 'restart-comment', (w: RunWorld) => (w.state.item.issue.assignees = [])],
  [
    '14',
    'restart-label',
    // Step 14's own label read is where the owner's change lands, after the proof saw the label as the restart's.
    (w: RunWorld) =>
      addHook(w, 'issue-labels', (s) =>
        s.labelEvents[issueKey('o/r', 7)]!.push({
          actor: 'o',
          label: 'blocked',
          action: 'unlabeled',
          createdAt: '2026-12-13T06:30:00Z',
        }),
      ),
  ],
] as const) {
  test(`step ${step}'s guard refuses the write after a competing change`, async () => {
    const w = restartedWorld();
    const first = await driveWorld(w, script({}, { prWait: {}, until: guardName }));
    const written = w.gh.writes().length;
    change(w);
    const d = await driveWorld(w, script(), first.journal);
    const after = w.gh.writes().slice(written);
    if (step === '12') {
      assert.equal(w.state.item.fields.runThread, null);
      assert.ok(!has(d, 'restart-comment') && !has(d, 'restart-label'));
    }
    if (step === '13') {
      assert.ok(!after.some((line) => line.includes('Run restart complete.')));
      assert.ok(!has(d, 'restart-label'));
    }
    if (step === '14') {
      assert.deepEqual(w.state.item.issue.labels, ['blocked']);
      assert.equal((await readRecord(w.keys, 'run-1'))?.labelDecision, 'kept');
    }
  });
}

test('a server stop between the completion comment and the label removal does not hold, and it removes the label', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'restart-label' }));
  assert.ok(first.names.includes('restart-comment'));
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  const d = await driveWorld(w, script(), first.journal);
  assert.ok(!d.names.some((name) => name.startsWith('hold-restart-guard-')), d.names.join(';'));
  assert.ok(d.names.includes('restart-label'));
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.deepEqual(d.end, completed);
});

test('an owner stop comment newer than the restart comment keeps the label, and the next guard holds', async () => {
  const w = restartedWorld();
  w.state.issueComments[issueKey('o/r', 7)]!.push({
    id: 556,
    author: 'agent-bot',
    body: 'Run stopped by the conductor.\nNo thread.',
    createdAt: '2026-12-13T06:30:00Z',
  });
  const waiting = {
    outcome: 'done' as const,
    value: { kind: 'waiting', for: 'the owner' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const d = await driveWorld(
    w,
    script({ 'turn-1': waiting }, { prWait: {}, wait: { 'wait-1-1': { go: true } }, until: 'hold-2-1' }),
  );
  assert.ok(d.names.includes('restart-label'));
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  const record = await readRecord(w.keys, 'run-1');
  assert.equal(record?.labelDecision, 'kept');
  assert.ok(d.names.includes('guard-2-1'));
  assert.equal((d.journal.get('guard-2-1') as { kind: string }).kind, 'hold');
});

test('a foreign label the owner already removed is kept by step 14 and recorded as kept', async () => {
  const w = restartedWorld();
  w.state.labelEvents[issueKey('o/r', 7)]!.push({
    actor: 'o',
    label: 'blocked',
    action: 'unlabeled',
    createdAt: '2026-12-13T06:30:00Z',
  });
  w.state.item.issue.labels = [];
  const d = await driveWorld(w, script());
  assert.ok(d.names.includes('restart-label'));
  const record = await readRecord(w.keys, 'run-1');
  assert.equal(record?.labelDecision, 'kept');
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('step 14 keeps a present label the ledger recorded as foreign, though the events now read clean', async () => {
  const w = restartedWorld();
  // The proof and the guards see no label, so nothing holds; the ledger still says the label is another account's.
  w.state.item.issue.labels = [];
  w.keys.values.set(ledgerKey('run-1'), { ...emptyLedger(), restartLabel: 'foreign' });
  let reads = 0;
  addHook(w, 'issue-labels', (s) => {
    // After step 13's completion comment, step 14's guard reads the labels and then step 14 decides.
    const posted = (s.issueComments[issueKey('o/r', 7)] ?? []).some((c) => c.body.startsWith('Run restart complete.'));
    if (!posted || ++reads !== 2) return;
    s.item.issue.labels = ['blocked'];
  });
  const before = w.gh.writes().length;
  const d = await driveWorld(w, script());
  assert.ok(d.names.includes('restart-label'));
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  assert.equal((await readRecord(w.keys, 'run-1'))?.labelDecision, 'kept');
  const writes = w.gh.writes().slice(before);
  assert.ok(!writes.some((line) => line.includes('--remove-label')), writes.join(';'));
});

test('the record keeps the ledger decision before restartLabel is cleared', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'check-1' }));
  const ledger = await readLedger(w.keys, 'run-1');
  assert.equal(ledger?.labelDecision, 'removed');
  assert.equal(ledger?.restartLabel, undefined);
  assert.ok(first.names.includes('restart-label'));
});

test("a takeover recorded before a restart's restart-guard-1 gives no write", async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script({}, { prWait: {}, until: 'restart-guard-1' }));
  assert.ok(first.names.includes('restart-thread-1'));
  w.state.issueComments[issueKey('o/r', 7)]!.push({
    id: 556,
    author: 'agent-bot',
    body: `Taken over by the owner.\nAttempt: ${ATTEMPT}.\nRun: run-1.`,
    createdAt: COMMENT_AT,
  });
  await patchRecord(w.keys, 'run-1', { takeover: true });
  const writes = w.gh.writes();
  const d = await driveWorld(w, script(), first.journal);
  assert.ok(d.names.includes('guard-1-1-nonce-2'), d.names.join(';'));
  assert.ok(d.names.includes('restart-guard-1'), d.names.join(';'));
  assert.ok(!d.names.includes('restart-thread'), d.names.join(';'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'takeover');
  assert.deepEqual(w.gh.writes(), writes);
  assert.equal(w.state.item.fields.runThread, null);
});

test("a launched restart's first guard counts ownerCancel and another takeover comment", async () => {
  const cancelled = restartedWorld();
  const first = await driveWorld(cancelled, script({}, { prWait: {}, until: 'restart-thread-1' }));
  await patchRecord(cancelled.keys, 'run-1', { ownerCancel: true });
  const d = await driveWorld(cancelled, script(), first.journal);
  assert.ok(d.names.includes('guard-1-1-nonce-2'), d.names.join(';'));
  assert.ok(!d.names.includes('turn-1'), d.names.join(';'));
  assert.equal((await readRecord(cancelled.keys, 'run-1'))?.stopCode, 'takeover');

  const commented = restartedWorld();
  const firstComment = await driveWorld(commented, script({}, { prWait: {}, until: 'restart-thread-1' }));
  commented.state.issueComments[issueKey('o/r', 7)]!.push({
    id: 557,
    author: 'agent-bot',
    body: `Taken over by the owner.\nAttempt: ${ATTEMPT}.\nRun: other-run.`,
    createdAt: COMMENT_AT,
  });
  await patchRecord(commented.keys, 'run-1', { takeover: true });
  const d2 = await driveWorld(commented, script(), firstComment.journal);
  assert.ok(d2.names.includes('guard-1-1-nonce-2'), d2.names.join(';'));
  assert.ok(!d2.names.includes('turn-1'), d2.names.join(';'));
  assert.equal((await readRecord(commented.keys, 'run-1'))?.stopCode, 'takeover');
});

const QUESTION_TAKEOVER = {
  outcome: 'done' as const,
  value: { kind: 'question', text: 'Which device?' },
  thread: { id: 'thread-1' },
  threadId: 'thread-1',
};
const TAKEOVER_AGENTS = { 'turn-1': QUESTION_TAKEOVER, 'turn-2': implementDone(PR_URL) };
const TAKEOVER_MORE = { prWait: {}, ask: { 'ask-1': { choice: 'take over' } } };

test('a restarted run interrupted after takeover-record replays its record-only turn, posts one takeover comment and ends with takeover', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script(TAKEOVER_AGENTS, { ...TAKEOVER_MORE, until: 'takeover-comment' }));
  assert.ok(first.names.includes('takeover-record'), first.names.join(';'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.takeover, true);
  assert.equal(takeoverCount(w), 0);
  const d = await driveWorld(w, script(TAKEOVER_AGENTS, TAKEOVER_MORE), first.journal);
  assert.ok(d.names.includes('takeover-record'), d.names.join(';'));
  assert.ok(d.names.includes('takeover-comment'), d.names.join(';'));
  assert.ok(d.names.includes('question-1-release'), d.names.join(';'));
  assert.ok(d.names.includes('guard-2-1'), d.names.join(';'));
  assert.ok(d.names.includes('turn-2'), d.names.join(';'));
  assert.ok(!d.names.some((n) => n.startsWith('hold')), d.names.join(';'));
  assert.equal(takeoverCount(w), 1);
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'takeover');
  assert.equal(stopped(d), 'taken over by the owner');
});

test('a restarted run interrupted before guard-2-1 after its accepted takeover still gives its record-only turn and never holds', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script(TAKEOVER_AGENTS, { ...TAKEOVER_MORE, until: 'guard-2-1' }));
  assert.ok(first.names.includes('takeover-comment'), first.names.join(';'));
  assert.equal(takeoverCount(w), 1);
  const d = await driveWorld(w, script(TAKEOVER_AGENTS, TAKEOVER_MORE), first.journal);
  assert.ok(d.names.includes('guard-2-1'), d.names.join(';'));
  assert.ok(d.names.includes('turn-2'), d.names.join(';'));
  assert.ok(!d.names.some((n) => n.startsWith('hold')), d.names.join(';'));
  assert.equal(takeoverCount(w), 1);
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'takeover');
  assert.equal(stopped(d), 'taken over by the owner');
});

test('a restarted run interrupted before takeover-record after the take-over answer still records takeover and ends with takeover', async () => {
  const w = restartedWorld();
  const first = await driveWorld(w, script(TAKEOVER_AGENTS, { ...TAKEOVER_MORE, until: 'takeover-record' }));
  assert.ok(!first.names.includes('takeover-record'), first.names.join(';'));
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  assert.equal(takeoverCount(w), 0);
  const d = await driveWorld(w, script(TAKEOVER_AGENTS, TAKEOVER_MORE), first.journal);
  assert.ok(d.names.includes('takeover-record'), d.names.join(';'));
  assert.ok(d.names.includes('takeover-comment'), d.names.join(';'));
  assert.ok(d.names.includes('question-1-release'), d.names.join(';'));
  assert.ok(d.names.includes('guard-2-1'), d.names.join(';'));
  assert.ok(d.names.includes('turn-2'), d.names.join(';'));
  assert.ok(!d.names.some((n) => n.startsWith('hold')), d.names.join(';'));
  assert.equal(takeoverCount(w), 1);
  assert.equal((await readRecord(w.keys, 'run-1'))?.takeover, true);
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'takeover');
  assert.equal(stopped(d), 'taken over by the owner');
});

/** A restarted world whose pull request stays open and waits in care with the reviewer already asked. */
function careWaitWorld(resume: RestartInput['resume'], over: Partial<RestartInput> = {}): RunWorld {
  const w = restartedWorld(resume, over);
  w.state.hooks = undefined;
  const pr = w.state.prs[0]!;
  pr.reviewRequests = [{ login: 'owner' }];
  return w;
}

/** The first turn's `done` and the later turns of a restart driven into care. */
function careScript(resume: RestartInput['resume'], more: Partial<Script> = {}): Script {
  if (resume === 'plan') {
    return script(
      { 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL), ...more.agent },
      more,
    );
  }
  return script(more.agent ?? {}, more);
}

/** The pull request merged and the issue closed by it. */
function mergeRestarted(w: RunWorld): void {
  const pr = w.state.prs[0]!;
  pr.state = 'MERGED';
  pr.mergedAt = '2026-12-13T09:00:00Z';
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.closedAt = '2026-12-13T09:00:00Z';
}

for (const resume of ['plan', 'implement', 'care'] as const) {
  test(`Merge of a restarted run in ${resume} settles completed`, async () => {
    const w = careWaitWorld(resume);
    if (resume === 'plan') w.thread.switch = 1;
    const first = await driveWorld(w, careScript(resume, { until: 'care-1-wait' }));
    assert.ok(first.names.includes('care-1'), first.names.join(';'));
    mergeRestarted(w);
    const second = await driveWorld(w, { agent: {} }, first.journal);
    assert.deepEqual(second.end, {
      outcome: 'completed',
      issueState: 'CLOSED',
      pullRequest: PR_URL,
    });
  });
}

for (const resume of ['implement', 'care'] as const) {
  test(`a restart in ${resume} whose model changes during a care wait goes on when replayed`, async () => {
    const w = careWaitWorld(resume);
    const first = await driveWorld(w, careScript(resume, { until: 'care-1-wait' }));
    assert.ok(first.names.includes('care-1'), first.names.join(';'));
    assert.equal((await readRecord(w.keys, 'run-1'))?.modelSettled, true);
    w.state.readme = w.state.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
    const second = await driveWorld(
      w,
      careScript(resume, { wait: { 'care-1-wait': null }, until: 'care-2-wait' }),
      first.journal,
    );
    assert.equal(second.end, null, JSON.stringify(second.end));
    assert.ok(second.names.includes('care-2'), second.names.join(';'));
    assert.ok(!second.names.includes('stop-record'), second.names.join(';'));
  });

  test(`a model change before the apply turn returns still ends a ${resume} restart with switch-failed`, async () => {
    const w = restartedWorld(resume);
    addHook(w, 'readme-node', (s) => {
      s.readme = s.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
    });
    const d = await driveWorld(w, careScript(resume), undefined);
    assert.deepEqual(folded(d.names), [...PROVED, 'guard-1-1', 'stop-record']);
    assert.equal(stopped(d), 'the implement model changed since the restart launched its thread');
  });
}

test('a restarted run that waits in care restores the care mark when the hold is gone', async () => {
  const w = careWaitWorld('implement');
  const first = await driveWorld(w, careScript('implement', { until: 'care-1-wait' }));
  const careMark = (await readRecord(w.keys, 'run-1'))?.waiting;
  assert.equal((careMark as { kind?: string })?.kind, 'care');
  w.state.item.issue.labels = ['blocked'];
  const hold = await driveWorld(w, careScript('implement', { until: 'hold-1-1' }), first.journal);
  assert.equal(hold.end, null);
  // The engine marks the hold wait with the care mark as its before; the fake driver does not run mark steps.
  await patchRecord(w.keys, 'run-1', {
    waiting: { kind: 'hold', wait: 'hold-1-1', before: careMark },
  });
  w.state.item.issue.labels = [];
  const second = await driveWorld(w, careScript('implement', { until: 'care-1-wait' }), hold.journal);
  assert.equal(second.end, null);
  const mark = (await readRecord(w.keys, 'run-1'))?.waiting;
  assert.equal((mark as { kind?: string; pr?: number })?.kind, 'care');
  assert.equal((mark as { pr?: number })?.pr, 9);
});

// ---- item runs in a restart (tasks.md 4.4) ----

/** A restart run of attempt 2 for a planning item or a plan item, in Run phase plan and on the item branch. */
function restartedItemWorld(kind: 'planning' | 'close' | 'outline' = 'planning'): RunWorld {
  const w = runWorld();
  const { state } = w;
  const thread: ShownThread = w.thread;
  thread.title = `o/r#7 attempt ${ATTEMPT}`;
  thread.branch = ITEM_BRANCH;
  thread.model = 'claude-opus-5-5';
  if (kind === 'planning') state.item.fields.phase = { name: 'Planning' };
  else if (kind === 'outline') state.item.fields.phase = { name: 'Outline' };
  else state.item.issue.body = '<!-- plan: o/rfc -->\nPlan.';
  state.item.fields.status = { name: 'In progress', updatedAt: '2026-12-13T05:00:00Z' };
  state.item.fields.attempt = { number: ATTEMPT };
  state.item.fields.runPhase = { name: 'plan' };
  state.item.fields.runThread = null;
  state.item.issue.assignees = ['agent-bot'];
  state.item.issue.labels = ['blocked'];
  state.item.issue.linkedBranches = [ITEM_BRANCH];
  state.heads[ITEM_BRANCH] = HEAD;
  state.now = '2026-12-13T08:00:00Z';
  state.issueComments[issueKey('o/r', 7)] = [
    { id: RESTART_ID, author: 'agent-bot', body: RESTART_COMMENT, createdAt: COMMENT_AT },
  ];
  state.labelEvents[issueKey('o/r', 7)] = [
    { actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T05:59:00Z' },
  ];
  w.input = restartPayload({ resume: 'plan', branch: ITEM_BRANCH });
  const run: RunInfo = {
    id: 'run-1',
    key: restartKey('o/r', 7, ATTEMPT, RESTART_ID, 1),
    title: `o/r#7 attempt ${ATTEMPT}`,
    status: 'running',
    tags: [],
    startedAt: COMMENT_AT,
  };
  w.runs.push(run);
  return w;
}

/** The first turn closes the issue and sets Status Done just before the Run thread write's guard reads it. */
function itemClosesInTurn(w: RunWorld, reason = 'COMPLETED'): RunWorld {
  return addHook(w, 'reread', (s) => {
    if (!w.t3.calls.some((call) => call.startsWith('thread show'))) return;
    if (s.item.issue.state === 'CLOSED') return;
    s.item.issue.state = 'CLOSED';
    s.item.issue.stateReason = reason;
    s.item.issue.closedAt = '2026-12-13T07:00:01Z';
    s.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T07:00:01Z' };
  });
}

test('Restarted planning item: the planning instruction with its restart paragraph, on the plan model, no switch', async () => {
  const w = restartedItemWorld('planning');
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() }, until: 'item-check-1' });

  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.equal(turn.kind, 'task');
  assert.equal(turn.model?.model, 'claude-opus-5-5');
  assert.ok(turn.brief.startsWith('/rfc-breakdown within /task-run'), turn.brief.slice(0, 80));
  assert.ok(turn.brief.includes("This is attempt 2; the worktree's tasks folder"), 'no restart paragraph');
  assert.ok(turn.brief.includes('{"kind":"done","phase":"item"}'));
  assert.ok(!d.names.some((name) => name.startsWith('switch-') || name.startsWith('phase-') || name === 'check-1'));
  assert.equal(
    d.ops.some((op) => op.op === 'agent' && op.kind === 'switch'),
    false,
  );
  assert.ok(d.names.includes('restart-label'), d.names.join(';'));
});

test('Restarted outline item: the outline instruction with its restart paragraph, on the plan model, no switch', async () => {
  const w = itemClosesInTurn(restartedItemWorld('outline'), 'NOT_PLANNED');
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });

  const turn = opNamed(d, 'turn-1');
  assert.ok(turn?.op === 'agent');
  assert.equal(turn.model?.model, 'claude-opus-5-5');
  assert.ok(turn.brief.startsWith('/task-publishing within /task-run: run the outline item'), turn.brief.slice(0, 80));
  assert.ok(
    turn.brief.includes("This is attempt 2; the tracker holds the earlier attempts' work."),
    'no restart paragraph',
  );
  assert.equal(
    d.ops.some((op) => op.op === 'agent' && op.kind === 'switch'),
    false,
  );
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
});

test('Item run in implement: the restart proof refuses before any turn or write', async () => {
  const w = restartedItemWorld('close');
  w.state.item.fields.runPhase = { name: 'implement' };
  w.input = restartPayload({ resume: 'implement', branch: ITEM_BRANCH });

  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });

  assert.equal(stopped(d), 'an item run resumes only in plan, not implement');
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'before-claim');
  assert.equal(opNamed(d, 'turn-1'), undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('Restarted item run closes its issue in its first turn', async () => {
  const w = itemClosesInTurn(restartedItemWorld('planning'));
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });

  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
  for (const name of ['restart-thread', 'restart-comment', 'restart-label', 'item-check-1']) {
    assert.ok(d.names.includes(name), d.names.join(';'));
  }
  assert.deepEqual(w.state.item.fields.runThread, { text: 'thread-1' });
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('Restarted item run interrupted after its first turn resumes to steps 12 to 14 and the item check', async () => {
  const w = restartedItemWorld('planning');
  const first = await driveWorld(w, { agent: { 'turn-1': itemDone() }, until: 'restart-guard-1' });
  assert.ok(first.names.includes('turn-1'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, 'thread-1');
  // The first turn closed the issue and Status Done before the interruption.
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.stateReason = 'COMPLETED';
  w.state.item.issue.closedAt = '2026-12-13T07:00:01Z';
  w.state.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T07:00:01Z' };

  const second = await driveWorld(w, { agent: { 'turn-1': itemDone() } }, first.journal);

  assert.deepEqual(second.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
  for (const name of ['restart-thread', 'restart-comment', 'restart-label', 'item-check-1']) {
    assert.ok(second.names.includes(name), second.names.join(';'));
  }
  assert.deepEqual(w.state.item.fields.runThread, { text: 'thread-1' });
});

test('Restarted item run whose issue is already closed at the proof stops with before-claim', async () => {
  const w = restartedItemWorld('planning');
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.closedAt = '2026-12-13T07:00:01Z';
  w.state.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T07:00:01Z' };
  // A foreign blocked event must not turn the proof's refusal into a hold.
  w.state.labelEvents[issueKey('o/r', 7)] = [
    { actor: 'o', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T06:30:00Z' },
  ];

  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });

  assert.equal(stopped(d), 'issue is closed');
  const record = await readRecord(w.keys, 'run-1');
  assert.equal(record?.stopCode, 'before-claim');
  assert.equal(record?.facts, undefined);
  assert.equal(opNamed(d, 'turn-1'), undefined);
  assert.equal(
    d.names.some((name) => name.startsWith('hold-restart-')),
    false,
  );
  assert.deepEqual(w.gh.writes(), []);
});

test('Restarted item run closed between the proof and the first guard ends with guard', async () => {
  const w = restartedItemWorld('planning');
  let reads = 0;
  addHook(w, 'reread', (s) => {
    reads += 1;
    if (reads !== 2) return;
    s.item.issue.state = 'CLOSED';
    s.item.issue.closedAt = '2026-12-13T07:00:01Z';
    s.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T07:00:01Z' };
  });

  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });

  assert.equal(stopped(d), 'issue is closed');
  assert.equal((await readRecord(w.keys, 'run-1'))?.stopCode, 'guard');
  assert.equal(opNamed(d, 'turn-1'), undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('Restarted item run interrupted before restart-launched replays with ownThread and finishes', async () => {
  const w = restartedItemWorld('planning');
  const first = await driveWorld(w, { agent: { 'turn-1': itemDone() }, until: 'restart-launched' });
  assert.ok(first.names.includes('turn-1'));
  assert.equal((await readRecord(w.keys, 'run-1'))?.threadId, undefined);
  // The first turn closed the issue and Status Done before the interruption.
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.stateReason = 'COMPLETED';
  w.state.item.issue.closedAt = '2026-12-13T07:00:01Z';
  w.state.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T07:00:01Z' };
  w.deps.t3 = fakeCaller([
    [/^thread list/, { stdout: JSON.stringify([{ threadId: 'thread-1', title: `o/r#7 attempt ${ATTEMPT}` }]) }],
    [
      /^thread show/,
      {
        stdout: JSON.stringify({
          thread: {
            threadId: 'thread-1',
            title: `o/r#7 attempt ${ATTEMPT}`,
            branch: ITEM_BRANCH,
            archived: false,
            settled: false,
            status: 'idle',
            worktreePath: null,
            projectId: 'project-1',
            providerInstanceId: 'claudeAgent',
            model: 'claude-opus-5-5',
            activeRunId: null,
            lastActivityAt: null,
            newestTurn: null,
            pendingRequestCount: 0,
            pendingBackgroundTasks: [],
          },
          messages: [{ role: 'user', text: 'Planning\nRun: run-1\nLaunch key: o/r#7 attempt 2' }],
        }),
      },
    ],
  ]);

  const second = await driveWorld(w, { agent: { 'turn-1': itemDone() } }, first.journal);

  assert.deepEqual(second.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
  for (const name of ['restart-launched', 'restart-thread', 'restart-comment', 'restart-label', 'item-check-1']) {
    assert.ok(second.names.includes(name), second.names.join(';'));
  }
  assert.deepEqual(w.state.item.fields.runThread, { text: 'thread-1' });
});

test('a restarted close run that edited its body and asked passes the guards, also replayed after its ask', async () => {
  const w = restartedItemWorld('close');
  let edited = false;
  addHook(w, 'reread', (s) => {
    if (edited || !w.t3.calls.some((call) => call.startsWith('thread show'))) return;
    edited = true;
    s.item.issue.body = '<!-- plan: o/rfc -->\nPlan.\n\nClosing entry.';
    s.item.issue.edits = [
      { id: 'E2', editor: 'agent-bot', deletedAt: null },
      { id: 'E1', editor: 'o', deletedAt: null },
    ];
  });
  addHook(w, 'issue-view', (s) => {
    s.item.issue.state = 'CLOSED';
    s.item.issue.stateReason = 'COMPLETED';
    s.item.issue.closedAt = '2026-12-13T07:00:01Z';
  });
  const question: AgentOutcome<unknown> = {
    outcome: 'done',
    value: { kind: 'question', text: 'Is this closing entry right?' },
    thread: { id: 'thread-1' },
    threadId: 'thread-1',
  };
  const answer = { choice: 'answer' as const, reason: 'Yes.', answeredBy: 'o' };
  const first = await driveWorld(w, {
    agent: { 'turn-1': question },
    ask: { 'ask-1': answer },
    until: 'ask-1',
  });
  assert.equal(first.end, null);
  assert.equal(edited, true);
  for (const name of ['restart-label', 'guard-question-1', 'question-1-record']) {
    assert.ok(first.names.includes(name), first.names.join(';'));
  }

  const second = await driveWorld(
    w,
    { agent: { 'turn-1': question, 'turn-2': itemDone() }, ask: { 'ask-1': answer } },
    first.journal,
  );

  assert.deepEqual(second.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
  for (const name of ['guard-2-1', 'turn-2', 'item-check-2']) {
    assert.ok(second.names.includes(name), second.names.join(';'));
  }
});
