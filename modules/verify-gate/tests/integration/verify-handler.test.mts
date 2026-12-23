// The verify gate handler in process (design D5): edit, ticked task and turn-end triggers, the
// call-scoped before-images, bounded blocks with the charge ledger, failure identity, handover,
// pass record rules and contention.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeClock, untilPending } from '../../../../tests/support/clock.mts';
import { directSpawn, HANG_GUARD_MS, runNode, until } from '../../../../tests/support/process.mts';
import {
  edit,
  editBefore,
  fire,
  markAgentEdited,
  proofCtx,
  shellAfter,
  shellBefore,
  turnEnd,
  verifyRepo,
} from '../../../../tests/support/verify.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import { stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the gate's 2 s git calls.
stretchChildTimeouts();

const vg = (f: any) => import(pathToFileURL(join(ASSETS.verifyGate, f)).href);
const handlerMod = await vg('handler.mjs');
const { createVerifyHandler, failureKey, normalizeTail, runGate } = handlerMod;
const { acquireGateLock } = await vg('lib/state.mjs');
const { isEdited } = await vg('lib/edits.mjs');
const { localLock, POLL_MS } = await vg('lib/gate.mjs');
const { toEvent } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'claude-adapter.mjs')).href);
const { toToolEvent } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'opencode-adapter.mjs')).href);

const h = createVerifyHandler();
const cleanups: any[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});
const sleep = (ms: any) => new Promise((r) => setTimeout(r, ms));

const TASKS = 'openspec/changes/x/tasks.md';
const TASKS_TEXT =
  '## 1. Work\n\n- [x] 1.1 Done already\n- [ ] 1.2 Write the thing\n- [ ] 1.3 Test the thing\n- [x] 1.4 Also done\n';
const tick = (text: any, key: any) => text.replace(`- [ ] ${key}`, `- [x] ${key}`);

async function repo(opts = {}) {
  const r = await verifyRepo({
    files: { [TASKS]: TASKS_TEXT, 'src/a.js': 'a\n', 'docs/notes.md': '- [ ] note\n' },
    ...opts,
  });
  cleanups.push(r.cleanup);
  return r;
}

// A tool call: before-image, the change, then tool.after.
async function call(r: any, before: any, change: any, afterEvent: any, opts: any = {}) {
  await fire(h, r, before, opts);
  await change();
  return fire(h, r, afterEvent, opts);
}
const tickCall = (r: any, key = '1.2 Write the thing', callId = 'c1', opts = {}) =>
  call(
    r,
    editBefore([TASKS], callId),
    () => r.write(TASKS, tick(readFileSync(join(r.dir, TASKS), 'utf8'), key)),
    edit([TASKS], callId),
    opts,
  );

// ---- edit trigger -------------------------------------------------------------------------------

test('edit runs the command with VERIFY_TRIGGER=edit and VERIFY_FILE', async () => {
  const r = await repo();
  await r.write('src/a.js', 'b\n');
  const { result, traced } = await fire(h, r, edit(['src/a.js']));
  assert.equal(result, null);
  assert.deepEqual(traced, ['ran']);
  const log = r.log();
  assert.equal(log.length, 1);
  assert.equal(log[0].trigger, 'edit');
  assert.equal(log[0].file, 'src/a.js');
});

test('edit failure returns context naming the file', async () => {
  const r = await repo();
  r.fail('lint: bad thing\n');
  await r.write('src/a.js', 'b\n');
  const { result } = await fire(h, r, edit(['src/a.js']));
  assert.match(result.context, /^verify: sh .*verify\.sh failed after the edit of src\/a\.js/);
  assert.match(result.context, /lint: bad thing/);
});

test('an edit pass writes no pass record', async () => {
  const r = await repo();
  await r.write('src/a.js', 'b\n');
  await fire(h, r, edit(['src/a.js']));
  assert.equal(r.passRecord(), null);
});

// ---- editFiles ----------------------------------------------------------------------------------

function counting() {
  const calls: any = { n: 0 };
  const spawn = (argv: any, opts: any) => {
    calls.n++;
    return directSpawn(argv, opts);
  };
  return { spawn, calls };
}
const tsRepo = (config = { editFiles: ['**/*.ts'] }) => repo({ config });

test('editFiles: an edit outside it spawns nothing', async () => {
  const r = await tsRepo();
  await r.write('docs/notes.md', 'x\n');
  const { spawn, calls } = counting();
  const { result, traced } = await fire(h, r, edit(['docs/notes.md']), { spawn });
  assert.equal(result, null);
  assert.deepEqual(traced, ['edit-skipped']);
  assert.equal(calls.n, 0);
  assert.equal(r.log().length, 0);
});

test('editFiles: edits inside it run', async () => {
  const r = await tsRepo();
  await r.write('src/a.ts', 'a\n');
  await r.write('root.ts', 'a\n');
  const { traced } = await fire(h, r, edit(['src/a.ts', 'root.ts']));
  assert.deepEqual(traced, ['ran']);
  assert.deepEqual(
    r.log().map((l) => [l.trigger, l.file]),
    [
      ['edit', 'src/a.ts'],
      ['edit', 'root.ts'],
    ],
  );
});

test('editFiles: a mixed call runs only matching files', async () => {
  const r = await tsRepo();
  await r.write('src/a.ts', 'a\n');
  await fire(h, r, edit(['src/a.ts', 'README.md']));
  assert.equal(r.log().length, 1);
  assert.equal(r.log()[0].file, 'src/a.ts');
});

test('editFiles: dot segments in a pattern are ignored', async () => {
  const r = await tsRepo({ editFiles: ['./src/**/*.ts'] });
  await r.write('src/a.ts', 'a\n');
  await fire(h, r, edit(['src/a.ts']));
  assert.equal(r.log().length, 1);
});

test('editFiles: a backslash in a file name is not a separator', async () => {
  const r = await tsRepo({ editFiles: ['src/*.ts'] });
  await r.write('src\\a.ts', 'a\n');
  const { spawn, calls } = counting();
  const { traced } = await fire(h, r, edit(['src\\a.ts']), { spawn });
  assert.deepEqual(traced, ['edit-skipped']);
  assert.equal(calls.n, 0);
});

test('editFiles: a tick outside it still runs the task check', async () => {
  const r = await tsRepo();
  await tickCall(r);
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
});

test('editFiles: a tool.after with no files traces nothing', async () => {
  const r = await tsRepo();
  const { spawn, calls } = counting();
  const { result, traced } = await fire(h, r, edit([]), { spawn });
  assert.equal(result, null);
  assert.deepEqual(traced, []);
  assert.equal(calls.n, 0);
});

test('editFiles: an unset command still fails the gate', async () => {
  const r = await tsRepo();
  await r.setConfig({ command: undefined });
  await assert.rejects(fire(h, r, edit(['docs/notes.md'])), /set verify-gate\.command/);
});

test('editFiles: a shell call is unchanged', async () => {
  const r = await tsRepo();
  await call(r, shellBefore('sh1'), () => r.write(TASKS, tick(TASKS_TEXT, '1.3 Test the thing')), shellAfter('sh1'));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
});

test('no editFiles: a Markdown edit runs as before', async () => {
  const r = await repo();
  await r.write('docs/notes.md', 'x\n');
  const { traced } = await fire(h, r, edit(['docs/notes.md']));
  assert.deepEqual(traced, ['ran']);
  assert.equal(r.log().length, 1);
  assert.equal(r.log()[0].file, 'docs/notes.md');
});

test('edit pass with output returns a passed note naming the file', async () => {
  const r = await repo();
  r.setOut('eslint --fix rewrote src/a.js\n');
  await r.write('src/a.js', 'b\n');
  const { result, traced } = await fire(h, r, edit(['src/a.js']));
  assert.match(
    result.context,
    /^verify: sh .*verify\.sh passed after the edit of src\/a\.js:\n\neslint --fix rewrote src\/a\.js\n$/,
  );
  assert.deepEqual(traced, ['ran']);
  assert.equal(r.passRecord(), null);
});

test('silent and whitespace-only edit passes return null', async () => {
  const r = await repo();
  await r.write('src/a.js', 'b\n');
  assert.equal((await fire(h, r, edit(['src/a.js']))).result, null);
  r.setOut('  \n\n');
  await r.write('src/a.js', 'c\n');
  assert.equal((await fire(h, r, edit(['src/a.js'], 'c-edit2'))).result, null);
  assert.equal(r.log().length, 2);
});

test('long pass output keeps the last 60 lines', async () => {
  const r = await repo();
  r.setOut(Array.from({ length: 100 }, (_, i) => `${i + 1}\n`).join(''));
  await r.write('src/a.js', 'b\n');
  const { result } = await fire(h, r, edit(['src/a.js']));
  const kept = Array.from({ length: 60 }, (_, i) => `${41 + i}\n`).join('');
  assert.equal(result.context, `verify: sh ${r.script} passed after the edit of src/a.js:\n\n${kept}`);
});

test('stderr-only pass is shown', async () => {
  const r = await repo();
  writeFileSync(r.script, "#!/bin/sh\necho 'note on stderr' >&2\n");
  await r.write('src/a.js', 'b\n');
  const { result } = await fire(h, r, edit(['src/a.js']));
  assert.equal(result.context, `verify: sh ${r.script} passed after the edit of src/a.js:\n\nnote on stderr\n`);
});

test('two edited files: pass note before the failure, in file order', async () => {
  const r = await repo();
  writeFileSync(
    r.script,
    '#!/bin/sh\nif [ "$VERIFY_FILE" = "docs/notes.md" ]; then echo "E1 bad"; exit 1; fi\necho "ok a"\n',
  );
  await r.write('src/a.js', 'b\n');
  await r.write('docs/notes.md', '- [ ] changed\n');
  const { result } = await fire(h, r, edit(['src/a.js', 'docs/notes.md']));
  assert.equal(
    result.context,
    `verify: sh ${r.script} passed after the edit of src/a.js:\n\nok a\n\n\n` +
      `verify: sh ${r.script} failed after the edit of docs/notes.md: exit code 1.\n\nE1 bad\n`,
  );
});

test('passing tick and turn end with output add nothing', async () => {
  const r = await repo();
  r.setOut('progress: all good\n');
  assert.equal((await tickCall(r)).result, null);
  await r.write('src/a.js', 'b\n');
  assert.equal((await fire(h, r, turnEnd())).result, null);
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task', 'turn-end'],
  );
});

// ---- ticked tasks -------------------------------------------------------------------------------

test('tick in a matching tasks.md runs a full run with VERIFY_TRIGGER=task and skips the edit run', async () => {
  const r = await repo();
  const { result } = await tickCall(r);
  assert.equal(result, null);
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
  assert.equal(r.log()[0].file, '<unset>');
  assert.equal(r.passRecord().trigger, 'task');
});

test('tick failure context starts "verify: a task was ticked"', async () => {
  const r = await repo();
  r.fail();
  const { result } = await tickCall(r);
  assert.match(result.context, /^verify: a task was ticked while verification fails\./);
  assert.match(result.context, /E101 something broke/);
});

test('tick in docs/notes.md runs only the edit run', async () => {
  const r = await repo();
  await call(r, editBefore(['docs/notes.md']), () => r.write('docs/notes.md', '- [x] note\n'), edit(['docs/notes.md']));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['edit'],
  );
});

test('a sed -i tick after a shell tool.after runs a task run', async () => {
  const r = await repo();
  const { result } = await call(
    r,
    shellBefore('sh1'),
    () => r.write(TASKS, tick(TASKS_TEXT, '1.3 Test the thing')),
    shellAfter('sh1'),
  );
  assert.equal(result, null);
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
});

test('a shell call that ticks nothing runs nothing', async () => {
  const r = await repo();
  await call(r, shellBefore('sh1'), () => r.write('src/a.js', 'z\n'), shellAfter('sh1'));
  assert.deepEqual(r.log(), []);
});

test('a new tasks file created ticked runs only the edit run', async () => {
  const r = await repo();
  const y = 'openspec/changes/y/tasks.md';
  await call(r, editBefore([y], 'w1'), () => r.write(y, '- [x] 1.1 Done\n'), edit([y], 'w1'));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['edit'],
  );
});

test('an added done item is not a tick', async () => {
  const r = await repo();
  await call(r, editBefore([TASKS], 'w1'), () => r.write(TASKS, `${TASKS_TEXT}- [x] 9.9 New\n`), edit([TASKS], 'w1'));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['edit'],
  );
});

test('a shell tool.before and tool.after are matched by tool.callId (Claude tool_use_id, OpenCode id)', async () => {
  const claudeFix = (name: any) =>
    JSON.parse(
      readFileSync(new URL(`../../../../tests/support/fixtures/claude/${name}.json`, import.meta.url), 'utf8'),
    );
  const ocFix = (name: any) =>
    JSON.parse(
      readFileSync(new URL(`../../../../tests/support/fixtures/opencode/${name}.json`, import.meta.url), 'utf8'),
    );
  for (const host of ['claude', 'opencode']) {
    const r = await repo();
    const ev = (type: any, callId: any) => {
      if (host === 'claude') {
        const p = claudeFix(type === 'tool.before' ? 'PreToolUse-Bash' : 'PostToolUse-Bash');
        p.tool_use_id = callId;
        p.cwd = r.dir;
        return toEvent(p, r.dir).event;
      }
      const input = ocFix(type === 'tool.before' ? 'execute.before-shell' : 'execute.after-shell-completed');
      input.id = callId;
      return toToolEvent(type, input, r.dir);
    };
    await fire(h, r, ev('tool.before', 'X'));
    await r.write(TASKS, tick(TASKS_TEXT, '1.2 Write the thing'));
    await fire(h, r, ev('tool.before', 'Y')); // begins after the tick: no transition for Y
    await fire(h, r, ev('tool.after', 'Y'));
    assert.deepEqual(r.log(), [], `${host}: Y saw no tick`);
    await fire(h, r, ev('tool.after', 'X'));
    assert.deepEqual(
      r.log().map((l) => l.trigger),
      ['task'],
      `${host}: X's own before-image shows the tick`,
    );
  }
});

test('an edit during another run waits for the lock and its failure reaches the model', async () => {
  const r = await repo();
  r.fail('lint: nope\n');
  const clock = fakeClock(Date.now());
  const gh = createVerifyHandler({ clock });
  const held = acquireGateLock(r.toolDir);
  assert.ok(held);
  try {
    await r.write('src/a.js', 'b\n');
    const run = fire(gh, r, edit(['src/a.js']));
    await untilPending(clock, 1); // the gate's lock wait is sleeping on the clock
    assert.deepEqual(r.log(), [], 'the gate had not started its run while the lock was held');
    held.release();
    await clock.advance(POLL_MS); // one poll step: the gate takes the lock and runs
    const { result } = await run;
    assert.match(result.context, /failed after the edit of src\/a\.js/);
    assert.match(result.context, /lint: nope/);
  } finally {
    held.release();
  }
});

test('a contended run whose deadline passes reports that nothing was checked', async () => {
  const r = await repo();
  const held = acquireGateLock(r.toolDir);
  try {
    const { result, traced } = await fire(h, r, turnEnd(), { budgetMs: 1800 });
    assert.equal(result.context, 'verify: verification already running; nothing was checked.');
    assert.deepEqual(traced, ['contended']);
    assert.deepEqual(r.log(), []);
  } finally {
    held.release();
  }
});

test('a task tick found while another run holds the gate reports contention', async () => {
  const r = await repo();
  const held = acquireGateLock(r.toolDir);
  try {
    await fire(h, r, editBefore([TASKS], 'c1'));
    await r.write(TASKS, tick(TASKS_TEXT, '1.2 Write the thing'));
    const { result, traced } = await fire(h, r, edit([TASKS], 'c1'), { budgetMs: 1800 });
    assert.equal(result.context, 'verify: verification already running; nothing was checked.');
    assert.deepEqual(traced, ['contended']);
    assert.deepEqual(r.log(), []);
  } finally {
    held.release();
  }
});

test("interleaved agents: a subagent's tick is detected once, and the root's later edit of the same file does not re-detect it", async () => {
  const r = await repo();
  const sub = { agentId: 'agent-1' };
  await fire(h, r, editBefore([TASKS], 'sub1'), sub);
  await fire(h, r, editBefore([TASKS], 'root1')); // root begins before the child's tick lands
  await r.write(TASKS, tick(TASKS_TEXT, '1.2 Write the thing'));
  await fire(h, r, edit([TASKS], 'sub1'), sub);
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
  await r.write(TASKS, `${readFileSync(join(r.dir, TASKS), 'utf8')}\nA note.\n`);
  await fire(h, r, edit([TASKS], 'root1'));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task', 'edit'],
    'the root call reports no second tick',
  );
  await call(
    r,
    editBefore([TASKS], 'root2'),
    () => r.write(TASKS, `${readFileSync(join(r.dir, TASKS), 'utf8')}More.\n`),
    edit([TASKS], 'root2'),
  );
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task', 'edit', 'edit'],
  );
});

test('a tick moved from one hunk to another is detected', async () => {
  const r = await repo();
  const moved =
    '## 1. Work\n\n- [x] 1.1 Done already\n- [ ] 1.3 Test the thing\n- [x] 1.4 Also done\n\n## 2. Later\n\n- [x] 1.2 Write the thing\n';
  await call(r, editBefore([TASKS], 'm1'), () => r.write(TASKS, moved), edit([TASKS], 'm1'));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
});

test("a child's tick followed by an overlapping root shell call that began earlier reports the tick once", async () => {
  const r = await repo();
  await fire(h, r, shellBefore('rootsh')); // long root shell call starts
  await sleep(5);
  await tickCall(r, '1.2 Write the thing', 'child1', { agentId: 'child' });
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
  const { result, traced } = await fire(h, r, shellAfter('rootsh'));
  assert.equal(result, null);
  assert.deepEqual(traced, [], 'the root shell call detects no tick, so it starts no task run at all');
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
    'the root shell call does not report it again',
  );
});

test('two real ticks of one label: the overlapping shell call still reports one tick', async () => {
  const r = await repo({ files: { [TASKS]: '- [ ] A\n- [ ] A\n', 'src/a.js': 'a\n' } });
  await fire(h, r, shellBefore('rootsh'));
  await sleep(5);
  await call(r, editBefore([TASKS], 'child1'), () => r.write(TASKS, '- [x] A\n- [ ] A\n'), edit([TASKS], 'child1'), {
    agentId: 'child',
  });
  await r.write(TASKS, '- [x] A\n- [x] A\n');
  r.fail();
  const { result } = await fire(h, r, shellAfter('rootsh'));
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task', 'task'],
  );
  assert.equal(result.context.split(`"A" in ${TASKS}`).length - 1, 1, result.context);
});

test("an untick between sessions followed by a whole-file Write tick is detected from the call's before-image", async () => {
  const r = await repo();
  await tickCall(r, '1.2 Write the thing', 'c1', { sessionId: 's1' });
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task'],
  );
  await r.write(TASKS, TASKS_TEXT); // the user unticks between sessions
  await sleep(5);
  await fire(h, r, { type: 'session.start', host: 'claude-code', afterCompact: false }, { sessionId: 's2' });
  await call(
    r,
    editBefore([TASKS], 'w2'),
    () => r.write(TASKS, tick(TASKS_TEXT, '1.2 Write the thing')),
    edit([TASKS], 'w2'),
    { sessionId: 's2' },
  );
  assert.deepEqual(
    r.log().map((l) => l.trigger),
    ['task', 'task'],
  );
});

test('session.start creates the worktree tasks snapshot if absent', async () => {
  const r = await repo();
  await fire(h, r, { type: 'session.start', host: 'claude-code', afterCompact: false });
  const snap = JSON.parse(readFileSync(join(r.toolDir, 'tasks.json'), 'utf8'));
  assert.equal(snap.version, 1);
  assert.deepEqual(snap.files[TASKS]['1.2 Write the thing'], { ticked: 0, unticked: 1, ticks: [] });
});

test('session.start records a tasks.md the ** pattern matches at zero depth', async () => {
  const r = await repo({
    files: { [TASKS]: TASKS_TEXT, 'tasks.md': '- [ ] root item\n' },
    config: { taskFiles: ['**/tasks.md'] },
  });
  await fire(h, r, { type: 'session.start', host: 'claude-code', afterCompact: false });
  const snap = JSON.parse(readFileSync(join(r.toolDir, 'tasks.json'), 'utf8'));
  assert.deepEqual(snap.files['tasks.md']['root item'], { ticked: 0, unticked: 1, ticks: [] });
  assert.ok(snap.files[TASKS], 'the nested tasks.md is found too');
});

test('a before-image with no tool.after is deleted after one hour', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, shellBefore('denied'));
  const old = join(ctx.stateDir!, 'calls', 'denied.json');
  assert.ok(existsSync(old));
  const past = new Date(Date.now() - 2 * 3600 * 1000);
  utimesSync(old, past, past);
  await fire(h, r, shellBefore('next'));
  assert.equal(existsSync(old), false);
  assert.ok(existsSync(join(ctx.stateDir!, 'calls', 'next.json')));
  await fire(h, r, shellAfter('next'));
  assert.equal(existsSync(join(ctx.stateDir!, 'calls', 'next.json')), false, 'a matched before-image is removed');
});

// ---- turn end and bounded blocks ---------------------------------------------------------------

test('turn end failure blocks with attempt 1 of 3', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  const { result, traced } = await fire(h, r, turnEnd());
  assert.match(result.block, /^verify: sh .*verify\.sh failed \(attempt 1 of 3\)/);
  assert.match(result.block, /E101 something broke/);
  assert.equal(typeof result.ack, 'function');
  assert.equal(typeof result.release, 'function');
  assert.deepEqual(traced, ['ran']);
  assert.equal(r.log()[0].trigger, 'turn-end');
  assert.equal(r.blocks().charges.length, 1);
  await result.ack();
  assert.equal(r.blocks().charges[0].confirmed, true);
});

test('release refunds the charge', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  await result.release();
  assert.deepEqual(r.blocks().charges, []);
});

test('a failing turn end carries the stale text', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  assert.match(
    result.stale,
    /^verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again\. sh .*verify\.sh failed: /,
  );
  assert.match(result.stale, /E101 something broke/);
  assert.doesNotMatch(result.stale, /attempt|Fix the failure/);
});

test('the limit notice carries the stale text', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  r.setTouch('src/generated.txt');
  for (let i = 1; i <= 3; i++)
    assert.match((await fire(h, r, turnEnd())).result.block, new RegExp(`attempt ${i} of 3`));
  const { result } = await fire(h, r, turnEnd());
  assert.ok(result.context && result.stale);
  assert.match(result.context, /still failing after 3 blocks/);
  assert.match(result.stale, /next turn end checks again\. sh .*verify\.sh failed: /);
  assert.match(result.stale, /E101 something broke/);
  assert.doesNotMatch(result.stale, /attempt|still failing|Fix the failure/);
});

test('the busy-ledger notice carries the stale text', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  const busyLedger = {
    acquire: async (dir: any) => (dir.endsWith('ledger') ? null : localLock.acquire(dir)),
  };
  const { result } = await fire(h, r, turnEnd(), { lock: busyLedger });
  assert.ok(result.context && result.stale);
  assert.match(result.context, /block counter was busy/);
  assert.match(result.stale, /next turn end checks again\. sh .*verify\.sh failed: /);
});

test('(guard) a passing turn end carries no stale', async () => {
  const r = await repo();
  const { result, traced } = await fire(h, r, turnEnd());
  assert.deepEqual(traced, ['ran']);
  assert.ok(r.passRecord());
  assert.equal(result?.stale, undefined);
});

test('(guard) the background notice carries no stale', async () => {
  const r = await repo();
  r.fail();
  const { result } = await fire(h, r, turnEnd(1));
  assert.match(result.context, /^verify: sh .*verify\.sh fails while 1 subagent\(s\) still run/);
  assert.equal(result.stale, undefined);
});

test('(guard) a skipped or contended turn end carries no stale', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  const skipped = await fire(h, r, turnEnd());
  assert.equal(skipped.result, null);
  assert.deepEqual(skipped.traced, ['no-change']);
  assert.equal((skipped.result as any)?.stale, undefined);
  const held = acquireGateLock(r.toolDir);
  try {
    const contended = await fire(h, r, turnEnd(), { budgetMs: 600 });
    assert.deepEqual(contended.traced, ['contended']);
    assert.match(contended.result.context, /verification already running/);
    assert.equal(contended.result.stale, undefined);
  } finally {
    held.release();
  }
});

test('(guard) a changed count in the tail is a new failure', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail('3 failed\n');
  r.setTouch('src/generated.txt');
  for (let i = 1; i <= 3; i++)
    assert.match((await fire(h, r, turnEnd())).result.block, new RegExp(`attempt ${i} of 3`));
  r.fail('2 failed\n');
  assert.match((await fire(h, r, turnEnd())).result.block, /attempt 1 of 3/);
});

test('(guard) a pass does not reset the count', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  for (let i = 1; i <= 3; i++)
    assert.match((await fire(h, r, turnEnd())).result.block, new RegExp(`attempt ${i} of 3`));
  r.pass();
  await r.write('src/a.js', 'after the blocks\n');
  assert.equal((await fire(h, r, turnEnd())).result, null);
  r.fail();
  await r.write('src/a.js', 'after the pass\n');
  assert.match((await fire(h, r, turnEnd())).result.context, /still failing after 3 blocks/);
});

test('a root turn end with background 1 runs and returns the background notice, not a block, and does not count', async () => {
  const r = await repo();
  r.fail();
  const { result } = await fire(h, r, turnEnd(1));
  assert.equal(result.block, undefined);
  assert.match(
    result.context,
    /^verify: sh .*verify\.sh fails while 1 subagent\(s\) still run; verification runs again at the next turn end\./,
  );
  assert.match(result.context, /E101/);
  assert.equal(r.log().length, 1);
  assert.deepEqual(r.blocks()?.charges ?? [], []);
});

test("a subagent's failing turn end is blocked", async () => {
  const r = await repo();
  markAgentEdited(r, { agentId: 'agent-7' });
  r.fail();
  const { result } = await fire(h, r, turnEnd(0), { agentId: 'agent-7' });
  assert.match(result.block, /attempt 1 of 3/);
});

test('the fourth turn end with the same failure passes with the notice, even with an unrelated edit before each', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  for (let i = 1; i <= 3; i++) {
    await r.write('src/a.js', `edit ${i}\n`);
    const { result } = await fire(h, r, turnEnd());
    assert.match(result.block, new RegExp(`attempt ${i} of 3`));
  }
  await r.write('src/a.js', 'edit 4\n');
  const { result } = await fire(h, r, turnEnd());
  assert.equal(result.block, undefined);
  assert.match(result.context, /^verify: still failing after 3 blocks; continuing\./);
  assert.match(result.context, /cli\.mjs run/);
  assert.equal(r.log().length, 4, 'the command still runs each time');
});

test('a different failure gets its own three blocks; E101 then E202 are two failures', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail('E101 broke\n');
  for (let i = 1; i <= 3; i++)
    assert.match((await fire(h, r, turnEnd())).result.block, new RegExp(`attempt ${i} of 3`));
  r.fail('E202 broke\n');
  assert.match((await fire(h, r, turnEnd())).result.block, /attempt 1 of 3/);
});

test('a changing temp path in the output is one failure', async () => {
  const r = await repo();
  markAgentEdited(r);
  for (let i = 1; i <= 4; i++) {
    r.fail(`cannot open ${join(tmpdir(), `run-${i}-x`, 'out.json')}: missing\n`);
    const { result } = await fire(h, r, turnEnd());
    if (i < 4) assert.match(result.block, new RegExp(`attempt ${i} of 3`));
    else assert.match(result.context, /still failing after 3 blocks/);
  }
});

test('after 10 blocks in total the gate only notifies', async () => {
  const r = await repo();
  markAgentEdited(r);
  for (let i = 0; i < 10; i++) {
    r.fail(`failure ${'abcdefghij'[i]}\n`);
    assert.match((await fire(h, r, turnEnd())).result.block, /attempt 1 of 3/);
  }
  r.fail('failure k\n');
  const { result } = await fire(h, r, turnEnd());
  assert.equal(result.block, undefined);
  assert.match(result.context, /^verify: still failing after 10 blocks; continuing\./);
});

test('maxBlocks 9 in config still blocks at most 3 times; maxBlocks 1 blocks once', async () => {
  const r = await repo({ config: { maxBlocks: 9 } });
  markAgentEdited(r);
  r.fail();
  for (let i = 1; i <= 3; i++)
    assert.match((await fire(h, r, turnEnd())).result.block, new RegExp(`attempt ${i} of 3`));
  assert.match((await fire(h, r, turnEnd())).result.context, /still failing after 3 blocks/);
  const r1 = await repo({ config: { maxBlocks: 1 } });
  markAgentEdited(r1);
  r1.fail();
  assert.match((await fire(h, r1, turnEnd())).result.block, /attempt 1 of 1/);
  assert.match((await fire(h, r1, turnEnd())).result.context, /still failing after 1 blocks/);
});

test("a subagent's two blocks and the root's one block on the same failure exhaust the session's limit", async () => {
  const r = await repo();
  markAgentEdited(r, { agentId: 'sub' });
  markAgentEdited(r, { sessionId: 's2' });
  r.fail();
  assert.match((await fire(h, r, turnEnd(), { agentId: 'sub' })).result.block, /attempt 1 of 3/);
  assert.match((await fire(h, r, turnEnd(), { agentId: 'sub' })).result.block, /attempt 2 of 3/);
  assert.match((await fire(h, r, turnEnd())).result.block, /attempt 3 of 3/);
  assert.match((await fire(h, r, turnEnd(), { agentId: 'sub' })).result.context, /still failing/);
  assert.match((await fire(h, r, turnEnd())).result.context, /still failing/);
  // another session has its own count
  assert.match((await fire(h, r, turnEnd(), { sessionId: 's2' })).result.block, /attempt 1 of 3/);
});

test('a missing command binary blocks with a text naming it', async () => {
  const r = await repo({ config: { command: ['no-such-verify-bin-xyz', '--all'] } });
  markAgentEdited(r);
  const { result } = await fire(h, r, turnEnd());
  assert.match(result.block, /^verify: no-such-verify-bin-xyz --all failed \(attempt 1 of 3\)/);
  assert.match(result.block, /could not start no-such-verify-bin-xyz/);
});

test('an unset command gives a failure naming the config key', async () => {
  const r = await repo({ config: { command: [] } });
  await assert.rejects(fire(h, r, turnEnd()), /set verify-gate\.command/);
});

// ---- failure identity ---------------------------------------------------------------------------

test('failureKey: exact argv, exit status with signal name, normalized tail', () => {
  const root = '/work/repo';
  const base = { argv: ['npm', 'test'], exitKind: 'exit', code: 1, signal: null, tail: 'E101 at /work/repo/a.js\n' };
  const k = (o: any) => failureKey({ ...base, ...o }, root);
  assert.equal(k({}), k({ tail: 'E101 at /work/repo/a.js\n' }));
  assert.notEqual(k({}), k({ tail: 'E202 at /work/repo/a.js\n' }));
  assert.notEqual(k({}), k({ argv: ['npm', 'test', '--'] }));
  assert.notEqual(
    k({ exitKind: 'signal', code: null, signal: 'SIGSEGV' }),
    k({ exitKind: 'signal', code: null, signal: 'SIGABRT' }),
  );
  assert.notEqual(k({}), k({ code: 2 }));
  assert.equal(k({ tail: '# duration_ms 845.2\nok\n' }), k({ tail: '# duration_ms 12.3\nok\n' }));
});

test('normalizeTail replaces only volatile fields', () => {
  const root = '/work/repo';
  const n = (s: any) => normalizeTail(s, root);
  assert.equal(n('/work/repo/src/a.js:3:7'), '<root>/src/a.js:3:7');
  assert.equal(n('  duration_ms: 12.3'), '  <dur>');
  assert.equal(n('# duration_ms 845.2'), '# <dur>');
  assert.equal(n(`see ${join(tmpdir(), 'abc123', 'f.txt')} now`), 'see <tmp> now');
  assert.equal(n('at 2026-11-25T10:11:12.345Z and 10:11:12'), 'at <time> and <time>');
  assert.equal(n('took 12.3s (450 ms) 3 sec 2m'), 'took <dur> (<dur>) <dur> <dur>');
  assert.equal(n('ptr 0x7ffde4 sha deadbeef1234'), 'ptr <hex> sha <hex>');
  assert.equal(n('code 12345678 and E101'), 'code 12345678 and E101');
});

// ---- handover and pass record -------------------------------------------------------------------

test('handover for each trigger: VERIFY_TRIGGER, VERIFY_FILE only for edit, VERIFY_BASE the merge-base, changed list', async () => {
  const r = await repo();
  const mainSha = r.git('rev-parse', 'HEAD').trim();
  r.git('checkout', '-q', '-b', 'feat');
  await r.write('src/b.js', 'b\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'feat');
  await r.write('src/a.js', 'modified\n');
  await fire(h, r, edit(['src/a.js']));
  await r.write('src/a.js', 'modified again\n');
  await tickCall(r);
  await r.write('src/a.js', 'modified thrice\n');
  await fire(h, r, turnEnd());
  const log = r.log();
  assert.deepEqual(
    log.map((l) => l.trigger),
    ['edit', 'task', 'turn-end'],
  );
  assert.deepEqual(
    log.map((l) => l.file),
    ['src/a.js', '<unset>', '<unset>'],
  );
  for (const l of log) {
    assert.equal(l.base, mainSha);
    assert.equal(l.changedPath, join(r.toolDir, 'changed.txt'));
    assert.ok(l.changed!.includes('src/a.js'), `changed list ${l.changed}`);
    assert.ok(l.changed!.includes('src/b.js'), 'committed since the base');
  }
});

test('git rm --cached of an unchanged file puts it in the changed list', async () => {
  const r = await repo();
  r.git('rm', '-q', '--cached', 'docs/notes.md');
  await r.write('src/a.js', 'x\n');
  await fire(h, r, edit(['src/a.js']));
  assert.ok(r.log()[0].changed!.includes('docs/notes.md'));
});

test('unchanged tree after a full pass: the command is not run, for each of the three triggers', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  assert.equal(r.log().length, 1);
  assert.ok(r.passRecord());
  const t = await fire(h, r, turnEnd());
  assert.equal(t.result, null);
  assert.deepEqual(t.traced, ['no-change']);
  const e = await fire(h, r, edit(['src/a.js'])); // an edit that wrote nothing
  assert.equal(e.result, null);
  assert.deepEqual(e.traced, ['no-change']);
  // task: the before-image predates the tick, and a full pass covers the ticked content first
  await fire(h, r, editBefore([TASKS], 'late'));
  await r.write(TASKS, tick(TASKS_TEXT, '1.2 Write the thing'));
  await fire(h, r, turnEnd());
  assert.equal(r.log().length, 2);
  const k = await fire(h, r, edit([TASKS], 'late'));
  assert.equal(k.result, null);
  assert.deepEqual(k.traced, ['no-change']);
  assert.equal(r.log().length, 2, 'no new log line');
});

test('edit pass then turn-end failure on the same content: the turn-end run blocks and verify-pass fails', async () => {
  const r = await repo();
  await r.write('src/a.js', 'b\n');
  await fire(h, r, edit(['src/a.js']));
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  assert.match(result.block, /attempt 1 of 3/);
  assert.match(await h.proofs['verify-pass'](proofCtx(r)), /^verify-pass: no full pass yet/);
});

test('a tree changed during the run writes no pass record', async () => {
  const r = await repo();
  r.setTouch('src/generated.txt');
  const { result } = await fire(h, r, turnEnd());
  assert.equal(result, null);
  assert.equal(r.passRecord(), null);
});

test('a full failure deletes the pass record', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  assert.ok(r.passRecord());
  r.fail();
  await r.write('src/a.js', 'c\n');
  await fire(h, r, turnEnd());
  assert.equal(r.passRecord(), null);
});

// A process group is gone when signalling it finds no member left.
function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

test('a timed-out handler (signal aborted) writes no pass record', { timeout: HANG_GUARD_MS }, async () => {
  const r = await repo();
  const pidFile = join(r.gitDir, 'aborted.pid');
  writeFileSync(r.script, `#!/bin/sh\necho $$ > "${pidFile}"\nsleep 30\n`);
  chmodSync(r.script, 0o755);
  const clock = fakeClock(Date.now());
  const gh = createVerifyHandler({ clock });
  const ac = new AbortController();
  const run = fire(gh, r, turnEnd(), { signal: ac.signal });
  // A whole line: an empty read is pid 0, and `kill(-0)` would signal the test's own group.
  await until(
    () => existsSync(pidFile) && readFileSync(pidFile, 'utf8').endsWith('\n'),
    HANG_GUARD_MS,
    'the verify command to start',
  );
  const pid = Number(readFileSync(pidFile, 'utf8'));
  cleanups.push(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {}
  });
  ac.abort(new Error('deadline'));
  // Drive whatever the aborted run left on the clock — the settle polls, including the SIGKILL
  // escalation at 5 s — until it settles. The wait is a hang guard, and the run's group is gone by
  // the time it is over.
  let settled = false;
  run.then(
    () => (settled = true),
    () => (settled = true),
  );
  await until(
    async () => {
      await clock.advance(100);
      return settled;
    },
    HANG_GUARD_MS,
    'the aborted run to settle',
  );
  const { result } = await run;
  assert.equal(result, null);
  assert.equal(groupAlive(pid), false, 'the run group ended');
  assert.equal(r.passRecord(), null);
  const lock = acquireGateLock(r.toolDir);
  assert.ok(lock, 'the gate lock was released');
  lock.release();
});

test('runGate: a run whose deadline passes while waiting reports contended', async () => {
  const r = await repo();
  const clock = fakeClock(Date.now());
  const held = acquireGateLock(r.toolDir);
  try {
    const out = runGate({
      repoRoot: r.dir,
      trigger: 'turn-end',
      config: JSON.parse(readFileSync(join(r.dir, '.agents/harness.json'), 'utf8'))['verify-gate'],
      stateDir: r.toolDir,
      deadline: clock.now() + 600,
      clock,
    });
    await untilPending(clock, 1); // the lock wait is sleeping on the clock
    await clock.advance(600); // past the deadline
    const result = await out;
    assert.equal(result.status, 'contended');
    assert.equal(result.text, 'verify: verification already running; nothing was checked.');
  } finally {
    held.release();
  }
});

test('a concurrent proof read during a run returns "verification is running" or a valid result, never a crash', async () => {
  const r = await repo();
  r.setSleep(3);
  const run = fire(h, r, turnEnd());
  await sleep(400);
  const v = await h.proofs['verify-pass'](proofCtx(r));
  assert.ok(
    v === null || /^verify-pass: (verification is running|no full pass yet|the content changed)/.test(v),
    String(v),
  );
  await run;
  assert.equal(await h.proofs['verify-pass'](proofCtx(r)), null);
});

test('the handler declares its interface', () => {
  assert.equal(h.name, 'verify-gate');
  assert.deepEqual(h.events, ['session.start', 'tool.before', 'tool.after', 'turn.end']);
  assert.deepEqual(h.timeouts, { 'tool.after': 910000, 'turn.end': 910000 });
  assert.equal(h.manual, 'Run node .agents/harness/verify-gate/cli.mjs run by hand.');
  assert.equal(typeof h.proofs['verify-pass'], 'function');
  assert.equal(handlerMod.default.name, 'verify-gate');
  assert.deepEqual(handlerMod.CONFIG_KEYS, [
    'command',
    'base',
    'taskFiles',
    'editFiles',
    'testFiles',
    'timeoutSeconds',
    'maxBlocks',
    'gates',
  ]);
  assert.deepEqual(handlerMod.REQUIRED_KEYS, [], 'a section has command or gates');
  assert.equal(typeof h.proofs['verify-task-end-pass'], 'function');
  assert.deepEqual(createVerifyHandler({ timeoutSeconds: 5 }).timeouts, { 'tool.after': 15000, 'turn.end': 15000 });
});

test('configHash without editFiles matches 0.1.2', async () => {
  const { configHash } = await vg('lib/gate.mjs');
  const s = { command: ['x'] };
  assert.equal(configHash(s), '4af7534d293897869cc73e3c84170b91d8bd2d6adc2d27f4d3a80b755b2d530e');
  assert.notEqual(configHash({ ...s, editFiles: ['**/*.ts'] }), configHash(s));
  assert.notEqual(configHash({ ...s, editFiles: ['a'] }), configHash({ ...s, editFiles: ['b'] }));
});

test('the edit, run and key functions are injectable', async () => {
  const r = await repo();
  const calls: any[] = [];
  const fake = createVerifyHandler({
    runCommand: async (o: any) => {
      calls.push(o.env.VERIFY_TRIGGER);
      return { code: 0, exitKind: 'exit', signal: null, timedOut: false, spawnError: null, tail: '' };
    },
  });
  await r.write('src/a.js', 'q\n');
  await fire(fake, r, edit(['src/a.js']));
  assert.deepEqual(calls, ['edit']);
  assert.deepEqual(r.log(), []);
  assert.ok(readdirSync(r.toolDir).includes('changed.txt'));
});

test('a busy block ledger says so instead of claiming the limit was reached', async () => {
  const r = await repo();
  markAgentEdited(r);
  r.fail();
  const busyLedger = {
    acquire: async (dir: any) => (dir.endsWith('ledger') ? null : localLock.acquire(dir)),
  };
  const { result } = await fire(h, r, turnEnd(), { lock: busyLedger });
  assert.match(result.context, /block counter was busy/);
  assert.doesNotMatch(result.context, /still failing after/);
});

test('the gate declares exactly the kinds it acts on', () => {
  const meta = JSON.parse(readFileSync(join(ASSETS.verifyGate, 'tool.json'), 'utf8'));
  assert.deepEqual(meta.tools, ['shell', 'edit']);
});

// ---- edit tracking ------------------------------------------------------------------------------

const markerOf = (ctx: any) => join(ctx.stateDir, 'edited');
const fpFiles = (ctx: any) => {
  const dir = join(ctx.stateDir, 'calls');
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.fp')) : [];
};

test('an edit with files marks the agent', async () => {
  const r = await repo();
  await r.write('src/a.js', 'b\n');
  const { ctx } = await fire(h, r, edit(['src/a.js']));
  assert.ok(existsSync(markerOf(ctx)));
});

test('an edit outside editFiles still marks the agent', async () => {
  const r = await repo({ config: { editFiles: ['**/*.ts'] } });
  const { ctx, traced } = await fire(h, r, edit(['docs/notes.md']));
  assert.deepEqual(traced, ['edit-skipped']);
  assert.ok(existsSync(markerOf(ctx)));
});

test('an edit with no files does not mark', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, edit([]));
  assert.equal(existsSync(markerOf(ctx)), false);
});

test('a shell call that writes a dirty file marks the agent', async () => {
  const r = await repo();
  await r.write('src/a.js', 'dirty\n');
  await fire(h, r, shellBefore('c9'));
  await r.write('src/a.js', 'dirty again, longer\n');
  const { ctx } = await fire(h, r, shellAfter('c9'));
  assert.ok(existsSync(markerOf(ctx)));
  assert.deepEqual(fpFiles(ctx), []);
});

test('a read-only shell call does not mark', async () => {
  const r = await repo();
  await fire(h, r, shellBefore('c8', 'ls'));
  const { ctx } = await fire(h, r, shellAfter('c8', 'ls'));
  assert.equal(existsSync(markerOf(ctx)), false);
  assert.deepEqual(fpFiles(ctx), []);
});

test('a shell after without a before-file marks the agent', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, shellAfter('c-none'));
  assert.ok(existsSync(markerOf(ctx)));
});

test('a marked agent takes no fingerprint', async () => {
  const r = await repo();
  await fire(h, r, edit(['src/a.js']));
  const argvs: string[][] = [];
  const spawn = ((argv: string[], opts: any) => {
    argvs.push(argv);
    return directSpawn(argv, opts);
  }) as typeof directSpawn;
  const { ctx } = await fire(h, r, shellBefore('c6'), { spawn });
  assert.deepEqual(argvs, [], 'no git call at all');
  assert.deepEqual(fpFiles(ctx), []);
});

test('a root takes no fingerprint once a subagent edited', async () => {
  const r = await repo();
  await fire(h, r, edit(['src/a.js']), { agentId: 'a1' });
  const { ctx } = await fire(h, r, shellBefore('c8'));
  assert.deepEqual(fpFiles(ctx), []);
});

test('a fingerprint of an unknown version counts as a change', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, shellBefore('c9'));
  const file = join(ctx.stateDir!, 'calls', fpFiles(ctx)[0]!);
  const fp = JSON.parse(readFileSync(file, 'utf8')).fp;
  writeFileSync(file, JSON.stringify({ version: 2, fp }));
  await fire(h, r, shellAfter('c9'));
  assert.ok(existsSync(markerOf(ctx)));
});

test('a pending fingerprint of an unknown version counts as a change', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, shellBefore('c10'));
  const file = join(ctx.stateDir!, 'calls', fpFiles(ctx)[0]!);
  const fp = JSON.parse(readFileSync(file, 'utf8')).fp;
  writeFileSync(file, JSON.stringify({ version: 2, fp }));
  r.fail();
  await fire(h, r, turnEnd());
  assert.ok(existsSync(markerOf(ctx)));
});

test('marks are per agent', async () => {
  const r = await repo();
  const sub = await fire(h, r, edit(['src/a.js']), { agentId: 'a1' });
  assert.ok(existsSync(markerOf(sub.ctx)));
  const main = await fire(h, r, turnEnd());
  assert.equal(isEdited(main.ctx.stateDir), false);
  assert.equal(isEdited(sub.ctx.stateDir), true);
});

test("another agent's write during a shell call marks the agent", async () => {
  const r = await repo();
  await fire(h, r, shellBefore('c7'), { agentId: 'rev' });
  await r.write('src/a.js', 'written by someone else\n');
  const { ctx } = await fire(h, r, shellAfter('c7'), { agentId: 'rev' });
  assert.ok(existsSync(markerOf(ctx)));
});

test('a shell merge on a clean tree marks the agent', async () => {
  const r = await repo();
  r.git('checkout', '-q', '-b', 'side');
  await r.write('src/b.js', 'b\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'side');
  r.git('checkout', '-q', 'main');
  await fire(h, r, shellBefore('c5', 'git merge side'));
  r.git('merge', '-q', '--ff-only', 'side');
  const { ctx } = await fire(h, r, shellAfter('c5', 'git merge side'));
  assert.ok(existsSync(markerOf(ctx)));
});

test('a fingerprint leaves the real index untouched', async () => {
  const r = await repo();
  const index = join(r.gitDir, 'index');
  const snap = () => ({ mtime: statSync(index).mtimeMs, bytes: readFileSync(index) });
  const before = snap();
  await sleep(20);
  await fire(h, r, shellBefore('c4', 'ls'));
  await fire(h, r, shellAfter('c4', 'ls'));
  const now = snap();
  assert.equal(now.mtime, before.mtime);
  assert.ok(now.bytes.equals(before.bytes));
});

// ---- the turn end blocks only an agent that edited ----------------------------------------------

const READ_ONLY = /^verify: sh .*verify\.sh fails, but this agent edited no files, so this turn end is not blocked\. /;

test('read-only session is not blocked', async () => {
  const r = await repo();
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  assert.match(result.context, READ_ONLY);
  assert.match(result.context, /E101 something broke/);
  assert.equal(result.block, undefined);
  assert.equal(result.stale, undefined);
  assert.deepEqual(r.blocks()?.charges ?? [], []);
  assert.equal(r.log().filter((e) => e.trigger === 'turn-end').length, 1);
  assert.match(await h.proofs['verify-pass'](proofCtx(r)), /^verify-pass: /);
});

test('read-only subagent is not blocked', async () => {
  const r = await repo();
  markAgentEdited(r, { agentId: 'impl' });
  r.fail();
  const { result } = await fire(h, r, turnEnd(), { agentId: 'rev' });
  assert.match(result.context, READ_ONLY);
  assert.equal(result.block, undefined);
});

test('root answers for its subagent edits', async () => {
  const r = await repo();
  markAgentEdited(r, { agentId: 'impl' });
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  assert.match(result.block, /attempt 1 of 3/);
});

test('an editing subagent is blocked', async () => {
  const r = await repo();
  markAgentEdited(r, { agentId: 'a1' });
  r.fail();
  const { result } = await fire(h, r, turnEnd(), { agentId: 'a1' });
  assert.match(result.block, /attempt 1 of 3/);
});

test('background notice wins over the read-only notice', async () => {
  const r = await repo();
  r.fail();
  const { result } = await fire(h, r, turnEnd(1));
  assert.match(result.context, /subagent\(s\) still run/);
  assert.equal(result.block, undefined);
});

test('an interrupted shell call that wrote counts as an edit', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, shellBefore('c5'));
  await r.write('src/a.js', 'written\n');
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  assert.match(result.block, /attempt 1 of 3/);
  assert.ok(existsSync(markerOf(ctx)));
  assert.deepEqual(fpFiles(ctx), []);
});

test('a denied shell call does not mark', async () => {
  const r = await repo();
  const { ctx } = await fire(h, r, shellBefore('c6'));
  r.fail();
  const { result } = await fire(h, r, turnEnd());
  assert.match(result.context, READ_ONLY);
  assert.equal(existsSync(markerOf(ctx)), false);
  assert.deepEqual(fpFiles(ctx), []);
});

test('a read-only notice adds no block fields to the run record', async () => {
  const r = await repo();
  r.fail();
  const records: any[] = [];
  const ctx = { ...proofCtx(r), report: (batch: any[]) => records.push(...batch) } as any;
  const result = await h.handle(turnEnd(), ctx);
  assert.match(result.context, READ_ONLY);
  assert.equal(records.length, 1);
  assert.equal(records[0].fields.trigger, 'turn-end');
  assert.equal(records[0].fields.block_n, undefined);
  assert.equal(records[0].fields.block_limit, undefined);
});

// ---- the tiered form ----------------------------------------------------------------------------

async function tiered(files: Record<string, string> = { [TASKS]: TASKS_TEXT, 'src/a.js': 'a\n' }) {
  const r = await tieredRepo(files);
  cleanups.push(r.cleanup);
  return r;
}
const chargesOf = (r: any) => r.blocks()?.charges ?? [];
const SESSION = ['agent-harness', 'verify-gate', 'sessions', 'claude-code-s1'];

test('tiered: an ordinary edit starts no command and marks the agent; ticks and turn ends run the fast level', async () => {
  const r = await tiered();
  await r.write('src/a.js', 'b\n');
  assert.equal((await fire(h, r, edit(['src/a.js']))).result, null);
  assert.deepEqual(r.ids(), []);
  await fire(h, r, shellBefore('c1'));
  await r.write(TASKS, tick(TASKS_TEXT, '1.2'));
  assert.equal((await fire(h, r, shellAfter('c1'))).result, null);
  const ticked = r.ran();
  assert.deepEqual(
    ticked.map((e) => [e.id, e.trigger, e.file]),
    [
      ['lint', 'task', '<unset>'],
      ['unit', 'task', '<unset>'],
    ],
  );
  assert.notEqual(ticked[0]!.phasesFile, '<unset>');
  await r.write('src/a.js', 'c\n');
  const { result, traced } = await fire(h, r, turnEnd());
  assert.equal(result, null);
  assert.deepEqual(traced, ['ran']);
  assert.deepEqual(
    r.ran().map((e) => [e.id, e.trigger, e.pending]),
    [
      ['lint', 'turn-end', ['src/a.js']],
      ['unit', 'turn-end', ['src/a.js']],
    ],
  );
  assert.deepEqual((await fire(h, r, turnEnd())).traced, ['no-change']);
  r.on('lint', 'exit 1');
  await r.write('src/a.js', 'd\n');
  assert.match((await fire(h, r, turnEnd())).result.block, /attempt 1 of 3/, 'the edit made this agent chargeable');
});

test('tiered: a turn end after a manual pass starts nothing', async () => {
  const r = await tiered();
  const cli = await runNode(join(ASSETS.verifyGate, 'cli.mjs'), ['run', '--repo', r.dir], { cwd: r.dir });
  assert.equal(cli.code, 0, cli.stderr);
  r.ran();
  assert.deepEqual((await fire(h, r, turnEnd())).traced, ['no-change']);
  assert.deepEqual(r.ids(), []);
});

test('tiered: a failing tick is a notice that names the first failed command and charges nothing', async () => {
  const r = await tiered();
  r.on('unit', 'echo "E5 broken"; exit 4');
  await fire(h, r, editBefore([TASKS]));
  await r.write(TASKS, tick(TASKS_TEXT, '1.2'));
  const { result } = await fire(h, r, edit([TASKS]));
  assert.equal(
    result.context,
    'verify: a task was ticked while verification fails. ' +
      `Ticked: "1.2 Write the thing" in ${TASKS}. unit failed: unit: exit code 4.\n\nE5 broken\n`,
  );
  assert.deepEqual(chargesOf(r), []);
});

test('tiered: commands that fail together are one block, and the remaining one keeps its count', async () => {
  const r = await tiered();
  markAgentEdited(r);
  r.on('lint', 'echo L1; exit 1');
  r.on('unit', 'echo U1; exit 2');
  const first = (await fire(h, r, turnEnd())).result;
  assert.equal(
    first.block,
    'verify: lint failed (attempt 1 of 3). Fix the failure before ending the turn: ' +
      'lint: exit code 1.\n\nL1\n\n\nunit: exit code 2.\n\nU1\n',
  );
  assert.equal(
    first.stale,
    'verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again. ' +
      'lint failed: lint: exit code 1.\n\nL1\n\n\nunit: exit code 2.\n\nU1\n',
  );
  r.on('lint', '');
  const second = (await fire(h, r, turnEnd())).result;
  assert.match(second.block, /^verify: unit failed \(attempt 2 of 3\)/);
  const charges = chargesOf(r);
  assert.equal(charges.length, 2, 'one ledger entry per turn');
  assert.equal(charges[0].keys.length, 2);
  assert.equal(charges[0].key, charges[0].keys[0]);
  assert.deepEqual(charges[1].keys, [charges[0].keys[1]]);
  await second.release();
  assert.equal(chargesOf(r).length, 1);
  await first.ack();
  assert.equal(chargesOf(r)[0].confirmed, true);
});

test('tiered: an exhausted command yields the block to one that can still block, then to the notice', async () => {
  const r = await tiered();
  await r.setSection({ ...r.section, maxBlocks: 2 });
  markAgentEdited(r);
  r.on('lint', 'exit 1');
  await fire(h, r, turnEnd());
  await fire(h, r, turnEnd());
  r.on('unit', 'exit 2');
  await r.write('src/a.js', 'b\n');
  const mixed = (await fire(h, r, turnEnd())).result;
  assert.match(mixed.block, /^verify: unit failed \(attempt 1 of 2\)/);
  assert.match(mixed.block, /lint: exit code 1\.\n\nunit: exit code 2\./);
  assert.match(mixed.stale, /unit failed: lint: exit code 1/);
  assert.doesNotMatch(mixed.stale, /attempt/);
  assert.match((await fire(h, r, turnEnd())).result.block, /^verify: unit failed \(attempt 2 of 2\)/);
  const done = (await fire(h, r, turnEnd())).result;
  assert.equal(done.block, undefined);
  assert.match(
    done.context,
    /^verify: still failing after 2 blocks; continuing\. Run node .* by hand\.\n\nlint failed: lint: /,
  );
});

test('tiered: entries of the single-command form count toward the session cap', async () => {
  const r = await tiered();
  markAgentEdited(r);
  const charges = Array.from({ length: 9 }, (_, i) => ({ id: `old-${i}`, key: `k${i}`, confirmed: true }));
  mkdirSync(join(r.gitDir, ...SESSION), { recursive: true });
  writeFileSync(join(r.gitDir, ...SESSION, 'blocks.json'), JSON.stringify({ version: 1, charges }));
  r.on('lint', 'exit 1');
  assert.match((await fire(h, r, turnEnd())).result.block, /attempt 1 of 3/);
  assert.match((await fire(h, r, turnEnd())).result.context, /still failing after 10 blocks/);
  assert.equal(chargesOf(r).length, 10);
});

test('tiered: read-only agents and running subagents get the uncharged notices', async () => {
  const r = await tiered();
  r.on('lint', 'exit 1');
  assert.match(
    (await fire(h, r, turnEnd())).result.context,
    /^verify: lint fails, but this agent edited no files, so this turn end is not blocked\. lint: exit code 1\./,
  );
  markAgentEdited(r);
  assert.match((await fire(h, r, turnEnd(2))).result.context, /^verify: lint fails while 2 subagent\(s\) still run;/);
  assert.deepEqual(chargesOf(r), []);
});

test('tiered: a blocked dependent uses up no attempt', async () => {
  const r = await tiered();
  r.section.gates['turn-end'].commands[1].dependsOn = ['lint'];
  await r.setSection(r.section);
  markAgentEdited(r);
  r.on('lint', 'exit 1');
  await fire(h, r, turnEnd());
  assert.equal(chargesOf(r)[0].keys.length, 1);
  assert.deepEqual(r.ids(), ['lint']);
});

// A run whose commands never finish in time: the clock jumps past every deadline while they run.
function expiring(result: Record<string, unknown> = {}, during: () => void = () => {}) {
  let ahead = 0;
  const clock = { now: () => Date.now() + ahead, setTimer: setTimeout, clearTimer: clearTimeout };
  const runCommand = async (opts: any) => {
    during();
    if (opts.argv[2] === 'unit') ahead = 3_600_000;
    const passed = { code: 0, exitKind: 'exit', signal: null, timedOut: false, spawnError: null, tail: '' };
    return opts.argv[2] === 'unit' ? { ...passed, code: null, exitKind: 'timeout', timedOut: true, ...result } : passed;
  };
  return createVerifyHandler({ clock, runCommand });
}
const TIMED_OUT =
  'Verification timed out. Run node .agents/harness/verify-gate/cli.mjs run task-end to retry with the longer budget.';

test('tiered: a fast timeout blocks against the level, publishes no sibling and is a notice on a tick', async () => {
  const r = await tiered();
  markAgentEdited(r);
  const { result, traced } = await fire(expiring(), r, turnEnd());
  assert.equal(
    result.block,
    `verify: deadline:turn-end failed (attempt 1 of 3). Fix the failure before ending the turn: ${TIMED_OUT}\n\nunit: timeout.`,
  );
  assert.match(result.stale, /deadline:turn-end failed: Verification timed out\.$/);
  assert.deepEqual(traced, ['timeout']);
  assert.deepEqual(chargesOf(r)[0].keys, ['deadline:turn-end']);
  await fire(h, r, editBefore([TASKS]));
  await r.write(TASKS, tick(TASKS_TEXT, '1.2'));
  const ticked = await fire(expiring(), r, edit([TASKS]));
  assert.match(
    ticked.result.context,
    /^verify: a task was ticked while verification fails\. .* deadline:turn-end failed: /,
  );
  assert.equal(chargesOf(r).length, 1);
  assert.match((await fire(expiring(), r, turnEnd())).result.block, /attempt 2 of 3/);
  assert.match((await fire(expiring(), r, turnEnd())).result.block, /attempt 3 of 3/);
  assert.match((await fire(expiring(), r, turnEnd())).result.context, /still failing after 3 blocks/);
  await fire(h, r, turnEnd());
  assert.deepEqual(r.ids(), ['lint', 'unit'], 'the sibling that finished in time runs again');
});

test('tiered: a timeout also shows what failed and what was still running', async () => {
  const r = await tiered();
  markAgentEdited(r);
  let ahead = 0;
  const clock = { now: () => Date.now() + ahead, setTimer: setTimeout, clearTimer: clearTimeout };
  const runCommand = async ({ argv }: any) => {
    const base = { signal: null, spawnError: null };
    if (argv[2] === 'lint') return { ...base, code: 1, exitKind: 'exit', timedOut: false, tail: 'LINT-ERROR' };
    ahead = 3_600_000;
    return { ...base, code: null, exitKind: 'timeout', timedOut: true, tail: 'HUNG-HERE' };
  };
  const { result } = await fire(createVerifyHandler({ clock, runCommand }), r, turnEnd());
  assert.ok(
    result.block.endsWith(`${TIMED_OUT}\n\nlint: exit code 1.\n\nLINT-ERROR\n\nunit: timeout.\n\nHUNG-HERE`),
    result.block,
  );
  assert.match(result.stale, /deadline:turn-end failed: Verification timed out\.$/);
  assert.deepEqual(chargesOf(r)[0].keys, ['deadline:turn-end']);
});

test('tiered: unusable input blocks with its remedy', async () => {
  const r = await tiered();
  markAgentEdited(r);
  await r.setSection({ ...r.section, base: 'nowhere' });
  const { result, traced } = await fire(h, r, turnEnd());
  assert.match(result.block, /^verify: input:base failed \(attempt 1 of 3\)\..*fetch it or correct verify-gate\.base/);
  assert.deepEqual(traced, ['input']);
  assert.deepEqual(chargesOf(r)[0].keys, ['input:base']);
});

test('tiered: moved input, contention and cancellation are never blocked or charged', async () => {
  const r = await tiered();
  markAgentEdited(r);
  r.on('unit', `echo late > "${join(r.dir, 'late.js')}"; exit 1`);
  const moved = await fire(h, r, turnEnd());
  assert.match(moved.result.context, /^verify: The content, HEAD, branch, base or config changed during verification;/);
  assert.deepEqual(moved.traced, ['unstable']);
  const held = await localLock.acquire(r.toolDir);
  const busy = await fire(h, r, turnEnd(), { budgetMs: 0 });
  await held.release();
  assert.deepEqual(busy.result, { context: 'verify: verification already running; nothing was checked.' });
  assert.deepEqual(busy.traced, ['contended']);
  const ctl = new AbortController();
  const gone = await fire(
    expiring({ exitKind: 'aborted' }, () => ctl.abort()),
    r,
    turnEnd(),
    { signal: ctl.signal },
  );
  assert.equal(gone.result.block, undefined);
  assert.deepEqual(gone.traced, ['aborted']);
  assert.deepEqual(chargesOf(r), []);
});

test('tiered: a busy block ledger says so', async () => {
  const r = await tiered();
  markAgentEdited(r);
  r.on('lint', 'exit 1');
  mkdirSync(join(r.gitDir, ...SESSION, 'ledger'), { recursive: true });
  const held = await localLock.acquire(join(r.gitDir, ...SESSION, 'ledger'));
  const { result } = await fire(h, r, turnEnd());
  await held.release();
  assert.match(
    result.context,
    /^verify: lint failed, and the block counter was busy, so this turn end is not blocked\./,
  );
});

test('tiered: an invalid graph fails the hook with the diagnosis', async () => {
  const r = await tiered();
  r.section.gates['turn-end'].commands[1].id = 'lint';
  await r.setSection(r.section);
  await assert.rejects(fire(h, r, turnEnd()), /duplicate command id "lint"/);
});

// The records a tiered turn end or tick hands to the runtime.
async function reported(handler: any, r: any, event: any, extra: Record<string, unknown> = {}) {
  const records: any[] = [];
  const ctx = { ...proofCtx(r), trace: () => {}, report: (batch: any[]) => records.push(...batch), ...extra } as any;
  const result = await handler.handle(event, ctx);
  return { result, fields: records.map((x) => x.fields) };
}

test('tiered: a turn end sends one record for the group, with the charged command and both phase files', async () => {
  const r = await tiered();
  markAgentEdited(r);
  const phase = (name: string) => `echo '{"phase":"${name}","ms":5,"ok":true}' >> "$VERIFY_PHASES_FILE"`;
  r.on('lint', `sleep 0.1; ${phase('lint')}; exit 1`);
  r.on('unit', `${phase('test')}; kill -9 $$`);
  const { fields } = await reported(h, r, turnEnd());
  assert.equal(fields.length, 1);
  const { duration_ms, ...rest } = fields[0];
  assert.ok(Number.isInteger(duration_ms));
  assert.deepEqual(rest, {
    trigger: 'turn-end',
    status: 'failed',
    exit_kind: 'exit',
    block_n: 1,
    phases: 'lint:5:1,test:5:1',
    time_source: 'receipt',
  });
});

test('tiered: an exhausted turn end reports the limit, a busy or read-only one no block field', async () => {
  const r = await tiered();
  await r.setSection({ ...r.section, maxBlocks: 1 });
  r.on('lint', 'exit 1');
  const readOnly = await reported(h, r, turnEnd());
  assert.equal('block_n' in readOnly.fields[0] || 'block_limit' in readOnly.fields[0], false);
  markAgentEdited(r);
  assert.equal((await reported(h, r, turnEnd())).fields[0].block_n, 1);
  assert.equal((await reported(h, r, turnEnd())).fields[0].block_limit, 1);
});

test('tiered: a tick reports its trigger, and unchanged, moved, contended and proof runs report nothing', async () => {
  const r = await tiered();
  await fire(h, r, editBefore([TASKS]));
  await r.write(TASKS, tick(TASKS_TEXT, '1.2'));
  const ticked = await reported(h, r, edit([TASKS]));
  assert.deepEqual(
    ticked.fields.map((f: any) => [f.trigger, f.status]),
    [['task', 'passed']],
  );
  assert.deepEqual((await reported(h, r, turnEnd())).fields, []);
  r.on('unit', `echo late > "${join(r.dir, 'late.js')}"`);
  await r.write('src/a.js', 'b\n');
  assert.deepEqual((await reported(h, r, turnEnd())).fields, []);
  const held = await localLock.acquire(r.toolDir);
  assert.deepEqual((await reported(h, r, turnEnd(), { deadline: Date.now() })).fields, []);
  await held.release();
  await h.proofs['verify-pass'](proofCtx(r));
});

test('tiered: a timeout after a command started is one failed timeout record', async () => {
  const r = await tiered();
  markAgentEdited(r);
  const { fields } = await reported(expiring(), r, turnEnd());
  assert.equal(fields.length, 1);
  assert.equal(fields[0].exit_kind, 'timeout');
  assert.equal(fields[0].status, 'failed');
  assert.equal(fields[0].block_n, 1);
});
