// Type-only declarations of the commits settings. Never emitted.

/** How a config-conventional rule reports: an error, a warning, or not at all. */
export type Severity = 'error' | 'warning' | 'off';

/** The twelve config-conventional rule names, alphabetically as they report. */
export type ConventionalRule =
  | 'body-leading-blank'
  | 'body-max-line-length'
  | 'footer-leading-blank'
  | 'footer-max-line-length'
  | 'header-max-length'
  | 'header-trim'
  | 'subject-case'
  | 'subject-empty'
  | 'subject-full-stop'
  | 'type-case'
  | 'type-empty'
  | 'type-enum';

/** The commits section with every default filled, in config order where order matters. */
export interface Settings {
  types: string[];
  scope: string;
  headerMax: number;
  titleMax: number;
  squashSuffix: boolean;
  breakingNeedsBang: boolean;
  blankSecondLine: boolean;
  pass: string[];
  conventional: Partial<Record<ConventionalRule, Severity>>;
}

/** The settings, every problem found, and whether the section is missing. */
export interface SettingsResult {
  settings: Settings;
  errors: string[];
  missing: boolean;
}
