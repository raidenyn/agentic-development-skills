import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { restartLabelDecision } from './restart-run.mts';
import type { IssueComment, LabelEvent, RestartLabelRead } from './conductor.types.mts';

const RESTART_ID = 555;
const COMMENT_AT = '2026-12-13T06:00:00Z';
const ATTEMPT = 2;

/** The four lines of the agent's restart comment for attempt 2. */
const RESTART_COMMENT = [
  'Run restarted by the conductor.',
  `Attempt: ${ATTEMPT}`,
  'Previous thread: thread-1.',
  'Reason: dead',
].join('\n');

function comment(over: Partial<IssueComment> = {}): IssueComment {
  return {
    id: 10,
    author: 'agent-bot',
    body: 'Question from the task thread.\nWhy?',
    createdAt: '2026-12-13T06:30:00Z',
    ...over,
  };
}

function event(over: Partial<LabelEvent> = {}): LabelEvent {
  return { actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T05:59:00Z', ...over };
}

/** Another account's change of the label after the restart comment. */
function foreignEvent(over: Partial<LabelEvent> = {}): LabelEvent {
  return event({ actor: 'o', action: 'labeled', createdAt: '2026-12-13T06:30:00Z', ...over });
}

function labelRead(over: Partial<RestartLabelRead> = {}): RestartLabelRead {
  return { comments: [], labels: ['blocked'], events: [event()], ...over };
}
const restart = { id: RESTART_ID, author: 'agent-bot', body: RESTART_COMMENT, createdAt: COMMENT_AT };

describe('restartLabelDecision', () => {
  it('removes the label when only the agent touched it after the restart comment', () => {
    assert.equal(restartLabelDecision(labelRead(), restart, 'agent-bot'), 'remove');
  });

  it('keeps the label on another account’s event after the restart comment', () => {
    assert.equal(restartLabelDecision(labelRead({ events: [foreignEvent()] }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label when the events cannot be read', () => {
    assert.equal(restartLabelDecision(labelRead({ events: null }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label when the label is not on the issue', () => {
    assert.equal(restartLabelDecision(labelRead({ labels: [] }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label for a conductor stop comment newer than the restart comment', () => {
    const stop = comment({ body: 'Run stopped by the conductor.\nNo thread.', createdAt: '2026-12-13T06:30:00Z' });
    assert.equal(restartLabelDecision(labelRead({ comments: [stop] }), restart, 'agent-bot'), 'keep');
  });

  it('keeps the label for an unanswered question newer than the restart comment', () => {
    assert.equal(restartLabelDecision(labelRead({ comments: [comment()] }), restart, 'agent-bot'), 'keep');
  });

  it('removes the label when the newer question was answered', () => {
    const answered = [
      comment(),
      comment({ id: 11, body: 'Answer from the task thread.\n> Why?', createdAt: '2026-12-13T06:40:00Z' }),
    ];
    assert.equal(restartLabelDecision(labelRead({ comments: answered }), restart, 'agent-bot'), 'remove');
  });

  it('ignores a question older than the restart comment', () => {
    const old = comment({ createdAt: '2026-12-13T05:30:00Z' });
    assert.equal(restartLabelDecision(labelRead({ comments: [old] }), restart, 'agent-bot'), 'remove');
  });
});

describe('a cancelled restart run', () => {});

describe('the pull requests of a care restart', () => {});
