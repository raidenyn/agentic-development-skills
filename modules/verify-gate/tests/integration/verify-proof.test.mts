// The verify-pass proof (design D5 "Proof"): it holds exactly when pass.json matches the current
// content key and config.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { edit, fire, proofCtx, turnEnd, verifyRepo } from '../../../../tests/support/verify.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import { stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the gate's 2 s git calls.
stretchChildTimeouts();

const { createVerifyHandler } = await import(pathToFileURL(join(ASSETS.verifyGate, 'handler.mjs')).href);
const h = createVerifyHandler();
const proof = (r: any) => h.proofs['verify-pass'](proofCtx(r));
const cleanups: any[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function repo() {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  return r;
}

test('verify-pass holds after a full pass', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  assert.equal(await proof(r), null);
});

test('verify-pass holds after committing unchanged content', async () => {
  const r = await repo();
  await r.write('src/a.js', 'changed\n');
  await fire(h, r, turnEnd());
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'work');
  assert.equal(await proof(r), null);
});

test('verify-pass fails after an edit with "content changed"', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  await r.write('src/a.js', 'a\r\n');
  assert.equal(await proof(r), 'verify-pass: the content changed since the last pass');
});

test('verify-pass fails after a config change', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  await r.setConfig({ timeoutSeconds: 60 });
  assert.equal(await proof(r), 'verify-pass: the verify-gate config changed since the last pass');
});

test('adding editFiles alone invalidates the pass for the next run that reaches the gate', async () => {
  const r = await repo();
  const hk = createVerifyHandler({ contentKey: async () => ({ tree: 'T', stat: 'S', statMap: new Map() }) });
  await fire(hk, r, turnEnd());
  await r.setConfig({ editFiles: ['**/*.ts'] });
  assert.equal(
    await hk.proofs['verify-pass'](proofCtx(r)),
    'verify-pass: the verify-gate config changed since the last pass',
  );
  await r.write('docs/x.md', 'x\n');
  const before = r.log().length;
  let o = await fire(hk, r, edit(['docs/x.md']));
  assert.deepEqual(o.traced, ['edit-skipped']);
  assert.equal(r.log().length, before);
  o = await fire(hk, r, turnEnd());
  assert.deepEqual(o.traced, ['ran']);
  assert.equal(r.log().length, before + 1);
  assert.equal(await hk.proofs['verify-pass'](proofCtx(r)), null);
  o = await fire(hk, r, turnEnd());
  assert.deepEqual(o.traced, ['no-change']);
  assert.equal(r.log().length, before + 1);
});

test('verify-pass never holds after only edit runs', async () => {
  const r = await repo();
  await r.write('src/a.js', 'b\n');
  await fire(h, r, edit(['src/a.js']));
  await r.write('src/a.js', 'c\n');
  await fire(h, r, edit(['src/a.js']));
  assert.equal(r.log().length, 2);
  assert.equal(await proof(r), 'verify-pass: no full pass yet');
});

test('verify-pass fails after a full failure', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  r.fail();
  await r.write('src/a.js', 'z\n');
  await fire(h, r, turnEnd());
  assert.equal(await proof(r), 'verify-pass: no full pass yet');
});

// ---- the tiered form ----------------------------------------------------------------------------

const CLI = join(ASSETS.verifyGate, 'cli.mjs');
const TASK = 'verify-task-end-pass';
const { localLock } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'gate.mjs')).href);
const tierProof = (r: any, name = TASK) => h.proofs[name](proofCtx(r));
const verify = async (r: any, level: string) => {
  const out = await runNode(CLI, ['run', level, '--repo', r.dir], { cwd: r.dir });
  assert.equal(out.code, 0, out.stderr + out.stdout);
};
async function tiered() {
  const r = await tieredRepo();
  cleanups.push(r.cleanup);
  return r;
}

test('tiered: a fast pass grants verify-pass only, a clean task-end grants both', async () => {
  const r = await tiered();
  assert.equal(await tierProof(r, 'verify-pass'), 'verify-pass: no fast pass');
  await verify(r, 'turn-end');
  assert.equal(await tierProof(r, 'verify-pass'), null);
  assert.equal(await tierProof(r), 'verify-task-end-pass: no task-end pass');
  await verify(r, 'task-end');
  assert.equal(await tierProof(r), null);
  assert.equal(await tierProof(r, 'verify-pass'), null);
});

test('tiered: a commit needs a task-end that binds the new HEAD', async () => {
  const r = await tiered();
  await r.write('src/a.js', 'b\n');
  await verify(r, 'task-end');
  assert.equal(await tierProof(r), 'verify-task-end-pass: dirty checkout');
  r.git('commit', '-q', '-am', 'work');
  assert.equal(await tierProof(r, 'verify-pass'), null, 'the fast proof does not depend on HEAD');
  assert.equal(await tierProof(r), 'verify-task-end-pass: no task-end pass');
  r.ran();
  await verify(r, 'task-end');
  assert.deepEqual(r.ids(), []);
  assert.equal(await tierProof(r), null);
  r.git('commit', '-q', '--allow-empty', '-m', 'empty');
  assert.equal(await tierProof(r), 'verify-task-end-pass: HEAD changed');
});

test('tiered: a staged change that the working tree masks defeats the PR proof', async () => {
  const r = await tiered();
  await verify(r, 'task-end');
  await r.write('src/a.js', 'staged\n');
  r.git('add', 'src/a.js');
  await r.write('src/a.js', 'a\n');
  assert.equal(await tierProof(r), 'verify-task-end-pass: dirty checkout');
});

test('tiered: changed settings, an unknown base and unusable settings are named', async () => {
  const r = await tiered();
  await r.write('.git/info/exclude', '.agents/harness.json\n');
  await verify(r, 'task-end');
  r.git('rm', '-q', '--cached', '.agents/harness.json');
  r.git('commit', '-q', '-m', 'untrack');
  await verify(r, 'task-end');
  assert.equal(await tierProof(r), null);
  await r.setSection({ ...r.section, maxBlocks: 2 });
  assert.equal(await tierProof(r), 'verify-task-end-pass: verification inputs changed');
  assert.equal(await tierProof(r, 'verify-pass'), 'verify-pass: verification inputs changed');
  await r.setSection({ ...r.section, base: 'nowhere' });
  assert.match(await tierProof(r), /^verify-task-end-pass: inputs unavailable: HEAD has no merge base with nowhere/);
  await r.setSection({ ...r.section, gates: {} });
  assert.match(await tierProof(r), /^verify-task-end-pass: inputs unavailable: /);
});

test('tiered: a later edit, a later commit and a moved merge base are named', async () => {
  const r = await tiered();
  await r.write('src/a.js', 'b\n');
  r.git('commit', '-q', '-am', 'work');
  await verify(r, 'task-end');
  await r.write('src/a.js', 'c\n');
  assert.equal(await tierProof(r, 'verify-pass'), 'verify-pass: verification inputs changed');
  r.git('commit', '-q', '-am', 'more');
  assert.equal(await tierProof(r), 'verify-task-end-pass: HEAD changed');
  await verify(r, 'task-end');
  assert.equal(await tierProof(r), null);
  r.git('branch', '-f', 'main', 'HEAD~1');
  assert.equal(await tierProof(r), 'verify-task-end-pass: verification inputs changed');
  assert.equal(await tierProof(r, 'verify-pass'), 'verify-pass: verification inputs changed');
});

test('tiered: a held lock reads as running, and a proof never changes the records', async () => {
  const r = await tiered();
  await verify(r, 'task-end');
  const before = readFileSync(join(r.toolDir, 'tiers.json'), 'utf8');
  const held = await localLock.acquire(r.toolDir);
  try {
    assert.equal(await tierProof(r), 'verify-task-end-pass: verification is running');
  } finally {
    await held.release();
  }
  await r.write('src/a.js', 'b\n');
  await tierProof(r, 'verify-pass');
  assert.equal(readFileSync(join(r.toolDir, 'tiers.json'), 'utf8'), before);
  r.ran();
  assert.deepEqual(r.ids(), []);
});

test('the single-command form has no task-end proof, and its pass is no tiered evidence', async () => {
  const r = await repo();
  await fire(h, r, turnEnd());
  assert.equal(await proof(r), null);
  assert.equal(await tierProof(r), 'verify-task-end-pass: tiered mode required');
  const t = await tiered();
  await t.setSection({ command: ['sh', t.script], base: 'main' });
  await fire(h, t, turnEnd());
  await t.setSection(t.section);
  assert.equal(await tierProof(t, 'verify-pass'), 'verify-pass: no fast pass');
});
