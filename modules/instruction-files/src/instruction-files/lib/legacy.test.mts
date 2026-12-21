// Legacy paths from the settings (design D5), porting veles's `_check_legacy`: `CLAUDE.local.md`,
// `CONTRIBUTION.md` and the legacy tooling folders are entries now, and the message is
// `is a legacy path; <hint>` with the hint the setting carries: a ported test keeps veles's message
// as the hint, so the ported text stays inside the new message.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { Finding } from './finding.types.mts';
import { legacyFindings } from './legacy.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

/** The settings a `legacy` object produces; the parser keeps its order and rejects no valid entry. */
function settingsFor(legacy: Record<string, string>): Settings {
  const { settings, errors } = parseSettings({ legacy });
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function finding(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

test('veles: test_claude_local_and_dot_claude_md_fail', () => {
  const settings = settingsFor({ 'CLAUDE.local.md': 'is a legacy agent file; agent guidance lives in AGENTS.md' });
  const snap = memorySnapshot({ files: { 'CLAUDE.local.md': '# Local legacy\n' } });
  assert.deepEqual(legacyFindings(settings, snap), [
    finding('CLAUDE.local.md', 'is a legacy path; is a legacy agent file; agent guidance lives in AGENTS.md'),
  ]);
});

test('veles: test_contribution_md_fails', () => {
  const settings = settingsFor({ 'CONTRIBUTION.md': 'is a legacy misspelling of CONTRIBUTING.md' });
  const snap = memorySnapshot({ files: { 'CONTRIBUTION.md': '# Wrong spelling\n' } });
  assert.deepEqual(legacyFindings(settings, snap), [
    finding('CONTRIBUTION.md', 'is a legacy path; is a legacy misspelling of CONTRIBUTING.md'),
  ]);
});

test('veles: test_opencode_dir_and_claude_commands_fail', () => {
  const hint = 'is under a legacy agent tooling path; remove it';
  const settings = settingsFor({ '.opencode/': hint, '.claude/commands/': hint });
  const snap = memorySnapshot({
    files: { '.opencode/agent/reviewer.md': '---\n---\n', '.claude/commands/fix-issue.md': '# Fix\n' },
  });
  assert.deepEqual(legacyFindings(settings, snap), [
    finding('.claude/commands/fix-issue.md', `is a legacy path; ${hint}`),
    finding('.opencode/agent/reviewer.md', `is a legacy path; ${hint}`),
  ]);
});

test('a basename pattern matches in any folder', () => {
  const settings = settingsFor({ 'CLAUDE.local.md': 'personal instructions' });
  const snap = memorySnapshot({ files: { 'docs/rust/CLAUDE.local.md': '# Local\n' } });
  assert.deepEqual(legacyFindings(settings, snap), [
    finding('docs/rust/CLAUDE.local.md', 'is a legacy path; personal instructions'),
  ]);
});

test('an exact path matches only that path', () => {
  const settings = settingsFor({ 'docs/old.md': 'moved to docs/new.md' });
  const snap = memorySnapshot({
    files: { 'docs/old.md': '# Old\n', 'old.md': '# Old\n', 'other/docs/old.md': '# Old\n' },
  });
  assert.deepEqual(legacyFindings(settings, snap), [finding('docs/old.md', 'is a legacy path; moved to docs/new.md')]);
});

test('CLAUDE.md is never reported, even under a matching folder prefix', () => {
  const settings = settingsFor({ '.claude/': 'agent tooling lives elsewhere' });
  const snap = memorySnapshot({ files: { '.claude/CLAUDE.md': '# Nested\n', '.claude/notes.md': '# Notes\n' } });
  assert.deepEqual(legacyFindings(settings, snap), [
    finding('.claude/notes.md', 'is a legacy path; agent tooling lives elsewhere'),
  ]);
});

test('the first matching pattern in config order decides the hint', () => {
  const settings = settingsFor({ '.claude/': 'first hint', '.claude/commands/': 'second hint' });
  const snap = memorySnapshot({ files: { '.claude/commands/fix.md': '# Fix\n' } });
  assert.deepEqual(legacyFindings(settings, snap), [
    finding('.claude/commands/fix.md', 'is a legacy path; first hint'),
  ]);
});

test('an empty legacy object reports nothing', () => {
  const snap = memorySnapshot({ files: { 'CLAUDE.local.md': '# Local\n', '.opencode/a.md': '# A\n' } });
  assert.deepEqual(legacyFindings(settingsFor({}), snap), []);
});
