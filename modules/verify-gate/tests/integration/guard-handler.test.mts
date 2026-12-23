// What the hooks tell an agent about a flagged pass, and whose accept command they deny, in both
// forms of the config.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { fingerprintFile } from '../../src/verify-gate/lib/edits.mts';
import { acquireGateLock, sessionStateDir } from '../../../hook-runtime/api/lib/state.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import {
  edit,
  editBefore,
  fire,
  markAgentEdited,
  proofCtx,
  shellBefore,
  turnEnd,
  verifyRepo,
  type FireOptions,
  type VerifyRepo,
} from '../../../../tests/support/verify.mts';

const load = (name: string) => import(pathToFileURL(join(ASSETS.verifyGate, name)).href);
const { createVerifyHandler } = await load('handler.mjs');
const { flaggedText, FLAGGED_STALE } = await load('lib/guard.mjs');
const { ACCEPT_DENIED } = await load('lib/flagged.mjs');
const handler = createVerifyHandler();

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

interface Form {
  r: VerifyRepo;
  what: string;
  breaks(): void;
  mends(): void;
}

const FILES = { 'src/a.js': 'a\n', 'a.test.js': '1\n' };
const ledger = (r: VerifyRepo) => join(r.gitDir, 'agent-harness', 'verify-gate', 'sessions', 'claude-code-s1');

const forms: Record<string, () => Promise<Form>> = {
  single: async () => {
    const r = await verifyRepo({ files: FILES });
    cleanups.push(r.cleanup);
    r.git('checkout', '-q', '-b', 'work');
    return { r, what: `sh ${r.script}`, breaks: () => r.fail(), mends: () => r.pass() };
  },
  tiered: async () => {
    const r = await tieredRepo(FILES);
    cleanups.push(r.cleanup);
    return { r, what: 'turn-end', breaks: () => r.on('unit', 'exit 1'), mends: () => r.on('unit', '') };
  },
};

const end = async (f: Form, options: FireOptions = {}, background = 0) => {
  const fired = await fire(handler, f.r, turnEnd(background), options);
  return fired;
};
const charges = (f: Form) => f.r.blocks()?.charges.length ?? 0;
const rewrite = (f: Form, text = '2\n') => f.r.write('a.test.js', text);
const said = (f: Form, labels = ['a.test.js']) => flaggedText(f.what, { labels, values: {}, key: '' });

// A turn end that fails, then a rewritten test with a command that passes.
async function rewritten(f: Form, options: FireOptions = {}) {
  markAgentEdited(f.r, options);
  f.breaks();
  await end(f, options);
  f.mends();
  await rewrite(f);
}

for (const [name, make] of Object.entries(forms)) {
  test(`${name}: a flagged turn end blocks once for the same content`, async () => {
    const f = await make();
    await rewritten(f);
    const before = charges(f);
    const first = await end(f);
    assert.equal(first.result.block, said(f));
    assert.equal(first.result.stale, FLAGGED_STALE);
    assert.ok(first.traced.some((t: any) => JSON.stringify(t).includes('flagged')));
    assert.equal(charges(f), before + 1);

    const second = await end(f);
    assert.deepEqual(second.result, { context: said(f) });
    assert.equal(charges(f), before + 1);

    await rewrite(f, '3\n');
    assert.equal((await end(f)).result.block, said(f));
  });

  test(`${name}: a flagged turn end reports flagged_files`, async () => {
    const f = await make();
    await rewritten(f);
    const records: any[] = [];
    const ctx = { ...proofCtx(f.r), trace: () => {}, report: (batch: any[]) => records.push(...batch) } as any;
    await handler.handle(turnEnd(), ctx);
    assert.equal(records.length, 1);
    const { status, flagged_files, block_n } = records[0].fields;
    assert.deepEqual({ status, flagged_files, block_n }, { status: 'passed', flagged_files: 1, block_n: undefined });
  });

  test(`${name}: a released flagged block is charged again`, async () => {
    const f = await make();
    await rewritten(f);
    const { result } = await end(f);
    await result.release();
    assert.equal((await end(f)).result.block, said(f));
  });

  test(`${name}: a flagged tick is a notice`, async () => {
    const f = await make();
    const tasks = 'openspec/changes/x/tasks.md';
    await f.r.write(tasks, '- [ ] 1.2 Write the thing\n');
    await rewritten(f);
    const before = charges(f);
    await fire(handler, f.r, editBefore([tasks]));
    await f.r.write(tasks, '- [x] 1.2 Write the thing\n');
    const { result } = await fire(handler, f.r, edit([tasks]));
    const lead = `a task was ticked. Ticked: "1.2 Write the thing" in ${tasks}. `;
    assert.equal(result.context, flaggedText(f.what, { labels: ['a.test.js'], values: {}, key: '' }, lead));
    assert.equal(charges(f), before);
  });

  test(`${name}: no charge without edits, with running subagents or a busy ledger`, async () => {
    const f = await make();
    await rewritten(f);
    const before = charges(f);
    assert.deepEqual((await end(f, {}, 1)).result, { context: said(f) });
    assert.deepEqual((await end(f, { agentId: 'reader' })).result, { context: said(f) });
    const held = acquireGateLock(join(ledger(f.r), 'ledger'))!;
    assert.deepEqual((await end(f)).result, { context: said(f) });
    held.release();
    assert.equal(charges(f), before);
  });

  test(`${name}: the session's block cap covers a flagged turn end`, async () => {
    const f = await make();
    await rewritten(f);
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, key: `k${i}`, confirmed: true }));
    mkdirSync(ledger(f.r), { recursive: true });
    writeFileSync(join(ledger(f.r), 'blocks.json'), JSON.stringify({ version: 1, charges: ten }));
    assert.deepEqual((await end(f)).result, { context: said(f) });
  });

  test(`${name}: a failing turn end blocks although its baseline cannot be written`, async () => {
    const f = await make();
    mkdirSync(join(f.r.gitDir, 'agent-harness', 'verify-gate', 'guard.json'), { recursive: true });
    markAgentEdited(f.r);
    f.breaks();
    assert.match((await end(f)).result.block, /failed \(attempt 1 of 3\)/);
    rmSync(join(f.r.gitDir, 'agent-harness', 'verify-gate', 'guard.json'), { recursive: true });
  });
}

const CLI = 'node .agents/harness/verify-gate/cli.mjs';
const ACCEPTS = [
  `${CLI} accept --reason x`,
  `${CLI}  accept --reason x`,
  `node ".agents/harness/verify-gate/cli.mjs" accept --reason x`,
  `${CLI} \\\n  accept --reason x`,
];
const OTHERS = [`${CLI} run`, `${CLI} accepted`, `${CLI} check`];

const call = async (r: VerifyRepo, command: string, agentId = 'main') =>
  (await fire(handler, r, shellBefore('c', command), { agentId })).result;
const fingerprinted = (r: VerifyRepo, agentId = 'main') =>
  existsSync(
    fingerprintFile(
      sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host: 'claude-code', sessionId: 's1', agentId }),
      'c',
    ),
  );

test('an agent that edited cannot accept', async () => {
  const { r } = await forms.single!();
  markAgentEdited(r);
  for (const command of ACCEPTS) assert.deepEqual(await call(r, command), { deny: ACCEPT_DENIED }, command);
  assert.equal(fingerprinted(r), false);
  for (const command of OTHERS) assert.equal(await call(r, command), null, command);
});

test('a root cannot accept after its subagent edited, an unmarked subagent can', async () => {
  const { r } = await forms.single!();
  markAgentEdited(r, { agentId: 'writer' });
  assert.deepEqual(await call(r, ACCEPTS[0]!), { deny: ACCEPT_DENIED });
  assert.equal(await call(r, ACCEPTS[0]!, 'reader'), null);
});
