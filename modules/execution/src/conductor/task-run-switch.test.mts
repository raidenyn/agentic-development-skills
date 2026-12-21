import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakePr } from '../../../../tests/support/conductor/fake-github.mts';
import {
  BRANCH,
  careWorld,
  CLOCK,
  type Driven,
  driveWorld,
  HEAD,
  implementDone,
  planDone,
  RUN_ID,
  runWorld,
  type RunWorld,
  type Script,
  switchOk,
  switchWorld,
} from '../../../../tests/support/conductor/fake-driver.mts';
import { markSent, patchRecord, readRecord } from './lib/run-record.mts';
import type { AgentOutcome, Op } from './lib/conductor.types.mts';

const CLAIM = [
  'record',
  'look',
  'claim-facts',
  'claim-assign',
  'claim-status',
  'claim-attempt',
  'claim-phase',
  'claim-branch',
];
const PLAN = [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'check-1'];
const SWITCHED = [...PLAN, 'guard-switch-1', 'switch-1', 'confirm-1', 'phase-implement'];
const APPLIED = [...SWITCHED, 'guard-2-1', 'turn-2'];
const PR_URL = 'https://github.com/o/r/pull/9';
const MERGED_AT = '2026-12-13T08:00:00Z';
const IMPLEMENT_HIGH = 'model.implement: claudeAgent/claude-opus-5-5#high';
const IMPLEMENT_MEDIUM = 'model.implement: claudeAgent/claude-opus-5-5#medium';
/** The five claim writes and the Run thread write. */
const WRITES_AT_RUN_THREAD = 6;

/** The plan turn, `switch-1` confirmed and the apply turn's `done`, stopping before `check-2`; `more` overrides. */
function script(agents: Record<string, AgentOutcome<unknown>> = {}, until: string | undefined = 'check-2'): Script {
  return {
    agent: { 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL), ...agents },
    until,
  };
}
const halfDone = (detail = ''): AgentOutcome<unknown> => switchOk('high', { sent: false, ended: false, detail });
const opNamed = (d: Driven, name: string): Op | undefined => d.ops.find((o) => 'name' in o && o.name === name);
const stopped = (d: Driven): string => (d.end?.outcome === 'stopped' ? d.end.reason : `not stopped: ${d.end?.outcome}`);
const count = (d: Driven, name: string): number => d.names.filter((n) => n === name).length;

/** Adds hook `name` to the world, after the ones it has. */
function hook(w: RunWorld, name: string, run: (s: RunWorld['state']) => void): RunWorld {
  w.state.hooks = { ...w.state.hooks, [name]: run };
  return w;
}
const implementing = (s: RunWorld['state']): boolean => s.item.fields.runPhase?.name === 'implement';
function mergedPr(): FakePr {
  return {
    number: 9,
    state: 'MERGED',
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    body: '',
    url: PR_URL,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: MERGED_AT,
    closes: true,
    headRefOid: HEAD,
  };
}
/** The pull request merged with the reported head and the issue closed by it. */
function mergeIt(s: RunWorld['state']): void {
  if (s.prs.length === 0) s.prs.push(mergedPr());
  s.item.issue.state = 'CLOSED';
  s.item.issue.closedAt = MERGED_AT;
}
/** The idle looks and sleeps of attempt `k` from 1 to `n`. */
function idleLooks(k: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => [`idle-${k}-${i + 1}`, `idle-sleep-${k}-${i + 1}`]).flat();
}

test('a passing plan switches the model, writes phase-implement and gives the apply turn in the same thread', async () => {
  const d = await driveWorld(switchWorld(), script());
  assert.deepEqual(d.names, APPLIED);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.deepEqual(t2.thread, planDone().thread);
  assert.equal(t2.kind, 'task');
  assert.equal(t2.timeout, '12 hours');
  assert.ok(t2.brief.includes(`Head: ${HEAD}`));
  assert.ok(t2.brief.includes('Change folder: openspec/changes/greet/'));
});

test('the switcher runs on the switch model in the project root with a 45 minute bound', async () => {
  const d = await driveWorld(switchWorld(), script());
  const sw = opNamed(d, 'switch-1');
  assert.ok(sw?.op === 'agent');
  assert.equal(sw.kind, 'switch');
  assert.equal(sw.timeout, '45 minutes');
  assert.equal(sw.project, '/work/r');
  assert.deepEqual(sw.workspace, { type: 'root' });
  assert.equal(sw.title, 'o/r#7 attempt 1 switch 1');
  assert.deepEqual(sw.model, {
    instanceId: 'claudeAgent',
    model: 'claude-haiku-5-5',
    options: [{ id: 'effort', value: 'low' }],
  });
  assert.equal(sw.thread, undefined);
  assert.ok(sw.brief.includes(`Switch: run-1 switch 1`));
});

test('an apply guard that fails stops with its reason and gives no turn', async () => {
  const w = hook(switchWorld(), 'reread', (s) => {
    if (implementing(s)) s.item.issue.assignees = [];
  });
  const d = await driveWorld(w, script({}, undefined));
  assert.deepEqual(d.names, [...SWITCHED, 'guard-2-1', 'stop-record']);
  assert.equal(stopped(d), 'assignees is [], expected ["agent-bot"]');
});

test('an apply guard that finds the pull request merged with the reported head settles the run', async () => {
  const w = hook(switchWorld(), 'reread', (s) => {
    if (implementing(s)) mergeIt(s);
  });
  const d = await driveWorld(w, script({}, undefined));
  assert.deepEqual(d.names, [...SWITCHED, 'guard-2-1', 'settled-2']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: PR_URL });
});

test('a half-done switch is tried again, and no apply comes before a confirmation', async () => {
  const d = await driveWorld(switchWorld(2), script({ 'switch-1': halfDone(), 'switch-2': switchOk() }));
  assert.deepEqual(d.names, [
    ...PLAN,
    'guard-switch-1',
    'switch-1',
    'guard-switch-2',
    'switch-2',
    'confirm-2',
    'phase-implement',
    'guard-2-1',
    'turn-2',
  ]);
});

test('a switch whose turn did not end waits for the thread to go idle, then confirms', async () => {
  const w = switchWorld();
  w.thread.busyLooks = 1;
  const d = await driveWorld(w, script({ 'switch-1': switchOk('high', { ended: false }) }));
  assert.deepEqual(d.names, [
    ...PLAN,
    'guard-switch-1',
    'switch-1',
    'idle-1-1',
    'idle-sleep-1-1',
    'idle-1-2',
    'confirm-1',
    'phase-implement',
    'guard-2-1',
    'turn-2',
  ]);
  const sleep = opNamed(d, 'idle-sleep-1-1');
  assert.deepEqual(sleep, { op: 'sleep', name: 'idle-sleep-1-1', duration: '1 minute' });
});

test('a thread that never goes idle fails the attempt after thirty looks', async () => {
  const w = switchWorld(2);
  w.thread.busyLooks = 30;
  const d = await driveWorld(w, script({ 'switch-1': switchOk('high', { ended: false }), 'switch-2': switchOk() }));
  assert.deepEqual(d.names, [
    ...PLAN,
    'guard-switch-1',
    'switch-1',
    ...idleLooks(1, 30),
    'guard-switch-2',
    'switch-2',
    'confirm-2',
    'phase-implement',
    'guard-2-1',
    'turn-2',
  ]);
});

const FAILING = [...PLAN, 'guard-switch-1', 'switch-1', 'guard-switch-2', 'switch-2', 'guard-switch-3', 'switch-3'];
for (const [detail, reason] of [
  ['the configure call was refused', 'the switch did not succeed: the configure call was refused'],
  ['', 'the switch did not succeed: no detail'],
] as const) {
  test(`three failed switches stop the run: ${reason}`, async () => {
    const agents = { 'switch-1': halfDone('first'), 'switch-2': halfDone('second'), 'switch-3': halfDone(detail) };
    const d = await driveWorld(switchWorld(), script(agents, undefined));
    assert.deepEqual(d.names, [...FAILING, 'stop-record']);
    assert.equal(stopped(d), reason);
  });
}

test('a switcher detail over 500 characters is cut to 500 in the stop reason', async () => {
  const long = 'd'.repeat(600);
  const agents = { 'switch-1': halfDone(long), 'switch-2': halfDone(long), 'switch-3': halfDone(long) };
  const d = await driveWorld(switchWorld(), script(agents, undefined));
  assert.deepEqual(d.names, [...FAILING, 'stop-record']);
  assert.equal(stopped(d), `the switch did not succeed: ${'d'.repeat(500)}`);
});

test('no switch model stops at the first switch guard before any switcher', async () => {
  const w = hook(switchWorld(), 'readme-node', (s) => {
    if (s.item.fields.runThread !== null)
      s.readme = s.readme.replace('model.switch: claudeAgent/claude-haiku-5-5#low\n', '');
  });
  const d = await driveWorld(w, script({}, undefined));
  assert.deepEqual(d.names, [...PLAN, 'guard-switch-1', 'stop-record']);
  assert.match(stopped(d), /^switch model: /);
});

/** Once phase-implement is written, the implement effort is `medium` and the thread answers switch 2. */
function editEffort(w: RunWorld): RunWorld {
  return hook(w, 'readme-node', (s) => {
    if (!implementing(s)) return;
    s.readme = s.readme.replace(IMPLEMENT_HIGH, IMPLEMENT_MEDIUM);
    w.thread.switch = 2;
  });
}

test('an implement effort edited after the confirmation switches again before the apply turn', async () => {
  const w = editEffort(switchWorld());
  const d = await driveWorld(w, script({ 'switch-2': switchOk('medium') }));
  assert.deepEqual(d.names, [
    ...SWITCHED,
    'guard-2-1',
    'guard-switch-2',
    'switch-2',
    'confirm-2',
    'guard-2-2',
    'turn-2',
  ]);
  assert.equal(count(d, 'phase-implement'), 1);
  const cutoffAt = (name: string) => d.journal.get(name) as { kind: string; cutoff: string | null };
  assert.deepEqual([cutoffAt('guard-2-1').kind, cutoffAt('guard-2-1').cutoff], ['reswitch', CLOCK]);
  assert.deepEqual([cutoffAt('guard-2-2').kind, cutoffAt('guard-2-2').cutoff], ['turn', null]);
});

test('a merge between a reswitch and the next switch guard settles the run before any switcher', async () => {
  const w = editEffort(switchWorld());
  const first = await driveWorld(w, script({}, 'guard-switch-2'));
  assert.deepEqual(first.names, [...SWITCHED, 'guard-2-1']);
  mergeIt(w.state);
  const d = await driveWorld(w, script({}, undefined), first.journal);
  assert.deepEqual(d.names, [...SWITCHED, 'guard-2-1', 'guard-switch-2', 'settled-2']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: PR_URL });
  assert.equal(opNamed(d, 'switch-2'), undefined);
});

test('a reswitch after all three switches were used stops with the last failed detail', async () => {
  const w = editEffort(switchWorld(3));
  const agents = { 'switch-1': halfDone('first'), 'switch-2': halfDone('second'), 'switch-3': switchOk() };
  const d = await driveWorld(w, script(agents, undefined));
  assert.deepEqual(d.names, [
    ...PLAN,
    'guard-switch-1',
    'switch-1',
    'guard-switch-2',
    'switch-2',
    'guard-switch-3',
    'switch-3',
    'confirm-3',
    'phase-implement',
    'guard-2-1',
    'stop-record',
  ]);
  assert.equal(stopped(d), 'the switch did not succeed: second');
});

test('the agent unassigned before the second switch guard stops the run with no further write', async () => {
  const w = switchWorld();
  const first = await driveWorld(w, script({ 'switch-1': halfDone() }, 'guard-switch-2'));
  const writes = w.gh.writes();
  w.state.item.issue.assignees = [];
  const d = await driveWorld(w, script({ 'switch-1': halfDone() }, undefined), first.journal);
  assert.deepEqual(d.names, [...PLAN, 'guard-switch-1', 'switch-1', 'guard-switch-2', 'stop-record']);
  assert.equal(stopped(d), 'assignees is [], expected ["agent-bot"]');
  assert.deepEqual(w.gh.writes(), writes);
});

test('a restart before the apply turn runs phase-implement and its guard as new ops', async () => {
  const w = switchWorld();
  const first = await driveWorld(w, script({}, 'phase-implement'));
  assert.deepEqual(first.names, [...PLAN, 'guard-switch-1', 'switch-1', 'confirm-1']);
  assert.equal(first.end, null);
  const d = await driveWorld(w, script(), first.journal);
  assert.deepEqual(d.names, APPLIED);
  assert.ok(!first.journal.has('phase-implement') && !first.journal.has('guard-2-1'));
  assert.ok(d.names.indexOf('turn-2') > d.names.indexOf('guard-2-1'));
});

for (const [label, change] of [
  ['the agent is unassigned', (s: RunWorld['state']) => (s.item.issue.assignees = [])],
  [
    'the board names another server',
    (s: RunWorld['state']) => (s.readme = s.readme.replace('server:env-1', 'server:env-2')),
  ],
] as const) {
  test(`a restart after ${label} stops at phase-implement and writes nothing more`, async () => {
    const w = switchWorld();
    const first = await driveWorld(w, script({}, 'phase-implement'));
    const writes = w.gh.writes();
    change(w.state);
    const d = await driveWorld(w, script({}, undefined), first.journal);
    assert.deepEqual(d.names, [...SWITCHED, 'stop-record']);
    assert.equal(d.end?.outcome, 'stopped');
    assert.deepEqual(w.gh.writes(), writes);
  });
}

test('a head moved at check-1 stops the run before any switch or write', async () => {
  const w = switchWorld();
  w.state.hooks = {};
  const d = await driveWorld(w, script({}, undefined));
  assert.deepEqual(d.names, [...PLAN, 'stop-record']);
  assert.equal(stopped(d), 'the branch head is not the reported head');
  assert.equal(w.gh.writes().length, WRITES_AT_RUN_THREAD);
});

test('a takeover recorded between check-<t> and guard-switch-1 gives no switcher, no configured thread and no Run phase write', async () => {
  const w = switchWorld();
  const first = await driveWorld(w, script({}, 'guard-switch-1'));
  assert.deepEqual(first.names, PLAN);
  const writes = w.gh.writes();
  await patchRecord(w.keys, RUN_ID, { takeover: true });
  const d = await driveWorld(w, script({}, undefined), first.journal);
  assert.deepEqual(d.names, [...PLAN, 'guard-switch-1', 'stop-record']);
  assert.equal(opNamed(d, 'switch-1'), undefined);
  assert.ok(!d.names.includes('phase-implement'));
  assert.deepEqual(w.gh.writes(), writes);
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'takeover');
});

test('Told cell recorded: the guard of the first plan turn writes the review cell as told', async () => {
  const w = runWorld();
  await driveWorld(w, { agent: { 'turn-1': planDone() }, until: 'turn-1' });
  assert.equal((await readRecord(w.keys, RUN_ID))?.told, 'claudeAgent/claude-opus-5-5#high');
});

test('Plan done removes the told cell', async () => {
  const w = switchWorld();
  const d = await driveWorld(w, script({}, 'guard-switch-1'));
  assert.deepEqual(d.names, PLAN);
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.told, undefined);
  assert.equal('told' in record!, false);
  assert.equal(record?.refreshing, undefined);
});

test('Refresh sent before the plan ended: the switch waits until the thread is idle', async () => {
  const w = switchWorld();
  const first = await driveWorld(w, { ...script(), until: 'check-1' });
  assert.equal((await readRecord(w.keys, RUN_ID))?.told, 'claudeAgent/claude-opus-5-5#high');
  await patchRecord(w.keys, RUN_ID, { refreshing: 'sent' });
  w.thread.busyLooks = 1;
  const d = await driveWorld(w, { ...script(), until: 'guard-switch-1' }, first.journal);
  assert.deepEqual(d.names, [...PLAN, 'idle-0-1', 'idle-sleep-0-1', 'idle-0-2']);
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.told, undefined);
  assert.equal(record?.refreshing, 'sent');
});

test('Plan ended while the refresh was being sent: the wait ends once the thread is idle', async () => {
  const w = switchWorld();
  const first = await driveWorld(w, { ...script(), until: 'check-1' });
  await patchRecord(w.keys, RUN_ID, { refreshing: 'sending' });
  const second = await driveWorld(w, { ...script(), until: 'idle-sleep-0-1' }, first.journal);
  assert.deepEqual(second.names, [...PLAN, 'idle-0-1']);
  // The tick records sent after the run removed told: markSent needs only sending.
  await markSent(w.keys, RUN_ID);
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.told, undefined);
  assert.equal(record?.refreshing, 'sent');
  const third = await driveWorld(w, { ...script(), until: 'switch-1' }, second.journal);
  assert.deepEqual(third.names.slice(-4), ['idle-0-1', 'idle-sleep-0-1', 'idle-0-2', 'guard-switch-1']);
  assert.equal(third.names.filter((name) => name.startsWith('idle-0-')).length, 2);
});

test('Refresh never finishes: 30 looks then the switch', async () => {
  const w = switchWorld();
  const first = await driveWorld(w, { ...script(), until: 'check-1' });
  await patchRecord(w.keys, RUN_ID, { refreshing: 'sending' });
  const d = await driveWorld(w, { ...script(), until: 'guard-2-1' }, first.journal);
  assert.deepEqual(d.names, [
    ...PLAN,
    ...idleLooks(0, 30),
    'guard-switch-1',
    'switch-1',
    'confirm-1',
    'phase-implement',
  ]);
  assert.equal(d.end, null);
});

test('A refresh followed by a reswitch yields no duplicate look step name', async () => {
  const w = editEffort(switchWorld());
  const first = await driveWorld(w, { ...script(), until: 'check-1' });
  await patchRecord(w.keys, RUN_ID, { refreshing: 'sent' });
  const d = await driveWorld(w, script({ 'switch-2': switchOk('medium') }), first.journal);
  assert.deepEqual(d.names, [
    ...PLAN,
    'idle-0-1',
    'guard-switch-1',
    'switch-1',
    'confirm-1',
    'phase-implement',
    'guard-2-1',
    'guard-switch-2',
    'switch-2',
    'confirm-2',
    'guard-2-2',
    'turn-2',
  ]);
});

test('a takeover recorded before phase-care gives no write', async () => {
  const w = careWorld();
  const first = await driveWorld(w, script({}, 'phase-care'));
  assert.ok(first.names.includes('check-2'));
  assert.ok(!first.names.includes('phase-care'));
  const writes = w.gh.writes();
  await patchRecord(w.keys, RUN_ID, { takeover: true });
  const d = await driveWorld(w, script({}, 'never'), first.journal);
  assert.deepEqual(d.names.slice(-2), ['phase-care', 'stop-record']);
  assert.ok(d.names.includes('check-2'));
  assert.deepEqual(w.gh.writes(), writes);
  assert.equal(w.state.item.fields.runPhase?.name, 'implement');
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'takeover');
});
