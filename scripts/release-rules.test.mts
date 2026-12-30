import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCommits } from '@semantic-release/commit-analyzer';
import { generateNotes } from '@semantic-release/release-notes-generator';

const CONFIG_URL = new URL('../.releaserc.json', import.meta.url);
const PACKAGE_URL = new URL('../package.json', import.meta.url);
const NVMRC_URL = new URL('../.nvmrc', import.meta.url);
const REPOSITORY_URL = 'https://github.com/raidenyn/agentic-development-skills.git';

const config = JSON.parse(await readFile(CONFIG_URL, 'utf8')) as any;

/** The config for one plugin from the explicit `plugins` array (never `{}` by accident). */
function pluginConfig(name: string): Record<string, unknown> {
  const entry = config.plugins.find((plugin: unknown) => (Array.isArray(plugin) ? plugin[0] : plugin) === name);
  assert.ok(entry, `${name} is configured in .releaserc.json`);
  return Array.isArray(entry) ? (entry[1] ?? {}) : {};
}

function context(messages: string[]): any {
  return {
    cwd: process.cwd(),
    env: {},
    logger: { log() {}, error() {} },
    options: { repositoryUrl: REPOSITORY_URL },
    lastRelease: { gitTag: 'v0.0.0', version: '0.0.0' },
    nextRelease: { gitTag: 'v0.1.0', version: '0.1.0' },
    commits: messages.map((message: string, index: number) => ({ hash: `hash-${index}`, message })),
  };
}

const analyzerCases = [
  [['docs!: drop old path'], 'major'],
  [['fix: a\n\nBREAKING CHANGE: b'], 'major'],
  [['feat: a', 'fix: b'], 'minor'],
  [['chore: a'], 'patch'],
  [['Update README'], 'patch'],
  [[''], null],
];

test('commit-analyzer maps commits to the documented release types', async () => {
  const analyzer = pluginConfig('@semantic-release/commit-analyzer');

  for (const [messages, expected] of analyzerCases as [string[], string | null][]) {
    assert.equal(
      await analyzeCommits(analyzer, context(messages)),
      expected,
      `${JSON.stringify(messages)} should release ${expected}`,
    );
  }
});

test('release notes group the documented commit types in order and link issues', async () => {
  const notes = await generateNotes(
    pluginConfig('@semantic-release/release-notes-generator'),
    context(['feat!: z', 'feat: a (#12)', 'fix: b', 'perf: p', 'docs: d', 'chore: c']),
  );

  const headings = [
    '### ⚠ BREAKING CHANGES',
    '### Features',
    '### Bug Fixes',
    '### Performance',
    '### Documentation',
    '### Other',
  ];
  const positions = headings.map((heading) => notes.indexOf(heading));
  for (const [index, position] of positions.entries()) {
    assert.notEqual(position, -1, `notes should contain ${headings[index]}\n\n${notes}`);
  }
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
    `notes should order the sections as ${headings.join(', ')}\n\n${notes}`,
  );
  assert.ok(
    notes.includes('[#12](https://github.com/raidenyn/agentic-development-skills/issues/12)'),
    `notes should link issue #12\n\n${notes}`,
  );
});

test('release notes ignore a commit with no conventional type', async () => {
  const notes = await generateNotes(
    pluginConfig('@semantic-release/release-notes-generator'),
    context(['Update README']),
  );

  assert.ok(!notes.includes('* Update README'), `notes should not list "Update README"\n\n${notes}`);
});

test('package.json has no lifecycle scripts and .nvmrc pins Node 26.13.1', async () => {
  const packageJson = JSON.parse(await readFile(PACKAGE_URL, 'utf8'));
  const nvmrc = (await readFile(NVMRC_URL, 'utf8')).trim();

  for (const script of ['prepare', 'preinstall', 'install', 'postinstall']) {
    assert.ok(!(script in packageJson.scripts), `package.json must not define a ${script} script`);
  }
  assert.equal(nvmrc, '26.13.1');
});

const WORKFLOW_URL = new URL('../.github/workflows/release.yml', import.meta.url);
const workflow = await readFile(WORKFLOW_URL, 'utf8');

/** The text of one job: from its `  <name>:` line to the next job or the end. */
function job(name: string): string {
  const start = workflow.search(new RegExp(`^ {2}${name}:$`, 'm'));
  assert.ok(start >= 0, `release.yml has a ${name} job`);
  const rest = workflow.slice(start + 1);
  const next = rest.search(/^ {2}[a-z-]+:$/m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** The text of the step whose `name:` is given, up to the next step. */
function step(text: string, name: string): string {
  const start = text.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `a step named "${name}"`);
  const rest = text.slice(start + 1);
  const next = rest.search(/^ {6}- /m);
  return next < 0 ? rest : rest.slice(0, next);
}

test('.releaserc.json builds the catalogs into _release-check and pushes nothing itself', () => {
  const exec = pluginConfig('@semantic-release/exec') as Record<string, string>;
  assert.match(exec.prepareCmd, /build-pages --version \$\{nextRelease\.version\} --out _release-check/);
  for (const command of Object.values(exec)) assert.doesNotMatch(command, /git push|publish-built/);
});

test('the release job publishes the built tag after semantic-release', () => {
  const release = job('release');
  assert.match(release, /contents: write/);
  const semantic = release.indexOf('pnpm exec semantic-release');
  const built = release.indexOf('node scripts/publish-built.mts');
  assert.ok(semantic >= 0 && built >= 0 && built > semantic, 'publish-built runs after semantic-release');
  assert.match(step(release, 'Publish the built tag'), /GH_TOKEN: \$\{\{ github\.token \}\}/);
});

test('the pages job copies the ref checker out of main and checks refs before the upload', () => {
  const pages = job('pages');
  const copy = pages.indexOf('scripts/check-refs.mts "$RUNNER_TEMP"');
  const mainCheckout = pages.indexOf('ref: main');
  const tagCheckout = pages.indexOf('Check out the release tag');
  const build = pages.indexOf('Build the Pages site');
  const check = pages.indexOf('node "$RUNNER_TEMP/check-refs.mts" _site/claude/marketplace.json');
  const upload = pages.indexOf('actions/upload-pages-artifact');
  for (const [name, at] of Object.entries({ mainCheckout, copy, tagCheckout, build, check, upload })) {
    assert.ok(at >= 0, `${name} is in the pages job`);
  }
  assert.ok(mainCheckout < copy && copy < tagCheckout, 'copy sits between the main checkout and the tag checkout');
  assert.ok(build < check && check < upload, 'check sits between the build and the upload');
  const guard = /if: steps\.pick\.outputs\.tag != ''/;
  assert.match(step(pages, 'Copy the ref checker out of main'), guard);
  assert.match(step(pages, 'Check the marketplace refs'), guard);
  assert.doesNotMatch(step(pages, 'Check the marketplace refs'), /GH_TOKEN|GITHUB_TOKEN/);
  assert.doesNotMatch(pages.slice(0, pages.indexOf('    steps:')), /GH_TOKEN|GITHUB_TOKEN/, 'no job-level token');
  assert.match(step(pages, 'Pick the published release to deploy'), /GH_TOKEN: \$\{\{ github\.token \}\}/);
});

test('the release scans the skills before the tag, and pnpm run check scans after the build', async () => {
  const exec = pluginConfig('@semantic-release/exec') as Record<string, string>;
  assert.equal(exec.verifyReleaseCmd, 'node scripts/skills.mts validate && node scripts/skills.mts scan');
  const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(scripts.check, /pnpm run build && node scripts\/skills\.mts scan && /);
});
