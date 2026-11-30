// The commit-message and PR-title rule, a port of Python's check_header, check_commit_msg,
// git_comment_char and check_commit_msg_cli. The git config lookup takes an injectable Run so unit
// tests never start git; messages are copied byte for byte from the Python output.
import { readFileSync } from 'node:fs';

import { realRun } from './git.mts';
import type { Run } from './git.types.mts';
import { pyRepr } from './pyformat.mts';

export const HEADER_RE = /^(feat|fix|perf|docs|chore|ci|build|refactor|test|style|revert)(\([a-z0-9-]+\))?!?: \S.*/;
// GitHub appends " (#N)" when it squashes, so a local header gets the larger budget.
export const HEADER_LIMIT = 100;
export const TITLE_LIMIT = 92;
export const COMMIT_TYPES = 'feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert';
// Headers git writes itself, and the autosquash prefixes git rebases later.
export const COMMIT_PASS_PREFIXES = ['Merge ', 'Revert "', 'Reapply "', 'fixup! ', 'squash! ', 'amend! '];
export const SCISSORS_TAIL = ' ------------------------ >8 ------------------------';

/** Python's str(exc), as the error lines print it. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Checks one commit header or PR title, returning an error message or null. */
export function checkHeader(header: string, limit: number): string | null {
  const length = [...header].length;
  if (length > limit) return `header is ${length} characters (max ${limit})`;
  if (!HEADER_RE.test(header)) {
    return (
      `invalid commit header: '${header}'\n` +
      "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
      `types: ${COMMIT_TYPES}`
    );
  }
  return null;
}

/** The first line that is not blank and does not start with the comment character. */
function firstHeaderLine(lines: string[], commentChar: string): string | null {
  const line = lines.find((candidate) => candidate.trim() !== '' && !candidate.startsWith(commentChar));
  return line ?? null;
}

/** Checks a commit message file (file) or a PR title (title), returning an error or null. */
export function checkCommitMsg(text: string, mode: 'file' | 'title', commentChar = '#'): string | null {
  if (mode === 'title') return checkHeader(text.replace(/\n+$/, ''), TITLE_LIMIT);
  if (mode !== 'file') throw new Error(`unknown mode: ${pyRepr(mode)}`);

  const scissors = commentChar + SCISSORS_TAIL;
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const cut = lines.indexOf(scissors);
  const header = firstHeaderLine(cut === -1 ? lines : lines.slice(0, cut), commentChar);
  // git aborts an empty message itself; the hook says nothing.
  if (header === null) return null;
  if (COMMIT_PASS_PREFIXES.some((prefix) => header.startsWith(prefix))) return null;
  return checkHeader(header, HEADER_LIMIT);
}

/** Returns the comment character git will use for a commit message in cwd. */
export function gitCommentChar(cwd: string, run: Run = realRun): string {
  for (const key of ['core.commentString', 'core.commentChar']) {
    const result = run('git', ['config', '--get', key], { cwd });
    if (result.error) return '#';
    if (result.status !== 0) continue;
    const value = result.stdout.trim();
    // `auto` means git picks a character itself; the hook cannot know which.
    return value !== '' && value !== 'auto' ? value : '#';
  }
  return '#';
}

/** Reads a commit message file, keeping a BOM and normalizing CRLF and lone CR to LF. */
export function readCommitFile(path: string): string {
  const bytes = readFileSync(path);
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
}

/** Runs check-commit-msg; exactly one of path and text must be given. */
export function checkCommitMsgCli(path: string | undefined, text: string | undefined, run: Run = realRun): number {
  if ((path === undefined) === (text === undefined)) {
    console.error('error: pass exactly one of PATH or --text');
    return 1;
  }
  let error: string | null;
  if (text !== undefined) {
    error = checkCommitMsg(text, 'title');
  } else {
    let message: string;
    try {
      message = readCommitFile(path as string);
    } catch (err) {
      console.error(`error: cannot read ${path}: ${errorMessage(err)}`);
      return 1;
    }
    error = checkCommitMsg(message, 'file', gitCommentChar(process.cwd(), run));
  }
  if (error) {
    console.error(error);
    return 1;
  }
  return 0;
}
