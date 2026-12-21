// The always-on and moved rule groups (design D7), porting veles's `check_always_on_rules` and
// `check_moved_rules` on in-memory snapshots. Messages stay veles's, with "the three always-on"
// shortened to "the always-on" and `.agents/rules/` spelled as the configured `rules.dir`.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { Finding } from './finding.types.mts';
import { alwaysOnFindings, movedFindings } from './rule-sets.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

const NODE_FOLDERS = ['android', 'scripts'];
const RULES_DIR = '.agents/rules';
const ALWAYS_ON = ['repo-no-time-based-tests.md', 'repo-tracker-intake.md', 'repo-signing-keys.md'];
// veles's `MOVED_RULES`, repeated here so a wrong constant cannot satisfy its own fixture.
const MOVED_RULES: Record<string, string> = {
  'repo-conventional-commits.md': '.agents/hooked-rules/repo-commit-types.md',
  'repo-pre-push-checks.md': '.agents/hooked-rules/repo-pre-push-checks.md',
  'repo-real-device-testing.md': '.agents/hooked-rules/repo-real-device-testing.md',
  'repo-review-models.md': '.agents/hooked-rules/repo-review-models.md',
  'repo-superspec-closeout.md': '.agents/hooked-rules/repo-superspec-closeout.md',
  'repo-superspec-review-gate.md': '.agents/hooked-rules/repo-superspec-review-gate.md',
};

function repoRuleText(): string {
  return '---\ntrigger: always_on\n---\n';
}

function nestedText(): string {
  return '# AGENTS.md\n\n## Rules\n';
}

function rootText(names: readonly string[] = ALWAYS_ON, dir = RULES_DIR): string {
  const lines = ['# AGENTS.md', '', '## Rules', ''];
  for (const name of names) lines.push(`- \`${dir}/${name}\``);
  return `${lines.join('\n')}\n`;
}

function listed(text: string, name: string, dir = RULES_DIR): string {
  const lines = text.replace(/\n+$/, '').split('\n');
  lines.push(`- \`${dir}/${name}\` — scoped rule for this folder.`);
  return `${lines.join('\n')}\n`;
}

function cleanFiles(): Record<string, string> {
  const files: Record<string, string> = { 'AGENTS.md': rootText() };
  for (const folder of NODE_FOLDERS) files[`${folder}/AGENTS.md`] = nestedText();
  for (const name of ALWAYS_ON) files[`${RULES_DIR}/${name}`] = repoRuleText();
  for (const target of Object.values(MOVED_RULES)) files[target] = repoRuleText();
  return files;
}

function settingsFor(rules: Record<string, unknown>): Settings {
  const { settings, errors } = parseSettings({ nodes: { paths: NODE_FOLDERS }, rules });
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function alwaysOn(files: Record<string, string>, rules: Record<string, unknown>): Finding[] {
  return alwaysOnFindings(settingsFor(rules), memorySnapshot({ files }));
}

function moved(files: Record<string, string>, rules: Record<string, unknown>): Finding[] {
  return movedFindings(settingsFor(rules), memorySnapshot({ files }));
}

function finding(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

test('veles: test_extra_repo_rule_rejected', () => {
  // `.agents/rules/` holds exactly the always-on `repo-*` rules; a fourth would compete for the
  // context budget, so it must be hook-delivered or scoped to a node instead.
  const files = cleanFiles();
  files[`${RULES_DIR}/repo-extra.md`] = repoRuleText();
  files['AGENTS.md'] = listed(files['AGENTS.md'] as string, 'repo-extra.md');
  assert.deepEqual(alwaysOn(files, { alwaysOn: ALWAYS_ON }), [
    finding(
      `${RULES_DIR}/repo-extra.md`,
      'is a `repo-*` rule other than the always-on ones; hook-deliver it or scope it to a node',
    ),
  ]);
  // A moved rule still present is `movedFindings`'s finding, not an extra always-on rule too.
  const movedFiles = cleanFiles();
  movedFiles[`${RULES_DIR}/repo-conventional-commits.md`] = repoRuleText();
  assert.deepEqual(alwaysOn(movedFiles, { alwaysOn: ALWAYS_ON, moved: MOVED_RULES }), []);
});

test('veles: test_missing_always_on_listing_rejected', () => {
  const files = cleanFiles();
  files['AGENTS.md'] = rootText(['repo-no-time-based-tests.md', 'repo-tracker-intake.md']);
  assert.deepEqual(alwaysOn(files, { alwaysOn: ALWAYS_ON }), [
    finding('AGENTS.md', 'does not list `.agents/rules/repo-signing-keys.md`; the always-on rules must be listed'),
  ]);
});

test('veles: test_missing_always_on_rule_rejected', () => {
  // The root lists the rule, but the file under the configured `rules.dir` is absent.
  const dir = 'docs/rules';
  const files: Record<string, string> = { 'AGENTS.md': rootText(['repo-signing-keys.md'], dir) };
  assert.deepEqual(alwaysOn(files, { dir, alwaysOn: ['repo-signing-keys.md'] }), [
    finding(`${dir}/repo-signing-keys.md`, 'is missing; `docs/rules/` must hold the always-on `repo-*` rules'),
  ]);
});

test('veles: test_root_lists_the_three_always_on_repo_rules', () => {
  const files = cleanFiles();
  assert.deepEqual(alwaysOn(files, { alwaysOn: ALWAYS_ON }), []);
});

test('veles: test_old_rule_present', () => {
  const files = cleanFiles();
  files[`${RULES_DIR}/repo-conventional-commits.md`] = repoRuleText();
  assert.deepEqual(moved(files, { moved: MOVED_RULES }), [
    finding(
      `${RULES_DIR}/repo-conventional-commits.md`,
      'must not exist; the rule moved: it now lives at `.agents/hooked-rules/repo-commit-types.md`',
    ),
  ]);
});

test('veles: test_old_rule_listed', () => {
  const files = cleanFiles();
  files['AGENTS.md'] = listed(files['AGENTS.md'] as string, 'repo-conventional-commits.md');
  assert.deepEqual(moved(files, { moved: MOVED_RULES }), [
    finding(
      'AGENTS.md',
      'lists `.agents/rules/repo-conventional-commits.md`; the rule moved: it now lives at ' +
        '`.agents/hooked-rules/repo-commit-types.md`',
    ),
  ]);
});

test('veles: test_old_rule_listed_by_a_node', () => {
  const files = cleanFiles();
  files['scripts/AGENTS.md'] = listed(files['scripts/AGENTS.md'] as string, 'repo-conventional-commits.md');
  assert.deepEqual(moved(files, { moved: MOVED_RULES }), [
    finding(
      'scripts/AGENTS.md',
      'lists `.agents/rules/repo-conventional-commits.md`; the rule moved: it now lives at ' +
        '`.agents/hooked-rules/repo-commit-types.md`',
    ),
  ]);
});

test('veles: test_old_rule_present_and_listed', () => {
  const files = cleanFiles();
  files[`${RULES_DIR}/repo-conventional-commits.md`] = repoRuleText();
  files['AGENTS.md'] = listed(files['AGENTS.md'] as string, 'repo-conventional-commits.md');
  assert.deepEqual(moved(files, { moved: MOVED_RULES }), [
    finding(
      `${RULES_DIR}/repo-conventional-commits.md`,
      'must not exist; the rule moved: it now lives at `.agents/hooked-rules/repo-commit-types.md`',
    ),
    finding(
      'AGENTS.md',
      'lists `.agents/rules/repo-conventional-commits.md`; the rule moved: it now lives at ' +
        '`.agents/hooked-rules/repo-commit-types.md`',
    ),
  ]);
});

test('veles: test_moved_rule_left_behind', () => {
  for (const [name, target] of Object.entries(MOVED_RULES)) {
    const files = cleanFiles();
    files[`${RULES_DIR}/${name}`] = repoRuleText();
    assert.deepEqual(
      moved(files, { moved: MOVED_RULES }),
      [finding(`${RULES_DIR}/${name}`, `must not exist; the rule moved: it now lives at \`${target}\``)],
      name,
    );
  }
});

test('veles: test_moved_rule_target_missing', () => {
  for (const target of Object.values(MOVED_RULES)) {
    const files = cleanFiles();
    delete files[target];
    assert.deepEqual(
      moved(files, { moved: MOVED_RULES }),
      [finding(target, 'is missing; the moved rule must exist at its new path')],
      target,
    );
  }
});

test('alwaysOnFindings reports nothing when alwaysOn is not set', () => {
  const files = cleanFiles();
  files[`${RULES_DIR}/repo-extra.md`] = repoRuleText();
  files['AGENTS.md'] = rootText(['repo-no-time-based-tests.md']);
  assert.deepEqual(alwaysOn(files, {}), []);
});

test('movedFindings reports nothing when moved is not set', () => {
  const files = cleanFiles();
  files[`${RULES_DIR}/repo-conventional-commits.md`] = repoRuleText();
  files['AGENTS.md'] = listed(files['AGENTS.md'] as string, 'repo-conventional-commits.md');
  assert.deepEqual(moved(files, {}), []);
});

test('both rule sets report nothing when rules is absent', () => {
  const files = cleanFiles();
  files[`${RULES_DIR}/repo-extra.md`] = repoRuleText();
  files[`${RULES_DIR}/repo-conventional-commits.md`] = repoRuleText();
  const { settings, errors } = parseSettings({});
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  const snap = memorySnapshot({ files });
  assert.deepEqual(alwaysOnFindings(settings as Settings, snap), []);
  assert.deepEqual(movedFindings(settings as Settings, snap), []);
});

test('a custom rules.dir appears in always-on and moved messages', () => {
  const dir = 'docs/rules';
  const files: Record<string, string> = {
    'AGENTS.md': rootText(['repo-a.md'], dir),
    [`${dir}/repo-a.md`]: repoRuleText(),
    [`${dir}/repo-b.md`]: repoRuleText(),
    [`${dir}/repo-old.md`]: repoRuleText(),
    'new/repo-old.md': 'moved rule\n',
  };
  const rules = { dir, alwaysOn: ['repo-a.md', 'repo-b.md'], moved: { 'repo-old.md': 'new/repo-old.md' } };
  assert.deepEqual(alwaysOn(files, rules), [
    finding('AGENTS.md', 'does not list `docs/rules/repo-b.md`; the always-on rules must be listed'),
  ]);
  assert.deepEqual(moved(files, rules), [
    finding('docs/rules/repo-old.md', 'must not exist; the rule moved: it now lives at `new/repo-old.md`'),
  ]);
});
