// The base header check (design D4): today's two reasons in today's order, and the squash suffix the
// default settings leave off, so its branch has its own cases.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkBase } from './base.mts';
import { defaultSettings } from './settings.mts';

test('squashSuffix drops one trailing (#N) before the length check', () => {
  const header = `feat: ${'a'.repeat(94)} (#123)`;
  const settings = defaultSettings();
  const squashed = { ...settings, squashSuffix: true };
  assert.equal([...header].length, 107);
  assert.deepEqual(checkBase(header, settings.headerMax, squashed), []);
  assert.deepEqual(checkBase(header, settings.headerMax, settings), [
    { severity: 'error', text: 'header is 107 characters (max 100)' },
  ]);
});

test('squashSuffix keeps the original header in the invalid-header message', () => {
  const squashed = { ...defaultSettings(), squashSuffix: true };
  assert.deepEqual(checkBase('not a header (#1)', 100, squashed), [
    {
      severity: 'error',
      text:
        "invalid commit header: 'not a header (#1)'\n" +
        "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
        'types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert',
    },
  ]);
});
