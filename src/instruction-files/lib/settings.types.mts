// Type-only declarations of the instruction-files settings. Never emitted.

export type ClaudeMdMode = 'none' | 'import' | 'symlink';

export interface RulesSettings {
  dir: string;
  cap: number;
  repoCap: number;
  alwaysOn: string[] | null;
  moved: Record<string, string> | null;
}

export interface Settings {
  root: { path: string; cap: number; lines: string[] };
  nodes: { paths: string[]; cap: number; lines: string[] };
  claudeMd: ClaudeMdMode;
  /** Pattern -> hint, in config order. */
  legacy: Record<string, string>;
  /** null: rule checks off. */
  rules: RulesSettings | null;
  /** null: link checks off. */
  links: { rules: boolean; skills: boolean } | null;
}

/** The settings, or every section error; settings is null iff errors is not empty. */
export interface SettingsResult {
  settings: Settings | null;
  errors: string[];
}
