---
type: refactor
status: approved
summary: Decouple Rulesync probing via wildcard features, surface plan v4 wire-contract errors, and unify shared-config and global config definitions.
paths: [src/core/generated-clean.ts, src/engines/rulesync/, src/features/rulesync/, specs/init-and-modes/]
topics: [rulesync, init-and-modes, global-config, shared-config, plan-v4]
---

# rulesync-coupling-cleanup

## Summary

Four internal Rulesync coupling friction points in `[package]` were cleaned up without adding
version-gated adapters or changing public CLI surfaces. Target path probing now requests
`features: ["*"]`, `generate --json` plan mismatches throw an actionable plan v4 wire-contract
error, shared-config feature and excluded-basename sets live once in `core`, and global
`rulesync.jsonc` construction plus `ownctx`-managed config keys live once in `rulesync-config.ts`.

## Approach

- Probed targets with Rulesync's wildcard `features: ["*"]` (keeping `PROBE_SOURCES`) instead of a
  hardcoded 10-feature list or version-gated retry — older binaries expand `["*"]` to their own
  feature set and ignore unknown sample folders while preserving `TargetPaths.writes`.
- Kept strict `plan.version === 4` refusal with a dedicated wire-contract `RulesyncError` for
  missing `data.plan` or non-v4 versions rather than falling through to raw Valibot field errors —
  gives actionable remediation while keeping Valibot shape errors for malformed v4 payloads.
- Dropped speculative `"settings"` from `SHARED_FEATURES` and exported `SHARED_FEATURES` and
  `EXCLUDED_SHARED_BASENAMES` from `src/core/generated-clean.ts` instead of duplicating them in
  `rulesync-shared.ts` — keeps downward `engines/` → `core/` imports while `SHARED_BASENAMES`
  continues to protect `settings.json`, `settings.jsonc`, and `config.toml`.
- Extracted `GLOBAL_SAFETY_CONFIG`, `globalConfig(...)`, and `OWNCTX_CONFIG_KEYS` into
  `src/engines/rulesync/rulesync-config.ts` and reused them in `configFor`, `generateGlobalBase`,
  and `rulesync-uninstall.ts` — removes 3-way drift and gives scratch global base generation
  `$schema` alongside the same safety defaults.

## Review

- `src/engines/rulesync/rulesync-paths.ts` — verify `features: ["*"]` probing and the pre-Valibot
  `data.plan` / `version !== 4` wire-contract error branches in `planWrites`.
- `src/core/generated-clean.ts` and `src/engines/rulesync/rulesync-shared.ts` — verify unified
  shared-config classification and basename protection.
- `src/engines/rulesync/rulesync-config.ts`, `src/features/rulesync/rulesync-reconcile-global.ts`,
  and `src/features/rulesync/rulesync-uninstall.ts` — verify `globalConfig` override preservation
  and `OWNCTX_CONFIG_KEYS` parity across global and project configs.
