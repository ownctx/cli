# repo-consistency-and-simplification-refactor — handoff

Written from: `feat/upgrade-rulesync-and-deps` @ c809efb, `changes/2026-12-26-upgrade-rulesync-and-deps`
Language: French

## Goal

Audit every feature, engine, core module, command, script, and workflow across `ownctx/cli` to uncover
accumulated divergences, duplicated helpers, and special-case workarounds added over the course of
development, then execute a clean simplification refactor that preserves all intended functionality while
reducing code complexity and special-casing to the minimum following `ARCHITECTURE.md`, project rules, and
modern TypeScript / Node.js conventions.

## Facts

- **Repository surface to audit**: `src/cli.ts`, `src/commands/` (14 commands + program wiring),
  `src/features/` (16 capability folders: `catalogs`, `detach`, `detect`, `docs`, `import`, `init`,
  `persist`, `plan`, `preview`, `reconcile`, `render`, `rulesync`, `status`, `templates`, `uninstall`,
  `validate`), `src/engines/` (`harness`, `rulesync`), `src/core/`, `scripts/`, `config/`,
  `.github/workflows/`, and 5 living capability specs under `specs/` (`init-and-modes`, `modules`,
  `reconcile-and-upgrade`, `templates-and-catalogs`, `user-configuration`) — verified via workspace listing.
- **Known drift #1 — User-scope tool-home model & `omp` gap**: `src/core/generated.ts:14-24`
  (`TOOL_HOME_ENV_VARS`) and `src/core/generated.ts:68-83` (`configuredToolHomeEntries`) handle
  `KIMCHI_CODING_AGENT_DIR` / `KIMCHI_CODING_AGENT_DIR_DERIVED` via hardcoded conditionals, while Rulesync
  56.0.0's `TOOL_HOME_RESOLVERS` (`node_modules/rulesync/dist/import-8f79a49d.js:105360-105383`) and
  `getOmpAgentDir()` (`node_modules/rulesync/dist/skills-processor-0739c343.js:15735-15811`) also consult
  `OMP_PROFILE`, `PI_PROFILE`, and `PI_CONFIG_DIR` (with a profile-derived guard) that `ownctx` currently
  omits.
- **Known drift #2 — Tilde (`~/`) expansion & path validation mismatch**: Rulesync 56.0.0 expands `~` /
  `~/` for `DEEPAGENTS_HOME`, `DSH_HOME`, and `KIMCHI_CODING_AGENT_DIR` and ignores relative paths for
  `KIRO_HOME`, whereas `configuredToolHomeEntries` (`src/core/generated.ts:80`) runs `resolve(value)`
  uniformly across all entries.
- **Known drift #3 — Global env isolation gaps & unisolated global probes**: `isolatedGlobalEnv`
  (`src/features/rulesync/rulesync-reconcile-copies.ts:35-67`) clears Kimchi vars as a special case but
  does not isolate `HOME_DIR` (prioritized by Rulesync's `getHomeDirectory()` at
  `node_modules/rulesync/dist/skills-processor-0739c343.js:5745`), `LOCALAPPDATA` (Windows default for
  `hermesagent`), or inactive companion profile vars (`OMP_PROFILE`, `PI_PROFILE`, `PI_CONFIG_DIR`).
  Meanwhile `probeTargetPaths(..., { global: true })` (`src/engines/rulesync/rulesync-paths.ts:226-267`)
  runs without env isolation and caches solely by `(rulesync, global, target)`.
- **Known drift #4 — Config-extension & shared-config asymmetry**: `CONFIG_EXT` in
  `src/core/generated-clean.ts:19` includes `.yml`/`.yaml`, whereas `isConfig` in
  `src/engines/rulesync/rulesync-paths.ts:183` omits `.yml`/`.yaml` (matching only `.json`/`.jsonc`/`.toml`);
  `SHARED_BASENAMES` (`src/core/generated-clean.ts:33-37`) still lists only 3 legacy basenames
  (`settings.json`, `settings.jsonc`, `config.toml`).
- **Known drift #5 — Minor cross-feature inconsistencies**: `dryRunGeneratedPaths`
  (`src/features/rulesync/rulesync-reconcile-copies.ts:90`) and `generation`
  (`src/engines/rulesync/rulesync-native.ts:48`) hardcode `"hooks"` beside `FEATURES`, while
  `generateGlobalBase` (`src/features/rulesync/rulesync-reconcile-global.ts:79`) relies on
  `shippedFeatures(...)` and `probeTargetPaths` uses `["*"]`; `GITEXCLUDE_TARGETS`
  (`src/engines/rulesync/rulesync-config.ts:40`) special-cases `antigravity-cli`;
  `.github/workflows/ci.yml:112` still cites `vite@8.3.8001` (now `8.4.5000` in `package-lock.json`).
- **Audit scope note**: The items above came from auditing the `upgrade-rulesync-and-deps` surface only;
  `/oc-grill` should map the rest of `src/` (especially `init`, `reconcile`, `uninstall`, `persist`,
  `mode`, `detach`, `local`, `status`, `templates`, `catalogs`, `commands`, `engines`, and `core`) via
  `oc-explorer` to surface every remaining duplication, dead compatibility branch, or ad-hoc workaround
  before designing the refactor.

## Open questions

- **Target scope**: Focus strictly on `[package]` (`src/`), or include `[repository]` (`scripts/`,
  `config/`, `.github/workflows/`, `docs/`, and a `/oc-specs` audit) in the same initiative?
- **PR structure**: Deliver as one cohesive refactor PR, or split into a small sequence of focused stacked
  PRs by theme (e.g. (1) unified global tool-home & env isolation, (2) cross-feature deduplication &
  special-case removal, (3) command/core/script cleanup)?
- **Backward-compatibility boundary**: Strictly preserve every documented contract in `specs/` and legacy
  migration/fallback paths (e.g. legacy `answers.harnesses` fallback), or allow pruning obsolete
  compatibility branches that are no longer needed?
- **Base branch**: Start from `main` after PR #15 (`feat/upgrade-rulesync-and-deps`) merges, or stack on
  `feat/upgrade-rulesync-and-deps`?

## Start

```text
/oc-plan .tmp/handoff/2026-12-26-repo-consistency-and-simplification-refactor
```
