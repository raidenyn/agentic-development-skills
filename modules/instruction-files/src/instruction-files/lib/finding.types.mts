// Type-only declarations of a lint finding. Never emitted.

export type Severity = 'error' | 'warning';

export interface Finding {
  severity: Severity;
  path: string;
  message: string;
}
