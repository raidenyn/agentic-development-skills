import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { branchName, launchKey, runKey, runNaming } from './run-key.mts';

const input = { repo: 'o/r', issue: 7, attempt: 1, ready: '2026-12-01T10:00:00Z' };

describe('run key', () => {
  test('names repo, issue, attempt and ready stamp', () => {
    assert.equal(runKey(input), 'o/r#7 attempt 1 ready 2026-12-01T10:00:00Z');
  });

  test('is stable for equal input and differs by attempt or ready', () => {
    assert.equal(runKey({ ...input }), runKey(input));
    assert.notEqual(runKey({ ...input, attempt: 2 }), runKey(input));
    assert.notEqual(runKey({ ...input, ready: '2026-12-02T10:00:00Z' }), runKey(input));
  });

  test('launch key has no ready stamp', () => {
    assert.equal(launchKey('o/r', 7, 1), 'o/r#7 attempt 1');
  });

  test('run naming', () => {
    assert.deepEqual(runNaming({ ...input, board: 'https://github.com/users/u/projects/6', project: '/p' }), {
      title: 'o/r#7 attempt 1',
      subject: 'https://github.com/o/r/issues/7',
      tags: ['https://github.com/users/u/projects/6'],
    });
  });
});

describe('branch name', () => {
  const item = (title: string, phase: string | null, body = '') => ({ number: 15, title, phase, body });

  test('maps each phase to its type', () => {
    const t = 'R1: add a greeting function';
    assert.equal(branchName(item(t, 'Feature')), 'feat/15-r1-add-a-greeting-function');
    assert.equal(branchName(item(t, 'Refactor')), 'refactor/15-r1-add-a-greeting-function');
    assert.equal(branchName(item(t, 'Hardening')), 'fix/15-r1-add-a-greeting-function');
    for (const p of ['Spike', 'Planning']) {
      assert.equal(branchName(item(t, p)), 'chore/15-r1-add-a-greeting-function');
    }
    for (const p of [null, '', 'Foundation', 'Migration']) {
      assert.equal(branchName(item(t, p)), 'feat/15-r1-add-a-greeting-function');
    }
  });

  test('a plan item body gives chore, also with CRLF', () => {
    assert.equal(branchName(item('x', 'Feature', '<!-- plan: a/b -->\nrest')), 'chore/15-x');
    assert.equal(branchName(item('x', 'Feature', '<!-- plan: a/b -->\r\nrest')), 'chore/15-x');
    assert.equal(branchName(item('x', 'Feature', 'text\n<!-- plan: a/b -->')), 'feat/15-x');
  });

  test('a plan item with no Phase gives chore', () => {
    assert.equal(branchName(item('x', null, '<!-- plan: a/b -->')), 'chore/15-x');
    assert.equal(branchName(item('x', '', '<!-- plan: a/b -->\nrest')), 'chore/15-x');
  });

  test('trims leading and trailing dashes of the slug', () => {
    assert.equal(branchName(item('  --Add: greet!  ', 'Feature')), 'feat/15-add-greet');
    assert.equal(branchName(item('#7 fix', 'Feature')), 'feat/15-7-fix');
  });

  test('a title without Latin characters gives only the number', () => {
    assert.equal(branchName(item('日本語 !!', 'Feature')), 'feat/15');
  });

  test('cuts the slug to 40 characters before trimming dashes', () => {
    const title = `${'a'.repeat(39)} ${'b'.repeat(20)}`;
    assert.equal(branchName(item(title, 'Feature')), `feat/15-${'a'.repeat(39)}`);
    assert.equal(branchName(item('a'.repeat(60), 'Feature')), `feat/15-${'a'.repeat(40)}`);
  });

  test('Phase Other has no type', () => {
    assert.equal(branchName(item('x', 'Other')), null);
  });
});
