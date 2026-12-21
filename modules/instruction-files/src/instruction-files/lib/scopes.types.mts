// Type-only declarations of a scoped-rule scope (design D7). Never emitted.

export interface Scope {
  /** `repo`, or the last segment of the node folder. */
  name: string;
  /** The node folder, or null for `repo`. */
  folder: string | null;
  /** The instruction file that lists the scope's rules. */
  agents: string;
}
