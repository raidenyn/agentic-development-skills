// The commits config section (design D3): every key optional with defaults, and every bad key or
// value reported with the `commits.<key>: ` prefix the CLI prints after the file name.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  CONVENTIONAL_RULES,
  defaultSettings,
  headerPattern,
  NO_SECTION,
  parseSettings,
  passPatterns,
  readSettings,
  TOOL,
} from './settings.mts';
import type { Settings } from './settings.types.mts';

function settingsFor(section: unknown): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  return settings;
}

function onlyError(section: unknown): string {
  const { errors, missing } = parseSettings(section);
  assert.equal(missing, false);
  assert.equal(errors.length, 1, JSON.stringify(errors));
  return errors[0] as string;
}

function configRepo(text?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'commits-settings-'));
  if (text !== undefined) {
    mkdirSync(join(dir, '.agents'), { recursive: true });
    writeFileSync(join(dir, '.agents', 'harness.json'), text);
  }
  return dir;
}

const TODAY = /^(feat|fix|perf|docs|chore|ci|build|refactor|test|style|revert)(\([a-z0-9-]+\))?!?: \S.*/;
const HEADER_SAMPLES = [
  'feat: x',
  'feat(a-b)!: x',
  'feat(A): x',
  'feat(): x',
  'feat:x',
  'Feat: x',
  'featx: y',
  'feat(a.b): x',
  'revert: x',
  'feat: ',
];
const VELES = {
  scope: '[a-z0-9][a-z0-9./-]*',
  titleMax: 100,
  squashSuffix: true,
  breakingNeedsBang: true,
  blankSecondLine: true,
  pass: ['^Merge ', '^Revert "', '^fixup! ', '^squash! ', '^amend! '],
};
const LINE_MCP = {
  types: ['feat', 'fix', 'refactor', 'test', 'docs', 'chore', 'ci', 'build', 'perf'],
  scope: '.*',
  titleMax: 100,
  pass: ['^Merge (branch|pull request|remote-tracking branch)\\b'],
  conventional: {
    'body-max-line-length': 'error',
    'footer-max-line-length': 'error',
    'header-max-length': 'error',
    'header-trim': 'error',
    'subject-case': 'error',
    'subject-empty': 'error',
    'subject-full-stop': 'error',
    'type-case': 'error',
    'type-empty': 'error',
    'type-enum': 'error',
    'body-leading-blank': 'warning',
    'footer-leading-blank': 'warning',
  },
};

test('the tool name, missing-section message and rule list are the documented ones', () => {
  assert.equal(TOOL, 'commits');
  assert.equal(NO_SECTION, 'no "commits" section; run install');
  assert.deepEqual(CONVENTIONAL_RULES, [
    'body-leading-blank',
    'body-max-line-length',
    'footer-leading-blank',
    'footer-max-line-length',
    'header-max-length',
    'header-trim',
    'subject-case',
    'subject-empty',
    'subject-full-stop',
    'type-case',
    'type-empty',
    'type-enum',
  ]);
});

test('an empty section fills every default', () => {
  assert.deepEqual(parseSettings({}), { settings: defaultSettings(), errors: [], missing: false });
});

test('the defaults are the documented ones', () => {
  const settings = defaultSettings();
  assert.deepEqual(settings.types, [
    'feat',
    'fix',
    'perf',
    'docs',
    'chore',
    'ci',
    'build',
    'refactor',
    'test',
    'style',
    'revert',
  ]);
  assert.equal(settings.scope, '[a-z0-9-]+');
  assert.equal(settings.headerMax, 100);
  assert.equal(settings.titleMax, 92);
  assert.equal(settings.squashSuffix, false);
  assert.equal(settings.breakingNeedsBang, false);
  assert.equal(settings.blankSecondLine, false);
  assert.deepEqual(settings.pass, ['^Merge ', '^Revert "', '^Reapply "', '^fixup! ', '^squash! ', '^amend! ']);
  assert.deepEqual(settings.conventional, {});
});

test('the default header pattern matches exactly what today’s pattern matches', () => {
  const pattern = headerPattern(defaultSettings());
  for (const header of HEADER_SAMPLES) assert.equal(pattern.test(header), TODAY.test(header), header);
});

test('a scope with an alternation matches its own value and not a stray suffix', () => {
  const pattern = headerPattern(settingsFor({ scope: 'api|ui' }));
  assert.equal(pattern.test('feat(ui): x'), true);
  assert.equal(pattern.test('ui): x'), false);
  // Without the non-capturing group, the `ui)` alternative would swallow this suffix.
  assert.equal(pattern.test('featui): x'), false);
});

test('a scope with its own groups leaves type, scope and bang intact', () => {
  const groups = headerPattern(settingsFor({ scope: '(?<area>api|ui)' })).exec('feat(ui)!: x')?.groups;
  assert.equal(groups?.type, 'feat');
  assert.equal(groups?.scope, '(ui)');
  assert.equal(groups?.bang, '!');
  assert.equal(groups?.area, 'ui');
});

test('pass patterns compile the configured sources', () => {
  const patterns = passPatterns(settingsFor({ pass: ['^Merge ', '^fixup! '] }));
  assert.equal(patterns.length, 2);
  assert.equal(patterns[0]?.test('Merge branch'), true);
  assert.equal(patterns[1]?.test('fixup! feat: x'), true);
  assert.equal(patterns[1]?.test('feat: x'), false);
});

test('an undefined section is the defaults and is missing', () => {
  assert.deepEqual(parseSettings(undefined), { settings: defaultSettings(), errors: [], missing: true });
});

test('a repo with no config file or without a commits section is missing, with defaults', () => {
  const repos = [configRepo(), configRepo('{"instruction-files": {}, "verify-gate": {}}')];
  for (const repo of repos) {
    assert.deepEqual(readSettings(repo), { settings: defaultSettings(), errors: [], missing: true });
  }
});

test('a section in the config file is read and not missing', () => {
  const repo = configRepo('{"commits": {"titleMax": 100}}');
  const { settings, errors, missing } = readSettings(repo);
  assert.deepEqual(errors, []);
  assert.equal(missing, false);
  assert.equal(settings.titleMax, 100);
  assert.equal(settings.headerMax, 100);
});

test('a config file that is not valid JSON is one error without the repeated path', () => {
  const repo = configRepo('not json');
  const { settings, errors, missing } = readSettings(repo);
  assert.equal(missing, false);
  assert.equal(errors.length, 1);
  assert.match(errors[0] as string, /^is not valid JSON: /);
  assert.ok(!(errors[0] as string).includes(repo), errors[0] as string);
  assert.deepEqual(settings, defaultSettings());
});

test('a config file that is not a JSON object is one error without the repeated path', () => {
  const repo = configRepo('[]');
  assert.deepEqual(readSettings(repo).errors, ['must contain a JSON object']);
});

test('an unreadable config file is one error that keeps the failing path', () => {
  const repo = configRepo();
  const file = join(repo, '.agents', 'harness.json');
  mkdirSync(file, { recursive: true });
  const { errors } = readSettings(repo);
  assert.equal(errors.length, 1);
  assert.ok((errors[0] as string).startsWith(`cannot read ${file}: `), errors[0] as string);
});

test('a section that is not an object is one error', () => {
  for (const section of [null, [], 'x', 1, true]) {
    assert.equal(onlyError(section), 'commits: must be an object');
  }
});

test('an unknown key is one error named by its dotted key', () => {
  for (const section of [{ typs: [] }, { 'title-max': 100 }, { Types: ['feat'] }]) {
    const error = onlyError(section);
    assert.match(error, /^commits\.[^:]+: /);
  }
  const error = onlyError({ typs: [] });
  assert.match(error, /^commits\.typs: /);
  assert.match(error, /typs/);
});

test('types must be a non-empty array of lower-case words', () => {
  for (const section of [
    { types: [] },
    { types: ['Feat'] },
    { types: 'feat' },
    { types: ['feat', 1] },
    { types: [null] },
  ]) {
    assert.match(onlyError(section), /^commits\.types: /);
  }
  assert.match(onlyError({ types: [] }), /^commits\.types: /);
  assert.match(onlyError({ types: ['Feat'] }), /"Feat"/);
  assert.match(onlyError({ types: 'feat' }), /"feat"/);
  // JSON values print as JSON, with no extra wrapping quotes and with inner quotes escaped.
  assert.match(onlyError({ types: [[]] }), /^commits\.types: \[\] is not a lower-case word$/);
  assert.match(onlyError({ types: ['a"b'] }), /^commits\.types: "a\\"b" is not a lower-case word$/);
});

test('headerMax and titleMax must be positive integers', () => {
  for (const section of [{ headerMax: 0 }, { headerMax: -1 }, { headerMax: 1.5 }, { headerMax: '100' }]) {
    assert.match(onlyError(section), /^commits\.headerMax: /);
  }
  assert.match(onlyError({ headerMax: 0 }), /0/);
  assert.match(onlyError({ titleMax: 1.5 }), /^commits\.titleMax: /);
  assert.match(onlyError({ titleMax: 1.5 }), /1\.5/);
});

test('the three booleans must be booleans', () => {
  assert.match(onlyError({ squashSuffix: 'yes' }), /^commits\.squashSuffix: /);
  assert.match(onlyError({ squashSuffix: 'yes' }), /"yes"/);
  assert.match(onlyError({ breakingNeedsBang: 1 }), /^commits\.breakingNeedsBang: /);
  assert.match(onlyError({ blankSecondLine: null }), /^commits\.blankSecondLine: /);
});

test('scope and pass must be valid regular expressions', () => {
  assert.match(onlyError({ scope: '(' }), /^commits\.scope: /);
  assert.match(onlyError({ scope: 1 }), /^commits\.scope: /);
  assert.match(onlyError({ pass: ['['] }), /^commits\.pass\.0: /);
  assert.match(onlyError({ pass: 'x' }), /^commits\.pass: /);
  assert.match(onlyError({ pass: [1] }), /^commits\.pass\.0: /);
});

test('pass reports every bad entry by index with the compiler reason', () => {
  const { errors } = parseSettings({ pass: ['^ok ', '[', 1] });
  assert.equal(errors.length, 2);
  assert.match(errors[0] as string, /^commits\.pass\.1: /);
  assert.match(errors[0] as string, /is not a valid regular expression: /);
  assert.match(errors[1] as string, /^commits\.pass\.2: /);
  assert.match(errors[1] as string, /must be a regular expression source/);
});

test('a scope that breaks the full header pattern is a setting error, never a stack trace', () => {
  assert.match(onlyError({ scope: '(?<type>a)' }), /^commits\.scope: /);
  assert.match(onlyError({ scope: '(?<scope>a)' }), /^commits\.scope: /);
});

test('conventional names a known rule and a known severity', () => {
  assert.match(onlyError({ conventional: { 'subject-cased': 'error' } }), /^commits\.conventional\.subject-cased: /);
  assert.match(onlyError({ conventional: { 'type-enum': 'fatal' } }), /^commits\.conventional\.type-enum: /);
  assert.match(onlyError({ conventional: { 'type-enum': 'fatal' } }), /"fatal"/);
  assert.match(onlyError({ conventional: [] }), /^commits\.conventional: /);
});

test('the veles section parses with no error', () => {
  const { settings, errors, missing } = parseSettings(VELES);
  assert.deepEqual(errors, []);
  assert.equal(missing, false);
  assert.equal(settings.scope, VELES.scope);
  assert.equal(settings.titleMax, 100);
  assert.equal(settings.squashSuffix, true);
  assert.equal(settings.breakingNeedsBang, true);
  assert.equal(settings.blankSecondLine, true);
  assert.deepEqual(settings.pass, VELES.pass);
});

test('the line-mcp section parses with no error', () => {
  const { settings, errors, missing } = parseSettings(LINE_MCP);
  assert.deepEqual(errors, []);
  assert.equal(missing, false);
  assert.deepEqual(settings.types, LINE_MCP.types);
  assert.equal(settings.scope, '.*');
  assert.equal(settings.titleMax, 100);
  assert.deepEqual(settings.conventional, LINE_MCP.conventional);
});
