// The subject-case detection (design D6 and D7): the four cases config-conventional forbids, reduced
// to the upperFirst test on the first UTF-16 unit after quoted spans go. Subjects are in memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { subjectCaseFails } from './subject-case.mts';

// The cases of design D7 itself: the raw first character decides, quoted spans are dropped, and a
// title-case or caseless first letter passes.
const DESIGN_CASES: [subject: string, fails: boolean][] = [
  ['add thing', false],
  ['Add thing', true],
  ['ADD', true],
  ['AddThing', true],
  ['ǅx', false],
  ['`Foo` bar', false],
  ['a "Quoted"', false],
  ["a 'Quoted'", false],
  ['ünicode', false],
  ['Ünicode', true],
  ['1 thing', false],
  ['-x', false],
];

test('subject-case follows design D7', () => {
  for (const [subject, fails] of DESIGN_CASES) {
    assert.equal(subjectCaseFails(subject), fails, subject);
  }
});

// Commitlint 21's own subject-case tests, the `never` form with config-conventional's four forbidden
// cases (sentence-case, start-case, pascal-case, upper-case), as data: the subject is taken from the
// test message, because this rule's value is always those four and the header is parsed elsewhere.
const COMMITLINT_CASES: [subject: string, fails: boolean][] = [
  ['', false],
  ['subject', false],
  ['тема', false],
  ['sUbJeCt', false],
  ['这是一次提交', false],
  ['SUBJECT', true],
  ['ÛNDERWERP', true],
  ['subJect', false],
  ['θέΜα', false],
  ['SubJect', true],
  ['ТақыРып', true],
  ['sub-ject', false],
  ['áb-har', false],
  ['sub_ject', false],
  ['сэ_дэв', false],
  ['Sub Ject', true],
  ['Äm Ne', true],
  ['Sub ject', true],
  ['Мав зуъ', true],
  ['1.0.0', false],
  ['обновлены все зависимости', false],
  ['ОБНОВЛЕНЫ ВСЕ ЗАВИСИМОСТИ', true],
  ['修复评价功能', false],
  ['إضافة وظيفة جديدة', false],
  ['תיקון בעיה', false],
  ['update зависимости', false],
];

test('subject-case keeps the commitlint never cases that apply', () => {
  for (const [subject, fails] of COMMITLINT_CASES) {
    assert.equal(subjectCaseFails(subject), fails, subject);
  }
});
