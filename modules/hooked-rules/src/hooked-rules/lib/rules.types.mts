export interface Pattern {
  /** The pattern as written in the rule file, after unescaping. Never RegExp.source, which escapes `/`. */
  source: string;
  regex: RegExp;
}

export interface Rule {
  /** The rule file's name, `.md` included, for a shipped rule as for a repository rule. */
  name: string;
  /** The path shown in the pointer block and in errors: `.agents/hooked-rules/<file>`, or the installed tool's `.agents/harness/hooked-rules/rules/<file>` for a shipped rule. */
  path: string;
  /** The sha256 hex digest of the raw file bytes, BOM and line endings included. */
  sha256: string;
  pointer: string;
  skills: string[];
  commands: Pattern[];
  gates: Pattern[];
  /** The stop predicates the rule names, each switched on in the config section. */
  stops: string[];
  /** The repository paths no edit call may touch, each without a trailing `/`. */
  protects: string[];
  /** The proof names its gate requires: trimmed, non-empty, unique and in the file's order. */
  requires: string[];
  /** The patterns that exempt one command segment from the gate. */
  exempt: Pattern[];
  /** The body with LF line endings, leading and trailing blank lines kept. */
  body: string;
}

/** What the loader reads from `.agents/harness.json` and the tool folder. */
export interface RuleOptions {
  /** The stop predicates the config switches on. */
  stops?: readonly string[];
  /** The folder of the tool's shipped rules. */
  shippedDir?: string;
  /** The shipped rules the config enables, by name without `.md`. */
  enabled?: readonly string[];
}

export interface RuleIssue {
  /** The rule file, relative to the repository root; the rules folder itself for a folder failure. */
  path: string;
  message: string;
  /** True for a failure to read `.agents/hooked-rules/` itself, rather than one invalid file in it. */
  directory?: true;
  /** True for an issue of an enabled shipped rule, which `install` and `update` refuse. */
  shipped?: true;
}

export interface RuleLoad {
  rules: Rule[];
  errors: RuleIssue[];
}

// The frontmatter as far as it is parsed: the values so far and the open block list, if any.
export interface FrontmatterParse {
  values: Map<string, string | string[]>;
  blockKey: string | null;
  block: string[] | null;
}

// One rule file to read: its file name (the rule's name), where it is read, the path it is shown as,
// and whether it is a shipped rule.
export interface RuleSource {
  name: string;
  file: string;
  path: string;
  shipped: boolean;
}
