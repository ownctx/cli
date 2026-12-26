---
type: refactor
status: open
summary: Unify Rulesync 56.0.0 tool-home/global isolation, deduplicate record/exclude/uninstall/catalog helpers, purge obsolete nomenclature, and derive generated.json docs from schema.
paths: [src/, scripts/, docs/, specs/, .github/workflows/, .rulesync/rules/]
topics: [init-and-modes, reconcile-and-upgrade, user-configuration, rulesync, user-scope, global-config, shared-config, docs, ci]
---

# repo-consistency-and-simplification-refactor

## Summary

Aligns user-scope tool-home resolution, global dry-run isolation, and config/feature classification with
Rulesync 56.0.0 (`HOME_DIR`, `omp` profile/config precedence, per-variable tilde expansion, `KIRO_HOME`
filtering, isolated `probeTargetPaths`, `.yml`/`.yaml` config classification, and `"hooks"` in global base
regeneration). Deduplicates record construction, `$GIT_COMMON_DIR/info/exclude` planning, catalog default
matching, and `uninstall` plan execution across features, removes dead pre-harness-neutral code
(`GITEXCLUDE_TARGETS`/`excluded`, `removeOwnctxTraces`, `reconcile-base.ts`) and obsolete internal
nomenclature (`Arch 2B`, `format-3`, `ProjectRecord`), and derives `.ownctx/generated.json` documentation in
`docs/reference.md` from a runtime Valibot schema instead of a hand-coded table with a nonexistent
`version: 1` field.

## Approach

- Extracted `src/core/tool-homes.ts` and `src/core/schemas/generated-schema.ts` with direct caller updates
  instead of re-export facades — keeps `src/core/generated.ts` focused on `.ownctx/generated.json` I/O,
  preserves downward-only layering (`ARCHITECTURE.md`), and gives `scripts/docs-state.ts` a single source of
  truth for tracker documentation.
- Unified `src/features/uninstall/uninstall-project.ts` onto `src/features/plan/plan.ts` via a two-phase
  flow (`extraChanges`, `extraDiffs`, `pruneOptions`, `afterFlush`, `skipPreview`) and made
  `rulesyncPostWrite().commands()` idempotent with deduplicated git-subfolder warnings — eliminates the last
  command-specific duplicate of preview/diff/flush/postWrite orchestration without altering uninstall
  ordering or interactive edit-preservation prompts.
- Renamed `ProjectRecord` → `TemplateView` (`toProjectRecordView` → `toTemplateView`) and used `TemplatePin`
  directly instead of replacing 25+ call sites with `(InstalledTemplate, AllRecords)` pairs — removes the
  misleading disk-record name while keeping churn minimal.
- Updated `.github/workflows/ci.yml`'s `npm audit signatures` comment to reflect `vite@8.4.5000` without
  blindly re-enabling it — avoids breaking post-merge CI on Node 24 before verifying its bundled `npm`.

## Review

- `src/core/tool-homes.ts` and `src/engines/rulesync/rulesync-paths.ts` — Rulesync 56.0.0 `HOME_DIR` / `omp`
  / per-variable tilde expansion / `KIRO_HOME` parity and `probeTargetPaths` global isolation.
- `src/features/plan/plan.ts`, `src/features/uninstall/uninstall-project.ts`, and
  `src/features/rulesync/rulesync-plan.ts` — two-phase uninstall unification, post-write command caching,
  and user-root pruning guards.
- `src/core/record.ts`, `src/core/ignore-block.ts`, and `src/features/templates/templates-list.ts` — shared
  record, exclude-block, and catalog-default helpers.
- `scripts/docs-state.ts`, `docs/reference.md`, `.rulesync/rules/lib-rulesync.md`, and `specs/` —
  schema-derived `.ownctx/generated.json` table and synced living specs.
