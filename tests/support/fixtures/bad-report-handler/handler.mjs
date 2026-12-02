// Bad-report fixture (test only): reports one malformed record, which the runtime must drop without
// losing the records another handler reports in the same dispatch.
export default {
  name: 'bad-report-fixture',
  events: ['session.start'],
  handle(_event, ctx) {
    ctx.report?.([{ name: 'harness.bad', fields: [] }]);
    return null;
  },
};
