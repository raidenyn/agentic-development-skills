// The writable-child guard's seams (design D4–D6c, D8). Type-only: never emitted.
import type { GuardState } from '../plugins/superspec-state.types.mts';
import type { PluginContext } from '../../../api/lib/plugin.types.mts';

/** The plug-in context the guard reads, with its session slot. */
export type GuardCtx = PluginContext<GuardState>;

/** A slot update: null writes nothing; returning the state it was given writes nothing either. */
export type SlotOperation<T> = (state: GuardState, owned: boolean) => { state: GuardState; value: T } | null;

/** The clock entries are stamped and aged with; injectable so a test can fix it. */
export type Clock = () => number;
