// Bad-report fixture (test only): reports one malformed record, which the runtime must drop without
// losing the records another handler reports in the same dispatch. It also writes a marker, so a test
// can prove it really ran.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default {
  name: 'bad-report-fixture',
  events: ['session.start', 'turn.end'],
  handle(_event, ctx) {
    if (ctx.stateDir) writeFileSync(join(ctx.stateDir, 'ran'), 'ran\n');
    ctx.report?.([{ name: 'harness.bad', fields: [] }]);
    return null;
  },
};
