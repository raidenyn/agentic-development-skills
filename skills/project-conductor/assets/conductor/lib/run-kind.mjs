// Generated from modules/execution/src/conductor/lib/run-kind.mts by scripts/build.mts. Do not edit.
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const RUN_LINE = /^<!-- run: ([a-z0-9-]+(?::[a-z0-9-]+)?) -->$/;
const SKILL_MAX = 128;

/**
 * The one table from an item's kind to how it is run: its run type, the template of its first instruction, the
 * paragraph that instruction holds from attempt 2, and its branch type. Start and every restart read it.
 */
export const RUN_KINDS = {
  task: { run: 'task', template: 'start', restart: 'restart-start', branch: 'by-phase' },
  planning: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
  close: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
  outline: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
};

const firstLine = (body) => (body.split('\n')[0] ?? '').replace(/\r$/, '');

/** The skill the item names on its run line, the whole second line of its body, or null. */
export function runLine(body) {
  const skill = RUN_LINE.exec((body.split('\n')[1] ?? '').replace(/\r$/, ''))?.[1];
  return skill === undefined || skill.length > SKILL_MAX ? null : skill;
}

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
