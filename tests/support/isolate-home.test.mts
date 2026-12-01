// Tests for the isolated home preload: every test process runs in a temp home, so no test can
// read a developer's telemetry settings or write their home.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';

test('tests run with an isolated home', () => {
  assert.equal(process.env.HOME, process.env.AGENT_HARNESS_TEST_HOME);
  assert.ok(process.env.HOME?.startsWith(realpathSync(tmpdir())));
  assert.equal(process.env.CLAUDE_CONFIG_DIR, undefined);
  assert.ok(process.env.XDG_CACHE_HOME && !process.env.XDG_CACHE_HOME.startsWith(process.env.HOME as string));
  assert.ok(process.env.XDG_CONFIG_HOME && !process.env.XDG_CONFIG_HOME.startsWith(process.env.HOME as string));
});
