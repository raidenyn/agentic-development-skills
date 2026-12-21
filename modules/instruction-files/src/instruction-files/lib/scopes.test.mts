// The scoped-rule scopes (design D7), porting veles's `SCOPES` and `_scope_for` construction: `repo`
// is always on and has no folder, a node scope is the folder's last segment with the folder's own
// `<folder>/<root.path>` as its listing file.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Scope } from './scopes.types.mts';
import { scopeFor, scopes } from './scopes.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

// The twelve veles node folders, repeated here so a wrong construction cannot satisfy its own fixture.
const VELES_FOLDERS = [
  'android',
  'web-extension',
  'rust',
  'protocol',
  'native-bridge',
  'native-bridge/host',
  'native-bridge/installer',
  'native-bridge/installer/macos',
  'native-bridge/installer/windows',
  'verify',
  'scripts',
  'docs',
];

// veles's `SCOPES` as (name, folder pattern), repeated so the fixture does not import the source.
const VELES_SCOPES: Array<[string, string | null]> = [
  ['repo', null],
  ['android', 'android/**'],
  ['web-extension', 'web-extension/**'],
  ['rust', 'rust/**'],
  ['protocol', 'protocol/**'],
  ['native-bridge', 'native-bridge/**'],
  ['host', 'native-bridge/host/**'],
  ['installer', 'native-bridge/installer/**'],
  ['macos', 'native-bridge/installer/macos/**'],
  ['windows', 'native-bridge/installer/windows/**'],
  ['verify', 'verify/**'],
  ['scripts', 'scripts/**'],
  ['docs', 'docs/**'],
];

/** Settings with the given node folders, through the real parser so the folders are valid. */
function settingsFor(paths: string[], rootPath?: string): Settings {
  const { settings, errors } = parseSettings({
    ...(rootPath === undefined ? {} : { root: { path: rootPath } }),
    nodes: { paths },
  });
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

test('veles: test_scopes_map_is_exact', () => {
  const all = scopes(settingsFor(VELES_FOLDERS));
  assert.deepEqual(
    all.map((scope) => scope.name),
    VELES_SCOPES.map(([name]) => name),
  );
  assert.deepEqual(
    all.map((scope) => (scope.folder === null ? null : `${scope.folder}/**`)),
    VELES_SCOPES.map(([, pattern]) => pattern),
  );
  assert.deepEqual(
    all.map((scope) => scope.agents),
    ['AGENTS.md', ...VELES_FOLDERS.map((folder) => `${folder}/AGENTS.md`)],
  );
});

test('scopeFor resolves the longest known prefix, as veles does', () => {
  const all = scopes(settingsFor(VELES_FOLDERS));
  const cases: Array<[string, string]> = [
    ['web-extension-x', 'web-extension'],
    ['native-bridge-x', 'native-bridge'],
    ['host-x', 'host'],
    ['macos-x', 'macos'],
    ['repo-x', 'repo'],
  ];
  for (const [name, expected] of cases) assert.equal(scopeFor(name, all)?.name, expected, name);
});

test('scopeFor prefers the longer of two overlapping scopes', () => {
  const all = scopes(settingsFor(['web', 'web-extension']));
  assert.equal(scopeFor('web-extension-x', all)?.name, 'web-extension');
  assert.equal(scopeFor('web-x', all)?.name, 'web');
});

test('scopeFor returns null without a scope prefix', () => {
  const all = scopes(settingsFor(VELES_FOLDERS));
  for (const name of ['unknown-x', 'android', 'native-bridge']) assert.equal(scopeFor(name, all), null, name);
  assert.equal(scopeFor('repo-x', []), null);
});

test('a custom root path names each scope file', () => {
  const all = scopes(settingsFor(['src/api'], 'GUIDE.md'));
  assert.deepEqual(all, [
    { name: 'repo', folder: null, agents: 'GUIDE.md' },
    { name: 'api', folder: 'src/api', agents: 'src/api/GUIDE.md' },
  ] satisfies Scope[]);
});
