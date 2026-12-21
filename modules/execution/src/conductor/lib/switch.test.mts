import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { type FakeBoardState, boardState, fakeGitHub } from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import type {
  ClaimFacts,
  Deps,
  Done,
  FieldIds,
  Io,
  Resolved,
  RunRecord,
  SwitchResult,
  ThreadShow,
  Transition,
} from './conductor.types.mts';
import { recordKey } from './run-record.mts';
import {
  afterSwitcher,
  confirmSwitch,
  isIdle,
  isReady,
  readBackMatches,
  sameModel,
  switchGuard,
  switchId,
} from './switch.mts';

const IMPL: Resolved = {
  cell: 'a/b#high',
  effort: 'high',
  c: '/',
  engine: { instanceId: 'a', model: 'b', options: [{ id: 'effort', value: 'high' }] },
  configure: { instanceId: 'a', model: 'b', options: { effort: 'high' } },
};
const OBJECT_FORM = { instanceId: 'a', model: 'b', options: { effort: 'high' } };
const ARRAY_FORM = { instanceId: 'a', model: 'b', options: [{ id: 'effort', value: 'high' }] };
const ID = 'r switch 2';
const FRESH = `The implement phase starts.\n\nRun: r\nSwitch: ${ID}`;

const result = (over: Partial<SwitchResult> = {}): SwitchResult => ({
  configured: true,
  readBack: OBJECT_FORM,
  sent: true,
  ended: true,
  detail: '',
  ...over,
});
const show = (over: Partial<ThreadShow> = {}): ThreadShow => ({
  id: 'thread-1',
  title: 'o/r#7 attempt 1',
  branch: null,
  archived: false,
  settled: false,
  status: 'idle',
  worktreePath: null,
  projectId: 'project-1',
  providerInstanceId: 'a',
  model: 'b',
  activeRunId: null,
  lastActivityAt: null,
  newestTurn: null,
  pendingBackgroundTasks: 0,
  pendingRequestCount: 0,
  messages: [
    { role: 'user', text: FRESH },
    { role: 'assistant', text: 'ready' },
  ],
  ...over,
});

test('switchId names the run and the attempt', () => {
  assert.equal(switchId('r', 1), 'r switch 1');
});

test('a configured, sent and ended switch with a matching thread is confirmed', () => {
  assert.deepEqual(confirmSwitch(result(), false, show(), IMPL, ID), { ok: true });
});

test('the read-back matches in object form and in array form', () => {
  assert.equal(readBackMatches(OBJECT_FORM, IMPL), true);
  assert.equal(readBackMatches(ARRAY_FORM, IMPL), true);
  assert.equal(readBackMatches({ ...ARRAY_FORM, options: [{ id: 'effort', value: 'low' }] }, IMPL), false);
  assert.equal(readBackMatches({ ...OBJECT_FORM, model: 'c' }, IMPL), false);
  assert.equal(readBackMatches(null, IMPL), false);
});

test('the read-back skips options that are not strings', () => {
  const toggles = { fastMode: false, thinking: true, effort: 'high' };
  assert.equal(readBackMatches({ ...OBJECT_FORM, options: toggles }, IMPL), true);
  const array = [{ id: 'thinking', value: true }, { id: 'effort', value: 'high' }, null];
  assert.equal(readBackMatches({ ...ARRAY_FORM, options: array }, IMPL), true);
  assert.equal(readBackMatches({ ...OBJECT_FORM, options: { effort: true } }, IMPL), false);
  assert.equal(readBackMatches({ ...OBJECT_FORM, options: 'high' }, IMPL), false);
});

test('a half-done result (sent: false) is retried', () => {
  assert.equal(afterSwitcher({ outcome: 'done', value: result({ sent: false }) }), 'retry');
});

test('a failed, an invalid or an unconfigured switcher is retried', () => {
  assert.equal(afterSwitcher({ outcome: 'failed', reason: 'x' }), 'retry');
  assert.equal(afterSwitcher({ outcome: 'done', value: { configured: 'yes' } as unknown as SwitchResult }), 'retry');
  assert.equal(afterSwitcher({ outcome: 'done', value: result({ configured: false }) }), 'retry');
});

test('a switcher that did not see the turn end goes to the idle check, an ended one to the confirmation', () => {
  assert.equal(afterSwitcher({ outcome: 'done', value: result({ ended: false }) }), 'idle-check');
  assert.equal(afterSwitcher({ outcome: 'done', value: result() }), 'confirm');
});

test('an idle thread needs no run, no background task and no request', () => {
  assert.equal(isIdle(show()), true);
  assert.equal(isIdle(show({ pendingRequestCount: 1 })), false);
  assert.equal(isIdle(show({ pendingBackgroundTasks: 1 })), false);
  assert.equal(isIdle(show({ activeRunId: 'run-1' })), false);
});

test('an idle check that ended idle confirms without the switcher having seen the end', () => {
  assert.deepEqual(confirmSwitch(result({ ended: false }), true, show(), IMPL, ID), { ok: true });
  assert.deepEqual(confirmSwitch(result({ ended: false }), false, show(), IMPL, ID), {
    ok: false,
    detail: 'the switcher did not report configured, sent and ended, and the thread did not go idle',
  });
});

test('a pending request keeps the switch unconfirmed', () => {
  const out = confirmSwitch(result(), false, show({ pendingRequestCount: 1 }), IMPL, ID);
  assert.deepEqual(out, { ok: false, detail: 'the thread is not idle' });
});

test('a reply ready to an earlier attempt is not this attempt confirmed', () => {
  const earlier = show({
    messages: [
      { role: 'user', text: 'x\n\nRun: r\nSwitch: r switch 1' },
      { role: 'assistant', text: 'ready' },
    ],
  });
  const out = confirmSwitch(result(), false, earlier, IMPL, ID);
  assert.equal(out.ok, false);
  assert.match(out.ok ? '' : out.detail, /r switch 2/);
});

test('an attempt id that only starts like this one is another attempt', () => {
  const other = show({
    messages: [
      { role: 'user', text: 'Switch: r switch 20' },
      { role: 'assistant', text: 'ready' },
    ],
  });
  assert.deepEqual(confirmSwitch(result(), false, other, IMPL, ID), {
    ok: false,
    detail: 'the reply ready does not answer the message with Switch: r switch 2',
  });
});

test('a provider or model other than the implement one is not confirmed', () => {
  assert.deepEqual(confirmSwitch(result(), false, show({ providerInstanceId: 'z' }), IMPL, ID), {
    ok: false,
    detail: 'the thread runs z/b, not the implement model',
  });
  assert.deepEqual(confirmSwitch(result(), false, show({ model: 'c' }), IMPL, ID), {
    ok: false,
    detail: 'the thread runs a/c, not the implement model',
  });
});

test('a read-back that is not the implement model is not confirmed', () => {
  assert.deepEqual(confirmSwitch(result({ readBack: null }), false, show(), IMPL, ID), {
    ok: false,
    detail: 'the read-back is not the implement model',
  });
});

test('a newest message that is not the assistant saying ready is not confirmed', () => {
  const user = show({ messages: [{ role: 'user', text: FRESH }] });
  assert.deepEqual(confirmSwitch(result(), false, user, IMPL, ID), {
    ok: false,
    detail: 'the newest message is not the reply ready',
  });
  const busy = show({
    messages: [
      { role: 'user', text: FRESH },
      { role: 'assistant', text: 'ready now' },
    ],
  });
  assert.deepEqual(confirmSwitch(result(), false, busy, IMPL, ID), {
    ok: false,
    detail: 'the newest message is not the reply ready',
  });
  assert.deepEqual(confirmSwitch(result(), false, show({ messages: [] }), IMPL, ID), {
    ok: false,
    detail: 'the newest message is not the reply ready',
  });
});

test('isReady ignores case and punctuation', () => {
  assert.equal(isReady('Ready.'), true);
  assert.equal(isReady('  READY!\n'), true);
  assert.equal(isReady('ready now'), false);
  assert.equal(isReady(''), false);
  assert.equal(isReady('re ady'), false);
  assert.equal(isReady('re-ady'), false);
});

test('sameModel compares instance, model and effort', () => {
  assert.equal(sameModel(IMPL, { ...IMPL, cell: 'other' }), true);
  assert.equal(sameModel(IMPL, { ...IMPL, effort: 'low' }), false);
  assert.equal(sameModel(IMPL, { ...IMPL, engine: { ...IMPL.engine, model: 'c' } }), false);
  assert.equal(sameModel(IMPL, { ...IMPL, engine: { ...IMPL.engine, instanceId: 'z' } }), false);
});

// ---- switchGuard on the fake GitHub ----

const BRANCH = 'feat/7-add-a-greet-function';
const AGENT = 'agent-bot';
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const done = (...ts: Transition[]): Done[] => ts.map((t) => (t === 'run-thread' ? { t, value: 'thread-1' } : { t }));
const PLANNED = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread');
const IMPLEMENTING = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-implement');
const cell = (line: string): string =>
  [
    '<!-- project-conductor -->',
    '```text',
    'conductor: server:env-1',
    'model.plan: a/b#high',
    'model.review: a/b#high',
    ...line.split('\n'),
    '```',
  ].join('\n');
const README = cell('model.implement: a/b#high\nmodel.switch: s/t#low');
const CACHES: Record<string, string> = {
  '/t3/caches/a.json': JSON.stringify({
    models: [
      {
        slug: 'b',
        capabilities: { optionDescriptors: [{ type: 'select', id: 'effort', options: [{ id: 'high' }] }] },
      },
    ],
  }),
  '/t3/caches/s.json': JSON.stringify({
    models: [
      {
        slug: 't',
        capabilities: { optionDescriptors: [{ type: 'select', id: 'effort', options: [{ id: 'low' }] }] },
      },
    ],
  }),
};

function board(runPhase: string, readme = README): FakeBoardState {
  const s = boardState({ readme });
  s.item.fields.status = { name: 'In progress', updatedAt: s.now };
  s.item.fields.attempt = { number: 1 };
  s.item.fields.runPhase = { name: runPhase, updatedAt: s.now };
  s.item.fields.runThread = { text: 'thread-1' };
  s.item.issue.assignees = [AGENT];
  s.item.issue.linkedBranches = [BRANCH];
  s.heads[BRANCH] = 'sha-1';
  return s;
}

function factsOn(s: FakeBoardState): ClaimFacts {
  return {
    itemId: s.item.id,
    issueId: s.item.issue.id,
    projectId: s.projectId,
    repo: s.repo.nameWithOwner,
    owner: s.repo.owner,
    issue: s.item.issue.number,
    attempt: 1,
    agent: AGENT,
    defaultBranch: 'main',
    branch: BRANCH,
    launchKey: 'o/r#7 attempt 1',
    project: '/work/r',
    fields: {} as FieldIds,
    revision: { bodySha256: sha256(s.item.issue.body), lastEditId: null },
    before: {
      assignees: [],
      status: 'Ready',
      statusStamp: s.now,
      attempt: null,
      runPhase: null,
      runThread: null,
      branches: [],
    },
  };
}

function depsOn(s: FakeBoardState): Deps {
  return {
    gh: fakeGitHub(s),
    git: fakeCaller([]),
    t3: fakeCaller([]),
    readFile: async (path) => {
      if (path === '/t3/userdata/environment-id') return 'env-1\n';
      return CACHES[path] ?? readFile(path, 'utf8');
    },
    now: fakeClock('2026-12-13T07:00:00.000Z'),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: 'modules/execution/skills/project-conductor/templates',
  };
}

test('switchGuard returns the switcher model and a brief naming the implement model', async () => {
  const s = board('plan');
  const out = await switchGuard(depsOn(s), factsOn(s), PLANNED, 1, 'thread-1', 'r');
  assert.equal(out.kind, 'ready');
  if (out.kind !== 'ready') return;
  assert.equal(out.switcher.cell, 's/t#low');
  assert.equal(out.switcher.engine.model, 't');
  assert.equal(out.impl.cell, 'a/b#high');
  assert.ok(out.brief.includes('"instanceId":"a"'));
  assert.ok(out.brief.includes('"model":"b"'));
  assert.ok(out.brief.includes('"effort":"high"'));
  assert.ok(out.brief.includes('thread-1'));
  assert.ok(out.brief.includes('Switch: r switch 1'));
});

test('switchGuard with no model.switch is a gap, not a failure', async () => {
  const s = board('plan', cell('model.implement: a/b#high'));
  const out = await switchGuard(depsOn(s), factsOn(s), PLANNED, 1, 'thread-1', 'r');
  assert.equal(out.kind, 'gap');
  assert.match(out.kind === 'gap' ? out.reason : '', /switch model/);
});

test('switchGuard with no model.implement is a gap', async () => {
  const s = board('plan', cell('model.switch: s/t#low'));
  const out = await switchGuard(depsOn(s), factsOn(s), PLANNED, 1, 'thread-1', 'r');
  assert.equal(out.kind, 'gap');
  assert.match(out.kind === 'gap' ? out.reason : '', /implement model/);
});

test('switchGuard after phase-implement passes with Run phase implement and fails with plan', async () => {
  const ok = board('implement');
  assert.equal((await switchGuard(depsOn(ok), factsOn(ok), IMPLEMENTING, 2, 'thread-1', 'r')).kind, 'ready');
  const bad = board('plan');
  const out = await switchGuard(depsOn(bad), factsOn(bad), IMPLEMENTING, 2, 'thread-1', 'r');
  assert.equal(out.kind, 'fail');
  assert.match(out.kind === 'fail' ? out.reason : '', /Run phase/);
});

test('switchGuard before phase-implement fails with Run phase implement', async () => {
  const s = board('implement');
  assert.equal((await switchGuard(depsOn(s), factsOn(s), PLANNED, 1, 'thread-1', 'r')).kind, 'fail');
});

test('switchGuard takes the merged route once phase-implement is done and the issue is closed', async () => {
  const s = board('implement');
  s.item.issue.state = 'CLOSED';
  s.prs.push({
    number: 12,
    state: 'MERGED',
    headRefName: BRANCH,
    headRepository: s.repo.nameWithOwner,
    isCrossRepository: false,
    body: 'Closes #7',
    url: `https://github.com/${s.repo.nameWithOwner}/pull/12`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: s.now,
    closes: true,
  });
  const out = await switchGuard(depsOn(s), factsOn(s), IMPLEMENTING, 2, 'thread-1', 'r');
  assert.deepEqual(out, { kind: 'merged', url: `https://github.com/${s.repo.nameWithOwner}/pull/12`, number: 12 });
});

test('switchGuard returns taken-over for a taken-over run', async () => {
  const s = board('plan');
  const store = fakeKeyStore();
  const record: RunRecord = {
    board: 'https://github.com/orgs/o/projects/1',
    repo: s.repo.nameWithOwner,
    issue: s.item.issue.number,
    attempt: 1,
    launchKey: 'o/r#7 attempt 1',
    acquired: [],
    isRestart: false,
    claim: 'complete',
    takeover: true,
  };
  await store.put(recordKey('r'), record);
  const io: Io = { store, runs: async () => [] };
  const out = await switchGuard(depsOn(s), factsOn(s), PLANNED, 1, 'thread-1', 'r', undefined, {
    io,
    runId: 'r',
    seen: null,
  });
  assert.deepEqual(out, { kind: 'taken-over' });
});
