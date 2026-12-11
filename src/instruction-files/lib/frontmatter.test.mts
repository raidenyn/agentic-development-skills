// The restricted rule-frontmatter grammar (design D7): a port of veles `parse_frontmatter`
// (`docs/checks/check_agent_files.py`). `key: scalar`, `key: ["a", "b"]` and `key:` plus
// `  - "a"` items parse; a BOM and CRLF are tolerated; every other YAML construct is rejected with
// veles's exact message, its `%r` rendered by pyRepr.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FrontmatterError, parseFrontmatter } from './frontmatter.mts';

/** A node rule as veles's `node_rule_text` writes it. */
function nodeRuleText(pattern: string): string {
  return `---\ntrigger: glob\nglobs:\n  - "${pattern}"\npaths:\n  - "${pattern}"\n---\n`;
}

/** The exact rejection message; fails when the text is accepted instead. */
function errorOf(text: string): string {
  try {
    parseFrontmatter(text);
  } catch (error) {
    assert.ok(error instanceof FrontmatterError, `expected a FrontmatterError, got ${String(error)}`);
    return error.message;
  }
  return assert.fail('expected the frontmatter to be rejected');
}

test('veles: test_frontmatter_parses_supported_forms', () => {
  const block = '---\ntrigger: glob\nglobs:\n  - "android/**"\npaths:\n  - "android/**"\n---\n';
  assert.deepEqual(parseFrontmatter(block), {
    trigger: 'glob',
    globs: ['android/**'],
    paths: ['android/**'],
  });
  const flow = '---\ntrigger: glob\nglobs: ["android/**", "android/app/**"]\npaths: ["android/**"]\n---\n';
  assert.deepEqual(parseFrontmatter(flow), {
    trigger: 'glob',
    globs: ['android/**', 'android/app/**'],
    paths: ['android/**'],
  });
  const spaced = '---\n\ntrigger: always_on\n\n---\n';
  assert.deepEqual(parseFrontmatter(spaced), { trigger: 'always_on' });
});

test('veles: test_frontmatter_decodes_quoted_escapes', () => {
  const text = `---\ntrigger: glob\nglobs: ["android/\\"quoted\\"/**", "android/\\\\x"]\npaths:\n  - "android/\\\\y"\n---\n`;
  assert.deepEqual(parseFrontmatter(text), {
    trigger: 'glob',
    globs: ['android/"quoted"/**', 'android/\\x'],
    paths: ['android/\\y'],
  });
});

test('veles: test_frontmatter_rejects_unsupported_yaml', () => {
  const cases: [string, string, string][] = [
    ['anchor', '---\ntrigger: &anchor glob\n---\n', "anchors and aliases are not supported: '&anchor glob'"],
    ['alias', '---\ntrigger: *anchor\n---\n', "anchors and aliases are not supported: '*anchor'"],
    ['double-quoted scalar', '---\ntrigger: "always_on"\n---\n', `unsupported YAML construct: '"always_on"'`],
    ['colon in value', '---\ntrigger: x: y\n---\n', "a plain scalar must not contain `:`: 'x: y'"],
    [
      'two spaces before a value',
      '---\ntrigger:  &anchor glob\n---\n',
      "a plain scalar must not be empty or padded with whitespace: ' &anchor glob'",
    ],
    ['nested map', '---\ntrigger:\n  glob: x\n---\n', '`trigger` has no list items'],
    ['duplicate key', '---\ntrigger: always_on\ntrigger: glob\n---\n', "duplicate frontmatter key 'trigger'"],
    ['unquoted block item', '---\ntrigger: glob\nglobs:\n  - android/**\n---\n', '`globs` has no list items'],
    [
      'unquoted flow item',
      '---\ntrigger: glob\nglobs: [android/**]\n---\n',
      "a list must be written as double-quoted strings, got '[android/**]'",
    ],
    ['invalid flow escape', '---\ntrigger: glob\nglobs: ["android/\\q"]\n---\n', 'unsupported escape sequence \\q'],
    ['invalid block escape', '---\ntrigger: glob\nglobs:\n  - "android/\\q"\n---\n', 'unsupported escape sequence \\q'],
    ['empty block list', '---\ntrigger: glob\nglobs:\npaths:\n  - "android/**"\n---\n', '`globs` has no list items'],
    [
      'tab indentation',
      '---\ntrigger: always_on\n\tglobs: ["android/**"]\n---\n',
      `tabs are not allowed in frontmatter: '\\tglobs: ["android/**"]'`,
    ],
    ['single-quoted scalar', "---\ntrigger: 'always_on'\n---\n", `unsupported YAML construct: "'always_on'"`],
    ['missing opening delimiter', 'trigger: always_on\n---\n', 'frontmatter must start with a `---` line'],
    ['missing closing delimiter', '---\ntrigger: always_on\n', 'frontmatter is missing its closing `---` line'],
  ];
  for (const [label, text, message] of cases) {
    assert.equal(errorOf(text), message, label);
  }
});

test('veles: test_frontmatter_strips_bom', () => {
  assert.deepEqual(parseFrontmatter(`\ufeff${nodeRuleText('android/**')}`), {
    trigger: 'glob',
    globs: ['android/**'],
    paths: ['android/**'],
  });
});

test('veles: test_crlf_rule_parses', () => {
  const lf = nodeRuleText('android/**');
  const crlf = lf.replace(/\n/g, '\r\n');
  assert.deepEqual(parseFrontmatter(crlf), parseFrontmatter(lf));
  assert.deepEqual(parseFrontmatter(crlf).globs, ['android/**']);
});

test("the remaining rejection messages are veles's too", () => {
  const cases: [string, string, string][] = [
    ['unsupported key', '---\nsticky: always_on\n---\n', "unsupported frontmatter key 'sticky'"],
    ['empty flow list', '---\ntrigger: glob\nglobs: []\n---\n', 'a list must hold at least one item'],
    [
      'blank line inside a block list',
      '---\ntrigger: glob\nglobs:\n\n  - "android/**"\n---\n',
      '`globs` has no list items',
    ],
    [
      'indented line outside a block list',
      '---\ntrigger: always_on\n  globs: x\n---\n',
      "nested mappings and indentation are not supported: '  globs: x'",
    ],
    [
      'a line that is not a key',
      '---\ntrigger always_on\n---\n',
      "expected `key: value` or `key:` in frontmatter: 'trigger always_on'",
    ],
    ['an empty text', '', 'frontmatter must start with a `---` line'],
  ];
  for (const [label, text, message] of cases) {
    assert.equal(errorOf(text), message, label);
  }
});
