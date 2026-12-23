// What a rule did at one event, as the engine reports it. Type-only: never emitted.
export type RuleMoment = 'skill' | 'command' | 'gate' | 'proof' | 'protect' | 'stop';
export type RuleResult = 'delivered' | 'denied' | 'passed' | 'blocked';

export interface RuleOutcome {
  /** The rule's file name, `.md` included. */
  rule: string;
  moment: RuleMoment;
  outcome: RuleResult;
}
