export interface Pattern {
  /** The pattern as written in the rule file, after unescaping. Never RegExp.source, which escapes `/`. */
  source: string;
  regex: RegExp;
}

export interface Rule {
  /** The rule file's name, `.md` included, for a shipped rule as for a repository rule. */
  name: string;
  /** The path shown in the pointer block and in errors: `.agents/hooked-rules/<file>`, or the plug-in's `.agents/harness/<tool>/rules/<file>` for a shipped rule. */
  path: string;
  /** The sha256 hex digest of the raw file bytes, BOM and line endings included. */
  sha256: string;
  pointer: string;
  skills: string[];
  commands: Pattern[];
  gates: Pattern[];
  /** The stops the rule names, each switched on in the config section. */
  stops: string[];
  /** The stops it names that are switched on and that no loaded plug-in offers; they are dropped. */
  lost?: string[];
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
  /** The stops the config switches on. */
  stops?: readonly string[];
  /** The stops the loaded plug-ins offer; unset, a switched-on stop is not checked against them. */
  offeredStops?: readonly string[];
  /** The rules the loaded plug-ins ship. */
  shipped?: readonly ShippedRule[];
  /** The shipped rules the config enables, by name without `.md`. */
  enabled?: readonly string[];
}

export interface RuleIssue {
  /** The rule file, relative to the repository root; the rules folder itself for a folder failure. */
  path: string;
  message: string;
  /** True for a failure to read `.agents/hooked-rules/` itself, rather than one invalid file in it. */
  directory?: true;
  /** True for a stop dropped from a rule that otherwise works. */
  dropped?: true;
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
  /** Where a repository rule is read; a shipped rule comes as `text`. */
  file?: string;
  text?: string;
  path: string;
  shipped: boolean;
}

/** A rule a plug-in ships: its name without `.md`, its text and the path it is shown as. */
export interface ShippedRule {
  name: string;
  text: string;
  path: string;
}
