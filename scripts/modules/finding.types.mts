export type Rule =
  | 'files'
  | 'spec-owner'
  | 'cycle'
  | 'import'
  | 'api'
  | 'skill-name'
  | 'link'
  | 'link-broken'
  | 'misplaced'
  | 'crossings'
  | 'shrink'
  | 'map';

/** One boundary-check result: the rule, the file it is in, what it points at and, for a crossing, the module reached. */
export interface Finding {
  rule: Rule;
  file: string;
  target: string;
  module?: string;
}
