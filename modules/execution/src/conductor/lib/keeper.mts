import { CommandError, fail } from './github.mts';
import { render } from './messages.mts';
import { resolveCell } from './models.mts';
import { agent, attempt, isFailure } from './ops.mts';
import { threadShow } from './server.mts';
import type {
  AgentOutcome,
  Deps,
  EngineModel,
  KeeperCall,
  Op,
  Resolved,
  StoreFailure,
  TickCtx,
} from './conductor.types.mts';

/** The store entry holding this server's keeper folder: the project a helper turn runs in. */
export const KEEPER_KEY = 'project-conductor/keeper';
/** The helper turn's limit: one listing or one organize call of a short model. */
const KEEPER_TIMEOUT = '5 minutes';

/**
 * The keeper brief, word for word the template `modules/execution/skills/project-conductor/templates/keeper.md`; a test keeps the two
 * equal. `keeper` builds it in code because its arguments are the brief's only inputs, and no `Deps` reaches it.
 */
export const KEEPER_TEMPLATE = `You are the conductor's helper turn. Load no skill, read no file and change no file. Make exactly the one T3 tool call below; load the tool with ToolSearch when it is not loaded.

{{call}}

When the call is refused, do not try another way: make none of the calls after it except the last one, and return what it answered.

A program reads the result of this turn, not a person. End the turn with \`t3_submit_output\`: \`{"done": <true when the call succeeded>, "detail": "<at most 500 characters: the answer or error of the call, or empty>"}\`, and add \`"projects": [{"id": "<the project's id>", "folder": "<its folder path>", "repository": "<owner/name>"}]\` only when the call above is \`t3_project_list\`, with every page of its list and no other field.

Then settle this helper thread with \`t3_thread_organize\` and \`settle\`, so it is not left live.
`;

/** The one call a keeper turn names, in the words the brief gives it. */
export function callText(call: KeeperCall): string {
  switch (call.tool) {
    case 't3_project_list':
      return 'Call `t3_project_list`, following every page of it, and return every project it names.';
    case 't3_thread_organize':
      return `Call \`t3_thread_organize\` with \`threadId\` "${call.threadId}" and \`action\` "${call.action}".`;
    case 't3_thread_interrupt':
      return `Call \`t3_thread_interrupt\` with \`threadId\` "${call.threadId}".`;
  }
}

/** The keeper turn's brief: the template with the one call it makes. */
export function keeperBrief(call: KeeperCall): string {
  return render(KEEPER_TEMPLATE, { call: callText(call) });
}

/**
 * One keeper turn on `model.switch` in the keeper folder, workspace `root`, with the keeper template: the turn makes
 * exactly one call, and its answer is never trusted, since code reads every folder and flag again.
 */
export function* keeper(
  name: string,
  op: { project: string; model: EngineModel; call: KeeperCall },
): Generator<Op, AgentOutcome<unknown>, unknown> {
  return yield* agent({
    name,
    kind: 'keeper',
    brief: keeperBrief(op.call),
    project: op.project,
    model: op.model,
    workspace: { type: 'root' },
    timeout: KEEPER_TIMEOUT,
  });
}

/**
 * The one answer of the command that means the folder is not a T3 project at all: T3's own wording, anchored to the
 * whole trimmed message so a prefixed or wrapped failure — `cannot access database: permission denied`, an `ENOENT`
 * naming another file — is never read as a missing project.
 */
const NOT_A_PROJECT = /^No T3 Code project matches(?:\s.*)?$/;

/**
 * Whether `t3 thread list --project <folder> --json` answers as it does inside a T3 project, and only then. A nonzero
 * exit whose message is T3's own "no project matches" is `false`; any other failure of the command, or an answer that is
 * not a list, throws, so an operational failure never reads as missing configuration.
 */
export async function folderIsProject(t3: Deps['t3'], folder: string): Promise<boolean> {
  const name = 't3 thread list';
  const r = await t3(['thread', 'list', '--project', folder, '--json']);
  if (r.code !== 0) {
    if (!r.timedOut && NOT_A_PROJECT.test(r.stderr.trim())) return false;
    fail(name, r);
  }
  let body: unknown;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    throw new CommandError(`${name}: exit 0: output is not JSON`);
  }
  if (!Array.isArray(body)) throw new CommandError(`${name}: exit 0: the answer is not a list`);
  return true;
}

/**
 * The stored keeper folder, or why there is none: the entry must hold a folder that `t3` still lists as a project. A
 * store that fails reading the entry, or a `t3` call that fails, is a failure of the tick, never a gap.
 */
export function* keeperFolder(
  ctx: Pick<TickCtx, 'deps'>,
  subject: string,
): Generator<Op, { folder: string } | { gap: 'no keeper project' } | StoreFailure, unknown> {
  const value = yield* attempt(`${subject} keeper-entry`, (io) => io.store.get(KEEPER_KEY));
  if (isFailure(value)) return value;
  const folder = (value as { folder?: unknown } | null)?.folder;
  if (typeof folder !== 'string' || folder === '') return { gap: 'no keeper project' };
  const ok = yield* attempt(`${subject} keeper-check`, () => folderIsProject(ctx.deps.t3, folder));
  if (isFailure(ok)) return ok;
  return ok ? { folder } : { gap: 'no keeper project' };
}

/**
 * The keepers' model: `model.switch` of the board, resolved by the conductor's resolver, or the gap. A resolver call
 * that throws is a failure of the tick; an unresolved cell is the board's configuration and so the gap.
 */
export function* keeperModel(
  ctx: TickCtx,
  subject: string,
): Generator<Op, Resolved | { gap: 'no switch model' } | StoreFailure, unknown> {
  const outcome = yield* attempt(`${subject} switch-model`, () =>
    resolveCell('switch', ctx.settings.model.switch, ctx.deps.readFile, ctx.deps.t3Home),
  );
  if (isFailure(outcome)) return outcome;
  if (!outcome.ok) return { gap: 'no switch model' };
  return outcome.value;
}

/** The flag one organize action sets, as `t3 thread show --json` reports it. */
function flagSet(thread: { archived: boolean; settled: boolean }, action: 'settle' | 'archive'): boolean {
  return action === 'archive' ? thread.archived : thread.settled;
}

/**
 * Settles or archives one thread with a keeper turn and reads `t3 thread show --json` back: `done` only when the
 * flag is set, so a helper turn that reports success without effect changes nothing.
 */
export function* organize(
  ctx: TickCtx,
  threadId: string,
  action: 'settle' | 'archive',
): Generator<Op, 'done' | 'undone' | StoreFailure, unknown> {
  const subject = `organize ${action} ${threadId}`;
  const folder = yield* keeperFolder(ctx, subject);
  if (isFailure(folder) || 'gap' in folder) return isFailure(folder) ? folder : 'undone';
  const model = yield* keeperModel(ctx, subject);
  if (isFailure(model) || 'gap' in model) return isFailure(model) ? model : 'undone';
  const outcome = yield* keeper(`${subject} turn`, {
    project: folder.folder,
    model: model.engine,
    call: { tool: 't3_thread_organize', threadId, action },
  });
  if (outcome.outcome !== 'done') return 'undone';
  // A read-back that cannot be made, or a flag that is not set, leaves the step undone: code never trusts the turn.
  const shown = yield* attempt(`${subject} read-back`, () => threadShow(ctx.deps.t3, threadId));
  return isFailure(shown) || !flagSet(shown, action) ? 'undone' : 'done';
}
