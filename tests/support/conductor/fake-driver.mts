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
export function drive(
  input: RunInput,
  runId: string,
  deps: Deps,
  store: LedgerStore,
  script: Script,
  journal: Map<string, unknown> = new Map(),
): Promise<Driven> {
  return driveOps(taskRun(input, runId, deps), store, script, journal);
}

/** Drives any generator of ops as `drive` does; a name used twice in one drive throws, as the engine's journal would replay it. */
export async function driveOps(
  gen: Generator<Op, RunEnd, unknown>,
  store: LedgerStore,
  script: Script,
  journal: Map<string, unknown> = new Map(),
): Promise<Driven> {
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
    if (driven.names.includes(op.name)) throw new Error(`fake driver: op name ${op.name} used twice`);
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
  model: string;
  /** The switch attempt whose fresh-session message the thread answered `ready`; null for no messages. */
  switch: number | null;
  /** How many looks after the Run thread write still find a turn running. */
  busyLooks: number;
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

/** The fresh-session message of switch `k` and the reply `ready`. */
function switchMessages(k: number | null): { role: string; text: string }[] {
  if (k === null) return [];
  const text = `The implement phase starts.\n\nRun: ${RUN_ID}\nSwitch: ${RUN_ID} switch ${k}`;
  return [
    { role: 'user', text },
    { role: 'assistant', text: 'ready' },
  ];
}

/**
 * Once the Run thread is written, each look uses up one of `busyLooks` and finds a turn running.
 * It counts every `thread show` from then on: the idle tests rely on no other `thread show` before `idle-1-1`.
 */
function threadShowReply(thread: ShownThread, state: FakeBoardState) {
  return () => {
    const busy = state.item.fields.runThread !== null && thread.busyLooks > 0;
    if (busy) thread.busyLooks -= 1;
    const { switch: k, busyLooks: _, ...shown } = thread;
    return {
      stdout: JSON.stringify({
        thread: {
          ...shown,
          threadId: thread.id,
          archived: false,
          providerInstanceId: 'claudeAgent',
          activeRunId: busy ? 'busy-run' : null,
        },
        messages: switchMessages(k),
      }),
    };
  };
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
  const thread: ShownThread = {
    id: THREAD,
    title: 'o/r#7 attempt 1',
    branch: BRANCH,
    model: 'm',
    switch: null,
    busyLooks: 0,
  };
  const gh = fakeGitHub(state);
  const t3 = fakeCaller([
    [/^thread list/, { stdout: '[]' }],
    [/^thread show/, threadShowReply(thread, state)],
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

/** The implement model of `README`, as the switcher reads it back with `effort`. */
export const IMPLEMENT_MODEL = 'claude-opus-5-5';

/** A switcher that configured the implement model with `effort`, sent the message and saw the turn end. */
export function switchOk(effort = 'high', over: Record<string, unknown> = {}): AgentOutcome<unknown> {
  const readBack = { instanceId: 'claudeAgent', model: IMPLEMENT_MODEL, options: { effort } };
  return { outcome: 'done', value: { configured: true, readBack, sent: true, ended: true, detail: '', ...over } };
}

/** An implement turn's `done` with `head` and the pull request `url`, in thread `THREAD`. */
export function implementDone(url: string, head: string = HEAD): AgentOutcome<unknown> {
  const value = { kind: 'done', phase: 'implement', head, pullRequest: url };
  return { outcome: 'done', value, thread: { id: THREAD }, threadId: THREAD };
}

/** A world whose plan turn passes `check-1` at `HEAD` and whose thread answered switch `k` on the implement model. */
export function switchWorld(k = 1): RunWorld {
  const w = runWorld();
  w.state.hooks = {
    ref: (s) => {
      if (s.item.fields.runThread !== null) s.heads[BRANCH] = HEAD;
    },
  };
  w.state.compare[BRANCH] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
  };
  w.thread.model = IMPLEMENT_MODEL;
  w.thread.switch = k;
  return w;
}

/** Adds hook `name` to the world; a hook already under that name still runs first. */
export function addHook(w: RunWorld, name: string, run: (s: FakeBoardState) => void): RunWorld {
  const before = w.state.hooks?.[name];
  w.state.hooks = {
    ...w.state.hooks,
    [name]: (s) => {
      before?.(s);
      run(s);
    },
  };
  return w;
}
