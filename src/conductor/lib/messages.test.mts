import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import type { BriefBase, Resolved, Settings, TemplateSet } from './conductor.types.mts';
import {
  TEMPLATE_NAMES,
  answerBrief,
  applyBrief,
  continueBrief,
  freshSessionMessage,
  loadTemplates,
  render,
  resultRules,
  reviewValues,
  startBrief,
  switcherBrief,
  templateNames,
} from './messages.mts';

const DIR = 'skills/project-conductor/templates';
const REVIEW = 'opencode/openai/gpt-6.3-astra#high';
const read = (p: string) => readFile(p, 'utf8');

const base: BriefBase = {
  repo: 'o/r',
  issue: 7,
  attempt: 1,
  branch: 'feat/7-x',
  boardUrl: 'https://github.com/orgs/o/projects/1',
  runId: 'r1',
  turn: 3,
};
const plan: Resolved = {
  cell: 'claudeAgent/claude-opus-5-5#medium',
  effort: 'medium',
  c: '/',
  engine: { instanceId: 'claudeAgent', model: 'claude-opus-5-5', options: [{ id: 'effort', value: 'medium' }] },
  configure: { instanceId: 'claudeAgent', model: 'claude-opus-5-5', options: { effort: 'medium' } },
};
const impl: Resolved = {
  cell: 'opencode/openai/gpt-6.2-sol#medium',
  effort: 'medium',
  c: '$',
  engine: { instanceId: 'opencode', model: 'openai/gpt-6.2-sol', options: [{ id: 'variant', value: 'medium' }] },
  configure: { instanceId: 'opencode', model: 'openai/gpt-6.2-sol', options: { variant: 'medium' } },
};
const settings = (review: string | null, rounds: number | null = 5): Settings =>
  ({ reviewRounds: rounds, model: { plan: null, review, implement: null, switch: null } }) as unknown as Settings;

const templates: TemplateSet = await loadTemplates(read, DIR);
const firstLine = (s: string) => s.split('\n')[0];

describe('render', () => {
  test('a missing value throws naming the placeholder', () => {
    assert.throws(() => render('a {{head}}', {}), /template value missing: head/);
  });
  test('a non-string value throws', () => {
    assert.throws(() => render('a {{head}}', { head: 3 }), /head/);
  });
  test('values are put in once and never rescanned', () => {
    const v = 'use {{runId}} here $& $1';
    assert.equal(render('x {{a}} y {{runId}}', { a: v, runId: 'r1' }), `x ${v} y r1`);
  });
  test('templateNames lists each placeholder once', () => {
    assert.deepEqual(templateNames('{{a}} {{b}} {{a}} {x}'), ['a', 'b']);
  });
});

describe('templates', () => {
  test('every template file loads, renders without braces and has no waitName', async () => {
    for (const name of TEMPLATE_NAMES) {
      const text = await read(`${DIR}/${name}.md`);
      assert.equal(templates[name], text);
      assert.ok(!text.includes('{{waitName}}'), name);
      const values = Object.fromEntries(templateNames(text).map((n) => [n, 'x']));
      assert.ok(!render(text, values).includes('{{'), name);
    }
  });
});

describe('reviewValues', () => {
  test('null and none give none and empty sentences', () => {
    const none = { reviewModel: 'none', reviewRounds: '5', startReviewSentence: '', applyReviewSentence: '' };
    assert.deepEqual(reviewValues(null, 5), none);
    assert.deepEqual(reviewValues('none', 5), none);
  });
  test('a cell gives both sentences', () => {
    assert.deepEqual(reviewValues(REVIEW, 4), {
      reviewModel: REVIEW,
      reviewRounds: '4',
      startReviewSentence: ` Use ${REVIEW} for review.`,
      applyReviewSentence: `. Use ${REVIEW} for review.`,
    });
  });
});

describe('resultRules', () => {
  test('plan turn names the channel, the hand-off and a plan done', () => {
    const out = resultRules(templates, { phase: 'plan', waitChannel: 'r1/turn-3' });
    assert.ok(out.includes('--channel r1/turn-3'));
    assert.ok(out.includes('record its hand-off in the run mark'));
    assert.ok(out.includes('{"kind":"done","phase":"plan","head":"<the pushed sha, 40 characters>"}'));
  });
  test('implement turn holds the pull request', () => {
    const out = resultRules(templates, { phase: 'implement', waitChannel: 'r1/turn-3' });
    assert.ok(out.includes('"phase":"implement"'));
    assert.ok(out.includes('"pullRequest":"<its URL>"'));
  });
});

describe('startBrief', () => {
  test('copies the review cell and rounds, and starts with the plan command', () => {
    const out = startBrief(templates, base, plan, settings(REVIEW, 5));
    assert.ok(firstLine(out)?.startsWith('/openspec-ff-change within /task-run'));
    assert.ok(firstLine(out)?.endsWith(` Use ${REVIEW} for review.`));
    assert.ok(out.includes(`Review model: ${REVIEW}\n`));
    assert.ok(out.includes('Review rounds: 5\n'));
    assert.ok(out.includes('Launch key: o/r#7 attempt 1\n'));
    assert.ok(out.includes('Run: r1\n'));
    assert.ok(!out.includes('{{'));
  });
  test('without a cell the first line ends at the design approval', () => {
    const out = startBrief(templates, base, plan, settings(null));
    assert.ok(firstLine(out)?.endsWith('the design approval.'));
    assert.ok(out.includes('Review model: none\n'));
  });
  test('attempt 2 adds the restart paragraph before the skill line', () => {
    const out = startBrief(templates, { ...base, attempt: 2 }, plan, settings(null));
    assert.ok(out.includes('This is attempt 2; the branch keeps the earlier attempts'));
    assert.ok(out.includes('\n\nLoad the task-run skill before the first write'));
    const first = startBrief(templates, base, plan, settings(null));
    assert.ok(first.includes('Run: r1\nReview model: none\nReview rounds: 5\n\nLoad the task-run skill'));
  });
});

describe('applyBrief', () => {
  test('copies the review cell and starts with the implement command', () => {
    const out = applyBrief(templates, base, impl, settings(REVIEW, 5), 'a'.repeat(40), 'my-change');
    assert.ok(firstLine(out)?.startsWith('$openspec-apply-change my-change within $task-run'));
    assert.ok(firstLine(out)?.endsWith(`. Use ${REVIEW} for review.`));
    assert.ok(out.includes(`Review model: ${REVIEW}\n`));
    assert.ok(out.includes('Review rounds: 5\n'));
    assert.ok(out.includes(`Head: ${'a'.repeat(40)}\n`));
    assert.ok(out.includes('Change folder: openspec/changes/my-change/\n'));
    assert.ok(out.includes('Launch key: o/r#7 attempt 1\n'));
    assert.ok(out.includes('"pullRequest"'));
  });
  test('without a cell the first line ends at task-run', () => {
    const out = applyBrief(templates, base, impl, settings(null), 'b'.repeat(40), 'c');
    assert.ok(firstLine(out)?.endsWith('task-run'));
    assert.ok(out.includes('Review model: none\n'));
  });
});

describe('answerBrief and continueBrief', () => {
  const answer = { question: 'q {{runId}}', answer: 'use {{runId}} here $& $1', answeredBy: '', takeover: false };
  test('the answer reaches the message unchanged', () => {
    const out = answerBrief(templates, base, 'plan', answer);
    assert.ok(out.startsWith('Load the task-run skill.'));
    assert.ok(out.includes('--- answer ---\nuse {{runId}} here $& $1\n--- end of answer ---'));
    assert.ok(out.includes('--- question ---\nq {{runId}}\n'));
    assert.ok(out.includes('Answered by: the owner\n'));
    assert.ok(out.includes('Launch key: o/r#7 attempt 1\nRun: r1\n'));
    assert.ok(out.includes('Then go on with the task.'));
  });
  test('a takeover stops the task work', () => {
    const out = answerBrief(templates, base, 'plan', { ...answer, answeredBy: 'bob', takeover: true });
    assert.ok(out.includes('do no further task work'));
    assert.ok(out.includes('the reason `taken over`'));
    assert.ok(out.includes('Answered by: bob\n'));
  });
  test('continue quotes what was waited for', () => {
    const out = continueBrief(templates, base, 'implement', 'jobs $& {{head}}');
    assert.ok(out.startsWith('Load the task-run skill.'));
    assert.ok(out.includes('--- waited for ---\njobs $& {{head}}\n--- end of waited for ---'));
    assert.ok(out.includes('--channel r1/turn-3'));
  });
});

describe('the issue and notice templates', () => {
  test('the question comment keeps the form of ask-owner-github and its text is not rescanned', () => {
    const out = render(templates.question, {
      phase: 'plan',
      marker: '',
      textQuoted: 'Which thread is {{boardThread}}?',
    });
    assert.equal(out, 'Question from the task thread.\nResume in phase: plan.\n\nWhich thread is {{boardThread}}?\n');
  });
  test('the question comment writes the already-set line and a parked question keeps its first line', () => {
    const out = render(templates.question, {
      phase: 'implement',
      marker: 'Label blocked was already set.',
      textQuoted: 'Parked: no home device.\nWhich screen?',
    });
    assert.equal(
      out,
      'Question from the task thread.\nResume in phase: implement.\nLabel blocked was already set.\nParked: no home device.\nWhich screen?\n',
    );
  });
  test('the answer comment quotes the answer and keeps its braces', () => {
    const out = render(templates['answer-comment'], { answerQuoted: '> use {{runId}} here\n> $& $1' });
    assert.equal(out, 'Answer from the task thread.\n> use {{runId}} here\n> $& $1\n');
  });
  test('the restart comments keep the form conductor-wake reads', () => {
    assert.equal(
      render(templates['restart-comment'], { attempt: '2', previousThread: 'thread-1', reason: 'stuck' }),
      'Run restarted by the conductor.\nAttempt: 2\nPrevious thread: thread-1\nReason: stuck\n',
    );
    assert.equal(
      render(templates['restart-done'], { attempt: '2', threadId: 'thread-2' }),
      'Run restart complete.\nAttempt: 2\nThread: thread-2\n',
    );
  });
  test('the notice names its reason and holds a question with a placeholder unchanged', () => {
    const out = render(templates['board-notice'], {
      repo: 'o/r',
      issue: '7',
      attempt: '2',
      runId: 'r1',
      reason: 'question-2',
      need: 'an answer to its question',
      textQuoted: 'Which {{boardThread}}?',
    });
    assert.ok(out.includes('Run: r1\nReason: question-2.\nNeeds: an answer to its question\n'));
    assert.ok(out.includes('--- task text ---\nWhich {{boardThread}}?\n--- end of task text ---'));
  });
});

describe('freshSessionMessage and switcherBrief', () => {
  test('ends with the Run and Switch lines', () => {
    const out = freshSessionMessage(templates, base, 'r1 switch 2');
    assert.ok(out.trimEnd().endsWith('Run: r1\nSwitch: r1 switch 2'));
    assert.ok(out.startsWith('The implement phase of o/r#7 attempt 1 starts'));
  });
  test('the switcher gets the implement selection and the message', () => {
    const msg = freshSessionMessage(templates, base, 'r1 switch 2');
    const out = switcherBrief(templates, 'th-1', impl, msg);
    assert.ok(
      out.includes(
        '`threadId` "th-1" and `modelSelection` {"instanceId":"opencode","model":"openai/gpt-6.2-sol","options":{"variant":"medium"}}.',
      ),
    );
    assert.ok(out.includes(`--- message ---\n${msg}\n--- end of message ---`));
  });
  test('the switcher waits only after the message was sent', () => {
    const out = switcherBrief(templates, 'th-1', impl, 'm');
    assert.ok(out.includes('\n4. Only when call 3 was sent: `t3_thread_wait` on the same `threadId`'));
  });
});
