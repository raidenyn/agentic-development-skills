// The scanner modes of the shell mask (design D1). Type-only: never emitted.

/** Test seam: a counter that the mask adds one step per character visit and one per scanned `indexOf` span. */
export interface StepMeter {
  steps: number;
}

/** Plain text: the root of the command, or the inside of a pushed `$(…)` / backtick substitution. */
export interface PlainMode {
  kind: 'plain';
  /** The closer this frame waits for, or null for the command root. */
  closer: ')' | '`' | null;
  /** The parentheses the frame opened, so `"$( (a) ; b )"` closes at its own `)`. */
  depth: number;
}

export interface DoubleMode {
  kind: 'double';
}

export interface SingleMode {
  kind: 'single';
}

export interface AnsiMode {
  kind: 'ansi';
}

export interface CommentMode {
  kind: 'comment';
}

export type Mode = PlainMode | DoubleMode | SingleMode | AnsiMode | CommentMode;

/** A heredoc whose body is drained after the line that opened it. */
export interface Heredoc {
  /** The word after quote removal, matched against each body line. */
  delimiter: string;
  /** `<<-`: leading tabs are stripped from a body line before the match. */
  stripTabs: boolean;
  /** A quoted or escaped delimiter word: no substitution runs in the body. */
  literal: boolean;
  /** The closer of the substitution the heredoc opened in, or null at the command root. */
  substitutionCloser: ')' | '`' | null;
}

/** Where a heredoc body ends: the start of its delimiter line and the index the scanner resumes at. */
export interface HeredocBodyEnd {
  bodyEnd: number;
  resume: number;
}

/** The parsed delimiter word of a `<<` / `<<-`: its value, whether it was quoted, and its end. */
export interface HeredocWord {
  delimiter: string;
  literal: boolean;
  next: number;
}

/** One piece of a delimiter word: the text it contributes, whether it was quoted, and its end. */
export interface WordPart {
  text: string;
  quoted: boolean;
  next: number;
}
