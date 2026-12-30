// Type-only: never emitted.
export type GitResult = { code: number | null; stdout: string; truncated: boolean };
export type GitRun = (args: string[]) => Promise<GitResult>;
export interface CheckInput {
  /** The repository root that holds `openspec/`. */
  root: string;
  git: GitRun;
  /** The ref to compare with; the default branch when absent. */
  base?: string;
}
