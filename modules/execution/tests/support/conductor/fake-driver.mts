import { readFile } from 'node:fs/promises';
import { finishRun } from '../../../src/conductor/engine.mts';
import type {
  AgentOutcome,
  Deps,
  Io,
  ItemKind,
  Op,
  OrdinaryInput,
  RunEnd,
  RunInfo,
  RunsQuery,
  Store,
} from '../../../src/conductor/lib/conductor.types.mts';
import { startItem } from '../../../src/conductor/start-run.mts';
import { boardState, type FakeBoardState, fakeGitHub, type FakePr } from './fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from './fakes.mts';

export interface Script {
  /** By op name, e.g. `keeper settle`. */
  agent: Record<string, AgentOutcome<unknown>>;
}
export interface Driven {
  names: string[];
  ops: Op[];
  end: RunEnd | null;
  journal: Map<string, unknown>;
}

type Named = Exclude<Op, { op: 'name' } | { op: 'stop' } | { op: 'skip' } | { op: 'within' }>;

function scripted<T>(table: Record<string, T>, name: string): T {
  if (!(name in table)) throw new Error(`fake driver: no script for ${name}`);
  return table[name] as T;
}

/** The io a drive without a world hands its steps. */
const NO_IO: Io = {
  store: {
    get: async () => null,
    put: async () => null,
    delete: async () => null,
    update: async () => null,
    entries: async () => [],
  },
  runs: async () => [],
};

/** Runs a step for real and answers an agent turn from the script; the ops of other runs need `driveBoard`. */
async function answer(op: Named, script: Script, io: Io): Promise<unknown> {
  if (op.op === 'step') return op.run(io);
  if (op.op === 'agent') return scripted(script.agent, op.name);
  if (op.op === 'sleep') return undefined;
  throw new Error(`fake driver: ${op.op} needs driveBoard`);
}

/** The decision one op of a drive leads to: end, or feed a value back. */
type Decision = { kind: 'end'; end: RunEnd } | { kind: 'value'; value: unknown };

/** Takes one op: records it, answers it from the journal or the script; throws on a repeated name. */
async function take(op: Exclude<Op, { op: 'within' }>, script: Script, driven: Driven, io: Io): Promise<Decision> {
  driven.ops.push(op);
  if (op.op === 'stop') return { kind: 'end', end: { outcome: 'stopped', reason: op.reason } };
  if (op.op === 'skip') return { kind: 'end', end: { outcome: 'skipped', reason: op.reason } };
  if (op.op === 'name') return { kind: 'value', value: undefined };
  if (driven.names.includes(op.name)) throw new Error(`fake driver: op name ${op.name} used twice`);
  driven.names.push(op.name);
  const value = driven.journal.has(op.name) ? driven.journal.get(op.name) : await answer(op, script, io);
  driven.journal.set(op.name, value);
  return { kind: 'value', value };
}

/**
 * Drives one generator of ops: its steps run for real, a name in `journal` answers its recorded value, and a name used
 * twice throws, as the engine's journal would replay it. `within` runs its body as the next frame.
 */
export async function driveOps(
  gen: Generator<Op, unknown, unknown>,
  script: Script = { agent: {} },
  journal: Map<string, unknown> = new Map(),
  io: Io = NO_IO,
): Promise<Driven> {
  const driven: Driven = { names: [], ops: [], end: null, journal: new Map(journal) };
  const stack: Frame[] = [{ gen, last: undefined }];
  for (;;) {
    const frame = stack[stack.length - 1]!;
    const next = frame.gen.next(frame.last);
    if (next.done) {
      stack.pop();
      if (stack.length === 0) return { ...driven, end: next.value as RunEnd };
      stack[stack.length - 1]!.last = next.value;
      continue;
    }
    if (next.value.op === 'within') {
      driven.ops.push(next.value);
      stack.push({ gen: next.value.body(), last: undefined });
      continue;
    }
    const decision = await take(next.value, script, driven, io);
    if (decision.kind === 'end') return { ...driven, end: decision.end };
    frame.last = decision.value;
  }
}

// ---- the world a start run is driven in ----

export const READY = '2026-12-13T04:19:46Z';
export const RUN_ID = 'run-1';
export const HEAD = 'a'.repeat(40);
export const BRANCH = 'feat/7-add-a-greet-function';
export const ITEM_BRANCH = 'chore/7-add-a-greet-function';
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

/** The T3 project of the board world's repository. */
export const PROJECT_ID = 'project-1';

const TEMPLATES = new URL('../../../skills/project-conductor/templates', import.meta.url).pathname;
const FIXTURES = new URL('../fixtures/conductor/', import.meta.url);

/** The board world with one Ready issue and the payload of its start run. */
export interface RunWorld extends BoardWorld {
  input: OrdinaryInput;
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

/** The secret file of a world that has none: the open fails as the real one does when the file is absent. */
const missingFile = async (): Promise<never> => {
  throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
};

/** A world of one Ready task `o/r#7`: the fake GitHub, `t3` and `git`, the real templates and the snapshot fixtures. */
export function runWorld(): RunWorld {
  const input: OrdinaryInput = {
    board: 'https://github.com/orgs/o/projects/1',
    repo: 'o/r',
    issue: 7,
    attempt: 1,
    ready: READY,
    project: '/work/r',
  };
  return Object.assign(boardWorld(readyState()), { input });
}

/** A world of one Ready item run: a planning or an outline item, or a plan item when `kind` is `close`. */
export function itemWorld(kind: ItemKind = 'planning'): RunWorld {
  const w = runWorld();
  if (kind === 'planning') w.state.item.fields.phase = { name: 'Planning' };
  else if (kind === 'outline') w.state.item.fields.phase = { name: 'Outline' };
  else w.state.item.issue.body = '<!-- plan: o/rfc -->\nPlan.';
  return w;
}

/** The change folder of `planWorld`. */
export const CHANGE_FOLDER = 'openspec/changes/greet/';

/** A world whose task `o/r#7` is claimed and whose idle thread `mcp:1` pushed a complete plan at `HEAD`. */
export function planWorld(): RunWorld {
  const w = runWorld();
  const { item } = w.state;
  item.fields = {
    ...item.fields,
    status: { name: 'In progress', updatedAt: READY },
    attempt: { number: 1 },
    runPhase: { name: 'plan' },
    runThread: { text: 'mcp:1' },
  };
  item.issue.assignees = ['agent-bot'];
  item.issue.linkedBranches = [BRANCH];
  w.state.heads[BRANCH] = HEAD;
  const files = ['.openspec.yaml', 'tasks.md', 'plan.md'].map((name) => ({
    filename: `${CHANGE_FOLDER}${name}`,
    status: 'added',
  }));
  w.state.compare[BRANCH] = { aheadBy: 1, files };
  w.state.fileText[`${CHANGE_FOLDER}.openspec.yaml`] = 'schema: superspec\n';
  w.store.values.set('project-conductor/project/o/r', { folder: '/work/r' });
  w.localBranches.set(BRANCH, '/t3/w/mcp:1');
  w.threads.set('mcp:1', fakeThread({ id: 'mcp:1', title: 'o/r#7 attempt 1', branch: BRANCH }));
  return w;
}

/** An agent script that answers every turn with `answer(name)`, for a test that does not know the op names beforehand. */
export function anyAgent(answer: (name: string) => AgentOutcome<unknown>): Record<string, AgentOutcome<unknown>> {
  return new Proxy({} as Record<string, AgentOutcome<unknown>>, {
    get: (_target, name) => answer(String(name)),
    has: () => true,
  });
}

/** One generator of any kind, driven as a run of the world: its value, the op names and the ops it yielded. */
export async function driveScript<T>(
  world: BoardWorld,
  gen: Generator<Op, T, unknown>,
  script: Script = { agent: {} },
): Promise<{ value: T; names: string[]; ops: Op[]; journal: Map<string, unknown> }> {
  const driven = await driveOps(gen, script, new Map(), ioOf(world));
  return { value: driven.end as unknown as T, names: driven.names, ops: driven.ops, journal: driven.journal };
}

/** Drives the world's start run, with `journal` when it replays. */
export function driveWorld(w: RunWorld, journal?: Map<string, unknown>): Promise<Driven> {
  return driveOps(startItem(w.input, RUN_ID, w.deps), { agent: {} }, journal, ioOf(w));
}

/** The review body of a pull request the care reads find reviewed at `HEAD`. */
export const REVIEWED = `Summary\n\nHead review: Claude Opus, clean, head ${HEAD}\n`;

/** The open closing pull request #9 at `HEAD`, reviewed, with auto-merge on. */
export function carePr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    body: REVIEWED,
    url: 'https://github.com/o/r/pull/9',
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    headRefOid: HEAD,
    autoMergeRequest: { enabledAt: '2026-12-13T08:00:00Z' },
    ...over,
  };
}

// ---- the board a tick drives: pools, runs and store ----

/** The primitives the fake can be told to fail; a failure comes back as `{ failed }`, never as a pause. */
export type FailName = 'runs' | 'start' | 'cancel' | 'cancel-false' | 'cancel-late' | 'store';

/** A run as the fake lists it and as its end is recorded; `cancelled` is outside `RunEnd`. */
export type FakeEnd = RunEnd | { outcome: 'cancelled'; reason: string };
export interface FakeRun {
  id: string;
  workflow: string;
  key: string;
  title: string;
  status: string;
  detail?: string;
  tags: string[];
  startedAt: string;
  endedAt?: string;
  end: FakeEnd | null;
  /** The result the run recorded at its end, as `t3 workflow show --json` reports it; none when absent. */
  result?: unknown;
  /** The engine's retry count, as `t3 workflow show --json` reports it; none when absent. */
  pauses?: number;
  /** The engine's next automatic resume, `null` once the retries are used up; none when absent. */
  resumesAt?: string | null;
  /** The time of the run's last failed step; the run's start when absent. */
  updatedAt?: string;
}

/** One thread of the board world, as `t3 thread show` reports it and as `t3 thread send` changes it. */
export interface FakeThread {
  id: string;
  title: string;
  branch: string | null;
  /** The thread's own status: `running`, `idle` or `stopped`. */
  status: string;
  settled: boolean;
  archived: boolean;
  worktreePath: string | null;
  projectId: string;
  providerInstanceId: string;
  model: string;
  activeRunId: string | null;
  /** How many requests the thread waits on, as a thread waiting for an answer holds; none unless a test says so. */
  pendingRequestCount?: number;
  /** How many background tasks the thread holds; none unless a test says so. */
  pendingBackgroundTasks?: number;
  /** The times the thread did something; the newest of them and of its turns is its `updatedAt`. */
  activity?: string[];
  /** The thread's turns, oldest first; the newest one that failed, runs or stopped is the status of an idle thread. */
  turns?: { status: 'done' | 'failed' | 'running' | 'stopped'; startedAt?: string; endedAt?: string }[];
  /** The pull requests the thread watches, as `t3 thread show --json` lists them; none unless a test says so. */
  pullRequests?: { number: number; url?: string; state?: string }[];
  /** Messages sent while the thread is busy, which `t3 thread show` does not show until its turn ends. */
  queued?: { role: 'user' | 'assistant' | 'system'; text: string }[];
  messages: { role: 'user' | 'assistant' | 'system'; text: string }[];
  /** `t3 thread show` exits 1 for this thread, as for one this server cannot reach. */
  unreadable?: boolean;
}

/** A thread the board world holds: live by default; `settled` and `archived` are the states the tick tells apart. */
export function fakeThread(over: Partial<FakeThread> & { id: string }): FakeThread {
  return {
    title: over.id,
    branch: null,
    status: 'idle',
    settled: false,
    archived: false,
    worktreePath: null,
    projectId: PROJECT_ID,
    providerInstanceId: 'claudeAgent',
    model: 'claude-opus-5-5',
    activeRunId: null,
    messages: [],
    ...over,
  };
}

/** The world a tick is driven in: a JSON store, the run list, the pools, the GitHub state and the threads. */
export interface BoardWorld {
  store: ReturnType<typeof fakeKeyStore>;
  runs: Map<string, FakeRun>;
  /** The generator of a run this world starts, by its key, given the run's id; a run without one stays queued. */
  starting: Map<string, (runId: string) => Generator<Op, RunEnd, unknown>>;
  failures: Set<FailName>;
  answers: Script;
  counter: number;
  /** Every coroutine, the scripts and the runs they started. */
  cos: Map<string, Co>;
  holders: Map<string, string>;
  queues: Map<string, string[]>;
  /** The GitHub state, its caller, and the caller of every other program the world's `deps` hold. */
  state: FakeBoardState;
  gh: ReturnType<typeof fakeGitHub>;
  git: ReturnType<typeof fakeCaller>;
  t3: ReturnType<typeof fakeCaller>;
  deps: Deps;
  /** The threads by id, as `t3 thread show` reports them. */
  threads: Map<string, FakeThread>;
  /** The paths `t3 workflow hooks --json` lists. */
  hookPaths: { workflow: string; name: string; path: string }[];
  /** Runs whose end lands only on the second `runs` read after their cancel, as a slow `onEnd` does. */
  lateEnds: Map<string, { end: FakeEnd; polls: number }>;
  /** Opt the fixture's runs into real onEnd cleanup; synthetic runs otherwise just report an end. */
  onEndRuns: Set<string>;
  /** Detached onEnd callbacks (a tick's run listing or cancel never waits for them). */
  ending: Promise<{ error: unknown } | null>[];
  /** Every text `t3 thread send` sent, in order. */
  sent: { thread: string; text: string }[];
  /** The local branches of the project folder, each with the worktree that has it checked out, or null. */
  localBranches: Map<string, string | null>;
  /** The worktrees that hold uncommitted changes. */
  dirty: Set<string>;
  /** The remote refs that do not hold every commit of the local branch, such as `origin/main`. */
  unpushed: Set<string>;
}

export interface BoardDriven {
  scripts: Driven[];
}

interface Frame {
  gen: Generator<Op, unknown, unknown>;
  last: unknown;
  pool?: string;
}
interface Co {
  id: string;
  runId: string | null;
  stack: Frame[];
  held: string[];
  blocked: { pool: string; op: Extract<Op, { op: 'within' }> } | null;
  names: string[];
  ops: Op[];
  journal: Map<string, unknown>;
  end: RunEnd | null;
  done: boolean;
}
interface StepCtx {
  world: BoardWorld;
  co: Co;
}

const STAMP = '2026-12-13T07:00:00.000Z';

/** The thread's `updatedAt`: the newest time it did something, or undefined when it did nothing. */
function updatedAtOf(t: FakeThread): string | undefined {
  const turns = (t.turns ?? []).flatMap((turn) => [turn.startedAt, turn.endedAt]);
  return [...(t.activity ?? []), ...turns]
    .filter((at) => at !== undefined)
    .sort()
    .at(-1);
}

/** The JSON `t3 thread show` prints for one thread of the world; lists that hold nothing are left out, as T3 does. */
function threadShowJson(t: FakeThread): string {
  const {
    messages,
    queued: _queued,
    unreadable: _unreadable,
    id,
    status,
    pendingRequestCount = 0,
    pendingBackgroundTasks = 0,
    pullRequests = [],
    activity: _activity,
    turns = [],
    ...rest
  } = t;
  const newest = turns.at(-1)?.status;
  const tasks = Array.from({ length: pendingBackgroundTasks }, (_, i) => ({ id: `task-${i}` }));
  return JSON.stringify({
    thread: {
      ...rest,
      threadId: id,
      status: status !== 'idle' || newest === undefined || newest === 'done' ? status : newest,
      updatedAt: updatedAtOf(t),
      pendingRequestCount,
      ...(tasks.length === 0 ? {} : { pendingBackgroundTasks: tasks }),
      ...(pullRequests.length === 0 ? {} : { pullRequests }),
    },
    messages,
  });
}

/** The threads, runs and hook paths the board world's `t3` caller answers from. */
interface ThreadWorld {
  threads: Map<string, FakeThread>;
  runs: Map<string, FakeRun>;
  hookPaths: { workflow: string; name: string; path: string }[];
  sent: { thread: string; text: string }[];
  localBranches: Map<string, string | null>;
}

/** One run as `t3 workflow show --json` prints it: the run and its pause facts under `run`, its steps beside them. */
function workflowShowJson(run: FakeRun): string {
  return JSON.stringify({
    run: {
      runId: run.id,
      workflow: run.workflow,
      status: run.status,
      detail: run.detail ?? null,
      pauses: run.pauses ?? 0,
      resumesAt: run.resumesAt === undefined ? null : run.resumesAt,
      startedAt: run.startedAt,
      updatedAt: run.updatedAt ?? run.startedAt,
      endedAt: run.endedAt ?? null,
      result: run.result ?? null,
    },
    steps: [],
  });
}

/** The `t3` caller of the board world: threads by id, their messages, and the hook paths. */
function boardT3(world: ThreadWorld) {
  return fakeCaller([
    [
      /^thread list( --project \S+)? --json$/,
      // As T3 does, the list leaves archived threads out.
      () => ({
        stdout: JSON.stringify(
          [...world.threads.values()]
            .filter((t) => !t.archived)
            .map((t) => ({ threadId: t.id, title: t.title, projectId: PROJECT_ID })),
        ),
      }),
    ],
    [
      /^thread show (\S+) --json( --messages \d+)?$/,
      (args) => {
        const thread = world.threads.get(args[2]!);
        if (thread === undefined || thread.unreadable === true) {
          return { code: 1, stderr: `thread ${args[2]} not found` };
        }
        if (thread.activeRunId === null && (thread.queued?.length ?? 0) > 0) {
          thread.messages.push(...thread.queued!);
          thread.queued = [];
        }
        return { stdout: threadShowJson(thread) };
      },
    ],
    [
      /^thread send (\S+) -$/,
      (args, opts) => {
        const thread = world.threads.get(args[2]!);
        if (thread === undefined) return { code: 1, stderr: `thread ${args[2]} not found` };
        const text = opts?.input ?? '';
        world.sent.push({ thread: thread.id, text });
        const message = { role: 'user' as const, text };
        if (thread.activeRunId !== null || thread.status === 'running') {
          thread.queued = [...(thread.queued ?? []), message];
        } else {
          thread.messages.push(message);
        }
        return {};
      },
    ],
    [
      /^thread start .*--json \S+ -$/,
      (args, opts) => {
        const flag = (name: string): string => args[args.indexOf(name) + 1]!;
        const thread = fakeThread({
          id: `mcp:${world.threads.size + 1}`,
          title: flag('--title'),
          branch: flag('--branch'),
          status: 'running',
          activeRunId: 'turn-1',
          providerInstanceId: flag('--provider'),
          model: flag('--model'),
          messages: [{ role: 'user', text: opts?.input ?? '' }],
        });
        world.threads.set(thread.id, thread);
        world.localBranches.set(flag('--branch'), `/t3/w/${thread.id}`);
        return { stdout: JSON.stringify({ threadId: thread.id }) };
      },
    ],
    [
      /^thread configure (\S+) --provider \S+ --model \S+( --option \S+)*$/,
      (args) => {
        const thread = world.threads.get(args[2]!);
        if (thread === undefined) return { code: 1, stderr: `thread ${args[2]} not found` };
        thread.providerInstanceId = args[args.indexOf('--provider') + 1]!;
        thread.model = args[args.indexOf('--model') + 1]!;
        return {};
      },
    ],
    [
      /^thread archive (\S+)$/,
      (args) => {
        const thread = world.threads.get(args[2]!);
        if (thread === undefined) return { code: 1, stderr: `thread ${args[2]} not found` };
        thread.archived = true;
        return {};
      },
    ],
    [/^workflow hooks --json$/, () => ({ stdout: JSON.stringify(world.hookPaths) })],
    [
      /^workflow show (\S+) --json$/,
      (args) => {
        const run = world.runs.get(args[2]!);
        return run === undefined ? { code: 1, stderr: `no such run ${args[2]}` } : { stdout: workflowShowJson(run) };
      },
    ],
  ]);
}

/** The state of a project folder as its `git` caller answers from it. */
type GitWorld = Pick<BoardWorld, 'localBranches' | 'dirty' | 'unpushed' | 'state'>;

/** The branch whose worktree is `path`; undefined when no worktree is there. */
const branchAt = (world: GitWorld, path: string): string | undefined =>
  [...world.localBranches].find(([, at]) => at === path)?.[0];

/** `git worktree remove` and `git checkout --detach`: the branch stays, with no worktree. */
function leaveWorktree(world: GitWorld, path: string, dirtyRefuses: boolean) {
  const branch = branchAt(world, path);
  if (branch === undefined) return { code: 128, stderr: `fatal: '${path}' is not a working tree` };
  if (dirtyRefuses && world.dirty.has(path)) return { code: 128, stderr: 'fatal: contains modified files' };
  world.localBranches.set(branch, null);
  return {};
}

/** `git branch -D`: a branch that a worktree has checked out stays. */
function deleteLocal(world: GitWorld, branch: string) {
  const at = world.localBranches.get(branch);
  if (at === undefined) return { code: 1, stderr: `error: branch '${branch}' not found` };
  if (at !== null) return { code: 1, stderr: `error: cannot delete branch '${branch}' used by worktree at '${at}'` };
  world.localBranches.delete(branch);
  return {};
}

function worktreeList(localBranches: Map<string, string | null>): string {
  return [['main', '/work/r'] as const, ...localBranches]
    .filter(([, path]) => path !== null)
    .map(([branch, path]) => `worktree ${path}\nHEAD ${HEAD}\nbranch refs/heads/${branch}\n`)
    .join('\n');
}

/** `git fetch origin <branch>`: a branch the remote does not have fails, the default branch never does. */
function fetchBranch({ state }: GitWorld, branch: string) {
  if (branch === state.repo.defaultBranch || state.heads[branch] !== undefined) return {};
  return { code: 128, stderr: `fatal: couldn't find remote ref ${branch}` };
}

/** The `git` caller of a project folder: its origin, its local branches and their worktrees. */
function projectGit(world: GitWorld) {
  const { localBranches, dirty, unpushed, state } = world;
  return fakeCaller([
    [/rev-parse --show-toplevel/, { stdout: '/work/r\n' }],
    [/rev-parse --verify refs\/heads\//, { stdout: `${HEAD}\n` }],
    [/remote get-url origin/, { stdout: `https://github.com/${state.repo.nameWithOwner}.git\n` }],
    [
      /show-ref --verify --quiet/,
      (args) => ({ code: localBranches.has(args.at(-1)!.slice('refs/heads/'.length)) ? 0 : 1 }),
    ],
    [/worktree list --porcelain/, () => ({ stdout: worktreeList(localBranches) })],
    [/status --porcelain$/, (args) => ({ stdout: dirty.has(args[1]!) ? ' M a.ts\n' : '' })],
    [/merge-base --is-ancestor/, (args) => ({ code: unpushed.has(args.at(-1)!) ? 1 : 0 })],
    [/fetch origin \S+$/, (args) => fetchBranch(world, args.at(-1)!)],
    [/worktree remove \S+$/, (args) => leaveWorktree(world, args.at(-1)!, true)],
    [/checkout --detach$/, (args) => leaveWorktree(world, args[1]!, false)],
    [/branch -D \S+$/, (args) => deleteLocal(world, args.at(-1)!)],
  ]);
}

export function boardWorld(state: FakeBoardState = boardState()): BoardWorld {
  const localBranches = new Map<string, string | null>();
  const runs = new Map<string, FakeRun>();
  const threads = new Map<string, FakeThread>();
  const hookPaths = [
    {
      workflow: 'project-conductor-tick',
      name: 'github',
      path: '/api/hooks/wf-project-conductor-tick.github/hook-token',
    },
  ];
  const sent: { thread: string; text: string }[] = [];
  const gh = fakeGitHub(state);
  const dirty = new Set<string>();
  const unpushed = new Set<string>();
  const git = projectGit({ localBranches, dirty, unpushed, state });
  const t3 = boardT3({ threads, runs, hookPaths, sent, localBranches });
  let nonce = 0;
  const deps: Deps = {
    gh,
    git,
    t3,
    readFile: serveFile,
    now: fakeClock(STAMP),
    nonce: () => `nonce-${++nonce}`,
    open: missingFile,
    uid: 0,
    t3Home: '/t3',
    templatesDir: TEMPLATES,
  };
  return {
    store: fakeKeyStore(),
    runs,
    starting: new Map(),
    failures: new Set(),
    answers: { agent: {} },
    counter: 0,
    cos: new Map(),
    holders: new Map(),
    queues: new Map(),
    state,
    gh,
    git,
    t3,
    deps,
    threads,
    hookPaths,
    sent,
    localBranches,
    dirty,
    unpushed,
    lateEnds: new Map(),
    onEndRuns: new Set(),
    ending: [],
  };
}

function newCo(id: string, runId: string | null, script: () => Generator<Op, RunEnd, unknown>): Co {
  return {
    id,
    runId,
    stack: [{ gen: script(), last: undefined }],
    held: [],
    blocked: null,
    names: [],
    ops: [],
    journal: new Map(),
    end: null,
    done: false,
  };
}

function toDriven(co: Co): Driven {
  return { names: co.names, ops: co.ops, end: co.end, journal: co.journal };
}

function toRunInfo(run: FakeRun): RunInfo {
  const info: RunInfo = {
    id: run.id,
    key: run.key,
    title: run.title,
    status: run.status,
    tags: [...run.tags],
    startedAt: run.startedAt,
  };
  if (run.detail !== undefined) info.detail = run.detail;
  if (run.endedAt !== undefined) info.endedAt = run.endedAt;
  return info;
}

function readRuns(world: BoardWorld, q: RunsQuery): RunInfo[] {
  return [...world.runs.values()]
    .filter((run) => run.workflow === q.workflow)
    .filter((run) => q.tag === undefined || run.tags.includes(q.tag))
    .filter((run) => q.keyPrefix === undefined || run.key.startsWith(q.keyPrefix))
    .filter((run) => q.statuses.length === 0 || q.statuses.includes(run.status))
    .map(toRunInfo);
}

function ioOf(world: BoardWorld): Io {
  return {
    store: world.failures.has('store') ? FAILING_STORE : world.store,
    runs: async (q) => readRuns(world, q),
  };
}

const STORE_FAILED = { failed: 'store failed' };
/** The store a world hands a step when `failures` holds `store`; every call is the failure variant. */
const FAILING_STORE: Store = {
  get: async () => STORE_FAILED,
  put: async () => STORE_FAILED,
  delete: async () => STORE_FAILED,
  update: async () => STORE_FAILED,
  entries: async () => STORE_FAILED,
};

function setLast(co: Co, value: unknown): void {
  const top = co.stack[co.stack.length - 1];
  if (top !== undefined) top.last = value;
}

function markRunning(world: BoardWorld, co: Co): void {
  const run = co.runId === null ? undefined : world.runs.get(co.runId);
  if (run?.status === 'waiting') {
    run.status = 'running';
    delete run.detail;
  }
}

function hold(world: BoardWorld, co: Co, pool: string): void {
  world.holders.set(pool, co.id);
  co.held.push(pool);
}

function release(world: BoardWorld, pool: string, co: Co): void {
  if (world.holders.get(pool) !== co.id) return;
  world.holders.delete(pool);
  const nextId = (world.queues.get(pool) ?? []).shift();
  if (nextId === undefined) return;
  const next = world.cos.get(nextId);
  if (next === undefined || next.blocked === null) return;
  const op = next.blocked.op;
  next.blocked = null;
  hold(world, next, pool);
  next.stack.push({ gen: op.body(), last: undefined, pool });
  const run = next.runId === null ? undefined : world.runs.get(next.runId);
  if (run !== undefined) {
    run.status = 'running';
    delete run.detail;
  }
}

function releaseAll(world: BoardWorld, co: Co): void {
  for (const pool of [...co.held]) release(world, pool, co);
  co.held = [];
}

function finish(world: BoardWorld, co: Co, end: RunEnd): void {
  co.end = end;
  co.done = true;
  const run = co.runId === null ? undefined : world.runs.get(co.runId);
  if (run === undefined) releaseAll(world, co);
  else endRun(world, run, end);
}

function pause(world: BoardWorld, co: Co, name: string, error: unknown): void {
  co.done = true;
  const run = co.runId === null ? undefined : world.runs.get(co.runId);
  if (run !== undefined) {
    run.status = 'paused';
    run.detail = `${name}: ${error instanceof Error ? error.message : String(error)}`;
  }
  releaseAll(world, co);
}

function finishFrame(world: BoardWorld, co: Co, value: unknown): void {
  const frame = co.stack.pop();
  if (frame?.pool !== undefined) {
    co.held = co.held.filter((pool) => pool !== frame.pool);
    release(world, frame.pool, co);
  }
  const parent = co.stack[co.stack.length - 1];
  if (parent === undefined) finish(world, co, value as RunEnd);
  else parent.last = value;
}

function recordOp(co: Co, op: Op): void {
  co.ops.push(op);
  const name = (op as { name?: unknown }).name;
  if (typeof name !== 'string') return;
  if (co.names.includes(name)) throw new Error(`fake driver: op name ${name} used twice`);
  co.names.push(name);
}

type Handler = (ctx: StepCtx, op: Op) => Promise<void> | void;

function nameHandler({ world, co }: StepCtx, op: Op): void {
  const o = op as Extract<Op, { op: 'name' }>;
  const run = co.runId === null ? undefined : world.runs.get(co.runId);
  if (run !== undefined) {
    run.title = o.title;
    run.tags = [...o.tags];
  }
  setLast(co, undefined);
}

async function stepHandler({ world, co }: StepCtx, op: Op): Promise<void> {
  const o = op as Extract<Op, { op: 'step' }>;
  try {
    const value = await o.run(ioOf(world));
    if (value === undefined) throw new Error('the step returned nothing');
    setLast(co, value);
  } catch (error) {
    pause(world, co, o.name, error);
  }
}

function withinHandler({ world, co }: StepCtx, op: Op): void {
  const o = op as Extract<Op, { op: 'within' }>;
  if (!world.holders.has(o.pool)) {
    hold(world, co, o.pool);
    co.stack.push({ gen: o.body(), last: undefined, pool: o.pool });
    return;
  }
  co.blocked = { pool: o.pool, op: o };
  const line = world.queues.get(o.pool) ?? [];
  line.push(co.id);
  world.queues.set(o.pool, line);
  const run = co.runId === null ? undefined : world.runs.get(co.runId);
  if (run !== undefined) {
    run.status = 'waiting';
    run.detail = `queue ${o.pool}`;
  }
}

function createRun(world: BoardWorld, op: Extract<Op, { op: 'start' }>): FakeRun {
  world.counter += 1;
  return {
    id: `run-${world.counter}`,
    workflow: op.workflow,
    key: op.key,
    title: `${op.workflow} ${op.key}`,
    status: 'waiting',
    tags: [],
    startedAt: STAMP,
    end: null,
  };
}

function startHandler({ world, co }: StepCtx, op: Op): void {
  const o = op as Extract<Op, { op: 'start' }>;
  if (world.failures.has('start')) {
    setLast(co, { failed: 'start failed' });
    return;
  }
  const existing = [...world.runs.values()].find((run) => run.workflow === o.workflow && run.key === o.key);
  if (existing !== undefined) {
    setLast(co, { runId: existing.id });
    return;
  }
  const run = createRun(world, o);
  world.runs.set(run.id, run);
  const script = world.starting.get(o.key);
  if (script !== undefined)
    world.cos.set(
      run.id,
      newCo(run.id, run.id, () => script(run.id)),
    );
  setLast(co, { runId: run.id });
}

/** Applies the ends a late `onEnd` left for this read: one poll first sees the run still running, the next its end. */
function applyLateEnds(world: BoardWorld): void {
  for (const [runId, pending] of world.lateEnds) {
    const run = world.runs.get(runId);
    if (run === undefined) {
      world.lateEnds.delete(runId);
      continue;
    }
    if (pending.polls > 0) {
      world.lateEnds.delete(runId);
      // A slow end goes through the same end a prompt cancel does, so the run's own action runs either way.
      endRun(world, run, pending.end);
      continue;
    }
    pending.polls += 1;
  }
}

function runsHandler({ world, co }: StepCtx, op: Op): void {
  if (world.failures.has('runs')) {
    setLast(co, { failed: 'runs failed' });
    return;
  }
  applyLateEnds(world);
  const o = op as Extract<Op, { op: 'runs' }>;
  setLast(co, readRuns(world, { workflow: o.workflow, tag: o.tag, keyPrefix: o.keyPrefix, statuses: o.statuses }));
}

function endRun(world: BoardWorld, run: FakeRun, end: FakeEnd): void {
  run.end = end;
  run.status = end.outcome;
  run.endedAt = run.startedAt;
  delete run.detail;
  for (const [pool, line] of world.queues)
    world.queues.set(
      pool,
      line.filter((id) => id !== run.id),
    );
  const co = world.cos.get(run.id);
  if (co !== undefined) {
    co.done = true;
    releaseAll(world, co);
  }
  if (!world.onEndRuns.has(run.id)) return;
  const reason = 'reason' in end ? end.reason : undefined;
  const callback = Promise.resolve().then(() =>
    finishRun({ id: run.id, outcome: end.outcome, reason }, world.deps, world.store),
  );
  world.ending.push(
    callback.then(
      () => null,
      (error: unknown) => ({ error }),
    ),
  );
}

function cancelHandler({ world, co }: StepCtx, op: Op): void {
  const o = op as Extract<Op, { op: 'cancel' }>;
  if (world.failures.has('cancel')) {
    setLast(co, { failed: 'cancel failed' });
    return;
  }
  if (world.failures.has('cancel-false')) {
    setLast(co, false);
    return;
  }
  if (world.failures.has('cancel-late')) {
    // The call reached the run, but its end has not landed yet: the tick has to wait for it.
    setLast(co, true);
    return;
  }
  const run = world.runs.get(o.runId);
  if (run === undefined) {
    setLast(co, { failed: `no run ${o.runId}` });
    return;
  }
  if (run.end === null) endRun(world, run, { outcome: 'cancelled', reason: o.reason });
  setLast(co, true);
}

function sleepHandler({ co }: StepCtx): void {
  setLast(co, undefined);
}

function stopHandler({ world, co }: StepCtx, op: Op): void {
  const o = op as Extract<Op, { op: 'stop' }>;
  finish(world, co, { outcome: 'stopped', reason: o.reason });
}

function skipHandler({ world, co }: StepCtx, op: Op): void {
  const o = op as Extract<Op, { op: 'skip' }>;
  finish(world, co, { outcome: 'skipped', reason: o.reason });
}

function agentHandler({ world, co }: StepCtx, op: Op): void {
  setLast(co, scripted(world.answers.agent, (op as Extract<Op, { op: 'agent' }>).name));
}

const HANDLERS: Record<Op['op'], Handler> = {
  name: nameHandler,
  step: stepHandler,
  agent: agentHandler,
  sleep: sleepHandler,
  stop: stopHandler,
  skip: skipHandler,
  within: withinHandler,
  start: startHandler,
  runs: runsHandler,
  cancel: cancelHandler,
};

async function perform(ctx: StepCtx, op: Op): Promise<void> {
  const handler = HANDLERS[op.op];
  if (handler === undefined) throw new Error(`fake driver: no handler for ${op.op}`);
  await handler(ctx, op);
}

async function advance(world: BoardWorld, co: Co): Promise<boolean> {
  if (co.done || co.blocked !== null) return false;
  markRunning(world, co);
  const frame = co.stack[co.stack.length - 1];
  if (frame === undefined) return false;
  const next = frame.gen.next(frame.last);
  if (next.done) {
    finishFrame(world, co, next.value);
    return true;
  }
  const op = next.value as Op;
  recordOp(co, op);
  await perform({ world, co }, op);
  return true;
}

/**
 * Drives scripts as runs on one board: one op each per turn, so two generators on one pool run
 * one after the other. A run started with `start` runs its script from `world.starting`; a step
 * that throws, or returns nothing, pauses its run and gives its pool back.
 */
export async function driveBoard(
  world: BoardWorld,
  scripts: (() => Generator<Op, RunEnd, unknown>)[],
): Promise<BoardDriven> {
  const driven = scripts.map((script, i) => {
    const co = newCo(`script-${i + 1}`, null, script);
    world.cos.set(co.id, co);
    return co;
  });
  let progress = true;
  while (progress) {
    progress = false;
    for (const co of [...world.cos.values()]) {
      if (await advance(world, co)) progress = true;
    }
  }
  for (const result of await Promise.all(world.ending.splice(0))) {
    if (result !== null) throw result.error;
  }
  return { scripts: driven.map(toDriven) };
}
