// The engine's rule grammar against what the plug-ins ship: cases that name a real predicate or rule.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRule, RuleError } from '../../../modules/rule-engine/src/rule-engine/lib/rules.mts';

const rule = (frontmatter: any, body = 'Rule body.\n') => `---\n${frontmatter}\n---\n${body}`;

const errorOf = (text: any, options: any = {}) => {
  try {
    parseRule('a.md', text, options);
  } catch (err) {
    assert.ok(err instanceof RuleError, `expected a RuleError, got ${err}`);
    return err.message;
  }
  assert.fail('expected the rule to be rejected');
};

test('a conductor predicate the config does not switch on is known and shows its switch', () => {
  const message = errorOf(rule('pointer: "p"\nstops: ["conductor-phase-open"]'), {
    stops: ['superspec-finalize-pending'],
  });
  assert.ok(message.includes('"rule-engine": {"stops": ["conductor-phase-open"]}'), message);
});

test("veles's commit-types gates compile, stop at ; and newlines, and keep the grep false positive", () => {
  const parsed = parseRule(
    'commit.md',
    rule(String.raw`pointer: "p"
gates: ["\\bgit\\b[^;&|\\n]*?\\scommit\\b", "\\bgh\\s+pr\\s+(create|edit)\\b"]`),
  );
  assert.deepEqual(
    parsed.gates.map((gate) => gate.source),
    [String.raw`\bgit\b[^;&|\n]*?\scommit\b`, String.raw`\bgh\s+pr\s+(create|edit)\b`],
  );
  const [commit, pullRequest] = parsed.gates;
  assert.equal(commit.regex.test('git -C x commit -m y'), true);
  assert.equal(commit.regex.test('echo git; commit'), false);
  assert.equal(commit.regex.test('git log\nsay commit'), false, 'the separator class stops at a newline');
  assert.equal(commit.regex.test('git log --grep commit'), true, 'a known veles false positive, kept on purpose');
  assert.equal(pullRequest.regex.test('gh pr create --title x'), true);
  assert.equal(pullRequest.regex.test('gh pr edit 5 --body y'), true);
  assert.equal(pullRequest.regex.test('gh pr list'), false);
});
