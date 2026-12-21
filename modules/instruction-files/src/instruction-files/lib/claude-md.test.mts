// The CLAUDE.md mode (design D6): `none` rejects every CLAUDE.md, `import` wants a one-line import
// next to each checked instruction file, and `symlink` wants a link to the root file there. The
// ported tests take veles's `test_nested_claude_md_fails` and the `CLAUDE.md` half of
// `test_claude_local_and_dot_claude_md_fail` (veles calls them legacy files; D6 owns them now), and
// assert D6's messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { MemorySnapshotSpec } from '../../../../../tests/support/instruction-snapshot.mts';
import { claudeMdFindings } from './claude-md.mts';
import type { Finding } from './finding.types.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

const ROOT = '# AGENTS.md\n\nRun from the repository root.\n';
const NODE = '# android/AGENTS.md\n\n## Rules\n';

function settingsFor(section: Record<string, unknown> = {}): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function findingsFor(settings: Settings, spec: MemorySnapshotSpec): Finding[] {
  return claudeMdFindings(settings, memorySnapshot(spec));
}

function finding(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

const NONE = 'must not exist; claudeMd is "none"';

test('veles: test_nested_claude_md_fails', () => {
  const files = { 'AGENTS.md': ROOT, 'android/AGENTS.md': NODE, 'android/CLAUDE.md': '# Legacy guidance\n' };
  assert.deepEqual(findingsFor(settingsFor({ claudeMd: 'none' }), { files }), [finding('android/CLAUDE.md', NONE)]);
});

test('veles: test_claude_local_and_dot_claude_md_fail', () => {
  const files = { 'CLAUDE.md': '# Legacy\n', '.claude/CLAUDE.md': '# Nested legacy\n' };
  assert.deepEqual(findingsFor(settingsFor({ claudeMd: 'none' }), { files }), [
    finding('.claude/CLAUDE.md', NONE),
    finding('CLAUDE.md', NONE),
  ]);
});

test('import accepts the one-line import, with or without one trailing newline', () => {
  const settings = settingsFor({ claudeMd: 'import' });
  for (const text of ['@AGENTS.md', '@AGENTS.md\n', '@AGENTS.md\r\n'])
    assert.deepEqual(findingsFor(settings, { files: { 'AGENTS.md': ROOT, 'CLAUDE.md': text } }), [], text);
});

test('import rejects text after the import line', () => {
  const settings = settingsFor({ claudeMd: 'import' });
  const files = { 'AGENTS.md': ROOT, 'CLAUDE.md': '@AGENTS.md\nmore\n' };
  assert.deepEqual(findingsFor(settings, { files }), [finding('CLAUDE.md', 'must be exactly "@AGENTS.md"')]);
});

test('import reports a missing CLAUDE.md at a place', () => {
  const settings = settingsFor({ claudeMd: 'import' });
  assert.deepEqual(findingsFor(settings, { files: { 'AGENTS.md': ROOT } }), [
    finding('CLAUDE.md', 'is missing; expected the one-line import "@AGENTS.md"'),
  ]);
});

test('import reports a symlink at a place', () => {
  const settings = settingsFor({ claudeMd: 'import' });
  const spec: MemorySnapshotSpec = { files: { 'AGENTS.md': ROOT }, untrackedLinks: { 'CLAUDE.md': 'AGENTS.md' } };
  assert.deepEqual(findingsFor(settings, spec), [
    finding('CLAUDE.md', 'must be a regular file holding "@AGENTS.md", not a symlink'),
  ]);
});

test('import needs a CLAUDE.md next to every present node file', () => {
  const settings = settingsFor({ claudeMd: 'import', nodes: { paths: ['android'] } });
  const files = { 'AGENTS.md': ROOT, 'CLAUDE.md': '@AGENTS.md\n', 'android/AGENTS.md': NODE };
  assert.deepEqual(findingsFor(settings, { files }), [
    finding('android/CLAUDE.md', 'is missing; expected the one-line import "@AGENTS.md"'),
  ]);
});

test('a missing required node file is not a place', () => {
  const settings = settingsFor({ claudeMd: 'import', nodes: { paths: ['android'] } });
  const files = { 'AGENTS.md': ROOT, 'CLAUDE.md': '@AGENTS.md\n' };
  assert.deepEqual(findingsFor(settings, { files }), []);
});

test('a CLAUDE.md under a missing node folder is a stray', () => {
  const settings = settingsFor({ claudeMd: 'import', nodes: { paths: ['android'] } });
  const files = { 'AGENTS.md': ROOT, 'CLAUDE.md': '@AGENTS.md\n', 'android/CLAUDE.md': '@AGENTS.md\n' };
  assert.deepEqual(findingsFor(settings, { files }), [
    finding('android/CLAUDE.md', 'is not next to a checked AGENTS.md'),
  ]);
});

test('import reports a CLAUDE.md outside the places as a stray', () => {
  const settings = settingsFor({ claudeMd: 'import' });
  const files = { 'AGENTS.md': ROOT, 'CLAUDE.md': '@AGENTS.md\n', 'misc/CLAUDE.md': '@AGENTS.md\n' };
  assert.deepEqual(findingsFor(settings, { files }), [finding('misc/CLAUDE.md', 'is not next to a checked AGENTS.md')]);
});

test('the places come before the strays, each sorted by path', () => {
  const settings = settingsFor({ claudeMd: 'import', nodes: { paths: ['android'] } });
  const files = {
    'AGENTS.md': ROOT,
    'android/AGENTS.md': NODE,
    'CLAUDE.md': '@AGENTS.md\nmore\n',
    'android/CLAUDE.md': '@AGENTS.md\nmore\n',
    'docs/CLAUDE.md': '@AGENTS.md\n',
    'misc/CLAUDE.md': '@AGENTS.md\n',
  };
  assert.deepEqual(findingsFor(settings, { files }), [
    finding('CLAUDE.md', 'must be exactly "@AGENTS.md"'),
    finding('android/CLAUDE.md', 'must be exactly "@AGENTS.md"'),
    finding('docs/CLAUDE.md', 'is not next to a checked AGENTS.md'),
    finding('misc/CLAUDE.md', 'is not next to a checked AGENTS.md'),
  ]);
});

test('import follows a non-default root path', () => {
  const settings = settingsFor({ claudeMd: 'import', root: { path: 'GUIDE.md' } });
  const files = { 'GUIDE.md': ROOT, 'CLAUDE.md': '@GUIDE.md\n' };
  assert.deepEqual(findingsFor(settings, { files }), []);
  files['CLAUDE.md'] = '@AGENTS.md\n';
  assert.deepEqual(findingsFor(settings, { files }), [finding('CLAUDE.md', 'must be exactly "@GUIDE.md"')]);
});

test('symlink accepts a link to the root file at every place', () => {
  const settings = settingsFor({ claudeMd: 'symlink', nodes: { paths: ['android'] } });
  const spec: MemorySnapshotSpec = {
    files: { 'AGENTS.md': ROOT, 'android/AGENTS.md': NODE },
    links: { 'CLAUDE.md': 'AGENTS.md', 'android/CLAUDE.md': 'AGENTS.md' },
  };
  assert.deepEqual(findingsFor(settings, spec), []);
});

test('symlink reports a wrong target', () => {
  const settings = settingsFor({ claudeMd: 'symlink' });
  const spec: MemorySnapshotSpec = { files: { 'AGENTS.md': ROOT }, links: { 'CLAUDE.md': 'README.md' } };
  assert.deepEqual(findingsFor(settings, spec), [finding('CLAUDE.md', 'points to `README.md`; expected `AGENTS.md`')]);
});

test('symlink reports a regular file at a place', () => {
  const settings = settingsFor({ claudeMd: 'symlink' });
  const files = { 'AGENTS.md': ROOT, 'CLAUDE.md': '@AGENTS.md\n' };
  assert.deepEqual(findingsFor(settings, { files }), [
    finding('CLAUDE.md', 'is committed as a regular file, not a symlink to `AGENTS.md`'),
  ]);
});

test('symlink reports a missing link', () => {
  const settings = settingsFor({ claudeMd: 'symlink' });
  assert.deepEqual(findingsFor(settings, { files: { 'AGENTS.md': ROOT } }), [
    finding('CLAUDE.md', 'is missing; expected a symlink to `AGENTS.md`'),
  ]);
});

test('symlink reports a CLAUDE.md outside the places as a stray', () => {
  const settings = settingsFor({ claudeMd: 'symlink' });
  const spec: MemorySnapshotSpec = {
    files: { 'AGENTS.md': ROOT },
    links: { 'CLAUDE.md': 'AGENTS.md' },
    untrackedLinks: { 'misc/CLAUDE.md': 'AGENTS.md' },
  };
  assert.deepEqual(findingsFor(settings, spec), [finding('misc/CLAUDE.md', 'is not next to a checked AGENTS.md')]);
});
