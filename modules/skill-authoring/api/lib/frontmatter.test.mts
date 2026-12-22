// The shared frontmatter reader: the forms it reads, everything it refuses, and its messages.
import assert from 'node:assert/strict';
import test from 'node:test';

import { FRONTMATTER_PROBLEMS, readFrontmatter } from './frontmatter.mts';
import { renderTemplate } from './template.mts';

const block = (lines: string[]): string => `---\n${lines.join('\n')}\n---\n\n# Body\n`;
const read = (lines: string[]) => readFrontmatter(block(lines));
const data = (lines: string[]): Record<string, unknown> => {
  const result = read(lines);
  assert.ok(result.ok, `expected readable: ${JSON.stringify(lines)}`);
  return result.data;
};

test('plain single-line values', () => {
  assert.deepEqual(data(['name: demo', 'description: Use when testing, it works [a] {b} "c" \'d\'']), {
    name: 'demo',
    description: 'Use when testing, it works [a] {b} "c" \'d\'',
  });
});

test('plain values lose trailing spaces, and a#b stays one value', () => {
  assert.deepEqual(data(['name: demo   ', 'license: a#b']), { name: 'demo', license: 'a#b' });
});

test('a double-quoted value with the JSON escapes', () => {
  assert.deepEqual(data(['description: "Use when \\u2014 \\"x\\" \\\\ \\n: #"']), {
    description: 'Use when — "x" \\ \n: #',
  });
});

test('a single-quoted value with a doubled quote', () => {
  assert.deepEqual(data(["description: 'it''s: yes #1'"]), { description: "it's: yes #1" });
});

test('quoted values may hold what a plain value may not', () => {
  assert.deepEqual(data(['a: "yes"', "b: '1e3'", 'c: "~"', "d: ''"]), { a: 'yes', b: '1e3', c: '~', d: '' });
});

test('metadata with one level of indented values', () => {
  assert.deepEqual(
    data(['name: demo', 'metadata:', '  owner: me', '  version: "1.0"', "  note: 'x'", 'license: MIT']),
    {
      name: 'demo',
      metadata: { owner: 'me', version: '1.0', note: 'x' },
      license: 'MIT',
    },
  );
});

test('blank lines, and a block holding only a blank line', () => {
  assert.deepEqual(data(['name: demo', '', 'license: MIT']), { name: 'demo', license: 'MIT' });
  assert.deepEqual(readFrontmatter('---\n\n---\n'), { ok: true, data: {} });
});

test('CRLF line ends', () => {
  assert.deepEqual(readFrontmatter('---\r\nname: demo\r\nmetadata:\r\n  a: b\r\n---\r\nbody\r\n'), {
    ok: true,
    data: { name: 'demo', metadata: { a: 'b' } },
  });
});

test('no opening or no closing --- is missing', () => {
  assert.deepEqual(readFrontmatter('name: demo\n'), { ok: false, reason: 'missing' });
  assert.deepEqual(readFrontmatter('---\nname: demo\n'), { ok: false, reason: 'missing' });
  assert.deepEqual(readFrontmatter(''), { ok: false, reason: 'missing' });
  // The closing line is looked for only after the first line of the block.
  assert.deepEqual(readFrontmatter('---\n---\n'), { ok: false, reason: 'missing' });
});

const unreadable: Record<string, string> = {
  'a byte order mark': `\ufeff${block(['name: demo'])}`,
  'an anchor': block(['name: &a demo']),
  'an alias': block(['name: *a']),
  'a tag': block(['name: !foo x']),
  'a flow mapping': block(['metadata: {a: b}']),
  'a flow sequence': block(['name: [a, b]']),
  'a block sequence': block(['name:', '  - a']),
  'a | block scalar': block(['description: |', '  Use when x']),
  'a > block scalar': block(['description: >', '  Use when x']),
  'a second nesting level': block(['metadata:', '  a:', '    b: c']),
  'a deeper indented line': block(['metadata:', '  a: b', '    c: d']),
  'nested values under a key other than metadata': block(['name:', '  a: b']),
  'an empty metadata': block(['metadata:', 'name: demo']),
  'an empty value': block(['name:']),
  'a value continued on the next line': block(['description: Use when x', '  and y']),
  'a second document': block(['name: demo', '...', 'license: MIT']),
  'a closing line with more after ---': '---\nname: demo\n--- x\n',
  'a duplicate key': block(['name: a', 'name: b']),
  'a duplicate metadata key': block(['metadata:', '  a: b', '  a: c']),
  'a tab': block(['name:\tdemo']),
  'a tab in an indent': block(['metadata:', '\ta: b']),
  'a lone CR': block(['name: de\rmo']),
  'a key without a value separator': block(['name:demo']),
  'a key that is a boolean word': block(['yes: x']),
  'a key starting with a digit': block(['1a: x']),
  'a comment line': block(['# note', 'name: demo']),
  'a trailing comment after a quoted value': block(['name: "demo" # x']),
  'a double-quoted value with a YAML-only escape': block(['name: "\\x41"']),
  'an unclosed double quote': block(['name: "demo']),
  'a lone single quote inside': block(["name: 'it's'"]),
  'a plain value ending with a colon': block(['name: demo:']),
};

for (const [label, text] of Object.entries(unreadable)) {
  test(`unreadable: ${label}`, () => {
    assert.deepEqual(readFrontmatter(text), { ok: false, reason: 'unreadable' });
  });
}

const plainRefused = ['yes', 'No', 'on', 'Y', 'n', 'True', 'oFF', '~', 'null', 'NULL', '12', '-1', '.5', '1.5', '1e3'];
const plainRefusedMore = ['2026-01-01', 'a: b', 'a #b', '+1', '"x" y', "'x' y", '@x', '`x', '%x', '-', '? x'];

for (const value of [...plainRefused, ...plainRefusedMore]) {
  test(`unreadable plain value: ${JSON.stringify(value)}`, () => {
    assert.deepEqual(read([`name: ${value}`]), { ok: false, reason: 'unreadable' });
    assert.deepEqual(read(['metadata:', `  a: ${value}`]), { ok: false, reason: 'unreadable' });
  });
}

test('each problem has one message', () => {
  assert.deepEqual(FRONTMATTER_PROBLEMS, {
    missing: "frontmatter is missing or not delimited by '---'",
    unreadable: 'frontmatter uses YAML this check does not read',
  });
});

test('a name renderTemplate quotes reads back as that string', () => {
  for (const name of ['3d-tools', '1e3', 'yes', 'on']) {
    const description = 'Use when testing.';
    assert.deepEqual(readFrontmatter(renderTemplate(name, description)), { ok: true, data: { name, description } });
  }
});

test('a description renderTemplate writes reads back as it was passed', () => {
  for (const description of ['Use when debugging $$ in shell', 'Use when $& x', "Use when $' x", 'Use when — x']) {
    assert.deepEqual(readFrontmatter(renderTemplate('demo', description)), {
      ok: true,
      data: { name: 'demo', description },
    });
  }
});
