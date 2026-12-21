import type { BoardItem, ClaimFacts, ClaimSnapshot, Done, Transition, TransitionSpec } from './conductor.types.mts';

/** Names of the item's linked branches; a deleted branch is left out. */
export const linkedNames = (item: BoardItem): string[] =>
  item.content.linkedBranches.nodes.flatMap((b) => (b.ref === null ? [] : [b.ref.name]));

/** The claim fields of `item`, with `branches` as the branch field. */
export function snapshotOf(item: BoardItem, branches: string[]): ClaimSnapshot {
  const c = item.content;
  return {
    assignees: c.assignees.nodes.map((a) => a.login),
    status: item.status?.name ?? null,
    statusStamp: item.status?.updatedAt ?? null,
    attempt: item.attempt?.number ?? null,
    runPhase: item.runPhase?.name ?? null,
    runThread: item.runThread?.text ?? null,
    branches,
  };
}

export const sortedSet = (names: readonly string[]): string[] => [...new Set(names)].sort();

export const show = (value: unknown): string => JSON.stringify(value);

/** Each compared claim field with its label in reasons. */
export const GUARD_FIELDS: [keyof ClaimSnapshot, string][] = [
  ['assignees', 'assignees'],
  ['status', 'Status'],
  ['attempt', 'Attempt'],
  ['runPhase', 'Run phase'],
  ['runThread', 'Run thread'],
  ['branches', 'branch'],
];

/** Sets compare sorted; Status by name, with the stamp only where the value is Ready. */
export function holds(
  field: keyof ClaimSnapshot,
  actual: ClaimSnapshot,
  value: unknown,
  stamp: string | null,
): boolean {
  if (field === 'assignees' || field === 'branches') {
    return show(sortedSet(actual[field])) === show(sortedSet(value as string[]));
  }
  if (field === 'status') return actual.status === value && (value !== 'Ready' || actual.statusStamp === stamp);
  return actual[field] === value;
}

const SPECS: Record<Transition, (f: ClaimFacts, value?: string) => Omit<TransitionSpec, 't'>> = {
  assign: (f) => ({
    field: 'assignees',
    before: sortedSet(f.before.assignees),
    target: sortedSet([...f.before.assignees, f.agent]),
  }),
  status: () => ({ field: 'status', before: 'Ready', target: 'In progress' }),
  attempt: (f) => ({ field: 'attempt', before: null, target: f.attempt }),
  phase: () => ({ field: 'runPhase', before: null, target: 'plan' }),
  branch: (f) => ({ field: 'branches', before: sortedSet(f.before.branches), target: [f.branch] }),
  'run-thread': (_f, value) => ({ field: 'runThread', before: null, target: value ?? null }),
  'phase-implement': () => ({ field: 'runPhase', before: 'plan', target: 'implement' }),
  'phase-care': () => ({ field: 'runPhase', before: 'implement', target: 'care' }),
};

/** The D6 table row of `t`; `value` is the thread id of `run-thread`. */
export function transitionSpec(t: Transition, facts: ClaimFacts, value?: string): TransitionSpec {
  return { t, ...SPECS[t](facts, value) };
}

const applyTarget = (snap: ClaimSnapshot, spec: TransitionSpec): ClaimSnapshot => ({
  ...snap,
  [spec.field]: spec.target,
});

/** The facts' before-state with the target of each done transition applied in order; the latest per field wins. */
export function expectedSnapshot(facts: ClaimFacts, done: readonly Done[]): ClaimSnapshot {
  return done.reduce(
    (snap, d) => applyTarget(snap, transitionSpec(d.t, facts, d.value)),
    structuredClone(facts.before),
  );
}

/** The done list a restart's guards compare: every transition its proof found on the board counts as done. */
export function withEstablished(done: readonly Done[], established: readonly Transition[]): Done[] {
  return [...established.map((t) => ({ t })), ...done];
}
