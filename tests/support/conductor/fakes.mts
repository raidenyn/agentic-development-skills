import { emptyLedger } from '../../../src/conductor/lib/ledger.mts';
import type { CallResult, Caller, Ledger, LedgerStore } from '../../../src/conductor/lib/conductor.types.mts';

type Reply = Partial<CallResult> | ((args: string[]) => Partial<CallResult>);

/** A caller that answers by the first entry whose pattern matches the joined arguments; unmatched calls exit 0 with no output. */
export function fakeCaller(entries: [RegExp, Reply][]): Caller & { calls: string[] } {
  const calls: string[] = [];
  const caller = async (args: readonly string[]): Promise<CallResult> => {
    const line = args.join(' ');
    calls.push(line);
    const hit = entries.find(([pattern]) => pattern.test(line));
    const reply = hit === undefined ? {} : typeof hit[1] === 'function' ? hit[1]([...args]) : hit[1];
    return { code: 0, stdout: '', stderr: '', timedOut: false, ...reply };
  };
  return Object.assign(caller, { calls });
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
