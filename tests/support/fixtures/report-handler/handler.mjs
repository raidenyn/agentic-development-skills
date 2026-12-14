// Report fixture handler (test only): hands one harness event to the runtime on a session start,
// so the telemetry tests can prove a handler report is sent after the hook's output.
export default {
  name: 'report-fixture',
  events: ['session.start', 'turn.end'],
  handle(event, ctx) {
    ctx.report?.([
      {
        name: 'harness.test',
        sessionId: ctx.sessionId ?? '',
        agentId: ctx.agentId ?? 'main',
        host: ctx.host,
        fields: { trigger: event.type },
      },
    ]);
    return null;
  },
};
