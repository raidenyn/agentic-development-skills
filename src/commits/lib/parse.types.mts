// Type-only declarations of the commit message parse. Never emitted.

/** The input a message comes from: a commit message file, a PR title (and body) or a git range. */
export type Mode = 'file' | 'title' | 'range';

/** One message after the mode's removal, with the footer split out of the lines after the header. */
export interface Parsed {
  /** The mode's header, or null when file or range mode found no line to check. */
  header: string | null;
  /** The message lines after comment and scissors removal. */
  lines: string[];
  /** The header's index in `lines`; -1 when the mode found no header. */
  headerIndex: number;
  /** The lines between the header and the footer, blank lines trimmed at both ends. */
  body: string[];
  /** The footer's lines, from its first trailer or BREAKING CHANGE line to the end of the message;
   * unlike the body, its trailing blank lines stay in. */
  footer: string[];
  /** The line right after the header, or null when there is none. */
  secondLine: string | null;
}
