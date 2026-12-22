// Foreground subagents in a conductor run (spec "Foreground subagents in a conductor run", its
// ": ownership" and ": order and failure"; design D2–D6): the pure check denies a Claude Code main
// agent's background subagent call when the conductor predicate is switched on and the checkout's
// run mark is not owned by another session. A run with no matching owner record is the caller's own.
import assert from 'node:assert/strict';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fakeRepo } from '../../../../../tests/support/temp.mts';

import { FOREGROUND_DENY, foregroundDeny } from './foreground.mts';

const CONDUCTOR = 'conductor-phase-open';
const STOPS = [CONDUCTOR];
const FINALIZE = 'superspec-finalize-pending';
const LAUNCH = 'o/r#38 attempt 1';
const MARK = { launchKey: LAUNCH, phase: 'implement', handoff: null };

const cleanups: any = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

async function repo(): Promise<any> {
  const r = await fakeRepo();
  cleanups.push(r.cleanup);
  return r;
}

const markPath = (r: any) => join(r.dir, '.git', 'agent-harness', 'conductor-run.json');
const ownerPath = (r: any) => join(r.dir, '.git', 'agent-harness', 'conductor-run.owner.json');

function writeMark(r: any, mark: any = MARK) {
  mkdirSync(dirname(markPath(r)), { recursive: true });
  writeFileSync(markPath(r), JSON.stringify(mark));
}

// The mark file's identity, as the owner record stores it.
function markId(r: any) {
  const stat = statSync(markPath(r));
  return { ino: stat.ino, mtimeMs: stat.mtimeMs, size: stat.size };
}

// An owner record for the current mark: `sessionId`, `host` and `mark` may be overridden, or `text`
// writes that text instead of a record.
function writeOwner(r: any, over: any = {}, mark: any = MARK) {
  mkdirSync(dirname(ownerPath(r)), { recursive: true });
  if (typeof over.text === 'string') {
    writeFileSync(ownerPath(r), over.text);
    return;
  }
  const record = {
    launchKey: mark.launchKey,
    phase: mark.phase,
    mark: markId(r),
    host: 'claude-code',
    sessionId: 's1',
    ...over,
  };
  writeFileSync(ownerPath(r), JSON.stringify(record));
}

const event = (input: Record<string, unknown> = {}, name = 'Agent'): any => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name, kind: 'other', input: { subagent_type: 'general-purpose', prompt: 'p', ...input }, callId: 'c1' },
});
const context = (r: any, over: any = {}) => ({
  repoRoot: r.dir,
  host: 'claude-code',
  sessionId: 's1',
  agentId: 'main',
  ...over,
});
const check = (r: any, e: any = event(), ctx: any = context(r), stops: readonly string[] = STOPS) =>
  foregroundDeny(e, { agentId: 'main', ...ctx, stopOn: (name: string) => stops.includes(name) });

test('denies a background subagent in a conductor run', async () => {
  const r = await repo();
  writeMark(r);
  const cases: [string, any][] = [
    ['no run_in_background', event()],
    ['run_in_background true', event({ run_in_background: true })],
    ['the string "false"', event({ run_in_background: 'false' })],
    ['the Task tool', event({}, 'Task')],
    ['an Explore agent', event({ subagent_type: 'Explore' })],
  ];
  for (const [what, call] of cases) assert.deepEqual(check(r, call), { deny: FOREGROUND_DENY }, what);
});

test('denies with any hand-off', async () => {
  const r = await repo();
  for (const handoff of ['plan-reported', 'waiting', 'pr-armed']) {
    writeMark(r, { ...MARK, handoff });
    assert.deepEqual(check(r), { deny: FOREGROUND_DENY }, handoff);
  }
});

test('passes run_in_background false', async () => {
  const r = await repo();
  writeMark(r);
  assert.equal(check(r, event({ run_in_background: false })), null);
});

test('passes without a mark or without the predicate', async () => {
  const missing = await repo();
  assert.equal(check(missing), null, 'no mark');
  const off = await repo();
  writeMark(off);
  assert.equal(check(off, event(), context(off), [FINALIZE]), null, 'the predicate is not switched on');
});

test('ownership decides the deny', async () => {
  const elsewhere = await repo();
  writeMark(elsewhere);
  writeOwner(elsewhere, { sessionId: 's2' });
  assert.equal(check(elsewhere), null, 'another session owns the run');

  const otherHost = await repo();
  writeMark(otherHost);
  writeOwner(otherHost, { host: 'opencode' });
  assert.equal(check(otherHost), null, 'another host owns the run');

  const own = await repo();
  writeMark(own);
  writeOwner(own, { sessionId: 's1' });
  assert.deepEqual(check(own), { deny: FOREGROUND_DENY }, 'this session owns the run');

  const handedOff = await repo();
  const armed = { ...MARK, handoff: 'pr-armed' };
  writeMark(handedOff, armed);
  writeOwner(handedOff, { sessionId: 's2' }, armed);
  assert.equal(check(handedOff), null, 'ownership counts whatever the hand-off');

  const stale = await repo();
  writeMark(stale);
  const id = markId(stale);
  writeOwner(stale, { sessionId: 's2', mark: { ...id, size: id.size + 1 } });
  assert.deepEqual(check(stale), { deny: FOREGROUND_DENY }, 'a record for another mark is no owner');

  const damaged = await repo();
  writeMark(damaged);
  writeOwner(damaged, { text: '{' });
  assert.deepEqual(check(damaged), { deny: FOREGROUND_DENY }, 'an invalid record is no owner');

  const none = await repo();
  writeMark(none);
  assert.deepEqual(check(none), { deny: FOREGROUND_DENY }, 'no record is no owner');
});

test('passes other callers and hosts', async () => {
  const r = await repo();
  writeMark(r);
  assert.equal(check(r, event(), context(r, { agentId: 'a7' })), null, 'a subagent');
  assert.equal(check(r, event({ isolation: 'worktree' })), null, 'worktree isolation');
  assert.equal(check(r, event({ isolation: 'remote' })), null, 'remote isolation');
  assert.equal(
    check(r, { ...event({}, 'task'), host: 'opencode' }, context(r, { host: 'opencode' })),
    null,
    'OpenCode',
  );
  assert.equal(check(r, event({ to: 'a1' }, 'SendMessage')), null, 'a continuation');
  const shell = {
    type: 'tool.before',
    host: 'claude-code',
    tool: { name: 'Bash', kind: 'shell', input: { command: 'ls', run_in_background: true }, callId: 'c1' },
  };
  assert.equal(check(r, shell), null, 'a shell call');
});

test('passes on a damaged mark', async () => {
  const r = await repo();
  writeMark(r);
  writeFileSync(markPath(r), '{');
  assert.equal(check(r), null);
});

test('deny text', () => {
  assert.equal(
    FOREGROUND_DENY,
    'conductor-guards: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.',
  );
});
