/** How many `t3` or `gh` reads one step runs at once: more of them only wait for each other, up to their time limit. */
export const CALLS_AT_ONCE = 4;

/**
 * `run` for every item, at most `limit` at once, with the results in the order of the items. The first failure is the
 * result, and no item starts after it.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++;
      try {
        results[at] = await run(items[at]!);
      } catch (error) {
        next = items.length;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
