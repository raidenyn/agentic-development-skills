// The verdicts today's `checkCommitMsg` gives for the message cases the commits tool inherits: the
// title, emoji, file and scissors cases of scripts/skills/commit-msg.test.mts. Every `expected` is a
// snapshot of that module's output, recorded by running it before the rule moved (Task 2.2, Step 0);
// the moved tests in modules/commits/src/commits/lib/message.test.mts are the behaviour tests. The `gitCommentChar`
// and `readCommitFile` cases are ordinary tests there, not rows here.

/** One message checked in one mode, with the output the old checker printed for it. */
export interface CommitCase {
  mode: 'file' | 'title';
  text: string;
  commentChar?: string;
  expected: string | null;
}

const scissors = '# ------------------------ >8 ------------------------';

/** Every recorded message case, in the order the old tests list them. */
export const COMMIT_CASES: CommitCase[] = [
  // -- title mode -------------------------------------------------------
  { mode: 'title', text: 'feat(harness-audit): add sandbox checks', expected: null },
  {
    mode: 'title',
    text: 'Added sandbox checks',
    expected:
      "invalid commit header: 'Added sandbox checks'\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  {
    mode: 'title',
    text: "Merge branch 'feature'",
    expected:
      "invalid commit header: 'Merge branch 'feature''\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  {
    mode: 'title',
    text: 'fixup! feat: x',
    expected:
      "invalid commit header: 'fixup! feat: x'\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  {
    mode: 'title',
    text: 'Revert "feat: x"',
    expected:
      "invalid commit header: 'Revert \"feat: x\"'\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  { mode: 'title', text: `feat: ${'a'.repeat(86)}`, expected: null },
  { mode: 'title', text: `feat: ${'a'.repeat(87)}`, expected: 'header is 93 characters (max 92)' },
  { mode: 'title', text: `feat: ${'😀'.repeat(86)}`, expected: null },
  { mode: 'title', text: `feat: ${'😀'.repeat(87)}`, expected: 'header is 93 characters (max 92)' },
  // -- file mode --------------------------------------------------------
  { mode: 'file', text: 'feat: x\n\n# comment\n', expected: null },
  { mode: 'file', text: "Merge branch 'b2'\n", expected: null },
  { mode: 'file', text: 'Revert "feat: x"\n\nThis reverts commit abc.\n', expected: null },
  { mode: 'file', text: 'Reapply "feat: x"\n\nThis reverts commit def.\n', expected: null },
  { mode: 'file', text: 'fixup! feat: x\n', expected: null },
  { mode: 'file', text: 'squash! feat: x\n', expected: null },
  { mode: 'file', text: 'amend! feat: x\n', expected: null },
  { mode: 'file', text: '', expected: null },
  { mode: 'file', text: '\n\n', expected: null },
  { mode: 'file', text: '# only comments\n', expected: null },
  { mode: 'file', text: '\r\n\r\nfeat: x\r\n', expected: null },
  {
    mode: 'file',
    text: 'update stuff\n',
    expected:
      "invalid commit header: 'update stuff'\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  { mode: 'file', text: `feat: ${'a'.repeat(95)}\n`, expected: 'header is 101 characters (max 100)' },
  { mode: 'file', text: 'feat: x\n\n; comment\n', commentChar: ';', expected: null },
  { mode: 'file', text: '# a comment\nfeat: x\n\nbody\n', expected: null },
  {
    mode: 'file',
    text: '\n\nupdate stuff\nfeat: x\n',
    expected:
      "invalid commit header: 'update stuff'\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  { mode: 'file', text: `feat: x\n\n${scissors}\nnot a header\n`, expected: null },
  {
    mode: 'file',
    text: 'not a header\nfeat: x\n',
    expected:
      "invalid commit header: 'not a header'\nexpected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\ntypes: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert",
  },
  { mode: 'file', text: `${scissors}\nnot a header\n`, expected: null },
];
