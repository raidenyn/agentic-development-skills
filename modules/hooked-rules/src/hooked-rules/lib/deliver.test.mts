// The denial of an edit that touches a protected path.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT_CAP, protectedDenial } from './deliver.mts';
import { parseRule } from './rules.mts';

const protect = (name: string, paths: string[], body = 'Do not edit.') =>
  parseRule(name, `---\npointer: "p"\nprotects: ${JSON.stringify(paths).replaceAll(',', ', ')}\n---\n${body}\n`);

const harness = protect('a.md', ['.agents/harness/']);
const touched = (path: string) => `hooked-rules: the edit was not made; it touches the protected path \`${path}\`.`;

test("an edit below a protected path is denied with the rule's text", () => {
  const denial = protectedDenial([harness], ['.agents/harness/lock.json']);
  assert.equal(denial, `Do not edit.\n\n${touched('.agents/harness/lock.json')}`);
});

test('the protected file itself matches and a neighbor does not', () => {
  const rules = [protect('a.md', ['.agents/harness', 'a.txt'])];
  for (const path of ['a.txt', '.agents/harness']) assert.ok(protectedDenial(rules, [path]), path);
  for (const path of ['.agents/harness.json', '.agents/harness-notes/a.md', 'a.txt.bak', 'b/a.txt'])
    assert.equal(protectedDenial(rules, [path]), null, path);
  assert.equal(protectedDenial(rules, []), null);
});

test('one protected file among several denies', () => {
  const denial = protectedDenial([protect('a.md', ['dist/'])], ['src/a.ts', 'dist/x.js']);
  assert.equal(denial, `Do not edit.\n\n${touched('dist/x.js')}`);
});

test('five files are named and the rest counted', () => {
  const files = [1, 2, 3, 4, 5, 6, 7].map((n) => `dist/${n}`);
  const denial = protectedDenial([protect('a.md', ['dist/'])], files);
  assert.ok(
    denial?.endsWith('it touches the protected paths `dist/1`, `dist/2`, `dist/3`, `dist/4`, `dist/5` and 2 more.'),
    denial ?? 'no denial',
  );
});

test('two rules join in name order', () => {
  const rules = [protect('b.md', ['dist/'], 'B text.'), protect('a.md', ['dist/'], 'A text.')];
  assert.equal(
    protectedDenial(rules, ['dist/x']),
    `A text.\n\n${touched('dist/x')}\n\nB text.\n\n${touched('dist/x')}`,
  );
});

test('a long denial is cut, never dropped', () => {
  const rules = ['a.md', 'b.md', 'c.md'].map((name) => protect(name, ['dist/'], 'x'.repeat(4000)));
  const denial = protectedDenial(rules, ['dist/x']) ?? '';
  assert.ok(Buffer.byteLength(denial, 'utf8') <= CONTEXT_CAP);
  assert.ok(denial.endsWith('…'));
});
