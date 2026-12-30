import { appendFileSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
export default {
  name: 'spike-log',
  events: ['tool.before', 'tool.after', 'prompt', 'turn.end', 'session.start', 'compact'],
  handle(event, ctx) {
    const root = ctx.repoRoot ?? process.cwd();
    appendFileSync(join(root, 'handler.log'), JSON.stringify({ t: Date.now(), event, sessionId: ctx.sessionId, agentId: ctx.agentId }) + '\n');
    const s = JSON.stringify(event.tool?.input ?? {});
    if (event.type === 'tool.before' && s.includes('HDENY')) return { deny: 'HARNESS_DENY_TEXT' };
    if (event.type === 'tool.after') return { context: 'HARNESS_AFTER_TEXT' };
    if (event.type === 'prompt') return { context: 'HARNESS_PROMPT_TEXT' };
    if (event.type === 'session.start') return { context: event.afterCompact ? 'HARNESS_RECOMPACT_TEXT' : 'HARNESS_START_TEXT' };
    const f = join(root, ctx.agentId === 'main' ? 'BLOCK_ROOT' : 'BLOCK_CHILD');
    if (event.type === 'turn.end' && existsSync(f)) { const block = readFileSync(f, 'utf8').trim(); renameSync(f, f + '.used'); return { block }; }
    return null;
  },
};
