// The conductor-phase-open stop predicate and the run owner claim (spec "Run mark as the predicate
// reads it", "Conductor-phase-open predicate", "Conductor stop text", "Run stop records and
// release", "Run owner record", "Run owner claim"): a conductor rule plus an open run mark blocks
// the main context's turn end once per phase, the conductor line and that rule's capped text are
// joined with the finalize part when both predicates fire, and the one release removes exactly the
// run stop and stop records the block wrote. A successful main-context shell `tool.after` claims the
// mark's identity for its session, and a matching owner record is never replaced. The predicate does
// not read the session's apply flag and never depends on a sibling worktree's mark.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fakeRepo, tempDir } from '../../support/temp.mts';

import { createRuleEngineHandler } from '../../../modules/rule-engine/src/rule-engine/handler.mts';
import { PLUGINS } from './plugin-set.mts';
import { CONDUCTOR_LINE } from '../../../modules/execution/src/conductor-guards/plugin.mts';
import { holdLock } from '../../../modules/rule-engine/src/rule-engine/lib/ledger.mts';
import { sessionDir, SESSION_FILE } from '../../../modules/rule-engine/src/rule-engine/lib/session.mts';
import { StopError } from '../../../modules/rule-engine/api/lib/git-layout.mts';
import { HANG_GUARD_MS } from '../../support/process.mts';

const handlerMod = createRuleEngineHandler({ plugins: PLUGINS });
const h = handlerMod;

const CONDUCTOR = 'conductor-phase-open';
const FINALIZE = 'superspec-finalize-pending';
const BOTH = { stops: [CONDUCTOR, FINALIZE] };
const LAUNCH = 'o/r#38 attempt 1';
const CONDUCTOR_TEXT = 'Hand off before you stop.';
const FINALIZE_TEXT = 'Finalize before you stop.';

// The spec's exact texts, pinned as literals so a change to the production exports fails the tests
// rather than moving the expectations with it.
const conductorLine = (launchKey: any, phase: any) =>
  `Conductor run \`${launchKey}\` is in phase \`${phase}\` and has not handed it off. Go on by the schema's steps (\`openspec instructions <step> --change <name>\`) and \`openspec/decision-policy.md\`. If the phase is done, record the hand-off in the run mark as \`task-run\` says; if you are waiting for the owner, say so, record \`waiting\` there and end the turn. The next stop in this phase is not blocked.`;
const stopLine = (name: any) =>
  `Change \`${name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to ask the user, or the user told you to stop, say which and end your turn; the next stop is not blocked.`;

const cleanups: any = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// A rule file: `---` frontmatter with a pointer, then a body.
const RULE = (frontmatter: any, body = 'Rule body.\n') => `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const CONDUCTOR_RULE = RULE('stops: ["conductor-phase-open"]', `${CONDUCTOR_TEXT}\n`);
const FINALIZE_RULE = RULE('stops: ["superspec-finalize-pending"]', `${FINALIZE_TEXT}\n`);
const APPLY = '# Apply\n\n**Iteration**: 1\n';
const changePath = (...parts: any[]) => join('openspec', 'changes', ...parts);

async function repo(files = {}) {
  const r = await fakeRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const stateDirOf = (r: any, agent = 'main') => join(r.dir, '.state', agent);
const sessionDirOf = (r: any, sessionId = 's1', host = 'claude-code') =>
  sessionDir({ repoRoot: r.dir, host, sessionId });
const sessionPath = (r: any, sessionId = 's1', host = 'claude-code') =>
  join(sessionDirOf(r, sessionId, host), SESSION_FILE);
const stored = (r: any, sessionId = 's1') => JSON.parse(readFileSync(sessionPath(r, sessionId), 'utf8'));
// The conductor stop's records, each with the launch key and phase its key holds.
const runStopsOf = (r: any) =>
  stored(r)
    .stops.filter((record: any) => record.stop === 'conductor-phase-open')
    .map(({ key, id }: any) => {
      const [launchKey, phase] = key.split('\0');
      return { launchKey, phase, id };
    });

const sessionWith = (slot: any, stops: any[] = []) => ({
  version: 1,
  stops,
  plugins: { 'superspec-guards': { changes: [], applied: false, ...slot } },
});
const finalizeOf = (r: any) => stored(r).stops.filter((record: any) => record.stop === 'superspec-finalize-pending');

// An armed or unarmed session, as arming and the `openspec --change` calls would have left it.
function seed(r: any, state: any, sessionId = 's1') {
  mkdirSync(sessionDirOf(r, sessionId), { recursive: true });
  writeFileSync(sessionPath(r, sessionId), JSON.stringify(state));
}

// The mark a conductor-started task thread writes in its worktree.
const markPath = (r: any) => join(r.dir, '.git', 'agent-harness', 'conductor-run.json');
const openMark = (phase: any = 'plan', launchKey: any = LAUNCH) => ({ launchKey, phase, handoff: null });
function writeMark(r: any, mark: any) {
  mkdirSync(dirname(markPath(r)), { recursive: true });
  writeFileSync(markPath(r), JSON.stringify(mark));
}

// `task-run` rewrites the whole mark through a temp file and `mv`, which gives it a new inode.
function rewriteMark(r: any, mark: any, markFile: any = markPath(r)) {
  mkdirSync(dirname(markFile), { recursive: true });
  writeFileSync(`${markFile}.tmp`, JSON.stringify(mark));
  renameSync(`${markFile}.tmp`, markFile);
}

// The owner record the handler claims in the event checkout's git directory.
const ownerPath = (r: any) => join(r.dir, '.git', 'agent-harness', 'conductor-run.owner.json');
const readOwner = (r: any) => JSON.parse(readFileSync(ownerPath(r), 'utf8'));

/**
 * A repo with the conductor rule, and optionally a finalize rule, a pending change and a seeded
 * session.
 */
async function conductorRepo(files: Record<string, string> = {}, state?: any) {
  const r = await repo({ '.agents/hooked-rules/repo-conductor-run.md': CONDUCTOR_RULE, ...files });
  if (state !== undefined) seed(r, state);
  return r;
}

interface ContextOptions {
  agentId?: string;
  sessionId?: string;
  host?: string;
  deadline?: number;
  repoRoot?: string;
  config?: Record<string, any>;
}

function context(
  r: any,
  {
    agentId = 'main',
    sessionId = 's1',
    host = 'claude-code',
    deadline = Date.now() + HANG_GUARD_MS,
    repoRoot = r.dir,
    config = BOTH,
  }: ContextOptions = {},
) {
  return {
    repoRoot,
    host,
    sessionId,
    agentId,
    deadline,
    signal: new AbortController().signal,
    stateDir: stateDirOf(r, agentId),
    config,
    proof: async () => null,
    trace: () => {},
    failClosed: () => {},
  };
}

/** @param {any} r @param {any} event @param {ContextOptions} [opts] */
const call = (r: any, event: any, opts: any = {}): any => h.handle(structuredClone(event), context(r, opts));
const turnEnd = (background = 0): any => ({ type: 'turn.end', host: 'claude-code', background });
const toolAfter = (command = 'mv a b'): any => ({
  type: 'tool.after',
  host: 'claude-code',
  ok: true,
  command,
  tool: { name: 'Bash', kind: 'shell', input: { command } },
});

test('the exported conductor line is the spec text', () => {
  assert.equal(CONDUCTOR_LINE(LAUNCH, 'plan'), conductorLine(LAUNCH, 'plan'));
});

test('open phase blocks', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  const out = await call(r, turnEnd());
  assert.ok(out !== null && typeof out.block === 'string', 'the turn end is blocked');
  assert.equal(out.block, `${conductorLine(LAUNCH, 'plan')}\n\n${CONDUCTOR_TEXT}`);
  const runStops = runStopsOf(r);
  assert.equal(runStops.length, 1, 'one run stop record');
  assert.equal(runStops[0].launchKey, LAUNCH);
  assert.equal(runStops[0].phase, 'plan');
  assert.equal(typeof runStops[0].id, 'string');
  assert.notEqual(runStops[0].id, '');
});

test('same phase is released', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  assert.ok((await call(r, turnEnd()))?.block, 'the phase blocks once');
  assert.equal(await call(r, turnEnd()), null, 'the same phase does not block again');
  assert.equal(runStopsOf(r).length, 1, 'no second record');
});

test('implement phase blocks again', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  assert.ok((await call(r, turnEnd()))?.block);
  writeMark(r, openMark('implement'));
  const out = await call(r, turnEnd());
  assert.ok(out !== null, 'a new phase blocks again');
  assert.ok(out.block.startsWith(conductorLine(LAUNCH, 'implement')));
  const runStops = runStopsOf(r);
  assert.equal(runStops.length, 2, 'the implement phase is its own record');
  assert.deepEqual(
    runStops.map(({ launchKey, phase }: any) => ({ launchKey, phase })),
    [
      { launchKey: LAUNCH, phase: 'plan' },
      { launchKey: LAUNCH, phase: 'implement' },
    ],
  );
});

test('handed off passes', async () => {
  for (const handoff of ['plan-reported', 'waiting', 'pr-armed', 'item-closed']) {
    const r = await conductorRepo();
    writeMark(r, { ...openMark(), handoff });
    assert.equal(await call(r, turnEnd()), null, `${handoff} passes`);
    assert.equal(existsSync(sessionPath(r)), false, `${handoff} records nothing`);
  }
});

test('a step- handoff passes', async () => {
  for (const handoff of ['step-done', 'step-question', 'step-waiting', 'step-stopped']) {
    const r = await conductorRepo();
    writeMark(r, { ...openMark(), handoff });
    assert.equal(await call(r, turnEnd()), null, `${handoff} passes`);
    assert.equal(existsSync(sessionPath(r)), false, `${handoff} records nothing`);
  }
});

test('no mark passes', async () => {
  const r = await conductorRepo();
  assert.equal(await call(r, turnEnd()), null);
  assert.equal(existsSync(sessionPath(r)), false, 'nothing is written');
});

test('subagent passes', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  assert.equal(await call(r, turnEnd(), { agentId: 'sub' }), null, 'only the main agent blocks');
  assert.equal(existsSync(sessionPath(r)), false, 'a subagent records nothing');
});

test('background passes', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  assert.equal(await call(r, turnEnd(1)), null, 'running subagents pass');
  assert.equal(existsSync(sessionPath(r)), false, 'nothing is recorded');
});

test('switched on without a rule passes', async () => {
  const r = await repo();
  writeMark(r, openMark());
  assert.equal(await call(r, turnEnd()), null, 'a mark with no rule blocks nothing');
  assert.equal(existsSync(sessionPath(r)), false, 'nothing is written');
});

test('no rule listing a predicate needs no git common dir', async () => {
  const r = await tempDir();
  cleanups.push(r.cleanup);
  assert.equal(await call(r, turnEnd()), null, 'a switched-on predicate with no rule passes');
  assert.equal(existsSync(stateDirOf(r)), false, 'nothing is written');
});

test('not switched on passes', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  assert.equal(await call(r, turnEnd(), { config: { stops: [FINALIZE] } }), null);
  assert.equal(existsSync(sessionPath(r)), false, 'nothing is written');
});

test('malformed mark rejects', async () => {
  const r = await conductorRepo();
  writeMark(r, { ...openMark(), handoff: 'done' });
  await assert.rejects(call(r, turnEnd()), StopError);
  assert.equal(existsSync(sessionPath(r)), false, 'nothing is written');
});

test('unarmed session still blocks for the conductor', async () => {
  const r = await conductorRepo({}, sessionWith({}));
  writeMark(r, openMark());
  const out = await call(r, turnEnd());
  assert.ok(out?.block, 'the conductor predicate does not depend on the apply flag');
  assert.equal(runStopsOf(r).length, 1);
});

test('release re-arms', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  const out = await call(r, turnEnd());
  assert.ok(out?.block);
  assert.equal(runStopsOf(r).length, 1);
  await out.release();
  assert.deepEqual(runStopsOf(r), [], 'the release removes the run stop record');
  assert.ok((await call(r, turnEnd()))?.block, 'the same phase blocks again');
});

test('both predicates join', async () => {
  const r = await conductorRepo(
    {
      '.agents/hooked-rules/z-finalize.md': FINALIZE_RULE,
      [changePath('add-x', 'apply.md')]: APPLY,
    },
    sessionWith({ changes: ['add-x'], applied: true }),
  );
  writeMark(r, openMark());
  const out = await call(r, turnEnd());
  assert.ok(out?.block);
  assert.equal(
    out.block,
    `${conductorLine(LAUNCH, 'plan')}\n\n${CONDUCTOR_TEXT}\n\n${stopLine('add-x')}\n\n${FINALIZE_TEXT}`,
    'the conductor part comes first, then the finalize part',
  );
  assert.equal(finalizeOf(r).length, 1, 'one finalize record');
  assert.equal(finalizeOf(r)[0].key.split('\0')[0], 'add-x');
  assert.equal(runStopsOf(r).length, 1, 'one run stop record');
  await out.release();
  assert.deepEqual(stored(r).stops, [], 'the one release removes both records');
});

test('a finalize part needs a finalize rule', async () => {
  const r = await conductorRepo(
    { [changePath('add-x', 'apply.md')]: APPLY },
    sessionWith({ changes: ['add-x'], applied: true }),
  );
  writeMark(r, openMark());
  const out = await call(r, turnEnd(), { config: { stops: [CONDUCTOR] } });
  assert.ok(out?.block);
  assert.equal(
    out.block,
    `${conductorLine(LAUNCH, 'plan')}\n\n${CONDUCTOR_TEXT}`,
    'the switched-off predicate contributes no part',
  );
  assert.deepEqual(finalizeOf(r), [], 'the switched-off predicate records nothing');
  assert.equal(runStopsOf(r).length, 1, 'the conductor phase is still recorded');
});

test('only the unrecorded part blocks', async () => {
  const seeded = { stop: 'conductor-phase-open', key: `${LAUNCH}\0plan`, id: 'seed-id' };
  const r = await conductorRepo(
    {
      '.agents/hooked-rules/z-finalize.md': FINALIZE_RULE,
      [changePath('add-x', 'apply.md')]: APPLY,
    },
    sessionWith({ changes: ['add-x'], applied: true }, [seeded]),
  );
  writeMark(r, openMark());
  const out = await call(r, turnEnd());
  assert.ok(out?.block);
  assert.equal(out.block, `${stopLine('add-x')}\n\n${FINALIZE_TEXT}`, 'the recorded phase contributes no part');
  await out.release();
  const state = stored(r);
  assert.deepEqual(state.stops, [seeded], 'the finalize record is released and the seeded run stop record left alone');
});

test('mark in a sibling worktree only', async () => {
  const r = await conductorRepo();
  const worktree = join(r.dir, '.git', 'worktrees', 't1');
  mkdirSync(join(worktree, 'agent-harness'), { recursive: true });
  writeFileSync(join(worktree, 'gitdir'), `${join(r.dir, 'wt')}/.git\n`);
  writeFileSync(join(worktree, 'agent-harness', 'conductor-run.json'), JSON.stringify(openMark()));
  assert.equal(await call(r, turnEnd()), null, "another worktree's mark does not hold this checkout");
  assert.equal(existsSync(sessionPath(r)), false, 'nothing is written');
});

test('older session file keeps its fields', async () => {
  const seeded = sessionWith({ changes: ['add-x'], applied: true });
  const r = await conductorRepo({}, seeded);
  writeMark(r, openMark());
  assert.ok((await call(r, turnEnd()))?.block);
  const after = stored(r);
  assert.deepEqual(after.plugins, seeded.plugins, 'the slot is kept');
  assert.deepEqual(
    runStopsOf(r).map(({ launchKey, phase }: any) => ({ launchKey, phase })),
    [{ launchKey: LAUNCH, phase: 'plan' }],
  );
});

test('lock held at turn end', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  const held = await holdLock(sessionDirOf(r));
  try {
    await assert.rejects(call(r, turnEnd()), (error: any) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'the session lock could not be won in time');
      return true;
    });
  } finally {
    await held.release();
  }
  assert.deepEqual(existsSync(sessionPath(r)) ? stored(r).stops : [], [], 'no run stop record is written');
});

test('the 40 newest run records are kept', async () => {
  const records = Array.from({ length: 40 }, (_, i) => ({
    stop: 'conductor-phase-open',
    key: `other/r#${i} attempt 1\0plan`,
    id: `id-${i}`,
  }));
  const r = await conductorRepo({}, sessionWith({}, records));
  writeMark(r, openMark());
  assert.ok((await call(r, turnEnd()))?.block);
  const runStops = runStopsOf(r);
  assert.equal(runStops.length, 40, 'the write keeps 40 records');
  assert.equal(
    runStops.some((record: any) => record.id === 'id-0'),
    false,
    'the oldest record is dropped',
  );
  assert.equal(runStops[0].id, 'id-1', 'the rest keep their order');
  assert.equal(runStops.at(-1).launchKey, LAUNCH, 'the new record is the newest');
  assert.equal(runStops.at(-1).phase, 'plan');
});

// ---- the owner claim (spec "Run owner record", "Run owner claim") --------------------------------

// The owner record a claim by `s1` writes for the mark on disk: the mark's fields and identity with
// the event's host.
const claimedOwner = (mark: string) => {
  const info = statSync(mark);
  return {
    launchKey: LAUNCH,
    phase: 'plan',
    mark: { ino: info.ino, mtimeMs: info.mtimeMs, size: info.size },
    host: 'claude-code',
    sessionId: 's1',
  };
};

// An event's value, or its rejection text, so a claim that changes the result cannot hide behind it.
async function settled(promise: Promise<any>) {
  try {
    return { value: await promise };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

test('the task thread claims its mark write', async () => {
  const r = await conductorRepo();
  rewriteMark(r, openMark());
  await call(r, toolAfter());
  assert.deepEqual(readOwner(r), claimedOwner(markPath(r)));
});

test('a linked-worktree claim lands beside its mark', async () => {
  const r = await conductorRepo();
  const gitdir = join(r.dir, '.git', 'worktrees', 't1');
  await r.write('wt/.git', `gitdir: ${gitdir}\n`);
  await r.write('wt/.agents/hooked-rules/repo-conductor-run.md', CONDUCTOR_RULE);
  const mark = join(gitdir, 'agent-harness', 'conductor-run.json');
  rewriteMark(r, openMark(), mark);
  const before = readFileSync(mark);
  await call(r, toolAfter(), { repoRoot: join(r.dir, 'wt') });
  const ownerFile = join(gitdir, 'agent-harness', 'conductor-run.owner.json');
  assert.deepEqual(JSON.parse(readFileSync(ownerFile, 'utf8')), claimedOwner(mark));
  assert.deepEqual(readFileSync(mark), before, "the mark's bytes are unchanged");
});

test('a matching record is not replaced by another session', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  await call(r, toolAfter());
  await call(r, toolAfter(), { sessionId: 'rev' });
  assert.equal(readOwner(r).sessionId, 's1', "a reviewer's shell call leaves the claim alone");
});

test('a mark with no rule listing the predicate claims nothing', async () => {
  const r = await repo();
  writeMark(r, openMark());
  await call(r, toolAfter(), { config: { stops: [CONDUCTOR] } });
  assert.equal(existsSync(ownerPath(r)), false, 'the predicate is switched on but no rule lists it');
});

test('a rewritten mark is claimed by a new session', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  await call(r, toolAfter());
  assert.equal(readOwner(r).sessionId, 's1');
  rewriteMark(r, openMark());
  await call(r, toolAfter(), { sessionId: 's2' });
  assert.equal(readOwner(r).sessionId, 's2', 'a restarted task thread claims its rewritten mark');

  rewriteMark(r, openMark('implement'));
  await call(r, toolAfter(), { sessionId: 's3' });
  assert.equal(readOwner(r).sessionId, 's3', 'the implement phase is claimed again');
  assert.equal(readOwner(r).phase, 'implement');
});

test('no claim outside a successful main-context shell call', async () => {
  const r = await conductorRepo();
  writeMark(r, openMark());
  const cases: [string, any, ContextOptions][] = [
    ['ok false', { ...toolAfter(), ok: false }, {}],
    ['a subagent', toolAfter(), { agentId: 'sub' }],
    ['a non-shell tool', { ...toolAfter(), tool: { name: 'Edit', kind: 'edit', input: {} } }, {}],
    ['an unlisted predicate', toolAfter(), { config: { stops: [FINALIZE] } }],
    ['a missing session id', toolAfter(), { sessionId: '' }],
    ['an expired event', toolAfter(), { deadline: Date.now() - 1 }],
  ];
  for (const [name, event, opts] of cases) {
    await call(r, event, opts);
    assert.equal(existsSync(ownerPath(r)), false, name);
  }
});

test('claim errors are dropped', async () => {
  const r = await conductorRepo();
  mkdirSync(dirname(markPath(r)), { recursive: true });
  writeFileSync(markPath(r), 'not json');
  const withoutMark = await conductorRepo();
  assert.deepEqual(
    await settled(call(r, toolAfter())),
    await settled(call(withoutMark, toolAfter())),
    'a damaged mark leaves the tool.after result as deliver alone gives it',
  );
  assert.equal(existsSync(ownerPath(r)), false, 'a damaged mark claims nothing');
});

test("a rules-folder error is deliver's alone", async () => {
  const files = { '.agents/hooked-rules': 'x' };
  const r = await repo(files);
  writeMark(r, openMark());
  const plain = await repo(files);
  writeMark(plain, openMark());
  const claimed = await settled(call(r, toolAfter()));
  const delivered = await settled(call(plain, toolAfter(), { config: { stops: [FINALIZE] } }));
  assert.deepEqual(claimed, delivered, 'the tool.after settles exactly as deliver alone does');
  assert.equal(existsSync(ownerPath(r)), false, 'a rules-folder error claims nothing');
});

// ---- the owner check at turn end (spec "Conductor-phase-open predicate: owned elsewhere",
// "Conductor-phase-open predicate: turn ends that pass") ------------------------------------------

// An armed session state, as arming and the `openspec --change` calls would have left it.
const armedState = () => sessionWith({ changes: ['add-x'], applied: true });

test('a nested reviewer is not held', async () => {
  const r = await conductorRepo();
  rewriteMark(r, openMark());
  await call(r, toolAfter());
  assert.equal(await call(r, turnEnd(), { sessionId: 'rev' }), null, 'a reviewer ends its turn normally');
  assert.equal(existsSync(sessionPath(r, 'rev')), false, 'a reviewer records nothing');
  const held = await holdLock(sessionDirOf(r, 'rev'));
  try {
    assert.equal(await call(r, turnEnd(), { sessionId: 'rev' }), null, 'the reviewer takes no session lock');
  } finally {
    await held.release();
  }
});

test('the owner is held', async () => {
  const r = await conductorRepo();
  rewriteMark(r, openMark());
  await call(r, toolAfter());
  const out = await call(r, turnEnd());
  assert.ok(out !== null, 'the owner is held');
  assert.equal(out.block, `${conductorLine(LAUNCH, 'plan')}\n\n${CONDUCTOR_TEXT}`);
});

test('the same session on another host is not held', async () => {
  const r = await conductorRepo();
  rewriteMark(r, openMark());
  await call(r, toolAfter());
  const out = await call(r, { ...turnEnd(), host: 'opencode' }, { host: 'opencode' });
  assert.equal(out, null, 'the run is owned elsewhere');
  assert.equal(existsSync(sessionPath(r, 's1', 'opencode')), false, 'the other host records nothing');
});

test('implement phase blocks again after its claim', async () => {
  const r = await conductorRepo();
  rewriteMark(r, openMark());
  await call(r, toolAfter());
  assert.ok((await call(r, turnEnd()))?.block, 'the plan phase blocks');
  rewriteMark(r, openMark('implement'));
  await call(r, toolAfter());
  const out = await call(r, turnEnd());
  assert.ok(out !== null, 'the implement phase blocks again');
  assert.equal(out.block, `${conductorLine(LAUNCH, 'implement')}\n\n${CONDUCTOR_TEXT}`);
});

test('a broken owner record still blocks', async () => {
  const cases: [string, (mark: string) => string][] = [
    ['not json', () => 'not json'],
    ['another phase', (mark) => JSON.stringify({ ...claimedOwner(mark), phase: 'implement' })],
    [
      'another mark',
      (mark) => {
        const owner = claimedOwner(mark);
        return JSON.stringify({ ...owner, mark: { ...owner.mark, ino: owner.mark.ino + 1 } });
      },
    ],
  ];
  for (const [name, record] of cases) {
    const r = await conductorRepo();
    rewriteMark(r, openMark());
    mkdirSync(dirname(ownerPath(r)), { recursive: true });
    writeFileSync(ownerPath(r), record(markPath(r)));
    const out = await call(r, turnEnd(), { sessionId: 'rev' });
    assert.ok(out !== null, name);
    assert.equal(out.block, `${conductorLine(LAUNCH, 'plan')}\n\n${CONDUCTOR_TEXT}`, name);
    assert.equal(stored(r, 'rev').stops.length, 1, name);
  }
});

test('finalize still applies to a non-owner', async () => {
  const r = await conductorRepo(
    {
      '.agents/hooked-rules/z-finalize.md': FINALIZE_RULE,
      [changePath('add-x', 'apply.md')]: APPLY,
    },
    armedState(),
  );
  rewriteMark(r, openMark());
  await call(r, toolAfter());
  seed(r, armedState(), 'rev');
  const out = await call(r, turnEnd(), { sessionId: 'rev' });
  assert.ok(out !== null, 'the finalize predicate still blocks');
  assert.equal(out.block, `${stopLine('add-x')}\n\n${FINALIZE_TEXT}`, 'the finalize part alone');
  assert.equal(
    stored(r, 'rev').stops.some((record: any) => record.stop === 'conductor-phase-open'),
    false,
    'the non-owner records no run stop',
  );
});
