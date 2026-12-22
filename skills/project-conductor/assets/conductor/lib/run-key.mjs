// Generated from modules/execution/src/conductor/lib/run-key.mts by scripts/build.mts. Do not edit.
import { RUN_KINDS, runKind } from './run-kind.mjs';

const BOARD = /^https:\/\/github\.com\/(users|orgs)\/([^/\s]+)\/projects\/(\d+)(?:\/views\/\d+)?\/?$/i;
const POOL_PREFIX = 'project-conductor/board/';
const SLUG_LENGTH = 40;

/** The board URL reduced to the canonical form: view suffix and trailing slash dropped, case folded, number plain. */
export function canonicalBoard(url) {
  const m = BOARD.exec(url);
  if (m === null) return null;
  const kind = m[1].toLowerCase() === 'users' ? 'users' : 'orgs';
  const login = m[2].toLowerCase();
  const number = Number(m[3]);
  return { kind, login, number, url: `https://github.com/${kind}/${login}/projects/${number}` };
}

/** The lock pool of a board, `project-conductor/board/<canonical board URL>`; a non-board URL throws. */
export function boardPool(url) {
  const board = canonicalBoard(url);
  if (board === null) throw new Error(`not a GitHub Project board URL: ${url.slice(0, 100)}`);
  return `${POOL_PREFIX}${board.url}`;
}

/** The canonical URL of a board, or the URL as given when it is not a board URL: what names a board in an op's name. */
export function boardKey(url) {
  return canonicalBoard(url)?.url ?? url;
}

export function launchKey(repo, issue, attempt) {
  return `${repo}#${issue} attempt ${attempt}`;
}

/** Nothing for a first try, ` try <k>` from the second. */
function trySuffix(tryNumber) {
  return tryNumber === undefined || tryNumber <= 1 ? '' : ` try ${tryNumber}`;
}

export function runKey(i, tryNumber) {
  return `${launchKey(i.repo, i.issue, i.attempt)} ready ${i.ready}${trySuffix(tryNumber)}`;
}

/** The key of a switch run, as the start instruction names it to the agent; the tick adds the try. */
export function switchKey(repo, issue, attempt, head, tryNumber) {
  return `${launchKey(repo, issue, attempt)} switch ${head}${trySuffix(tryNumber)}`;
}

export function runNaming(i) {
  const board = canonicalBoard(i.board);
  return {
    title: launchKey(i.repo, i.issue, i.attempt),
    subject: `https://github.com/${i.repo}/issues/${i.issue}`,
    tags: [board === null ? i.board : board.url],
  };
}

/**
 * The branch type of an item: an item run's comes from the run kind table (`chore`); a task's from its Phase, and a
 * Phase the table does not name, empty or unknown, falls back to `feat`.
 */
function branchType(phase, body) {
  const kind = RUN_KINDS[runKind(phase, body)];
  if (kind.branch !== 'by-phase') return kind.branch;
  switch (phase ?? '') {
    case 'Refactor':
      return 'refactor';
    case 'Hardening':
      return 'fix';
    case 'Spike':
      return 'chore';
    default:
      return 'feat';
  }
}

function slugOf(title) {
  return title
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_LENGTH)
    .replace(/^-+|-+$/g, '');
}

export function branchName(item) {
  const type = branchType(item.phase, item.body);
  const slug = slugOf(item.title);
  return slug === '' ? `${type}/${item.number}` : `${type}/${item.number}-${slug}`;
}
