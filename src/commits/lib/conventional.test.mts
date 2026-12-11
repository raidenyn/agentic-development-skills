// The twelve config-conventional rules (design D6): each one alone against a message that breaks only
// that rule, then together in the order design D4 fixes, the base check first, the body rules and the
// conventional rules in alphabetical order. Messages are in memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lintMessage } from './lint.mts';
import { printFindings } from './output.mts';
import { defaultSettings, parseSettings } from './settings.mts';
import type { ConventionalRule, Settings } from './settings.types.mts';

// Line-mcp's starting section of design D11, all twelve rules on and both leading-blank rules as
// warnings.
const LINE_MCP_SECTION = {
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

const DEFAULT_TYPES = 'feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert';
const LINE_MCP_TYPES = 'feat, fix, refactor, test, docs, chore, ci, build, perf';
const SUBJECT_CASE = 'subject must not be sentence-case, start-case, pascal-case, upper-case';

function settingsFor(section: unknown): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  return settings;
}

/** Settings with only these conventional rules on (design D6), plus any other section keys. */
function rules(conventional: Record<string, string>, extra: Record<string, unknown> = {}): Settings {
  return settingsFor({ ...extra, conventional });
}

/** The three-line invalid-header message, with the types the settings list. */
function invalidHeader(header: string, types = DEFAULT_TYPES): string {
  return (
    `invalid commit header: '${header}'\n` +
    "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
    `types: ${types}`
  );
}

// One message per rule that breaks only that rule: `feat: x` or another header the base check passes
// wherever the rule allows it, so the rule's finding is the last one.
const RULE_CASES: [rule: ConventionalRule, message: string, text: string][] = [
  ['body-leading-blank', 'feat: x\nbody', 'body must have leading blank line'],
  ['body-max-line-length', `feat: x\n\n${'a'.repeat(101)}`, "body's lines must not be longer than 100 characters"],
  ['footer-leading-blank', 'feat: x\n\nbody\nSigned-off-by: a', 'footer must have leading blank line'],
  [
    'footer-max-line-length',
    `feat: x\n\nSigned-off-by: ${'a'.repeat(101)}`,
    "footer's lines must not be longer than 100 characters",
  ],
  ['header-max-length', '😀'.repeat(51), 'header must not be longer than 100 characters, current length is 102'],
  ['header-trim', 'feat: x ', 'header must not end with whitespace'],
  ['subject-case', 'feat: Add thing', SUBJECT_CASE],
  ['subject-empty', 'feat: ', 'subject may not be empty'],
  ['subject-full-stop', 'feat: x.', 'subject may not end with full stop'],
  ['type-case', 'Feat: X', 'type must be lower-case'],
  ['type-empty', 'update stuff', 'type may not be empty'],
  ['type-enum', 'wip: x', `type must be one of [${DEFAULT_TYPES}]`],
];

test('each rule with only itself on reports its own message and exits 1', () => {
  for (const [rule, message, text] of RULE_CASES) {
    const findings = lintMessage(message, 'file', rules({ [rule]: 'error' }));
    assert.deepEqual(findings.at(-1), { severity: 'error', text: `${text} [${rule}]` }, rule);
    assert.equal(
      printFindings(findings, () => {}),
      1,
      rule,
    );
  }
});

test('body-leading-blank as a warning prints one warning and exits 0', () => {
  const findings = lintMessage('feat: x\nbody', 'file', rules({ 'body-leading-blank': 'warning' }));
  assert.deepEqual(findings, [{ severity: 'warning', text: 'body must have leading blank line [body-leading-blank]' }]);
  assert.equal(
    printFindings(findings, () => {}),
    0,
  );
});

test('footer-leading-blank as a warning prints one warning and exits 0', () => {
  const message = 'feat: x\n\nbody\nSigned-off-by: a';
  const findings = lintMessage(message, 'file', rules({ 'footer-leading-blank': 'warning' }));
  assert.deepEqual(findings, [
    { severity: 'warning', text: 'footer must have leading blank line [footer-leading-blank]' },
  ]);
  assert.equal(
    printFindings(findings, () => {}),
    0,
  );
});

// Design D6 wants an empty line, not a blank one: a whitespace-only separator is not empty. D5's
// blankSecondLine setting is the one that deliberately trims for "blank".
test('body-leading-blank rejects a whitespace-only separator', () => {
  assert.deepEqual(lintMessage('feat: x\n  \nbody', 'file', rules({ 'body-leading-blank': 'error' })), [
    { severity: 'error', text: 'body must have leading blank line [body-leading-blank]' },
  ]);
});

test('footer-leading-blank rejects a whitespace-only separator', () => {
  const message = 'feat: x\n\nbody\n  \nSigned-off-by: a';
  assert.deepEqual(lintMessage(message, 'file', rules({ 'footer-leading-blank': 'error' })), [
    { severity: 'error', text: 'footer must have leading blank line [footer-leading-blank]' },
  ]);
});

test('a long body line with a URL passes body-max-line-length', () => {
  const url = 'https://example.com/x';
  const line = `${url} ${'a'.repeat(140 - url.length - 1)}`;
  assert.equal(line.length, 140);
  assert.deepEqual(lintMessage(`feat: x\n\n${line}`, 'file', rules({ 'body-max-line-length': 'error' })), []);
});

test('a long footer line with a URL passes footer-max-line-length', () => {
  const url = 'https://example.com/x';
  const line = `Signed-off-by: ${url} ${'a'.repeat(101)}`;
  assert.ok(line.length > 100);
  assert.deepEqual(lintMessage(`feat: x\n\n${line}`, 'file', rules({ 'footer-max-line-length': 'error' })), []);
});

test('header-max-length measures UTF-16 code units', () => {
  const header = '😀'.repeat(51);
  assert.equal(header.length, 102);
  assert.equal([...header].length, 51);
  assert.deepEqual(lintMessage(header, 'file', rules({ 'header-max-length': 'error' })), [
    { severity: 'error', text: invalidHeader(header) },
    {
      severity: 'error',
      text: 'header must not be longer than 100 characters, current length is 102 [header-max-length]',
    },
  ]);
});

test('header-max-length uses the title limit in title mode', () => {
  const title = `feat: ${'a'.repeat(89)}`;
  assert.equal(title.length, 95);
  assert.deepEqual(lintMessage(title, 'title', rules({ 'header-max-length': 'error' }, { titleMax: 100 })), []);
  assert.deepEqual(lintMessage(title, 'title', rules({ 'header-max-length': 'error' })), [
    { severity: 'error', text: 'header is 95 characters (max 92)' },
    {
      severity: 'error',
      text: 'header must not be longer than 92 characters, current length is 95 [header-max-length]',
    },
  ]);
});

test('header-max-length measures the header after squashSuffix', () => {
  const header = `feat: ${'a'.repeat(92)} (#1)`;
  assert.equal(header.length, 103);
  assert.deepEqual(lintMessage(header, 'file', rules({ 'header-max-length': 'error' }, { squashSuffix: true })), []);
  assert.deepEqual(lintMessage(header, 'file', rules({ 'header-max-length': 'error' })), [
    { severity: 'error', text: 'header is 103 characters (max 100)' },
    {
      severity: 'error',
      text: 'header must not be longer than 100 characters, current length is 103 [header-max-length]',
    },
  ]);
});

test('header-trim names the side or both sides', () => {
  const cases: [header: string, text: string][] = [
    [' feat: x', 'header must not start with whitespace'],
    ['feat: x ', 'header must not end with whitespace'],
    [' feat: x ', 'header must not be surrounded by whitespace'],
  ];
  const settings = rules({ 'header-trim': 'error' });
  for (const [header, text] of cases) {
    const found = lintMessage(header, 'file', settings).find((finding) => finding.text.endsWith('[header-trim]'));
    assert.deepEqual(found, { severity: 'error', text: `${text} [header-trim]` }, header);
  }
});

test('Feat: X. reports the base message, then the rules alphabetically', () => {
  assert.deepEqual(
    lintMessage(
      'Feat: X.',
      'file',
      rules({ 'type-case': 'error', 'subject-full-stop': 'error', 'subject-case': 'error' }),
    ),
    [
      { severity: 'error', text: invalidHeader('Feat: X.') },
      { severity: 'error', text: `${SUBJECT_CASE} [subject-case]` },
      { severity: 'error', text: 'subject may not end with full stop [subject-full-stop]' },
      { severity: 'error', text: 'type must be lower-case [type-case]' },
    ],
  );
});

test('subject-full-stop accepts an ellipsis', () => {
  assert.deepEqual(lintMessage('feat: ...', 'file', rules({ 'subject-full-stop': 'error' })), []);
});

test('the line-mcp section passes a clean message', () => {
  assert.deepEqual(lintMessage('feat: add thing', 'file', settingsFor(LINE_MCP_SECTION)), []);
});

test('a pass pattern skips the conventional rules', () => {
  assert.deepEqual(lintMessage("Merge branch 'x'\nbody", 'file', settingsFor(LINE_MCP_SECTION)), []);
});

test('the body rules report before the conventional rules', () => {
  assert.deepEqual(
    lintMessage('feat: x\nbody', 'file', rules({ 'body-leading-blank': 'error' }, { blankSecondLine: true })),
    [
      { severity: 'error', text: 'the second line must be blank (separate header from body)' },
      { severity: 'error', text: 'body must have leading blank line [body-leading-blank]' },
    ],
  );
});

test('the line-mcp section reports each broken rule in order', () => {
  assert.deepEqual(lintMessage('Feat: Add thing.', 'file', settingsFor(LINE_MCP_SECTION)), [
    { severity: 'error', text: invalidHeader('Feat: Add thing.', LINE_MCP_TYPES) },
    { severity: 'error', text: `${SUBJECT_CASE} [subject-case]` },
    { severity: 'error', text: 'subject may not end with full stop [subject-full-stop]' },
    { severity: 'error', text: 'type must be lower-case [type-case]' },
    { severity: 'error', text: `type must be one of [${LINE_MCP_TYPES}] [type-enum]` },
  ]);
});

test('a rule with nothing to check passes', () => {
  assert.deepEqual(
    lintMessage('feat: x', 'file', rules({ 'body-leading-blank': 'error', 'footer-leading-blank': 'error' })),
    [],
  );
  assert.deepEqual(lintMessage('update stuff', 'file', rules({ 'type-case': 'error', 'type-enum': 'error' })), [
    { severity: 'error', text: invalidHeader('update stuff') },
  ]);
  assert.deepEqual(lintMessage('feat: ', 'file', rules({ 'subject-case': 'error' })), [
    { severity: 'error', text: invalidHeader('feat: ') },
  ]);
  assert.deepEqual(lintMessage('feat: x', 'file', rules({ 'type-empty': 'error', 'subject-empty': 'error' })), []);
});

test('off and absent rules report nothing', () => {
  assert.deepEqual(lintMessage('feat: Add thing', 'file', defaultSettings()), []);
  assert.deepEqual(lintMessage('feat: Add thing', 'file', rules({ 'subject-case': 'off' })), []);
});
