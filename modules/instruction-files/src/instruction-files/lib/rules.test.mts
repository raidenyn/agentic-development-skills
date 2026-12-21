// The scoped-rule group (design D7), porting veles's `check_rules`, `_check_rule_frontmatter`,
// `_rule_references` and `_scope_for` on in-memory snapshots. Messages stay veles's, with `.agents/
// rules/` spelled as the configured `rules.dir`. Task 12 owns the always-on and moved groups; this
// file only checks that a moved rule is skipped here.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { Finding } from './finding.types.mts';
import { parseFrontmatter } from './frontmatter.mts';
import { ruleFindings, ruleReferences } from './rules.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

const NODE_FOLDERS = [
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
const REPO_RULES = ['repo-no-time-based-tests.md', 'repo-tracker-intake.md', 'repo-signing-keys.md'];
const RULE_SIZE_MAX = 24000;
const REPO_RULE_SIZE_MAX = 4096;
// veles's SIZE_CAP_CASES: (case, rule name, scope, size, expected size findings).
const SIZE_CAP_CASES: Array<[string, string, string, number, number]> = [
  ['repo at its cap', 'repo-no-time-based-tests.md', 'repo', REPO_RULE_SIZE_MAX, 0],
  ['repo over its cap', 'repo-no-time-based-tests.md', 'repo', REPO_RULE_SIZE_MAX + 1, 1],
  ['repo far over', 'repo-no-time-based-tests.md', 'repo', 30000, 1],
  ['repo over the node cap', 'repo-no-time-based-tests.md', 'repo', RULE_SIZE_MAX + 1, 1],
  ['node over the repo cap', 'android-cap.md', 'android', REPO_RULE_SIZE_MAX + 1, 0],
  ['node at its cap', 'android-cap.md', 'android', RULE_SIZE_MAX, 0],
  ['node over its cap', 'android-cap.md', 'android', RULE_SIZE_MAX + 1, 1],
];

function rootText(): string {
  const lines = ['# AGENTS.md', '', '## Rules', ''];
  for (const name of REPO_RULES) lines.push(`- \`.agents/rules/${name}\``);
  return `${lines.join('\n')}\n`;
}

function nestedText(): string {
  return '# AGENTS.md\n\n## Rules\n';
}

function ruleText(frontmatter: string, body = ''): string {
  return `---\n${frontmatter}---\n${body}`;
}

function repoRuleText(trigger = 'always_on'): string {
  return ruleText(`trigger: ${trigger}\n`);
}

function nodeRuleText(pattern: string, trigger = 'glob'): string {
  return ruleText(`trigger: ${trigger}\nglobs:\n  - "${pattern}"\npaths:\n  - "${pattern}"\n`);
}

function cleanFiles(): Record<string, string> {
  const files: Record<string, string> = { 'AGENTS.md': rootText() };
  for (const folder of NODE_FOLDERS) files[`${folder}/AGENTS.md`] = nestedText();
  for (const name of REPO_RULES) files[`.agents/rules/${name}`] = repoRuleText();
  return files;
}

/** The node folder of a scope name (its last segment). */
function folderFor(scope: string): string {
  const folder = NODE_FOLDERS.find((path) => path.slice(path.lastIndexOf('/') + 1) === scope);
  assert.notEqual(folder, undefined, scope);
  return folder as string;
}

/** The AGENTS.md that lists a scope's rules: the root file for `repo`, else the node file. */
function agentsFor(scope: string): string {
  return scope === 'repo' ? 'AGENTS.md' : `${folderFor(scope)}/AGENTS.md`;
}

function listed(text: string, names: readonly string[]): string {
  const lines = text.replace(/\n+$/, '').split('\n');
  for (const name of names) lines.push(`- \`.agents/rules/${name}\` — scoped rule for this folder.`);
  return `${lines.join('\n')}\n`;
}

function withRule(files: Record<string, string>, name: string, text: string, scope: string): void {
  files[`.agents/rules/${name}`] = text;
  const agents = agentsFor(scope);
  files[agents] = listed(files[agents] as string, [name]);
}

function sizedRule(size: number, pattern?: string): string {
  const base = pattern === undefined ? repoRuleText() : nodeRuleText(pattern);
  const padding = size - base.length;
  assert.ok(padding >= 0, `size ${size} is smaller than the ${base.length}-byte header`);
  const filler = `${'x'.repeat(79)}\n`;
  return base + filler.repeat(Math.floor(padding / filler.length)) + 'x'.repeat(padding % filler.length);
}

function settingsFor(rules: Record<string, unknown>): Settings {
  const { settings, errors } = parseSettings({ nodes: { paths: NODE_FOLDERS }, rules });
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function findingsFor(files: Record<string, string>, rules: Record<string, unknown> = {}): Finding[] {
  return ruleFindings(settingsFor(rules), memorySnapshot({ files }));
}

function finding(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

function assertFinding(findings: Finding[], path: string, fragment: string): void {
  const matching = findings.filter((entry) => entry.path === path && entry.message.includes(fragment));
  assert.equal(
    matching.length,
    1,
    `expected one finding for ${path} containing ${JSON.stringify(fragment)}, got ${JSON.stringify(findings)}`,
  );
  assert.equal(matching[0]?.severity, 'error');
}

// Deliberately a copy of the private helper in `rules.mts`: the test checks the fixture pattern's glob
// semantics, so it must not lean on the module's own escaping to define the expected behaviour.
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('veles: test_rule_in_subdirectory_fails', () => {
  const files = cleanFiles();
  files['.agents/rules/android/extra.md'] = nodeRuleText('android/**');
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/android/extra.md', 'is in a subdirectory; `.agents/rules/` is flat'),
  ]);
});

test('veles: test_unknown_scope_name_fails', () => {
  const cases: Array<[string, string]> = [
    ['unknown-topic.md', 'has no known scope; name rules `<scope>-<topic>.md`'],
    ['README.md', 'has no known scope; name rules `<scope>-<topic>.md`'],
    ['android-topic.txt', 'does not end with `.md`; name rules `<scope>-<topic>.md`'],
  ];
  for (const [name, message] of cases) {
    const files = cleanFiles();
    files[`.agents/rules/${name}`] = repoRuleText();
    assert.deepEqual(findingsFor(files), [finding(`.agents/rules/${name}`, message)], name);
  }
});

test('veles: test_scope_resolved_by_longest_known_prefix', () => {
  const cases: Array<[string, string]> = [
    ['web-extension-x.md', 'web-extension'],
    ['native-bridge-x.md', 'native-bridge'],
    ['host-x.md', 'host'],
    ['macos-x.md', 'macos'],
  ];
  for (const [name, scope] of cases) {
    const files = cleanFiles();
    withRule(files, name, nodeRuleText(`${folderFor(scope)}/**`), scope);
    assert.deepEqual(findingsFor(files), [], name);
  }
});

test('veles: test_rule_size_caps', () => {
  for (const [label, name, scope, size, expected] of SIZE_CAP_CASES) {
    const pattern = scope === 'repo' ? undefined : `${folderFor(scope)}/**`;
    const files = cleanFiles();
    withRule(files, name, sizedRule(size, pattern), scope);
    const findings = findingsFor(files);
    if (expected === 0) {
      assert.deepEqual(findings, [], label);
      continue;
    }
    const cap = scope === 'repo' ? REPO_RULE_SIZE_MAX : RULE_SIZE_MAX;
    assert.deepEqual(
      findings,
      [finding(`.agents/rules/${name}`, `is ${size} bytes; the rule size cap is ${cap} bytes`)],
      label,
    );
  }
});

test('veles: test_unknown_frontmatter_key_fails', () => {
  const files = cleanFiles();
  files['.agents/rules/repo-no-time-based-tests.md'] = ruleText('trigger: always_on\nkeywords: otp\n');
  assert.deepEqual(findingsFor(files), [
    finding(
      '.agents/rules/repo-no-time-based-tests.md',
      "has invalid frontmatter: unsupported frontmatter key 'keywords'",
    ),
  ]);
});

test('veles: test_repo_rule_with_globs_fails', () => {
  for (const key of ['globs', 'paths']) {
    const files = cleanFiles();
    files['.agents/rules/repo-no-time-based-tests.md'] = ruleText(`trigger: always_on\n${key}: ["android/**"]\n`);
    assert.deepEqual(findingsFor(files), [
      finding('.agents/rules/repo-no-time-based-tests.md', `must not set \`${key}\`; \`repo\` rules are always on`),
    ]);
  }
});

test('veles: test_repo_rule_must_be_always_on', () => {
  const files = cleanFiles();
  files['.agents/rules/repo-no-time-based-tests.md'] = repoRuleText('glob');
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/repo-no-time-based-tests.md', 'must have frontmatter `trigger: always_on`'),
  ]);
});

test('veles: test_node_rule_globs_must_be_list', () => {
  const cases: Array<[string, string]> = [
    ['trigger: glob\nglobs: "android/**"\npaths:\n  - "android/**"\n', 'invalid frontmatter'],
    ['trigger: glob\nglobs: android\npaths:\n  - "android/**"\n', '`globs` must be a YAML list'],
  ];
  for (const [frontmatter, fragment] of cases) {
    const files = cleanFiles();
    withRule(files, 'android-string-globs.md', ruleText(frontmatter), 'android');
    const findings = findingsFor(files);
    assertFinding(findings, '.agents/rules/android-string-globs.md', fragment);
    assert.equal(findings.length, 1, JSON.stringify(findings));
  }
});

test('veles: test_node_rule_scalar_paths_fails', () => {
  const cases: Array<[string, string]> = [
    ['trigger: glob\nglobs:\n  - "android/**"\npaths: "android/**"\n', 'invalid frontmatter'],
    ['trigger: glob\nglobs:\n  - "android/**"\npaths: android\n', '`paths` must be a YAML list'],
  ];
  for (const [frontmatter, fragment] of cases) {
    const files = cleanFiles();
    withRule(files, 'android-string-paths.md', ruleText(frontmatter), 'android');
    const findings = findingsFor(files);
    assertFinding(findings, '.agents/rules/android-string-paths.md', fragment);
    assert.equal(findings.length, 1, JSON.stringify(findings));
  }
});

test('veles: test_node_rule_globs_paths_must_match', () => {
  const files = cleanFiles();
  withRule(
    files,
    'android-mismatch.md',
    ruleText('trigger: glob\nglobs:\n  - "android/**"\npaths:\n  - "android/app/**"\n'),
    'android',
  );
  assert.deepEqual(findingsFor(files), [finding('.agents/rules/android-mismatch.md', '`paths` must match `globs`')]);
});

test('veles: test_node_rule_pattern_must_be_inside_scope', () => {
  const files = cleanFiles();
  withRule(files, 'rust-wrong-pattern.md', nodeRuleText('android/**'), 'rust');
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/rust-wrong-pattern.md', '`globs` must list patterns under `rust/`, got "android/**"'),
    finding('.agents/rules/rust-wrong-pattern.md', '`paths` must list patterns under `rust/`, got "android/**"'),
  ]);
});

test('veles: test_node_rule_accepts_multiple_patterns_inside_scope', () => {
  const patterns = '  - "native-bridge/installer/macos/**"\n  - "native-bridge/host/**"\n';
  const text = ruleText(`trigger: glob\nglobs:\n${patterns}paths:\n${patterns}`);
  const files = cleanFiles();
  withRule(files, 'native-bridge-multi.md', text, 'native-bridge');
  assert.deepEqual(findingsFor(files), []);
});

test('veles: test_scripts_rule_scope', () => {
  // The fixture is veles's shipped `scripts-verify-commands.md`: a node rule pointing at one file.
  const text = `${nodeRuleText('scripts/verify-commands.json')}See docs/verify.md for the table.\n`;
  const frontmatter = parseFrontmatter(text);
  assert.equal(frontmatter.trigger, 'glob');
  assert.deepEqual(frontmatter.globs, ['scripts/verify-commands.json']);
  assert.deepEqual(frontmatter.paths, ['scripts/verify-commands.json']);
  const pattern = frontmatter.globs[0] as string;
  const regex = new RegExp(`^${escapeRegExp(pattern).replace(/\\\*/g, '.*')}$`);
  assert.equal(regex.test('scripts/verify-commands.json'), true);
  assert.equal(regex.test('scripts/verify.py'), false);
  assert.ok(text.includes('docs/verify.md'));
  const files = cleanFiles();
  withRule(files, 'scripts-verify-commands.md', text, 'scripts');
  assert.deepEqual(findingsFor(files), []);
});

test('veles: test_node_rule_rejects_parent_directory_traversal', () => {
  const files = cleanFiles();
  withRule(
    files,
    'android-traversal.md',
    ruleText('trigger: glob\nglobs:\n  - "android/../rust/**"\npaths:\n  - "android/../rust/**"\n'),
    'android',
  );
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/android-traversal.md', '`globs` must not use parent-directory traversal'),
    finding('.agents/rules/android-traversal.md', '`paths` must not use parent-directory traversal'),
  ]);
});

test('veles: test_node_rule_rejects_pattern_outside_scope', () => {
  const files = cleanFiles();
  withRule(
    files,
    'macos-cross.md',
    ruleText(
      'trigger: glob\nglobs:\n  - "native-bridge/installer/macos/**"\n  - "native-bridge/host/**"\n' +
        'paths:\n  - "native-bridge/installer/macos/**"\n  - "native-bridge/host/**"\n',
    ),
    'macos',
  );
  const findings = findingsFor(files);
  const folder = 'native-bridge/installer/macos/';
  const got = '"native-bridge/host/**"';
  assertFinding(
    findings,
    '.agents/rules/macos-cross.md',
    `\`globs\` must list patterns under \`${folder}\`, got ${got}`,
  );
  assertFinding(
    findings,
    '.agents/rules/macos-cross.md',
    `\`paths\` must list patterns under \`${folder}\`, got ${got}`,
  );
  assert.equal(findings.length, 2, JSON.stringify(findings));
});

test('veles: test_brace_expansion_fails', () => {
  const files = cleanFiles();
  withRule(
    files,
    'android-braces.md',
    ruleText('trigger: glob\nglobs:\n  - "android/{app,core}/**"\npaths:\n  - "android/{app,core}/**"\n'),
    'android',
  );
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/android-braces.md', '`globs` must not use brace expansion'),
    finding('.agents/rules/android-braces.md', '`paths` must not use brace expansion'),
  ]);
});

test('veles: test_node_rule_requires_trigger_glob', () => {
  const cases: string[] = [
    ruleText('globs:\n  - "android/**"\npaths:\n  - "android/**"\n'),
    ruleText('trigger: always_on\nglobs:\n  - "android/**"\npaths:\n  - "android/**"\n'),
  ];
  for (const text of cases) {
    const files = cleanFiles();
    withRule(files, 'android-trigger.md', text, 'android');
    assert.deepEqual(findingsFor(files), [
      finding('.agents/rules/android-trigger.md', 'must have frontmatter `trigger: glob`'),
    ]);
  }
});

test('veles: test_rule_not_listed_by_scope_agents_md_fails', () => {
  // Cross-folder "read this rule" pointers neither count as a listing nor fail the check.
  const files = cleanFiles();
  files['.agents/rules/android-test.md'] = nodeRuleText('android/**');
  for (const path of ['AGENTS.md', 'rust/AGENTS.md', 'protocol/AGENTS.md']) {
    files[path] = listed(files[path] as string, ['android-test.md']);
  }
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/android-test.md', 'is not listed in android/AGENTS.md'),
  ]);
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-test.md']);
  assert.deepEqual(findingsFor(files), []);
});

test('veles: test_repo_rules_listed_by_root', () => {
  // veles's second finding comes from `check_always_on_rules`, which Task 12 ports.
  const files = cleanFiles();
  files['AGENTS.md'] = rootText().replace('`.agents/rules/repo-tracker-intake.md`', '`BUILD.md`');
  assert.deepEqual(findingsFor(files), [finding('.agents/rules/repo-tracker-intake.md', 'is not listed in AGENTS.md')]);
  files['AGENTS.md'] = rootText();
  assert.deepEqual(findingsFor(files), []);
});

test('veles: test_listed_rule_file_missing_fails', () => {
  const files = cleanFiles();
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-ghost.md']);
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/android-ghost.md', 'is referenced by android/AGENTS.md but does not exist'),
  ]);
});

test('veles: test_reference_must_match_whole_rule_path', () => {
  // `.agents/rules/android-x.md.bak` is not a mention of `android-x.md`: it must not satisfy the
  // listing, and it must not be reported as a missing rule file either.
  const files = cleanFiles();
  files['.agents/rules/android-x.md'] = nodeRuleText('android/**');
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-x.md.bak']);
  assert.deepEqual(findingsFor(files), [finding('.agents/rules/android-x.md', 'is not listed in android/AGENTS.md')]);
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-x.md']);
  assert.deepEqual(findingsFor(files), []);
});

test('veles: test_reference_prefix_does_not_fail_as_missing', () => {
  const files = cleanFiles();
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-ghost.md.bak']);
  assert.deepEqual(findingsFor(files), []);
});

test('veles: test_empty_topic_fails', () => {
  const files = cleanFiles();
  files['.agents/rules/android-.md'] = nodeRuleText('android/**');
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-.md']);
  assert.deepEqual(findingsFor(files), [
    finding('.agents/rules/android-.md', 'has an empty topic; name rules `<scope>-<topic>.md`'),
  ]);
});

test('veles: test_oversized_rule_skips_content_parsing', () => {
  // An always-on rule keeps its name: the size check must not become a layout finding too.
  const cases: Array<[string, string, number]> = [
    ['repo-no-time-based-tests.md', 'repo', REPO_RULE_SIZE_MAX],
    ['android-huge.md', 'android', RULE_SIZE_MAX],
  ];
  for (const [name, scope, cap] of cases) {
    const text = `not a frontmatter block\n${'y'.repeat(cap)}\n`;
    const files = cleanFiles();
    withRule(files, name, text, scope);
    const base = memorySnapshot({ files });
    const path = `.agents/rules/${name}`;
    let read = false;
    const snap = {
      ...base,
      read: (entry: string) => {
        if (entry === path) read = true;
        return base.read(entry);
      },
    };
    assert.deepEqual(ruleFindings(settingsFor({}), snap), [
      finding(path, `is ${text.length} bytes; the rule size cap is ${cap} bytes`),
    ]);
    assert.equal(read, false, `${name} must not be read`);
  }
});

test('rules absent reports nothing even with a badly named rule file', () => {
  const { settings, errors } = parseSettings({});
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  const snap = memorySnapshot({ files: { 'AGENTS.md': '# AGENTS.md\n', '.agents/rules/bad name.txt': 'x\n' } });
  assert.deepEqual(ruleFindings(settings as Settings, snap), []);
});

test('rules {} with no rule folder reports nothing', () => {
  assert.deepEqual(findingsFor({ 'AGENTS.md': '# AGENTS.md\n' }), []);
});

test('a custom rules.dir appears in messages', () => {
  const files: Record<string, string> = {
    'AGENTS.md': `${nestedText()}- \`docs/rules/ghost.md\`\n`,
    'docs/rules/android/extra.md': nodeRuleText('android/**'),
    '.agents/rules/android-bad.txt': 'ignored when the folder is not the rules dir\n',
  };
  assert.deepEqual(findingsFor(files, { dir: 'docs/rules' }), [
    finding('docs/rules/android/extra.md', 'is in a subdirectory; `docs/rules/` is flat'),
    finding('docs/rules/ghost.md', 'is referenced by AGENTS.md but does not exist'),
  ]);
});

test('a moved rule is skipped by the per-file checks', () => {
  const rules = { moved: { 'repo-old.md': '.agents/hooked-rules/repo-old.md' } };
  const files = {
    'AGENTS.md': listed(nestedText(), ['repo-old.md']),
    '.agents/rules/repo-old.md': 'not a frontmatter block\n',
  };
  assert.deepEqual(findingsFor(files, rules), []);
});

test("a moved rule's listed old path is not reported as missing", () => {
  const rules = { moved: { 'repo-old.md': '.agents/hooked-rules/repo-old.md' } };
  assert.deepEqual(findingsFor({ 'AGENTS.md': listed(nestedText(), ['repo-old.md']) }, rules), []);
});

test('without moved settings a listed missing rule is reported', () => {
  assert.deepEqual(findingsFor({ 'AGENTS.md': listed(nestedText(), ['repo-old.md']) }), [
    finding('.agents/rules/repo-old.md', 'is referenced by AGENTS.md but does not exist'),
  ]);
});

test('ruleReferences maps each scope file to the rule paths it mentions', () => {
  const files = cleanFiles();
  files['android/AGENTS.md'] = listed(files['android/AGENTS.md'] as string, ['android-x.md', 'android-y.md.bak']);
  const references = ruleReferences(settingsFor({}), memorySnapshot({ files }));
  assert.deepEqual(references.get('AGENTS.md'), new Set(REPO_RULES.map((name) => `.agents/rules/${name}`)));
  assert.deepEqual(references.get('android/AGENTS.md'), new Set(['.agents/rules/android-x.md']));
  assert.equal(references.size, 2);
});
