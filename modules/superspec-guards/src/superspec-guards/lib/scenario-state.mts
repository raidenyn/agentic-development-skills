// The scenario reminder's part of a stored slot. A part that is not what a write produces is dropped
// alone: the child lists next to it still guard, and the next prompt sets a new starting point.
import type { Unmatched } from './scenario-links.types.mts';
import type { ScenarioState } from './session.types.mts';

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((item) => typeof item === 'string');

function isUnmatched(value: unknown): value is Unmatched {
  if (!isObject(value) || typeof value.key !== 'string' || typeof value.content !== 'string') return false;
  if (!isTexts(value.paths) || !Array.isArray(value.scenarios)) return false;
  return value.scenarios.every((s) => isObject(s) && typeof s.capability === 'string' && typeof s.name === 'string');
}

/** The stored part, or undefined when it is absent or not one. */
export function readScenarios(value: unknown): ScenarioState | undefined {
  if (!isObject(value) || !isTexts(value.base) || !isTexts(value.told)) return undefined;
  if (!Array.isArray(value.pending) || !value.pending.every(isUnmatched)) return undefined;
  return { base: value.base, pending: value.pending, told: value.told };
}
