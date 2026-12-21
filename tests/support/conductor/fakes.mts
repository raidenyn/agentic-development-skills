import { emptyLedger } from '../../../modules/execution/src/conductor/lib/ledger.mts';
import type {
  CallOptions,
  CallResult,
  Caller,
  Ledger,
  LedgerStore,
  Store,
} from '../../../modules/execution/src/conductor/lib/conductor.types.mts';

type Reply = Partial<CallResult> | ((args: string[], opts?: CallOptions) => Partial<CallResult>);

/**
 * A caller that answers by the first entry whose pattern matches the joined arguments; unmatched calls exit 0
 * with no output. `inputs` holds each call's standard input, at the call's place in `calls`.
 */
export function fakeCaller(entries: [RegExp, Reply][]): Caller & { calls: string[]; inputs: (string | undefined)[] } {
  const calls: string[] = [];
  const inputs: (string | undefined)[] = [];
  const caller = async (args: readonly string[], opts?: CallOptions): Promise<CallResult> => {
    const line = args.join(' ');
    calls.push(line);
    inputs.push(opts?.input);
    const hit = entries.find(([pattern]) => pattern.test(line));
    const reply = hit === undefined ? {} : typeof hit[1] === 'function' ? hit[1]([...args], opts) : hit[1];
    return { code: 0, stdout: '', stderr: '', timedOut: false, ...reply };
  };
  return Object.assign(caller, { calls, inputs });
}

/** An in-memory ledger store; `failReads` makes `read` throw. */
export function fakeStore(initial: Ledger | null = null): LedgerStore & { value: Ledger | null; failReads?: boolean } {
  const store: LedgerStore & { value: Ledger | null; failReads?: boolean } = {
    value: initial,
    async read() {
      if (store.failReads) throw new Error('store read failed');
      return store.value;
    },
    async update(f) {
      store.value = f(store.value ?? emptyLedger());
      return store.value;
    },
    async remove() {
      store.value = null;
    },
  };
  return store;
}

/** A clock whose each call takes the next ISO time; the last one repeats. */
export function fakeClock(...iso: string[]): () => Date {
  let i = 0;
  return () => new Date(iso[Math.min(i++, iso.length - 1)] as string);
}

/**
 * An in-memory JSON store. `update` is serialised per key, so two writers that start together
 * each see the other's write; `values` is there for a test to arrange an entry.
 */
export function fakeKeyStore(initial: Record<string, unknown> = {}): Store & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>(Object.entries(initial));
  const tails = new Map<string, Promise<unknown>>();
  const read = (key: string): unknown => (values.has(key) ? values.get(key) : null);
  return {
    values,
    async get(key) {
      return read(key);
    },
    async put(key, value) {
      values.set(key, value);
      return null;
    },
    async delete(key) {
      values.delete(key);
      return null;
    },
    update(key, fn) {
      const previous = tails.get(key) ?? Promise.resolve(null);
      const next = previous
        .catch(() => null)
        .then(() => {
          const value = fn(read(key));
          if (value === undefined) values.delete(key);
          else values.set(key, value);
          return value;
        });
      tails.set(key, next);
      return next;
    },
    async entries(prefix) {
      return [...values.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, value]) => ({ key, value }));
    },
  };
}
