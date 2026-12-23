// Type-only declarations of the rule-engine config section. Never emitted.

// The section as the validators build it: the accepted predicates and rule names, and every error so far.
export interface SectionParse {
  stops: string[];
  rules: string[];
  errors: string[];
}

// What the loaded plug-ins ship and offer, by name.
export interface Offered {
  rules: readonly string[];
  stops: readonly string[];
}
