// A node:test reporter for the verify command and the unit runner: one tab-separated line per test
// file that ran, `pass` when none of its tests failed and at least one passed, else `fail`, then the
// file's absolute path as node:test reports it and the summed duration of its top-level tests in ms.
interface TestEvent {
  type: string;
  data?: { file?: string; nesting?: number; details?: { duration_ms?: number } };
}

export default async function* verifyReporter(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const passed = new Set<string>();
  const failed = new Set<string>();
  const durations = new Map<string, number>();
  for await (const event of source) {
    const file = event.data?.file;
    if (!file || (event.type !== 'test:pass' && event.type !== 'test:fail')) continue;
    (event.type === 'test:pass' ? passed : failed).add(file);
    if (event.data?.nesting === 0) {
      durations.set(file, (durations.get(file) ?? 0) + (event.data.details?.duration_ms ?? 0));
    }
  }
  for (const file of new Set([...failed, ...passed])) {
    yield `${failed.has(file) ? 'fail' : 'pass'}\t${file}\t${Math.round(durations.get(file) ?? 0)}\n`;
  }
}
