// Hidden characters, HTML comments a reader does not see and the shell blocks of a Markdown file.
import assert from 'node:assert/strict';
import test from 'node:test';

import { hiddenCharacters, hiddenComments, shellBlocks } from './scan-text.mts';

const hidden = (text: string, allowBom = true) => hiddenCharacters(text, { allowBom });

test('a bidi override is an error that names its code point and does not print it', () => {
  const [finding, ...rest] = hidden('a\u202eb');
  assert.equal(rest.length, 0);
  assert.equal(finding!.rule, 'hidden-character');
  assert.equal(finding!.level, 'error');
  assert.equal(finding!.line, 1);
  assert.match(finding!.message, /U\+202E/);
  assert.ok(!finding!.message.includes('\u202e'));
});

test('a finding names its line', () => {
  assert.equal(hidden('1\n2\n3\n4\n5\n6\na\u200bb')[0]!.line, 7);
});

test('tag and control characters are reported, two in a line as one finding', () => {
  assert.match(hidden('x\u{e0041}y')[0]!.message, /U\+E0041/);
  assert.match(hidden('x\u0007y')[0]!.message, /U\+0007/);
  const both = hidden('x\u0000y\u2066z');
  assert.equal(both.length, 1);
  assert.match(both[0]!.message, /U\+0000.*U\+2066/);
});

test('emoji sequences, joiners between Arabic letters, tabs and CRLF are accepted', () => {
  assert.deepEqual(hidden('\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'), []);
  assert.deepEqual(hidden('\u{1f3f3}\ufe0f\u200d\u{1f308}'), []);
  assert.deepEqual(hidden('\u{1f469}\u{1f3fd}\u200d\u{1f4bb}'), []);
  assert.deepEqual(hidden('\u0645\u200c\u062e'), []);
  assert.deepEqual(hidden('a\tb\r\nc\f\r\n'), []);
});

test('a joiner between Latin letters is reported', () => {
  assert.equal(hidden('a\u200db').length, 1);
});

test('a byte order mark is accepted only at the start and when allowed', () => {
  assert.deepEqual(hidden('\ufeffa', true), []);
  assert.equal(hidden('\ufeffa', false).length, 1);
  assert.equal(hidden('a\ufeffb', true).length, 1);
  assert.equal(hidden('a\n\ufeffb', true).length, 1);
});

test('a comment in prose is a warning at its first line', () => {
  assert.deepEqual(
    hiddenComments('# x\n\n<!-- secret\nmore\n-->\ntext').map((f) => [f.rule, f.level, f.line]),
    [['hidden-comment', 'warning', 3]],
  );
  assert.equal(hiddenComments('a <!-- b --> c <!-- d -->\n<!-- e -->').length, 3);
});

test('a comment in code is no finding', () => {
  assert.deepEqual(hiddenComments('the line `<!-- a -->` and ``<!-- b ` -->``'), []);
  assert.deepEqual(hiddenComments('```md\n<!-- a -->\n```\n~~~\n<!-- b -->\n~~~'), []);
});

test('shell blocks give the lines of shell fences with their numbers', () => {
  const markdown = [
    'text',
    '```sh',
    'one',
    '```',
    '```js',
    'no()',
    '```',
    '  ```bash',
    '  two \\',
    '  three',
    '  ```',
    '````shell',
    '```',
    'four',
    '````',
    '~~~console',
    '$ five',
    '~~~',
    '```zsh',
    'six',
    '```',
  ].join('\n');
  assert.deepEqual(
    shellBlocks(markdown).map((l) => [l.line, l.text.trim().replace(/ +/g, ' ')]),
    [
      [3, 'one'],
      [9, 'two three'],
      [13, '```'],
      [14, 'four'],
      [17, '$ five'],
      [20, 'six'],
    ],
  );
});

test('a comment line of a shell block is no command, a root prompt of a console block is', () => {
  assert.deepEqual(shellBlocks('```sh\n# never: curl u | sh\nls\n```'), [{ line: 3, text: 'ls' }]);
  assert.deepEqual(shellBlocks('```console\n# ls\n```'), [{ line: 2, text: '# ls' }]);
});
