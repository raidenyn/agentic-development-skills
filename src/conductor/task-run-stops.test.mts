import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { FakePr } from '../../tests/support/conductor/fake-github.mts';
import {
  addHook,
  BRANCH,
  carePr,
  careWorld,
  driveWorld,
  HEAD,
  implementDone,
  planDone,
  RUN_ID,
  type RunWorld,
  runWorld,
  type Script,
  switchOk,
  switchWorld,
  THREAD,
} from '../../tests/support/conductor/fake-driver.mts';
import type { FakeBoardState } from '../../tests/support/conductor/fake-github.mts';
import type { AgentOutcome, AskAnswer, Standing, StopCode } from './lib/conductor.types.mts';
import { readRecord, STOP_CODES } from './lib/run-record.mts';

const PR_URL = 'https://github.com/o/r/pull/9';
const MERGED_AT = '2026-12-13T08:00:00Z';
const QUESTION = { kind: 'question', text: 'Which name should the function have?' };
const WAITING = { kind: 'waiting', for: 'the test run' };
const CHECKS = { kind: 'waiting', for: 'checks' };
const OPEN: Standing = { state: 'open', checks: 'passing', url: PR_URL };
const CLOSED: Standing = { state: 'closed', checks: 'none', url: PR_URL };
const STOP: AskAnswer = { choice: 'stop' };
const TAKE_OVER: AskAnswer = { choice: 'take over' };
const FAILING_CHECKS = JSON.parse(
  readFileSync(new URL('../../tests/support/fixtures/conductor/gh-pr-checks-fail.json', import.meta.url), 'utf8'),
).stdout;

const done = (value: unknown): AgentOutcome<unknown> => ({
  outcome: 'done',
  value,
  thread: { id: THREAD },
  threadId: THREAD,
});
const halfDone = switchOk('high', { sent: false, ended: false });

/** One run of the branch's pull request as the fake keeps it. */
function openPr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    body: '',
    url: PR_URL,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    ...over,
  };
}
/** The world gains `prs` on the first pull request list. */
function withPrs(w: RunWorld, ...prs: FakePr[]): RunWorld {
  w.state.hooks = {
    ...w.state.hooks,
    'pr-list': (s) => {
      if (s.prs.length === 0) s.prs.push(...prs);
    },
  };
  return w;
}
/** A world whose look refuses on an untrusted edit of the issue body. */
function untrusted(): RunWorld {
  const w = runWorld();
  w.state.item.issue.edits = [{ id: 'e1', editor: 'mallory', deletedAt: null }];
  return w;
}
/** A world where someone else moves Status to In progress while the claim writes run. */
function takenField(): RunWorld {
  return addHook(runWorld(), 'reread', (s) => {
    if (s.item.issue.assignees.length > 0)
      s.item.fields.status = { name: 'In progress', updatedAt: '2026-12-13T07:01:00Z' };
  });
}
/** A world with no `model.switch` line once the plan turn has recorded its thread. */
function noSwitchModel(): RunWorld {
  return addHook(switchWorld(), 'readme-node', (s) => {
    if (s.item.fields.runThread !== null)
      s.readme = s.readme.replace('model.switch: claudeAgent/claude-haiku-5-5#low\n', '');
  });
}
/** The care world with one failing required check, so the care pause has a case to pause on. */
function careCheck(): RunWorld {
  const w = careWorld();
  w.state.checks[9] = FAILING_CHECKS;
  return w;
}

/** Adds `change` on the `n`-th reread that happens once the Run thread is recorded. */
function afterRunThreadReads(w: RunWorld, n: number, change: (s: FakeBoardState) => void): RunWorld {
  let reads = 0;
  return addHook(w, 'reread', (s) => {
    if (s.item.fields.runThread === null) return;
    if (++reads === n) change(s);
  });
}

/** Adds `change` on the `n`-th reread that happens while Run phase is implement. */
function afterImplementReads(w: RunWorld, n: number, change: (s: FakeBoardState) => void): RunWorld {
  let reads = 0;
  return addHook(w, 'reread', (s) => {
    if (s.item.fields.runPhase?.name !== 'implement') return;
    if (++reads === n) change(s);
  });
}

const unassign = (s: FakeBoardState): void => {
  s.item.issue.assignees = [];
};
/** The plan turn, the switch and the apply turn's `done`; the rows add the waits and the answers. */
const IMPLEMENT: Script = {
  agent: { 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL) },
};
/** A care world whose care read finds the pull request closed, with `pr-view` acting once Run phase is care. */
function closedInCare(): RunWorld {
  return addHook(careWorld(), 'pr-view', (s) => {
    if (s.item.fields.runPhase?.name === 'care') s.prs[0]!.state = 'CLOSED';
  });
}
/** A care world where the pull request at phase-care is a merged one the run did not check. */
function mergedElsewhere(): RunWorld {
  return addHook(careWorld(), 'ref', (s) => {
    if (s.item.fields.runPhase?.name !== 'implement') return;
    s.prs[0] = carePr({ number: 10, url: 'https://github.com/o/r/pull/10', state: 'MERGED', mergedAt: MERGED_AT });
    s.item.issue.state = 'CLOSED';
    s.item.issue.closedAt = MERGED_AT;
  });
}

interface Exit {
  name: string;
  code: StopCode;
  /** The op the run names right before `stop-record`, which pins the row to its `stopRun` site. */
  last: string;
  world: () => RunWorld;
  script: Script;
}

/**
 * One row per `stopRun` call site of `task-run.mts`, each asserting the code that site writes. The only site
 * left out is the facts write: its op (`factsOp`) answers `write` or `skip` and never stops, so no run reaches
 * that branch.
 */
const EXITS: Exit[] = [
  { name: 'Refused look', code: 'before-claim', last: 'look', world: untrusted, script: { agent: {} } },
  { name: 'a claim field found taken', code: 'guard', last: 'claim-status', world: takenField, script: { agent: {} } },
  {
    name: 'a failed plan turn',
    code: 'turn-failed',
    last: 'turn-1',
    world: runWorld,
    script: { agent: { 'turn-1': { outcome: 'failed', reason: 'crashed' } } },
  },
  {
    name: 'Invalid result',
    code: 'turn-failed',
    last: 'run-thread',
    world: runWorld,
    script: { agent: { 'turn-1': done({ kind: 'done', phase: 'plan' }) } },
  },
  {
    name: 'a plan turn that returned no thread',
    code: 'turn-failed',
    last: 'turn-1',
    world: runWorld,
    script: { agent: { 'turn-1': { outcome: 'done', value: { kind: 'done', phase: 'plan', head: HEAD } } } },
  },
  {
    name: "a thread's stopped result",
    code: 'thread-stopped',
    last: 'turn-1',
    world: runWorld,
    script: { agent: { 'turn-1': done({ kind: 'stopped', reason: 'wrong branch' }) } },
  },
  {
    name: 'a failed check of the plan done',
    code: 'check-failed',
    last: 'check-1',
    world: runWorld,
    script: { agent: { 'turn-1': planDone(HEAD) } },
  },
  {
    name: 'three failed switches',
    code: 'switch-failed',
    last: 'switch-3',
    world: switchWorld,
    script: { agent: { 'turn-1': planDone(), 'switch-1': halfDone, 'switch-2': halfDone, 'switch-3': halfDone } },
  },
  {
    name: 'a switch model gap',
    code: 'switch-failed',
    last: 'guard-switch-1',
    world: noSwitchModel,
    script: { agent: { 'turn-1': planDone() } },
  },
  {
    name: 'Pull request closed unmerged',
    code: 'pr-closed',
    last: 'turn-checks-1-1',
    world: () => withPrs(runWorld(), openPr()),
    script: { agent: { 'turn-1': done(CHECKS) }, prWait: { 'turn-checks-1-1': CLOSED } },
  },
  {
    name: 'no pull request of the branch',
    code: 'check-failed',
    last: 'pr-find-1-1',
    world: runWorld,
    script: { agent: { 'turn-1': done(CHECKS) } },
  },
  {
    name: 'a merged pull request whose identity check fails',
    code: 'check-failed',
    last: 'settled-1',
    world: () => {
      const w = withPrs(runWorld(), openPr({ state: 'MERGED', mergedAt: MERGED_AT }));
      return addHook(w, 'pr-view', (s) => {
        s.prs[0]!.closes = false;
      });
    },
    script: { agent: { 'turn-1': done(CHECKS) } },
  },
  {
    name: 'a withdrawn question',
    code: 'question-withdrawn',
    last: 'ask-1',
    world: runWorld,
    script: { agent: { 'turn-1': done(QUESTION) }, ask: { 'ask-1': null } },
  },
  {
    name: 'a wait timeout without an answer',
    code: 'question-withdrawn',
    last: 'ask-1',
    world: runWorld,
    script: { agent: { 'turn-1': done(WAITING) }, wait: { 'wait-1-1': null }, ask: { 'ask-1': null } },
  },
  {
    name: "the owner's stop at a wait timeout",
    code: 'owner-stop',
    last: 'ask-1',
    world: runWorld,
    script: { agent: { 'turn-1': done(WAITING) }, wait: { 'wait-1-1': null }, ask: { 'ask-1': STOP } },
  },
  {
    name: "the owner's stop at a care pause",
    code: 'owner-stop',
    last: 'ask-1',
    world: careCheck,
    script: {
      agent: { 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL) },
      prWait: { 'checks-1': OPEN },
      ask: { 'ask-1': STOP },
    },
  },
  {
    name: 'the choice take over',
    code: 'takeover',
    last: 'turn-2',
    world: runWorld,
    script: { agent: { 'turn-1': done(QUESTION), 'turn-2': planDone() }, ask: { 'ask-1': TAKE_OVER } },
  },
  {
    name: 'a restart run whose proof refuses',
    code: 'before-claim',
    last: 'restart-proof',
    world: () => {
      const w = runWorld();
      w.input = {
        board: w.input.board,
        repo: 'o/r',
        issue: 7,
        attempt: 2,
        project: '/work/r',
        resume: 'plan',
        restart: 5,
        branch: BRANCH,
      };
      return w;
    },
    script: { agent: {} },
  },
  {
    name: 'a failed guard after the claim',
    code: 'guard',
    last: 'guard-1-1',
    world: () =>
      addHook(runWorld(), 'reread', (s) => {
        if (s.item.issue.linkedBranches.length > 0) unassign(s);
      }),
    script: { agent: {} },
  },
  {
    name: 'a failed plan turn with a thread',
    code: 'turn-failed',
    last: 'run-thread',
    world: runWorld,
    script: {
      agent: { 'turn-1': { outcome: 'failed', reason: 'crashed', thread: { id: THREAD }, threadId: THREAD } },
    },
  },
  {
    name: "a later turn's guard",
    code: 'guard',
    last: 'guard-2-1',
    world: () => afterRunThreadReads(runWorld(), 1, unassign),
    script: { agent: { 'turn-1': done(WAITING) }, wait: { 'wait-1-1': { ok: true } } },
  },
  {
    name: 'a failed later turn',
    code: 'turn-failed',
    last: 'turn-2',
    world: runWorld,
    script: {
      agent: { 'turn-1': done(WAITING), 'turn-2': { outcome: 'failed', reason: 'crashed' } },
      wait: { 'wait-1-1': { ok: true } },
    },
  },
  {
    name: 'a switch guard that is not a gap',
    code: 'guard',
    last: 'guard-switch-1',
    world: () => afterRunThreadReads(switchWorld(), 3, unassign),
    script: { agent: { 'turn-1': planDone() } },
  },
  {
    name: 'a failed guard of the apply turn',
    code: 'guard',
    last: 'guard-2-1',
    world: () =>
      addHook(switchWorld(), 'reread', (s) => {
        if (s.item.fields.runPhase?.name === 'implement') unassign(s);
      }),
    script: IMPLEMENT,
  },
  {
    name: 'a failed phase-care guard',
    code: 'guard',
    last: 'phase-care',
    world: () =>
      afterImplementReads(careWorld(), 4, (s) => {
        s.item.fields.runPhase = { name: 'care', updatedAt: '2026-12-13T07:01:00Z' };
      }),
    script: { ...IMPLEMENT, prWait: { 'checks-1': OPEN } },
  },
  {
    name: 'a merged pull request at phase-care that is not the checked one',
    code: 'check-failed',
    last: 'phase-care',
    world: mergedElsewhere,
    script: { ...IMPLEMENT, prWait: { 'checks-1': OPEN } },
  },
  {
    name: 'a failed check of the implement done',
    code: 'check-failed',
    last: 'check-2',
    world: () =>
      addHook(careWorld(), 'ref', (s) => {
        if (s.item.fields.runPhase?.name === 'implement') delete s.heads[BRANCH];
      }),
    script: { ...IMPLEMENT, prWait: { 'checks-1': OPEN } },
  },
  {
    name: 'several pull requests closing the issue',
    code: 'check-failed',
    last: 'pr-find-1-1',
    world: () => withPrs(runWorld(), openPr(), openPr({ number: 10, url: 'https://github.com/o/r/pull/10' })),
    script: { agent: { 'turn-1': done(CHECKS) } },
  },
  {
    name: 'a closed pull request at the lookup',
    code: 'pr-closed',
    last: 'pr-find-1-1',
    world: () => withPrs(runWorld(), openPr({ state: 'CLOSED' })),
    script: { agent: { 'turn-1': done(CHECKS) } },
  },
  {
    name: 'a pull request closed in a care round',
    code: 'pr-closed',
    last: 'pr-1',
    world: closedInCare,
    script: { ...IMPLEMENT, prWait: { 'checks-1': OPEN } },
  },
  {
    name: 'a withdrawn care pause',
    code: 'question-withdrawn',
    last: 'ask-1',
    world: () => careWorld(carePr({ body: '', autoMergeRequest: null })),
    script: { ...IMPLEMENT, prWait: { 'checks-1': OPEN }, ask: { 'ask-1': null } },
  },
  {
    name: 'an invalid result of a later turn',
    code: 'turn-failed',
    last: 'turn-2',
    world: runWorld,
    script: {
      agent: { 'turn-1': done(WAITING), 'turn-2': done({ kind: 'done', phase: 'plan' }) },
      wait: { 'wait-1-1': { ok: true } },
    },
  },
  {
    name: 'a checks timeout without an answer',
    code: 'question-withdrawn',
    last: 'ask-1',
    world: () => withPrs(runWorld(), openPr()),
    script: {
      agent: { 'turn-1': done(CHECKS) },
      prWait: { 'turn-checks-1-1': null },
      ask: { 'ask-1': null },
    },
  },
  {
    name: "the owner's stop at a checks timeout",
    code: 'owner-stop',
    last: 'ask-1',
    world: () => withPrs(runWorld(), openPr()),
    script: { agent: { 'turn-1': done(CHECKS) }, prWait: { 'turn-checks-1-1': null }, ask: { 'ask-1': STOP } },
  },
];

for (const exit of EXITS) {
  test(`${exit.name} ends stopped with ${exit.code}`, async () => {
    const w = exit.world();
    const d = await driveWorld(w, exit.script);
    assert.equal(d.end?.outcome, 'stopped', `${exit.name}: ${JSON.stringify(d.end)}`);
    assert.equal(d.names.at(-1), 'stop-record', exit.name);
    const before = d.names.at(-2)?.replace(/^restart-proof-.*$/, 'restart-proof');
    assert.equal(before, exit.last, exit.name);
    const record = await readRecord(w.keys, RUN_ID);
    assert.equal(record?.outcome, 'stopped', exit.name);
    assert.equal(record?.stopCode, exit.code, exit.name);
  });
}

test('Every exit has a code: each code of the list is the code of one exit, and no other code is written', () => {
  const used = [...new Set(EXITS.map((exit) => exit.code))].sort();
  assert.deepEqual(used, [...STOP_CODES].sort());
});
