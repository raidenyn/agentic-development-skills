// Every Superspec schema file a shipped skill or a hooked rule cites exists in this repository's copy
// of the schema. Skills also run on older copies, so the old-layout fallback `rules/review.md` is allowed
// on a line that says "when present, else".
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SCHEMA = 'openspec/schemas/superspec';
const OLD_LAYOUT = new Set(['rules/review.md']);
const PREFIXED = /openspec\/schemas\/superspec\/([\w./-]+\.(?:md|yaml))/g;
const CITED = [PREFIXED, /(entrypoints\/[\w-]+\.md)/g];
const FALLBACK = 'when present, else';

/** The Markdown files under `dir`, repository-relative, without the generated `modules/<m>/skills/<name>/assets/`. */
function markdown(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .map((file) => `${dir}/${file.split(sep).join('/')}`)
    .filter((file) => file.endsWith('.md') && !/^modules\/[^/]+\/skills\/[^/]+\/assets\//.test(file));
}

/** The Markdown files of every module's skills. */
function skillMarkdown(): string[] {
  return readdirSync(join(ROOT, 'modules'))
    .filter((m) => existsSync(join(ROOT, 'modules', m, 'skills')))
    .flatMap((m) => markdown(`modules/${m}/skills`));
}

/** The schema-relative paths one line cites. */
function paths(line: string, pattern: RegExp): string[] {
  return Array.from(line.matchAll(pattern), (match) => match[1]!);
}

/** Every line of `files`, with the file it is in. */
function lines(files: string[]): { file: string; line: string }[] {
  return files.flatMap((file) =>
    readFileSync(join(ROOT, file), 'utf8')
      .split('\n')
      .map((line) => ({ file, line })),
  );
}

test('every Superspec file a skill or hooked rule cites exists', () => {
  const read = lines([...skillMarkdown(), ...markdown('.agents/hooked-rules')]);
  const prefixed = read.flatMap(({ line }) => paths(line, PREFIXED));
  const missing = read.flatMap(({ file, line }) =>
    CITED.flatMap((pattern) => paths(line, pattern))
      .filter((path) => !(OLD_LAYOUT.has(path) && line.includes(FALLBACK)))
      .filter((path) => !existsSync(join(ROOT, SCHEMA, path)))
      .map((path) => `${file}: ${path}`),
  );

  assert.ok(prefixed.length > 0, `no cited ${SCHEMA}/ path was found`);
  assert.deepEqual([...new Set(missing)], []);
});
