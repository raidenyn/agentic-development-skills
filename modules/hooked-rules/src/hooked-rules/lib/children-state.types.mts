// The writable-child guard's seams (design D4–D6c, D8). Type-only: never emitted.
import type { HandlerContext, WorkerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { UseSession } from './session.types.mts';

/** The handler context the guard reads: the handler's own, with its state directory. */
export type GuardCtx = HandlerContext & Partial<Pick<WorkerContext, 'lock'>> & { stateDir: string };

/** The session lock the guard takes, the handler's injectable `useSession`. */
export interface GuardEnv {
  useSession: UseSession;
}

/** The clock entries are stamped and aged with; injectable so a test can fix it. */
export type Clock = () => number;
