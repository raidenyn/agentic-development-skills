// The setup skill's content test (design D3): the description an agent loads, the six references and
// their sections, the install order, the commands each reference runs and the untrusted-checkout
// warning. It reads the checked-in files, so a renamed section, a lost link or an install that would
// need another tool fails here.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL_DIR = join(import.meta.dirname, '..', '..', 'skills', 'harness-setup');
const TEXT = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/.exec(TEXT)?.[1] ?? '';
const TOOLS = [
  'hook-runtime',
  'verify-gate',
  'rule-engine',
  'hooked-rules',
  'conductor-guards',
  'superspec-guards',
  'commits',
  'instruction-files',
];

const read = (name: string): string => readFileSync(join(SKILL_DIR, 'references', `${name}.md`), 'utf8');

function hasHeading(text: string, title: string): boolean {
  return text.split('\n').includes(`## ${title}`);
}

function section(text: string, title: string): string {
  const start = text.split('\n').indexOf(`## ${title}`);
  assert.ok(start >= 0, `missing the "## ${title}" section`);
  const rest = text.split('\n').slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return rest.slice(0, end < 0 ? undefined : end).join('\n');
}

function linkTargets(text: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]!);
}

test('the description starts with Use when and names every module', () => {
  assert.match(FRONTMATTER, /^description: "?Use when /m, 'the description does not start with "Use when"');
  const names = ['hook runtime', 'verify gate', 'rule engine', 'hooked rules', 'conductor guards', 'Superspec guards'];
  for (const name of [...names, 'commits', 'instruction-file', 'telemetry']) {
    assert.ok(FRONTMATTER.includes(name), `the description does not name ${name}`);
  }
});

test('SKILL.md links the nine references and the migration', () => {
  const targets = linkTargets(TEXT);
  for (const name of [...TOOLS, 'telemetry', 'migrate-hooked-rules']) {
    assert.ok(targets.includes(`references/${name}.md`), `SKILL.md does not link references/${name}.md`);
  }
});

test('the eight tool references have Onboard, Update and Remove', () => {
  for (const name of TOOLS) {
    const text = read(name);
    for (const title of ['Onboard', 'Update', 'Remove']) {
      assert.ok(hasHeading(text, title), `${name}.md is missing the "## ${title}" section`);
    }
  }
  const telemetry = read('telemetry');
  assert.ok(hasHeading(telemetry, 'Onboard'), 'telemetry.md is missing the "## Onboard" section');
  for (const title of ['Update', 'Remove']) {
    assert.ok(!hasHeading(telemetry, title), `telemetry.md has a "## ${title}" section but no tool`);
  }
});

test('each tool reference runs the tool from this skill and names the day-to-day skill', () => {
  for (const name of TOOLS) {
    const text = read(name);
    assert.ok(text.includes(`<skill>/assets/${name}/cli.mjs install`), `${name}.md does not install from <skill>`);
    assert.ok(text.includes(`<skill>/assets/${name}/cli.mjs update`), `${name}.md does not update from <skill>`);
    assert.ok(text.includes(`agent-harness-${name}`), `${name}.md does not name agent-harness-${name}`);
  }
});

test('no file links into another skill', () => {
  assert.deepEqual(
    linkTargets(TEXT).filter((target) => target.startsWith('../')),
    [],
    'SKILL.md links outside its own folder',
  );
  for (const file of readdirSync(join(SKILL_DIR, 'references'))) {
    assert.deepEqual(
      linkTargets(read(file.replace(/\.md$/, ''))).filter((target) => target.startsWith('../../')),
      [],
      `${file} links into another skill`,
    );
  }
});

test('SKILL.md gives the order and the exceptions', () => {
  const order = section(TEXT, 'Install order');
  const index = (name: string): number => {
    const at = order.indexOf(name);
    assert.ok(at >= 0, `the install order does not name ${name}`);
    return at;
  };
  assert.ok(index('hook-runtime') < index('verify-gate'));
  assert.ok(index('hook-runtime') < index('rule-engine'));
  for (const plugin of ['hooked-rules', 'conductor-guards', 'superspec-guards']) {
    assert.ok(index('rule-engine') < index(plugin), `rule-engine is not before ${plugin}`);
  }
  assert.ok(index('hook-runtime') < index('telemetry'));
  assert.ok(order.includes('`commits` and `instruction-files` need no other tool.'));
});

test('the install order makes the hook runtime conditional on a picked tool that needs it', () => {
  const order = section(TEXT, 'Install order');
  assert.ok(
    order.includes('when any of `verify-gate`, `rule-engine` or telemetry is wanted'),
    'the install order does not make the hook runtime conditional',
  );
  assert.ok(order.includes('skips the hook runtime'), 'the install order does not say what skips the runtime');
});

test('hooked-rules.md links the migration', () => {
  assert.ok(linkTargets(read('hooked-rules')).includes('migrate-hooked-rules.md'));
});

test('the hook runtime reference installs only the handlers the user picked', () => {
  assert.ok(
    read('hook-runtime').includes('the handlers the user picked'),
    'the hook runtime reference installs handlers the user did not pick',
  );
});

test('the skill warns about an untrusted checkout', () => {
  const warning = TEXT.split(/\n\s*\n/).find((paragraph) => paragraph.includes('Before starting an agent in'));
  assert.ok(warning, 'no paragraph warns before starting an agent in a clone you do not trust');
  assert.ok(warning.includes('.agents/harness.json'), 'the warning does not name .agents/harness.json');
  assert.ok(warning.includes('.agents/harness/'), 'the warning does not name .agents/harness/');
});

test('the verify gate reference sets up both levels, their budgets and the pre-PR check', () => {
  const setup = read('verify-gate');
  assert.match(setup, /VERIFY_PENDING_FILES/);
  for (const text of [
    '"turn-end"',
    '"task-end"',
    '"timeoutSeconds": 10',
    '"timeoutSeconds": 180',
    'verify-task-end-pass',
    'at least 200 seconds',
    'node .agents/harness/rule-engine/cli.mjs pointers',
    'If the repository already has a `verify` path',
    'git ls-remote',
    'Roll back',
  ])
    assert.ok(setup.includes(text), `the reference does not mention ${text}`);
});

test('the verify gate reference covers testFiles at onboarding and on update', () => {
  const setup = read('verify-gate');
  assert.match(section(setup, 'Onboard'), /testFiles/);
  const update = section(setup, 'Update');
  assert.match(update, /testFiles/);
  assert.ok(update.includes('`[]`'), 'the update does not say how to turn the guard off');
});

test('the hook runtime reference explains Codex trust and the unattended run', () => {
  const text = read('hook-runtime');
  for (const part of [
    '/hooks',
    '.codex/hooks.json',
    'hash',
    'untrusted',
    'worktree',
    'CODEX_HOME',
    '--dangerously-bypass-hook-trust',
    'isolated',
  ]) {
    assert.ok(text.includes(part), `the reference does not mention ${part}`);
  }
});

test('every untrusted-checkout warning that names the Claude Code settings names the Codex hook file', () => {
  const modules = join(import.meta.dirname, '..', '..', '..');
  let found = 0;
  for (const module of readdirSync(modules, { withFileTypes: true })) {
    const skills = join(modules, module.name, 'skills');
    if (!module.isDirectory() || !existsSync(skills)) continue;
    for (const skill of readdirSync(skills)) {
      const warning = readFileSync(join(skills, skill, 'SKILL.md'), 'utf8')
        .split(/\n\s*\n/)
        .find((p) => p.includes('Before starting an agent in') && p.includes('.claude/settings.json'));
      if (!warning) continue;
      found++;
      assert.ok(warning.includes('.codex/hooks.json'), `${skill} does not name .codex/hooks.json`);
    }
  }
  assert.ok(found >= 6, `only ${found} warnings found`);
});
