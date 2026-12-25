// The onboarding text of project-conductor: the steps of board-onboarding in their order, every check the old
// onboarding made and proposal.md list 1 keeps, no part of the conductor thread, the owner's own terminal commands,
// commands that exist, a settings parser that knows every key, and the read-only commands for the states no
// `cli.mjs` command prints.
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fenceStartingWith, runFence } from '../../../../tests/support/doc-fence.mts';
import { parseSettings } from '../../src/conductor/lib/settings.mts';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const SKILL = path.join(ROOT, 'modules', 'execution', 'skills', 'project-conductor', 'SKILL.md');
const REFERENCE = path.join(
  ROOT,
  'modules',
  'execution',
  'skills',
  'project-conductor',
  'references',
  'onboarding-github.md',
);
const CLI = path.join(ROOT, 'modules', 'execution', 'src', 'conductor', 'cli.mts');

/** The steps of board-onboarding "Board held until it is proved", in their order. */
const STEPS = [
  'Preflight',
  'Fields',
  'Repositories of the board',
  'Discovery',
  'Workflow files',
  'Settings block, held',
  'Webhook secret',
  'Smoke run',
  'Hooks',
  'Activation',
  'Skills',
];

/** Each row of proposal.md list 1 marked kept or changed, with one phrase the onboarding text must hold for it. */
const LIST_1: Array<[string, string]> = [
  ['Survey, plan, agreement, dry run', 'A dry run writes nothing'],
  ['`gh` login, scope, readable board', 'gh auth status'],
  ['One conductor per board', 'Who conducts the board'],
  ['Run fields and their options', 'differs only in case'],
  ['Settings block', '<!-- project-conductor -->'],
  ['Every model line resolves; the owner confirms the implement model', '<T3 home>/caches/<instance>.json'],
  ['Trust and re-check', 'An issue is trusted only when'],
  ['Approval rule', 'approving review'],
  ['T3 project and push per repository', 'repositoryIdentity.canonicalKey'],
  ['Secret', 'cli.mjs secret'],
  ['Hook registration and its check', '--check-triggers'],
  ['Skills at account level', 'installed at account level'],
  ['Report and repeat run', 'Nothing changed.'],
];

/** The sections the report template must have, in its order; it may hold others between them. */
const REPORT = [
  'Created',
  'Changed',
  'Reused',
  'Pending',
  'Could not do (owner step)',
  'Smoke run',
  'Hooks',
  'Who conducts the board',
];

/** The commands an onboarding must name: the owner's two and the four the agent runs. */
const COMMANDS = ['check', 'install', 'secret', 'smoke', 'register-hook', 'status'];

/** A full block of every key, held, as onboarding writes it before the activation. */
const HELD_BLOCK = [
  'conductor: held',
  'boardThread: 6f1d2c3b-thread',
  'maxParallel: 2',
  'reviewRounds: 5',
  'reconcileMinutes: 30',
  'nudgeMinutes: 15',
  'maxAttempts: 2',
  'model.plan: claudeAgent/claude-opus-5-5#medium',
  'model.review: opencode/openai/gpt-6.2-sol#medium',
  'model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high',
  'model.switch: claudeAgent/claude-sonnet-5-5#low',
  'skill.Planning: my-plugin:plan-it',
  'skill.Outline: outline-it',
  'skill.Close: close-it',
];

/** The text from `## <heading>` to the next `## ` heading, without the heading line. */
function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `SKILL.md has no section "${heading}"`);
  const body = text.slice(start + heading.length + 5);
  const end = body.search(/^## /m);
  return end < 0 ? body : body.slice(0, end);
}

/** The onboarding text: four sections of SKILL.md and the whole of onboarding-github.md. */
async function onboarding(): Promise<{ steps: string; rules: string; all: string }> {
  const skill = await readFile(SKILL, 'utf8');
  const steps = section(skill, 'Onboard a board');
  const rules = section(skill, 'Onboarding rules');
  const parts = [section(skill, 'Onboarding inputs'), section(skill, 'Names this procedure writes'), rules, steps];
  return { steps, rules, all: [...parts, await readFile(REFERENCE, 'utf8')].join('\n\n') };
}

/** The paragraphs of a text, split at blank lines; a fence without a blank line is one paragraph. */
function paragraphs(text: string): string[] {
  return text.split(/\n[ \t]*\n/);
}

/** The paragraphs that name one `cli.mjs` command, matched as a whole word. */
function naming(text: string, command: string): string[] {
  const named = new RegExp(`cli\\.mjs ${command}(?![a-z-])`);
  return paragraphs(text).filter((p) => named.test(p));
}

/** The usage text of `cli.mts`, split into its alternatives by command. */
async function usage(): Promise<Map<string, string>> {
  const source = await readFile(CLI, 'utf8');
  const found = /const USAGE =\s*'usage: cli\.mjs ([^']*)'/.exec(source);
  assert.ok(found, 'no USAGE in cli.mts');
  const byCommand = new Map<string, string>();
  for (const form of (found[1] ?? '').split(/ \| (?=[a-z])/)) {
    const name = form.split(' ')[0] ?? '';
    byCommand.set(name, `${byCommand.get(name) ?? ''} ${form}`);
  }
  return byCommand;
}

/** Every `cli.mjs <command>` the text names, with the `--options` that follow it in the same code span or line. */
function namedCommands(text: string): Array<{ command: string; options: string[] }> {
  return [...text.matchAll(/cli\.mjs ([a-z][a-z-]*)([^`\n]*)/g)].map((m) => ({
    command: m[1] ?? '',
    options: [...(m[2] ?? '').matchAll(/(?<![\w-])--[a-z][a-z-]*/g)].map((o) => o[0]),
  }));
}

/** The documented settings parser, run on one readme; the caller removes `dir`. */
async function parse(readme: string) {
  const doc = await readFile(REFERENCE, 'utf8');
  const script = fenceStartingWith(doc, 'cat > <work>/settings\\.jq');
  return runFence(script, {}, { 'readme.json': JSON.stringify({ readme }) });
}

function readmeWith(lines: string[]): string {
  return ['# Board', '', '<!-- project-conductor -->', '```text', ...lines, '```', ''].join('\n');
}

test('the skill says how the item of each Phase is run and what holds it', async () => {
  const run = section(await readFile(SKILL, 'utf8'), 'How an item is run');
  const rows = run.split('\n').filter((line) => line.startsWith('|'));
  for (const [item, kind] of [
    ['Phase Close', 'close run'],
    ['Phase Planning', 'item run (planning)'],
    ['Phase Outline', 'item run (outline)'],
    ['any other Phase', 'task: plan'],
  ] as const) {
    const row = rows.find((line) => line.startsWith(`| ${item}`));
    assert.ok(row?.includes(kind), `no row "${item}" with ${kind}`);
  }
  for (const phrase of ['skill.Planning', 'skill.Outline', 'skill.Close', '`phase-not-close`', '`no-skill`']) {
    assert.ok(run.includes(phrase), `the section does not name ${phrase}`);
  }
  assert.doesNotMatch(run, /no-run-line|<!-- run:/);
});

test('the steps come in the order of the spec', async () => {
  const { steps } = await onboarding();
  const headings = [...steps.matchAll(/^### (\d+)\. (.+)$/gm)];
  assert.deepEqual(
    headings.map((h) => h[2]),
    STEPS,
  );
  assert.deepEqual(
    headings.map((h) => Number(h[1])),
    STEPS.map((_, i) => i + 1),
  );
});

test('every check of list 1 is there', async () => {
  const { all } = await onboarding();
  for (const [check, phrase] of LIST_1) {
    assert.ok(all.includes(phrase), `list 1 "${check}": the onboarding text does not hold "${phrase}"`);
  }
  const reference = await readFile(REFERENCE, 'utf8');
  const template = /```markdown\n## Onboarding: board[\s\S]*?\n```\n/.exec(reference);
  assert.ok(template, 'no report template in onboarding-github.md');
  const sections = [...template[0].matchAll(/^### (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(
    sections.filter((s) => s !== undefined && REPORT.includes(s)),
    REPORT,
    `the report sections are ${sections.join(', ')}`,
  );
});

test('nothing of the conductor thread is left', async () => {
  const { all } = await onboarding();
  for (const gone of [
    /launch line/i,
    /request_secret/,
    /list_scheduled_tasks by/,
    /schedule_task/,
    /t3_thread_update/,
    /run-github\.md/,
    /triggers-github\.md/,
  ]) {
    const found = gone.exec(all);
    assert.equal(found, null, `the onboarding text still holds "${found?.[0]}"`);
  }
  for (const p of paragraphs(all).filter((text) => text.includes('list_scheduled_tasks'))) {
    assert.match(p, /earlier version/, `list_scheduled_tasks outside an earlier version's thread:\n${p}`);
  }
});

test('the owner runs the secret and the hook commands', async () => {
  const { all, rules } = await onboarding();
  for (const command of ['secret', 'register-hook']) {
    const found = naming(all, command);
    assert.ok(found.length > 0, `no paragraph names cli.mjs ${command}`);
    for (const p of found) assert.match(p, /owner/, `cli.mjs ${command} without the owner:\n${p}`);
  }
  assert.match(rules, /agent never runs `cli\.mjs secret` or `cli\.mjs register-hook`/);
});

test('every command and option exists', async () => {
  const { all } = await onboarding();
  const named = namedCommands(all);
  const commands = new Set(named.map((n) => n.command));
  for (const command of COMMANDS) assert.ok(commands.has(command), `the text names no cli.mjs ${command}`);
  assert.ok(naming(all, 'secret').length > 0, 'no paragraph for cli.mjs secret');
  assert.ok(naming(all, 'register-hook').length > 0, 'no paragraph for cli.mjs register-hook');
  const forms = await usage();
  for (const { command, options } of named) {
    const form = forms.get(command);
    assert.ok(form !== undefined, `cli.mjs ${command} is not in the usage text`);
    for (const option of options) {
      assert.ok(new RegExp(`${option}(?![a-z-])`).test(form), `cli.mjs ${command} has no option ${option}`);
    }
  }
});

test('the documented parser knows every key', async (t) => {
  const held = await parse(readmeWith(HELD_BLOCK));
  t.after(() => rm(held.dir, { recursive: true, force: true }));
  assert.equal(held.code, 0);
  assert.doesNotMatch(held.out, /^gap /m);
  const settings = JSON.parse(await readFile(path.join(held.dir, 'settings.json'), 'utf8'));
  assert.equal(settings.conductor, 'held');
  assert.equal(settings.nudgeMinutes, 15);
  assert.equal(settings.boardThread, '6f1d2c3b-thread');
  assert.equal(settings.model.switch, 'claudeAgent/claude-sonnet-5-5#low');
  assert.deepEqual(settings.skill, { planning: 'my-plugin:plan-it', outline: 'outline-it', close: 'close-it' });

  const typo = await parse(readmeWith([...HELD_BLOCK, 'modle.plan: claudeAgent/claude-opus-5-5#medium']));
  t.after(() => rm(typo.dir, { recursive: true, force: true }));
  assert.match(typo.out, /^gap unknown-key:modle\.plan$/m);

  const spaced = await parse(
    readmeWith([...HELD_BLOCK.filter((l) => !l.startsWith('boardThread')), 'boardThread: a b']),
  );
  t.after(() => rm(spaced.dir, { recursive: true, force: true }));
  assert.match(spaced.out, /^gap not-a-token:boardThread$/m);
});

test('the documented parser refuses a skill line without one skill name, as the conductor does', async () => {
  const rest = HELD_BLOCK.filter((line) => !line.startsWith('skill.Close'));
  const run = await parse(readmeWith([...rest, 'skill.Close: A b']));
  const settings = JSON.parse(await readFile(path.join(run.dir, 'settings.json'), 'utf8'));
  await rm(run.dir, { recursive: true, force: true });
  assert.match(run.out, /^gap not-a-skill:skill\.Close$/m);
  assert.equal(settings.skill.close, null);
  assert.deepEqual(parseSettings(readmeWith([...rest, 'skill.Close: A b'])).gaps, ['not-a-skill:skill.Close']);
});

test('the documented parser reads nudgeMinutes and its range as the conductor does', async (t) => {
  const readme = readmeWith(['conductor: held', 'nudgeMinutes: 1441']);
  const run = await parse(readme);
  t.after(() => rm(run.dir, { recursive: true, force: true }));
  assert.match(run.out, /^gap out-of-range:nudgeMinutes=1441 \(1 to 1440\)$/m);
  assert.deepEqual(parseSettings(readme).gaps, ['out-of-range:nudgeMinutes=1441 (1 to 1440)']);
});

test('a planned block gets the skill lines last, in one order', async () => {
  const script = fenceStartingWith(await readFile(REFERENCE, 'utf8'), 'cat > <work>/readme-new\\.jq');
  const program = script.slice(0, script.indexOf('\nEOF\n') + 5);
  const planned = `${program}jq -j --slurpfile set <work>/set.json --slurpfile add <work>/add.json -f <work>/readme-new.jq <work>/readme.json`;
  const add = { 'skill.Close': 'close-it', 'skill.Planning': 'plan-it', 'model.switch': 'a/b#low' };
  const run = await runFence(
    planned,
    {},
    { 'set.json': '{}', 'add.json': JSON.stringify(add), 'readme.json': JSON.stringify({ readme: 'Text' }) },
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.match(run.out, /model\.switch: a\/b#low\nskill\.Planning: plan-it\nskill\.Close: close-it\n```/);
  assert.doesNotMatch(run.out, /nudgeMinutes/);
});

test('the states without a command are documented', async () => {
  const { all } = await onboarding();
  assert.ok(
    all.split('\n').some((line) => line.includes('stat -c') && line.includes('project-conductor-webhook')),
    'no stat -c of the secret file',
  );
  for (const phrase of ['project-conductor/keeper', 'project-conductor/webhook/origin', 'environment-id']) {
    assert.ok(all.includes(phrase), `the text does not hold ${phrase}`);
  }
  const reference = await readFile(REFERENCE, 'utf8');
  for (const heading of ['Model resolution', 'Discovery']) {
    assert.match(reference, new RegExp(`^#{2,3} ${heading}$`, 'm'), `onboarding-github.md has no heading ${heading}`);
  }
});

const SHIPPED = path.join(path.dirname(REFERENCE), 'decision-policy-rows.md');

/** Runs the policy comparison of onboarding on one policy; the printed lines. */
async function compare(policy: string): Promise<string[]> {
  const script = fenceStartingWith(await readFile(REFERENCE, 'utf8'), '# onboard:policy-rows');
  const fill = { '<skill>': path.dirname(path.dirname(REFERENCE)) };
  const run = await runFence(script, fill, { 'policy.md': policy });
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0, run.out);
  return run.out.split('\n').filter((line) => line !== '');
}

/** The policy of a repository: the preamble and the given rows, padded as a formatter pads them. */
async function policy(change: (rows: string) => string = (rows) => rows): Promise<string> {
  const doc = await readFile(SHIPPED, 'utf8');
  const preamble = /\n## Preamble\n([\s\S]*?)\n## Rows\n/.exec(doc)![1]!.replace(/^> /gm, '').trim();
  const rows = /\n## Rows\n([\s\S]*?)\n## Earlier wording\n/.exec(doc)![1]!.trim();
  return `# Decision policy\n\n${preamble}\n\n${change(rows).replaceAll(' | ', '    |    ')}\n| No row fits | Ask |\n`;
}

test('a policy that holds the preamble and the rows needs nothing', async () => {
  assert.deepEqual(await compare(await policy()), []);
});

test('a policy without conductor rows gets the preamble and ten rows', async () => {
  const out = await compare('# Decision policy\n\n| Situation | Action |\n| --- | --- |\n| No row fits | Ask |\n');
  assert.equal(out[0], 'missing preamble');
  assert.equal(out.filter((line) => line.startsWith('missing |In a conductor run:')).length, 10);
  assert.equal(out.length, 11);
});

test('a policy that lacks only the row on a merge that waits is shown that row alone', async () => {
  const out = await compare(
    await policy((rows) =>
      rows
        .split('\n')
        .filter((line) => !line.includes('would wait for the owner before its merge'))
        .join('\n'),
    ),
  );
  assert.equal(out.length, 1, out.join('\n'));
  assert.match(out[0]!, /^missing \|In a conductor run: the pull request would wait for the owner before its merge/);
});

test('the two earlier wordings are reworded, and nothing else', async () => {
  const doc = await readFile(SHIPPED, 'utf8');
  const earlier = doc
    .split('\n## Earlier wording\n')[1]!
    .split('\n')
    .filter((l) => l.startsWith('| In a'));
  const old = await policy((rows) => {
    const lines = rows.split('\n');
    const at = lines.findIndex((line) => line.includes('an owner point that'));
    lines.splice(at, 2, ...earlier);
    return lines.join('\n');
  });
  const out = await compare(old);
  assert.equal(out.length, 4, out.join('\n'));
  assert.match(out[0]!, /^reword \|In a conductor run: a breakdown's owner point/);
  assert.match(out[1]!, /^ {2}with \|In a conductor run: an owner point that/);
  assert.match(out[3]!, /a run line added to an open item/);
});

test('a row the owner changed is named beside the shipped one, not reworded', async () => {
  const out = await compare(await policy((rows) => rows.replace('after 5 fix attempts', 'after 3 fix attempts')));
  assert.equal(out.length, 2, out.join('\n'));
  assert.match(out[0]!, /^missing .*after 5 fix attempts/);
  assert.match(out[1]!, /^own .*after 3 fix attempts/);
});

test('onboarding writes no key and no run line', async () => {
  const { all } = await onboarding();
  assert.doesNotMatch(all, /keyless|issue keys|task key|keying|run-lines/i);
  const prose = all.replace(/^(`{3,})[\s\S]*?^\1$/gm, '');
  for (const p of paragraphs(prose).filter((text) => text.includes('<!-- run:'))) {
    assert.match(p, /propos/, `a run line outside the proposal of a skill:\n${p}`);
  }
  assert.doesNotMatch(all, /gh issue edit/);
});

test('the survey checks the conductor rows and lists what will start', async () => {
  const { steps, all } = await onboarding();
  assert.match(steps, /4\. \*\*The conductor's rows\*\*/);
  assert.match(all, /not set up for Superspec/);
  assert.match(all, /rows before "No row fits"/);
  const reference = await readFile(REFERENCE, 'utf8');
  for (const heading of ['Items that will start', 'Skills of the item runs', 'Claims of an earlier version']) {
    assert.ok(reference.includes(`\n### ${heading}\n`), `the report template has no list "${heading}"`);
  }
  assert.match(steps, /nothing is installed before the owner answers/);
});
