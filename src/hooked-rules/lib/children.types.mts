// Child classification (design D2, D6c): which tool call starts a child and with which role.
// Type-only: never emitted.

/** A search is never recorded or denied; a review excludes writers; a writer excludes both. */
export type ChildRole = 'search' | 'review' | 'writer';

export interface ChildStart {
  role: ChildRole;
  /** The tool name the call used (`Agent`, `subagent`, `Bash`, `bash`, `SendMessage`). */
  tool: string;
  /** Whether a shell child segment was backgrounded with a lone `&`. */
  ampersand: boolean;
}

/** The strongest role of a shell call's child segments, and whether any of them was backgrounded. */
export interface ShellChild {
  role: 'review' | 'writer';
  ampersand: boolean;
}

/** A segment of the masked command; `start` and `end` index the unmasked command too. */
export interface Segment {
  text: string;
  start: number;
  end: number;
  backgrounded: boolean;
}

/** One nesting level of the split: the closer it waits for and where its current segment began. */
export interface SplitFrame {
  closer: ')' | '`' | '}' | null;
  segStart: number;
  /** The index in the segment list of the first segment found inside the current segment. */
  firstIndex: number;
}

/** A word of the masked command, with offsets into the command. */
export interface Word {
  text: string;
  start: number;
  end: number;
}

/** A separator's length and whether it is a lone `&`. */
export interface Separator {
  length: number;
  lone: boolean;
}

/** A file read: its text, absent (try the next place), or unreadable (conservative). */
export type SourceRead = { text: string } | 'absent' | 'error';
