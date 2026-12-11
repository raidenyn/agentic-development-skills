// The commits CLI's seams: output sinks, the command runner and the parsed arguments. Type-only:
// never emitted.

/**
 * Runs cmd with args in opts.cwd. A superset of scripts/skills/git.types.mts `Run`: `--file` reads
 * only status, stdout and error, `--range` also reads stderr for a failing git command's reason.
 */
export type Runner = (
  cmd: string,
  args: string[],
  opts: { cwd: string },
) => { status: number | null; stdout: string; stderr?: string; error?: Error };

/** What the CLI writes to and the runner it calls; main fills in the process defaults. */
export interface Io {
  out(s: string): unknown;
  err(s: string): unknown;
  run: Runner;
}

/** The one input `lint` checks: a commit message file, a title (and body) or a git range. */
export type LintInput = { kind: 'file' | 'title' | 'range'; value: string };

/** The parsed argv, or the usage line (and the argument's name) a bad one prints before exiting 2. */
export type Parsed = { command: string; input?: LintInput; repo?: string } | { usage: string; error?: string };
