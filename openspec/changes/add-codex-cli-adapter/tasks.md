## 1. Shared command-hook entry

- [ ] 1.1 Move `toOutput` and `crashOutput` to `lib/hook-output.mts` and the git checkout helpers to `lib/checkout.mts`; every existing hook-runtime test passes with unchanged expectations and no Biome limit is raised
- [ ] 1.2 Move the host-independent part of `claude.mts` to `lib/hook-entry.mts` behind `HookHost` (design D1); the Claude Code integration tests pass with unchanged expectations

## 2. Codex adapter

- [ ] 2.1 Move the patch header parser to `lib/patch-paths.mts`, used by the OpenCode adapter, with its own unit test
- [ ] 2.2 Add `lib/codex-adapter.mts` with recorded payload fixtures; unit tests cover each mapped event, tool kinds, patch paths, skill reads and subagent identity
- [ ] 2.3 Add `lib/codex-transcript.mts` and the `ok` rule; unit tests cover exit 0, another exit code, no record, a FIFO or missing file and an MCP error
- [ ] 2.4 Add `codex.mts`; integration tests on the built entry cover deny, context, block with `ack`, fail-closed on SIGTERM, an unmapped event, the unmet-requirement notice, a linked worktree, and a call aimed at another worktree or repository

## 3. Install, check and capabilities

- [ ] 3.1 Generalize the hook file merge in `install.mts` and write `.codex/hooks.json`; unit tests cover a fresh file, foreign entries, a repeated install and a file that is not JSON
- [ ] 3.2 Extend the CLI: the trust message, the Codex timeout check and the third adapter in `capabilities`; integration tests cover each
- [ ] 3.3 Prove the installed command in a shell: from a subfolder, in a linked worktree with and without the runtime, and outside a checkout

## 4. Wire contract

- [ ] 4.1 Allow `codex` as `agent.host` in the three events with a proven example for each, add `codex` to `HostName`, prove a `harness.versions` record from `codex.mjs`, and acknowledge the contract change

## 5. Docs and release data

- [ ] 5.1 Write the trust guidance and the Codex columns in the hook runtime skill and its setup reference, name `.codex/hooks.json` in every untrusted-checkout warning that names `.claude/settings.json`, and pin both with unit tests
- [ ] 5.2 Update the telemetry and verify gate skills, the module descriptions, the marketplace entry and `README.md` where they name the supported hosts; regenerate the module maps
- [ ] 5.3 Bump `hook-runtime` to 0.13.0 and give the seven other tools that bundle `install.mts` a patch bump

## 6. Live proof

- [ ] 6.1 Install the built runtime and the verify gate in a scratch repository and run the four probe scenarios with Codex CLI 0.180.0; record in this change which events, contexts and blocks were seen
- [ ] 6.2 `pnpm run check`, `node scripts/skills.mts validate`, `node scripts/skills.mts scan` and `claude plugin validate .` pass

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
