// The body rules (design D5) with the veles section of design D11: a blank second line and the bang a
// BREAKING CHANGE footer needs, each off by default. Messages are in memory, and the header is read
// after the same squash suffix the base check drops.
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

const SECOND_LINE = 'the second line must be blank (separate header from body)';

function veles(): Settings {
  const { settings, errors } = parseSettings(VELES_SECTION);
  assert.deepEqual(errors, []);
  return settings;
}

function bang(example: string): string {
  return `a BREAKING CHANGE footer requires '!' in the header, e.g. '${example}'`;
}

/** The three-line invalid-header message, with the default types. */
function invalidHeader(header: string): string {
  return (
    `invalid commit header: '${header}'\n` +
    "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
    'types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert'
  );
}

test('breakingNeedsBang names the header type and scope', () => {
  assert.deepEqual(lintMessage('feat(api): x\n\nBREAKING CHANGE: y', 'file', veles()), [
    { severity: 'error', text: bang('feat(api)!: ...') },
  ]);
});

test('a bang in the header satisfies a BREAKING CHANGE footer', () => {
  assert.deepEqual(lintMessage('feat(api)!: x\n\nBREAKING CHANGE: y\nBREAKING-CHANGE: z', 'file', veles()), []);
});

test('a bang elsewhere in the subject is not the header bang', () => {
  assert.deepEqual(lintMessage('feat: wow!\n\nBREAKING CHANGE: y', 'file', veles()), [
    { severity: 'error', text: bang('feat!: ...') },
  ]);
});

test('a header that does not match uses the literal example after the base message', () => {
  assert.deepEqual(lintMessage('update stuff\n\nBREAKING CHANGE: y', 'file', veles()), [
    { severity: 'error', text: invalidHeader('update stuff') },
    { severity: 'error', text: bang('<type>(<scope>)!: ...') },
  ]);
});

// A header that does not match has no `bang` group, so a `!` of its own must not satisfy the rule.
test('a header that does not match never has a bang, even with one in the header', () => {
  assert.deepEqual(lintMessage('update stuff!\n\nBREAKING CHANGE: y', 'file', veles()), [
    { severity: 'error', text: invalidHeader('update stuff!') },
    { severity: 'error', text: bang('<type>(<scope>)!: ...') },
  ]);
});

test('only a line starting exactly with a BREAKING CHANGE token needs the bang', () => {
  for (const line of ['Breaking Change: y', ' BREAKING CHANGE: y', '* BREAKING-CHANGE: y', 'BREAKING CHANGE y']) {
    assert.deepEqual(lintMessage(`feat: x\n\n${line}`, 'file', veles()), [], line);
  }
});

test('blankSecondLine reports a second line that is not blank', () => {
  assert.deepEqual(lintMessage('feat: x\nbody', 'file', veles()), [{ severity: 'error', text: SECOND_LINE }]);
});

test('blankSecondLine accepts a whitespace-only second line and a message with none', () => {
  assert.deepEqual(lintMessage('feat: x\n   \nbody', 'file', veles()), []);
  assert.deepEqual(lintMessage('feat: x', 'file', veles()), []);
});

test('title mode applies the body rules to the lines after the title', () => {
  assert.deepEqual(lintMessage('feat: x\nbody', 'title', veles()), [{ severity: 'error', text: SECOND_LINE }]);
});

test('the second-line finding comes before the bang finding', () => {
  assert.deepEqual(lintMessage('feat(api): x\nBREAKING CHANGE: y', 'file', veles()), [
    { severity: 'error', text: SECOND_LINE },
    { severity: 'error', text: bang('feat(api)!: ...') },
  ]);
});

test('a pass pattern skips the body rules', () => {
  assert.deepEqual(lintMessage("Merge branch 'x'\nbody", 'file', veles()), []);
});

test('the body rules are off by default', () => {
  const settings = defaultSettings();
  assert.deepEqual(lintMessage('feat(api): x\n\nBREAKING CHANGE: y', 'file', settings), []);
  assert.deepEqual(lintMessage('feat: x\nbody', 'file', settings), []);
});

test('squashSuffix drops the suffix before the base length and the bang example', () => {
  const header = `feat(api): ${'a'.repeat(89)} (#123)`;
  assert.equal([...header].length, 107);
  assert.deepEqual(lintMessage(`${header}\n\nBREAKING CHANGE: y`, 'file', veles()), [
    { severity: 'error', text: bang('feat(api)!: ...') },
  ]);
  assert.deepEqual(lintMessage(header, 'file', { ...veles(), squashSuffix: false }), [
    { severity: 'error', text: 'header is 107 characters (max 100)' },
  ]);
});

test('squashSuffix keeps the original header in the invalid-header message', () => {
  assert.deepEqual(lintMessage('not a header (#1)\n\nBREAKING CHANGE: y', 'file', veles()), [
    {
      severity: 'error',
      text:
        "invalid commit header: 'not a header (#1)'\n" +
        "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
        'types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert',
    },
    { severity: 'error', text: bang('<type>(<scope>)!: ...') },
  ]);
});
