// The PR a gated `gh pr ready|merge` call names (design D2, D11). Type-only: never emitted.

/** The selector (number, URL or branch; null for the current branch's PR) and the `-R` repository. */
export interface Target {
  selector: string | null;
  ghRepo: string | null;
}

export type TargetRead = Target | { error: string };

export type Subcommand = 'ready' | 'merge';

/** One shell word after the match: its text as written and as the shell passes it on. */
export interface Word {
  raw: string;
  value: string;
}

/** One scanned word, the offset after it, and whether the read stops after it. */
export interface Scan {
  word: Word;
  end: number;
  stop: boolean;
}

/** The read so far: the option whose value comes next, and whether `--` was seen. */
export interface ReadState {
  sub: Subcommand;
  selector: string | null;
  ghRepo: string | null;
  pending: string | null;
  afterDashDash: boolean;
}
