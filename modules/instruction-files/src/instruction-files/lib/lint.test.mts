// The lint entry point (design D4): the groups in order, `<severity> <path>: <message>`, the exit
// code, and the repository at the edge. The clean fixture is the ported veles one: root, nodes,
// `claudeMd`, `legacy`, `rules` (always-on and moved) and `links` all set, on Linux and Windows.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { MemorySnapshotSpec } from '../../../../../tests/support/instruction-snapshot.mts';
import { tempDir } from '../../../../../tests/support/temp.mts';
import type { Finding } from './finding.types.mts';
import { exitCode, formatFinding, GROUPS, lint, runLint } from './lint.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';
import { GitError } from './snapshot.mts';
import type { GitRunner } from './snapshot.types.mts';

const CLEAN_SECTION = {
  root: { lines: ['## Rules'] },
  nodes: { paths: ['android', 'web'], lines: ['## Rules'] },
  claudeMd: 'none',
  legacy: { 'CLAUDE.local.md': 'personal notes are not shared', '.opencode/': 'remove it' },
  rules: { alwaysOn: ['repo-shared.md'], moved: { 'repo-old.md': '.agents/hooked-rules/repo-old.md' } },
  links: { rules: true, skills: true },
};

const RULES = [
  '# AGENTS.md',
  '',
  '## Rules',
  '',
  '- `.agents/rules/repo-shared.md`',
  '',
  '- `android/` \u2014 the Android app',
  '- `web/` \u2014 the web app',
].join('\n');

const NESTED = '# AGENTS.md\n\n## Rules\n';

/** The clean repository: every group runs with findings of its own to avoid. */
function cleanFiles(): Record<string, string> {
  return {
    'AGENTS.md': `${RULES}\n`,
    'android/AGENTS.md': NESTED,
    'web/AGENTS.md': NESTED,
    '.agents/rules/repo-shared.md': '---\ntrigger: always_on\n---\n',
    '.agents/hooked-rules/repo-old.md': '---\ntrigger: always_on\n---\n',
    '.agents/skills/a/SKILL.md': '# a\n',
  };
}

function cleanSpec(platform: string): MemorySnapshotSpec {
  return {
    files: cleanFiles(),
    links: { '.claude/rules': '../.agents/rules', '.claude/skills/a': '../../.agents/skills/a' },
    platform,
  };
}

function settingsFor(section: Record<string, unknown>): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function finding(severity: 'error' | 'warning', path: string, message: string): Finding {
  return { severity, path, message };
}

test('veles: test_clean_fixture_passes', () => {
  const settings = settingsFor(CLEAN_SECTION);
  for (const platform of ['linux', 'win32']) {
    assert.deepEqual(lint(settings, memorySnapshot(cleanSpec(platform))), [], platform);
  }
});

test('veles: test_clean_fixture_has_no_findings', () => {
  const settings = settingsFor(CLEAN_SECTION);
  const snap = memorySnapshot(cleanSpec('linux'));
  for (const group of GROUPS) assert.deepEqual(group(settings, snap), []);
  assert.deepEqual(lint(settings, snap), []);
});

test('the groups keep design D4 order', () => {
  const settings = settingsFor({
    root: { lines: ['## Rules'] },
    nodes: { paths: ['android'] },
    claudeMd: 'none',
    legacy: { 'legacy.md': 'remove it' },
    rules: { alwaysOn: ['repo-a.md'], moved: { 'repo-old.md': '.agents/hooked-rules/repo-old.md' } },
    links: { rules: true },
  });
  const snap = memorySnapshot({
    files: {
      'AGENTS.md': '# AGENTS.md\n\n- `web/` \u2014 web app\n- `.agents/rules/repo-a.md`\n',
      '.agents/rules/unknown-x.md': '---\ntrigger: always_on\n---\n',
      '.agents/rules/repo-old.md': '---\ntrigger: always_on\n---\n',
      '.agents/hooked-rules/repo-old.md': '---\ntrigger: always_on\n---\n',
      'CLAUDE.md': '@AGENTS.md\n',
      'docs/legacy.md': 'x\n',
    },
  });
  assert.deepEqual(lint(settings, snap).map(formatFinding), [
    'error docs/legacy.md: is a legacy path; remove it',
    'error AGENTS.md: is missing the required line "## Rules"',
    'error android/AGENTS.md: is a required AGENTS.md and is missing',
    'error web/AGENTS.md: is listed in the root node map but is not a tracked AGENTS.md',
    'error CLAUDE.md: must not exist; claudeMd is "none"',
    'error .agents/rules/unknown-x.md: has no known scope; name rules `<scope>-<topic>.md`',
    'error .agents/rules/repo-a.md: is referenced by AGENTS.md but does not exist',
    'error .agents/rules/repo-a.md: is missing; `.agents/rules/` must hold the always-on `repo-*` rules',
    'error .agents/rules/repo-old.md: must not exist; the rule moved: it now lives at `.agents/hooked-rules/repo-old.md`',
    'error .claude/rules: is missing; expected a symlink to `../.agents/rules`',
  ]);
});

test('formatFinding writes the severity, the path and the message', () => {
  assert.equal(formatFinding(finding('error', 'AGENTS.md', 'is missing')), 'error AGENTS.md: is missing');
  assert.equal(
    formatFinding(finding('warning', '.claude/rules', 'is a stand-in')),
    'warning .claude/rules: is a stand-in',
  );
});

test('exitCode is 1 only when a finding is an error', () => {
  assert.equal(exitCode([]), 0);
  assert.equal(exitCode([finding('warning', '.claude/rules', 'is a stand-in')]), 0);
  assert.equal(exitCode([finding('warning', 'a', 'w'), finding('error', 'b', 'e')]), 1);
});

test('runLint prints one error line when the git query fails', async () => {
  const dir = await tempDir();
  const message = `git ls-files -z -co --exclude-standard failed in ${dir.dir}: fatal: bad index`;
  const run: GitRunner = () => {
    throw new GitError(message);
  };
  const out: string[] = [];
  const code = runLint(
    dir.dir,
    (s) => out.push(s),
    run,
    () => true,
  );
  assert.equal(code, 1);
  assert.deepEqual(out, [`error ${dir.dir}: ${message}\n`]);
  await dir.cleanup();
});

test('runLint checks the work tree before it runs git', async () => {
  const dir = await tempDir();
  const run: GitRunner = () => {
    throw new Error('run must not be called');
  };
  const out: string[] = [];
  const code = runLint(
    dir.dir,
    (s) => out.push(s),
    run,
    () => false,
  );
  assert.equal(code, 1);
  assert.deepEqual(out, [`error ${dir.dir}: ${dir.dir} is not a git work tree\n`]);
  await dir.cleanup();
});

test('runLint wraps a GitError raised inside a group', async () => {
  const dir = await tempDir({
    files: {
      '.agents/harness.json': JSON.stringify({ 'instruction-files': { claudeMd: 'symlink' } }),
      'AGENTS.md': '#\n',
      'CLAUDE.md': '@AGENTS.md\n',
    },
  });
  const message = `git cat-file -p blob123 failed in ${dir.dir}: fatal: bad object blob123`;
  const run: GitRunner = (args) => {
    if (args[0] === 'cat-file') throw new GitError(message);
    if (args[0] === 'ls-files' && args.includes('-s')) {
      return [`100644 ${'a'.repeat(40)} 0\tAGENTS.md`, '120000 blob123 0\tCLAUDE.md', ''].join('\0');
    }
    return 'AGENTS.md\0CLAUDE.md\0';
  };
  const out: string[] = [];
  const code = runLint(
    dir.dir,
    (s) => out.push(s),
    run,
    () => true,
  );
  assert.equal(code, 1);
  assert.deepEqual(out, [`error ${dir.dir}: ${message}\n`]);
  await dir.cleanup();
});
