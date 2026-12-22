import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import type { BriefBase, Resolved, Settings, TemplateSet } from './conductor.types.mts';
import {
  TEMPLATE_NAMES,
  answerBrief,
  applyBrief,
  careBrief,
  continueBrief,
  freshSessionMessage,
  itemBrief,
  loadTemplates,
  refreshMessage,
  render,
  resultRules,
  reviewValues,
  startBrief,
  switcherBrief,
  templateNames,
} from './messages.mts';

const DIR = 'modules/execution/skills/project-conductor/templates';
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
      const values = Object.fromEntries(templateNames(text).map((n) => [n, n === 'word' ? 'word' : 'x']));
      assert.ok(!render(text, values).includes('{{'), name);
    }
  });

  test('the second smoke brief does not hold the word', () => {
    assert.deepEqual(templateNames(templates.smoke), ['word']);
    assert.deepEqual(templateNames(templates['smoke-again']), []);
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
  test('care turn names phase care with the head', () => {
    const out = resultRules(templates, { phase: 'care', waitChannel: 'r1/turn-3' });
    assert.ok(out.includes('{"kind":"done","phase":"care","head":"<the pushed sha, 40 characters>"}'));
  });
  test('item turn names the item done without a head', () => {
    const out = resultRules(templates, { phase: 'item', waitChannel: 'r1/turn-3' });
    assert.ok(out.includes('{"kind":"done","phase":"item"}'));
    assert.ok(!out.includes('"phase":"item","head"'));
  });
});

describe('careBrief', () => {
  test('holds the head, the pull request and the reasons unchanged and the care result rule', () => {
    const head = `{{runId}}${'a'.repeat(32)}`;
    const pullRequest = 'https://github.com/o/r/pull/{{runId}}';
    const reasons = '- check `check@{{runId}}` https://github.com/o/r/pull/12/checks';
    const out = careBrief(templates, base, impl, { head, pullRequest, reasons });
    assert.ok(out.startsWith('$task-run: care turn for the pull request below'));
    assert.ok(out.includes('Phase: care\n'));
    assert.ok(out.includes(`Head: ${head}\n`));
    assert.ok(out.includes(`Pull request: ${pullRequest}\n`));
    assert.ok(out.includes(`--- reason ---\n${reasons}\n--- end of reason ---\n`));
    assert.ok(out.includes('{"kind":"done","phase":"care","head":"<the pushed sha, 40 characters>"}'));
    assert.ok(out.includes('Turn auto-merge off before your first push, and never turn it on: the run does that.'));
  });
});

describe('itemBrief', () => {
  const itemDone = '{"kind":"done","phase":"item"}';
  test('attempt 1 has no restart paragraph and attempt 2 has its own', () => {
    const p1 = itemBrief(templates, base, plan, settings(REVIEW, 5), 'planning');
    const p2 = itemBrief(templates, { ...base, attempt: 2 }, plan, settings(REVIEW, 5), 'planning');
    assert.ok(!p1.includes('This is attempt'));
    assert.ok(p1.includes(itemDone));
    assert.ok(p1.includes(`Review model: ${REVIEW}\n`));
    assert.ok(
      p2.includes(
        "This is attempt 2; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there, restore it only when it is gone, and continue: task-publishing continues at the first step not yet true.",
      ),
    );
    const c1 = itemBrief(templates, base, plan, settings(REVIEW, 5), 'close');
    const c2 = itemBrief(templates, { ...base, attempt: 2 }, plan, settings(REVIEW, 5), 'close');
    assert.ok(!c1.includes('This is attempt'));
    assert.ok(c1.includes(itemDone));
    assert.ok(
      c2.includes(
        "This is attempt 2; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore it only when it is gone. A closing entry already in the plan item's body counts as the owner's yes only as task-run says.",
      ),
    );
  });
  test('the outline brief runs task-publishing, changes no code and has its own restart paragraph', () => {
    const o1 = itemBrief(templates, base, plan, settings(REVIEW, 5), 'outline');
    const o2 = itemBrief(templates, { ...base, attempt: 2 }, plan, settings(REVIEW, 5), 'outline');
    assert.ok(
      o1.startsWith('/task-publishing within /task-run: run the outline item of the issue below as an outline run'),
    );
    assert.ok(o1.includes('This run changes no code, and commits and pushes nothing.'));
    assert.ok(o1.includes('{"kind":"done","phase":"item"}'));
    assert.ok(o1.includes('Launch key: o/r#7 attempt 1\n'));
    assert.ok(!o1.includes('This is attempt'));
    assert.ok(o2.includes("This is attempt 2; the tracker holds the earlier attempts' work."));
  });
  test('close brief has no for review sentence', () => {
    const out = itemBrief(templates, base, plan, settings(REVIEW, 5), 'close');
    assert.ok(!out.includes('for review'));
    assert.ok(out.startsWith('/milestone-breakdown within /task-run'));
  });
});

describe('refreshMessage', () => {
  test('null names Review model: none and has no reviewer sentence', () => {
    const out = refreshMessage(templates, base, null);
    assert.ok(out.includes('Run: r1\n'));
    assert.ok(out.includes('Launch key: o/r#7 attempt 1\n'));
    assert.ok(out.includes('Phase: plan\n'));
    assert.ok(out.includes('Review model: none\n'));
    assert.ok(!out.includes('for review'));
  });
  test('a cell names the review model and the reviewer sentence', () => {
    const out = refreshMessage(templates, base, REVIEW);
    assert.ok(out.includes(`Review model: ${REVIEW}\n`));
    assert.ok(out.includes(` Use ${REVIEW} for review.`));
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
  const answer = {
    question: 'q {{runId}}',
    answer: 'use {{runId}} here $& $1',
    answeredBy: '',
    takeover: false,
    page: false,
  };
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
  test('An answer with a session holds the Workflows page line yes', () => {
    const out = answerBrief(templates, base, 'plan', { ...answer, page: true });
    assert.ok(out.includes('Answered by: the owner\nAnswered on the Workflows page: yes\n'));
    assert.ok(!out.includes('Answered on the Workflows page: no'));
  });
  test('Answer without a session', () => {
    const out = answerBrief(templates, base, 'plan', answer);
    assert.ok(out.includes('Answered by: the owner\nAnswered on the Workflows page: no\n'));
    assert.ok(!out.includes('Answered on the Workflows page: yes'));
  });
  test('continue quotes what was waited for', () => {
    const out = continueBrief(templates, base, 'implement', 'jobs $& {{head}}');
    assert.ok(out.startsWith('Load the task-run skill.'));
    assert.ok(out.includes('--- waited for ---\njobs $& {{head}}\n--- end of waited for ---'));
    assert.ok(out.includes('--channel r1/turn-3'));
  });
});

describe('the issue and notice templates', () => {
  test('the question comment keeps its form and its text is not rescanned', () => {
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
  test('the restart comments keep the form the restart rules read', () => {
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
      thread: 'th-1',
      reason: 'question-2',
      need: 'an answer to its question',
      textQuoted: 'Which {{boardThread}}?',
    });
    assert.ok(out.includes('Thread: th-1\nReason: question-2.\nNeeds: an answer to its question\n'));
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

describe('messages a conductor run reads', () => {
  test('the refresh message is not an instruction', () => {
    const out = refreshMessage(templates, base, REVIEW);
    const lines = out.split('\n');
    assert.ok(!lines.some((line) => line.startsWith('Head:')), out);
    assert.ok(!lines.includes('Phase: implement'), out);
    assert.ok(!['/', '$'].includes(out.charAt(0)), out);
  });
  test('the apply instruction of an archived change names its folder and the bare change', () => {
    const folder = 'openspec/changes/archive/2026-12-06-add-widget/';
    const out = applyBrief(templates, base, impl, settings(null), 'a'.repeat(40), 'add-widget', folder);
    assert.ok(firstLine(out)?.startsWith('$openspec-apply-change add-widget within $task-run'));
    assert.ok(out.includes(`Change folder: ${folder}\n`), out);
  });
});

describe('item instructions', () => {
  const FIELD = /^(Issue|Launch key|Attempt|Branch|Board|Run|Review model|Review rounds): /;
  const fields = (text: string) => text.split('\n').filter((line) => FIELD.test(line));

  test('the planning, close and outline instructions hold the start instruction’s field lines and the load sentence', () => {
    const start = fields(startBrief(templates, base, plan, settings(REVIEW)));
    assert.equal(start.length, 8);
    const load = 'Load the task-run skill before the first write: it checks the worktree and writes the run mark.';
    for (const out of [
      itemBrief(templates, base, plan, settings(REVIEW), 'planning'),
      itemBrief(templates, base, plan, settings(REVIEW), 'close'),
      itemBrief(templates, base, plan, settings(REVIEW), 'outline'),
    ]) {
      assert.deepEqual(fields(out), start);
      assert.ok(out.includes(`\n\n${load}`), out);
    }
  });
  test('the planning instruction ends its first line with the reviewer sentence only with a cell', () => {
    const named = firstLine(itemBrief(templates, base, plan, settings(REVIEW), 'planning'));
    assert.ok(named?.startsWith('/rfc-breakdown within /task-run'), named);
    assert.ok(named?.endsWith(`confirmation of its conditions. Use ${REVIEW} for review.`), named);
    assert.ok(
      firstLine(itemBrief(templates, base, plan, settings(null), 'planning'))?.endsWith(
        'confirmation of its conditions.',
      ),
    );
    assert.ok(
      firstLine(itemBrief(templates, base, plan, settings(REVIEW), 'close'))?.endsWith("before the owner's yes."),
    );
  });
});
