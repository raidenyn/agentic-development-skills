import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  boardPool,
  branchName,
  canonicalBoard,
  launchKey,
  restartKey,
  runKey,
  runNaming,
  switchKey,
} from './run-key.mts';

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

  test('run naming takes the plain board URL as the tag also with a view', () => {
    const board = 'https://github.com/users/u/projects/6/views/1/';
    assert.deepEqual(runNaming({ ...input, board, project: '/p' }).tags, ['https://github.com/users/u/projects/6']);
  });

  test('a try after the first adds its number to the key', () => {
    assert.equal(runKey(input, 1), runKey(input));
    assert.equal(runKey(input, 2), 'o/r#7 attempt 1 ready 2026-12-01T10:00:00Z try 2');
  });

  test('restart started again by the owner', () => {
    assert.equal(restartKey('o/r', 7, 2, 123, 2), 'o/r#7 attempt 2 restart 123 try 2');
    assert.equal(restartKey('o/r', 7, 2, 123, 1), 'o/r#7 attempt 2 restart 123 try 1');
  });
});

describe('canonical board', () => {
  const canonical = () => ({
    kind: 'users' as const,
    login: 'u',
    number: 6,
    url: 'https://github.com/users/u/projects/6',
  });

  test('a view suffix, leading zeroes and another case give one pool', () => {
    const view = 'https://github.com/users/u/projects/6/views/1/';
    const other = 'https://github.com/users/u/Projects/006';
    assert.deepEqual(canonicalBoard(view), canonical());
    assert.deepEqual(canonicalBoard(other), canonical());
    assert.equal(boardPool(view), boardPool(other));
    assert.equal(boardPool(view), 'project-conductor/board/https://github.com/users/u/projects/6');
  });

  test('an organization board lowercases its login', () => {
    assert.deepEqual(canonicalBoard('https://github.com/orgs/O/projects/2/views/1'), {
      kind: 'orgs',
      login: 'o',
      number: 2,
      url: 'https://github.com/orgs/o/projects/2',
    });
  });

  test('a non-board URL gives null and no pool', () => {
    for (const url of [
      '',
      'https://github.com/o/r',
      'https://example.com/users/u/projects/6',
      'http://github.com/users/u/projects/6',
      'https://github.com/users/u/projects/x',
      'https://github.com/users/u/projects/6/extra',
    ]) {
      assert.equal(canonicalBoard(url), null, url);
      assert.throws(() => boardPool(url), /not a GitHub Project board URL/, url);
    }
  });
});

describe('branch name', () => {
  const item = (title: string, phase: string | null, body = '') => ({ number: 15, title, phase, body });

  test('maps each phase to its type', () => {
    const t = 'R1: add a greeting function';
    assert.equal(branchName(item(t, 'Feature')), 'feat/15-r1-add-a-greeting-function');
    assert.equal(branchName(item(t, 'Refactor')), 'refactor/15-r1-add-a-greeting-function');
    assert.equal(branchName(item(t, 'Hardening')), 'fix/15-r1-add-a-greeting-function');
    for (const p of ['Spike', 'Planning', 'Outline']) {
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

  test('an unknown Phase falls back to feat', () => {
    assert.equal(branchName(item('x', 'Other')), 'feat/15-x');
  });
});

test('the switch key is the one the start instruction tells the agent, with the try from the second on', () => {
  assert.equal(switchKey('o/r', 7, 1, 'abc'), 'o/r#7 attempt 1 switch abc');
  assert.equal(switchKey('o/r', 7, 1, 'abc', 1), 'o/r#7 attempt 1 switch abc');
  assert.equal(switchKey('o/r', 7, 1, 'abc', 2), 'o/r#7 attempt 1 switch abc try 2');
});
