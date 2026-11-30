// Unit tests for the Python str(), repr() and ensure_ascii formatting the ported messages use.
// Every expected value is what the Python script printed.
import assert from 'node:assert/strict';
import test from 'node:test';

import { asciiJson, isMapping, PyFloat, pyRepr, pyStr } from './pyformat.mts';

test('pyRepr quotes and escapes strings as Python repr', () => {
  assert.equal(pyRepr('..'), "'..'");
  assert.equal(pyRepr('\\'), "'\\\\'");
  assert.equal(pyRepr('\0'), "'\\x00'");
  assert.equal(pyRepr("it's"), '"it\'s"');
  assert.equal(pyRepr('a\'b"c'), "'a\\'b\"c'");
  assert.equal(pyRepr('x\u00a0y'), "'x\\xa0y'");
  assert.equal(pyRepr('k\u200bz'), "'k\\u200bz'");
  assert.equal(pyRepr('\u{e0001}'), "'\\U000e0001'");
  assert.equal(pyRepr('😀'), "'😀'");
  assert.equal(pyRepr(['a\x85']), "['a\\x85']");
  assert.equal(pyRepr(['foo', 'x-y']), "['foo', 'x-y']");
});

test('pyStr formats None, booleans, arrays and plain objects', () => {
  assert.equal(pyStr(undefined), 'None');
  assert.equal(pyStr(true), 'True');
  assert.equal(pyStr(['a']), "['a']");
  assert.equal(pyStr({ source: 'github', repo: 'o/r' }), "{'source': 'github', 'repo': 'o/r'}");
});

test('asciiJson escapes every UTF-16 unit from 0x7f up', () => {
  assert.equal(asciiJson(JSON.stringify('a—😀')), '"a\\u2014\\ud83d\\ude00"');
  assert.equal(asciiJson(JSON.stringify('a\x7fb')), '"a\\u007fb"');
});

test('pyStr formats a PyFloat like Python repr', () => {
  assert.equal(pyStr(new PyFloat(1)), '1.0');
  assert.equal(pyStr(new PyFloat(-0)), '-0.0');
  assert.equal(pyStr(new PyFloat(Infinity)), 'inf');
  assert.equal(pyStr(new PyFloat(-Infinity)), '-inf');
  assert.equal(pyStr(new PyFloat(NaN)), 'nan');
  assert.equal(pyStr(new PyFloat(1e16)), '1e+16');
  assert.equal(pyStr(new PyFloat(1e-5)), '1e-05');
  assert.equal(pyStr(new PyFloat(123456789012345680)), '1.2345678901234568e+17');
  assert.equal(pyStr(new PyFloat(0.0001)), '0.0001');
});

test('isMapping accepts only plain objects', () => {
  assert.ok(isMapping({}));
  assert.ok(!isMapping(new Date()));
  assert.ok(!isMapping(new PyFloat(1)));
  assert.ok(!isMapping(new Map()));
});
