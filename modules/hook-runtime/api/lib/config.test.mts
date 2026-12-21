import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeRepo } from '../../../../tests/support/temp.mts';
import { ConfigError, loadSection, readHarnessConfig } from './config.mts';

const opts = { keys: ['command'], required: [], defaults: {} };

test('loadSection rejects an unknown own key', async () => {
  const r = await fakeRepo({
    files: { '.agents/harness.json': JSON.stringify({ 'verify-gate': { command: ['true'], colour: 1 } }) },
  });
  const { errors } = loadSection(r.dir, 'verify-gate', opts);
  assert.ok(errors.some((e) => e.includes('colour')));
  await r.cleanup();
});

test("loadSection ignores other tools' keys", async () => {
  const r = await fakeRepo({
    files: { '.agents/harness.json': JSON.stringify({ 'other-tool': { x: 1 }, 'verify-gate': { command: ['true'] } }) },
  });
  assert.deepEqual(loadSection(r.dir, 'verify-gate', opts).errors, []);
  await r.cleanup();
});

test('loadSection reports a missing required key', async () => {
  const r = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ 'verify-gate': {} }) } });
  const { errors } = loadSection(r.dir, 'verify-gate', { ...opts, required: ['command'] });
  assert.ok(errors.some((e) => e.includes('command')));
  await r.cleanup();
});

test('missing file gives defaults', async () => {
  const r = await fakeRepo();
  const { section, errors } = loadSection(r.dir, 'verify-gate', { ...opts, defaults: { base: 'origin/main' } });
  assert.deepEqual(errors, []);
  assert.deepEqual(section, { base: 'origin/main' });
  assert.deepEqual(readHarnessConfig(r.dir), {});
  await r.cleanup();
});

test('readHarnessConfig throws ConfigError on invalid JSON or non-object', async () => {
  const r = await fakeRepo({ files: { '.agents/harness.json': '{nope' } });
  assert.throws(() => readHarnessConfig(r.dir), ConfigError);
  await r.write('.agents/harness.json', '[1]');
  assert.throws(() => readHarnessConfig(r.dir), ConfigError);
  await r.cleanup();
});
