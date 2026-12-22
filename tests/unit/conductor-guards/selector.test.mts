// The head-review selector reader (design D2, D11) and the segment spans it reads from (design D6),
// driven with the head-review rule's gate pattern.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GATE_SOURCE } from '../../support/head-review-gate.mts';
import { headReviewSegments, segmentSpans } from '../../../modules/rule-engine/src/rule-engine/lib/deliver.mts';
import { maskCommand } from '../../../modules/rule-engine/api/lib/mask.mts';
import { readTarget } from '../../../modules/execution/src/conductor-guards/lib/selector.mts';
import type { Rule } from '../../../modules/rule-engine/src/rule-engine/lib/rules.types.mts';

const GATES = [new RegExp(GATE_SOURCE)];
const CONTINUED = 'the command continues on the next line; write gh pr ready/merge on one line';

function rule(exempt: string[] = []): Rule {
  return {
    name: 'head-review.md',
    path: '.agents/hooked-rules/head-review.md',
    sha256: '0'.repeat(64),
    pointer: '',
    skills: [],
    commands: [],
    gates: [{ source: GATE_SOURCE, regex: new RegExp(GATE_SOURCE) }],
    stops: [],
    requires: ['head-review'],
    exempt: exempt.map((source) => ({ source, regex: new RegExp(source) })),
    protects: [],
    body: 'Rule.\n',
  };
}

// The target of the first gated segment of the command.
function read(command: string): ReturnType<typeof readTarget> {
  const [segment] = headReviewSegments(rule(), command);
  assert.ok(segment, `no gated segment in ${command}`);
  return readTarget(GATES, segment.masked, segment.original);
}

test('the earliest match in the text wins over the first gate in list order', () => {
  const gates = [/gh pr merge\b/, /gh pr ready\b/];
  const text = 'gh pr ready 5; gh pr merge 6';
  const target = readTarget(gates, text, text);
  assert.ok('error' in target, JSON.stringify(target));
});

const selector = (command: string): string | null => {
  const target = read(command);
  assert.ok(!('error' in target), `unexpected error for ${command}: ${JSON.stringify(target)}`);
  return target.selector;
};

const errorOf = (command: string): string => {
  const target = read(command);
  assert.ok('error' in target, `expected an error for ${command}, got ${JSON.stringify(target)}`);
  return target.error;
};

test('segmentSpans splits at the separators segments uses', () => {
  assert.deepEqual(segmentSpans('a; b|c'), [
    { start: 0, end: 1 },
    { start: 2, end: 4 },
    { start: 5, end: 6 },
  ]);
  assert.deepEqual(segmentSpans(''), [{ start: 0, end: 0 }]);
  assert.deepEqual(segmentSpans('a&&b\n'), [
    { start: 0, end: 1 },
    { start: 2, end: 2 },
    { start: 3, end: 4 },
    { start: 5, end: 5 },
  ]);
});

test('headReviewSegments skips an exempt segment and slices both texts by one span', () => {
  const command = 'gh pr ready 5 --undo; gh pr merge "x y" 6 --auto';
  const found = headReviewSegments(rule(['--undo\\b']), command);
  assert.equal(found.length, 1);
  const [segment] = found;
  assert.equal(segment?.original, ' gh pr merge "x y" 6 --auto');
  assert.equal(segment?.masked, ' gh pr merge "   " 6 --auto');
  assert.equal(segment?.masked.length, segment?.original.length);
  assert.deepEqual(headReviewSegments(rule(), 'echo gh pr ready'), []);
});

test('selectors read from the call', () => {
  const cases: [string, string | null][] = [
    ['if gh pr ready 5; then', '5'],
    ['x=$(gh pr merge 5 --auto)', '5'],
    ['`gh pr ready 5`', '5'],
    ['gh pr ready 5 2>&1', '5'],
    ['gh pr merge done --auto', 'done'],
    ['gh pr merge --subject fix 12 --squash', '12'],
    ['gh pr merge 5 --auto --subject --help', '5'],
    ['gh pr ready', null],
    ['gh pr ready -- 7', '7'],
    ['gh pr ready 5 # mark ready', '5'],
    ['gh pr merge 5 --match-head-commit $(git rev-parse HEAD)', '5'],
    ['gh pr merge 5 -sd', '5'],
    ['gh pr merge -tfoo 5', '5'],
    ["gh pr merge 'feature/x' --auto", 'feature/x'],
    ['gh pr ready https://github.com/a/b/pull/5', 'https://github.com/a/b/pull/5'],
  ];
  for (const [command, expected] of cases) assert.equal(selector(command), expected, command);
});

test('repository flags anywhere in the call', () => {
  assert.deepEqual(read('/usr/bin/gh pr -R a/b ready 5'), { selector: '5', ghRepo: 'a/b' });
  assert.deepEqual(read('gh pr ready 5 --repo a/b'), { selector: '5', ghRepo: 'a/b' });
  assert.deepEqual(read('gh pr -Ra/b ready 5'), { selector: '5', ghRepo: 'a/b' });
  assert.deepEqual(read('gh -R a/b pr merge 5 --auto'), { selector: '5', ghRepo: 'a/b' });
  assert.deepEqual(read('gh --repo=a/b pr ready 5'), { selector: '5', ghRepo: 'a/b' });
  assert.deepEqual(read('gh pr ready 5 --repo=a/b'), { selector: '5', ghRepo: 'a/b' });
  assert.deepEqual(read('gh pr ready 5 -Rc/d'), { selector: '5', ghRepo: 'c/d' });
  assert.deepEqual(read('gh pr ready 5'), { selector: '5', ghRepo: null });
});

test('unreadable calls fail closed with the segment', () => {
  const cases = [
    'gh pr merge >log 5 --auto',
    'gh pr ready -- --web',
    'gh pr ready "$N"',
    'gh pr ready 5 6',
    'gh pr merge --frob 5',
    'echo $(gh pr ready 5) $(gh pr merge 6 --auto)',
    'gh pr ready "$(x',
    'gh pr merge 5 -sz',
    'gh pr ready 5 --undo=false',
    'gh pr merge 5 --subject',
    'gh pr ready 5*',
    'gh pr ready -R "$R" 5',
    'gh pr ready 5 --repo $(cat r)',
    'gh pr ready 5 --squash',
  ];
  for (const command of cases) {
    assert.equal(errorOf(command), `cannot tell which PR ${command} names`, command);
  }
});

test('a continued line fails closed with the continuation text', () => {
  assert.equal(errorOf('gh pr merge 5 --auto \\\n--squash'), CONTINUED);
  assert.equal(errorOf('gh pr merge 5 --auto \\'), CONTINUED);
  assert.equal(selector('gh pr merge 5 --body a\\\\'), '5');
});

test('a repository from the environment fails closed', () => {
  assert.equal(
    errorOf('GH_REPO=x/y gh pr merge 5 --auto'),
    'cannot tell which repository GH_REPO=x/y gh pr merge 5 --auto targets',
  );
  assert.equal(errorOf('GH_HOST=e.com gh pr ready'), 'cannot tell which repository GH_HOST=e.com gh pr ready targets');
});

test('readTarget names the segment it was given, trimmed', () => {
  const original = ' gh pr ready "$N" ';
  const target = readTarget(GATES, maskCommand(original), original);
  assert.deepEqual(target, { error: 'cannot tell which PR gh pr ready "$N" names' });
});
