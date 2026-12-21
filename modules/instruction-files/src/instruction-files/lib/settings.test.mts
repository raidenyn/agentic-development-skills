// The instruction-files config section (design D3): every key optional with defaults, and every
// bad key or value reported with its exact message. Any error leaves settings null.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { NO_SECTION, parseSettings, readSettings, TOOL } from './settings.mts';
import type { Settings } from './settings.types.mts';

const T = 'instruction-files';

function settingsFor(section: unknown): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function errorsFor(section: unknown): string[] {
  const { settings, errors } = parseSettings(section);
  assert.equal(settings, null);
  return errors;
}

function configRepo(text?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'instruction-files-settings-'));
  if (text !== undefined) {
    mkdirSync(join(dir, '.agents'), { recursive: true });
    writeFileSync(join(dir, '.agents', 'harness.json'), text);
  }
  return dir;
}

test('the tool name and the missing-section message are the documented ones', () => {
  assert.equal(TOOL, 'instruction-files');
  assert.equal(NO_SECTION, 'no "instruction-files" section; run install');
});

test('an empty section fills every default', () => {
  assert.deepEqual(parseSettings({}), {
    settings: {
      root: { path: 'AGENTS.md', cap: 40, lines: [] },
      nodes: { paths: [], cap: 40, lines: [] },
      claudeMd: 'none',
      legacy: {},
      rules: null,
      links: null,
    },
    errors: [],
  });
});

test('nodes.cap defaults to root.cap and an explicit one wins', () => {
  assert.equal(settingsFor({ root: { cap: 60 } }).nodes.cap, 60);
  assert.equal(settingsFor({ nodes: { cap: 20 } }).nodes.cap, 20);
});

test('an empty rules section fills its defaults', () => {
  assert.deepEqual(settingsFor({ rules: {} }).rules, {
    dir: '.agents/rules',
    cap: 24000,
    repoCap: 4096,
    alwaysOn: null,
    moved: null,
  });
});

test('an empty links section checks no links', () => {
  assert.deepEqual(settingsFor({ links: {} }).links, { rules: false, skills: false });
});

test('a full valid section is kept as written', () => {
  const settings = settingsFor({
    root: { path: 'GUIDE.md', cap: 50, lines: ['## Rules'] },
    nodes: { paths: ['android', 'docs/x'], cap: 30, lines: ['## Rules'] },
    claudeMd: 'import',
    legacy: { 'CLAUDE.local.md': 'personal instructions', 'CONTRIBUTION.md': 'a misspelling' },
    rules: {
      dir: 'docs/rules',
      cap: 1000,
      repoCap: 500,
      alwaysOn: ['repo-a.md'],
      moved: { 'repo-old.md': 'docs/rules/repo-new.md', 'x-old.md': 'docs/rules/x-new.md' },
    },
    links: { rules: true, skills: true },
  });
  assert.deepEqual(settings, {
    root: { path: 'GUIDE.md', cap: 50, lines: ['## Rules'] },
    nodes: { paths: ['android', 'docs/x'], cap: 30, lines: ['## Rules'] },
    claudeMd: 'import',
    legacy: { 'CLAUDE.local.md': 'personal instructions', 'CONTRIBUTION.md': 'a misspelling' },
    rules: {
      dir: 'docs/rules',
      cap: 1000,
      repoCap: 500,
      alwaysOn: ['repo-a.md'],
      moved: { 'repo-old.md': 'docs/rules/repo-new.md', 'x-old.md': 'docs/rules/x-new.md' },
    },
    links: { rules: true, skills: true },
  });
  assert.deepEqual(Object.keys(settings.legacy), ['CLAUDE.local.md', 'CONTRIBUTION.md']);
});

test('a section that is not an object is one error', () => {
  assert.deepEqual(errorsFor(null), [`"${T}" must be an object`]);
  assert.deepEqual(errorsFor([]), [`"${T}" must be an object`]);
  assert.deepEqual(errorsFor('x'), [`"${T}" must be an object`]);
});

test('a nested key that is not an object is one error naming it', () => {
  assert.deepEqual(errorsFor({ root: 'x' }), [`"${T}.root" must be an object`]);
  assert.deepEqual(errorsFor({ nodes: [] }), [`"${T}.nodes" must be an object`]);
  assert.deepEqual(errorsFor({ rules: [] }), [`"${T}.rules" must be an object`]);
  assert.deepEqual(errorsFor({ links: 'x' }), [`"${T}.links" must be an object`]);
});

test('an unknown key names the key and its object', () => {
  assert.deepEqual(errorsFor({ root: { cap: 40, colour: 1 } }), [`unknown key "colour" in "${T}.root"`]);
  assert.deepEqual(errorsFor({ x: 1 }), [`unknown key "x" in "${T}"`]);
  assert.deepEqual(errorsFor({ nodes: { deep: 1 } }), [`unknown key "deep" in "${T}.nodes"`]);
  assert.deepEqual(errorsFor({ rules: { deep: 1 } }), [`unknown key "deep" in "${T}.rules"`]);
  assert.deepEqual(errorsFor({ links: { deep: 1 } }), [`unknown key "deep" in "${T}.links"`]);
});

test('a value of the wrong type names the key and the expected type', () => {
  assert.deepEqual(errorsFor({ root: { path: 5 } }), [`"${T}.root.path" must be a string`]);
  assert.deepEqual(errorsFor({ root: { lines: 'x' } }), [`"${T}.root.lines" must be a list of strings`]);
  assert.deepEqual(errorsFor({ nodes: { paths: ['a', 1] } }), [`"${T}.nodes.paths" must be a list of strings`]);
  assert.deepEqual(errorsFor({ nodes: { lines: 1 } }), [`"${T}.nodes.lines" must be a list of strings`]);
  assert.deepEqual(errorsFor({ legacy: 'x' }), [`"${T}.legacy" must be an object of strings`]);
  assert.deepEqual(errorsFor({ rules: { alwaysOn: 'x' } }), [`"${T}.rules.alwaysOn" must be a list of strings`]);
  assert.deepEqual(errorsFor({ rules: { dir: 5 } }), [`"${T}.rules.dir" must be a string`]);
  assert.deepEqual(errorsFor({ links: { rules: 'yes' } }), [`"${T}.links.rules" must be a boolean`]);
  assert.deepEqual(errorsFor({ links: { skills: 1 } }), [`"${T}.links.skills" must be a boolean`]);
});

test('a cap must be a positive integer', () => {
  assert.deepEqual(errorsFor({ root: { cap: 0 } }), [`"${T}.root.cap" must be a positive integer`]);
  assert.deepEqual(errorsFor({ root: { cap: 2.5 } }), [`"${T}.root.cap" must be a positive integer`]);
  assert.deepEqual(errorsFor({ nodes: { cap: -1 } }), [`"${T}.nodes.cap" must be a positive integer`]);
  assert.deepEqual(errorsFor({ rules: { cap: '1' } }), [`"${T}.rules.cap" must be a positive integer`]);
  assert.deepEqual(errorsFor({ rules: { repoCap: 0 } }), [`"${T}.rules.repoCap" must be a positive integer`]);
});

test('root.path must be a file name at the repository root', () => {
  assert.deepEqual(errorsFor({ root: { path: '' } }), [
    `"${T}.root.path" must be a file name at the repository root, not ""`,
  ]);
  assert.deepEqual(errorsFor({ root: { path: 'a/AGENTS.md' } }), [
    `"${T}.root.path" must be a file name at the repository root, not "a/AGENTS.md"`,
  ]);
  assert.deepEqual(errorsFor({ root: { path: 'CLAUDE.md' } }), [`"${T}.root.path" must not be "CLAUDE.md"`]);
});

test('root.path rejects "." and ".."', () => {
  for (const path of ['.', '..']) {
    assert.deepEqual(errorsFor({ root: { path } }), [
      `"${T}.root.path" must be a file name at the repository root, not "${path}"`,
    ]);
  }
});

test('a node folder must be a relative folder', () => {
  const message = (folder: string) =>
    `node folder "${folder}" must be a relative folder without ".." or a leading or trailing "/"`;
  for (const folder of ['/abs', 'a/../b', 'a/', '']) {
    assert.deepEqual(errorsFor({ nodes: { paths: [folder] } }), [message(folder)]);
  }
  for (const folder of ['.', '..', './a', 'a//b', 'a/./b']) {
    assert.deepEqual(errorsFor({ nodes: { paths: [folder] } }), [message(folder)], folder);
  }
});

test('a node folder listed twice is one error', () => {
  assert.deepEqual(errorsFor({ nodes: { paths: ['a', 'a'] } }), ['node folder "a" is listed twice']);
});

test('two node folders may not share a scope', () => {
  assert.deepEqual(errorsFor({ nodes: { paths: ['x/host', 'y/host'] } }), [
    'node folders "x/host" and "y/host" share the scope "host"',
  ]);
});

test('the scope name repo is reserved', () => {
  assert.deepEqual(errorsFor({ nodes: { paths: ['repo'] } }), [
    'node folder "repo" has the reserved scope name "repo"',
  ]);
  assert.deepEqual(errorsFor({ nodes: { paths: ['a/repo'] } }), [
    'node folder "a/repo" has the reserved scope name "repo"',
  ]);
});

test('claudeMd must be one of the three modes', () => {
  assert.deepEqual(errorsFor({ claudeMd: 'both' }), [
    `"${T}.claudeMd" must be "none", "import" or "symlink", not "both"`,
  ]);
});

test('a non-string claudeMd is printed as JSON, not [object Object]', () => {
  assert.deepEqual(errorsFor({ claudeMd: {} }), [`"${T}.claudeMd" must be "none", "import" or "symlink", not "{}"`]);
  assert.deepEqual(errorsFor({ claudeMd: 5 }), [`"${T}.claudeMd" must be "none", "import" or "symlink", not 5`]);
});

test('a legacy CLAUDE.md pattern is refused', () => {
  assert.deepEqual(errorsFor({ legacy: { 'CLAUDE.md': 'x' } }), [
    'legacy pattern "CLAUDE.md" is not allowed; claudeMd decides CLAUDE.md',
  ]);
});

test('a legacy pattern matching the root file is refused', () => {
  assert.deepEqual(errorsFor({ legacy: { 'AGENTS.md': 'x' } }), [
    'legacy pattern "AGENTS.md" matches the root file "AGENTS.md"',
  ]);
  assert.deepEqual(errorsFor({ root: { path: 'GUIDE.md' }, legacy: { 'GUIDE.md': 'x' } }), [
    'legacy pattern "GUIDE.md" matches the root file "GUIDE.md"',
  ]);
});

test('a legacy pattern needs a non-empty hint', () => {
  assert.deepEqual(errorsFor({ legacy: { a: '' } }), ['legacy pattern "a" needs a non-empty hint']);
});

test('rules.dir must be a relative folder', () => {
  const message = (dir: string) =>
    `"${T}.rules.dir" must be a relative folder without ".." or a trailing "/", not "${dir}"`;
  for (const dir of ['', '/r', '../r', 'r/']) {
    assert.deepEqual(errorsFor({ rules: { dir } }), [message(dir)]);
  }
  for (const dir of ['.', '..', './r', 'r//s', 'r/./s']) {
    assert.deepEqual(errorsFor({ rules: { dir } }), [message(dir)], dir);
  }
});

test('an always-on rule must be a flat repo-<topic>.md name', () => {
  const message = (name: string) => `always-on rule "${name}" must be a file name "repo-<topic>.md"`;
  for (const name of ['other.md', 'repo-a/b.md', 'repo-.md']) {
    assert.deepEqual(errorsFor({ rules: { alwaysOn: [name] } }), [message(name)]);
  }
});

test('a moved rule must name a configured scope', () => {
  const message = (name: string) => `moved rule "${name}" must be a "<scope>-<topic>.md" name of a configured scope`;
  for (const name of ['bad.md', 'nope-a.md']) {
    assert.deepEqual(errorsFor({ rules: { moved: { [name]: 'x' } } }), [message(name)]);
  }
});

test('a moved rule must point to a relative path without ..', () => {
  const message = (value: string) =>
    `moved rule "repo-a.md" must point to a relative path without "..", not "${value}"`;
  for (const value of ['../x', '/x']) {
    assert.deepEqual(errorsFor({ rules: { moved: { 'repo-a.md': value } } }), [message(value)]);
  }
});

test('a non-string moved target is printed as JSON, not [object Object]', () => {
  assert.deepEqual(errorsFor({ rules: { moved: { 'repo-a.md': {} } } }), [
    'moved rule "repo-a.md" must point to a relative path without "..", not "{}"',
  ]);
});

test('links.rules needs a rules section', () => {
  assert.deepEqual(errorsFor({ links: { rules: true } }), [`"${T}.links.rules" needs a "rules" section`]);
  assert.deepEqual(settingsFor({ links: { rules: false } }).links, { rules: false, skills: false });
  assert.deepEqual(settingsFor({ rules: {}, links: { rules: true } }).links, { rules: true, skills: false });
});

test('readSettings reports a missing file and a missing section the same way', () => {
  assert.deepEqual(readSettings(configRepo()), { settings: null, errors: [NO_SECTION], missing: true });
  assert.deepEqual(readSettings(configRepo('{"other-tool": {"x": 1}}')), {
    settings: null,
    errors: [NO_SECTION],
    missing: true,
  });
});

test('readSettings ignores other tools when the section is present', () => {
  const result = readSettings(configRepo('{"instruction-files": {}, "other-tool": {"x": 1}}'));
  assert.deepEqual(result.errors, []);
  assert.equal(result.missing, false);
  assert.deepEqual(result.settings, {
    root: { path: 'AGENTS.md', cap: 40, lines: [] },
    nodes: { paths: [], cap: 40, lines: [] },
    claudeMd: 'none',
    legacy: {},
    rules: null,
    links: null,
  });
});

test('readSettings returns a ConfigError message as the one error', () => {
  const result = readSettings(configRepo('{'));
  assert.equal(result.settings, null);
  assert.equal(result.missing, false);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /is not valid JSON/);
});

test('readSettings returns the section errors', () => {
  const result = readSettings(configRepo('{"instruction-files": {"root": {"colour": 1}}}'));
  assert.equal(result.settings, null);
  assert.equal(result.missing, false);
  assert.deepEqual(result.errors, [`unknown key "colour" in "${T}.root"`]);
});
