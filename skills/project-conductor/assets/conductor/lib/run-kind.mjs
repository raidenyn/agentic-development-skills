// Generated from modules/execution/src/conductor/lib/run-kind.mts by scripts/build.mts. Do not edit.
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;

/**
 * The one table from an item's kind to how it is run: its run type, the template of its first instruction, the
 * paragraph that instruction holds from attempt 2, and its branch type. Start and every restart read it.
 */
export const RUN_KINDS = {
  task: { run: 'task', template: 'start', restart: 'restart-start', branch: 'by-phase' },
  planning: { run: 'item', template: 'planning', restart: 'restart-planning', branch: 'chore' },
  close: { run: 'item', template: 'close', restart: 'restart-close', branch: 'chore' },
  outline: { run: 'item', template: 'outline', restart: 'restart-outline', branch: 'chore' },
};

const firstLine = (body) => (body.split('\n')[0] ?? '').replace(/\r$/, '');

/**
 * The kind of an item, from its Phase and body: a plan marker on the first line is a close run whatever its Phase,
 * Phase Planning a planning item, Phase Outline an outline run, and every other Phase, empty or unknown, a task.
 */
export function runKind(phase, body) {
  if (PLAN_KEY.test(firstLine(body))) return 'close';
  if (phase === 'Planning') return 'planning';
  if (phase === 'Outline') return 'outline';
  return 'task';
}
