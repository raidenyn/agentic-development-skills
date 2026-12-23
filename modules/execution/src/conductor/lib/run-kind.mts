import type { RunKind, RunKindSpec } from './conductor.types.mts';

const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const RUN_LINE = /^<!-- run: ([a-z0-9-]+(?::[a-z0-9-]+)?) -->$/;
const SKILL_MAX = 128;

/**
 * The one table from an item's kind to how it is run: its run type, the template of its first instruction, the
 * paragraph that instruction holds from attempt 2, and its branch type. Start and every restart read it.
 */
export const RUN_KINDS: Readonly<Record<RunKind, RunKindSpec>> = {
  task: { run: 'task', template: 'start', restart: 'restart-start', branch: 'by-phase' },
  planning: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
  close: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
  outline: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
};

const firstLine = (body: string): string => (body.split('\n')[0] ?? '').replace(/\r$/, '');

/** The skill the item names on its run line, the whole second line of its body, or null. */
export function runLine(body: string): string | null {
  const skill = RUN_LINE.exec((body.split('\n')[1] ?? '').replace(/\r$/, ''))?.[1];
  return skill === undefined || skill.length > SKILL_MAX ? null : skill;
}

/**
 * The kind of an item, from its Phase and body: Phase Close is a close run, Phase Planning a planning item, Phase
 * Outline an outline run, and every other Phase, empty or unknown, a task. A plan marker on the first line is a close
 * run whatever its Phase, so such an item is never run as a task.
 */
export function runKind(phase: string | null, body: string): RunKind {
  if (phase === 'Close' || PLAN_KEY.test(firstLine(body))) return 'close';
  if (phase === 'Planning') return 'planning';
  if (phase === 'Outline') return 'outline';
  return 'task';
}
