// Every Superspec schema file a shipped skill or a hooked rule cites exists in this repository's copy
// of the schema. Skills also run on older copies, so the old-layout fallback `rules/review.md` is allowed.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SCHEMA = 'openspec/schemas/superspec';
const OLD_LAYOUT = new Set(['rules/review.md']);
const CITED = [/openspec\/schemas\/superspec\/([\w./-]+\.(?:md|yaml))/g, /(entrypoints\/[\w-]+\.md)/g];

/** The Markdown files under `dir`, repository-relative, without the generated `skills/<name>/assets/`. */
function markdown(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .map((file) => `${dir}/${file.split(sep).join('/')}`)
    .filter((file) => file.endsWith('.md') && !/^skills\/[^/]+\/assets\//.test(file));
}

/** The schema-relative paths one file cites, each once. */
function cited(file: string): string[] {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const paths = CITED.flatMap((pattern) => Array.from(text.matchAll(pattern), (match) => match[1]!));
  return [...new Set(paths)];
}

test('every Superspec file a skill or hooked rule cites exists', () => {
  const citations = [...markdown('skills'), ...markdown('.agents/hooked-rules')].flatMap((file) =>
    cited(file).map((path) => ({ file, path })),
  );
  const missing = citations
    .filter(({ path }) => !(OLD_LAYOUT.has(path) || existsSync(join(ROOT, SCHEMA, path))))
    .map(({ file, path }) => `${file}: ${path}`);

  assert.ok(citations.length > 0, 'no cited Superspec path was found');
  assert.deepEqual(missing, []);
});
