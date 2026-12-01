// Session-start fixture handler (test only): returns `rule` as context on a session start, so the
// telemetry tests can prove a silent receiver never changes or annotates the hook's text.
export default {
  name: 'rule-fixture',
  events: ['session.start'],
  handle(event) {
    return event.type === 'session.start' ? { context: 'rule' } : null;
  },
};
