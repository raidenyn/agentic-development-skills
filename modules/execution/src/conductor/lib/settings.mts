import type { Entry, ItemKind, ParsedSettings, Settings, SettingsBlock } from './conductor.types.mts';

const MARKER = '<!-- project-conductor -->';
const FENCE = '```';
const DEFAULTS: Record<string, number> = {
  maxParallel: 2,
  reviewRounds: 5,
  reconcileMinutes: 30,
  nudgeMinutes: 30,
  maxAttempts: 2,
};
/** The keys counted in minutes, from 1 to `MAX_MINUTES`. */
const RANGED = new Set(['reconcileMinutes', 'nudgeMinutes']);
/** The settings key that names the skill of each kind of item run: `skill.` and the Phase of the kind. */
export const SKILL_KEYS: Readonly<Record<ItemKind, string>> = {
  planning: 'skill.Planning',
  outline: 'skill.Outline',
  close: 'skill.Close',
};
const KNOWN = [
  'conductor',
  'boardThread',
  'model.plan',
  'model.review',
  'model.implement',
  'model.switch',
  ...Object.values(SKILL_KEYS),
  ...Object.keys(DEFAULTS),
];
const SKILL = /^[a-z0-9-]+(?::[a-z0-9-]+)?$/;
const SKILL_MAX = 128;
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;
const MAX_MINUTES = 1440;

function blockLines(readme: string): SettingsBlock {
  const lines = readme.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const marks = lines.flatMap((l, i) => (l.trim() === MARKER ? [i] : []));
  if (marks.length !== 1) return { marks: marks.length, lines: null };
  const open = lines.findIndex((l, i) => i > marks[0]! && l.trim().startsWith(FENCE));
  const close = open < 0 ? -1 : lines.findIndex((l, i) => i > open && l.trim() === FENCE);
  return { marks: 1, lines: close < 0 ? null : lines.slice(open + 1, close) };
}

function entries(lines: string[]): Entry[] {
  return lines
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .map((l) => {
      const i = `${l} `.indexOf(': ');
      return i < 0 ? { key: l, value: null } : { key: l.slice(0, i).trim(), value: l.slice(i + 2).trim() };
    });
}

function values(es: Entry[], key: string): Array<string | null> {
  return es.filter((e) => e.key === key).map((e) => e.value);
}

function one(es: Entry[], key: string): string | null {
  const v = values(es, key);
  return v.length === 1 && v[0] ? v[0] : null;
}

function inRange(key: string, v: string): boolean {
  return !RANGED.has(key) || Number(v) <= MAX_MINUTES;
}

function numberValue(es: Entry[], key: string): number | null {
  const v = values(es, key);
  if (v.length === 0) return DEFAULTS[key]!;
  const text = v[0] ?? '';
  return v.length === 1 && POSITIVE_INTEGER.test(text) && inRange(key, text) ? Number(text) : null;
}

function token(es: Entry[], key: string): string | null {
  const v = one(es, key);
  return v !== null && !/\s/.test(v) ? v : null;
}

function skill(es: Entry[], key: string): string | null {
  const v = one(es, key);
  return v !== null && v.length <= SKILL_MAX && SKILL.test(v) ? v : null;
}

/** The skill lines that appear once and hold no skill name. */
function skillGaps(es: Entry[]): string[] {
  return Object.values(SKILL_KEYS)
    .filter((key) => values(es, key).length === 1 && skill(es, key) === null)
    .map((key) => `not-a-skill:${key}`);
}

function numberGap(e: Entry): string | null {
  const v = e.value ?? '';
  if (!POSITIVE_INTEGER.test(v)) return `not-a-positive-integer:${e.key}=${v}`;
  return inRange(e.key, v) ? null : `out-of-range:${e.key}=${v} (1 to ${MAX_MINUTES})`;
}

function entryGaps(es: Entry[]): string[] {
  const keys = [...new Set(es.map((e) => e.key))].sort();
  const repeated = keys.filter((k) => KNOWN.includes(k) && values(es, k).length > 1);
  const numbers = es.filter((e) => Object.hasOwn(DEFAULTS, e.key)).map(numberGap);
  const thread = values(es, 'boardThread').length === 1 && token(es, 'boardThread') === null;
  return [
    ...es.filter((e) => !KNOWN.includes(e.key)).map((e) => `unknown-key:${e.key}`),
    ...repeated.map((k) => `repeated-key:${k}`),
    ...numbers.filter((g): g is string => g !== null),
    ...(thread ? ['not-a-token:boardThread'] : []),
    ...skillGaps(es),
    ...(one(es, 'conductor') === null && values(es, 'conductor').length < 2 ? ['missing-conductor'] : []),
  ];
}

function gaps(block: SettingsBlock, es: Entry[]): string[] {
  if (block.marks === 0) return ['missing-marker'];
  if (block.marks > 1) return ['two-markers'];
  return block.lines === null ? ['missing-block'] : entryGaps(es);
}

export function parseSettings(readme: string): ParsedSettings {
  const block = blockLines(readme);
  const es = block.lines === null ? [] : entries(block.lines);
  const settings: Settings = {
    conductor: one(es, 'conductor'),
    boardThread: token(es, 'boardThread'),
    maxParallel: numberValue(es, 'maxParallel'),
    reviewRounds: numberValue(es, 'reviewRounds'),
    reconcileMinutes: numberValue(es, 'reconcileMinutes'),
    nudgeMinutes: numberValue(es, 'nudgeMinutes'),
    maxAttempts: numberValue(es, 'maxAttempts'),
    model: {
      plan: one(es, 'model.plan'),
      review: one(es, 'model.review'),
      implement: one(es, 'model.implement'),
      switch: one(es, 'model.switch'),
    },
    skill: {
      planning: skill(es, SKILL_KEYS.planning),
      outline: skill(es, SKILL_KEYS.outline),
      close: skill(es, SKILL_KEYS.close),
    },
  };
  return { settings, gaps: gaps(block, es) };
}

const KEYS_LIST =
  '`conductor`, `boardThread`, `maxParallel`, `reviewRounds`, `reconcileMinutes`, `nudgeMinutes`, `maxAttempts`, `model.plan`, `model.review`, `model.implement`, `model.switch`, `skill.Planning`, `skill.Outline` and `skill.Close`';

const FIXED: Record<string, string> = {
  'missing-marker':
    'Add the line `<!-- project-conductor -->` and its settings block to the board readme: run the onboarding procedure of project-conductor.',
  'missing-block':
    'Add a fenced `text` block after `<!-- project-conductor -->` in the board readme, opened with ```text and closed with ```.',
  'two-markers': 'The board readme holds `<!-- project-conductor -->` more than once: keep one marker and its block.',
  'missing-conductor':
    'Add `conductor: <conductor id>` to the board readme block, or run the onboarding procedure of project-conductor for this board.',
  'not-a-token:boardThread': 'Write `boardThread` in the board readme block as one thread id without spaces.',
};

export function gapMessage(gap: string): string {
  const fixed = FIXED[gap];
  if (fixed !== undefined) return fixed;
  const [code = '', rest = ''] = [gap.slice(0, gap.indexOf(':')), gap.slice(gap.indexOf(':') + 1)];
  const key = rest.split('=')[0];
  if (code === 'unknown-key')
    return `Remove or correct the line \`${rest}\` in the board readme block. The keys are ${KEYS_LIST}.`;
  if (code === 'repeated-key') return `The board readme block holds \`${rest}\` more than once: keep one line.`;
  if (code === 'not-a-positive-integer')
    return `Set \`${key}\` in the board readme block to a whole number of 1 or more.`;
  if (code === 'out-of-range')
    return `Set \`${key}\` in the board readme block to a whole number from 1 to ${MAX_MINUTES}.`;
  if (code === 'not-a-skill')
    return `Write \`${key}\` in the board readme block as one skill name, such as \`my-skill\` or \`my-plugin:my-skill\`, or remove the line.`;
  return gap;
}

export function namesServer(s: Settings, environmentId: string): boolean {
  return s.conductor === `server:${environmentId}`;
}

/** A board being prepared: `conductor: held` names no server, so no tick drives it and a hook may still be registered. */
export function isHeld(s: Settings): boolean {
  return s.conductor === 'held';
}

/** How many items may be in work at the same time when the settings block does not say. */
const DEFAULT_MAX_PARALLEL = 2;

export function maxParallelOf(settings: Settings): number {
  return settings.maxParallel ?? DEFAULT_MAX_PARALLEL;
}
