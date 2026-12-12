You switch the model of one task thread. Load no skill, read no file and change no file. Make exactly these three T3 tool calls, in this order; load the tools with ToolSearch when they are not loaded.

1. `t3_thread_configure` with `threadId` "{{threadId}}" and `modelSelection` {{modelSelection}}.
2. `t3_thread_configure` with only that `threadId`, to read the thread's model back.
3. Only when call 2 shows the model and options of call 1: `t3_thread_send` to the same `threadId`, with `mode` "queue", `freshContext` true and the `message` between the two marker lines below, unchanged and without the marker lines.

--- message ---
{{freshSessionMessage}}
--- end of message ---

When a call is refused, do not try another way and make none of the later calls above: return what it answered. The result below is always given.

A program reads the result of this turn, not a person. End the turn with `t3_submit_output`: `{"configured": <true or false>, "readBack": <what call 2 returned, as JSON, or null>, "sent": <true or false>, "detail": "<the answer or error of the call that failed, or empty>"}`.
