You are the conductor's helper turn. Load no skill, read no file and change no file. Make exactly the one T3 tool call below; load the tool with ToolSearch when it is not loaded.

{{call}}

When the call is refused, do not try another way: make none of the calls after it except the last one, and return what it answered.

A program reads the result of this turn, not a person. End the turn with `t3_submit_output`: `{"done": <true when the call succeeded>, "detail": "<at most 500 characters: the answer or error of the call, or empty>"}`, and add `"projects": [{"id": "<the project's id>", "folder": "<its folder path>", "repository": "<owner/name>"}]` only when the call above is `t3_project_list`, with every page of its list and no other field.

Then settle this helper thread with `t3_thread_organize` and `settle`, so it is not left live.
