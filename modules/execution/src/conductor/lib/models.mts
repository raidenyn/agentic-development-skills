import type { CellSplit, Deps, HelperModel, OptionDescriptor, ResolveOutcome, Settings } from './conductor.types.mts';

const INSTANCE = /^[A-Za-z0-9_-]+$/;
const DEFAULT_OPTION = 't3:default';
const FORMAT = '<providerInstanceId>/<model id>#<effort>';

export function splitCell(cell: string | null): CellSplit {
  if (cell === null) return { kind: 'missing' };
  const slash = cell.indexOf('/');
  const hash = cell.lastIndexOf('#');
  if (slash === -1 || hash < slash) return { kind: 'bare', cell };
  const instance = cell.slice(0, slash);
  const model = cell.slice(slash + 1, hash);
  const effort = cell.slice(hash + 1);
  if (instance === '' || model === '' || effort === '') return { kind: 'bare', cell };
  return { kind: 'split', instance, model, effort };
}

export function commandChar(instance: string): '/' | '$' {
  return instance === 'opencode' ? '$' : '/';
}

function noMatch(role: string, cell: string, instance: string, why: string): ResolveOutcome {
  return {
    ok: false,
    gap:
      `The \`model.${role}\` line of the board readme block, \`${cell}\`, names a model that instance ` +
      `\`${instance}\` does not offer: change it to a model the host lists.${why}`,
  };
}

async function loadModels(file: string, readFile: (path: string) => Promise<string>): Promise<any[] | null> {
  try {
    const parsed = JSON.parse(await readFile(file));
    return Array.isArray(parsed?.models) ? parsed.models : null;
  } catch {
    return null;
  }
}

function selects(model: any): { id: string; values: string[] }[] {
  const descriptors: OptionDescriptor[] = Array.isArray(model?.capabilities?.optionDescriptors)
    ? model.capabilities.optionDescriptors
    : [];
  return descriptors
    .filter((d) => d?.type === 'select' && typeof d.id === 'string' && Array.isArray(d.options))
    .map((d) => ({
      id: d.id as string,
      values: (d.options ?? []).map((o) => o?.id).filter((v): v is string => typeof v === 'string'),
    }));
}

export async function resolveCell(
  role: string,
  cell: string | null,
  readFile: (path: string) => Promise<string>,
  t3Home: string,
): Promise<ResolveOutcome> {
  const split = splitCell(cell);
  if (split.kind === 'missing') {
    return {
      ok: false,
      gap: `The \`model.${role}\` line of the board readme block is missing: add \`model.${role}: ${FORMAT}\`.`,
    };
  }
  if (split.kind === 'bare') {
    return {
      ok: false,
      gap: `The \`model.${role}\` line of the board readme block, \`${split.cell}\`, is not provider-qualified: write it as \`${FORMAT}\`.`,
    };
  }
  const { instance, model, effort } = split;
  const written = cell as string;
  if (!INSTANCE.test(instance)) return noMatch(role, written, instance, '');
  const file = `${t3Home}/caches/${instance}.json`;
  const models = await loadModels(file, readFile);
  if (models === null) return noMatch(role, written, instance, ` (the snapshot ${file} could not be read)`);
  const found = models.find((m) => m?.slug === model);
  if (found === undefined) return noMatch(role, written, instance, '');
  const options = selects(found);
  const hits = options.filter((o) => effort !== DEFAULT_OPTION && o.values.includes(effort));
  const only = hits[0];
  if (hits.length !== 1 || only === undefined) {
    const offered = options.flatMap((o) => o.values).filter((v) => v !== DEFAULT_OPTION);
    return {
      ok: false,
      gap:
        `The \`model.${role}\` line of the board readme block, \`${written}\`, asks for the effort \`${effort}\`; ` +
        `the model offers \`${offered.join(', ')}\`: change the effort.`,
    };
  }
  return {
    ok: true,
    value: {
      cell: written,
      effort,
      c: commandChar(instance),
      engine: { instanceId: instance, model, options: [{ id: only.id, value: effort }] },
      configure: { instanceId: instance, model, options: { [only.id]: effort } },
    },
  };
}

/**
 * The model of the helper turns: `model.switch` when the board sets it and it resolves, `model.implement` otherwise.
 * A `model.switch` that is set and does not resolve is a note, never a gap, since it prevents nothing.
 */
export async function resolveHelper(
  deps: Pick<Deps, 'readFile' | 't3Home'>,
  settings: Pick<Settings, 'model'>,
): Promise<HelperModel> {
  const resolve = (role: 'switch' | 'implement') => resolveCell(role, settings.model[role], deps.readFile, deps.t3Home);
  const own = await resolve('switch');
  if (own.ok) return { model: own.value, note: null };
  const other = await resolve('implement');
  const note = settings.model.switch === null ? null : own.gap;
  if (!other.ok) return { model: null, note };
  return { model: other.value, note: note && `${note} Until then helper turns run on \`model.implement\`.` };
}
