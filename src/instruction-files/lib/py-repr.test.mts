// Python's `%r` for strings (design D7): the quote choice and the escapes that keep a ported veles
// message byte-identical. The logic is a copy of `scripts/skills/pyformat.mts`, which the shipped
// tool cannot import.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pyRepr } from './py-repr.mts';

test('a string without quotes keeps single quotes', () => {
  assert.equal(pyRepr('a'), "'a'");
});

test('a string holding a single quote is double-quoted', () => {
  assert.equal(pyRepr("it's"), '"it\'s"');
});

test('a string holding both quote kinds escapes the single one', () => {
  assert.equal(pyRepr('a\'"b'), "'a\\'\"b'");
});

test('a tab is a short escape', () => {
  assert.equal(pyRepr('t\tx'), "'t\\tx'");
});

test('a line separator is an escape, not a printed character', () => {
  assert.equal(pyRepr('\u2028'), "'\\u2028'");
});

test('every non-printable character gets the width Python gives it', () => {
  assert.equal(pyRepr('\\'), "'\\\\'");
  assert.equal(pyRepr('\0'), "'\\x00'");
  assert.equal(pyRepr('\u00a0'), "'\\xa0'");
  assert.equal(pyRepr('\u200b'), "'\\u200b'");
  assert.equal(pyRepr('\u{e0001}'), "'\\U000e0001'");
  assert.equal(pyRepr('😀'), "'😀'");
});
