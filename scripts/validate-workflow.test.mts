import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

const WORKFLOW_URL = new URL('../.github/workflows/validate.yml', import.meta.url);
const workflow = await readFile(WORKFLOW_URL, 'utf8');

// The text of one top-level job: from its two-space key to the next job or the end.
function job(name: string): string {
  const match = workflow.match(new RegExp(`^ {2}${name}:\\n((?: {4}.*\\n|\\n|\\s*#.*\\n)*)`, 'm'));
  assert.ok(match, `the ${name} job exists`);
  return match[1];
}

test('validate job builds and no longer runs build:check', () => {
  const validate = job('validate');
  assert.match(validate, /run: pnpm run build$/m);
  assert.doesNotMatch(validate, /build:check/);
});

test('build job installs, builds and uploads dist/skills', () => {
  const build = job('build');
  assert.match(build, /uses: actions\/checkout@[0-9a-f]{40}/);
  assert.match(build, /uses: pnpm\/action-setup@[0-9a-f]{40}/);
  assert.match(build, /node-version-file: \.nvmrc/);
  assert.match(build, /run: pnpm install --frozen-lockfile$/m);
  assert.match(build, /run: pnpm run build$/m);
  assert.match(build, /uses: actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(build, /path: dist\/skills$/m);
});

test('harness-node24 job downloads the build and runs test:tools without pnpm', () => {
  const node24 = job('harness-node24');
  assert.match(node24, /^ {4}needs: build$/m);
  assert.match(node24, /uses: actions\/download-artifact@[0-9a-f]{40}/);
  assert.match(node24, /path: dist\/skills$/m);
  assert.match(node24, /node-version: "24\.0\.0"/);
  assert.match(node24, /run: node --run test:tools$/m);
  assert.doesNotMatch(node24, /pnpm/);
});

test('validate job checks the installed tools against their release, with tags fetched', () => {
  const validate = job('validate');
  assert.match(validate, /fetch-depth: 0$/m);
  const install = validate.indexOf('node .agents/harness/commits/cli.mjs check');
  const check = validate.search(/run: node scripts\/harness-pin\.mts --check$/m);
  const status = validate.indexOf('run: node scripts/harness-pin.mts --status');
  assert.ok(install >= 0 && check > install, 'the pin check follows the install checks');
  assert.ok(status > check, 'the status report follows the pin check');
});

test('validate job scans the built skills and uploads the SARIF report also after a failure', () => {
  const validate = job('validate');
  const build = validate.search(/run: pnpm run build$/m);
  const scan = validate.search(/run: node scripts\/skills\.mts scan --sarif skill-scan\.sarif$/m);
  assert.ok(build >= 0 && scan > build, 'the scan follows the build');
  const upload = validate.slice(scan);
  assert.match(upload, /uses: actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(upload, /path: skill-scan\.sarif$/m);
  assert.match(upload, /if: \$\{\{ !cancelled\(\) \}\}$/m);
});
