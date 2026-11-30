// Unit tests for the SKILL.md frontmatter reader, ported from the Python case list. Every temp file
// lives under one mkdtemp directory; nothing here starts another program.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { after } from 'node:test';

import { readFrontmatter } from './frontmatter.mts';
import { PyFloat } from './pyformat.mts';

const root = await mkdtemp(join(tmpdir(), 'frontmatter-'));
let nextFile = 0;

after(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Writes a SKILL.md fixture and reads it back. */
async function parse(text: string): Promise<Awaited<ReturnType<typeof readFrontmatter>>> {
  nextFile += 1;
  const path = join(root, `SKILL-${nextFile}.md`);
  await writeFile(path, text);
  return readFrontmatter(path);
}

/** Runs a read while collecting everything written to stderr. */
async function parseQuietly(text: string): Promise<{
  result: Awaited<ReturnType<typeof readFrontmatter>>;
  stderr: string;
}> {
  let stderr = '';
  const write = process.stderr.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr += String(chunk);
    return true;
  }) as typeof process.stderr.write;
  try {
    return { result: await parse(text), stderr };
  } finally {
    process.stderr.write = write;
  }
}

function assertFloat(value: unknown, expected: number): void {
  assert.ok(value instanceof PyFloat, `expected a PyFloat, found ${String(value)}`);
  if (Number.isNaN(expected)) assert.ok(Number.isNaN(value.value));
  else assert.equal(value.value, expected);
}

test('valid block parses', async () => {
  const text = '---\nname: demo\ndescription: A demo\nmetadata:\n  owner: o\n---\n\n# Demo\n';
  const frontmatter = await parse(text);
  assert.deepEqual(frontmatter.data, {
    name: 'demo',
    description: 'A demo',
    metadata: { owner: 'o' },
  });
  assert.equal(frontmatter.text, text);
  assert.equal(frontmatter.error, null);
});

test('CRLF file parses', async () => {
  const lf = '---\nname: demo\ndescription: A demo\n---\n';
  const expected = await parse(lf);
  const crlf = await parse(lf.replaceAll('\n', '\r\n'));
  assert.equal(crlf.error, null);
  assert.deepEqual(crlf.data, expected.data);
  assert.equal(crlf.text, lf);
  const cr = await parse(lf.replaceAll('\n', '\r'));
  assert.deepEqual(cr.data, expected.data);
  assert.equal(cr.text, lf);
});

test('missing opening fence is an error', async () => {
  const frontmatter = await parse('name: demo\n');
  assert.equal(frontmatter.data, null);
  assert.equal(frontmatter.error, "SKILL.md must start with a '---' YAML frontmatter block");
});

test('unclosed block is an error', async () => {
  const frontmatter = await parse('---\nname: demo\n');
  assert.equal(frontmatter.data, null);
  assert.equal(frontmatter.error, "frontmatter block is not closed with '---'");
});

test('invalid YAML is an error', async () => {
  const frontmatter = await parse('---\nkey: [unclosed\n---\n');
  assert.equal(frontmatter.data, null);
  assert.ok(frontmatter.error?.startsWith('frontmatter is not valid YAML: '));
});

test('unknown tag is an error and nothing is written to stderr', async () => {
  const { result, stderr } = await parseQuietly('---\nfoo: !foo bar\n---\n');
  assert.equal(result.data, null);
  assert.ok(result.error?.startsWith('frontmatter is not valid YAML: '));
  assert.equal(stderr, '');
});

test('non-mapping document is an error', async () => {
  const frontmatter = await parse('---\n- a\n- b\n---\n');
  assert.equal(frontmatter.data, null);
  assert.equal(frontmatter.error, 'frontmatter must be a YAML mapping');
});

test('collection key is an error and nothing is written to stderr', async () => {
  const { result, stderr } = await parseQuietly('---\n? [a, b]\n: x\n---\n');
  assert.equal(result.data, null);
  assert.ok(result.error?.startsWith('frontmatter is not valid YAML: '));
  assert.equal(stderr, '');
});

test('falsy documents are {}', async () => {
  const bodies = ['', 'false', '0', '0.0', '-0.0', '.0', "''", '[]', '!!set {}', '!!omap []'];
  for (const body of bodies) {
    const frontmatter = await parse(`---\n${body}\n---\n`);
    assert.equal(frontmatter.error, null, `error for ${JSON.stringify(body)}`);
    assert.deepEqual(frontmatter.data, {}, `data for ${JSON.stringify(body)}`);
  }
});

test('top-level 1.5 and a date give the mapping error', async () => {
  for (const body of ['1.5', '2024-01-01']) {
    const frontmatter = await parse(`---\n${body}\n---\n`);
    assert.equal(frontmatter.data, null, `data for ${JSON.stringify(body)}`);
    assert.equal(frontmatter.error, 'frontmatter must be a YAML mapping');
  }
});

test('PyYAML scalars', async () => {
  const text = [
    '---',
    'yesValue: yes',
    'yValue: y',
    'nValue: n',
    'exponent: 1e3',
    'floatExponent: 1.0e3',
    'signedExponent: 1.0e+3',
    'underscored: 1_000.5',
    'infinity: .inf',
    'negativeInfinity: -.inf',
    'notANumber: .nan',
    'sexagesimal: 190:20:30.15',
    'plain: 1.5',
    '---',
    '',
  ].join('\n');
  const { data, error } = await parse(text);
  assert.equal(error, null);
  assert.ok(data);
  assert.equal(data.yesValue, true);
  assert.equal(data.yValue, 'y');
  assert.equal(data.nValue, 'n');
  assert.equal(data.exponent, '1e3');
  assert.equal(data.floatExponent, '1.0e3');
  assertFloat(data.signedExponent, 1000);
  assertFloat(data.underscored, 1000.5);
  assertFloat(data.infinity, Infinity);
  assertFloat(data.negativeInfinity, -Infinity);
  assertFloat(data.notANumber, NaN);
  assertFloat(data.sexagesimal, 685230.15);
  assertFloat(data.plain, 1.5);
});

test('alias key is accepted', async () => {
  const frontmatter = await parse('---\nk: &x a\n*x : 2\n---\n');
  assert.equal(frontmatter.error, null);
  assert.deepEqual(frontmatter.data, { k: 'a', a: 2 });
});

test('duplicate keys keep the last', async () => {
  const frontmatter = await parse('---\na: 1\na: 2\n---\n');
  assert.equal(frontmatter.error, null);
  assert.deepEqual(frontmatter.data, { a: 2 });
});

test('all committed SKILL.md files parse', async () => {
  const skills = join(resolve(import.meta.dirname, '..', '..'), 'skills');
  const dirs = readdirSync(skills, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.ok(dirs.length > 0);
  for (const dir of dirs) {
    const path = join(skills, dir.name, 'SKILL.md');
    if (!existsSync(path)) continue;
    const frontmatter = await readFrontmatter(path);
    assert.equal(frontmatter.error, null, path);
    assert.ok(frontmatter.data !== null, path);
  }
});
