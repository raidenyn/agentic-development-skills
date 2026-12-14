import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { FakePr } from '../../tests/support/conductor/fake-github.mts';
import {
  addHook,
  BRANCH,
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

interface Exit {
  name: string;
  code: StopCode;
  world: () => RunWorld;
  script: Script;
}

const EXITS: Exit[] = [
  { name: 'Refused look', code: 'before-claim', world: untrusted, script: { agent: {} } },
  { name: 'a claim field found taken', code: 'guard', world: takenField, script: { agent: {} } },
  {
    name: 'a failed plan turn',
    code: 'turn-failed',
    world: runWorld,
    script: { agent: { 'turn-1': { outcome: 'failed', reason: 'crashed' } } },
  },
  {
    name: 'Invalid result',
    code: 'turn-failed',
    world: runWorld,
    script: { agent: { 'turn-1': done({ kind: 'done', phase: 'plan' }) } },
  },
  {
    name: 'a plan turn that returned no thread',
    code: 'turn-failed',
    world: runWorld,
    script: { agent: { 'turn-1': { outcome: 'done', value: { kind: 'done', phase: 'plan', head: HEAD } } } },
  },
  {
    name: "a thread's stopped result",
    code: 'thread-stopped',
    world: runWorld,
    script: { agent: { 'turn-1': done({ kind: 'stopped', reason: 'wrong branch' }) } },
  },
  {
    name: 'a failed check of the plan done',
    code: 'check-failed',
    world: runWorld,
    script: { agent: { 'turn-1': planDone(HEAD) } },
  },
  {
    name: 'three failed switches',
    code: 'switch-failed',
    world: switchWorld,
    script: { agent: { 'turn-1': planDone(), 'switch-1': halfDone, 'switch-2': halfDone, 'switch-3': halfDone } },
  },
  {
    name: 'a switch model gap',
    code: 'switch-failed',
    world: noSwitchModel,
    script: { agent: { 'turn-1': planDone() } },
  },
  {
    name: 'Pull request closed unmerged',
    code: 'pr-closed',
    world: () => withPrs(runWorld(), openPr()),
    script: { agent: { 'turn-1': done(CHECKS) }, prWait: { 'turn-checks-1-1': CLOSED } },
  },
  {
    name: 'no pull request of the branch',
    code: 'check-failed',
    world: runWorld,
    script: { agent: { 'turn-1': done(CHECKS) } },
  },
  {
    name: 'a merged pull request whose identity check fails',
    code: 'check-failed',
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
    world: runWorld,
    script: { agent: { 'turn-1': done(QUESTION) }, ask: { 'ask-1': null } },
  },
  {
    name: 'a wait timeout without an answer',
    code: 'question-withdrawn',
    world: runWorld,
    script: { agent: { 'turn-1': done(WAITING) }, wait: { 'wait-1-1': null }, ask: { 'ask-1': null } },
  },
  {
    name: "the owner's stop at a wait timeout",
    code: 'owner-stop',
    world: runWorld,
    script: { agent: { 'turn-1': done(WAITING) }, wait: { 'wait-1-1': null }, ask: { 'ask-1': STOP } },
  },
  {
    name: "the owner's stop at a care pause",
    code: 'owner-stop',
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
    world: runWorld,
    script: { agent: { 'turn-1': done(QUESTION), 'turn-2': planDone() }, ask: { 'ask-1': TAKE_OVER } },
  },
];

for (const exit of EXITS) {
  test(`${exit.name} ends stopped with ${exit.code}`, async () => {
    const w = exit.world();
    const d = await driveWorld(w, exit.script);
    assert.equal(d.end?.outcome, 'stopped', `${exit.name}: ${JSON.stringify(d.end)}`);
    assert.equal(d.names.at(-1), 'stop-record', exit.name);
    const record = await readRecord(w.keys, RUN_ID);
    assert.equal(record?.outcome, 'stopped', exit.name);
    assert.equal(record?.stopCode, exit.code, exit.name);
  });
}

test('Every exit has a code: each code of the list is the code of one exit, and no other code is written', () => {
  const used = [...new Set(EXITS.map((exit) => exit.code))].sort();
  assert.deepEqual(used, [...STOP_CODES].sort());
});
