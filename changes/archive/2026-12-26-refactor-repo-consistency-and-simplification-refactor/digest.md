---
type: refactor
status: approved
summary: Align Rulesync 56.0.0 harness-home isolation, deduplicate lifecycle helpers, derive generated.json docs from schema, and align codebase, JSON, docs, and specs nomenclature.
paths: [src/, scripts/, config/, test/, schemas/, docs/, specs/, .github/workflows/, .rulesync/rules/]
topics: [install-and-modes, reconcile-and-upgrade, user-configuration, rulesync, user-scope, global-config, shared-config, docs, ci, nomenclature]
---

# repo-consistency-and-simplification-refactor

## Summary

Aligns user-scope harness-home resolution, global dry-run isolation, and config/feature classification with
Rulesync 56.0.0 (`HOME_DIR`, `omp` profile/config precedence, per-variable tilde expansion, `KIRO_HOME`
filtering, isolated `probeTargetPaths`, `.yml`/`.yaml` config classification, and `"hooks"` in global base
regeneration). Deduplicates record construction, `$GIT_COMMON_DIR/info/exclude` planning, catalog default
matching, `uninstall` plan execution, and `status` `--json` envelope assembly across features, removes dead
pre-harness-neutral code (`GITEXCLUDE_TARGETS`/`excluded`, `removeOwnctxTraces`, `reconcile-base.ts`), and
derives `.ownctx/generated.json` documentation in `docs/reference.md` directly from its Valibot schema.
Completes a repo-wide nomenclature alignment across `[package]` and `[repository]` — resolving the
`tool`/`harness`/`AI coding agent` glossary contradiction, renaming legacy `init`/`preview`/`harness` folders
and eliminating all 4 duplicate non-test basenames in `src/`, aligning 3 `--json` output keys and 4 `--json`
error codes, and renaming `specs/init-and-modes/` to `specs/install-and-modes/`.

## Approach

- Extracted `src/core/harness-homes.ts` and `src/core/schemas/user-outputs-schema.ts` with direct caller
  updates instead of re-export facades — keeps `src/core/user-outputs.ts` focused on `.ownctx/generated.json`
  I/O, preserves downward-only layering (`ARCHITECTURE.md`), and gives `scripts/docs-state.ts` a single
  source of truth for tracker documentation.
- Unified `src/features/uninstall/uninstall-templates.ts` onto `src/features/plan/plan.ts` via a two-phase
  flow (`extraChanges`, `extraDiffs`, `pruneOptions`, `afterFlush`, `skipPreview`) and made
  `rulesyncPostWrite().commands()` idempotent with deduplicated git-subfolder warnings — eliminates the last
  command-specific duplicate of preview/diff/flush/postWrite orchestration without altering uninstall
  ordering or interactive edit-preservation prompts.
- Enforced strict domain glossary boundaries (`tool` for CLI programs/agent tool classes only, `harness` /
  `target` in code, `"AI coding agent"` in user prose, `user-outputs` for `.ownctx/generated.json` internals,
  `engines/native/`, `features/template-render/`, `features/render/`, `features/install/`) and aligned
  pre-adoption `--json` keys (`postWriteCommands`, `status.installed`, `persist` `report.persistence`) and
  error codes (`SEVERAL_HARNESSES`, `NO_LOCAL_HARNESS`, `TEMPLATES_ALREADY_INSTALLED`,
  `INVALID_RULESYNC_LOCAL_CONFIG`) while keeping on-disk `.ownctx/*` schemas and Liquid context variables
  unchanged.
- Updated `.github/workflows/ci.yml`'s `npm audit signatures` comment to reflect `vite@8.4.5000` without
  blindly re-enabling it — avoids breaking post-merge CI on Node 24 before verifying its bundled `npm`.

## Review

- `src/core/harness-homes.ts`, `src/core/user-outputs-clean.ts`, and `src/engines/rulesync/rulesync-paths.ts`
  — Rulesync 56.0.0 `HOME_DIR` / `omp` / per-variable tilde expansion / `KIRO_HOME` parity and
  `probeTargetPaths` global isolation.
- `src/features/plan/plan.ts`, `src/features/uninstall/uninstall-templates.ts`, and
  `src/features/rulesync/rulesync-plan.ts` — two-phase uninstall unification, post-write command caching,
  and user-root pruning guards.
- `src/core/output.ts`, `src/features/status/status-report.ts`, `src/features/persist/persist-templates.ts`,
  and `src/commands/program-config.ts` — domain-aligned `--json` contract (`postWriteCommands`,
  `status.installed`, `report.persistence`), `<persistence>` CLI help, and 4 error codes.
- `scripts/docs-state.ts`, `CONTRIBUTING.md`, `ARCHITECTURE.md`, `.rulesync/rules/`, `docs/`, and
  `specs/install-and-modes/spec.md` — schema-derived tracker table, glossary alignment, and synced specs.
