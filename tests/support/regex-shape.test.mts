// The shape check that keeps a separator-anchored pattern linear (design D2): every unbounded repeat
// after the command-position anchor whose atom can match a separator is reported, and the exact
// substitution branch `\$\([^;&|\n()`]*\)` is the only branch whose characters do not count.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeReports } from './regex-shape.mts';

const BT = '`';
const ANCHOR = String.raw`(?:^|[;&|\n(${BT}])`;
const VALUE = String.raw`(?:[^\s;&|()${BT}]|`;
const SUB = String.raw`\$\([^;&|\n()${BT}]*\)`;

/** A value group after `git -C`: the plain value class, then one substitution branch. */
function valueGroup(branch: string): string {
  return String.raw`${ANCHOR}git[^\S\n]+-C[^\S\n]+${VALUE}${branch})*`;
}

// [source, the repeats the check must report, in source order]
const REPORTED: (readonly [string, readonly string[]])[] = [
  [String.raw`${ANCHOR}(?:\S*/)?gh\b`, [String.raw`\S*`]],
  [String.raw`(?:^|[;&|\n])\s*rg\b`, [String.raw`\s*`]],
  [
    String.raw`${ANCHOR}git(?:[^\S\n]+--?\w[\w-]*(?:=\S+)?)*[^\S\n]+commit\b`,
    [String.raw`(?:[^\S\n]+--?\w[\w-]*(?:=\S+)?)*`, String.raw`\S+`],
  ],
  [valueGroup(String.raw`${BT}[^;&|\n()${BT}]*${BT}`), [String.raw`${VALUE}${BT}[^;&|\n()${BT}]*${BT})*`]],
];

// A looser `$(…)` branch than SUB must not pass: each repeats an atom that can cross a separator.
const NEAR_MISSES: (readonly [string, string])[] = [
  [String.raw`\$\([^)]*\)`, '[^)]*'],
  [String.raw`\$\(.*\)`, '.*'],
  [String.raw`\$\([^;&|()${BT}]*\)`, `[^;&|()${BT}]*`],
];
for (const [branch, inner] of NEAR_MISSES) REPORTED.push([valueGroup(branch), [`${VALUE}${branch})*`, inner]]);

const NOT_REPORTED: readonly string[] = [
  String.raw`${ANCHOR}[^\S\n]*(?:[^\s;&|()${BT}]*/)?gh\b`,
  String.raw`${ANCHOR}git[^\S\n]+-C[^\S\n]+${VALUE}${SUB})*`,
  String.raw`${ANCHOR}git[^\S\n]+-C[^\S\n]+${VALUE}${SUB})+commit\b`,
  String.raw`^\s*git\b`,
  String.raw`\s*(?:^|[;&|\n])rg\b`,
  String.raw`${ANCHOR}git[^\S\n]+-C[^\S\n]+(?:[^\s;&|()${BT}]*)*`,
];

test('reports unbounded repeats after the anchor that can cross a separator', () => {
  for (const [source, repeats] of REPORTED) {
    const reports = shapeReports(source);
    assert.deepEqual(
      reports.map((report) => report.repeat),
      [...repeats],
      source,
    );
    for (const report of reports) {
      assert.equal(source.slice(report.index, report.index + report.repeat.length), report.repeat, source);
    }
  }
});

test('reports each repeat in source order, once, at its atom', () => {
  for (const [source] of REPORTED) {
    const reports = shapeReports(source);
    for (let i = 1; i < reports.length; i++) {
      assert.ok(reports[i - 1].index < reports[i].index, `${source}: repeats out of order`);
    }
  }
});

test('accepts the exact substitution branch and separator-free prefixes', () => {
  for (const source of NOT_REPORTED) {
    assert.deepEqual(shapeReports(source), [], source);
  }
});

test('reads the quantifier forms: unbounded reports, bounded does not', () => {
  const cases: (readonly [string, readonly string[]])[] = [
    [String.raw`(?:^|[;&|\n])\S{2,}rg`, [String.raw`\S{2,}`]],
    [String.raw`(?:^|[;&|\n])\S{2}rg`, []],
    [String.raw`(?:^|[;&|\n])\S{2,4}rg`, []],
    [String.raw`(?:^|[;&|\n])[^a-z]+x`, ['[^a-z]+']],
    [String.raw`(?:^|[;&|\n])[a-z]+x`, []],
    [String.raw`(?:^|[;&|\n]).+x`, ['.+']],
    [String.raw`(?:^|[;&|\n])\W+x`, [String.raw`\W+`]],
    [String.raw`(?:^|[;&|\n])\w+x`, []],
    [String.raw`(?:^|[;&|\n])\D+x`, [String.raw`\D+`]],
    [String.raw`(?:^|[;&|\n])\d+x`, []],
  ];
  for (const [source, repeats] of cases) {
    assert.deepEqual(
      shapeReports(source).map((report) => report.repeat),
      [...repeats],
      source,
    );
  }
});

// What the parser cannot read must be reported, or a repeat over a separator passes unseen.
test('reports the forms it cannot read, and a repeat around the anchor', () => {
  const forms = [
    '[^]*',
    String.raw`\x3b*`,
    String.raw`\u{3b}*`,
    String.raw`[\cJ]*`,
    String.raw`\P{L}*`,
    String.raw`(;)\1*`,
  ];
  for (const form of forms) {
    assert.notDeepEqual(shapeReports(`${ANCHOR}${form}rg`), [], form);
  }
  assert.notDeepEqual(shapeReports(`(?:${ANCHOR}a)+rg`), [], 'a repeated group that holds the anchor');
  assert.deepEqual(shapeReports(String.raw`${ANCHOR}\\x\[\]rg`), [], 'an escaped backslash or bracket is fine');
});
