// Runs one level's commands: every command starts as soon as its prerequisites passed, independent
// work goes on after a failure, and the outcomes come back in declaration order.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyPhaseFile, takePhases } from './gate.mts';
import { runCommand as defaultRunCommand } from './run.mts';
import type { Attempt, Check, Outcome, RunContext } from './tier.types.mts';

/** The prefix of a run's private folder; a crashed run leaves one behind. */
export const RUN_DIR = 'run-';

const listText = (paths: readonly string[]): string => paths.map((p) => `${p}\n`).join('');

type Group = { attempt: Attempt; ctx: RunContext; dir: string; changed: string };

const canStart = ({ clock, deadline, signal }: RunContext): boolean => !signal.aborted && clock.now() < deadline;

// undefined unsets a variable the gate's own environment may carry.
function envOf(group: Group, index: number, paths: string[] | null, phases: string | undefined) {
  let pending: string | undefined;
  if (paths) {
    pending = join(group.dir, `${index}.pending`);
    writeFileSync(pending, listText(paths));
  }
  return {
    VERIFY_TRIGGER: group.ctx.trigger,
    VERIFY_BASE: group.attempt.inputs.base,
    VERIFY_CHANGED_FILES: group.changed,
    VERIFY_PENDING_FILES: pending,
    VERIFY_FILE: undefined,
    VERIFY_PHASES_FILE: phases,
  };
}

async function runCheck(check: Check, index: number, paths: string[] | null, group: Group): Promise<Outcome> {
  const { ctx } = group;
  const now = ctx.elapsedNow ?? (() => performance.now());
  const phasesFile = ctx.hook ? emptyPhaseFile(join(group.dir, `${index}.phases`)) : undefined;
  const env = envOf(group, index, paths, phasesFile);
  const startedAt = now();
  const run = await (ctx.runCommand ?? defaultRunCommand)({
    spawn: ctx.spawn,
    argv: check.command,
    cwd: ctx.repoRoot,
    env,
    signal: ctx.signal,
    deadline: ctx.deadline,
    cleanupDeadline: ctx.cleanupDeadline,
    clock: ctx.clock,
  });
  const endedAt = now();
  const phases = takePhases(phasesFile);
  const tail = run.tail || run.spawnError || '';
  const started = { id: check.id, tail, startedAt, endedAt, exitKind: run.exitKind, ...(phases ? { phases } : {}) };
  if (run.exitKind === 'exit' && run.code === 0) return { ...started, state: 'passed' };
  const failure = { argv: check.command, exitKind: run.exitKind, code: run.code, signal: run.signal, tail };
  return { ...started, state: 'failed', failure };
}

/** Runs what `attempt` left pending among `checks`; every dependency must be one of `checks`. */
export async function schedule(checks: readonly Check[], attempt: Attempt, ctx: RunContext): Promise<Outcome[]> {
  const dir = mkdtempSync(join(ctx.stateDir, RUN_DIR));
  const changed = join(dir, 'changed');
  const group: Group = { attempt, ctx, dir, changed };
  const order = new Map(checks.map((check, index) => [check.id, { check, index }]));
  const running = new Map<string, Promise<Outcome>>();
  const blocked = (id: string, reason: string): Outcome => ({ id, state: 'blocked', tail: '', reason });

  const settle = async ({ check, index }: { check: Check; index: number }): Promise<Outcome> => {
    const before = await Promise.all(check.dependsOn.map(outcomeOf));
    const paths = attempt.pending.get(check.id);
    if (paths === undefined) return { id: check.id, state: 'cached', tail: '' };
    const missing = before.filter((o) => o.state !== 'passed' && o.state !== 'cached').map((o) => o.id);
    if (missing.length) return blocked(check.id, `waits for ${missing.join(', ')}`);
    if (!canStart(ctx)) return blocked(check.id, 'the time ran out');
    return runCheck(check, index, paths, group);
  };
  // One promise per command, however many consumers it has.
  const outcomeOf = (id: string): Promise<Outcome> => {
    const known = running.get(id);
    if (known) return known;
    const outcome = settle(order.get(id)!);
    running.set(id, outcome);
    return outcome;
  };

  try {
    writeFileSync(changed, listText(attempt.inputs.branchPaths), { mode: 0o444 });
    const settled = await Promise.allSettled(checks.map((c) => outcomeOf(c.id)));
    return settled.map((s) => {
      if (s.status === 'rejected') throw s.reason;
      return s.value;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
