// The header settings beyond the defaults (design D3), with veles's and line-mcp's sections from design
// D11 exactly as written there: a scope with a slash, a different type list and its own "types:" line,
// both limits, and the pass patterns a file check applies but a title check does not (design D2).
// The line-mcp section also turns on the conventional rules, which are Task 4.2's; a header case
// therefore pins the base finding only, which design D4 always reports first, so filling that stub
// leaves these cases true.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lintMessage } from './lint.mts';
import { defaultSettings, parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

const VELES_SECTION = {
  scope: '[a-z0-9][a-z0-9./-]*',
  titleMax: 100,
  squashSuffix: true,
  breakingNeedsBang: true,
  blankSecondLine: true,
  pass: ['^Merge ', '^Revert "', '^fixup! ', '^squash! ', '^amend! '],
};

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

function settingsFor(section: unknown): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  return settings;
}

/** The three-line invalid-header message, with the types the settings list. */
function invalidHeader(header: string, types: string): string {
  return (
    `invalid commit header: '${header}'\n` +
    "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
    `types: ${types}`
  );
}

test('a veles scope accepts a slash and a dot the default scope rejects', () => {
  const header = 'feat(app/ui.v2): x';
  assert.deepEqual(lintMessage(header, 'file', settingsFor(VELES_SECTION)), []);
  assert.deepEqual(lintMessage(header, 'file', defaultSettings()), [
    { severity: 'error', text: invalidHeader(header, DEFAULT_TYPES) },
  ]);
});

test('the line-mcp types reject a type outside its nine and print its own types line', () => {
  const settings = settingsFor(LINE_MCP_SECTION);
  assert.deepEqual(lintMessage('feat: x', 'file', settings), []);
  for (const header of ['style: x', 'revert: x']) {
    assert.deepEqual(lintMessage(header, 'file', settings)[0], {
      severity: 'error',
      text: invalidHeader(header, LINE_MCP_TYPES),
    });
  }
});

test('headerMax 120 accepts a header of 110 code points the default limit rejects', () => {
  const header = `feat: ${'😀'.repeat(104)}`;
  assert.equal([...header].length, 110);
  assert.equal(header.length, 214);
  assert.deepEqual(lintMessage(header, 'file', settingsFor({ headerMax: 120 })), []);
  assert.deepEqual(lintMessage(header, 'file', defaultSettings()), [
    { severity: 'error', text: 'header is 110 characters (max 100)' },
  ]);
});

test('titleMax 100 accepts a title of 95 code points the default limit rejects', () => {
  const title = `feat: ${'a'.repeat(89)}`;
  assert.equal([...title].length, 95);
  assert.deepEqual(lintMessage(title, 'title', settingsFor({ titleMax: 100 })), []);
  assert.deepEqual(lintMessage(title, 'title', defaultSettings()), [
    { severity: 'error', text: 'header is 95 characters (max 92)' },
  ]);
});

test('the line-mcp pass patterns accept a merge and reject a fixup, which the defaults pass', () => {
  const settings = settingsFor(LINE_MCP_SECTION);
  assert.deepEqual(lintMessage("Merge branch 'x'", 'file', settings), []);
  assert.deepEqual(lintMessage('fixup! feat: x', 'file', settings)[0], {
    severity: 'error',
    text: invalidHeader('fixup! feat: x', LINE_MCP_TYPES),
  });
  assert.deepEqual(lintMessage('fixup! feat: x', 'file', defaultSettings()), []);
});

test('title mode applies no pass pattern, so a merge and a fixup title are checked', () => {
  const settings = settingsFor(LINE_MCP_SECTION);
  for (const title of ["Merge branch 'x'", 'fixup! feat: x']) {
    assert.deepEqual(lintMessage(title, 'title', settings)[0], {
      severity: 'error',
      text: invalidHeader(title, LINE_MCP_TYPES),
    });
  }
});
