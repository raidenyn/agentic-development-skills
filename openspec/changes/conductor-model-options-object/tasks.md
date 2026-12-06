## 1. Models in run-github.md

- [ ] 1.1 In `skills/project-conductor/references/run-github.md` › Models, change step 5 "Build" to `{"instanceId": "<providerInstanceId>", "model": "<model id>", "options": {"<option id>": "<effort>"}}` and keep "Nothing else is put in `options`."
- [ ] 1.2 Add a note under Models: `t3_thread_launch` and `t3_thread_configure` both take `options` as an object keyed by option id, and a `t3_thread_configure` read returns `options` as an array of `{id, value}` entries.
- [ ] 1.3 Rewrite the three cells of the example table in the object form (`{"effort": "medium"}`, `{"variant": "medium"}`, `{"variant": "high"}`).

## 2. Switch read-back

- [ ] 2.1 In Switch › 5. Act, step 2 "Switch the model", replace the literal read-back with: `instanceId` and `model` equal those of `<implement model>`, and the read's `options` hold the option id with the effort as value, as an array entry `{id, value}` or as an object key; other entries are ignored.

## 3. Check

- [ ] 3.1 `grep -n '"options": \['` over `skills/project-conductor/` finds no input form left. Run `node scripts/skills.mts validate`, `openspec validate conductor-model-options-object --strict` and `pnpm run check`, and all of them pass.
- [ ] 3.2 When a T3 host is available, launch a throwaway thread from `claudeAgent/claude-opus-5-5#medium` in the object form, as plan Task 3 Step 2 says. Switch it once to another effort the model offers, and apply the new read-back rule. Note for the receipt whether the launch and the read-back passed and which `options` form the read returned, then archive the thread. Without a host, note "not checked", and the PR says so.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
