import { originMatches } from './claim.mts';
import { helperModel, keeper, keeperFolder, projectThreads } from './keeper.mts';
import { attempt, isFailure } from './ops.mts';
import type {
  AgentOutcome,
  BoardItem,
  Deps,
  ListedThread,
  Op,
  ProjectGap,
  ProjectOutcome,
  RepoProject,
  Store,
  StoreFailure,
  TickCtx,
} from './conductor.types.mts';

/** The store entry holding one repository's T3 project folder. */
const PROJECT_PREFIX = 'project-conductor/project/';
/** How long a listing that named no single project stands before a timer or webhook tick lists again. */
const MISS_HOLDS_MS = 24 * 60 * 60 * 1000;
const RELIST = 'To list the projects again at once, run `cli.mjs tick --board <url>`.';
/** The remedy of the listing turn's two missing prerequisites. */
const KEEPER_REMEDY =
  'Run `cli.mjs install --project <folder>` with the T3 project of this repository, or open that folder in T3 Code and run it again.';
const MODEL_REMEDY =
  'Set `model.implement`, or `model.switch` for a cheaper one, in the board readme block to a model of a provider instance the host lists.';

/** The distinct repositories the board's items name, in board order. */
export function repositoriesOf(items: BoardItem[]): string[] {
  const repos: string[] = [];
  for (const item of items) {
    const repo = item.content.repository.nameWithOwner;
    if (!repos.includes(repo)) repos.push(repo);
  }
  return repos;
}

/** The store key of one repository's project entry. */
export function projectKey(repo: string): string {
  return `${PROJECT_PREFIX}${repo}`;
}

/** The message of one repository's project gap, for the status and the board's result. */
export function projectGapMessage(repo: string, outcome: { gap: ProjectGap; named?: string[] }): string {
  switch (outcome.gap) {
    case 'no project':
      return `The repository ${repo} has no T3 project whose origin names it: open its folder in T3 Code, or run \`cli.mjs install --project <folder>\` there. ${RELIST}`;
    case 'several projects':
      return `The repository ${repo} has ${outcome.named?.length ?? 2} T3 projects whose origin names it: ${(outcome.named ?? []).join(', ')}. Keep one of them, or add the others' folders to another repository. ${RELIST}`;
    case 'no keeper project':
      return `No keeper project is recorded, so the conductor cannot list the T3 projects of ${repo}. ${KEEPER_REMEDY}`;
    case 'no helper model':
      return `This board has no helper model, so the conductor cannot list the T3 projects of ${repo}. ${MODEL_REMEDY}`;
  }
}

/** The threads of a folder that is a T3 project of `repo`: it exists in git, its `origin` names the repository, and `t3` lists it. */
async function checkedThreads(deps: Deps, repo: string, folder: string): Promise<ListedThread[] | null> {
  const inside = await deps.git(['-C', folder, 'rev-parse', '--show-toplevel']);
  if (inside.code !== 0) return null;
  const origin = await deps.git(['-C', folder, 'remote', 'get-url', 'origin']);
  if (origin.code !== 0 || !originMatches(origin.stdout, repo)) return null;
  return projectThreads(deps.t3, folder);
}

/** Whether a folder is a T3 project of `repo`. */
export async function checkFolder(deps: Deps, repo: string, folder: string): Promise<boolean> {
  return (await checkedThreads(deps, repo, folder)) !== null;
}

/**
 * The stored project folder when it still passes the check, with the threads the check listed, or null; a missing entry
 * is null. A store that fails the read throws, so the tick ends the board's part instead of taking the failure for a
 * missing entry and replacing it.
 */
export async function readProject(deps: Deps, store: Store, repo: string): Promise<RepoProject | null> {
  const value = await store.get(projectKey(repo));
  if (isFailure(value)) throw new Error(value.failed);
  const folder = (value as { folder?: unknown } | null)?.folder;
  if (typeof folder !== 'string' || folder === '') return null;
  const threads = await checkedThreads(deps, repo, folder);
  return threads === null ? null : { folder, threads };
}

/** The folder of `readProject`, for a caller that needs no thread. */
export async function readProjectEntry(deps: Deps, store: Store, repo: string): Promise<string | null> {
  return (await readProject(deps, store, repo))?.folder ?? null;
}

type Miss = { gap: 'no project' } | { gap: 'several projects'; named: string[] };

/** The remembered miss of `repo` while it still holds, or null. */
async function heldMiss(store: Store, repo: string, now: Date): Promise<Miss | null> {
  const value = (await store.get(projectKey(repo))) as { missedAt?: unknown; named?: unknown } | null;
  if (typeof value?.missedAt !== 'string') return null;
  if (!(now.getTime() - Date.parse(value.missedAt) < MISS_HOLDS_MS)) return null;
  const named = Array.isArray(value.named) ? value.named.map(String) : [];
  return named.length > 1 ? { gap: 'several projects', named } : { gap: 'no project' };
}

/**
 * Remembers a completed listing that named no single project, so the next ticks start no model for it. A folder the
 * entry already holds is kept, since a check can fail for a moment. A store that does not take the entry only means
 * the next tick lists again.
 */
function* rememberMiss(ctx: TickCtx, subject: string, repo: string, named: string[]): Generator<Op, Miss, unknown> {
  yield* attempt(`${subject} miss`, async (io) => {
    const old = (await io.store.get(projectKey(repo))) as { folder?: unknown } | null;
    // A failed read may hide a folder: write nothing, and the next tick lists again.
    if (isFailure(old)) return old;
    const folder = typeof old?.folder === 'string' ? { folder: old.folder } : {};
    return io.store.put(projectKey(repo), { ...folder, missedAt: ctx.deps.now().toISOString(), named });
  });
  return named.length > 1 ? { gap: 'several projects', named } : { gap: 'no project' };
}

/**
 * The folders the listing turn named for `repo`, as it claims them; code checks each one itself. Only a turn that
 * reports its one call done counts, so a partial listing is never cached: it is null.
 */
function namedFor(outcome: AgentOutcome<unknown>, repo: string): string[] | null {
  if (outcome.outcome !== 'done') return null;
  const value = outcome.value as { done?: unknown; projects?: unknown } | undefined;
  if (value?.done !== true) return null;
  const projects = value.projects;
  if (!Array.isArray(projects)) return null;
  const wanted = repo.toLowerCase();
  return projects.flatMap((p: { folder?: unknown; repository?: unknown }) =>
    typeof p?.folder === 'string' && p.folder !== '' && String(p.repository).toLowerCase() === wanted ? [p.folder] : [],
  );
}

/** The verified folders of `repo` the helper named: each one checked in code, each once. */
function* verifyAll(
  ctx: TickCtx,
  repo: string,
  folders: string[],
  subject: string,
): Generator<Op, string[] | StoreFailure, unknown> {
  const verified: string[] = [];
  for (const folder of folders) {
    const ok = yield* attempt(`${subject} check ${folder}`, () => checkFolder(ctx.deps, repo, folder));
    if (isFailure(ok)) return ok;
    if (ok && !verified.includes(folder)) verified.push(folder);
  }
  return verified;
}

/**
 * The T3 project of one repository: the verified store entry, else one keeper turn that lists the projects and the
 * folders code verifies for this repository, then the entry. Nothing the helper says is trusted.
 */
export function* projectOf(ctx: TickCtx, repo: string): Generator<Op, ProjectOutcome | StoreFailure, unknown> {
  const subject = `project ${repo} ${ctx.board.ref.url}`;
  const known = yield* attempt(`${subject} entry`, (io) => readProjectEntry(ctx.deps, io.store, repo));
  if (isFailure(known)) return known;
  if (known !== null) return { folder: known };
  // A hand tick is the owner asking: it lists again at once.
  if (ctx.input.trigger !== 'hand') {
    const miss = yield* attempt(`${subject} held-miss`, (io) => heldMiss(io.store, repo, ctx.deps.now()));
    if (miss !== null) return miss;
  }
  return yield* listProject(ctx, repo, subject);
}

/** One keeper turn that lists the T3 projects, then the code's checks and the entry, or the remembered miss. */
function* listProject(
  ctx: TickCtx,
  repo: string,
  subject: string,
): Generator<Op, ProjectOutcome | StoreFailure, unknown> {
  const keeperEntry = yield* keeperFolder(ctx, subject);
  if (isFailure(keeperEntry)) return keeperEntry;
  if ('gap' in keeperEntry) return { gap: keeperEntry.gap };
  const model = yield* helperModel(ctx, subject);
  if (isFailure(model)) return model;
  if ('gap' in model) return { gap: model.gap };
  const listed = yield* keeper(`${subject} list`, {
    project: keeperEntry.folder,
    model: model.engine,
    call: { tool: 't3_project_list' },
  });
  const claimed = namedFor(listed, repo);
  if (claimed === null) return { gap: 'no project' };
  const verified = yield* verifyAll(ctx, repo, claimed, subject);
  if (isFailure(verified)) return verified;
  if (verified.length !== 1) return yield* rememberMiss(ctx, subject, repo, verified);
  const written = yield* attempt(`${subject} write`, (io) => io.store.put(projectKey(repo), { folder: verified[0] }));
  if (isFailure(written) || written !== null)
    return { failed: isFailure(written) ? written.failed : 'the store did not take the entry' };
  return { folder: verified[0]! };
}
