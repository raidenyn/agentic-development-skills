import { itemKind } from './admission.mts';
import { agentLogin, readBack, readBoard, readRepo, setOption } from './board.mts';
import { freshClaim } from './fresh-claim.mts';
import { CommandError } from './github.mts';
import { claimedBranch, type OwnThread, ownThread, projectIdOf } from './items.mts';
import { applyBrief, applyIn, loadTemplates, planCheckMessage } from './messages.mts';
import { resolveCell } from './models.mts';
import { checkPlan } from './plan-check.mts';
import { readProjectEntry } from './projects.mts';
import { launchKey } from './run-key.mts';
import { sendMessage, threadShow } from './server.mts';
import { parseSettings } from './settings.mts';
import { markTried, stateKey } from './states.mts';
import { isIdle } from './thread-table.mts';
import type {
  BoardItem,
  BriefBase,
  Deps,
  FieldIds,
  PlanVerdict,
  Resolved,
  Settings,
  Store,
  SwitchEnd,
  SwitchInput,
  ThreadShow,
} from './conductor.types.mts';

/** How many messages are searched for an apply instruction that was sent already. */
const MESSAGES = 100;

interface SwitchFacts {
  settings: Settings;
  fields: FieldIds;
  itemId: string;
  projectId: string;
  defaultBranch: string;
  branch: string;
  /** The id "Run thread" holds. */
  thread: string;
  own: OwnThread;
}
type Read = { ok: true; facts: SwitchFacts } | { ok: false; end: SwitchEnd };

const stopped = (reason: string): Extract<SwitchEnd, { end: 'stopped' }> => ({ end: 'stopped', reason });
const refuse = (reason: string): Read => ({ ok: false, end: stopped(reason) });

/** How the run ends for an item that is not in `plan`; null when it is. */
function phaseEnd(item: BoardItem): SwitchEnd | null {
  if (itemKind(item) !== null) return stopped('an item run is never switched');
  const phase = item.runPhase?.name ?? null;
  if (phase === 'plan') return null;
  if (phase === 'implement' || phase === 'care') return { end: 'skipped', reason: 'already switched' };
  return stopped(`Run phase is ${phase ?? 'empty'}, not plan`);
}

/** The T3 project id of the repository, or null when its folder is not known or lists no thread. */
async function repoProject(deps: Deps, store: Store, repo: string): Promise<string | null> {
  const folder = await readProjectEntry(deps, store, repo);
  return folder === null ? null : projectIdOf(deps.t3, folder);
}

/** The claim read fresh, or how the run ends. A failed read throws. */
export async function readSwitch(deps: Deps, store: Store, input: SwitchInput): Promise<Read> {
  const { board, repo, issue, attempt } = input;
  const [{ projectId, readme, fields }, agent] = await Promise.all([readBoard(deps.gh, board), agentLogin(deps.gh)]);
  if ('gap' in fields) return refuse(`field gap: ${fields.gap}`);
  const claim = await freshClaim(deps, { projectId, repo, issue, attempt, agent });
  if (!claim.ok) return refuse(claim.reason);
  const { item } = claim;
  const end = phaseEnd(item);
  if (end !== null) return { ok: false, end };
  const thread = item.runThread?.text ?? '';
  if (thread === '') return refuse('Run thread is empty');
  const branch = claimedBranch(item, repo);
  if (branch === null) return refuse('the issue has no single claimed branch');
  const [canonical, project] = await Promise.all([readRepo(deps.gh, repo), repoProject(deps, store, repo)]);
  if ('unreadable' in canonical || canonical.defaultBranch === null) return refuse(`repository unreadable: ${repo}`);
  if (project === null) return refuse(`no T3 project is known for ${repo}`);
  return {
    ok: true,
    facts: {
      settings: parseSettings(readme).settings,
      fields,
      itemId: item.id,
      projectId,
      defaultBranch: canonical.defaultBranch,
      branch,
      thread,
      own: { projectId: project, branch, launchKey: launchKey(repo, issue, attempt) },
    },
  };
}

/** How the run ends when the thread may get no message now; null when it may. */
async function threadEnd(deps: Deps, facts: SwitchFacts): Promise<SwitchEnd | null> {
  const thread = await threadShow(deps.t3, facts.thread);
  const foreign = ownThread(thread, facts.own);
  if (foreign !== null) return stopped(foreign);
  return isIdle(thread) ? null : { end: 'skipped', reason: 'the thread is no longer idle' };
}

/** Tells the thread why its plan is not ready, once per head. */
async function tellThread(
  deps: Deps,
  store: Store,
  facts: SwitchFacts,
  base: BriefBase,
  told: { head: string; reason: string },
): Promise<SwitchEnd> {
  const busy = await threadEnd(deps, facts);
  if (busy !== null) return busy;
  const text = planCheckMessage(await loadTemplates(deps.readFile, deps.templatesDir), base, told.head, told.reason);
  const first = await markTried(store, stateKey(base.repo, base.issue), `plan-check ${told.head}`);
  if (first) await sendMessage(deps.t3, facts.thread, text);
  return stopped(`the plan is not ready: ${told.reason}`);
}

const modelOf = (thread: ThreadShow): string => `${thread.providerInstanceId}/${thread.model}`;

/** Sets the implement model and reads it back; the reason it is not set, or null. */
async function setModel(deps: Deps, thread: string, model: Resolved): Promise<string | null> {
  const { instanceId, model: slug, options } = model.configure;
  const args = ['thread', 'configure', thread, '--provider', instanceId, '--model', slug];
  for (const [id, value] of Object.entries(options)) args.push('--option', `${id}=${value}`);
  try {
    const r = await deps.t3(args);
    if (r.code !== 0) return `t3 thread configure: exit ${r.code}: ${r.stderr.trim()}`;
    const found = modelOf(await threadShow(deps.t3, thread));
    const wanted = `${instanceId}/${slug}`;
    return found === wanted ? null : `the thread runs ${found}, not ${wanted}`;
  } catch (error) {
    if (error instanceof CommandError) return error.message;
    throw error;
  }
}

/** Writes "Run phase" `implement` and reads it back. */
async function writePhase(deps: Deps, facts: SwitchFacts, input: SwitchInput): Promise<SwitchEnd> {
  await setOption(deps.gh, facts, facts.fields.runPhase, facts.fields.implement);
  const { repo, issue } = input;
  const written = (item: BoardItem) => item.runPhase?.name === 'implement';
  await readBack(deps.gh, { repo, issue, projectId: facts.projectId }, written, 'Run phase');
  return { end: 'completed', thread: facts.thread };
}

/** Sets the model, sends the apply instruction and writes the Run phase, or says why not. */
async function implement(
  deps: Deps,
  facts: SwitchFacts,
  input: SwitchInput,
  base: BriefBase,
  plan: Extract<PlanVerdict, { ok: true }>,
): Promise<SwitchEnd> {
  const unready = await threadEnd(deps, facts);
  if (unready !== null) return unready;
  const { settings, thread } = facts;
  const resolved = await resolveCell('implement', settings.model.implement, deps.readFile, deps.t3Home);
  if (!resolved.ok) return { ...stopped(resolved.gap), notice: true };
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const text = applyBrief(templates, base, resolved.value, settings, plan);
  const failed = await setModel(deps, thread, resolved.value);
  if (failed !== null) return { ...stopped(failed), notice: true };
  const changed = await threadEnd(deps, facts);
  if (changed !== null) return changed;
  await sendMessage(deps.t3, thread, text);
  return writePhase(deps, facts, input);
}

/**
 * The switch itself, made while the board's lock is held: every condition read fresh, then the model, the apply
 * instruction and "Run phase". A failed read or write throws; the next try reads what was done and goes on from there.
 */
export async function makeSwitch(deps: Deps, store: Store, input: SwitchInput, runId: string): Promise<SwitchEnd> {
  const read = await readSwitch(deps, store, input);
  if (!read.ok) return read.end;
  const { facts } = read;
  const thread = await threadShow(deps.t3, facts.thread, MESSAGES);
  const foreign = ownThread(thread, facts.own);
  if (foreign !== null) return stopped(foreign);
  if (applyIn(thread.messages, facts.own.launchKey)) return writePhase(deps, facts, input);
  const { board, repo, issue, attempt, head } = input;
  const base: BriefBase = { board, repo, issue, attempt, branch: facts.branch, runId };
  const plan = await checkPlan(deps, { repo, defaultBranch: facts.defaultBranch, branch: facts.branch }, head);
  if (!plan.ok) return tellThread(deps, store, facts, base, { head, reason: plan.reason });
  return implement(deps, facts, input, base, plan);
}
