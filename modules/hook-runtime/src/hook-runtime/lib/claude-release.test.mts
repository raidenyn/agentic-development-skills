import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../../../../tests/support/temp.mts';
import { claudeSkillRelease, SKILL_MARKETPLACE } from './claude-release.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..', '..', '..');
const PLUGINS = ['plugins', 'installed_plugins.json'];
const PLUGIN = `agent-harness-hook-runtime@${SKILL_MARKETPLACE}`;

const user = (version: unknown) => ({ scope: 'user', installPath: '/plugins/x', version });
const project = (projectPath: string, version: unknown) => ({
  scope: 'project',
  projectPath,
  installPath: '/plugins/x',
  version,
});

/** Writes an installed_plugins.json under `configDir` and returns it. */
async function plugins(configDir: { write(rel: string, text: string): Promise<void> }, records: unknown) {
  await configDir.write(PLUGINS.join('/'), JSON.stringify(records));
  return configDir;
}

/** A temporary configuration folder that is removed after the test. */
async function configDir(t: TestContext) {
  const config = await tempDir();
  t.after(config.cleanup);
  return config;
}

const envFor = (dir: string | undefined) => (dir === undefined ? {} : { CLAUDE_CONFIG_DIR: dir });

test('one release on every plugin is returned', async (t) => {
  const config = await configDir(t);
  await plugins(config, {
    version: 2,
    plugins: {
      [PLUGIN]: [user('0.8.0')],
      [`agent-harness-verify-gate@${SKILL_MARKETPLACE}`]: [user('0.8.0')],
      'other-plugin@other-marketplace': [user('9.9.9')],
    },
  });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), '0.8.0');
});

test('mixed releases are refused', async (t) => {
  const config = await configDir(t);
  await plugins(config, {
    version: 2,
    plugins: {
      [PLUGIN]: [user('0.8.0')],
      [`agent-harness-verify-gate@${SKILL_MARKETPLACE}`]: [user('0.7.0')],
    },
  });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), undefined);
});

test('a project record for this repository replaces the user record of the same plugin', async (t) => {
  const config = await configDir(t);
  await plugins(config, { version: 2, plugins: { [PLUGIN]: [user('0.8.0'), project('/repo', '0.9.0')] } });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), '0.9.0');
});

test('a project record for another folder is ignored', async (t) => {
  const config = await configDir(t);
  await plugins(config, {
    version: 2,
    plugins: { [PLUGIN]: [user('0.8.0'), project('/elsewhere', '0.9.0')] },
  });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), '0.8.0');
});

test('other marketplaces are ignored, and a record with no applying plugin is refused', async (t) => {
  const config = await configDir(t);
  await plugins(config, { version: 2, plugins: { 'agent-harness-hook-runtime@other-marketplace': [user('0.8.0')] } });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), undefined);
});

test('nothing usable yields no release', async (t) => {
  const missing = await configDir(t);
  assert.equal(claudeSkillRelease('/repo', envFor(missing.dir)), undefined);

  const notJson = await configDir(t);
  await notJson.write(PLUGINS.join('/'), 'nonsense');
  assert.equal(claudeSkillRelease('/repo', envFor(notJson.dir)), undefined);

  for (const version of ['a b', 'unknown', '1a2b3c4d5e6f', 5]) {
    const config = await configDir(t);
    await plugins(config, { version: 2, plugins: { [PLUGIN]: [user(version)] } });
    assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), undefined, `version ${String(version)}`);
  }

  const empty = await configDir(t);
  await plugins(empty, { version: 2, plugins: [] });
  assert.equal(claudeSkillRelease('/repo', envFor(empty.dir)), undefined);
});

test('a suffix after the release is kept', async (t) => {
  const config = await configDir(t);
  await plugins(config, { version: 2, plugins: { [PLUGIN]: [user('0.8.0-rc.1')] } });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), '0.8.0-rc.1');
});

test('a registry large enough to break an argument spread still yields the release', async (t) => {
  const config = await configDir(t);
  const records = Array.from({ length: 150_000 }, () => ({ version: '0.8.0' }));
  await plugins(config, { version: 2, plugins: { 'hook-runtime@agentic-development-skills': records } });
  assert.equal(claudeSkillRelease('/repo', envFor(config.dir)), '0.8.0');
});

test('without CLAUDE_CONFIG_DIR the records come from the home folder', async (t) => {
  const home = await configDir(t);
  await home.write(
    '.claude/plugins/installed_plugins.json',
    JSON.stringify({ version: 2, plugins: { [PLUGIN]: [user('0.8.0')] } }),
  );
  assert.equal(claudeSkillRelease('/repo', { HOME: home.dir }), '0.8.0');
});

test('the marketplace constant matches the published marketplace', () => {
  const market = JSON.parse(readFileSync(join(REPO_ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(SKILL_MARKETPLACE, market.name);
});
