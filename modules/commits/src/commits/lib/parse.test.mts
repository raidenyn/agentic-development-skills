// Message parsing (design D2 and D6): each mode's header and lines, the comment and scissors removal
// of file mode, the line right after the header, and the body/footer split. Messages are in memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { headerParts, parseMessage, SCISSORS_TAIL, splitFooter } from './parse.mts';

const SCISSORS = `#${SCISSORS_TAIL}`;

test('file mode skips blank and comment lines to the header', () => {
  const parsed = parseMessage('\n\n# c\nfeat: x\n', 'file');
  assert.equal(parsed.header, 'feat: x');
  assert.equal(parsed.headerIndex, 2);
  assert.deepEqual(parsed.lines, ['', '', 'feat: x', '']);
  assert.deepEqual(parsed.body, []);
  assert.deepEqual(parsed.footer, []);
});

test('file mode drops comment lines of the given character only', () => {
  const text = '; keep\n; c\nfeat: x\n';
  assert.equal(parseMessage(text, 'file', ';').header, 'feat: x');
  assert.equal(parseMessage(text, 'file').header, '; keep');
});

test('file mode keeps a BOM before the header', () => {
  assert.equal(parseMessage('\ufefffeat: x\n', 'file').header, '\ufefffeat: x');
});

test('file mode drops everything from the scissors tail', () => {
  const parsed = parseMessage(`feat: x\n${SCISSORS}\nbad: after\n`, 'file');
  assert.equal(parsed.header, 'feat: x');
  assert.deepEqual(parsed.lines, ['feat: x']);
  assert.deepEqual(parsed.body, []);
  // Only the comment character plus the exact tail cuts; a line that merely ends like it is data.
  assert.equal(parseMessage(`feat: x\n${SCISSORS_TAIL} x\n`, 'file').secondLine, `${SCISSORS_TAIL} x`);
});

test('file mode turns CRLF and lone CR into LF', () => {
  const crlf = parseMessage('feat: x\r\n\r\nbody\r\n', 'file');
  assert.equal(crlf.header, 'feat: x');
  assert.equal(crlf.secondLine, '');
  assert.deepEqual(crlf.body, ['body']);
  const cr = parseMessage('feat: y\r\rbody\r', 'file');
  assert.equal(cr.header, 'feat: y');
  assert.deepEqual(cr.body, ['body']);
});

test('file mode has no header for an empty or comment-only message', () => {
  for (const text of ['', '\n\n', '# c\n# d\n', `\n${SCISSORS}\n`]) {
    const parsed = parseMessage(text, 'file');
    assert.equal(parsed.header, null, JSON.stringify(text));
    assert.equal(parsed.headerIndex, -1, JSON.stringify(text));
    assert.equal(parsed.secondLine, null, JSON.stringify(text));
    assert.deepEqual(parsed.body, [], JSON.stringify(text));
    assert.deepEqual(parsed.footer, [], JSON.stringify(text));
  }
});

test('title mode keeps comment-shaped body lines', () => {
  const parsed = parseMessage('feat: x\n\n# heading\nbody', 'title');
  assert.equal(parsed.header, 'feat: x');
  assert.equal(parsed.lines[2], '# heading');
  assert.deepEqual(parsed.body, ['# heading', 'body']);
});

test('title mode removes trailing newlines and never returns a null header', () => {
  for (const [text, header] of [
    ['feat: x\n', 'feat: x'],
    ['feat: x\n\n', 'feat: x'],
    ['', ''],
    ['\n\n', ''],
  ] as const) {
    const parsed = parseMessage(text, 'title');
    assert.equal(parsed.header, header, JSON.stringify(text));
    assert.equal(parsed.headerIndex, 0, JSON.stringify(text));
  }
  assert.deepEqual(parseMessage('feat: x\n\n', 'title').lines, ['feat: x']);
  assert.equal(parseMessage('feat: x\n\n', 'title').secondLine, null);
});

test('range mode takes the first non-blank line and removes no comments', () => {
  const parsed = parseMessage('\n\nfeat: x\n\nbody\n', 'range');
  assert.equal(parsed.header, 'feat: x');
  assert.equal(parsed.headerIndex, 2);
  assert.equal(parseMessage('# not a comment\nfeat: y\n', 'range').header, '# not a comment');
  assert.equal(parseMessage('', 'range').header, null);
});

test('secondLine is the line right after the header', () => {
  assert.equal(parseMessage('feat: x\n\nbody', 'file').secondLine, '');
  assert.equal(parseMessage('feat: x\nbody', 'file').secondLine, 'body');
  assert.equal(parseMessage('feat: x', 'title').secondLine, null);
  assert.equal(parseMessage('\nfeat: x\nbody', 'range').secondLine, 'body');
});

test('title mode keeps a lone CR, as today', () => {
  const parsed = parseMessage('feat: x\rjunk', 'title');
  assert.equal(parsed.header, 'feat: x\rjunk');
  assert.deepEqual(parsed.lines, ['feat: x\rjunk']);
  assert.equal(parsed.secondLine, null);
});

test('a trailer starts the footer', () => {
  assert.deepEqual(splitFooter(['', 'body', 'Signed-off-by: a']), {
    body: ['body'],
    footer: ['Signed-off-by: a'],
  });
  assert.deepEqual(splitFooter(['body', 'Refs: #1', 'Signed-off-by: a']), {
    body: ['body'],
    footer: ['Refs: #1', 'Signed-off-by: a'],
  });
});

test('a BREAKING CHANGE line starts the footer', () => {
  assert.deepEqual(splitFooter(['body', 'more', 'BREAKING CHANGE: x']), {
    body: ['body', 'more'],
    footer: ['BREAKING CHANGE: x'],
  });
  assert.deepEqual(splitFooter(['body', '* BREAKING-CHANGE: x']).footer, ['* BREAKING-CHANGE: x']);
});

test('a Note line starts the footer', () => {
  assert.deepEqual(splitFooter(['body', 'Note: x']), { body: ['body'], footer: ['Note: x'] });
});

test('parseMessage splits a footer out of a file-mode message', () => {
  const parsed = parseMessage('feat: x\n\nbody\n\nSigned-off-by: a\n', 'file');
  assert.deepEqual(parsed.lines, ['feat: x', '', 'body', '', 'Signed-off-by: a', '']);
  assert.deepEqual(parsed.body, ['body']);
  assert.deepEqual(parsed.footer, ['Signed-off-by: a', '']);
});

test('blank lines are trimmed at both ends of the body', () => {
  assert.deepEqual(splitFooter(['', '', 'body', '', '']), { body: ['body'], footer: [] });
});

test('headerParts splits a conventional header, empty when it does not match', () => {
  assert.deepEqual(headerParts('feat(app)!: add x'), { type: 'feat', scope: 'app', subject: 'add x', bang: true });
  assert.deepEqual(headerParts('fix: x'), { type: 'fix', scope: '', subject: 'x', bang: false });
  assert.deepEqual(headerParts('feat: '), { type: 'feat', scope: '', subject: '', bang: false });
  assert.deepEqual(headerParts('Added sandbox checks'), { type: '', scope: '', subject: '', bang: false });
});
