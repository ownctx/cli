# rulesync-coupling-cleanup — handoff

Written from: `main` @ e32f255, `changes/archive/2026-12-22-feat-upgrade-tools-and-rulesync`
Language: French

## Goal

Clean up the remaining internal Rulesync coupling friction points in `[package]` identified during the
`upgrade-tools-and-rulesync` audit, based on `main` (`e32f255`, PR #6 merged) inside worktree
`.worktrees/refactor-rulesync-coupling-cleanup` (`refactor/rulesync-coupling-cleanup`), strictly
preserving `ownctx`'s thin-orchestrator / two-contract philosophy (YAGNI, zero over-engineering, zero
version-gated feature matrices).

## Facts

- **Worktree synced & bootstrapped on `main` (`e32f255`)**: `.worktrees/refactor-rulesync-coupling-cleanup`
  is on `refactor/rulesync-coupling-cleanup` at `e32f255` with `npm ci` (`rulesync@53.1.0`,
  `vite-plus@1.11.1`) and `npm run context` already run, including `isProtectedUserRoot` and the updated
  `.rulesync/rules/lib-rulesync.md`.
- **`PROBE_FEATURES` hardcoded to 10 features** (`src/engines/rulesync/rulesync-paths.ts:27-38`):
  `probeTargetPaths` writes `["rules", "skills", "subagents", "commands", "hooks", "mcp", "permissions", "checks", "models", "workflows"]` and inline sample sources (`:41-95`). Older Rulesync binaries lacking newer features (`checks`, `models`, `workflows`) can fail probing when validating unknown feature names strictly — audit finding in `changes/archive/2026-12-22-feat-upgrade-tools-and-rulesync/research/rulesync-coupling-audit.md`.
- **`PlanDocument` wire-contract error wording** (`src/engines/rulesync/rulesync-paths.ts:97-111,134-146`):
  `PlanDocument` enforces `data.plan.version === 4`. On a wire-protocol mismatch (older `< v4` or future
  `v5+`), it currently throws raw Valibot field issues instead of naming the wire-contract floor clearly.
- **Duplicate `SHARED_FEATURES` and `EXCLUDED_BASENAMES` sets** (`src/core/generated-clean.ts:20-31` vs
  `src/engines/rulesync/rulesync-shared.ts:10,14-18`): `generated-clean.ts` includes `"settings"` while
  `rulesync-shared.ts` does not; both list `rulesync.jsonc`, `rulesync.local.jsonc`, and
  `.rulesync-hooks-lock.json` separately (respecting downward-only `engines/` → `core/` architecture).
- **Duplicate global `rulesync.jsonc` builder** (`src/engines/rulesync/rulesync-config.ts:110-122` vs
  `src/features/rulesync/rulesync-reconcile-global.ts:81-91`): `generateGlobalBase` duplicates the global
  `delete: false` + `preserve*` config object and omits `$schema`.
- **Standing philosophy** (`changes/archive/2026-12-22-feat-upgrade-tools-and-rulesync/research/decoupling-philosophy.md`, `.rulesync/rules/lib-rulesync.md`):
  minimal wire-contract floor owned by `ownctx`, domain compatibility owned by templates (`manifest.rulesync`),
  no `if (rulesyncVersion >= X)` feature matrices, YAGNI cleanup only.

## Open questions

- For `PROBE_FEATURES`: should `probeTargetPaths` probe only the minimal core features (`rules`, `skills`,
  `subagents`, `commands`, `hooks`) by default or retry/fallback cleanly when an installed Rulesync rejects
  an unknown feature name (verify how older Rulesync actually reacts first)?
- For `SHARED_FEATURES` deduplication: should `"settings"` remain in the shared core constant (keeping
  `generated-clean.ts` behavior) or be unified in `src/core/` with `rulesync-shared.ts` importing from
  `core/`?
- Should `plan.version !== 4` keep strict refusal with an actionable wire-contract error message (recommended
  per RFC 9413 / `clig.dev`)?

## Start

```text
cd /home/ahs/workspace/ownctx/cli/.worktrees/refactor-rulesync-coupling-cleanup
/oc-plan /home/ahs/workspace/ownctx/cli/.tmp/handoff/2026-12-22-rulesync-coupling-cleanup
```
