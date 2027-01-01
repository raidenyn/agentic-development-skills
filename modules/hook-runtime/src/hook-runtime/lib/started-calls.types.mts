export type CallKind = 'shell' | 'edit' | 'other';

export interface StartedCall {
  v: 1;
  id: string;
  agent: string;
  tool: string;
  kind: CallKind;
  input: string;
  at: number;
  owner?: string;
}
