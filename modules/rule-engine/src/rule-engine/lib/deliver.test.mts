// The denial of an edit that touches a protected path.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT_CAP, decide, proofOutcomes, protectedDenial, protectedRules } from './deliver.mts';
import type { Ledger } from './deliver.types.mts';
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { parseRule } from './rules.mts';

const protect = (name: string, paths: string[], body = 'Do not edit.') =>
  parseRule(name, `---\npointer: "p"\nprotects: ${JSON.stringify(paths).replaceAll(',', ', ')}\n---\n${body}\n`);

const harness = protect('a.md', ['.agents/harness/']);
const touched = (path: string) => `rule-engine: the edit was not made; it touches the protected path \`${path}\`.`;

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

const rule = (name: string, frontmatter: string, body = 'Rule text.') =>
  parseRule(name, `---\npointer: "p"\n${frontmatter}\n---\n${body}\n`);
const empty: Ledger = { version: 1, generation: 0, entries: {}, reported: [] };
const shell = { kind: 'shell', name: 'Bash' } as const;
const after = (extra: Record<string, unknown>) =>
  ({ type: 'tool.after', ok: true, tool: shell, ...extra }) as unknown as EventPayload;
const before = (command: string) => ({ type: 'tool.before', tool: shell, command }) as unknown as EventPayload;
const moments = (name: string) => ({ rule: name, moment: 'skill', outcome: 'delivered' });

test('a skill delivery names every included rule', () => {
  const rules = [rule('b.md', 'skills: ["s"]'), rule('a.md', 'skills: ["s"]')];
  const { outcomes } = decide(rules, empty, after({ skill: 's' }));
  assert.deepEqual(outcomes, [moments('a.md'), moments('b.md')]);
});

test('a slash prompt is a skill moment', () => {
  const event = { type: 'prompt', prompt: '/s' } as unknown as EventPayload;
  assert.deepEqual(decide([rule('a.md', 'skills: ["s"]')], empty, event).outcomes, [moments('a.md')]);
});

test('a command delivery is a command moment', () => {
  const { outcomes } = decide([rule('a.md', 'commands: ["make"]')], empty, after({ command: 'make' }));
  assert.deepEqual(outcomes, [{ rule: 'a.md', moment: 'command', outcome: 'delivered' }]);
});

test('a skill match wins over a command match', () => {
  const rules = [rule('a.md', 'skills: ["s"]\ncommands: ["make"]')];
  assert.deepEqual(decide(rules, empty, after({ command: 'make', skill: 's' })).outcomes, [moments('a.md')]);
});

test('a repeated trigger has no outcome', () => {
  const rules = [rule('a.md', 'skills: ["s"]')];
  const first = decide(rules, empty, after({ skill: 's' }));
  assert.deepEqual(decide(rules, first.ledger, after({ skill: 's' })).outcomes, []);
});

test('a rule over the cap has no outcome', () => {
  const rules = ['a.md', 'b.md', 'c.md'].map((name) => rule(name, 'skills: ["s"]', 'x'.repeat(4000)));
  const { outcomes } = decide(rules, empty, after({ skill: 's' }));
  assert.deepEqual(outcomes, [moments('a.md'), moments('b.md')]);
});

test('a deny-once gate is denied, then passed, then silent', () => {
  const rules = [rule('a.md', 'gates: ["make"]')];
  const first = decide(rules, empty, before('make'));
  assert.deepEqual(first.outcomes, [{ rule: 'a.md', moment: 'gate', outcome: 'denied' }]);
  const second = decide(rules, first.ledger, before('make'));
  assert.equal(second.result, null);
  assert.deepEqual(second.outcomes, [{ rule: 'a.md', moment: 'gate', outcome: 'passed' }]);
  assert.deepEqual(decide(rules, second.ledger, before('make')).outcomes, []);
});

test('a requires rule has no outcome in decide', () => {
  const rules = [rule('a.md', 'gates: ["make"]\nrequires: ["x"]')];
  const decision = decide(rules, empty, before('make'), new Map([['x', 'x failed']]));
  assert.ok(decision.result !== null && 'deny' in decision.result);
  assert.deepEqual(decision.outcomes, []);
});

test('proofOutcomes reports denied and passed per rule', () => {
  const applied = [rule('a.md', 'gates: ["m"]\nrequires: ["x"]'), rule('b.md', 'gates: ["m"]\nrequires: ["y"]')];
  const proofs = new Map([
    ['x', 'no'],
    ['y', null],
  ]);
  assert.deepEqual(proofOutcomes(applied, proofs), [
    { rule: 'a.md', moment: 'proof', outcome: 'denied' },
    { rule: 'b.md', moment: 'proof', outcome: 'passed' },
  ]);
});

test('protectedRules returns the rules that cover a touched file', () => {
  const rules = [protect('c.md', ['dist/']), protect('a.md', ['dist/']), protect('b.md', ['src/'])];
  assert.deepEqual(
    protectedRules(rules, ['dist/x']).map((found) => found.name),
    ['a.md', 'c.md'],
  );
  assert.deepEqual(protectedRules(rules, []), []);
});
