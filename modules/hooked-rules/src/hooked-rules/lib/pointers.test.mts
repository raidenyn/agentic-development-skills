// The AGENTS.md pointer block (design D7): one line per rule, ending with the rule's path, which is
// the installed tool's copy for an enabled shipped rule.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { POINTER_BEGIN, POINTER_END, renderBlock } from './pointers.mts';
import type { Rule } from './rules.types.mts';

const rule = (name: string, path: string): Rule => ({
  name,
  path,
  sha256: '0'.repeat(64),
  pointer: `Read ${name}`,
  skills: ['s'],
  commands: [],
  gates: [],
  stops: [],
  requires: [],
  exempt: [],
  protects: [],
  body: 'Body.\n',
});

test("each line ends with the rule's path, a shipped rule's being the installed copy", () => {
  const block = renderBlock([
    rule('local.md', '.agents/hooked-rules/local.md'),
    rule('commit-types.md', '.agents/harness/hooked-rules/rules/commit-types.md'),
  ]);
  assert.equal(
    block,
    [
      POINTER_BEGIN,
      '- Read commit-types.md \u2014 .agents/harness/hooked-rules/rules/commit-types.md',
      '- Read local.md \u2014 .agents/hooked-rules/local.md',
      POINTER_END,
    ].join('\n'),
  );
});
