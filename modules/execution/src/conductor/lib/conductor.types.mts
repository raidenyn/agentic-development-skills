import type { readRepo } from './board.mts';
import type { TEMPLATE_NAMES } from './messages.mts';
import type { QuestionLabelWrite } from './owner.mts';

/** An ordinary start's payload (D3): the ready stamp the run claims. `repo` is the canonical nameWithOwner. */
export interface OrdinaryInput {
  board: string;
  repo: string;
  issue: number;
  /** Exactly 1: later attempts come with a restart. */
  attempt: number;
  ready: string;
  project: string;
  /** The tick's run id, for the journal only. */
  admittedBy?: string;
}

/** A restart's payload (D3): the resume phase and the restart comment in place of the ready stamp. */
export interface RestartInput {
  board: string;
  repo: string;
  issue: number;
  /** At least 2. */
  attempt: number;
  project: string;
  /** The phase the restarted item is in. */
  resume: BoardPhase;
  /** The restart comment id. */
  restart: number;
  /** The claimed branch. */
  branch: string;
  /** The worktree the restart found, when it found one. */
  worktree?: string;
  /** The takeover comment ids the owner's restart passed. */
  takeoversSeen?: number[];
  /** The tick's run id, for the journal only. */
  admittedBy?: string;
}

/** The run's payload: one of the two validated variants. */
export type RunInput = OrdinaryInput | RestartInput;

/** What a look check reads of a payload: the repository, the issue and the Ready stamp. */
export interface LookInput {
  repo: string;
  issue: number;
  /** The Ready stamp of an ordinary start; a restart has none. */
  ready?: string;
}

/** A board URL reduced to the parts that make one lock pool and one run tag. */
export interface CanonicalBoard {
  /** The owner path segment of the URL. */
  kind: 'users' | 'orgs';
  /** The owner login, lowercased. */
  login: string;
  /** The project number as a plain whole number. */
  number: number;
  /** The canonical URL, the form of the lock pool and of the run tag. */
  url: string;
}

export type Phase = 'plan' | 'implement' | 'care' | 'item';
/** What "Run phase" holds: every phase but `item`, which a board holds as `plan`. */
export type BoardPhase = 'plan' | 'implement' | 'care';
export type StepResult =
  | { kind: 'done'; phase: Phase; head?: string; pullRequest?: string }
  | { kind: 'question'; text: string; parked?: string }
  | { kind: 'waiting'; for: string }
  | { kind: 'stopped'; reason: string };

export type Validated<T> = { ok: true; value: T } | { ok: false; reason: string };

export interface ModelSelection {
  instanceId: string;
  model: string;
  options: unknown;
}
export interface SwitchResult {
  configured: boolean;
  readBack: ModelSelection | null;
  sent: boolean;
  ended: boolean;
  detail: string;
}

export interface EngineModel {
  instanceId: string;
  model: string;
  options: { id: string; value: string }[];
}
export interface Resolved {
  cell: string;
  effort: string;
  c: '/' | '$';
  /** agent.try's `model`. */
  engine: EngineModel;
  /** The arguments of t3_thread_configure. */
  configure: { instanceId: string; model: string; options: Record<string, string> };
}
export type ResolveOutcome = { ok: true; value: Resolved } | { ok: false; gap: string };
export type Workspace =
  | { type: 'root' }
  | { type: 'worktree'; baseRef: string; startFromOrigin: true; branch: string }
  /** The worktree a restart's proof found, whose branch is already checked out: git refuses a second one. */
  | { type: 'existing_worktree'; worktreePath: string };

export type Transition =
  | 'assign'
  | 'status'
  | 'attempt'
  | 'phase'
  | 'branch'
  | 'run-thread'
  | 'phase-implement'
  | 'phase-care';
export type Intent = 'facts' | Transition;
export interface Done {
  t: Transition;
  /** The thread id of `run-thread`. */
  value?: string;
}

/** The claim as the board and the issue showed it before the run changed anything. */
export interface ClaimSnapshot {
  /** Logins assigned to the issue. */
  assignees: string[];
  /** Name of the Status option, or null when unset. */
  status: string | null;
  /** The `updatedAt` stamp of the Status value, or null. */
  statusStamp: string | null;
  /** The Attempt number field, or null. */
  attempt: number | null;
  /** Name of the Run phase option, or null. */
  runPhase: string | null;
  /** The Run thread text field, or null. */
  runThread: string | null;
  /** Names of the linked branches. */
  branches: string[];
}

/** One field of a board, with its options when it is a single select. */
export interface BoardField {
  id: string;
  name: string;
  options?: { id: string; name: string }[];
}

/** Node ids of the board fields and their options. */
export interface FieldIds {
  /** The Status field id. */
  status: string;
  /** The Ready option id of Status. */
  ready: string;
  /** The In progress option id of Status. */
  inProgress: string;
  /** The Run phase field id. */
  runPhase: string;
  /** The Plan option id of Run phase. */
  plan: string;
  /** The Implement option id of Run phase. */
  implement: string;
  /** The Care option id of Run phase. */
  care: string;
  /** The Attempt field id. */
  attempt: string;
  /** The Run thread field id. */
  runThread: string;
}

/** The kind of item run a claim belongs to: a planning item, a close run or an outline run. */
export type ItemKind = 'planning' | 'close' | 'outline';

/** How an item is run: an ordinary task, or one of the item runs. */
export type RunKind = 'task' | ItemKind;

/** One row of the run kind table: the run type, the first instruction, its restart paragraph and the branch type. */
export interface RunKindSpec {
  /** `task` goes plan, switch, apply and care; `item` is one thread on the plan model that ends with the issue closed. */
  run: 'task' | 'item';
  /** The template of the first instruction. */
  template: TemplateName;
  /** The template of the paragraph the first instruction of attempt 2 or later holds. */
  restart: TemplateName;
  /** The branch type, or `by-phase` for the Phase table of the branch rule. */
  branch: 'chore' | 'by-phase';
}

/** Everything the claim read once and the later writes rely on. */
export interface ClaimFacts {
  /** Project item node id. */
  itemId: string;
  /** Issue node id. */
  issueId: string;
  /** Project node id. */
  projectId: string;
  /** Canonical nameWithOwner. */
  repo: string;
  /** Repository owner login. */
  owner: string;
  /** Issue number. */
  issue: number;
  /** The attempt this run claims. */
  attempt: number;
  /** The login the issue is assigned to. */
  agent: string;
  /** The repository's default branch. */
  defaultBranch: string;
  /** The task branch the run works on. */
  branch: string;
  /** The key that makes the thread launch idempotent. */
  launchKey: string;
  /** The local project path of the repository. */
  project: string;
  /** The kind of item run, absent for a task. */
  item?: ItemKind;
  /** The board's field and option ids. */
  fields: FieldIds;
  /** What the issue body looked like at claim time. */
  revision: { bodySha256: string; lastEditId: string | null };
  /** The claim as found before the run wrote anything. */
  before: ClaimSnapshot;
}

export type ReleaseWrite = 'r1' | 'r2' | 'r3' | 'r4a' | 'r4b' | 'r6';
export interface ReleaseEntry {
  /** Which release write. */
  write: ReleaseWrite;
  /** `started` before the write is sent, `done` after it is confirmed. */
  state: 'started' | 'done';
  /** ISO time of the entry. */
  at: string;
}
export interface ReleaseBaseline {
  /** The claim as the release found it. */
  snapshot: ClaimSnapshot;
  /** The transitions this run had acquired. */
  acquired: Transition[];
}

export interface Ledger {
  /** The claim facts, or null before the facts write. */
  facts: ClaimFacts | null;
  /** Intents recorded so far. */
  intents: Intent[];
  /** The claim transitions a restart run's proof found already written. */
  established: Transition[];
  /** The owner question this run asked: its text, its parked reason, its label state and comment, once asked. */
  question?: QuestionRecord;
  /** The restart's own label: `held` while this run's ledger owns it, `foreign` when another account touched it. */
  restartLabel?: 'held' | 'foreign';
  /** The last decision on the `blocked` label: the question's answer or the restart's step 14. */
  labelDecision?: 'removed' | 'kept';
  /** The release's progress. */
  release: {
    baseline: ReleaseBaseline | null;
    entries: ReleaseEntry[];
    stamp: string | null;
  };
}

/** Every code a stopped task run carries beside its reason (spec, "Stop reason codes"). */
export type StopCode =
  | 'takeover'
  | 'owner-stop'
  | 'guard'
  | 'before-claim'
  | 'turn-failed'
  | 'thread-stopped'
  | 'question-withdrawn'
  | 'pr-closed'
  | 'switch-failed'
  | 'check-failed';

/** The progress of a leftover release the tick resumed from a run record, kept so a later tick goes on with it. */
export interface ReleaseProgress {
  /** The claim as the release found it. */
  baseline: ReleaseBaseline;
  /** The release writes still to make, in order. */
  writes: ReleaseWrite[];
  /** The entries recorded so far. */
  entries: ReleaseEntry[];
  /** The renewed Ready stamp `r4b` wrote, or null. */
  stamp: string | null;
  /** What the release ended as; absent while it is unfinished. */
  done?: 'released' | 'kept';
}

/** One comment of an issue, as the run and the tick read it; the body keeps its own newlines. */
export interface IssueComment {
  id: number;
  /** The author's login, or an empty string for a deleted account. */
  author: string;
  body: string;
  /** The ISO time the comment was made. */
  createdAt: string;
}

/** One label event of an issue: who changed which label, when. */
export interface LabelEvent {
  /** The login that made the change, or an empty string for a deleted account. */
  actor: string;
  label: string;
  action: 'labeled' | 'unlabeled';
  /** The ISO time of the event. */
  createdAt: string;
}

/** The owner question one run asked, as its ledger holds it: the text, its label state and the comment's id. */
export interface QuestionRecord {
  /** The question text, cut to the detail limit. */
  text: string;
  /** The reason the question was parked, when it was. */
  parked?: string;
  /**
   * The `blocked` label's state: `none` before the run adds it, `adding` from the recorded add time until the read back,
   * `own` when the label is the run's, `foreign` when another account set it or the read failed, and `released` once the
   * answer's decision is recorded, whatever that decision was.
   */
  label: 'foreign' | 'adding' | 'own' | 'none' | 'released';
  /** The ISO time the run recorded `adding`; the label events that follow it decide a replay. */
  addingAt?: string;
  /** The question comment's id, which the answer's decision needs. */
  commentId?: number;
}

/** One repository hook, as the trigger check reads it; the secret is never read back. */
export interface Hook {
  /** The hook id; null for a hook that is not created yet. */
  id: number | null;
  name: string;
  active: boolean;
  events: string[];
  /** `config.url`: the full URL GitHub posts to, which holds the hook's token. */
  url: string;
  /** `config.content_type`, `json` for this server's hooks. */
  contentType: string;
  /** The secret the hook verifies with; written only, never read. */
  secret?: string;
}

/** One `register-hook` run's report, which its command line prints and no thread ever sees. */
export interface HookReport {
  /** The repository the hook is for, `<owner>/<name>`. */
  repo: string;
  /** The hook this server owns, the owner's step it printed, or the refusal that wrote nothing. */
  outcome: 'created' | 'updated' | 'reused' | 'owner-steps' | 'confirmed' | 'refused';
  /** The id of the hook that was written or found. */
  hookId?: number;
  /** Another server's hook the command left alone; `--replace-hook <id>` names it. */
  leftAlone?: number;
  /** The owner's steps: the full hook URL, the content type, the events and the secret's origin. */
  steps?: string[];
  /** One line naming the outcome, or why nothing was written. */
  reason?: string;
}

/** One repository's trigger bounds and its hook's owner-step state, kept in `project-conductor/triggers/<repo>`. */
export interface TriggerEntry {
  /** The time of the last trigger check that read the repository. */
  lastCheck?: string;
  /** The time this server first conducted a board holding the repository. */
  firstConducted?: string;
  /** The hook is an outstanding owner step, from `register-hook`'s owner steps until a check finds it right. */
  ownerStep?: boolean;
  /** The owner confirmed the hook and this server cannot read it: confirmed, not verified. */
  confirmed?: boolean;
}

/** What the trigger check writes of its own reading: `recordTrigger` bound to the store, or nothing for a read-only check. */
export type RecordTrigger = (repo: string, patch: Partial<TriggerEntry>) => Promise<void>;

/** One finding of the trigger check, with the remedy the owner runs. */
export interface TriggerFinding {
  /** The repository the finding is about; null for the installed tick's own triggers. */
  repo: string | null;
  /** What the check found: fine, or the fault whose remedy the text names. */
  state: 'ok' | 'missing' | 'differing' | 'unreadable' | 'owner-step' | 'unverified-origin';
  /** One line naming the finding and its remedy. */
  text: string;
}

/** The trigger check's report: one finding per repository and one for the installed tick's own triggers. */
export interface TriggerReport {
  board: string;
  findings: TriggerFinding[];
  /** What a `--repair` came to, as its line; absent when the owner asked for no repair. */
  repaired?: string;
  /** The re-registration commands a repair printed, one per repository of the board. */
  notices: string[];
}

/** One close or merge of a board item, as the missed-event diagnosis reads it. */
export interface ClosedEvent {
  /** The repository, `<owner>/<name>`. */
  repo: string;
  /** The item, `<repo>#<n>`. */
  item: string;
  /** When the issue closed or its pull request merged, ISO. */
  at: string;
}

/** One repository's bounds for the missed-event diagnosis. */
export interface RepoBounds {
  repo: string;
  /** The time of the last accepted webhook delivery of its hook. */
  lastDelivery?: string;
  /** The time of the last trigger check that read it. */
  lastCheck?: string;
  /** The time this server first conducted a board holding it. */
  firstConducted?: string;
  /** Its hook is an outstanding owner step. */
  ownerStep?: boolean;
}

/** What the missed-event diagnosis reads: the board's closes and merges, and each repository's bounds. */
export interface TriggerRead {
  events: ClosedEvent[];
  repos: RepoBounds[];
}

/** The installed workflow files, as the trigger check reads them and a `--repair` installs them again. */
export interface TriggerInstall {
  /** The folder holding `project-conductor.mjs` and its `project-conductor/` folder. */
  dir: string;
  /** Installs the workflow files again; throws the refusal when it may not. */
  reinstall?: () => Promise<string[]>;
}

/** One board as discovery names it: the URL the tick was given, its node id, its owner and number. */
export interface BoardRef {
  url: string;
  /** The project node id. */
  id: string;
  /** The owner's login. */
  owner: string;
  /** The project number. */
  number: number;
}

/** The board's run field ids, or the whole-board gap the preflight reports. */
export type BoardFields = FieldIds | { gap: string };

/** One webhook delivery as the trigger hands it: lowercase header names, and the body as its raw text. */
export interface WebhookRequest {
  method: string;
  headers: Record<string, unknown>;
  query: Record<string, unknown>;
  body: string;
}

/** What a tick was started by: the shared timer, one webhook delivery, or a hand start for one named board. */
export type TickInput =
  | { trigger: 'timer' }
  | { trigger: 'webhook'; request: WebhookRequest }
  | {
      trigger: 'hand';
      /** The board the hand tick conducts, and the only one it reads. */
      board: string;
      /** The issue the command named as a hint; it changes only what the result reports first. */
      issue?: string;
      /** The owner's restart request. */
      restart?: { repo: string; issue: number; attempt: number };
    };

/** What one board's part of a tick came to, for the run's result and the status. */
export interface BoardResult {
  /** The board as the tick was given it. */
  board: string;
  /** The phases this tick ran for the board, in order. */
  phases: string[];
  /** The gap messages the preflight and the project check found. */
  gaps: string[];
  /** What the result reports besides the gaps, such as a hand tick's board that discovery does not list. */
  notes: string[];
  /** The failure that ended this board's part; absent when it went on. */
  failed?: string;
  /** Why a timer tick skipped the board before any read or write: its last full pass is under `reconcileMinutes` ago. */
  skipped?: string;
  /** Start's report, the hand tick's hint first; absent when Start was skipped. */
  start?: StartReport;
  /** The restart the hand tick's hint named, when it named one; absent otherwise. */
  restart?: RestartReport;
  /** Every restart report of the board's part, in the order they were made. */
  restarts?: RestartReport[];
  /** The board's parked and taken-over tasks, as Parked's phase found them. */
  parked?: ParkedEntry[];
}

/** One parked or taken-over task as the status lists it. */
export interface ParkedEntry {
  /** The repository and issue, `<repo>#<n>`. */
  issue: string;
  /** The attempt the question's run holds. */
  attempt: number;
  /** The parked reason, one line; absent for a task the owner took over. */
  reason?: string;
  /** The phase the task resumes in, `plan` when "Run phase" is empty; absent for a taken-over task. */
  phase?: Phase | 'care';
  /** The owner took it over: listed as taken over, never as parked. */
  takenOver: boolean;
}

/** The store and run reads a parked list needs, or null when the run records cannot be read. */
export interface StatusIo {
  store: Store;
  runs: RunsReader;
}

/** The parked and taken-over tasks, and why the run records could not complete them. */
export interface ParkedRead {
  /** The items whose labels or comments could not be read. */
  unreadable: string[];
  parked: ParkedEntry[];
  /** The reason the run records could not be read; null when they were. */
  noRecords: string | null;
}

/** One open run as the status lists it. */
export interface StatusRun {
  id: string;
  /** The run's state: running, waiting or paused. */
  state: string;
  /** The item it works, `<repo>#<n> attempt <n>`, or its title when it names no item. */
  name: string;
}

/** A refusal of the secret or the signature, as the status lists it. */
export interface StatusRefusal {
  at: string;
  reason: string;
}

/** Everything one board's status text renders; a list the server could not read says so. */
export interface StatusRead {
  board: string;
  /** The board's settings block names this server. */
  ours: boolean;
  /** The board's settings block holds `conductor: held`: it is being prepared and no server drives it. */
  held: boolean;
  /** The reason the run list could not be read; absent when it could. */
  noRunList?: string;
  /** The reason the run records could not be read; absent when they could. */
  noRecords?: string;
  runs: StatusRun[];
  parked: ParkedEntry[];
  gaps: string[];
  /** The trigger diagnosis from the stored records of each repository, then the command of the full check. */
  triggers: string[];
  refused: StatusRefusal[];
}

/** Which row of "Restart" holds for one attempt: 1 to 6, or `unknown` for a read that decided nothing. */
export type RestartRow = 1 | 2 | 3 | 4 | 5 | 6 | 'unknown';

/** What one restart attempt's reads give; `restartRow` decides from it without touching the outside. */
export interface RestartRead {
  /** The item as the tick read it. */
  item: BoardItem;
  /** The attempt this restart makes; at least 2. */
  attempt: number;
  /** The agent's own comments, or null when the read failed. */
  comments: IssueComment[] | null;
  /** The issue's label events, or null when the read failed. */
  labelEvents: LabelEvent[] | null;
  /** The item's runs. */
  runs: RunInfo[];
  /** The live threads titled with the new launch key, or why the search decided nothing. */
  search: string[] | { unknown: string };
  /** The thread "Run thread" names, as the tick read it; null when it names none. */
  named: ThreadShow | 'missing' | 'archived' | 'unknown' | null;
}

/** Where one restart write stands: made, not needed, or refused. */
export type StepOutcome = 'written' | 'skipped' | 'failed';

/** What one restart came to, for the status, the board thread's notice and the command line. */
export interface RestartReport {
  /** The item, `<repo>#<n>`. */
  issue: string;
  /** The attempt the restart makes. */
  attempt: number;
  /**
   * What it came to: `restarted` a restart run was started, `finished` the tick made the last steps itself,
   * `already` the attempt was already restarted, `stopped` a stop was written or a read refused, `reported` the
   * item was only reported with its owner step, `no-slot` the board was full, and `pending` a run of the attempt
   * finishes it.
   */
  outcome: 'restarted' | 'finished' | 'already' | 'stopped' | 'reported' | 'no-slot' | 'pending';
  /** Why the restart stopped, or what it found; absent when it went on. */
  reason?: string;
  /** The old thread the restart stopped. */
  previousThread?: string;
  /** The replacement thread it reused. */
  thread?: string;
  /** The restart run it started, or the run that finishes it. */
  runId?: string;
  /** The restart comment's id, whose step-14 decision the command line waits for. */
  comment?: number;
  /** The owner's command that resumes this attempt. */
  command: string;
}

/** What Start did for one board: the runs it started and one line per item it reports. */
export interface StartReport {
  /** The runs started, in start order, with the key each used. */
  started: { issue: string; key: string; runId: string }[];
  /** One line per item; the hand tick's hint issue comes first when it names one. */
  report: { issue: string; started: boolean; reason?: string }[];
}

/** What Repair did for one item, or why it left it alone: one line of Repair's report. */
export interface RepairResult {
  /** The item's repository and issue, `<repo>#<n>`. */
  issue: string;
  /**
   * The action of Repair's table: `ok` nothing was needed, `recorded` the launch-key thread was written,
   * `released` the claim was released, `dead` it went to the restart gate, `stopped` a stop was written,
   * `unknown` a read or a write was not conclusive, `report-only` Repair could not act, `skipped` it was
   * left out (a label, or an item run), and `failed` a write did not take.
   */
  action: 'ok' | 'recorded' | 'released' | 'dead' | 'stopped' | 'unknown' | 'report-only' | 'skipped' | 'failed';
  /** The thread, reason or error the action names. */
  detail?: string;
}

/** What Settle did for one item, or why it left it: one line of Settle's report. */
export interface SettleResult {
  /** The item's repository and issue, `<repo>#<n>`. */
  issue: string;
  /**
   * The outcome Settle's report names: `done` after a trusted merge, `cancelled` for a closed issue with no
   * trusted merge, `already-settled` when the thread was settled before, `wait` for a merge newer than five
   * minutes, `none` for nothing to do, `skip` for an item it left, `unknown` for a failed read, and `failed`
   * for a stop that could not be written.
   */
  action: 'done' | 'cancelled' | 'already-settled' | 'wait' | 'none' | 'skip' | 'unknown' | 'failed';
  /** The merge, close reason, thread or error the action names. */
  detail?: string;
}

/** The step a stop's comment names: Repair's, Settle's or a restart's. */
export type StopStep = 'Repair' | 'Settle' | 'Restart';

/** Start's answer: its report, or the failure that ended the board's part. */
export type StartResult = StartReport | StoreFailure;

/** What the end-of-board check reads besides the board and its runs: its threads and the agent's login. */
export interface BoardEnd {
  /** By thread id; a thread the map lacks is unknown, and so not settled. */
  threads: Map<string, ThreadState>;
  /** The conductor's login: an assignment to it, and no other, keeps the board open. */
  agent: string;
}

/** The end-of-board reads as a step journals them: JSON, so the thread states are a list. */
export interface BoardEndRead {
  runs: RunInfo[];
  threads: [string, ThreadState][];
  agent: string;
}

/** What the preflight of one board found. */
export interface RepoGaps {
  /** The repository's canonical `nameWithOwner`, the key the phases skip it by. */
  repo: string;
  /** The gaps of that repository; never empty. */
  gaps: string[];
}

/** One board's preflight, as the step journals it: only JSON, so its repository gaps are a list and never a Map. */
export interface Preflight {
  /** The board's settings block names this server; nothing runs for it otherwise. */
  identity: boolean;
  /** The gaps of the whole board: its settings block, its fields and the models it needs. */
  boardGaps: string[];
  /** The gaps of one repository each; a repository without a gap is absent. */
  repoGaps: RepoGaps[];
  /** The board's settings, or null when its block cannot be read. */
  settings: Settings | null;
}

/** Why a repository has no usable T3 project. */
export type ProjectGap = 'no project' | 'no keeper project' | 'no switch model' | 'several projects';

/** The T3 project of one repository: the one folder whose origin names it, or the gap. */
export type ProjectOutcome = { folder: string } | { gap: ProjectGap; named?: string[] };

/** The one call a keeper turn makes, and nothing else. */
export type KeeperCall =
  | { tool: 't3_project_list' }
  | { tool: 't3_thread_organize'; threadId: string; action: 'settle' | 'archive' }
  | { tool: 't3_thread_interrupt'; threadId: string };

/** The keeper turn's validated answer; its content is never trusted, since code checks every folder and flag again. */
export interface KeeperResult {
  /** The call the turn was asked to make succeeded, as the turn reports it. */
  done: boolean;
  /** At most 500 characters: the call's answer or error. */
  detail?: string;
  /** Every project `t3_project_list` returned, every page of it; absent for another call. */
  projects?: { id?: string; folder: string; repository: string }[];
}

/** The `ctx` of every phase of one board's tick, as the brief of tasks 12 to 17 hands it. */
export interface TickCtx {
  deps: Deps;
  runId: string;
  input: TickInput;
  /** The board as read again, after Repair and Settle. */
  board: BoardRead;
  settings: Settings;
  /** The whole-board gaps the preflight found: settings, fields or required models, which skip Start. */
  boardGaps: string[];
  /** The repositories the preflight refused: their Ready items and restarts are skipped. */
  gapped: string[];
  /** The preflight's gap messages of those repositories, in the same repo keys. */
  repoGaps: RepoGaps[];
  /** One read per claimed item, filled by `readItems` of task 11. */
  items: ItemRead[];
  /** The restart gate of task 15. */
  gate: (item: BoardItem) => Generator<Op, void, unknown>;
  /** Stuck's judgement of task 15. */
  stuck: (item: BoardItem) => 'ok' | 'dead' | 'unknown';
  /** The restart reports of this board's part, filled by the gate and the restart phase. */
  reports?: RestartReport[];
  /** The lines this board's part reports besides the phases, such as an item Stuck skipped. */
  notes?: string[];
  /** The repositories whose missed deliveries the diagnosis found, each once. */
  missed?: string[];
}

/** One board item that is not an issue — a pull request or a draft item — with what a report needs to name it. */
export interface BoardOther {
  /** Project item node id. */
  id: string;
  /** Item type, such as `PULL_REQUEST` or `DRAFT_ISSUE`. */
  type: string;
  isArchived: boolean;
  /** The repository `nameWithOwner` a pull request item names, or null for a draft item. */
  repo: string | null;
  /** The item's number when it has one; a draft item has none. */
  number: number | null;
}

/** Everything one board read gives the tick: its identity, readme, fields, items and milestones. */
export interface BoardRead {
  ref: BoardRef;
  readme: string;
  fields: BoardFields;
  /** The issue items of every page, in board order; a pull request or draft item is not a task and is left out. */
  items: BoardItem[];
  /** The items that are not issues, in board order, so the tick can report them as not handled. */
  others: BoardOther[];
  /** The milestones that hold an item of the board, each once, with its title. */
  milestones: { title: string; open: boolean }[];
  /** True when a nested list of some item holds more entries than the read returned. */
  truncated: boolean;
}

/** What the classifier reads of one claimed item; a failed read of comments or label events is `null`. */
export interface ItemRead {
  item: BoardItem;
  comments: IssueComment[] | null;
  labelEvents: LabelEvent[] | null;
  runs: RunInfo[];
  records: { runId: string; record: RunRecord }[];
  thread: ThreadShow | 'missing' | 'archived' | 'unknown' | null;
  /** The agent's login: a takeover record's empty-Attempt exception needs the agent still assigned. */
  agent: string;
  /** The tick's own step-14 decisions, by restart comment id, for a restart the tick finished itself. */
  restartDecisions: { comment: number; decision: 'removed' | 'kept' }[];
  /** The pause facts of a paused run of the item, read by the tick before it judges it; absent for an ended one. */
  pause?: PauseInfo | null;
}

/** The wait a run is held in, marked in its record while the wait lasts; the tick reads it and never guesses it. */
export type WaitingFor = 'hold' | 'checks' | 'merge' | 'care';

/** The exact wait a run is in: its kind and, for a pull-request wait, the pull request's number. */
export interface Waiting {
  kind: WaitingFor;
  /** The pull request a checks or merge wait waits on, as its number in the item's repository. */
  pr?: number;
}

/**
 * A wait mark as the run record stores it: the wait, the name of the wait whose recorded step wrote it, and the mark
 * it replaced, which its unmark step puts back.
 */
export interface WaitingMark extends Waiting {
  /** The wait's name; its recorded steps are `<wait name>-mark` and `<wait name>-unmark`. */
  wait: string;
  /** The mark this one replaced, if any. */
  before?: Waiting | WaitingMark;
}

/**
 * A paused run's pause facts, as `t3 workflow show --json` reports them: the engine's retry count, its next automatic
 * resume (null once the retries are used up) and the time of the last failed step.
 */
export interface PauseInfo {
  pauses: number;
  resumesAt: string | null;
  failedAt: string;
}

/**
 * What "Ended and paused runs" decides for one run of the item's current claim that no longer runs: `settle` a closed
 * item's work, `release` the claim by the leftover release, `explained` by a takeover record or the owner's own stop,
 * `notice-only` when nothing else may be decided, `gate` the restart gate at once, `stuck` the idle-thread judgement,
 * `leftover` the release decision alone, and `nothing` when no rule acts.
 */
export type EndedVerdict =
  | 'settle'
  | 'release'
  | 'explained'
  | 'notice-only'
  | 'gate'
  | 'stuck'
  | 'leftover'
  | 'nothing';

/** What a leftover release came to on this tick: released, finished and kept for the owner, or unfinished. */
export type LeftoverOutcome = 'released' | 'kept' | 'pending';

/** One `Taken over by the owner.` record: the comment's id, its attempt and the run it names, when it names one. */
export interface Takeover {
  id: number;
  attempt: number;
  runId: string | null;
}

/** The run's own record in the store, under `project-conductor/run/<run id>`; it outlives its ledger. */
export interface RunRecord {
  board: string;
  repo: string;
  issue: number;
  attempt: number;
  /** The ready stamp of an ordinary start. */
  ready?: string;
  /** The restart comment id of a restart. */
  restart?: number;
  /** The launch key `o/r#n attempt <n>`. */
  launchKey: string;
  /** The claim facts, once the claim recorded them. */
  facts?: ClaimFacts;
  /** The claim fields the run acquired. */
  acquired: string[];
  /** The task thread, once a turn returned it. */
  threadId?: string;
  /** The implement model recorded before a restart launches its thread, so recovery compares against it. */
  restartModel?: Resolved;
  /** The care cutoff recorded before a restart launches its implement turn, so recovery keeps it. */
  restartCutoff?: string | null;
  /** The implement model was unchanged after a restart's apply turn, so a replayed first guard compares no model. */
  modelSettled?: true;
  isRestart: boolean;
  /** `none` before the first claim write's intent, `partial` until the last, `complete` after it. */
  claim: 'none' | 'partial' | 'complete';
  /** The run's outcome, written by `onEnd`. */
  outcome?: string;
  /** The code of a stopped run. */
  stopCode?: StopCode;
  /** The reason a stopped run gave, cut to the detail limit: what the stop notice names. */
  stopReason?: string;
  /** The wait the run is in while it waits, so the tick tells a hold wait and a merge wait from every other wait. */
  waiting?: Waiting | WaitingMark;
  /** The review cell the run was told last, removed when the plan or item done is checked. */
  told?: string;
  /** A refresh sent to the thread: `sending` while it is sent, `sent` once the send succeeded. */
  refreshing?: 'sending' | 'sent';
  /** An earlier refresh was `sent` and still queued while a later refresh is `sending`; restored on a failed send. */
  refreshPrior?: 'sent';
  /** The cancel purpose that counted, when one did. */
  cancelPurpose?: string;
  /** The owner cancelled this run. */
  ownerCancel?: boolean;
  /** The owner's `stop` choice ended this run. */
  ownerStop?: boolean;
  /** The owner's `take over` choice ended this run. */
  takeover?: boolean;
  /** The last decision on the `blocked` label: the question's answer or the restart's step 14. */
  labelDecision?: 'removed' | 'kept';
  /** The progress of a leftover release of this run. */
  release?: ReleaseProgress;
}

/** What `recordDeletable` reads on an item: its issue, the assignment, the Run thread and the Ready stamp. */
export interface RecordItem {
  /** The issue is closed. */
  closed: boolean;
  /** The agent is assigned to the issue. */
  assigned: boolean;
  /** The item's "Run thread" text, or null when unset. */
  runThread: string | null;
  /** The item's Ready stamp, or null when its Status is not Ready. */
  readyStamp: string | null;
  /** The thread the item names is settled or archived. */
  settled: boolean;
}

/** Writes the run's record in the step of the ledger change it follows. */
export type StateWriter = (ledger: Ledger) => Promise<void>;

/** What the release reads on one fresh read; `releaseDecision`, `releaseGuard` and `resumeState` decide on it. */
export interface ReleaseRead {
  /** The issue's one board item, or null when it is not on the board (or sits there more than once). */
  item: BoardItem | null;
  environmentId: string;
  settings: ParsedSettings;
  /** Ids of the project's threads titled with the launch key. */
  threads: string[];
  /** How many pull requests, in any state, come from the facts' branch. */
  branchPrs: number;
  /** The issue's closing pull requests as read. */
  closing: { number: number; isCrossRepository: boolean }[];
  /** True when the closing list's `totalCount` exceeds the nodes read. */
  closingOverflow: boolean;
  /** Commits of the facts' branch beyond the default branch, or null when the branch is absent. */
  aheadBy: number | null;
  /** The facts' branch's remote head, or null when the branch is absent (404). */
  branchHead: string | null;
}
/** One release write of the D6 table: its field, its authorised before-state and its target. */
export interface ReleaseSpec {
  write: ReleaseWrite;
  field: keyof ClaimSnapshot;
  before: unknown;
  target: unknown;
  /** The Ready stamp the before-state needs, where it is Ready. */
  beforeStamp: string | null;
  /** The Ready stamp the target holds, where it is Ready. */
  targetStamp: string | null;
}
export type ReleasePlan =
  /** No claim field at its target with its intent: write nothing, delete the ledger. */
  | { kind: 'nothing' }
  /** `keepLedger`: a baseline was already stored. */
  | { kind: 'keep'; reason: string; keepLedger: boolean }
  | { kind: 'release'; baseline: ReleaseBaseline; writes: ReleaseWrite[] };

/** The run's ledger in the workflow store, under the run id. */
export interface LedgerStore {
  /** The stored ledger, or null when none was written yet. */
  read(): Promise<Ledger | null>;
  /** Applies `f` to the stored ledger (an empty one when none), stores the result and returns it. */
  update(f: (l: Ledger) => Ledger): Promise<Ledger>;
  /** Deletes the stored ledger. */
  remove(): Promise<void>;
}

/** What a cancel of the tick is for; the owner's own cancel has no purpose. */
export type CancelPurpose = 'released' | 'settled' | 'restart' | 'stopped';
/** The store entry `project-conductor/cancel/<run id>`: what the tick's cancel is for, and a value that identifies it. */
export interface CancelEntry {
  purpose: CancelPurpose;
  nonce: string;
}
/** A thread's state as the slot count reads it; `unknown` counts as in use. */
export type ThreadState = 'live' | 'settled' | 'archived' | 'unknown';
/** What the slot count reads: the board's items, the state of the threads they name, and the board's runs. */
export interface InUseRead {
  items: BoardItem[];
  /** By thread id; a thread the map lacks counts as `unknown`. */
  threads: Map<string, ThreadState>;
  runs: RunInfo[];
  /** The agent's login: an item counts as assigned only by it; without one any assignment counts. */
  agent?: string;
}
/** The item and the run a recount leaves out: the run itself and the item it claims. */
export interface RunLeaveOut {
  runId?: string;
  item?: string;
}

/** One row of a run list, the fields the engine returns; `detail` is `queue <pool>` or `<step>: <error>`. */
export interface RunInfo {
  id: string;
  key: string;
  title: string;
  status: string;
  detail?: string;
  tags: string[];
  startedAt: string;
  endedAt?: string;
}

/** What a run list asks: a workflow, optionally one tag or key prefix, and the statuses to include. */
export interface RunsQuery {
  workflow: string;
  tag?: string;
  keyPrefix?: string;
  statuses: string[];
}

/** Lists runs; a failure throws, so a caller decides how to report it. */
export type RunsReader = (q: RunsQuery) => Promise<RunInfo[]>;

/** A store call that failed, as data, like the other helpers' failure variant. */
export interface StoreFailure {
  failed: string;
}

/** The workflow store, as a step's promise code sees it; a missing key reads as null, a failed call `{ failed }`. */
export interface Store {
  /** The stored value, null when absent, or `{ failed }` when the call failed. */
  get(key: string): Promise<unknown>;
  /** null on success, or `{ failed }`. */
  put(key: string, value: unknown): Promise<StoreFailure | null>;
  /** null on success, or `{ failed }`. */
  delete(key: string): Promise<StoreFailure | null>;
  /** Atomic read-modify-write; an updater that returns undefined deletes the entry. A failure is `{ failed }`. */
  update(key: string, fn: (prev: unknown) => unknown): Promise<unknown>;
  /** Every entry whose key starts with `prefix`, in key order, or `{ failed }`. */
  entries(prefix: string): Promise<{ key: string; value: unknown }[] | StoreFailure>;
}

/** What the engine binds for a step and for `onEnd`: the store and the run list of this run's context. */
export interface Io {
  store: Store;
  runs: RunsReader;
}

export interface Settings {
  /** `server:<environment id>`, `held`, or a thread id of an earlier version. */
  conductor: string | null;
  /** The board thread id. */
  boardThread: string | null;
  /** Limit of runs in parallel, or null when unset. */
  maxParallel: number | null;
  /** Limit of review rounds, or null when unset. */
  reviewRounds: number | null;
  /** Minutes between reconciles, or null when unset. */
  reconcileMinutes: number | null;
  /** Limit of attempts per issue, or null when unset. */
  maxAttempts: number | null;
  /** Model cells per role; null when the role has no cell. */
  model: {
    plan: string | null;
    review: string | null;
    implement: string | null;
    switch: string | null;
  };
}
export interface ParsedSettings {
  settings: Settings;
  /** What is missing or unreadable in the settings block. */
  gaps: string[];
}

/** The `Value` fragment of a board field value. */
export interface FieldValue {
  /** Option name of a single-select value. */
  name?: string;
  /** When a single-select value was last set. */
  updatedAt?: string;
  /** A text value. */
  text?: string;
  /** A number value. */
  number?: number;
}
/** A GraphQL connection reduced to the count and the nodes read. */
export interface Connection<T> {
  /** Total on the server; `nodes` may hold fewer. */
  totalCount: number;
  nodes: T[];
}

/** The `IssueFacts` fragment plus `id` and `editIds`. */
export interface IssueContent {
  /** Issue node id. */
  id: string;
  /** Issue number in its repository. */
  number: number;
  title: string;
  state: 'OPEN' | 'CLOSED';
  /** When the issue was closed, or null while open. */
  closedAt: string | null;
  body: string;
  /** The repository: canonical nameWithOwner and its owner login. */
  repository: { nameWithOwner: string; owner: { login: string } };
  /** The milestone, or null when the issue has none. */
  milestone: { number: number; state: string } | null;
  /** The author, or null when the account was deleted. */
  author: { login: string } | null;
  assignees: Connection<{ login: string }>;
  labels: Connection<{ name: string }>;
  /** Issues that block this one; `stateReason` is null while open. */
  blockedBy: Connection<{ number: number; state: string; stateReason: string | null }>;
  /** Linked branches; `ref` is null when the branch was deleted. */
  linkedBranches: Connection<{ ref: { name: string } | null }>;
  /** Pull requests that close the issue when merged. */
  closedByPullRequestsReferences: Connection<{
    number: number;
    isCrossRepository: boolean;
    headRefName: string;
    headRepository: { nameWithOwner: string } | null;
    authorAssociation: string;
    author: { login: string } | null;
    mergedAt: string | null;
  }>;
  /** Body edits; `editor` is null for a deleted account, `deletedAt` is null unless the edit was deleted. */
  userContentEdits: Connection<{ editor: { login: string } | null; deletedAt: string | null }>;
  /** Edit ids, newest first, from the reread's `userContentEdits { nodes { id } }`. */
  editIds: string[];
}

/** One project item as the board query returns it. */
export interface BoardItem {
  /** Project item node id. */
  id: string;
  /** Item type, such as `ISSUE`. */
  type: string;
  isArchived: boolean;
  /** The Status value, or null when unset. */
  status: { name: string; updatedAt: string } | null;
  /** The Phase field value, or null when unset. */
  phase: FieldValue | null;
  /** The Run phase field value, or null when unset. */
  runPhase: FieldValue | null;
  /** The Attempt field value, or null when unset. */
  attempt: FieldValue | null;
  /** The Run thread field value, or null when unset. */
  runThread: FieldValue | null;
  content: IssueContent;
}

/** The outcome of one program call; a nonzero exit is a result, not a throw. */
export interface CallResult {
  /** Exit code, or null when the program did not exit. */
  code: number | null;
  /** Captured standard output. */
  stdout: string;
  /** Captured standard error. */
  stderr: string;
  /** True when the call was cut off at `timeoutMs`. */
  timedOut: boolean;
  /** Spawn error message, when the program could not start. */
  error?: string;
}
/** What a call may pass: its working folder, its time limit and the text of its standard input. */
export interface CallOptions {
  cwd?: string;
  timeoutMs?: number;
  /** Text written to the program's standard input, which is then closed. */
  input?: string;
}
export type Caller = (args: readonly string[], opts?: CallOptions) => Promise<CallResult>;

/** A file's identity, as the webhook secret's checks read it. */
export interface FileStat {
  /** Whether the path is a regular file. */
  isFile: boolean;
  /** The owner's uid. */
  uid: number;
  /** The mode, the file type's bits included; the permission bits are the low nine. */
  mode: number;
}

/** One open file: the identity the checks read and the bytes they accept come from this very handle. */
export interface OpenedFile {
  /** The open file's own identity, never the path's, which may name another file by then. */
  stat(): Promise<FileStat>;
  /** The whole file's bytes, read from the same handle. */
  read(): Promise<Buffer>;
  /** Closes the handle; it never decides whether the read was good. */
  close(): Promise<void>;
}

/** The file opens `readSecret` makes, so a test fakes them; the secret stays a Buffer and never becomes text. */
export interface SecretFiles {
  /** Opens the path without following a symbolic link, or throws: `ENOENT` for none, `ELOOP` for a link. */
  open(path: string): Promise<OpenedFile>;
  /** The uid the opened file must belong to: the server's own. */
  uid: number;
}

/** The webhook secret's bytes, or why the file cannot be used. */
export type SecretRead = { ok: true; secret: Buffer } | { ok: false; reason: string };

/** What the webhook gate takes from a delivery that passed the filter and age checks, or why it refused it. */
export type WebhookAccepted =
  | { ok: true; repo: string; hookId: string; delivery: string }
  | { ok: false; reason: string };

/** Why the webhook gate refused a delivery; only a refusal of the secret or the signature is counted. */
export interface WebhookRefusal {
  kind: 'secret' | 'signature' | 'filter' | 'age' | 'other';
  reason: string;
}

/** What the tool reaches outside itself through, so tests can fake it. */
export interface Deps {
  /** Runs the `gh` program. */
  gh: Caller;
  /** Runs the `git` program. */
  git: Caller;
  /** Runs the `t3` program. */
  t3: Caller;
  /** Reads a UTF-8 text file. */
  readFile(path: string): Promise<string>;
  /** Opens a file without following a symbolic link, so its identity and its bytes are the same file. */
  open(path: string): Promise<OpenedFile>;
  /** The uid of the process that runs this workflow: the webhook secret must belong to it. */
  uid: number;
  /** The current time. */
  now(): Date;
  /** A fresh value: the tick's cancel reason, and the name of a step that must never be replayed. */
  nonce(): string;
  /** The T3 home directory. */
  t3Home: string;
  /** The directory of the message templates. */
  templatesDir: string;
  /** The installed workflow files, which the trigger check reads and a `--repair` installs again. */
  installed?: TriggerInstall;
}

export type GuardOutcome =
  | { kind: 'pass'; item: BoardItem | null } // item null: factsOp's guard, which reads nothing
  | { kind: 'fail'; reason: string }
  | { kind: 'merged'; url: string; number: number }
  /** The issue carries a foreign `blocked`: the run takes no step until the label is gone. */
  | { kind: 'hold' }
  /** The owner took this attempt over, cancelled it or recorded a takeover comment for it. */
  | { kind: 'taken-over' };
/** A claim guard never holds: the hold runs only outside the board's pool. */
export type ClaimGuardOutcome = Exclude<GuardOutcome, { kind: 'hold' }>;
export interface OwnedResult {
  action: 'write' | 'skip' | 'stop' | 'merged' | 'taken-over';
  detail: string;
}
/** A claim guard; the optional `io` lets the first claim write recount the board's slots on a fresh read. */
export type OwnedGuard = (ledger: Ledger, io?: Io) => Promise<ClaimGuardOutcome>;
export type OwnedCheck = (ledger: Ledger, item: BoardItem | null) => OwnedResult;

export type AskChoice = string | { value: string; description?: string; requireReason?: boolean };

export type Op =
  | { op: 'name'; title: string; subject: string; tags: string[] }
  | { op: 'step'; name: string; run: (io: Io) => Promise<unknown> } // the value is JSON by convention
  | {
      op: 'owned';
      name: string;
      intent: Intent;
      guard: OwnedGuard;
      check: OwnedCheck;
      write: () => Promise<void>;
      /** Applied in the update that records the intent. */
      record?: (l: Ledger) => Ledger;
      /** The run-record fields this write adds, in the same step as the ledger change. */
      runRecord?: Partial<RunRecord>;
    }
  | {
      op: 'agent';
      name: string;
      kind: 'task' | 'switch' | 'keeper' | 'smoke';
      brief: string;
      project?: string;
      thread?: unknown;
      model?: EngineModel;
      workspace?: Workspace;
      title?: string;
      timeout: string;
    }
  | { op: 'ask'; name: string; title: string; choices: AskChoice[]; data: unknown }
  | { op: 'wait'; name: string; channel: string; timeout: string; waiting?: Waiting }
  | {
      op: 'prWait';
      name: string;
      project: string;
      url: string;
      until: 'checks' | 'merged';
      timeout: string;
      /** The wait a checks or merge wait is, marked in the run record for as long as it lasts. */
      waiting?: Waiting;
    }
  | { op: 'sleep'; name: string; duration: string }
  | { op: 'stop'; reason: string }
  | { op: 'skip'; reason: string }
  | { op: 'within'; pool: string; body: () => Generator<Op, unknown, unknown> }
  | { op: 'start'; name: string; workflow: string; payload: unknown; key: string; subject: string }
  | {
      op: 'runs';
      name: string;
      workflow: string;
      tag?: string;
      keyPrefix?: string;
      statuses: string[];
    }
  | { op: 'cancel'; name: string; runId: string; reason: string }
  | { op: 'signal'; name: string; workflow: string; channel: string; value: unknown };

export interface AgentOutcome<V> {
  outcome: 'done' | 'failed';
  value?: V;
  reason?: string;
  thread?: unknown;
  threadId?: string;
}
export interface AskAnswer {
  choice: string;
  reason?: string;
  /** Who answered, as the engine labels it: a client, a thread title or `t3 workflow signal`; never checked. */
  answeredBy?: string;
  /**
   * The session a page answer records, kept in the journal beside `answeredBy`. It sets the answer's page line, and
   * a close question's answer counts only when it is present; it never decides an ordinary parked answer.
   */
  answeredBySession?: string;
}
export interface Standing {
  state: 'open' | 'merged' | 'closed';
  checks: 'passing' | 'failing' | 'pending' | 'none';
  url: string;
}
export type RunEnd =
  | { outcome: 'completed'; issueState: string; pullRequest: string }
  /** The tick's end: what each board it conducted came to. */
  | { outcome: 'completed'; results: BoardResult[] }
  | { outcome: 'stopped'; reason: string }
  | { outcome: 'skipped'; reason: string };

/** The run's state, carried between its sub-generators. */
export interface RunState {
  /** The run's payload: an ordinary start's or a restart's. */
  input: RunInput;
  /** The restart's payload, or null for an ordinary run. */
  restart: RestartInput | null;
  /** The transitions a restart's proof found on the board; empty for an ordinary run. */
  established: Transition[];
  /** The model the restart's thread was launched on; an implement or care restart ends when it changes. */
  launchModel: Resolved | null;
  /** The remote head a restart's apply instruction names, or null. */
  restartHead: string | null;
  /** The change a restart's apply instruction names, or null. */
  restartChange: string | null;
  /** The change folder a restart's apply instruction names, or null. */
  restartFolder: string | null;
  /** The worktree a restart's proof found and the launch reuses, or null for a claim's own worktree. */
  restartWorktree: string | null;
  runId: string;
  deps: Deps;
  facts: ClaimFacts | null;
  done: Done[];
  turn: number;
  guards: Record<number, number>;
  ask: number;
  switches: number;
  /** The detail of the last failed switch attempt, or null when it gave none. */
  switchDetail: string | null;
  thread: unknown;
  threadId: string | null;
  confirmed: Resolved | null;
  cutoff: string | null;
  /** The refresh state the plan done's check read with the told cell, or null when no refresh was begun. */
  refreshing: 'sending' | 'sent' | null;
  acked: string[];
}

/** The host's API objects, typed `any` at exactly the calls `engine.mts` and `result.mts` make. */
export interface T3Api {
  /** Declares the workflow. */
  workflow: any;
  /** Runs a named, recorded step; `step.try` returns a failure as data. */
  step: any;
  /** `try` starts an agent turn and returns its outcome. */
  agent: { try: any };
  /** Asks the owner a question. */
  ask: any;
  /** Waits on a channel. */
  wait: any;
  /** Sleeps for a duration. */
  sleep: any;
  /** Ends the run stopped. */
  stop: any;
  /** Ends the run skipped. */
  skip: any;
  /** Holds a place in a named pool while `body` runs. */
  within: any;
  /** Starts another run and returns its id. */
  start: any;
  /** Lists runs. */
  runs: any;
  /** Cancels another run. */
  cancel: any;
  /** Wakes a run's wait. */
  signal: any;
  /** Sets the run title. */
  title: any;
  /** Sets the run subject. */
  subject: any;
  /** Sets the run tags. */
  tags: any;
  /** `wait` waits for a pull request's checks or merge. */
  pullRequests: { wait: any };
  /** `entry` opens a keyed store entry; `entries` lists them by prefix. */
  store: { entry: any; entries: any };
  /** The timer trigger constructor. */
  every: any;
  /** The webhook trigger constructor. */
  webhook: any;
}
export interface EffectApi {
  /** Builds an Effect function. */
  fn: any;
  /** Runs a generator as an Effect. */
  gen: any;
  /** Wraps a promise as an Effect. */
  tryPromise: any;
  /** Maps an Effect's value. */
  map: any;
  /** Reads the current context (T3 0.1.15 has `context`, not `services`). */
  context: any;
  /** Runs an Effect with a context as a promise. */
  runPromiseWith: any;
}
export interface SchemaApi {
  Unknown: any;
  String: any;
  Number: any;
  Boolean: any;
  Null: any;
  Struct: any;
  /** Marks a struct field optional. */
  optional: any;
  Literals: any;
  NullOr: any;
  Array: any;
  /** One of several variants: its members as an array, the host's second argument being options. */
  Union: any;
}
export interface OptionApi {
  /** True for `Option.none`. */
  isNone: any;
}
/** The host globals; the engine reads them once with `globalThis as unknown as EngineGlobals`. */
export interface EngineGlobals {
  T3: T3Api;
  Effect: EffectApi;
  Schema: SchemaApi;
  Option: OptionApi;
}

/** What the engine hands `onEnd` as its second argument. */
export interface EngineEnd {
  /** The run id. */
  id: string;
  /** One of these four in T3 0.1.15; any other outcome a later engine adds keeps the ledger. */
  outcome: 'completed' | 'stopped' | 'cancelled' | 'skipped' | (string & {});
  reason?: string;
}

/** What `drive` and `perform` carry: the run id for the ledger key and the globals read once. */
export interface EngineCtx {
  runId: string;
  g: EngineGlobals;
}

/** `node:child_process` `execFile`, so a test can inject its own. */
export type ExecFile = typeof import('node:child_process').execFile;

/** One pull request a thread watches, as `t3 thread show --json` names it: its number and its URL, each when present. */
export interface ThreadPullRequest {
  /** The pull request's number, or null when the thread's list names only its URL. */
  number: number | null;
  /** The pull request's URL, or null when the thread's list names only its number. */
  url: string | null;
  /** T3's word for its state: `open`, `merged` or `closed`; empty when the list names none. */
  state: string;
}

/** What `t3 thread show --json` tells, reduced to the fields the tool reads. */
export interface ThreadShow {
  id: string;
  title: string;
  /** The thread's branch, or null. */
  branch: string | null;
  /** Whether the thread was archived. */
  archived: boolean;
  /** Whether the thread was settled; a settled thread is never a task's active thread. */
  settled: boolean;
  /** The thread's own status, such as `running`, `idle` or `stopped`. */
  status: string;
  /** The worktree the thread works in, or null for the project folder. */
  worktreePath: string | null;
  /** The T3 project the thread belongs to. */
  projectId: string;
  providerInstanceId: string;
  model: string;
  /** The running turn's id, or null when idle. */
  activeRunId: string | null;
  /** The thread's `updatedAt`: never earlier than its newest turn, and sometimes later. */
  lastActivityAt: string | null;
  /** The state of the thread's newest turn, when T3 reports one; `null` when it reports no turn. */
  newestTurn: 'failed' | 'running' | 'stopped' | 'done' | null;
  /** How many background tasks the thread still has. */
  pendingBackgroundTasks: number;
  /** How many requests wait for an answer. */
  pendingRequestCount: number;
  /** The pull requests the thread watches; absent from an older answer, which watches none this tool can read. */
  pullRequests?: ThreadPullRequest[];
  /** The latest messages, oldest first. */
  messages: { role: 'system' | 'user' | 'assistant'; text: string }[];
}

/** One line of the settings block: its key and value (null without `: `). */
export interface Entry {
  key: string;
  value: string | null;
}

export type TemplateName = (typeof TEMPLATE_NAMES)[number];
export type TemplateSet = Record<TemplateName, string>;
export interface BriefBase {
  repo: string;
  issue: number;
  attempt: number;
  branch: string;
  boardUrl: string;
  runId: string;
  turn: number;
}

/** One pull request of the task's branch, as `gh pr list` reports it. */
export interface PrRef {
  number: number;
  url: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  headRefName: string;
  headRepository: string;
  isCrossRepository: boolean;
  /** Numbers of the issues of the task's repository that it closes. */
  closes: number[];
  mergedAt: string | null;
}

/** One pull request as `gh pr view` prints it, with the fields the run asked for. */
export interface PrView {
  url: string;
  number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft?: boolean;
  mergeable?: string;
  headRefOid: string;
  headRefName: string;
  headRepository: string;
  isCrossRepository: boolean;
  mergedAt: string | null;
  /** Numbers of the issues of the pull request's own repository that it closes. */
  closes: number[];
  autoMergeRequest?: unknown;
  body?: string;
  comments?: unknown[];
  reviews?: unknown[];
}

/** One required check result of the care read, as `gh pr checks` reports it. */
export interface CareCheck {
  name: string;
  bucket: string;
  link: string;
  completedAt: string | null;
}

/** One remark that needs care: its key (`comment/<id>`, `review/<id>` or `inline/<id>`) and its URL. */
export interface CareRemark {
  key: string;
  url: string;
}

/** A take-over check's inputs: the run's id and the takeover comment ids a restart's payload passed. */
export interface TakeoverRule {
  runId: string;
  /** The takeover comment ids the owner's restart passed; null for an ordinary run. */
  seen: readonly number[] | null;
  /** A restart's first guard with its thread launched: ignore its own accepted take-over and comment. */
  own?: boolean;
}
/** A take-over check with the store its guard reads the run record from. */
export interface TakeoverCheck extends TakeoverRule {
  io: Io;
}

/** One caretaker write on the pull request. */
export type CareWrite = 'update' | 'arm' | 'auto-off' | 'reviewer';
/** The outcome of one care write: done, changed under it, refused, held, taken over, failed or merged. */
export type WriteOutcome =
  | { kind: 'done' }
  | { kind: 'changed' }
  | { kind: 'refused'; reason: string }
  | { kind: 'hold' }
  | { kind: 'taken-over' }
  | { kind: 'fail'; reason: string }
  | { kind: 'merged'; url: string; number: number };
/** One care write's fresh read of the pull request. */
export interface FreshCare {
  state: string;
  head: string;
  draft: boolean;
  mergeable: CareRead['mergeable'];
  autoMerge: boolean;
  /** Behind its base, or null when the write does not read it. */
  behindBy: number | null;
  /** The fresh read's review decision, on an update's fresh read. */
  review?: string;
  /** The fresh read's merge state, on an update's fresh read. */
  mergeState?: string;
  /** Whether a reviewer was already asked, on a reviewer write's fresh read. */
  reviewerAsked?: boolean;
}

/** The care state of an open pull request: its merge readiness, checks, remarks and the head's coverage. */
export interface CareRead {
  state: 'open';
  number: number;
  url: string;
  head: string;
  baseTip: string;
  behindBy: number;
  draft: boolean;
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeState: string;
  review: string;
  autoMerge: boolean;
  covered: boolean;
  reviewerAsked: boolean;
  required: string[];
  checks: CareCheck[];
  remarks: CareRemark[];
}

/** One care round's read: a merged or closed pull request, or the full state of an open one. */
export type CareRound = { state: 'merged' } | { state: 'closed' } | CareRead;

/** The kind of an open care case. */
export type CareKind = 'check' | 'conflict' | 'comment' | 'draft' | 'unreviewed';

/** One open care case, with the one line the care brief quotes. */
export interface CareItem {
  kind: CareKind;
  key: string;
  /** One line for the brief: the check's name and link, the remark's link, or the head and base. */
  text: string;
}

/** The care loop's state across rounds, rebuilt by replay. */
export interface CareState {
  /** Key -> care turns that returned done. */
  handled: Record<string, number>;
  /** Heads already tried for arming auto-merge. */
  armTried: string[];
  /** `<head>/<base tip>` pairs already tried for a branch update. */
  updateTried: string[];
  /** Whether the reviewer request was tried in this run. */
  reviewerTried: boolean;
  /** Keys the board thread has been notified of. */
  notified: string[];
  /** Head -> checks waits on `<run id>/care`. */
  shortWaits: Record<string, number>;
  /** Heads whose pull request checks wait returned early with a required check still pending. */
  instantWait: string[];
  /** Head whose checks wait returned early, checked against the next read before marking `instantWait`. */
  earlyChecks: string | null;
  /** When the last care turn ended, ISO, or null. */
  lastTurnEnded: string | null;
}

/** One care round's action: the first row of the care decision that holds. */
export type CareAction =
  | { kind: 'merged' }
  | { kind: 'closed' }
  | { kind: 'auto-off' }
  | { kind: 'turn'; cases: CareItem[] }
  | { kind: 'checks'; wait: 'engine' | 'short' | 'long' }
  | { kind: 'update' }
  | { kind: 'arm' }
  | { kind: 'reviewer' }
  | { kind: 'wait'; short: boolean; notify: CareItem[] };

/** The checks of a plan `done`: the one change folder, or why the run stops. */
export type PlanCheck = { ok: true; change: string } | { ok: false; reason: string };
/** The plan check and the refresh state read when its told cell was removed; the field is absent when no refresh began. */
export type PlanCheckRefresh = PlanCheck & { refreshing?: 'sending' | 'sent' };
/** What the refresh's fresh read found: the board's cell to send, or nothing that holds. */
export type RefreshCheck = { ok: true; cell: string } | { ok: false };
/** The checks of an implement `done`: the route to take. */
export type ImplementCheck =
  | { route: 'open'; pr: PrRef }
  | { route: 'merged'; pr: PrRef }
  | { route: 'stop'; reason: string };

export type Found = { kind: 'none' } | { kind: 'many'; count: number } | { kind: 'one'; pr: PrRef };
/** The settle of a merged pull request: the issue's state, or why the pull request is not the task's. */
export type Settled = { ok: true; issueState: string } | { ok: false; reason: string };
/** A turn's validated result, or the end of the run. */
export type Routed = StepResult | RunEnd;

/** One body edit as a guard read shows it: the editor's login, or null for a deleted account, and whether it was deleted. */
export interface BodyEdit {
  id: string;
  editor: string | null;
  deleted: boolean;
}
/** Everything the look read; `judgeLook` decides on it without touching the outside. */
export interface LookRead {
  settings: ParsedSettings;
  environmentId: string;
  /** The issue's items on the board. */
  items: BoardItem[];
  /** Edit ids of the issue body, newest first. */
  editIds: string[];
  /** The issue body's edits, newest first, each with its editor and deletion. */
  edits: BodyEdit[];
  /** True when the edit list holds every edit. */
  editsComplete: boolean;
  repo: Awaited<ReturnType<typeof readRepo>>;
  /** The agent's login. */
  agent: string;
  fields: FieldIds | { gap: string };
  projectId: string;
  /** Whether the project folder's `origin` names the repository; the URL itself is never kept. */
  originMatches: boolean;
  models: { plan: ResolveOutcome; implement: ResolveOutcome; switch?: ResolveOutcome };
  /** Ids of the active threads titled with the launch key, or the search's error. */
  threads: string[] | { error: string };
}
/** The look's reads without the thread search and the models, which `admission` does not repeat. */
export type LookBase = Omit<LookRead, 'threads' | 'models'>;
/** One check of the look: null when it passes, else the reason. */
export type LookCheck = (read: LookBase, input: LookInput) => string | null;
/** The look's journaled value holds no BoardItem, so no issue body and no edit history. */
export type LookOutcome = { ok: true; facts: ClaimFacts } | { ok: false; reason: string };

/** One transition of the D6 table: its field, the value before it and the value it writes. */
export interface TransitionSpec {
  t: Transition;
  field: keyof ClaimSnapshot;
  before: unknown;
  target: unknown;
}
/** The transition an owned step is about to make, and whether its intent is in the ledger. */
export interface Current {
  spec: TransitionSpec;
  intentRecorded: boolean;
}
/** Options of one guard judgement. */
export interface GuardOptions {
  /** Accept a closed issue and then skip Status, for an item run's Run thread write. */
  closedOk?: boolean;
}
/** What a guard reads: the settings, the server's id and the issue's items with its edit ids and edits. */
export interface GuardRead {
  settings: ParsedSettings;
  environmentId: string;
  items: BoardItem[];
  editIds: string[];
  edits: BodyEdit[];
  editsComplete: boolean;
}
export type JudgedGuard = { ok: true; item: BoardItem } | { ok: false; reason: string; closedOrGone: boolean };
/** The ledger a guard reads for the `blocked` hold; passing it asks for the check, which only runs outside the pool. */
export interface HoldCheck {
  ledger: Ledger | null;
}
/** The turn's brief and model; `cutoff` is set on the first apply turn. */
export interface TurnGuardValue {
  kind: 'turn';
  brief: string;
  model: Resolved;
  cutoff: string | null;
  /** The board's review cell this guard read, as written or `none`, written as the run's told cell. */
  reviewCell: string;
}
export type TurnGuardOutcome =
  | TurnGuardValue
  | { kind: 'fail'; reason: string }
  | { kind: 'merged'; url: string; number: number }
  | { kind: 'reswitch'; model: Resolved; cutoff: string | null }
  | { kind: 'hold' }
  | { kind: 'taken-over' };
/** The template of a turn and its inputs; a takeover answer is the record-only turn, which no `blocked` hold keeps. */
export type TurnSpec =
  | { brief: 'start' }
  | {
      brief: 'apply';
      head: string;
      change: string;
      folder?: string;
      /** The model the launch was confirmed on, when one has already been selected. */
      confirmed: Resolved | null;
      first: boolean;
    }
  | { brief: 'care'; head: string; pullRequest: string; reasons: string }
  | { brief: 'item'; item: ItemKind }
  | {
      brief: 'answer';
      phase: Phase;
      question: string;
      answer: string;
      answeredBy: string;
      takeover: boolean;
      page: boolean;
    }
  | { brief: 'continue'; phase: Phase; waitedFor: string };
/** The confirmation of a switch: accepted, or the first thing that does not hold. */
export type Confirm = { ok: true } | { ok: false; detail: string };
/** One switch attempt: confirmed, the end of the run, or failed with its detail (null when it gave none). */
export type SwitchAttempt = true | RunEnd | { failed: string | null };
/** The guard before a switch attempt: the models and the brief, or a settings gap, a stop, or the merged route. */
export type SwitchGuardOutcome =
  | { kind: 'ready'; impl: Resolved; switcher: Resolved; brief: string }
  | { kind: 'gap'; reason: string }
  | { kind: 'fail'; reason: string }
  | { kind: 'merged'; url: string; number: number }
  | { kind: 'hold' }
  | { kind: 'taken-over' };

/** How the required checks of a pull request stand, from their buckets. */
export type ChecksClass = 'failed' | 'pending' | 'passed' | 'none';
/** A case that would need a care turn; `key` is `<kind>@<head>`. */
export interface CareCase {
  kind: 'check' | 'conflict' | 'comment' | 'draft' | 'unreviewed-head' | 'auto-on-unreviewed' | 'auto-off-reviewed';
  head: string;
  key: string;
}
/** One care round's read of the pull request: terminal, or open with its care cases. */
export type PrRound = { state: 'merged' } | { state: 'closed' } | { state: 'open'; cases: CareCase[] };
/** What `careCases` reads of a pull request. */
export type CareView = Pick<PrView, 'headRefOid' | 'isDraft' | 'mergeable' | 'autoMergeRequest' | 'body'>;
/** A comment, inline comment or review: its author (null for a deleted account) and when it was made. */
export interface Remark {
  author: string | null;
  at: string | null;
}

/** Where `install` copies from: the built modules and the skill's templates. */
export interface InstallSource {
  modulesDir: string;
  templatesDir: string;
}

/** The file writes `install` makes, so a test can record their order. */
export interface InstallFs {
  writeFile(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string, opts: { recursive: true }): Promise<unknown>;
  rm(path: string, opts: { force: true; recursive?: boolean }): Promise<void>;
}

/** What the command line needs from the outside, so a test passes fakes and a temporary source. */
export interface CliDeps {
  gh: Caller;
  t3: Caller;
  env: NodeJS.ProcessEnv;
  home: string;
  /** The folder the command runs in: a plain install verifies it as a T3 project. */
  cwd: string;
  source: InstallSource;
  out: (s: string) => void;
  err: (s: string) => void;
  /** Writes a file with `mode`; `exclusive` refuses a path that already exists. */
  writeFile(path: string, data: string, opts: { mode: number; exclusive?: boolean }): Promise<void>;
  /** Moves `from` over `to` in one step, so a reader never sees a half-written file. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file, and is silent when it is already gone. */
  remove(path: string): Promise<void>;
  /** Reads a file's identity: whether it is a regular file, its owner and its mode. */
  stat(path: string): Promise<FileStat>;
  /** The current time. */
  now(): Date;
  /** 32 fresh random bytes: the webhook secret when the owner supplies none. */
  random(): Buffer;
  /** The whole of standard input, read without echo. */
  stdin(): Promise<string>;
  /** Waits `ms`, so a command that polls a run does not spin; a test passes an immediate resolve. */
  sleep(ms: number): Promise<void>;
}

/** One run as `t3 workflow show --json` reports it: its status, its detail and the result it recorded at its end. */
export interface RunView {
  status: string;
  /** The run is waiting on an `ask` step, not a pool, signal or pull request. */
  asking: boolean;
  /** The run's recorded result, as the engine left it; null when the answer holds none. */
  result: unknown;
}

/** The parts of a model cell: missing, bare (no instance or effort), or split at the first `/` and the last `#`. */
export type CellSplit =
  | { kind: 'missing' }
  | { kind: 'bare'; cell: string }
  | { kind: 'split'; instance: string; model: string; effort: string };

/** One `capabilities.optionDescriptors` entry of a provider snapshot, as far as the model match reads it. */
export interface OptionDescriptor {
  type?: unknown;
  id?: unknown;
  options?: { id?: unknown }[];
}

/** The settings block of a readme: how many markers it holds, and its lines. */
export interface SettingsBlock {
  marks: number;
  /** The block lines, or null when no block was read. */
  lines: string[] | null;
}

/** The error `execFile` passes its callback, with the kill flag of a time limit. */
export type ExecError = (NodeJS.ErrnoException & { killed?: boolean }) | null;

/** The item and project of a board write. */
export type ItemRef = Pick<ClaimFacts, 'itemId' | 'projectId'>;

/** Files by relative path, with their text. */
export type InstallFiles = Record<string, string>;

/** An op's fields without its `op` tag, as the op helpers take them. */
export type OpOf<K extends Op['op']> = Omit<Extract<Op, { op: K }>, 'op'>;

/** A validated `done` step result. */
export type DoneResult = Extract<StepResult, { kind: 'done' }>;

/** A validated `waiting` step result. */
export type WaitingResult = Extract<StepResult, { kind: 'waiting' }>;

/** A validated `question` step result. */
export type QuestionResult = Extract<StepResult, { kind: 'question' }>;

/** What a restart's proof found for the launch: the facts, the label's ownership and the apply instruction's reads. */
export interface RestartLaunch {
  facts: ClaimFacts;
  /** `held` while the restart owns `blocked`; `foreign` once another account changed it, which never turns back. */
  label: 'held' | 'foreign';
  /** The model of the resume phase. */
  model: Resolved;
  /** The claimed branch's remote head, or null when a plan restart's worktree holds the branch without one. */
  head: string | null;
  /** The branch's one change name, or null in plan. */
  change: string | null;
  /** The change folder of the apply instruction, or null in plan. */
  folder: string | null;
  /** The claim transitions the proof found on the board, which its guards read as done. */
  established: Transition[];
}

/** The proof of a restart: what it may launch with, or why it refuses. */
export type RestartProof = ({ ok: true } & RestartLaunch) | { ok: false; reason: string };

/** What step 12 and the run's later writes need of the restart. */
export interface RestartCtx {
  deps: Deps;
  runId: string;
  board: string;
  facts: ClaimFacts;
  restart: RestartInput;
  /** The transitions the proof established; the guard of step 12 reads them as done. */
  established: Transition[];
}

/** What step 14 read of the issue to decide on `blocked`; a failed read of one list is null. */
export interface RestartLabelRead {
  comments: IssueComment[] | null;
  labels: string[] | null;
  events: LabelEvent[] | null;
}

/** What step 14 decided about `blocked`, and why. */
export interface RestartLabelWrite {
  /** The decision was recorded; false stops the run. */
  ok: boolean;
  decision: 'removed' | 'kept';
  reason: string;
}

/** The owner's answer to a pause: going on, the stop choice, or none at all. */
export type PauseAnswer = 'go-on' | 'stop' | 'withdrawn';

/** What the question route needs of the run: its claim, the board and the ask number its steps are named by. */
export interface QuestionCtx {
  deps: Deps;
  runId: string;
  board: string;
  facts: ClaimFacts;
  phase: Phase;
  /** The number of the ask this route makes: its steps, the ask and the notice's reason share it. */
  ask: number;
}

/** What the handshake left behind: why the label's ownership was lost, when it was, and the label state it recorded. */
export interface HandshakeResult {
  lost: string | null;
  label: QuestionLabelWrite['label'];
}

/** One check of a smoke run. */
export interface SmokeCheck {
  name: 'settings' | 'store' | 'turn' | 'same thread';
  ok: boolean;
  detail: string;
}
/** The smoke run's result: `ok` when all four checks ran and passed. */
export interface SmokeResult {
  ok: boolean;
  checks: SmokeCheck[];
}
/** One stage of a smoke run: its check, and what the next stage needs when the check passed. */
export interface SmokeStage<T> {
  check: SmokeCheck;
  carry: T | null;
}

export interface Worktree {
  path: string;
  head: string;
  /** The branch without `refs/heads/`, or null for a detached worktree. */
  branch: string | null;
}

export interface LocalBranch {
  exists: boolean;
  /** The worktree that has the branch checked out, or null. */
  worktree: string | null;
}

export interface ThreadLaunch {
  /** The project folder. */
  project: string;
  /** The claimed branch, which exists on the remote. */
  branch: string;
  /** The thread's title. */
  launchKey: string;
  model: Resolved;
  /** The rendered instruction, the thread's first message. */
  message: string;
}

export type LaunchResult = { ok: true; thread: string; opened: boolean } | { ok: false; reason: string };

/** The one change folder a branch adds, or why there is not exactly one. */
export type ChangeRead = { ok: true; change: string; folder: string } | { ok: false; reason: string };

/** Whether a pushed plan is complete; `head` is the remote head, null when the branch is not on the remote. */
export type PlanVerdict =
  | { ok: true; head: string; change: string; folder: string }
  | { ok: false; head: string | null; reason: string };

/** One comment or review text on a pull request; `login` is null for a deleted account, `at` is in milliseconds. */
export interface Said {
  key: string;
  url: string;
  login: string | null;
  at: number;
}

/** What one thread read answered. */
export type ThreadRead =
  | { kind: 'live' | 'archived'; thread: ThreadShow }
  | { kind: 'missing' }
  | { kind: 'unknown'; detail: string };

/** The rows of the thread table, in the order they are judged. */
export type ThreadRow = 'gone' | 'unknown' | 'foreign' | 'busy' | 'switch' | 'needs' | 'failed' | 'waits' | 'quiet';

export interface ThreadFacts {
  /** Null for a task. */
  item: ItemKind | null;
  runPhase: string | null;
  /** The id "Run thread" holds. */
  id: string;
  thread: ThreadRead;
  /** The open pull request of the claimed branch; undefined for an item run. */
  pull?: CareRead | 'none' | 'unknown';
  /** Read only where the switch may be due. */
  plan?: PlanVerdict | 'unknown';
  /** Whether the thread's messages hold the apply instruction of this launch key. */
  applySent: boolean;
  /** Why the live thread is not the item's own; null when it is. */
  foreign: string | null;
}

/** What a pull request needs of its agent; `key` tells one need from another, `text` says it to the thread. */
export interface Need {
  key: string;
  text: string;
}

export interface ThreadVerdict {
  row: ThreadRow;
  need?: Need;
  detail?: string;
}

/** The claim whose pull requests a tick keeps up, as the tick read it. */
export interface PullFacts {
  board: string;
  projectId: string;
  /** The board's run fields, or why they are not all there. */
  fields: BoardFields;
  /** The Run phase the tick read. */
  runPhase: string | null;
  repo: string;
  issue: number;
  attempt: number;
  agent: string;
  branch: string;
  defaultBranch: string;
  project: string;
}

/** One notice to the board thread about an item. */
export interface Notice {
  board: string;
  repo: string;
  issue: number;
  attempt: number;
  /** The item's thread, or null when it has none. */
  thread: string | null;
  /** What is sent once: a state of the thread table, or the reason. */
  key: string;
  reason: string;
  need: string;
  /** Text of the task, shown as data. */
  text: string;
}

export interface StateEntry {
  /** `<attempt>/<remote head>/<row>[:<need>]`. */
  state: string;
  /** When a tick first found this state. */
  since: string;
  /** When each action of this state was made. */
  done: { continue?: string; notice?: string };
  /** The once-only writes already tried, which outlive the state. */
  tried: string[];
}

export type DueAction = 'continue' | 'notice' | 'switch';
