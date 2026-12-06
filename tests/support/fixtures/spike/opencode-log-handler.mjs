import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
export default {
  name: 'spike-log',
  events: ['tool.before', 'tool.after', 'prompt', 'turn.end', 'session.start', 'compact'],
  handle(event, ctx) {
    const { report, ...rest } = ctx;
    appendFileSync(join(ctx.repoRoot ?? process.cwd(), 'handler.log'), JSON.stringify({ t: Date.now(), event, ctx: { sessionId: ctx.sessionId, agentId: ctx.agentId, host: ctx.host, keys: Object.keys(rest) } }) + '\n');
    return null;
  },
};
