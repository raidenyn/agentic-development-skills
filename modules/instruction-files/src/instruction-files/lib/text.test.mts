// The primitives design D5 gives the root and node groups: veles's line count (CRLF and lone CR
// are line breaks, one trailing newline is dropped, an empty file has no lines) and its whole
// trimmed-line match.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hasLine, lineCount } from './text.mts';

test('a text counts its lines and drops one trailing newline', () => {
  assert.equal(lineCount('a\nb\n'), 2);
  assert.equal(lineCount('a\nb'), 2);
});

test('an empty text has no lines', () => {
  assert.equal(lineCount(''), 0);
});

test('a blank last line still counts', () => {
  assert.equal(lineCount('a\n\n'), 2);
});

test('a lone carriage return is a line break', () => {
  assert.equal(lineCount('a\rb\r'), 2);
});

test('a required line may be indented and padded', () => {
  assert.equal(hasLine('x\n  ## Rules  \n', '## Rules'), true);
});

test('a required line must be a whole trimmed line', () => {
  assert.equal(hasLine('prefix ## Rules', '## Rules'), false);
});
