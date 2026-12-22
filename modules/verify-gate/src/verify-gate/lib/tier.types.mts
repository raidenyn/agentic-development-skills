// The shapes the tiered runner's parts share: the policy, one run's inputs and its outcomes.
// Type-only: never emitted.

export type Level = 'turn-end' | 'task-end';

export type Check = {
  id: string;
  command: string[];
  dependsOn: string[];
};

export type Gate = { timeoutSeconds: number; commands: Check[] };

export type Policy = {
  base: string;
  taskFiles: string[];
  maxBlocks: number;
  gates: Record<Level, Gate>;
};
