import { ADMISSION_ROLES } from './admission.mts';
import { readBoardHead, readBoardItems, readReadmeById, readRepo } from './board.mts';
import { resolveCell, resolveHelper } from './models.mts';
import { repositoriesOf } from './projects.mts';
import { canonicalBoard } from './run-key.mts';
import { environmentId } from './server.mts';
import { gapMessage, namesServer, parseSettings } from './settings.mts';
import type { BoardRef, Deps, Preflight, RepoGaps, Settings } from './conductor.types.mts';

/** The server's own environment id, or null when its file cannot be read: then no board can be told to be ours. */
async function thisServer(deps: Deps): Promise<string | null> {
  try {
    return await environmentId(deps.readFile, deps.t3Home);
  } catch {
    return null;
  }
}

/** The preflight of a board that is not this server's: nothing is read further and nothing is known of it. */
function notOurs(): Preflight {
  return { identity: false, boardGaps: [], repoGaps: [], notes: [], settings: null };
}

/** The gaps of one repository's read: it cannot be read, it has no default branch, or the agent cannot push to it. */
async function repositoryGap(deps: Deps, repo: string): Promise<string[]> {
  const read = await readRepo(deps.gh, repo);
  if ('unreadable' in read) return [`The repository ${repo} cannot be read: check that the agent account sees it.`];
  const gaps: string[] = [];
  if (read.defaultBranch === null) gaps.push(`The repository ${repo} has no default branch: set one on GitHub.`);
  if (!read.push) gaps.push(`The agent has no write access to ${repo}: give its account permission to push.`);
  return gaps;
}

/** The gaps of every repository of the board; a repository without a gap is absent, and the list is JSON. */
async function repositoryGaps(deps: Deps, repos: string[]): Promise<RepoGaps[]> {
  const found = await Promise.all(repos.map((repo) => repositoryGap(deps, repo)));
  return repos.flatMap((repo, i) => (found[i]!.length > 0 ? [{ repo, gaps: found[i]! }] : []));
}

/**
 * Whether the board's settings block names this server: the identity check, on any readme of the board. The tick asks it
 * again after it reads the board a second time, so a board renamed mid-tick drives no further write.
 */
export async function identityHolds(deps: Deps, readme: string): Promise<boolean> {
  const env = await thisServer(deps);
  return env !== null && namesServer(parseSettings(readme).settings, env);
}

/**
 * Whether the board still names this server, read again by its node id: the fresh check the tick makes in the step of a
 * write, so a board renamed after a phase decided still drives no write.
 */
export async function stillOurs(deps: Deps, projectId: string): Promise<boolean> {
  try {
    return await identityHolds(deps, await readReadmeById(deps.gh, projectId));
  } catch {
    return false;
  }
}

/** Whether the board's settings block, read fresh, names this server; a failed read is no. */
export async function boardNamesServer(deps: Deps, board: string): Promise<boolean> {
  const parsed = canonicalBoard(board);
  if (parsed === null) return false;
  try {
    const { readme } = await readBoardHead(deps.gh, parsed.url);
    return await identityHolds(deps, readme);
  } catch {
    return false;
  }
}

/** The gaps of the models the board needs: the plan and implement cells, by conductor-workflow's resolver. */
export async function modelGaps(deps: Deps, settings: Settings): Promise<string[]> {
  const outcomes = await Promise.all(
    ADMISSION_ROLES.map((role) => resolveCell(role, settings.model[role], deps.readFile, deps.t3Home)),
  );
  return outcomes.flatMap((outcome) => (outcome.ok ? [] : [outcome.gap]));
}

/**
 * One board's preflight, identity first: its settings block names this server, else nothing else is read. Then the gaps
 * of the whole board (its settings block, its fields and its models) and of each repository. A repository's T3 project
 * is checked by `projects.mts`, which needs the store and the helper turn, so its gap is the tick's to add.
 */
export async function preflight(deps: Deps, board: BoardRef): Promise<Preflight> {
  const head = await readBoardHead(deps.gh, board.url);
  const env = await thisServer(deps);
  if (env === null || !namesServer(parseSettings(head.readme).settings, env)) return notOurs();
  const read = await readBoardItems(deps, board.url);
  const parsed = parseSettings(read.readme);
  if (!namesServer(parsed.settings, env)) return notOurs();
  const boardGaps = [...parsed.gaps.map(gapMessage)];
  if ('gap' in read.fields) boardGaps.push(read.fields.gap);
  boardGaps.push(...(await modelGaps(deps, parsed.settings)));
  const { note } = await resolveHelper(deps, parsed.settings);
  return {
    identity: true,
    boardGaps,
    repoGaps: await repositoryGaps(deps, repositoriesOf(read.items)),
    notes: note === null ? [] : [note],
    settings: parsed.settings,
  };
}
