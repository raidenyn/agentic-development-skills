// Type-only declarations of the commits lint's findings. Never emitted.

/** One reason a message fails a rule, as the CLI prints it, with the severity a setting gives it. */
export interface Finding {
  severity: 'error' | 'warning';
  text: string;
}

/** A conventional rule's reason for failing, or null when it passes or has nothing to check. */
export type TextCheck = () => string | null;
