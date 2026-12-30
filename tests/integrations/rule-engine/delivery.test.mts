// Delivery, ledger and handler (design D4, D5): the skill, slash-prompt and command moments, the
// deny-once gate, the 9000-byte capped join, the per-context ledger and every fail-open path.
// The pure cases call decide directly; the handler cases call the built handler in process with one
// state folder per agent, as the runtime gives it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ASSETS } from '../../support/assets.mts';
import { tempRepo } from '../../support/temp.mts';
import { fakeClock, untilPending } from '../../support/clock.mts';
import { HANG_GUARD_MS, until, guardDeadlines } from '../../support/process.mts';
import { EXEMPT, GATE_SOURCE } from '../../support/head-review-gate.mts';
import { hasAnchor, shapeReports } from '../../support/regex-shape.mts';

const lib = (file: any) => import(pathToFileURL(join(ASSETS.ruleEngine, 'lib', file)).href);
const { decide, capped, CONTEXT_CAP, requiredRules, requiresDenial, PROOF_RESERVE_MS } = await lib('deliver.mjs');
const { promptSkill } = await lib('prompt.mjs');
const { maskCommand } = await lib('mask.mjs');
const { acquireLedgerLock, withLedger, readLedger, bump, COMPACTIONS_FILE, LOCK_FILE } = await lib('ledger.mjs');
const { loadRules, parseRule, ruleOptions, RULES_DIR } = await lib('rules.mjs');
const { sessionDir, SESSION_FILE } = await lib('session.mjs');
const { readTarget } = await import(pathToFileURL(join(ASSETS.conductorGuards, 'lib', 'selector.mjs')).href);
const { createRuntime } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'runtime.mjs')).href);
const { sessionStateDir } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'state.mjs')).href);
const { startWorker, terminateWorker } = await import(
  pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'supervisor.mjs')).href
);
const handlerMod = await import(pathToFileURL(join(ASSETS.ruleEngine, 'handler.mjs')).href);
const { createRuleEngineHandler } = handlerMod;
const h = handlerMod.default;

const cleanups: any = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

// A rule file: `---` frontmatter with a pointer, then a body.
const RULE = (frontmatter: any, body = 'Rule body.\n') => `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const ruleOf = (name: any, frontmatter: any, body: any) => parseRule(name, RULE(frontmatter, body));
const empty = () => ({ version: 1, generation: 0, entries: {}, reported: [] });
const clone = (value: any) => structuredClone(value);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Every rule the built plug-ins ship, as a loaded set passes them to the loader.
const SHIPPED_FOLDERS = ['hookedRules', 'commits', 'superspecGuards', 'conductorGuards'] as const;
const SHIPPED_TOOLS = ['hooked-rules', 'commits', 'superspec-guards', 'conductor-guards'];
const shippedFiles = () =>
  SHIPPED_FOLDERS.flatMap((key, index) => {
    const folder = join(ASSETS[key], 'rules');
    return readdirSync(folder)
      .filter((file) => file.endsWith('.md'))
      .map((file) => ({ file, path: join(folder, file), tool: SHIPPED_TOOLS[index]! }));
  });
const shippedFile = (name: string) => {
  const found = shippedFiles().find((entry) => entry.file === name);
  assert.ok(found, `${name} is shipped`);
  return found.path;
};
const shippedSet = () => ({
  shipped: shippedFiles().map(({ file, path, tool }) => ({
    name: file.slice(0, -'.md'.length),
    text: readFileSync(path, 'utf8'),
    path: `.agents/harness/${tool}/rules/${file}`,
  })),
  stops: ['conductor-phase-open', 'superspec-finalize-pending'],
});

// A rule this repository uses, its own or a shipped one it enables, loaded with its installed settings.
const repoRule = (name: string) => {
  const rule = loadRules(ROOT, installedOptions(ROOT)).rules.find((item: any) => item.name === name);
  assert.ok(rule, `${name} loads`);
  return rule;
};

// Fixture gate patterns for the engine tests below, in the rule file's double-backslash form and as
// the pattern source the ledger records; the shipped gates are anchored in the rule files.
const COMMIT_FILE = String.raw`\\bgit\\b[^;&|\\n]*?\\scommit\\b`;
const COMMIT = String.raw`\bgit\b[^;&|\n]*?\scommit\b`;
const PR_FILE = String.raw`\\bgh\\s+pr\\s+create\\b`;
const PR = String.raw`\bgh\s+pr\s+create\b`;
const BUILD_FILE = String.raw`\\bpnpm\\s+run\\s+build\\b`;
const BUILD = String.raw`\bpnpm\s+run\s+build\b`;
const INSTRUCTIONS_FILE = String.raw`\\bopenspec\\s+instructions\\b`;
const PUSH_FILE = String.raw`\\bgit\\s+push\\b`;
// The proof-gated push rule of the requires cases (design D2): an anchored gate, one proof and a
// simple exemption.
const REQUIRES_PUSH_FILE = String.raw`^\\s*git(?:\\s+(?:-[Cc]\\s+[^-\\s]\\S*|--?\\w[\\w-]*(?:=\\S+)?))*\\s+push\\b`;
// The repository push rule's patterns (design D7), as sources; the timing test embeds them safely.
const REPO_PUSH_GATE = String.raw`^\s*(?:\(\s*)?(?:(?:[A-Za-z_]\w*=\S*|env|command|sudo|time|nohup|exec|nice(?:\s+-n\s*[^-\s]\S*|\s+-\d+)?|then|do|else|\{|!|timeout\s+\S+)\s+)*(?:\S*/)?git(?:\s+(?:-[Cc]\s+(?:"[^"]*"|'[^']*'|[^-\s"']\S*)|--(?:git-dir|work-tree|namespace)\s+[^-\s]\S*|--?\w[\w-]*(?:=\S+)?))*\s+push\b`;
const REPO_PUSH_EXEMPT = String.raw`^(?:(?!\bpush\b).)*\bpush\b.*\s(?:--dry-run|-n)(?:\s|=|$)`;
const pushRule = (body = 'Push rule.') =>
  ruleOf('p.md', `gates: ["${REQUIRES_PUSH_FILE}"]\nrequires: ["verify-pass"]\nexempt: ["--dry-run"]`, body);
const proofFailed = 'verify-pass: the content changed since the last pass';
const failingProofs = (text = proofFailed) => new Map([['verify-pass', text]]);

async function repo(files = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  guardDeadlines(r.dir);
  return r;
}

const stateDirOf = (r: any, agent = 'main') => join(r.dir, '.state', agent);
const ledgerPath = (r: any, agent = 'main') => join(stateDirOf(r, agent), 'ledger.json');
const lockPath = (r: any, agent = 'main') => join(stateDirOf(r, agent), 'ledger.lock');
const storedLedger = (r: any, agent = 'main') => JSON.parse(readFileSync(ledgerPath(r, agent), 'utf8'));

// A lock file held by a live dispatch under another token, as the runtime leaves it while a
// concurrent event runs.
function holdLock(r: any, agent = 'main') {
  const path = lockPath(r, agent);
  writeFileSync(path, JSON.stringify({ token: 'held', pid: process.pid, at: Date.now() }));
  return path;
}

// The session file's folder, as the handler computes it: the Git-common session directory shared by
// the session's agent contexts.
const sessionDirOf = (r: any) => sessionDir({ repoRoot: r.dir, host: 'claude-code', sessionId: 's1' });

// Seed a lock file with a complete owner record, as acquisition publishes it.
function lockFile(token: any, pid = process.pid, at = Date.now()) {
  return JSON.stringify({ token, pid, at });
}

interface ContextOptions {
  agentId?: string;
  stateDir?: string;
  deadline?: number;
  signal?: AbortSignal;
  config?: Record<string, any>;
  proof?: (name: string) => Promise<string | null>;
  failClosed?: (text: string) => void;
  lock?: { acquire(dir: string): Promise<{ release(): Promise<void> } | null> };
}

function context(
  r: any,
  {
    agentId = 'main',
    stateDir,
    deadline = Date.now() + HANG_GUARD_MS,
    signal,
    config = {},
    proof = async () => null,
    failClosed = () => {},
    lock,
  }: ContextOptions = {},
) {
  return {
    repoRoot: r.dir,
    host: 'claude-code',
    sessionId: 's1',
    agentId,
    deadline,
    signal: signal ?? new AbortController().signal,
    stateDir: stateDir ?? stateDirOf(r, agentId),
    config,
    proof,
    failClosed,
    lock,
    trace: () => {},
  };
}

const call = (handler: any, r: any, event: any, opts: any = {}) =>
  handler.handle(structuredClone(event), context(r, opts));

const skill = (name: any, extra = {}) => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Skill', kind: 'skill', input: {} },
  skill: name,
  skillVia: 'call',
  ok: true,
  ...extra,
});
const read = (name: any) => ({
  type: 'tool.after',
  host: 'opencode',
  tool: { name: 'read', kind: 'read', input: {} },
  skill: name,
  skillVia: 'read',
  ok: true,
});
const shellBefore = (command: any) => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
});
const shellAfter = (command: any, ok = true) => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
  ok,
});
const prompt = (text: any) => ({ type: 'prompt', host: 'opencode', prompt: text });
const compact = () => ({ type: 'compact', host: 'claude-code' });
const sessionStart = (afterCompact = false) => ({ type: 'session.start', host: 'claude-code', afterCompact });

// ---- promptSkill --------------------------------------------------------------------------------

test('promptSkill takes only a leading /<name> word', () => {
  assert.equal(promptSkill('  /x\nmore'), 'x');
  assert.equal(promptSkill('/'), null);
  assert.equal(promptSkill('a /x'), null);
  assert.equal(promptSkill('/openspec-apply-change add-x'), 'openspec-apply-change');
  assert.equal(promptSkill(''), null);
});

// ---- moments ------------------------------------------------------------------------------------

test('a skill call delivers its rule text once and records the trigger', () => {
  const rule = ruleOf('apply.md', 'skills: ["openspec-apply-change"]', 'Apply the change.\n\n');
  const before = empty();
  const snapshot = clone(before);
  const first = decide([rule], before, skill('openspec-apply-change'));
  assert.deepEqual(first.result, { context: 'Apply the change.' });
  assert.deepEqual(first.ledger.entries['apply.md'], {
    sha256: rule.sha256,
    generation: 0,
    state: 'delivered',
    patterns: [],
    triggers: ['skill:openspec-apply-change'],
  });
  assert.deepEqual(before, snapshot, 'decide does not mutate its ledger argument');
  const second = decide([rule], first.ledger, skill('openspec-apply-change'));
  assert.equal(second.result, null);
  assert.deepEqual(second.ledger.entries, first.ledger.entries);
});

test('a slash prompt is a skill moment and a mention is not', () => {
  const rule = ruleOf('apply.md', 'skills: ["openspec-apply-change"]', 'Apply the change.\n');
  const out = decide([rule], empty(), prompt('/openspec-apply-change add-x'));
  assert.deepEqual(out.result, { context: 'Apply the change.' });
  assert.deepEqual(out.ledger.entries['apply.md'].triggers, ['skill:openspec-apply-change']);
  assert.equal(decide([rule], empty(), prompt('please run /openspec-apply-change')).result, null);
});

test('a SKILL.md read matches a namespaced skill by its last part; a Skill call does not', () => {
  const rule = ruleOf('brain.md', 'skills: ["superpowers:brainstorming"]', 'Brainstorm first.\n');
  const readOut = decide([rule], empty(), read('brainstorming'));
  assert.deepEqual(readOut.result, { context: 'Brainstorm first.' });
  assert.deepEqual(readOut.ledger.entries['brain.md'].triggers, ['skill:brainstorming']);
  assert.equal(decide([rule], empty(), skill('brainstorming')).result, null);
});

test('a SKILL.md read matches a skill listed by its exact name', () => {
  const rule = ruleOf('apply.md', 'skills: ["openspec-apply-change"]', 'Apply the change.\n');
  const out = decide([rule], empty(), read('openspec-apply-change'));
  assert.deepEqual(out.result, { context: 'Apply the change.' });
  assert.deepEqual(out.ledger.entries['apply.md'].triggers, ['skill:openspec-apply-change']);
});

test('a successful matching command delivers with a command trigger; a failed one does not', () => {
  const rule = ruleOf('build.md', `commands: ["${BUILD_FILE}"]`, 'Run the build.\n');
  const out = decide([rule], empty(), shellAfter('pnpm run build'));
  assert.deepEqual(out.result, { context: 'Run the build.' });
  assert.deepEqual(out.ledger.entries['build.md'].triggers, [`command:${BUILD}`]);
  const failed = decide([rule], empty(), shellAfter('pnpm run build', false));
  assert.equal(failed.result, null);
  assert.deepEqual(failed.ledger.entries, {});
});

// ---- once per context ---------------------------------------------------------------------------

test('a rule delivers again for a new trigger and never for a kept one', () => {
  const rule = ruleOf('both.md', ['skills: ["s"]', `commands: ["${BUILD_FILE}"]`].join('\n'), 'Both.\n');
  const first = decide([rule], empty(), skill('s'));
  assert.deepEqual(first.result, { context: 'Both.' });
  const second = decide([rule], first.ledger, shellAfter('pnpm run build'));
  assert.deepEqual(second.result, { context: 'Both.' });
  assert.deepEqual(second.ledger.entries['both.md'].triggers, [`command:${BUILD}`, 'skill:s'].sort());
  const third = decide([rule], second.ledger, skill('s'));
  assert.equal(third.result, null);
  assert.deepEqual(third.ledger.entries, second.ledger.entries);
  const deliveries = [first, second, third].filter((out) => out.result?.context).length;
  assert.equal(deliveries, 2, 'skill, command and the same skill give exactly two deliveries');
});

// ---- re-delivery --------------------------------------------------------------------------------

test('a new generation or an edited rule delivers again', () => {
  const first = ruleOf('a.md', 'skills: ["s"]', 'First text.\n');
  const delivered = decide([first], empty(), skill('s')).ledger;
  const bumped = { ...delivered, generation: 1 };
  assert.deepEqual(decide([first], bumped, skill('s')).result, { context: 'First text.' });
  const edited = ruleOf('a.md', 'skills: ["s"]', 'Second text.\n');
  assert.deepEqual(decide([edited], delivered, skill('s')).result, { context: 'Second text.' });
});

test('a ledger entry of a removed rule is ignored', () => {
  const gone = ruleOf('gone.md', 'skills: ["gone"]', 'Gone.\n');
  const kept = ruleOf('kept.md', 'skills: ["s"]', 'Kept.\n');
  const ledger = decide([gone], empty(), skill('gone')).ledger;
  const out = decide([kept], ledger, skill('s'));
  assert.deepEqual(out.result, { context: 'Kept.' });
  assert.ok(out.ledger.entries['gone.md'], 'the removed rule entry is left alone');
});

test('re-adding a rule: the same sha256 stays delivered, a new one delivers again', () => {
  const first = ruleOf('a.md', 'skills: ["s"]', 'First.\n');
  const ledger = decide([first], empty(), skill('s')).ledger;
  const again = ruleOf('a.md', 'skills: ["s"]', 'First.\n');
  assert.equal(again.sha256, first.sha256);
  assert.equal(decide([again], ledger, skill('s')).result, null);
  const changed = ruleOf('a.md', 'skills: ["s"]', 'Changed.\n');
  assert.deepEqual(decide([changed], ledger, skill('s')).result, { context: 'Changed.' });
});

// ---- gates --------------------------------------------------------------------------------------

test('a gated commit is denied once and the retry passes as delivered', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const first = decide([rule], empty(), shellBefore('git commit -m "x"'));
  assert.deepEqual(first.result, { deny: 'Commit types.' });
  assert.deepEqual(first.ledger.entries['commit.md'], {
    sha256: rule.sha256,
    generation: 0,
    state: 'pending',
    patterns: [COMMIT],
    triggers: [],
  });
  const second = decide([rule], first.ledger, shellBefore('git commit -m "y"'));
  assert.equal(second.result, null);
  assert.deepEqual(second.ledger.entries['commit.md'], {
    sha256: rule.sha256,
    generation: 0,
    state: 'delivered',
    patterns: [COMMIT],
    triggers: [],
  });
});

test('a pending gate with other patterns denies again with the union', () => {
  const rule = ruleOf('both.md', `gates: ["${COMMIT_FILE}", "${PR_FILE}"]`, 'Commit or PR.\n');
  const first = decide([rule], empty(), shellBefore('git commit -m "x"'));
  assert.deepEqual(first.result, { deny: 'Commit or PR.' });
  const other = decide([rule], first.ledger, shellBefore('gh pr create --fill'));
  assert.deepEqual(other.result, { deny: 'Commit or PR.' });
  assert.deepEqual(other.ledger.entries['both.md'].patterns, [COMMIT, PR].sort());
  assert.equal(other.ledger.entries['both.md'].state, 'pending');
});

test('a rule delivered at its skill does not deny its gate', () => {
  const rule = ruleOf('both.md', ['skills: ["s"]', `gates: ["${COMMIT_FILE}"]`].join('\n'), 'Both.\n');
  const delivered = decide([rule], empty(), skill('s'));
  assert.deepEqual(delivered.result, { context: 'Both.' });
  assert.equal(decide([rule], delivered.ledger, shellBefore('git commit -m "x"')).result, null);
});

test('a tool.before that is not a shell call checks no gate', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const event = { ...shellBefore('git commit -m "x"'), tool: { name: 'Edit', kind: 'edit', input: {} } };
  const out = decide([rule], empty(), event);
  assert.equal(out.result, null);
  assert.deepEqual(out.ledger.entries, {});
});

test('a gate denial, its confirmation, then a moment keep one entry with both records', () => {
  const rule = ruleOf(
    'commit.md',
    [`commands: ["${COMMIT_FILE}"]`, `gates: ["${COMMIT_FILE}"]`].join('\n'),
    'Commit types.\n',
  );
  const denied = decide([rule], empty(), shellBefore('git commit -m "x"'));
  assert.deepEqual(denied.result, { deny: 'Commit types.' });
  const passed = decide([rule], denied.ledger, shellBefore('git commit -m "x"'));
  assert.equal(passed.result, null);
  const delivered = decide([rule], passed.ledger, shellAfter('git commit -m "x"'));
  assert.deepEqual(delivered.result, { context: 'Commit types.' });
  assert.deepEqual(delivered.ledger.entries['commit.md'], {
    sha256: rule.sha256,
    generation: 0,
    state: 'delivered',
    patterns: [COMMIT],
    triggers: [`command:${COMMIT}`],
  });
});

// ---- joined and capped texts --------------------------------------------------------------------

test('capped keeps each rule whole, in name order', () => {
  const b = ruleOf('b.md', 'skills: ["s"]', 'B\n');
  const a = ruleOf('a.md', 'skills: ["s"]', 'A\n');
  const { included, text } = capped([
    [b, 'B'],
    [a, 'A'],
  ]);
  assert.deepEqual(
    included.map((r: any) => r.name),
    ['a.md', 'b.md'],
  );
  assert.equal(text, 'A\n\nB');
});

test('three matched rules of 4000 bytes deliver two in name order and record two', () => {
  const body = (char: any) => char.repeat(4000);
  const rules = ['c', 'a', 'b'].map((char) => ruleOf(`${char}.md`, 'skills: ["s"]', body(char)));
  const out = decide(rules, empty(), skill('s'));
  assert.equal(CONTEXT_CAP, 9000);
  assert.equal(out.result.context, `${body('a')}\n\n${body('b')}`);
  assert.deepEqual(Object.keys(out.ledger.entries).sort(), ['a.md', 'b.md']);
});

test('the deny text uses the same 9000-byte cap', () => {
  const body = (char: any) => char.repeat(4000);
  const rules = ['c', 'a', 'b'].map((char) => ruleOf(`${char}.md`, `gates: ["${COMMIT_FILE}"]`, body(char)));
  const out = decide(rules, empty(), shellBefore('git commit -m "x"'));
  assert.equal(out.result.deny, `${body('a')}\n\n${body('b')}`);
  assert.deepEqual(Object.keys(out.ledger.entries).sort(), ['a.md', 'b.md']);
});

// ---- requires and exempt ------------------------------------------------------------------------

test('the proof reserve is 1500 ms of the handler deadline', () => {
  assert.equal(PROOF_RESERVE_MS, 1500);
});

test('requires rule passes when the proof holds', () => {
  const ledger = empty();
  const out = decide([pushRule()], ledger, shellBefore('git push'), new Map([['verify-pass', null]]));
  assert.equal(out.result, null);
  assert.equal(out.ledger, ledger, 'nothing is recorded for a rule whose proofs hold');
});

test('requires rule denies with failures and repeats', () => {
  const rule = pushRule();
  const proofs = failingProofs();
  const first = decide([rule], empty(), shellBefore('git push'), proofs);
  assert.deepEqual(first.result, { deny: `Push rule.\n\n${proofFailed}` });
  assert.equal(first.ledger.entries['p.md'].state, 'delivered');
  const second = decide([rule], first.ledger, shellBefore('git push'), proofs);
  assert.deepEqual(second.result, { deny: `Push rule.\n\n${proofFailed}` });
  assert.equal(second.ledger.entries['p.md'].state, 'delivered');
});

test('exempt applies per segment', () => {
  const rule = pushRule();
  assert.deepEqual(requiredRules([rule], 'git push --dry-run'), []);
  assert.deepEqual(
    requiredRules([rule], 'git push --dry-run && git push').map((item: any) => item.name),
    ['p.md'],
  );
});

test('mixed deny-once and requires rules', () => {
  const commit = ruleOf('a-commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const out = decide([pushRule(), commit], empty(), shellBefore('git commit -m x && git push'), failingProofs());
  assert.deepEqual(out.result, { deny: `Commit types.\n\nPush rule.\n\n${proofFailed}` });
  assert.equal(out.ledger.entries['a-commit.md'].state, 'pending');
  assert.equal(out.ledger.entries['p.md'].state, 'delivered');
});

test('empty proof text fails', () => {
  const out = decide([pushRule()], empty(), shellBefore('git push'), failingProofs(''));
  assert.deepEqual(out.result, { deny: 'Push rule.\n\nverify-pass: proof failed' });
});

test('missing proof entry fails', () => {
  const out = decide([pushRule()], empty(), shellBefore('git push'));
  assert.deepEqual(out.result, { deny: 'Push rule.\n\nverify-pass: proof was not resolved' });
});

test('requires denial is truncated, never dropped', () => {
  const body = 'x'.repeat(4096);
  const failure = 'é'.repeat(3000); // 6000 bytes, so the fixed cut falls inside the failure text
  const rule = ruleOf('p.md', `gates: ["${REQUIRES_PUSH_FILE}"]\nrequires: ["verify-pass"]`, body);
  const proofs = failingProofs(failure);
  const out = decide([rule], empty(), shellBefore('git push'), proofs);
  const deny = out.result.deny;
  assert.ok(Buffer.byteLength(deny, 'utf8') <= CONTEXT_CAP, `${Buffer.byteLength(deny, 'utf8')} bytes`);
  assert.ok(deny.endsWith('…'));
  assert.ok(!deny.includes('\uFFFD'), 'the cut lands on a UTF-8 boundary');
  assert.equal(requiresDenial(requiredRules([rule], 'git push'), proofs), deny);
});

// ---- the regex speed checks without timing (design D2, task 5.5) --------------------------------

// V8's backtrack budget for the counter. Design D2 starts at 300 000; the rewritten
// `search-first.md` gate counts about 450 000 backtracks on `';a'.repeat(30000)` (one bounded
// prefix try at each of the 30 000 separators), the highest of every pattern and input here, so K
// is more than twice the measured maximum. It stays far below the control's ~2^30 backtracks, so a
// pattern whose work is exponential in the input cannot hide under it.
const COUNTER_K = 1_000_000;
// The one line V8 prints when one execution exceeds the budget and it falls back to the linear
// engine; the trace prints compile and execution lines too, and only this prefix counts.
const COUNTER_FALLBACK = 'Experimental execution (oneshot) of regexp';

// The one pattern the counter does not run (design D2), pinned by its exact literal source so that
// editing `REPO_PUSH_EXEMPT` cannot re-pin a new source silently: the guard below looks for the
// literal in the rule files only. The tempered token stops the loop at the first `push`, which
// keeps it linear on the backtracking engine. Every lookahead-free form found
// (`^.*\bpush\b.*…`, `^.*?\bpush\b.*…`) retries each later `push` on failure and is quadratic on the
// many-pushes input. An edit to this exact source fails the test until it is reviewed again.
const PINNED_PUSH_EXEMPT = String.raw`^(?:(?!\bpush\b).)*\bpush\b.*\s(?:--dry-run|-n)(?:\s|=|$)`;
const PINNED = new Map([
  [PINNED_PUSH_EXEMPT, 'tempered token stops at the first push; every lookahead-free form is quadratic on many pushes'],
]);

// Design D2's adversarial inputs: those the old timing tests used, then the ones the rewrite's
// separator classes must keep linear. Every pattern returns false on each of them except the
// many-pushes input, where the push-gating sources match.
const MANY_PUSHES = `git push${' push'.repeat(80000)}`;
const COUNTER_INPUTS: readonly string[] = [
  ';a'.repeat(30000),
  ';a='.repeat(20000),
  '('.repeat(60000),
  `git ${'-c a=b '.repeat(26)}status`,
  `git ${'-c x=" '.repeat(26)}status`,
  `git ${"-c x=' ".repeat(26)}status`,
  `gh pr ${'-R x '.repeat(26)}`,
  `gh ${'-R x '.repeat(26)}`,
  `git ${Array(26).fill('--git-dir=a').join(' ')} status`,
  `git ${Array(26).fill('--git-dir --git-dir').join(' ')} status`,
  `git ${Array(26).fill('-C -C').join(' ')} status`,
  `${' '.repeat(60000)}x`,
  MANY_PUSHES,
  '\n'.repeat(20000),
  '\n '.repeat(20000),
  'env\n'.repeat(5000),
  ' timeout ;env'.repeat(5000),
  ';git -C x'.repeat(4000),
  ';git -a=x'.repeat(4000),
  ';gh -R x'.repeat(4000),
  ';gh pr -R x'.repeat(4000),
  '`git -C `'.repeat(8000),
  '`A=`'.repeat(8000),
  // A value that could read one `$(…)` two ways doubles its work with each repeat.
  '$(a)'.repeat(40),
  `A=${'$(a)'.repeat(40)} x`,
  `git -C ${'$(a)'.repeat(40)} x`,
  `timeout ${'$(a)'.repeat(40)} x`,
  `nice -n ${'$(a)'.repeat(40)} x`,
  `git --git-dir=${'$(a)'.repeat(40)} x`,
  `${'$(a)'.repeat(40)}/x`,
  `${'A=$(x B=) '.repeat(30)}x`,
];

const RULES_FOLDER = join(ROOT, RULES_DIR);
const REMINDER_TEMPLATE = join(
  ROOT,
  'modules',
  'onboarding',
  'skills',
  'superspec-setup',
  'references',
  'superspec-reminder.md',
);
const HEAD_REVIEW_EXAMPLE = join(
  ROOT,
  'modules',
  'execution',
  'skills',
  'agent-harness-conductor-guards',
  'references',
  'head-review.md',
);
const RULE_ENGINE_GUIDE = join(ROOT, 'modules', 'rule-engine', 'skills', 'agent-harness-rule-engine', 'SKILL.md');

interface PatternSource {
  label: string;
  source: string;
  /** A gate or command starts at a command position and gets the shape check. */
  gateOrCommand: boolean;
}

interface PatternLists {
  gates: string[];
  commands: string[];
  exempt: string[];
}

const LIST_KEYS = ['gates', 'commands', 'exempt'] as const;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The lines between the first two `---` lines: a rule file's or fenced example's frontmatter. */
function frontmatterLines(text: string, label: string): string[] {
  const lines = text.split('\n');
  const start = lines.indexOf('---');
  const end = start === -1 ? -1 : lines.indexOf('---', start + 1);
  assert.ok(end !== -1, `${label}: has a frontmatter block`);
  return lines.slice(start + 1, end);
}

/** One `key: [...]` frontmatter line, as the JSON array the handler's own grammar accepts. */
function parseList(line: string, key: string, label: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(line.slice(key.length + 2));
  } catch (error) {
    assert.fail(`${label}: ${key} does not parse: ${errorText(error)}`);
  }
  assert.ok(
    Array.isArray(value) && value.every((item) => typeof item === 'string'),
    `${label}: ${key} is a JSON string array`,
  );
  return value as string[];
}

function listLine(fm: string[], key: string, label: string): string[] {
  const line = fm.find((item) => item.startsWith(`${key}: `));
  return line === undefined ? [] : parseList(line, key, label);
}

function patternLists(text: string, label: string): PatternLists {
  const fm = frontmatterLines(text, label);
  return {
    gates: listLine(fm, 'gates', label),
    commands: listLine(fm, 'commands', label),
    exempt: listLine(fm, 'exempt', label),
  };
}

function patternsOf(
  label: string,
  lists: PatternLists,
  keys: readonly (typeof LIST_KEYS)[number][] = LIST_KEYS,
): PatternSource[] {
  return keys.flatMap((key) =>
    lists[key].map((source, index) => ({
      label: `${label} ${key}[${index}]`,
      source,
      gateOrCommand: key !== 'exempt',
    })),
  );
}

/** Every code fence's body, without its fence markers. */
function fencedBlocks(text: string): string[] {
  const blocks: string[] = [];
  let fence: string | null = null;
  let body: string[] = [];
  for (const line of text.split('\n')) {
    if (fence === null) {
      const match = /^(`{3,}|~{3,})/.exec(line);
      if (match) {
        fence = match[1] as string;
        body = [];
      }
      continue;
    }
    if (line.trim() === fence) {
      blocks.push(body.join('\n'));
      fence = null;
      continue;
    }
    body.push(line);
  }
  return blocks;
}

/** Every `gates:` or `commands:` line inside a code fence of the rule-engine guide. */
function skillExamplePatterns(blocks: string[]): PatternSource[] {
  const found: PatternSource[] = [];
  for (const block of blocks) {
    for (const line of block.split('\n')) {
      for (const key of ['gates', 'commands'] as const) {
        if (!line.startsWith(`${key}: `)) continue;
        const label = `the rule-engine guide ${key} line`;
        found.push(
          ...parseList(line, key, label).map((source, index) => ({
            label: `${label}[${index}]`,
            source,
            gateOrCommand: true,
          })),
        );
      }
    }
  }
  return found;
}

/** The guide's command-position prefix, in source form: its fence writes a rule file's doubled backslashes. */
function guidePrefix(): string {
  const fence = fencedBlocks(readFileSync(RULE_ENGINE_GUIDE, 'utf8')).find((block) =>
    block.trim().startsWith('(?:^|['),
  );
  assert.ok(fence !== undefined, 'the guide shows its command-position prefix');
  return fence.trim().replaceAll('\\\\', '\\');
}

function ruleFilePatterns(): PatternSource[] {
  const own = readdirSync(RULES_FOLDER)
    .filter((file) => file.endsWith('.md'))
    .map((file) => ({ label: `.agents/hooked-rules/${file}`, path: join(RULES_FOLDER, file) }));
  const shipped = shippedFiles().map(({ file, path }) => ({ label: `shipped rules/${file}`, path }));
  return [...own, ...shipped]
    .sort((a, b) => a.label.localeCompare(b.label))
    .flatMap(({ label, path }) => patternsOf(label, patternLists(readFileSync(path, 'utf8'), label)));
}

function copyPatterns(): PatternSource[] {
  const copies: [string, string][] = [
    [REMINDER_TEMPLATE, 'the superspec reminder template'],
    [HEAD_REVIEW_EXAMPLE, 'the head-review rule example'],
  ];
  return copies.flatMap(([path, label]) => patternsOf(label, patternLists(readFileSync(path, 'utf8'), label)));
}

function constantPatterns(): PatternSource[] {
  return [
    { label: 'GATE_SOURCE', source: GATE_SOURCE, gateOrCommand: true },
    ...EXEMPT.map((source, index) => ({ label: `EXEMPT[${index}]`, source, gateOrCommand: false })),
    { label: 'REPO_PUSH_GATE', source: REPO_PUSH_GATE, gateOrCommand: true },
    { label: 'REPO_PUSH_EXEMPT', source: REPO_PUSH_EXEMPT, gateOrCommand: false },
  ];
}

/** Every gate, command and exempt pattern of the rule files, their copies and the test constants. */
function shippedPatterns(): PatternSource[] {
  return [
    ...ruleFilePatterns(),
    ...copyPatterns(),
    ...skillExamplePatterns(fencedBlocks(readFileSync(RULE_ENGINE_GUIDE, 'utf8'))),
    ...constantPatterns(),
  ];
}

/** Runs the child once and returns its output lines, in order. */
function counterRun(patterns: string[], inputs: readonly string[]): string[] {
  const child = spawnSync(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      '--enable-experimental-regexp-engine',
      '--enable-experimental-regexp-engine-on-excessive-backtracks',
      `--regexp-backtracks-before-fallback=${COUNTER_K}`,
      '--trace-experimental-regexp-engine',
      join(dirname(fileURLToPath(import.meta.url)), 'regex-counter-child.mts'),
    ],
    { input: JSON.stringify({ patterns, inputs }), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(child.status, 0, `the counter child exits 0: ${child.stderr}`);
  return (child.stdout ?? '').split('\n').filter((line) => line !== '');
}

function inputLabel(index: number): string {
  const input = COUNTER_INPUTS[index] ?? '';
  return `input ${index} (${JSON.stringify(input.slice(0, 24))}, ${input.length} characters)`;
}

function describeMarker(marker: [number, number] | undefined, patterns: PatternSource[]): string {
  if (marker === undefined) return 'an input before the first marker';
  const [patternIndex, inputIndex] = marker;
  return `${patterns[patternIndex]?.label ?? `pattern ${patternIndex}`} on ${inputLabel(inputIndex)}`;
}

/** The counter's results, failing the test on a fallback or a rejected compile. */
function counterResults(lines: string[], patterns: PatternSource[]): (boolean | undefined)[][] {
  const results: (boolean | undefined)[][] = patterns.map(() => COUNTER_INPUTS.map(() => undefined));
  let marker: [number, number] | undefined;
  for (const line of lines) {
    if (line.startsWith(COUNTER_FALLBACK)) assert.fail(`the counter fell back for ${describeMarker(marker, patterns)}`);
    const reject = /^REJECT (\d+) (.*)$/.exec(line);
    if (reject) {
      const label = patterns[Number(reject[1])]?.label ?? `pattern ${reject[1]}`;
      assert.fail(`${label} does not compile under the linear engine: ${reject[2]}`);
    }
    const mark = /^MARK (\d+) (\d+)$/.exec(line);
    if (mark) marker = [Number(mark[1]), Number(mark[2])];
    const result = /^RESULT (\d+) (\d+) (true|false)$/.exec(line);
    if (result) results[Number(result[1])]![Number(result[2])] = result[3] === 'true';
  }
  return results;
}

/** The sources that match the many-pushes input: the push gate and the reminder's git push command. */
function pushGatingSources(): Set<string> {
  const push = patternLists(readFileSync(shippedFile('push-verified.md'), 'utf8'), 'push-verified.md');
  const reminder = patternLists(
    readFileSync(join(RULES_FOLDER, 'superspec-reminder.md'), 'utf8'),
    'superspec-reminder.md',
  );
  const template = patternLists(readFileSync(REMINDER_TEMPLATE, 'utf8'), 'the superspec reminder template');
  const sources = [push.gates[0], reminder.commands[0], template.commands[0]];
  for (const source of sources) assert.ok(source !== undefined, 'the push patterns exist');
  return new Set(sources as string[]);
}

/** The two command-position anchors this repository's gates and commands use, one per anchor class. */
function isAnchored(source: string): boolean {
  return source.startsWith('(?:^|[') || source.startsWith('(?:(?:^|[');
}

test('backtrack counter finds no fallback', () => {
  assert.equal(PINNED.size, 1, 'only the tempered push exempt is pinned');
  const shipped = ruleFilePatterns();
  for (const [source, reason] of PINNED) {
    assert.ok(
      shipped.some((pattern) => pattern.source === source),
      `PINNED names an exempt shipped in .agents/hooked-rules: ${reason}`,
    );
  }
  const counted = shippedPatterns().filter((pattern) => !PINNED.has(pattern.source));
  const results = counterResults(
    counterRun(
      counted.map((pattern) => pattern.source),
      COUNTER_INPUTS,
    ),
    counted,
  );
  const pushSources = pushGatingSources();
  counted.forEach((pattern, patternIndex) => {
    COUNTER_INPUTS.forEach((input, inputIndex) => {
      const expected = pushSources.has(pattern.source) && input === MANY_PUSHES;
      assert.equal(results[patternIndex]?.[inputIndex], expected, `${pattern.label} on ${inputLabel(inputIndex)}`);
    });
  });
  // The pinned exempt is not counted, so its result stays checked here, as before: no dry-run
  // option is present on the many pushes, so it does not exempt the command and the rule applies.
  assert.deepEqual(
    requiredRules([repoRule('push-verified.md')], MANY_PUSHES).map((item: any) => item.name),
    ['push-verified.md'],
  );
});

test('the counter control falls back', () => {
  const lines = counterRun(['^(a+)+$'], [`${'a'.repeat(30)}b`]);
  const mark = lines.indexOf('MARK 0 0');
  const fallback = lines.findIndex((line) => line.startsWith(COUNTER_FALLBACK));
  assert.ok(mark !== -1, 'the control prints its marker');
  assert.ok(fallback !== -1, 'V8 prints the fallback line for the control');
  assert.ok(fallback > mark, "the fallback follows the control's marker");
  assert.ok(lines.includes('RESULT 0 0 false'), 'the control does not match');
});

test('shipped anchored patterns pass the shape check', () => {
  const push = patternLists(readFileSync(shippedFile('push-verified.md'), 'utf8'), 'push-verified.md');
  const pushGate = push.gates[0];
  assert.ok(pushGate !== undefined, 'the push rule has a gate');
  for (const pattern of shippedPatterns().filter((item) => item.gateOrCommand)) {
    if (!isAnchored(pattern.source)) {
      assert.ok(
        pattern.source === pushGate && pattern.source.startsWith('^'),
        `${pattern.label} starts at a command position`,
      );
      continue;
    }
    assert.ok(hasAnchor(pattern.source), `${pattern.label} has the anchor the shape check reads`);
    assert.deepEqual(shapeReports(pattern.source), [], `${pattern.label} crosses no separator`);
  }
  const prefix = guidePrefix();
  assert.ok(isAnchored(prefix), 'the guide prefix starts at a command position');
  assert.ok(hasAnchor(prefix), 'the guide prefix has the anchor the shape check reads');
  assert.deepEqual(shapeReports(prefix), [], 'the guide prefix crosses no separator');
});

test('copies stay identical', () => {
  const headReview = patternLists(readFileSync(shippedFile('head-review-ready.md'), 'utf8'), 'head-review-ready.md');
  const example = patternLists(readFileSync(HEAD_REVIEW_EXAMPLE, 'utf8'), 'the head-review rule example');
  assert.deepEqual(example.gates, headReview.gates, 'the head-review example gate matches its rule file');
  assert.deepEqual(example.exempt, headReview.exempt, 'the head-review example exempts match their rule file');
  assert.equal(GATE_SOURCE, headReview.gates[0], 'GATE_SOURCE matches the head-review rule gate');
  assert.deepEqual(EXEMPT, headReview.exempt, 'EXEMPT matches the head-review rule exempts');
  const push = patternLists(readFileSync(shippedFile('push-verified.md'), 'utf8'), 'push-verified.md');
  assert.equal(REPO_PUSH_GATE, push.gates[0], 'REPO_PUSH_GATE matches the push rule gate');
  assert.equal(REPO_PUSH_EXEMPT, push.exempt[0], 'REPO_PUSH_EXEMPT matches the push rule exempt');
  assert.equal(
    readFileSync(REMINDER_TEMPLATE, 'utf8'),
    readFileSync(join(RULES_FOLDER, 'superspec-reminder.md'), 'utf8'),
    'the reminder template matches its rule file',
  );
  const prefix = guidePrefix();
  const examples = skillExamplePatterns(fencedBlocks(readFileSync(RULE_ENGINE_GUIDE, 'utf8')));
  assert.ok(examples.length > 0, 'the guide has example rules');
  for (const exampleSource of examples) {
    assert.equal(
      exampleSource.source.slice(0, prefix.length),
      prefix,
      `${exampleSource.label} starts with the guide prefix`,
    );
  }
});

// ---- the rewritten patterns (design D2) --------------------------------------------------------

interface PatternRow {
  command: string;
  /** Whether the pattern matches after the rewrite. */
  matches: boolean;
  /** A row design D2 says the rewrite changes: the only rows allowed to differ between sources. */
  changes?: true;
}

interface PatternTable {
  kind: 'gate' | 'command' | 'requires';
  rows: PatternRow[];
}

// Every command design D2 and the hooked-rules-delivery delta spec name for the 9 rewritten
// patterns (tasks 5.2 to 5.4). `requires` gates run per segment, as `requiredRules` splits them;
// every other gate and command runs on the whole masked command.
const PATTERN_TABLES: Record<string, PatternTable> = {
  'commit-types.md': {
    kind: 'gate',
    rows: [
      { command: 'pnpm run check && git commit -m "fix: x"', matches: true },
      { command: 'if git commit -m "fix: x"; then :; fi', matches: true },
      { command: 'git -c user.name="A B" commit -m "fix: x"', matches: true },
      { command: 'git -C sub commit -m "fix: x"', matches: true },
      // Masked: the substitution survives, the quoted text around it does not.
      { command: 'git -C "$(git rev-parse --show-toplevel)" commit -m x', matches: true },
      { command: 'git -C $(pwd) commit -m x', matches: true },
      { command: '(git commit -m x)', matches: true },
      { command: 'x=$(git commit -m x)', matches: true },
      { command: 'echo; git commit -m x', matches: true },
      { command: '`git commit -m x`', matches: true },
      { command: '/usr/bin/git commit -m x', matches: true },
      { command: 'nice -n 1 git commit -m x', matches: true },
      { command: 'timeout 5 git commit -m x', matches: true },
      { command: 'gh pr create --title x', matches: true },
      { command: 'gh pr edit', matches: true },
      { command: 'git log --grep commit', matches: false },
      { command: 'echo "git log, then pick a commit"', matches: false },
      {
        command: 'python3 - <<\'EOF\'\nprint("run git log -S X to find the commit")\nEOF',
        matches: false,
      },
      { command: 'gh pr view', matches: false },
      { command: 'gh pr createx', matches: false },
      { command: 'nice -n 1;x git commit', matches: false, changes: true },
      { command: 'timeout 5;x gh pr create', matches: false, changes: true },
      { command: 'git -C a;b commit', matches: false, changes: true },
      { command: 'git\ncommit', matches: false, changes: true },
      { command: 'git -C x\ncommit', matches: false, changes: true },
      { command: 'gh pr\ncreate', matches: false, changes: true },
      { command: 'git -C "$(a; b)" commit', matches: false, changes: true },
      { command: 'git -c x="a\nb" commit', matches: false, changes: true },
      { command: 'git -C `pwd` commit', matches: false, changes: true },
      { command: 'git -c x=a(b) commit', matches: false, changes: true },
      { command: 'env A=$(b) git commit', matches: true, changes: true },
      { command: ';a'.repeat(30000), matches: false },
      { command: '('.repeat(60000), matches: false },
      { command: `git ${'-c a=b '.repeat(26)}status`, matches: false },
      { command: `git ${'-c x=" '.repeat(26)}status`, matches: false },
      { command: `git ${"-c x=' ".repeat(26)}status`, matches: false },
    ],
  },
  'repo-harness-event-contract.md': {
    kind: 'gate',
    rows: [
      { command: 'node scripts/harness-contract.mts acknowledge --note "x"', matches: true },
      { command: '/usr/bin/node scripts/harness-contract.mts acknowledge', matches: true },
      { command: 'env A=1 node scripts/harness-contract.mts acknowledge', matches: true },
      { command: 'node scripts/harness-contract.mts check', matches: false },
      { command: 'echo "node scripts/harness-contract.mts acknowledge"', matches: false },
      { command: 'node scripts/harness-contract.mts\nacknowledge', matches: false, changes: true },
    ],
  },
  'repo-harness-tools.md': {
    kind: 'command',
    rows: [
      { command: 'pnpm run build', matches: true },
      { command: 'pnpm build', matches: true },
      { command: 'pnpm run update', matches: false },
      { command: 'pnpm run build\npnpm test', matches: true },
      { command: 'cd x && pnpm run build', matches: true },
      { command: 'timeout 5 pnpm run build', matches: true },
      { command: 'pnpm run check', matches: false },
      { command: "echo 'pnpm run build'", matches: false },
      { command: 'pnpm run buildx', matches: false },
      { command: 'pnpm\nrun build', matches: false, changes: true },
    ],
  },
  'head-review-ready.md': {
    kind: 'requires',
    rows: [
      { command: 'gh pr ready 5', matches: true },
      { command: 'if gh pr ready 5; then :; fi', matches: true },
      { command: '`gh pr ready 5`', matches: true },
      { command: 'x=$(gh pr merge 5 --auto)', matches: true },
      { command: "gh pr -R 'a/b' merge 5 --auto", matches: true },
      { command: 'gh -R a/b pr merge 5 --auto', matches: true },
      { command: 'gh -Ra/b pr merge 5', matches: true },
      { command: 'gh -R=a/b pr merge 5', matches: true },
      { command: 'gh -Rowner/repo pr merge 5', matches: true },
      { command: 'gh -R=owner/repo pr merge 5', matches: true },
      { command: 'gh -R "$(cat r)" pr merge 5', matches: true },
      { command: "gh -R 'a/b' pr merge 5", matches: true },
      { command: 'gh --repo a/b pr ready 5', matches: true },
      { command: 'gh pr --repo=a/b merge 5', matches: true },
      { command: 'echo --undo $(gh pr merge 5 --auto)', matches: true },
      { command: 'gh pr ready 5 --undo', matches: false },
      { command: '$(gh pr ready 5 --undo)', matches: false },
      { command: '`gh pr ready 5 --undo`', matches: false },
      { command: 'gh pr merge 5 --disable-auto', matches: false },
      { command: 'git commit -m "gh pr ready"', matches: false },
      { command: 'grep "gh pr merge" notes.md', matches: false },
      { command: 'gh pr view 5', matches: false },
      { command: 'gh -R `catr` pr merge 5', matches: false, changes: true },
      { command: 'gh -R `echo a/b` pr merge 5', matches: false },
      { command: 'gh -R "$(echo $(x))" pr merge 5', matches: false, changes: true },
      // The head-review "Long command stays fast" scenario.
      { command: ';a'.repeat(30000), matches: false },
      { command: '('.repeat(60000), matches: false },
      { command: `gh pr ${'-R x '.repeat(26)}`, matches: false },
    ],
  },
  'search-first.md': {
    kind: 'gate',
    rows: [
      { command: 'grep -rn foo .', matches: true },
      { command: 'grep -Rn foo .', matches: true },
      { command: 'grep --recursive foo .', matches: true },
      { command: 'rg foo', matches: true },
      { command: 'git grep foo', matches: true },
      { command: '/usr/bin/grep -rn foo', matches: true },
      { command: '/usr/bin/rg foo', matches: true },
      { command: 'X=1 grep -rn foo', matches: true },
      { command: 'X=1 rg foo', matches: true },
      { command: 'echo; /usr/bin/grep -rn foo', matches: true },
      { command: 'echo; X=1 grep -rn foo', matches: true },
      { command: 'echo; /usr/bin/rg foo', matches: true },
      { command: 'echo; X=1 rg foo', matches: true },
      { command: '(rg foo)', matches: true },
      { command: 'grep -n foo .', matches: false },
      { command: 'echo "grep -rn foo"', matches: false },
      { command: 'git log --grep foo', matches: false },
      { command: 'A=x;y rg', matches: false, changes: true },
      // The search-first value classes add only this anchor's separators (`;`, `&`, `|`), so a quote
      // is still allowed where the old class allowed it; a quoted value spanning a newline is still
      // dropped, and a backtick is allowed here because this anchor has none.
      { command: 'nice -n "" rg x', matches: true },
      { command: "git --git-dir '' grep x", matches: true },
      { command: 'git -C "x" grep', matches: true },
      { command: 'git -C "a\nb" grep', matches: false, changes: true },
      { command: 'git -C `pwd` grep x', matches: true },
    ],
  },
  'superspec-reminder.md': {
    kind: 'gate',
    rows: [
      { command: 'gh pr create --title x', matches: true },
      { command: 'gh pr ready', matches: true },
      { command: 'gh pr view', matches: false },
      { command: 'gh pr createx', matches: false },
      { command: 'git status', matches: false },
      { command: 'gh pr\ncreate', matches: false, changes: true },
    ],
  },
};

const REMINDER_COMMANDS: PatternRow[] = [
  { command: 'git push origin main', matches: true },
  { command: 'git push', matches: true },
  { command: 'git -c x=$(y) push', matches: true },
  { command: 'x=$(git push)', matches: true },
  { command: 'echo; git push', matches: true },
  { command: 'git push --dry-run', matches: true },
  { command: 'echo git push', matches: false },
  { command: 'git status; echo push', matches: false },
  { command: 'git -C a;b push', matches: false, changes: true },
  { command: 'git -C `pwd` push', matches: false, changes: true },
  { command: 'env A=$(b) git push', matches: true, changes: true },
  { command: 'openspec instructions apply --change x', matches: true },
  { command: 'npx openspec instructions apply', matches: true },
  { command: 'pnpm exec openspec instructions apply', matches: true },
  { command: 'cd sub && openspec instructions apply', matches: true },
  { command: "grep -n 'openspec instructions' README.md", matches: false },
  { command: 'openspec instructionsx', matches: false },
];

/** Whether the rule's pattern of the table's kind matches, on the masked command as the handler sees it. */
function patternMatches(rule: any, kind: PatternTable['kind'], command: string): boolean {
  if (kind === 'requires') return requiredRules([rule], command).length > 0;
  const patterns = kind === 'gate' ? rule.gates : rule.commands;
  const masked = maskCommand(command);
  return patterns.some((pattern: any) => pattern.regex.test(masked));
}

// The two runs of this table (tasks 5.2 and 5.3): on the old sources it passed with the `changes`
// rows flipped, and on the rewritten sources every row asserts `matches` as written.
test('rewritten patterns match the same commands', () => {
  const tables: (PatternTable & { name: string })[] = Object.entries(PATTERN_TABLES).map(([name, table]) => ({
    name,
    ...table,
  }));
  tables.push({ name: 'superspec-reminder.md', kind: 'command', rows: REMINDER_COMMANDS });
  for (const table of tables) {
    const rule = repoRule(table.name);
    for (const row of table.rows) {
      const label = `${table.name} (${table.kind}): ${JSON.stringify(row.command)}`;
      assert.equal(patternMatches(rule, table.kind, row.command), row.matches, label);
    }
  }
});

test('head-review rule gates ready and merge, in every segment shape', () => {
  const rule = repoRule('head-review-ready.md');
  assert.deepEqual(rule.requires, ['head-review']);
  assert.equal(rule.gates.length, 1);
  assert.equal(rule.gates[0].source, GATE_SOURCE);
  const names = (command: string) => requiredRules([rule], command).map((item: any) => item.name);
  for (const command of [
    'gh pr ready 5',
    'if gh pr ready 5; then :; fi',
    '`gh pr ready 5`',
    'x=$(gh pr merge 5 --auto)',
    "gh pr -R 'a/b' merge 5 --auto",
    'gh -R a/b pr merge 5 --auto',
    'gh -Ra/b pr merge 5',
    'echo --undo $(gh pr merge 5 --auto)',
  ]) {
    assert.deepEqual(names(command), ['head-review-ready.md'], command);
  }
  for (const command of [
    'gh pr ready 5 --undo',
    '$(gh pr ready 5 --undo)',
    'gh pr merge 5 --disable-auto',
    'git commit -m "gh pr ready"',
    'grep "gh pr merge" notes.md',
  ]) {
    assert.deepEqual(names(command), [], command);
  }
  const read = readTarget(
    rule.gates.map((gate: any) => gate.regex),
    'gh -R a/b pr merge 5 --auto',
    'gh -R a/b pr merge 5 --auto',
  );
  assert.deepEqual(read, { selector: '5', ghRepo: 'a/b' });
});

test('requires rule wins the cap over a deny-once rule', () => {
  const body = 'x'.repeat(4096);
  const failure = 'f'.repeat(4000);
  const push = ruleOf('p.md', `gates: ["${REQUIRES_PUSH_FILE}"]\nrequires: ["verify-pass"]`, body);
  const commit = ruleOf('a-commit.md', `gates: ["${COMMIT_FILE}"]`, 'c'.repeat(4000));
  const out = decide([push, commit], empty(), shellBefore('git commit -m x && git push'), failingProofs(failure));
  assert.deepEqual(out.result, { deny: `${body}\n\n${failure}` });
  assert.deepEqual(Object.keys(out.ledger.entries), ['p.md'], 'the deny-once rule is left out and not recorded');
});

// ---- a requires gate in the handler -------------------------------------------------------------

// The requires gate's rules: the push rule plus a deny-once rule matching the same command. Every
// failure case runs a control with the deny-once rule and no injected fault, so the control proves the
// setup reaches the ledger and writes it (design D3).
const denyOncePush = () => ruleOf('a-push.md', `gates: ["${REQUIRES_PUSH_FILE}"]`, 'Deny once.\n');
const gatedHandler = (rules: any, options = {}) =>
  createRuleEngineHandler({ loadRules: () => ({ rules, errors: [] }), ...options });

async function control(r: any, opts = {}) {
  const out = await call(gatedHandler([pushRule(), denyOncePush()]), r, shellBefore('git push'), opts);
  assert.deepEqual(out, { deny: 'Deny once.' });
  assert.equal(storedLedger(r).entries['a-push.md'].state, 'pending');
}

// ---- the masked command (design D1, D2) ---------------------------------------------------------

test('a gate in a heredoc body is not denied', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const command = ["python3 - <<'EOF'", 'print("run git log -S X to find the commit")', 'EOF'].join('\n');
  const out = decide([rule], empty(), shellBefore(command));
  assert.equal(out.result, null);
  assert.deepEqual(out.ledger.entries, {});
});

test('a gate in a quoted argument is not denied', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const out = decide([rule], empty(), shellBefore('echo "git log, then pick a commit"'));
  assert.equal(out.result, null);
  assert.deepEqual(out.ledger.entries, {});
});

test('a gate in a comment is not denied', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const out = decide([rule], empty(), shellBefore('ls # then git commit'));
  assert.equal(out.result, null);
  assert.deepEqual(out.ledger.entries, {});
});

test('a substitution in double quotes is still gated', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const out = decide([rule], empty(), shellBefore('echo "$(git commit -m x)"'));
  assert.deepEqual(out.result, { deny: 'Commit types.' });
});

test('an unquoted heredoc substitution is still gated', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const command = ['cat <<EOF', '$(git commit -m x)', 'EOF'].join('\n');
  const out = decide([rule], empty(), shellBefore(command));
  assert.deepEqual(out.result, { deny: 'Commit types.' });
});

test('an arithmetic shift opens no heredoc', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  for (const command of ['echo $((1<<2)); git commit -m x', 'echo "$((1<<2))"; git commit -m x']) {
    assert.deepEqual(decide([rule], empty(), shellBefore(command)).result, { deny: 'Commit types.' }, command);
  }
});

test('an unterminated quote does not throw', () => {
  const rule = ruleOf('commit.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  const out = decide([rule], empty(), shellBefore('echo "git commit'));
  assert.equal(out.result, null);
});

test('a commands pattern in a grep pattern delivers nothing', () => {
  const rule = ruleOf('reminder.md', `commands: ["${INSTRUCTIONS_FILE}"]`, 'Read the instructions.\n');
  const out = decide([rule], empty(), shellAfter("grep -n 'openspec instructions' README.md"));
  assert.equal(out.result, null);
});

test('a quoted build command delivers nothing', () => {
  const rule = ruleOf('build.md', `commands: ["${BUILD_FILE}"]`, 'Run the build.\n');
  const out = decide([rule], empty(), shellAfter("echo 'pnpm run build'"));
  assert.equal(out.result, null);
});

test('a push on a heredoc opener continuation line still applies', () => {
  const command = "cat <<'EOF' > f \\\n  && git push\nbody\nEOF";
  assert.deepEqual(
    requiredRules([pushRule()], command).map((item: any) => item.name),
    ['p.md'],
  );
});

test('a heredoc that closes inside a substitution still gates the commit after it', () => {
  const rule = repoRule('commit-types.md');
  const command = ["MSG=$(cat <<'EOF'", 'feat: x', 'EOF)', 'git commit -m "$MSG"'].join('\n');
  assert.equal(typeof decide([rule], empty(), shellBefore(command)).result?.deny, 'string');
});

test('a heredoc that closes inside a substitution still applies the push rule', () => {
  const command = ["BODY=\"$(cat <<'EOF'", 'summary', 'EOF)"', 'git push'].join('\n');
  assert.deepEqual(
    requiredRules([pushRule()], command).map((item: any) => item.name),
    ['p.md'],
  );
});

test('a hash after an escaped space does not hide a commit', () => {
  const rule = repoRule('commit-types.md');
  const out = decide([rule], empty(), shellBefore('echo a\\ #b; git commit -m x'));
  assert.equal(typeof out.result?.deny, 'string');
});

test('a hash right after a substitution or arithmetic closer does not hide a push', () => {
  for (const command of ['echo $(git rev-parse HEAD)#; git push', 'echo $((1))#; git push']) {
    assert.deepEqual(
      requiredRules([pushRule()], command).map((item: any) => item.name),
      ['p.md'],
      command,
    );
  }
});

// ---- shipped patterns at a command position (design D3) ------------------------------------------

test('the repo commit gate denies at a command position', () => {
  const rule = repoRule('commit-types.md');
  for (const command of [
    'pnpm run check && git commit -m "fix: x"',
    'git -C sub commit -m "fix: x"',
    'git -c user.name="A B" commit -m "fix: x"',
    'if git commit -m "fix: x"; then :; fi',
    '(git commit -m x)',
    '`git commit -m x`',
    'sleep 1 & git commit -m x',
    'x | git commit -m x',
    '/usr/bin/git commit -m x',
  ]) {
    const out = decide([rule], empty(), shellBefore(command));
    assert.equal(typeof out.result?.deny, 'string', command);
  }
});

test('the repo commit gate denies a PR create or edit', () => {
  const rule = repoRule('commit-types.md');
  for (const command of ['gh pr create --title x', 'gh pr edit']) {
    const out = decide([rule], empty(), shellBefore(command));
    assert.equal(typeof out.result?.deny, 'string', command);
  }
});

test('the release rule arrives with the commit rule, in one denial', () => {
  const [commit, release] = [repoRule('commit-types.md'), repoRule('repo-release-bump.md')];
  const triggers = (rule: any) => [rule.skills, rule.gates.map((gate: any) => gate.source)];
  assert.deepEqual(triggers(release), triggers(commit));
  const { deny } = decide([commit, release], empty(), shellBefore('git commit -m x')).result;
  assert.ok(deny.includes(commit.body.trim()) && deny.includes(release.body.trim()));
});

test('the repo commit gate ignores mentions', () => {
  const rule = repoRule('commit-types.md');
  const heredoc = ["python3 - <<'EOF'", 'print("run git log -S X to find the commit")', 'EOF'].join('\n');
  for (const command of ['git log --grep commit', heredoc, 'echo "git log, then pick a commit"']) {
    assert.equal(decide([rule], empty(), shellBefore(command)).result, null, command);
  }
});

test('the repo reminder delivers at a command position only', () => {
  const rule = repoRule('superspec-reminder.md');
  for (const command of [
    'openspec instructions apply --change x',
    'npx openspec instructions apply',
    'pnpm exec openspec instructions apply',
  ]) {
    const out = decide([rule], empty(), shellAfter(command));
    assert.equal(typeof out.result?.context, 'string', command);
  }
  for (const command of ["grep -n 'openspec instructions' README.md", 'git log --grep push']) {
    assert.equal(decide([rule], empty(), shellAfter(command)).result, null, command);
  }
});

test('exempt text in a comment does not exempt', async () => {
  const rule = pushRule();
  assert.deepEqual(requiredRules([rule], 'git push # --dry-run'), [rule]);
  const r = await repo();
  const calls: any = [];
  const out = await call(gatedHandler([rule]), r, shellBefore('git push # --dry-run'), {
    proof: async (name: any) => {
      calls.push(name);
      return null;
    },
  });
  assert.equal(out, null);
  assert.deepEqual(calls, ['verify-pass'], 'the comment is masked, so the proof is resolved');
});

test('a push only inside a heredoc resolves no proof', async () => {
  const r = await repo();
  const calls: any = [];
  const command = ["cat <<'EOF'", 'git push', 'EOF'].join('\n');
  const out = await call(gatedHandler([pushRule()]), r, shellBefore(command), {
    failClosed: (text: any) => calls.push(['arm', text]),
    proof: async (name: any) => {
      calls.push(['proof', name]);
      return null;
    },
  });
  assert.equal(out, null);
  assert.deepEqual(calls, [], 'no proof is resolved and fail-closed is not armed');
});

test('a requires gate arms fail-closed before resolving a proof', async () => {
  const r = await repo();
  const calls: any = [];
  const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
    failClosed: (text: any) => calls.push(['arm', text]),
    proof: async (name: any) => {
      calls.push(['proof', name]);
      return proofFailed;
    },
  });
  assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
  assert.deepEqual(
    calls.map(([kind]: any) => kind),
    ['arm', 'proof'],
    'the arm happens before the first proof call',
  );
  assert.equal(
    calls[0][1],
    'Push rule.\n\nrule-engine could not check verify-pass; retry the command',
    'the armed text names the rules and the proofs it could not check',
  );
  await control(r);
});

test('a slow proof denies at the cutoff and leaves no unhandled rejection', { timeout: HANG_GUARD_MS }, async () => {
  const r = await repo();
  const unhandled: any = [];
  const onUnhandled = (reason: any) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const clock = fakeClock(Date.now());
  try {
    let settled = false;
    let late = false;
    const pending = call(gatedHandler([pushRule()], { clock }), r, shellBefore('git push'), {
      deadline: clock.now() + 2500,
      proof: () =>
        new Promise<string>((_resolve, reject) =>
          clock.setTimer(() => {
            late = true;
            reject(new Error('the late proof failed'));
          }, 4000),
        ),
    }).finally(() => (settled = true));
    await untilPending(clock, 2); // the handler's cutoff and the proof's own timer
    await clock.advance(2500 - PROOF_RESERVE_MS - 1);
    assert.equal(settled, false, 'the call waits for the proof until the cutoff');
    await clock.advance(1);
    assert.equal(settled, true, 'the call returns at the cutoff');
    const out = await pending;
    assert.ok(out.deny.includes('verify-pass: proof timed out'), out.deny);
    assert.equal(late, false, 'the proof is still pending when the gate denies');
    const snapshot = readFileSync(ledgerPath(r));
    await clock.advance(4000);
    assert.equal(late, true, 'the proof settled late');
    assert.deepEqual(readFileSync(ledgerPath(r)), snapshot, 'the late proof wrote nothing');
    assert.deepEqual(unhandled, [], 'the late settle rejected nothing');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  await control(r);
});

test('a rejected proof denies with its error', async () => {
  const r = await repo();
  const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
    proof: async () => {
      throw new Error('x');
    },
  });
  assert.deepEqual(out, { deny: `Push rule.\n\nverify-pass: x` });
  await control(r);
});

test('two applying rules resolve a shared proof once', async () => {
  const r = await repo();
  const other = ruleOf('q.md', `gates: ["${REQUIRES_PUSH_FILE}"]\nrequires: ["verify-pass"]`, 'Also push.\n');
  const names: any = [];
  let armed: any;
  const out = await call(gatedHandler([pushRule(), other]), r, shellBefore('git push'), {
    failClosed: (text: any) => (armed = text),
    proof: async (name: any) => {
      names.push(name);
      return proofFailed;
    },
  });
  assert.deepEqual(names, ['verify-pass'], 'one resolution per distinct name');
  assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}\n\nAlso push.\n\n${proofFailed}` });
  assert.equal(
    armed,
    'Push rule.\n\nAlso push.\n\nrule-engine could not check verify-pass; retry the command',
    'the arm names each proof once, in requires order',
  );
  await control(r);
});

test('a lost ledger lock still denies a failing proof', async () => {
  const r = await repo();
  mkdirSync(stateDirOf(r), { recursive: true });
  const seeded = JSON.stringify(empty());
  writeFileSync(ledgerPath(r), seeded);
  const lock = await acquireLedgerLock(stateDirOf(r));
  assert.ok(lock);
  try {
    const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
      proof: async () => proofFailed,
    });
    assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
    assert.equal(readFileSync(ledgerPath(r), 'utf8'), seeded, 'nothing is written under a lost lock');
  } finally {
    lock.release();
  }
  await control(r);
});

test('a lock taken over before the write still denies', async () => {
  const r = await repo();
  let takenOver = false;
  const handler = gatedHandler([pushRule()], {
    ledgerHooks: {
      afterRead() {
        takenOver = true;
        renameSync(lockPath(r), `${lockPath(r)}.taken`);
        writeFileSync(lockPath(r), lockFile('held'));
      },
    },
  });
  try {
    const out = await call(handler, r, shellBefore('git push'), { proof: async () => proofFailed });
    assert.equal(takenOver, true, 'the hook ran between the read and the write');
    assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
    assert.equal(existsSync(ledgerPath(r)), false, 'the taken-over dispatch wrote nothing');
  } finally {
    rmSync(`${lockPath(r)}.taken`, { force: true });
    rmSync(lockPath(r), { force: true });
  }
  await control(r);
});

test('an expired call still returns the denial', async () => {
  const r = await repo();
  const controller = new AbortController();
  controller.abort();
  const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
    signal: controller.signal,
    proof: async () => proofFailed,
  });
  assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
  assert.equal(existsSync(ledgerPath(r)), false, 'an expired call writes nothing');
  await control(r);
});

test('a state write error still denies', async (t) => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root keeps a 0o500 folder writable');
    return;
  }
  const r = await repo();
  mkdirSync(stateDirOf(r), { recursive: true });
  chmodSync(stateDirOf(r), 0o500);
  try {
    const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
      proof: async () => proofFailed,
    });
    assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
    assert.equal(existsSync(ledgerPath(r)), false, 'nothing is written');
  } finally {
    chmodSync(stateDirOf(r), 0o755);
  }
  await control(r);
});

test('a lost session lock still denies a failing proof', async () => {
  const r = await repo();
  const dir = sessionDirOf(r);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, SESSION_FILE), '{ not json');
  writeFileSync(join(dir, LOCK_FILE), lockFile('held'));
  try {
    const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
      proof: async () => proofFailed,
    });
    assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
    assert.equal(readFileSync(join(dir, SESSION_FILE), 'utf8'), '{ not json', 'the session file is unchanged');
    assert.equal(existsSync(ledgerPath(r)), false, 'no ledger is written');
  } finally {
    rmSync(join(dir, LOCK_FILE), { force: true });
  }
  await control(r);
});

test('a held proof passes without a lock write', async () => {
  const r = await repo();
  assert.equal(await call(gatedHandler([pushRule()]), r, shellBefore('git push')), null);
  assert.equal(existsSync(ledgerPath(r)), false, 'nothing is written when every proof holds');
  await control(r);
  assert.equal(storedLedger(r).entries['p.md'], undefined, 'a rule whose proof held stays unrecorded');
});

test('a ledger failure after the proofs held passes', async () => {
  const r = await repo();
  const stateFile = join(r.dir, '.state-file');
  writeFileSync(stateFile, 'x');
  const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
    stateDir: stateFile,
    proof: async () => null,
  });
  assert.equal(out, null, 'a ledger failure does not deny when every proof held');
  await control(r);
});

test('a proof the runtime did not register denies', async () => {
  const r = await repo();
  const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
    proof: async () => 'proof verify-pass is not registered',
  });
  assert.deepEqual(out, { deny: `Push rule.\n\nproof verify-pass is not registered` });
  await control(r);
});

test('a throw while recording still denies', async () => {
  const r = await repo();
  const stateFile = join(r.dir, '.state-file');
  writeFileSync(stateFile, 'x');
  const out = await call(gatedHandler([pushRule()]), r, shellBefore('git push'), {
    stateDir: stateFile,
    proof: async () => proofFailed,
  });
  assert.deepEqual(out, { deny: `Push rule.\n\n${proofFailed}` });
  await control(r);
});

// A worker probe that wraps the built handler and exits from its proof stub, after the handler armed.
const EXIT_PROOF = `
import handler from ${JSON.stringify(pathToFileURL(join(ASSETS.ruleEngine, 'handler.mjs')).href)};
export default {
  name: 'rule-engine',
  events: [...handler.events],
  timeouts: { 'tool.before': ${HANG_GUARD_MS} },
  manual: handler.manual,
  handle(event, ctx) {
    return handler.handle(event, { ...ctx, proof: () => process.exit(1) });
  },
};
`;

test('a worker exit after arming denies through the runtime', async () => {
  const r = await repo({
    '.agents/hooked-rules/push.md': RULE(
      `gates: ["${REQUIRES_PUSH_FILE}"]\nrequires: ["verify-pass"]\nexempt: ["--dry-run"]`,
      'Push rule.',
    ),
  });
  const toolDir = join(r.dir, '.agents', 'harness', 'exit-probe');
  mkdirSync(toolDir, { recursive: true });
  writeFileSync(join(toolDir, 'handler.mjs'), EXIT_PROOF);
  const probe = await startWorker(toolDir, { tool: 'exit-probe', loadBudgetMs: HANG_GUARD_MS });
  try {
    const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [probe] }).dispatch(
      structuredClone(shellBefore('git push')),
      { sessionId: 's1', agentId: 'main', hostDeadline: Date.now() + HANG_GUARD_MS },
    );
    assert.ok(out.deny?.startsWith('Push rule.\n\nrule-engine could not check verify-pass'), out.deny);
  } finally {
    await probe.close();
  }
  await control(r);
});

// ---- the handler --------------------------------------------------------------------------------

test('the handler declares its events and manual text', () => {
  assert.equal(h.name, 'rule-engine');
  assert.deepEqual([...h.events], ['tool.before', 'tool.after', 'prompt', 'turn.end', 'compact', 'session.start']);
  assert.deepEqual(h.timeouts, { 'tool.before': 20000 }, 'a requires gate resolves proofs inside this budget');
  assert.equal(
    h.manual,
    'Read the hooked rules listed in AGENTS.md (.agents/hooked-rules/) by hand at the moments they name.',
  );
});

test('the root agent and a subagent keep separate ledgers', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  assert.deepEqual(await call(h, r, skill('s'), { agentId: 'child' }), { context: 'Apply.' });
  assert.equal(await call(h, r, skill('s')), null);
  assert.equal(await call(h, r, skill('s'), { agentId: 'child' }), null);
  assert.equal(storedLedger(r, 'main').entries['apply.md'].state, 'delivered');
  assert.equal(storedLedger(r, 'child').entries['apply.md'].state, 'delivered');
});

test('a subagent compaction leaves the root delivered, and a root compaction re-arms', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  await call(h, r, skill('s'));
  await call(h, r, compact(), { agentId: 'child' });
  assert.equal(await call(h, r, skill('s')), null);
  assert.equal(storedLedger(r, 'main').generation, 0);
  await call(h, r, compact());
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  assert.ok(storedLedger(r, 'main').generation >= 1, 'the root compaction bumped the generation');
});

test('session.start with afterCompact re-arms, a plain one does not', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  assert.equal(await call(h, r, sessionStart()), null);
  assert.equal(await call(h, r, skill('s')), null);
  await call(h, r, sessionStart(true));
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
});

test('session.start reports an invalid rule file once, in the main context only', async () => {
  const r = await repo({
    '.agents/hooked-rules/bad.md': RULE(['skills: ["s"]', 'when: "x"'].join('\n'), 'Bad.\n'),
    '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n'),
  });
  const first = await call(h, r, sessionStart());
  assert.ok(first?.context, 'the session start reports the invalid file');
  assert.match(first.context, /\.agents\/hooked-rules\/bad\.md/);
  assert.match(first.context, /when/);
  assert.equal(storedLedger(r).reported.length, 1);
  assert.match(storedLedger(r).reported[0], /\.agents\/hooked-rules\/bad\.md/);
  assert.equal(await call(h, r, sessionStart()), null, 'already reported in this context');
  assert.equal(await call(h, r, sessionStart(), { agentId: 'child' }), null, 'a child session is not told');
  // The valid rule still delivers.
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
});

test('invalid config reported at session start', async () => {
  const r = await repo();
  const config = { stops: 'superspec-finalize-pending' };
  const first = await call(h, r, sessionStart(), { config });
  assert.ok(first?.context, 'the session start reports the invalid config');
  assert.match(first.context, /\.agents\/harness\.json: /);
  assert.match(first.context, /stops/);
  assert.equal(storedLedger(r).reported.length, 1);
  assert.match(storedLedger(r).reported[0], /^\.agents\/harness\.json: /);
  assert.equal(await call(h, r, sessionStart(), { config }), null, 'reported once per context');
  assert.equal(await call(h, r, sessionStart()), null, 'a valid config adds nothing');
});

test('the handler passes the config stops to the rule loader', async () => {
  const files = {
    '.agents/hooked-rules/stop.md': RULE(
      ['skills: ["s"]', 'stops: ["superspec-finalize-pending"]'].join('\n'),
      'Stop.\n',
    ),
  };
  const switched = await repo(files);
  assert.deepEqual(await call(h, switched, skill('s'), { config: { stops: ['superspec-finalize-pending'] } }), {
    context: 'Stop.',
  });

  const off = await repo(files);
  assert.equal(await call(h, off, skill('s')), null, 'the rule is an error while the predicate is off');
  assert.equal(existsSync(ledgerPath(off)), false, 'nothing is recorded');
});

test('a SKILL.md read delivers in the handler, a Skill call does not', async () => {
  const r = await repo({
    '.agents/hooked-rules/brain.md': RULE('skills: ["superpowers:brainstorming"]', 'Brainstorm first.\n'),
  });
  assert.equal(await call(h, r, skill('brainstorming')), null);
  assert.deepEqual(await call(h, r, read('brainstorming')), { context: 'Brainstorm first.' });
  assert.deepEqual(storedLedger(r).entries['brain.md'].triggers, ['skill:brainstorming']);
});

test('an edited rule delivers again in the handler', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  await r.write('.agents/hooked-rules/apply.md', RULE('skills: ["s"]', 'Edited.\n'));
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Edited.' });
});

test('a gate denial is recorded before it returns, and the retry marks it delivered', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  assert.deepEqual(await call(h, r, shellBefore('git commit -m "x"')), { deny: 'Commit types.' });
  assert.equal(storedLedger(r).entries['commit.md'].state, 'pending');
  assert.equal(await call(h, r, shellBefore('git commit -m "y"')), null);
  assert.equal(storedLedger(r).entries['commit.md'].state, 'delivered');
});

test('a broken ledger.json denies once and is rewritten as valid JSON', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  mkdirSync(stateDirOf(r), { recursive: true });
  writeFileSync(ledgerPath(r), '{ not json');
  assert.deepEqual(await call(h, r, shellBefore('git commit -m "x"')), { deny: 'Commit types.' });
  const stored = storedLedger(r);
  assert.equal(stored.version, 1);
  assert.equal(stored.entries['commit.md'].state, 'pending');
});

test('two concurrent handle calls for one skill give exactly one context', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  const results = await Promise.all([call(h, r, skill('s')), call(h, r, skill('s'))]);
  assert.equal(results.filter((result) => result?.context).length, 1);
});

test('an exception from matching rejects so dispatch fails open with the manual notice', async () => {
  const rule = ruleOf('boom.md', `gates: ["${COMMIT_FILE}"]`, 'Commit types.\n');
  rule.gates[0].regex.test = () => {
    throw new Error('boom');
  };
  const throwing = createRuleEngineHandler({ loadRules: () => ({ rules: [rule], errors: [] }) });
  const r = await repo();
  await assert.rejects(call(throwing, r, shellBefore('git commit -m "x"')), /boom/);
  assert.equal(existsSync(ledgerPath(r)), false, 'nothing is recorded');

  const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [throwing] }).dispatch(
    structuredClone(shellBefore('git commit -m "x"')),
    { sessionId: 's1', agentId: 'main' },
  );
  assert.equal(out.deny, undefined, 'the host call is not denied');
  assert.equal(out.outcomes['rule-engine'], 'failed');
  assert.equal(out.notices.length, 1);
  assert.match(out.notices[0], /^hook rule-engine failed on tool\.before: boom\./);
  assert.ok(out.notices[0].includes(throwing.manual), 'the notice names the hand-read manual');
});

test('a ledger that cannot be read rejects instead of passing silently', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  mkdirSync(ledgerPath(r), { recursive: true });
  await assert.rejects(call(h, r, shellBefore('git commit -m "x"')), /EISDIR|directory/i);
});

test('a command gate is not checked on an edit-kind tool.before', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  const event = { ...shellBefore('git commit -m "x"'), tool: { name: 'Edit', kind: 'edit', input: {} } };
  assert.equal(await call(h, r, event), null);
  assert.equal(existsSync(ledgerPath(r)), false);
});

test('an aborted call or a passed deadline records nothing', async () => {
  const rule = 'skills: ["s"]';
  const aborted = await repo({ '.agents/hooked-rules/apply.md': RULE(rule, 'Apply.\n') });
  mkdirSync(stateDirOf(aborted), { recursive: true });
  writeFileSync(ledgerPath(aborted), JSON.stringify(empty()));
  const controller = new AbortController();
  controller.abort();
  assert.equal(await call(h, aborted, skill('s'), { signal: controller.signal }), null);
  assert.equal(readFileSync(ledgerPath(aborted), 'utf8'), JSON.stringify(empty()));

  const late = await repo({ '.agents/hooked-rules/apply.md': RULE(rule, 'Apply.\n') });
  mkdirSync(stateDirOf(late), { recursive: true });
  writeFileSync(ledgerPath(late), JSON.stringify(empty()));
  assert.equal(await call(h, late, skill('s'), { deadline: Date.now() - 1 }), null);
  assert.equal(readFileSync(ledgerPath(late), 'utf8'), JSON.stringify(empty()));
});

test('a shell event that matches no rule skips the lock instead of waiting for it', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  mkdirSync(stateDirOf(r), { recursive: true });
  const attempts: string[] = [];
  // A lock that another dispatch holds for the whole call: it is never granted.
  const lock = {
    acquire: async (dir: string) => {
      attempts.push(dir);
      return null;
    },
  };
  assert.equal(await call(h, r, shellAfter('echo hi'), { lock }), null);
  assert.deepEqual(attempts, [], 'the unlocked decision never asks for the held lock');
  assert.equal(existsSync(ledgerPath(r)), false, 'nothing is written');
});

test('a held lock returns a moment without recording', async () => {
  const r = await repo({
    '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n'),
  });
  mkdirSync(stateDirOf(r), { recursive: true });
  const seeded = JSON.stringify(empty());
  writeFileSync(ledgerPath(r), seeded);
  const held = holdLock(r);
  try {
    assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
    assert.equal(readFileSync(ledgerPath(r), 'utf8'), seeded, 'nothing is written');
  } finally {
    rmSync(held, { recursive: true, force: true });
  }
});

test('a held lock fails a gated command open with the manual notice and records nothing', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  // The runtime derives the state folder from the dispatch identity, not from the test context.
  const dir = sessionStateDir({
    repoRoot: r.dir,
    tool: 'rule-engine',
    host: 'claude-code',
    sessionId: 's1',
    agentId: 'main',
  });
  const seeded = JSON.stringify(empty());
  writeFileSync(join(dir, 'ledger.json'), seeded);
  writeFileSync(join(dir, 'ledger.lock'), lockFile('held'));
  try {
    const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [h] }).dispatch(
      structuredClone(shellBefore('git commit -m "x"')),
      { sessionId: 's1', agentId: 'main' },
    );
    assert.equal(out.deny, undefined, 'the host call is not denied');
    assert.equal(out.outcomes['rule-engine'], 'failed');
    assert.match(out.notices[0], /ledger lock could not be won/);
    assert.ok(out.notices[0].includes(h.manual), 'the notice names the hand-read manual');
    assert.equal(readFileSync(join(dir, 'ledger.json'), 'utf8'), seeded, 'nothing is written');
  } finally {
    rmSync(join(dir, 'ledger.lock'), { force: true });
  }
});

test('a contender paused after the dead-owner check does not displace a takeover lock', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  const path = lockPath(r);
  writeFileSync(path, lockFile('dead', 999999999));
  let checked: any;
  const atCheck = new Promise((resolve) => (checked = resolve));
  let resume: any;
  const paused = new Promise((resolve) => (resume = resolve));
  const first = acquireLedgerLock(dir, {
    beforeTakeOver: async () => {
      checked();
      await paused;
    },
  });
  await atCheck; // the first contender saw the dead owner and stopped at the old check point
  const second = await acquireLedgerLock(dir); // another dispatch takes the dead lock over
  assert.ok(second);
  resume(); // the first contender resumes and re-checks at the rename point
  const resumed = await first;
  assert.equal(resumed, null, 'the paused contender backs off instead of renaming the new lock');
  assert.equal(second.owned(), true, 'exactly one dispatch holds the lock');
  second.release();
  assert.equal(existsSync(path), false);
});

test('a delayed contender discards a displaced fresh lock instead of restoring it', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  const path = lockPath(r);
  writeFileSync(path, lockFile('dead', 999999999));
  let checked: any;
  const atCheck = new Promise((resolve) => (checked = resolve));
  let resume: any;
  const paused = new Promise((resolve) => (resume = resolve));
  const delayed = acquireLedgerLock(dir, {
    // Pause between the final dead-owner re-check and the rename, the window the review found.
    beforeRename: async () => {
      checked();
      await paused;
    },
  });
  await atCheck;
  const winner = await acquireLedgerLock(dir); // takes the dead lock over and publishes a fresh one
  assert.ok(winner);
  resume(); // the delayed contender now renames the winner's lock
  assert.equal(await delayed, null, 'the delayed contender does not claim the fresh lock');
  assert.equal(existsSync(path), false, 'the displaced fresh lock is discarded, never restored');
  assert.deepEqual(
    readdirSync(dir).filter((name) => name.startsWith('ledger.lock.')),
    [],
    'the removed artifact is unlinked, not left behind',
  );
  assert.equal(winner.owned(), false, 'the winner no longer owns the canonical path');
  winner.release(); // releasing without a matching token does nothing
  assert.equal(existsSync(path), false, 'a release cannot resurrect a spent lock');
  // No spent lock waits on the path, so a later dispatch acquires at once instead of timing out.
  const next = await acquireLedgerLock(dir);
  assert.ok(next);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).token, next.token);
  next.release();
  assert.equal(existsSync(path), false);
});

test('a dispatch paused before its lock is linked never exposes an ownerless lock', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  const path = lockPath(r);
  let reached: any;
  const atLink = new Promise((resolve) => (reached = resolve));
  let resume: any;
  const paused = new Promise((resolve) => (resume = resolve));
  const first = acquireLedgerLock(dir, {
    beforeLink: async () => {
      reached();
      await paused;
    },
  });
  await atLink;
  assert.equal(existsSync(path), false, 'the lock path does not exist before its owner record is linked');
  const second = await acquireLedgerLock(dir); // acquires while the first has published nothing
  assert.ok(second);
  resume();
  assert.equal(await first, null, 'the first cannot publish over the live lock and fails open');
  assert.equal(second.owned(), true);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).token, second.token);
  second.release();
});

test('a stray FIFO on the lock path is taken over without being read', async (t) => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  try {
    execFileSync('mkfifo', [lockPath(r)], { stdio: 'ignore' });
  } catch (error) {
    if ((error as any)?.code === 'ENOENT') {
      t.skip('mkfifo is unavailable');
      return;
    }
    throw error;
  }
  // A writerless FIFO blocks a synchronous owner-record read forever. The child is killed by the
  // timeout, so a regression fails this test instead of hanging the runner.
  const url = pathToFileURL(join(ASSETS.ruleEngine, 'lib', 'ledger.mjs')).href;
  const script = `
    import { existsSync } from 'node:fs';
    const { acquireLedgerLock } = await import(${JSON.stringify(url)});
    const dir = ${JSON.stringify(dir)};
    const lock = await acquireLedgerLock(dir);
    if (lock === null) process.exit(2);
    lock.release();
    if (existsSync(dir + '/ledger.lock')) process.exit(3);
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    timeout: HANG_GUARD_MS,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(existsSync(lockPath(r)), false, 'the stray artifact is unlinked, not left behind');
});

test('a dead holder is taken over at once and a live one is never taken over by age', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  const path = lockPath(r);
  // A slow live holder keeps its lock however old the owner record is: an hour-old timestamp would
  // be long past any age-based takeover, so reintroducing one fails this test.
  writeFileSync(path, lockFile('slow', process.pid, Date.now() - 3600_000));
  assert.equal(await acquireLedgerLock(dir), null, 'a live holder is waited for, not taken over');
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).token, 'slow');
  unlinkSync(path);
  // A crashed holder leaves a dead pid, which is the only takeover path.
  writeFileSync(path, lockFile('dead', 999999999));
  const lock = await acquireLedgerLock(dir);
  assert.ok(lock);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).token, lock.token);
  lock.release();
});

test('a dispatch whose lock is taken over before its write records nothing', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  const path = lockPath(r);
  const value = await withLedger(dir, (ledger: any) => {
    // Another dispatch takes the lock over between this dispatch's read and its write.
    renameSync(path, `${path}.taken`);
    writeFileSync(path, lockFile('other'));
    return { ledger: { ...ledger, reported: ['late'] }, value: 'decided' };
  });
  assert.equal(value, null, 'the write is refused and the call fails open');
  assert.equal(existsSync(ledgerPath(r)), false);
  rmSync(`${path}.taken`, { force: true });
  rmSync(path, { force: true });
});

test('a compaction logged between a holder read and its write stays void', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  const dir = stateDirOf(r);
  const value = await withLedger(dir, (ledger: any) => {
    // The compaction lands after this dispatch read the ledger.
    appendFileSync(join(dir, COMPACTIONS_FILE), `${Date.now()}\n`);
    return { ledger: { ...ledger, reported: ['late'] }, value: 'decided' };
  });
  assert.equal(value, 'decided');
  const reread = readLedger(dir);
  assert.ok(reread.generation > reread.entries['apply.md'].generation, 'the delivered entry is void');
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' }, 'the rule delivers again');
});

test('a delayed older compaction cannot revive an entry a newer one voided', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  const dir = stateDirOf(r);
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  // A newer compaction completes, then a delayed older one lands: the generation is a line count, so
  // no timestamp can lower the cutoff.
  writeFileSync(join(dir, COMPACTIONS_FILE), '2000000000000\n');
  appendFileSync(join(dir, COMPACTIONS_FILE), '1000000000000\n');
  assert.equal(readLedger(dir).generation, 2, 'both lines count');
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' }, 'the entry stays void');
});

test('a compaction logged by bump voids the delivered entry', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
  const dir = stateDirOf(r);
  await bump(dir);
  assert.equal(readLedger(dir).generation, 1, 'one logged compaction');
  assert.ok(readLedger(dir).generation > storedLedger(r).entries['apply.md'].generation);
  assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' }, 'the rule delivers again');
});

test('a compaction advances the generation while a ledger operation still waits for its lock', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  let release: any;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  // The ledger operation is waiting on its runtime lock, so its in-process queue turn is still open.
  const pending = withLedger(dir, (ledger: any) => ({ ledger, value: 'decided' }), {
    lock: { acquire: () => blocked },
  });
  try {
    // A bump that queued behind the ledger operation would never settle: the test's timeout is the guard.
    await bump(dir, { deadline: Date.now() + HANG_GUARD_MS });
    assert.equal(readLedger(dir).generation, 1, 'the compaction advanced the generation');
  } finally {
    release(null);
    await pending;
  }
});

test('a skip peek sees the writes of earlier queued ledger operations', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  mkdirSync(dir, { recursive: true });
  let grant: any;
  const handover = new Promise((resolve) => {
    grant = resolve;
  });
  // The first operation holds the queue turn and waits for its runtime lock, so nothing is written yet.
  const first = withLedger(dir, (ledger: any) => ({ ledger: { ...ledger, reported: ['first'] }, value: 'first' }), {
    lock: { acquire: () => handover },
  });
  let seen: any;
  const second = withLedger(dir, (ledger: any) => ({ ledger, value: 'second' }), {
    skip: (ledger: any) => {
      seen = [...ledger.reported];
      return true;
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(seen, undefined, 'the peek waits for the earlier queued operation');
  grant({ release: async () => {} });
  assert.equal(await first, 'first');
  assert.equal(await second, null, 'the peek skips on the written ledger');
  assert.deepEqual(seen, ['first'], 'the peek saw the earlier queued write');
  assert.deepEqual(readLedger(dir).reported, ['first']);
});

// A minimal worker tool that runs the shipped ledger through the supervisor-owned context lock: one
// event blocks inside the ledger operation, the next records a value.
const LOCKER_URL = pathToFileURL(join(ASSETS.ruleEngine, 'lib', 'ledger.mjs')).href;
const LOCKER = `
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withLedger } from ${JSON.stringify(LOCKER_URL)};
export default {
  name: 'locker',
  events: ['turn.end'],
  async handle(event, ctx) {
    if (event.hold) {
      await withLedger(ctx.stateDir, () => {
        writeFileSync(join(ctx.stateDir, 'held'), 'held');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);
        return null;
      }, { lock: ctx.lock });
      return null;
    }
    const value = await withLedger(ctx.stateDir, (ledger) => ({
      ledger: { ...ledger, reported: ['replacement'] },
      value: 'wrote',
    }), { lock: ctx.lock });
    return { context: String(value) };
  },
};
`;

test('a retired worker releases its ledger lock so a replacement worker can write', async () => {
  const r = await repo();
  const stateDir = stateDirOf(r);
  mkdirSync(stateDir, { recursive: true });
  const toolDir = join(r.dir, '.agents', 'harness', 'locker');
  mkdirSync(toolDir, { recursive: true });
  writeFileSync(join(toolDir, 'handler.mjs'), LOCKER);

  const first = await startWorker(toolDir, { tool: 'locker', loadBudgetMs: HANG_GUARD_MS });
  const [gen] = first.workerGens();
  const held = first.handle({ type: 'turn.end', hold: true }, context(r, { stateDir })).catch(() => {});
  try {
    await until(() => existsSync(join(stateDir, 'held')), 10000, 'the first worker holds the ledger lock');
    // Retiring the generation terminates the blocked worker and releases the lock it held. The host
    // pid of the worker is the test process's, so a pid-keyed local lock would stay live forever.
    await terminateWorker(gen);
    const second = await startWorker(toolDir, { tool: 'locker', loadBudgetMs: HANG_GUARD_MS });
    try {
      const out = await second.handle(
        { type: 'turn.end' },
        context(r, { stateDir, deadline: Date.now() + HANG_GUARD_MS }),
      );
      assert.deepEqual(out, { context: 'wrote' });
      assert.deepEqual(readLedger(stateDir).reported, ['replacement']);
    } finally {
      await second.close();
    }
  } finally {
    await first.close();
    await held;
  }
});

// The ledger's retry interval for a busy supervisor lock (`RETRY_MS` in lib/ledger.mts).
const LOCK_RETRY_MS = 20;

test('a contended supervisor lock is retried so the gate still denies within the wait', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  mkdirSync(stateDirOf(r), { recursive: true });
  const clock = fakeClock(Date.now());
  const handler = createRuleEngineHandler({ clock });
  // The supervisor's lock, busy with another dispatch until the test frees it.
  let busy = true;
  let attempts = 0;
  const lock = {
    acquire: async () => {
      attempts += 1;
      return busy ? null : { release: async () => {} };
    },
  };
  const commit = (message: string) =>
    call(handler, r, shellBefore(`git commit -m "${message}"`), { lock, deadline: clock.now() + 5000 });

  let settled = false;
  const first = commit('x').finally(() => (settled = true));
  await until(() => attempts > 0, HANG_GUARD_MS, 'the gate to ask for the busy lock');
  await clock.advance(LOCK_RETRY_MS);
  assert.equal(attempts, 2, 'a busy lock is asked for again after the retry interval');
  assert.equal(settled, false, 'the gate is not skipped while the lock is busy');
  assert.equal(existsSync(ledgerPath(r)), false, 'nothing is written without the lock');
  busy = false;
  await clock.advance(LOCK_RETRY_MS);
  assert.equal(settled, true, 'the next retry wins the freed lock');
  assert.deepEqual(await first, { deny: 'Commit types.' });
  assert.equal(storedLedger(r).entries['commit.md'].state, 'pending', 'the denial is recorded under the lock');

  assert.equal(await commit('y'), null, 'the retry passes');
  assert.equal(storedLedger(r).entries['commit.md'].state, 'delivered');
});

test('a denial recorded after a compaction is confirmed by its retry in the same generation', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  // Pin the clock: the compaction, the denial and the retry all land in the same millisecond, so an
  // equal-timestamp regression would turn the retry into a second denial.
  const real = Date.now;
  const frozen = real.call(Date);
  Date.now = () => frozen;
  try {
    await call(h, r, compact());
    assert.deepEqual(await call(h, r, shellBefore('git commit -m "x"')), { deny: 'Commit types.' });
    assert.equal(storedLedger(r).entries['commit.md'].generation, 1, 'recorded at the post-compaction generation');
    assert.equal(await call(h, r, shellBefore('git commit -m "y"')), null, 'the retry in the same generation passes');
    assert.equal(storedLedger(r).entries['commit.md'].state, 'delivered');
  } finally {
    Date.now = real;
  }
});

test('release removes only a lock it still owns', async () => {
  const r = await repo();
  const lock = await acquireLedgerLock(stateDirOf(r));
  assert.ok(lock);
  // Another dispatch takes the lock over: the file is renamed away and a new owner claims the path.
  renameSync(lock.path, `${lock.path}.taken`);
  writeFileSync(lock.path, lockFile('other'));
  lock.release();
  assert.ok(existsSync(lock.path), 'the new owner keeps its lock');
  rmSync(`${lock.path}.taken`, { force: true });
  rmSync(lock.path, { force: true });
});

test('a broken ledger.json is left alone by an aborted startup', async () => {
  const r = await repo();
  mkdirSync(stateDirOf(r), { recursive: true });
  writeFileSync(ledgerPath(r), '{ not json');
  const controller = new AbortController();
  controller.abort();
  assert.equal(await call(h, r, sessionStart(), { signal: controller.signal }), null);
  assert.equal(readFileSync(ledgerPath(r), 'utf8'), '{ not json');
});

test('a broken ledger.json is repaired by an event that records nothing', async () => {
  const r = await repo({ '.agents/hooked-rules/commit.md': RULE(`gates: ["${COMMIT_FILE}"]`, 'Commit types.\n') });
  mkdirSync(stateDirOf(r), { recursive: true });
  writeFileSync(ledgerPath(r), '{ not json');
  assert.equal(await call(h, r, shellAfter('echo hi')), null);
  const stored = storedLedger(r);
  assert.equal(stored.version, 1);
  assert.equal(stored.generation, 0);
  assert.deepEqual(stored.entries, {});
});

test('a broken ledger.json is left alone by a call that was aborted', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
  mkdirSync(stateDirOf(r), { recursive: true });
  writeFileSync(ledgerPath(r), '{ not json');
  const controller = new AbortController();
  controller.abort();
  assert.equal(await call(h, r, skill('s'), { signal: controller.signal }), null);
  assert.equal(readFileSync(ledgerPath(r), 'utf8'), '{ not json');
});

test('a startup report waits for the lock instead of being shown twice', async () => {
  const r = await repo({
    '.agents/hooked-rules/bad.md': RULE(['skills: ["s"]', 'when: "x"'].join('\n'), 'Bad.\n'),
  });
  mkdirSync(stateDirOf(r), { recursive: true });
  const held = holdLock(r);
  try {
    assert.equal(await call(h, r, sessionStart()), null, 'no report without the lock');
  } finally {
    rmSync(held, { recursive: true, force: true });
  }
  const first = await call(h, r, sessionStart());
  assert.ok(first?.context?.includes('.agents/hooked-rules/bad.md'));
  assert.equal(await call(h, r, sessionStart()), null, 'the deferred report is shown once');
});

test('a compaction that was aborted or is past its deadline does not bump the generation', async () => {
  const controller = new AbortController();
  controller.abort();
  const cases: [any, ContextOptions][] = [
    [compact(), { signal: controller.signal }],
    [compact(), { deadline: Date.now() - 1 }],
    [sessionStart(true), { signal: controller.signal }],
    [sessionStart(true), { deadline: Date.now() - 1 }],
  ];
  for (const [event, opts] of cases) {
    const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
    assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
    assert.equal(await call(h, r, event, opts), null);
    assert.equal(storedLedger(r).generation, 0, `${event.type} did not bump`);
    assert.equal(storedLedger(r).entries['apply.md'].state, 'delivered');
    assert.equal(await call(h, r, skill('s')), null, 'the rule stays delivered');
  }
});

test('a compaction logs only a timestamp sampled before its final deadline check', async () => {
  for (const event of [compact(), sessionStart(true)]) {
    const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["s"]', 'Apply.\n') });
    assert.deepEqual(await call(h, r, skill('s')), { context: 'Apply.' });
    const before = readFileSync(ledgerPath(r), 'utf8');
    const real = Date.now;
    const start = real.call(Date);
    // The first check, the value sampled for the payload and the final check read the clock in turn.
    // All three are before the deadline, so the line keeps the sampled value, never the later reading.
    const stamps = [start, start + 10, start + 40];
    let reads = 0;
    Date.now = () => stamps[Math.min(reads++, stamps.length - 1)];
    try {
      assert.equal(await call(h, r, event, { deadline: start + 50 }), null);
    } finally {
      Date.now = real;
    }
    const lines = readFileSync(join(stateDirOf(r), COMPACTIONS_FILE), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '');
    assert.deepEqual(lines, [String(start + 10)], `${event.type} logged the sampled time, never a later one`);
    assert.equal(readFileSync(ledgerPath(r), 'utf8'), before, `${event.type} wrote no ledger`);

    // The final check reads the clock itself: a reading past the deadline stops the append.
    let late = 0;
    const passing = [start, start + 10, start + 99];
    Date.now = () => passing[Math.min(late++, passing.length - 1)];
    try {
      assert.equal(await call(h, r, event, { deadline: start + 50 }), null);
    } finally {
      Date.now = real;
    }
    assert.equal(
      readFileSync(join(stateDirOf(r), COMPACTIONS_FILE), 'utf8'),
      `${start + 10}\n`,
      `${event.type} logged nothing past its deadline`,
    );
  }
});

test('an expired startup stops at its final guard instead of repairing a corrupt ledger', async () => {
  const r = await repo(); // no rule files, so there is no fresh issue to report
  const real = Date.now;
  const reset = () => {
    mkdirSync(stateDirOf(r), { recursive: true });
    writeFileSync(ledgerPath(r), '{ not json');
  };

  // Count the clock reads of a repairing startup. The last one is the final guard before the write.
  reset();
  let reads = 0;
  Date.now = () => {
    reads += 1;
    return real.call(Date);
  };
  try {
    assert.equal(await call(h, r, sessionStart(), { deadline: real.call(Date) + 60000 }), null);
  } finally {
    Date.now = real;
  }
  assert.equal(storedLedger(r).version, 1, 'the far-deadline startup repaired the corrupt ledger');

  // Now every read but the final guard is early, so the deadline passes inside the write section.
  reset();
  let calls: any = 0;
  const start = real.call(Date);
  Date.now = () => {
    calls += 1;
    return calls < reads - 1 ? start : start + 100;
  };
  try {
    assert.equal(await call(h, r, sessionStart(), { deadline: start + 50 }), null);
  } finally {
    Date.now = real;
  }
  assert.equal(calls, reads - 1, 'the call reached the final guard, the only read past the deadline');
  assert.equal(readFileSync(ledgerPath(r), 'utf8'), '{ not json', 'the expiry stopped the repair');
});

test('an unreadable rules folder fails open with the manual notice at the next session start', async (t) => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root reads a 0o000 folder');
    return;
  }
  const r = await repo({ '.agents/hooked-rules/a.md': RULE('skills: ["s"]', 'A.\n') });
  const dir = join(r.dir, '.agents', 'hooked-rules');
  chmodSync(dir, 0o000);
  try {
    await assert.rejects(call(h, r, sessionStart()), /\.agents\/hooked-rules cannot be read/);
    const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [h] }).dispatch(sessionStart(), {
      sessionId: 's1',
      agentId: 'main',
    });
    assert.equal(out.outcomes['rule-engine'], 'failed');
    assert.match(out.notices[0], /\.agents\/hooked-rules cannot be read/);
    assert.ok(out.notices[0].includes(h.manual), 'the notice names the hand-read manual');
  } finally {
    chmodSync(dir, 0o755);
  }
});

test('a rules path that is not a directory rejects so every event fails open with the manual notice', async () => {
  const r = await repo();
  mkdirSync(join(r.dir, '.agents'), { recursive: true });
  writeFileSync(join(r.dir, RULES_DIR), 'not a directory\n');
  for (const event of [skill('s'), shellBefore('git commit -m "x"'), prompt('/s'), sessionStart()]) {
    await assert.rejects(call(h, r, event), /\.agents\/hooked-rules is not a directory/, event.type);
  }
  const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [h] }).dispatch(skill('s'), {
    sessionId: 's1',
    agentId: 'main',
  });
  assert.equal(out.deny, undefined, 'the host call is not denied');
  assert.equal(out.outcomes['rule-engine'], 'failed');
  assert.match(out.notices[0], /\.agents\/hooked-rules is not a directory/);
  assert.ok(out.notices[0].includes(h.manual), 'the fail-open notice names the hand-read manual');
});

test('a rule with requires and exempt loads instead of being a load error', async () => {
  const r = await repo({
    '.agents/hooked-rules/push.md': RULE(
      [`gates: ["${PUSH_FILE}"]`, 'requires: ["verify-pass"]', 'exempt: ["--dry-run"]'].join('\n'),
      'Push rules.\n',
    ),
  });
  const { rules, errors } = loadRules(r.dir);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    rules.map((rule: any) => rule.name),
    ['push.md'],
  );
  assert.deepEqual(rules[0].requires, ['verify-pass']);
  assert.deepEqual(
    rules[0].exempt.map((pattern: any) => pattern.source),
    ['--dry-run'],
  );
});

test('a missing rules folder means no rules and no error', async () => {
  const r = await repo();
  assert.equal(await call(h, r, sessionStart()), null);
  assert.equal(await call(h, r, shellBefore('git commit -m "x"')), null);
  assert.equal(await call(h, r, skill('s')), null);
  assert.equal(existsSync(ledgerPath(r)), false);
});

function installedOptions(repoRoot: string) {
  const config = JSON.parse(readFileSync(join(repoRoot, '.agents/harness.json'), 'utf8'));
  return ruleOptions(config['rule-engine'], shippedSet());
}

// This repository onboards its own rules (design D9, "Hooked rules installed in this repository").
test("this repository's rules load and its harness command matches the build", () => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const { rules, errors } = loadRules(repoRoot, installedOptions(repoRoot));
  assert.deepEqual(errors, []);
  const tools = rules.find((rule: any) => rule.name === 'repo-harness-tools.md');
  assert.ok(tools, 'repo-harness-tools.md loads');
  const [pattern] = tools.commands;
  assert.equal(pattern.regex.test('pnpm run build'), true);
  assert.equal(pattern.regex.test('pnpm build'), true);
  assert.equal(pattern.regex.test('pnpm run build:check'), false);
  const finalize = rules.find((rule: any) => rule.name === 'superspec-finalize.md');
  assert.ok(finalize, 'superspec-finalize.md loads');
  assert.deepEqual(finalize.stops, ['superspec-finalize-pending']);
  assert.deepEqual(finalize.skills, ['openspec-apply-change', 'openspec-verify-change', 'openspec-archive-change']);
  const conductor = rules.find((rule: any) => rule.name === 'conductor-run.md');
  assert.ok(conductor, 'conductor-run.md loads');
  assert.deepEqual(conductor.stops, ['conductor-phase-open']);
  assert.deepEqual(conductor.skills, []);
  assert.match(conductor.body, /Ending the turn is the correct way to wait for work whose end the host reports/);
  assert.ok(conductor.body.includes('run_in_background: false'));
  assert.match(conductor.body, /On Claude Code, start host subagents in the foreground/);
  assert.ok(conductor.body.includes('a subagent still running after its call'));
  assert.ok(conductor.body.includes('a background command on Claude Code'));
  assert.ok(!conductor.body.includes('pull request T3 watches'));
  assert.match(conductor.body, /the schema's own waits are not polling/);
  assert.match(conductor.body, /this stop comes once per phase/);
  assert.match(conductor.body, /does not hold a turn while host subagents run/);
  for (const poll of ['`sleep`', '`git log`', '`gh pr checks`']) assert.ok(conductor.body.includes(poll), poll);
  assert.match(conductor.body, /say what you wait for, record `waiting` as `task-run` says and end the turn again/);
  const taskRun = readFileSync(join(repoRoot, 'modules/execution/skills/task-run/SKILL.md'), 'utf8');
  const waiting = [
    '## Wait by ending the turn',
    '`waiting`',
    'host subagents run',
    'run_in_background: false',
    'a subagent still running after its call',
    '`sleep 60`',
    'Wait only for required checks',
  ];
  for (const phrase of waiting) assert.ok(taskRun.includes(phrase), phrase);
  assert.ok(taskRun.trimEnd().split('\n').length <= 85, 'task-run stays at most 85 lines');
  const file = readFileSync(join(repoRoot, 'modules/execution/rules/conductor-run.md'), 'utf8');
  const skill = readFileSync(
    join(repoRoot, 'modules/execution/skills/agent-harness-conductor-guards/SKILL.md'),
    'utf8',
  );
  const lead = 'enables the shipped rule `conductor-run` ([Shipped rules](#shipped-rules)):\n\n```markdown\n';
  const start = skill.indexOf(lead);
  assert.ok(start >= 0, 'the example block is found');
  const example = skill.slice(start + lead.length, skill.indexOf('\n```', start + lead.length));
  assert.equal(example, file.trimEnd());
});

// The repository push rule (design D7): its gate and its exempt pattern decide which commands need
// the verify-pass proof, before any proof is resolved.
test('the repository push rule applies only to a real git push', () => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const { rules, errors } = loadRules(repoRoot, installedOptions(repoRoot));
  assert.deepEqual(errors, []);
  const push = rules.find((rule: any) => rule.name === 'push-verified.md');
  assert.ok(push, 'push-verified.md loads');
  assert.deepEqual(push.requires, ['verify-pass']);
  const applies = [
    'git push',
    'sudo git push',
    'git -C "my dir" push',
    'nice -n 10 git push',
    'timeout 60 git push',
    'x && git push',
  ];
  for (const command of applies) {
    assert.deepEqual(requiredRules([push], command), [push], command);
  }
  // A commit message that only mentions a push, and a stash push, are not the push subcommand.
  const message = ['git', 'commit', '-m', '"gate', 'push"'].join(' ');
  const doesNotApply = [message, 'git stash push -m x', 'git log --grep push', 'git push --dry-run', 'git push -n'];
  for (const command of doesNotApply) {
    assert.deepEqual(requiredRules([push], command), [], command);
  }
});

test('the rules that stop once deny their command', () => {
  for (const [name, command] of [
    ['search-first.md', 'grep -rn foo .'],
    ['repo-harness-event-contract.md', 'node scripts/harness-contract.mts acknowledge --note "x"'],
    ['superspec-reminder.md', 'gh pr create --fill'],
  ]) {
    const out = decide([repoRule(name!)], empty(), shellBefore(command));
    assert.equal(typeof out.result?.deny, 'string', name);
  }
});
