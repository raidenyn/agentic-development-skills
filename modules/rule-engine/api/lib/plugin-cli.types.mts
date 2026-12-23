// Type-only declarations of the plug-in tools' CLI. Never emitted.
export interface Io {
  out(text: string): unknown;
  ok(lines: string[]): number;
  fail(lines: string[]): number;
}

export interface PluginCliOptions {
  /** The folder of the tool's own files. */
  toolDir: string;
  tool: string;
  /** The oldest rule engine the plug-in works with. */
  minEngine: string;
  /** A settings section whose `rules` and `stops` must have moved to the engine's section. */
  legacySection?: string;
  commands?: Record<string, (rest: string[], repoRoot: string, io: Io) => number | Promise<number>>;
}
