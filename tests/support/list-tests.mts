// A node:test reporter that prints one line per test: `<file>\t<suite > … > test>`.
// Used to record the test inventory before and during the unit/integration split.
import { relative } from 'node:path';

interface TestDetails {
  type: 'suite' | 'test' | 'suite-hook';
}

interface TestData {
  name: string;
  nesting: number;
  file?: string;
  details: TestDetails;
}

interface TestEvent {
  type: string;
  data: TestData;
}

const repo = process.cwd();

export default async function* listTests(source: AsyncIterable<TestEvent>): AsyncIterable<string> {
  const names: string[] = [];
  for await (const event of source) {
    if (event.type === 'test:start') {
      names[event.data.nesting] = event.data.name;
      continue;
    }
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const { data } = event;
    if (data.details.type === 'suite') continue;
    const ancestors = names.slice(0, data.nesting);
    yield `${relative(repo, data.file ?? '')}\t${[...ancestors, data.name].join(' > ')}\n`;
  }
}
