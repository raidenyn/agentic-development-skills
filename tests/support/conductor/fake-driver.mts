import { readFile } from 'node:fs/promises';
import { runOwned } from '../../../src/conductor/lib/claim.mts';
import type {
  AgentOutcome,
  AskAnswer,
  Deps,
  LedgerStore,
  Op,
  RunEnd,
  RunInput,
  Standing,
} from '../../../src/conductor/lib/conductor.types.mts';
import { taskRun } from '../../../src/conductor/task-run.mts';
import { boardState, type FakeBoardState, fakeGitHub } from './fake-github.mts';
import { fakeCaller, fakeClock, fakeStore } from './fakes.mts';

export interface Script {
  /** By op name, e.g. `turn-1`, `switch-1`. */
  agent: Record<string, AgentOutcome<unknown>>;
  ask?: Record<string, AskAnswer | null>;
  /** A signal's JSON value, or null for a timeout. */
  wait?: Record<string, unknown>;
  prWait?: Record<string, Standing | null>;
  /** Stop before yielding this name. */
  until?: string;
}
export interface Driven {
  names: string[];
  ops: Op[];
  end: RunEnd | null;
  journal: Map<string, unknown>;
}

type Named = Exclude<Op, { op: 'name' } | { op: 'stop' }>;

function scripted<T>(table: Record<string, T> | undefined, name: string): T {
  if (table === undefined || !(name in table)) throw new Error(`fake driver: no script for ${name}`);
  return table[name] as T;
}

/** Runs a step or an owned op for real; answers the rest from the script. */
async function answer(op: Named, store: LedgerStore, script: Script): Promise<unknown> {
  switch (op.op) {
    case 'step':
      return op.run();
    case 'owned':
      return runOwned(store, op.guard, op.check, op.intent, op.write, op.record);
    case 'agent':
      return scripted(script.agent, op.name);
    case 'ask':
      return scripted(script.ask, op.name);
    case 'wait':
      return scripted(script.wait, op.name);
    case 'prWait':
      return scripted(script.prWait, op.name);
    case 'sleep':
      return undefined;
  }
}

/** Runs `step` closures and `owned` ops (through runOwned on `store`, with the op's `record`) for real, answers the rest from `script`; an unscripted name throws, except: `sleep` resolves `undefined` with no script entry, `name` resolves `undefined` and is not added to `names`, and `stop` sets `end` to `{outcome: 'stopped', reason}` and ends the drive. */
export async function drive(
  input: RunInput,
  runId: string,
  deps: Deps,
  store: LedgerStore,
  script: Script,
  journal: Map<string, unknown> = new Map(),
): Promise<Driven> {
  const gen = taskRun(input, runId, deps);
  const driven: Driven = { names: [], ops: [], end: null, journal: new Map(journal) };
  let last: unknown;
  for (;;) {
    const next = gen.next(last);
    if (next.done) return { ...driven, end: next.value };
    const op = next.value;
    last = undefined;
    if (op.op !== 'name' && op.op !== 'stop' && op.name === script.until) return driven;
    driven.ops.push(op);
    if (op.op === 'stop') return { ...driven, end: { outcome: 'stopped', reason: op.reason } };
    if (op.op === 'name') continue;
    driven.names.push(op.name);
    last = driven.journal.has(op.name) ? driven.journal.get(op.name) : await answer(op, store, script);
    driven.journal.set(op.name, last);
  }
}

// ---- the world a run is driven in ----

export const READY = '2026-12-13T04:19:46Z';
export const RUN_ID = 'run-1';
export const THREAD = 'thread-1';
export const HEAD = 'a'.repeat(40);
export const BRANCH = 'feat/7-add-a-greet-function';
export const CLOCK = '2026-12-13T07:00:00.000Z';
export const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'model.plan: claudeAgent/claude-opus-5-5#high',
  'model.review: claudeAgent/claude-opus-5-5#high',
  'model.implement: claudeAgent/claude-opus-5-5#high',
  'model.switch: claudeAgent/claude-haiku-5-5#low',
  '```',
].join('\n');

const TEMPLATES = new URL('../../../skills/project-conductor/templates', import.meta.url).pathname;
const FIXTURES = new URL('../fixtures/conductor/', import.meta.url);

/** What `t3 thread show` reports; the test may change it before the call. */
export interface ShownThread {
  id: string;
  title: string;
  branch: string;
}

export interface RunWorld {
  state: FakeBoardState;
  gh: ReturnType<typeof fakeGitHub>;
  t3: ReturnType<typeof fakeCaller>;
  git: ReturnType<typeof fakeCaller>;
  thread: ShownThread;
  deps: Deps;
  input: RunInput;
  store: ReturnType<typeof fakeStore>;
}

/** Issue `o/r#7`, Ready at `READY`, on a board this server conducts; nothing claimed yet. */
function readyState(): FakeBoardState {
  const state = boardState({ readme: README });
  state.repo = { ...state.repo, nameWithOwner: 'o/r', owner: 'o' };
  state.item.fields.status = { name: 'Ready', updatedAt: READY };
  state.item.issue.number = 7;
  state.item.issue.author = 'o';
  state.item.issue.body = '<!-- task: o/rfc/7 -->\nGoal: greet.';
  return state;
}

async function serveFile(path: string): Promise<string> {
  if (path === '/t3/userdata/environment-id') return 'env-1\n';
  const cache = /^\/t3\/caches\/([A-Za-z0-9_-]+)\.json$/.exec(path);
  if (cache !== null) return readFile(new URL(`snapshot-${cache[1]}.json`, FIXTURES), 'utf8');
  return readFile(path, 'utf8');
}

function threadShowReply(thread: ShownThread) {
  return () => ({
    stdout: JSON.stringify({
      thread: { ...thread, threadId: thread.id, archived: false, providerInstanceId: 'claudeAgent', model: 'm' },
      messages: [],
    }),
  });
}

/** A fake GitHub, `t3` and `git` for the issue, the real templates, the snapshot fixtures and a fixed clock. */
export function runWorld(): RunWorld {
  const state = readyState();
  const input: RunInput = {
    board: 'https://github.com/orgs/o/projects/1',
    repo: 'o/r',
    issue: 7,
    attempt: 1,
    ready: READY,
    project: '/work/r',
  };
  const thread: ShownThread = { id: THREAD, title: 'o/r#7 attempt 1', branch: BRANCH };
  const gh = fakeGitHub(state);
  const t3 = fakeCaller([
    [/^thread list/, { stdout: '[]' }],
    [/^thread show/, threadShowReply(thread)],
  ]);
  const git = fakeCaller([[/remote get-url origin/, { stdout: 'https://github.com/o/r.git\n' }]]);
  const deps: Deps = {
    gh,
    git,
    t3,
    readFile: serveFile,
    now: fakeClock(CLOCK),
    t3Home: '/t3',
    templatesDir: TEMPLATES,
  };
  return { state, gh, t3, git, thread, deps, input, store: fakeStore() };
}

/** Drives the world's run with `script`, and with `journal` when it replays. */
export function driveWorld(w: RunWorld, script: Script, journal?: Map<string, unknown>): Promise<Driven> {
  return drive(w.input, RUN_ID, w.deps, w.store, script, journal);
}

/** A plan turn's `done` with `head`, in thread `THREAD`. */
export function planDone(head: string = HEAD): AgentOutcome<unknown> {
  return { outcome: 'done', value: { kind: 'done', phase: 'plan', head }, thread: { id: THREAD }, threadId: THREAD };
}
