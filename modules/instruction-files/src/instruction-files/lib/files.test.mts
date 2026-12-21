// The root file, node files and node map (design D5), porting veles's `_check_root`,
// `_check_nested_files`, `_node_map` and `_check_node_map`: the notices and the twelve veles node
// folders live in the test settings, and the ported tests assert the new messages of D5's table.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { Finding } from './finding.types.mts';
import { fileFindings, nestedFiles } from './files.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

const NOTICE_ROOT =
  '> **Run your agent from the repository root.** Scoped rules in `.agents/rules/` load only from there.';
const NOTICE_NESTED =
  '> **Run your agent from the repository root.** Scoped rules in `.agents/rules/` load only from there; ' +
  "if you started in this folder, read this folder's rule files listed below by hand.";
const NODE_FILES = [
  'android/AGENTS.md',
  'web-extension/AGENTS.md',
  'rust/AGENTS.md',
  'protocol/AGENTS.md',
  'native-bridge/AGENTS.md',
  'native-bridge/host/AGENTS.md',
  'native-bridge/installer/AGENTS.md',
  'native-bridge/installer/macos/AGENTS.md',
  'native-bridge/installer/windows/AGENTS.md',
  'verify/AGENTS.md',
  'scripts/AGENTS.md',
  'docs/AGENTS.md',
];
const CAP = 40;
const SUFFIX = '/AGENTS.md';

function nodeOf(path: string): string {
  return path.slice(0, -SUFFIX.length);
}

/** The settings the veles fixture implies: its notices, twelve node folders and the 40-line cap. */
function cleanSettings(): Settings {
  return settingsFor({});
}

function settingsFor(overrides: { root?: Record<string, unknown>; nodes?: Record<string, unknown> } = {}): Settings {
  const section = {
    root: { cap: CAP, lines: [NOTICE_ROOT], ...overrides.root },
    nodes: { paths: NODE_FILES.map(nodeOf), cap: CAP, lines: [NOTICE_NESTED, '## Rules'], ...overrides.nodes },
  };
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

interface NestedOptions {
  notice?: string | null;
  rules?: boolean;
  targetLines?: number;
}

/** Veles's `nested_text`: the nested notice, a command section and a `## Rules` section. */
function nestedText(node: string, options: NestedOptions = {}): string {
  const notice = options.notice === undefined ? NOTICE_NESTED : options.notice;
  const lines = [`# ${node}/AGENTS.md`, ''];
  if (notice !== null) lines.push(notice, '');
  lines.push('## Commands', '', 'None.', '');
  if (options.rules === false) lines.push('## Notes', '', 'No rules section here.');
  else lines.push('## Rules', '', 'Follow `.agents/rules/`.');
  return pad(lines, options.targetLines);
}

interface RootOptions {
  dirs?: string[];
  targetLines?: number;
  notice?: string | null;
}

/** Veles's `root_text`: the root notice and a node map of the given files. */
function rootText(options: RootOptions = {}): string {
  const dirs = options.dirs ?? NODE_FILES;
  const notice = options.notice === undefined ? NOTICE_ROOT : options.notice;
  const lines = ['# AGENTS.md', ''];
  if (notice !== null) lines.push(notice, '');
  lines.push('## Node map', '');
  for (const path of dirs) {
    const node = nodeOf(path);
    lines.push(`- \`${node}/\` — the ${node} node.`);
  }
  return pad(lines, options.targetLines);
}

/** The line-cap filler veles appends, then one trailing newline. */
function pad(lines: string[], targetLines: number | undefined): string {
  if (targetLines !== undefined) {
    if (lines.length > targetLines) throw new Error(`base text is already ${lines.length} lines`);
    lines.push(...Array<string>(targetLines - lines.length).fill('Filler line for the line cap.'));
  }
  return `${lines.join('\n')}\n`;
}

/** The clean fixture for these groups: a valid root file and all twelve nested files. */
function cleanFiles(): Record<string, string> {
  const files: Record<string, string> = { 'AGENTS.md': rootText() };
  for (const path of NODE_FILES) files[path] = nestedText(nodeOf(path));
  return files;
}

function findingsFor(settings: Settings, files: Record<string, string>): Finding[] {
  return fileFindings(settings, memorySnapshot({ files }));
}

function finding(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

/** One error for `path` whose message contains `fragment`, as veles's `assert_finding` checks. */
function assertFinding(findings: Finding[], path: string, fragment: string): Finding {
  const matching = findings.filter((entry) => entry.path === path && entry.message.includes(fragment));
  assert.equal(
    matching.length,
    1,
    `expected one finding for ${path} containing ${fragment}, got ${JSON.stringify(findings)}`,
  );
  assert.equal(matching[0].severity, 'error');
  return matching[0];
}

test('veles: test_agents_line_boundaries', () => {
  const cases: [string, number, number][] = [
    ['AGENTS.md', 40, 0],
    ['AGENTS.md', 41, 1],
    ['rust/AGENTS.md', 40, 0],
    ['rust/AGENTS.md', 41, 1],
  ];
  for (const [path, target, expected] of cases) {
    const files = cleanFiles();
    const options = { targetLines: target };
    files[path] = path === 'AGENTS.md' ? rootText(options) : nestedText('rust', options);
    const findings = findingsFor(cleanSettings(), files);
    const cap = findings.filter((entry) => entry.path === path && entry.message.includes('the cap is 40 lines'));
    assert.equal(cap.length, expected, JSON.stringify(findings));
    if (expected === 1) assert.equal(cap[0].message, `has ${target} lines; the cap is 40 lines`);
  }
});

test('veles: test_nested_missing_rules_section_fails', () => {
  const files = cleanFiles();
  files['scripts/AGENTS.md'] = nestedText('scripts', { rules: false });
  const findings = findingsFor(cleanSettings(), files);
  assertFinding(findings, 'scripts/AGENTS.md', 'is missing the required line "## Rules"');
  assert.equal(findings.length, 1, JSON.stringify(findings));
});

test('veles: test_crlf_agents_md_notice_still_matches', () => {
  const files = cleanFiles();
  files['AGENTS.md'] = rootText().replace(/\n/g, '\r\n');
  files['web-extension/AGENTS.md'] = nestedText('web-extension').replace(/\n/g, '\r\n');
  assert.deepEqual(findingsFor(cleanSettings(), files), []);
});

test('veles: test_missing_notice_fails', () => {
  const files = cleanFiles();
  files['AGENTS.md'] = rootText({ notice: null });
  files['rust/AGENTS.md'] = nestedText('rust', { notice: null });
  const findings = findingsFor(cleanSettings(), files);
  assertFinding(findings, 'AGENTS.md', `is missing the required line "${NOTICE_ROOT}"`);
  assertFinding(findings, 'rust/AGENTS.md', `is missing the required line "${NOTICE_NESTED}"`);
  assert.equal(findings.length, 2, JSON.stringify(findings));
});

test('veles: test_missing_node_file_fails', () => {
  const files = cleanFiles();
  delete files['verify/AGENTS.md'];
  files['AGENTS.md'] = rootText({ dirs: NODE_FILES.filter((path) => path !== 'verify/AGENTS.md') });
  const findings = findingsFor(cleanSettings(), files);
  assertFinding(findings, 'verify/AGENTS.md', 'is a required AGENTS.md and is missing');
  assert.equal(findings.length, 1, JSON.stringify(findings));
});

test('veles: test_unlisted_nested_agents_md_fails', () => {
  const files = cleanFiles();
  files['extra/AGENTS.md'] = nestedText('extra');
  const findings = findingsFor(cleanSettings(), files);
  assertFinding(findings, 'extra/AGENTS.md', 'is not listed in the root node map');
  assert.equal(findings.length, 1, JSON.stringify(findings));
});

test('veles: test_extra_nested_agents_md_without_notice_or_rules_fails', () => {
  const files = cleanFiles();
  files['extra/AGENTS.md'] = '# extra/AGENTS.md\n\n## Commands\n\nNone.\n';
  files['AGENTS.md'] = rootText({ dirs: [...NODE_FILES, 'extra/AGENTS.md'] });
  const findings = findingsFor(cleanSettings(), files);
  assertFinding(findings, 'extra/AGENTS.md', `is missing the required line "${NOTICE_NESTED}"`);
  assertFinding(findings, 'extra/AGENTS.md', 'is missing the required line "## Rules"');
  assert.equal(findings.length, 2, JSON.stringify(findings));
});

test('veles: test_listed_missing_file_fails', () => {
  const files = cleanFiles();
  files['AGENTS.md'] = rootText({ dirs: [...NODE_FILES, 'ghost/AGENTS.md'] });
  const findings = findingsFor(cleanSettings(), files);
  assertFinding(findings, 'ghost/AGENTS.md', 'is listed in the root node map but is not a tracked AGENTS.md');
  assert.equal(findings.length, 1, JSON.stringify(findings));
});

test('a missing root file is one finding', () => {
  const findings = fileFindings(settingsFor({ nodes: { paths: [] } }), memorySnapshot({ files: {} }));
  assert.deepEqual(findings, [finding('AGENTS.md', 'is missing')]);
});

test('a lone carriage return counts as a line break', () => {
  const settings = settingsFor({ root: { cap: 1, lines: [] }, nodes: { paths: [] } });
  const findings = findingsFor(settings, { 'AGENTS.md': 'a\rb\r' });
  assert.deepEqual(findings, [finding('AGENTS.md', 'has 2 lines; the cap is 1 lines')]);
});

test('a required node folder absent from the snapshot is one finding', () => {
  const settings = settingsFor({ nodes: { paths: ['ghost'] } });
  const findings = findingsFor(settings, { 'AGENTS.md': rootText({ dirs: [] }) });
  assert.deepEqual(findings, [finding('ghost/AGENTS.md', 'is a required AGENTS.md and is missing')]);
});

test('a node map line with a space in the folder is not matched', () => {
  const settings = settingsFor({ root: { lines: [] }, nodes: { paths: [] } });
  const files = {
    'AGENTS.md': '# AGENTS.md\n\n## Node map\n\n- `docs/ä b/` — x\n',
    'docs/ä b/AGENTS.md': nestedText('docs/ä b'),
  };
  assert.deepEqual(findingsFor(settings, files), [finding('docs/ä b/AGENTS.md', 'is not listed in the root node map')]);
});

test('the nested file set unions the configured folders with the tracked nested files, sorted', () => {
  const settings = settingsFor({ root: { lines: [] }, nodes: { paths: ['configured'], lines: [] } });
  const snap = memorySnapshot({
    files: {
      'AGENTS.md': rootText(),
      'tracked/AGENTS.md': nestedText('tracked'),
      'untracked/AGENTS.md': nestedText('untracked'),
      'other/NOTES.md': '# Notes\n',
    },
    untracked: ['untracked/AGENTS.md'],
  });
  assert.deepEqual(nestedFiles(settings, snap), ['configured/AGENTS.md', 'tracked/AGENTS.md']);
});
