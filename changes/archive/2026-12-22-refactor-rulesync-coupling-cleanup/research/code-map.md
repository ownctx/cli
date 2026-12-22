# Code map — `rulesync-coupling-cleanup`

Mapped 2026-12-22 on `main` @ `e32f255` (`refactor/rulesync-coupling-cleanup`, worktree `.worktrees/refactor-rulesync-coupling-cleanup`).

## Area and incumbent

- **Live target path probing & plan v4 parsing**: `src/engines/rulesync/rulesync-paths.ts`
  - `PROBE_FEATURES` (`:27-38`) hardcodes 10 features (`rules`, `skills`, `subagents`, `commands`, `hooks`, `mcp`, `permissions`, `checks`, `models`, `workflows`).
  - `PROBE_SOURCES` (`:41-93`) writes minimal inline samples for all 10 features into `<tmp>/source`.
  - `PlanDocument` (`:96-110`) validates `success: true`, `data.plan.version: 4`, `data.plan.operations[{ action, feature, path }]`.
  - `planWrites(stdout, command)` (`:124-146`) throws raw Valibot dot-path issues (`${command} printed an unexpected shape (${issues.join("; ")})`) on any schema failure, including `data.plan.version !== 4` or missing `data.plan`.
  - `probeTargetPaths(targets, rulesync, options)` (`:223-268`) writes temp `rulesync.jsonc` with `features: PROBE_FEATURES` (`:236`) and runs `rulesync generate --json --dry-run --input-roots source [--output-roots .] --targets <t>`.
  - **Verified against installed `rulesync@53.1.0`** (`node_modules/rulesync/dist/cli/index.js:1393,8464`, `rulesync docs guide/configuration`, and live scratch runs):
    - Passing an unknown feature name fails strict picklist validation with exit `1` (`GENERATION_FAILED`, `features[i]: expected (...)`).
    - Passing `features: ["*"]` is documented (`You can specify "*" to generate all features`), expands internally to `[...ALL_FEATURES]`, ignores unrecognized files/folders in `PROBE_SOURCES` (verified with synthetic `future-feature/sample.md` and `future.jsonc`), and produces byte-identical `plan.operations` across `claudecode`, `codexcli`, `copilot`, `antigravity-cli`, `opencode`, and `unknown-target` in both `global: false` and `global: true`.
- **Shared config classification**:
  - `src/core/generated-clean.ts:20-35,109-115`: defines `SHARED_FEATURES` (`hooks`, `mcp`, `permissions`, `models`, `settings`), `EXCLUDED_SHARED_BASENAMES` (`rulesync.jsonc`, `rulesync.local.jsonc`, `.rulesync-hooks-lock.json`), `SHARED_BASENAMES` (`settings.json`, `settings.jsonc`, `config.toml`), and `isSharedConfig(absPath, feature)` (covers JSON/JSONC and non-JSON shared configs like TOML/YAML).
  - `src/engines/rulesync/rulesync-shared.ts:10-41`: duplicates `SHARED_FEATURES` (`hooks`, `mcp`, `permissions`, `models` — missing `"settings"`) and `EXCLUDED_BASENAMES` (`rulesync.jsonc`, `rulesync.local.jsonc`, `.rulesync-hooks-lock.json`) for `isShared(path, feature?)` (JSON/JSONC entry-merge classification).
  - Note: `"settings"` is not a Rulesync feature in `rulesync@53.1.0` (`ALL_FEATURES`), though `SHARED_BASENAMES` already protects `settings.json`/`settings.jsonc` in `generated-clean.ts`.
- **Global `rulesync.jsonc` builder**:
  - `src/engines/rulesync/rulesync-config.ts:109-123`: `configFor(input)` builds the canonical global config object (`$schema`, `targets`, `features`, `global: true`, `delete: false`, `preserveUnmanagedRuleContent: true`, `preserveUnownedHooks: true`, `preserveUnownedSkills: true`, `preserveUnownedMcpServers: true`, `...rest`).
  - `src/features/rulesync/rulesync-reconcile-global.ts:80-91`: `generateGlobalBase` duplicates the same object literal inline and omits `$schema`.

## Reusable primitives

- `RulesyncError` (`src/engines/rulesync/rulesync-run.ts`) — typed engine error with `"RULESYNC_FAILED"` code.
- `isTable` (`src/core/jsonc.ts`) — plain-object guard usable for inspecting raw parsed JSON before/after Valibot validation.
- `CONFIG_SCHEMA`, `Config`, `FEATURES` (`src/engines/rulesync/rulesync-config.ts`).

## Blast radius & 1-hop contracts

- `probeTargetPaths`:
  - `src/engines/rulesync/rulesync-layout.ts:62,76` (`nativeLayout`, `hooksFile`)
  - `src/features/import/import-sources.ts:115`
  - `src/features/rulesync/rulesync-init-native.ts:42-44` — uses `info.writes` to emit `unsupportedWarnings` for all `shippedFeatures(paths)` (shrinking probed features to 5 would cause false warnings on `mcp`/`permissions`/`checks`/`models`/`workflows`; `features: ["*"]` keeps `info.writes` complete).
  - `src/features/rulesync/rulesync-init-targets.ts:192` (`probeKnownTargets`)
  - `src/features/rulesync/rulesync-reconcile-copies.ts:276`
- `planWrites`:
  - `src/engines/rulesync/rulesync-paths.ts:167,173,254` (`parseDryRun`, `writtenOf`, `probeTargetPaths`)
  - `src/engines/rulesync/rulesync-native.ts:27`
  - `src/features/rulesync/rulesync-reconcile-copies.ts:104` (`dryRunGeneratedPaths`)
  - `src/features/rulesync/rulesync-reconcile-global.ts:60,102,247`
- `isSharedConfig` / `isShared`:
  - `src/core/generated-clean.ts:174`, `src/features/rulesync/rulesync-reconcile-global.ts:194`, `src/features/rulesync/rulesync-uninstall-copies.ts:273`
  - `src/engines/rulesync/rulesync-shared.ts:101`, `src/features/rulesync/rulesync-init-harness-files.ts:106`, `src/features/rulesync/rulesync-plan.ts:181`, `src/features/rulesync/rulesync-reconcile-copies.ts:27,198`, `src/features/rulesync/rulesync-reconcile-sources.ts:229`, `src/features/rulesync/rulesync-uninstall.ts:44`, `src/features/rulesync/rulesync-uninstall-copies.ts:136`
- `generateGlobalBase`:
  - `src/features/rulesync/rulesync-reconcile-global.ts:198` (`cleanDroppedGlobalEntries`)
  - `src/features/rulesync/rulesync-uninstall-copies.ts:279` (`loadSharedGlobalBases`)
- Layering constraint (`config/lint.ts`, `ARCHITECTURE.md`):
  - `features/` → `engines/` → `core/` (strictly downward).
  - `src/engines/rulesync/rulesync-shared.ts` may import constants from `src/core/generated-clean.ts`.
  - `src/features/rulesync/rulesync-reconcile-global.ts` may import a helper from `src/engines/rulesync/rulesync-config.ts`.

## Tests & fixtures

- `src/engines/rulesync/rulesync-paths.test.ts` (`core` project):
  - Tests `parseDryRun`, `writtenOf`, `probeTargetPaths` (live against repository `rulesync`), and `generatedFrom`.
  - `:55-60` currently asserts `toThrow(/unexpected shape \(data\.plan\.version: /u)` on `plan.version: 5` — will update to assert the new wire-contract error wording.
  - Fixture: `recordedOutput("dry-run-claudecode.json")` (`test/fixtures/`).
- `src/core/generated.test.ts` (`core` project): covers `cleanDroppedGlobal`, `isProtectedUserRoot`, `stripRulesyncFence`.
- `src/engines/rulesync/rulesync-shared.test.ts` (`core` project): covers `isShared`, `mergeShared`, `preserveNativeSharedJson`.
- `src/engines/rulesync/rulesync-config.test.ts` (`core` project): covers `writeConfig` (including `global: true`), `writeLocalConfig`, `droppedFeatures`.
- `src/features/uninstall/uninstall-reverse.test.ts` (`core` project): exercises `OWNCTX_CONFIG_KEYS` (`isOwnctxOnlyConfig`).
- `src/commands/uninstall.test.ts:455-512` (`commands` project): end-to-end user-scope uninstall exercising `generateGlobalBase` and `isOwnctxOnlyConfig`; no colocated `core` test for `src/features/rulesync/rulesync-reconcile-global.ts` yet.

## Applicable rules

- `.rulesync/rules/lib-rulesync.md` — Two-contract boundary (keep wire-contract floor minimal; fail visibly with actionable stderr on contract mismatches; zero `rulesyncVersion >= X` branches).
- `.rulesync/rules/tests.md` — Colocated `*.test.ts` under `core` project; no filler tests; real `rulesync` for live probes.
- `.rulesync/rules/cli.md` — Reuse existing helpers/literals; keep CLI non-blocking without invented security guarantees.
- `ARCHITECTURE.md` & `config/lint.ts` — Downward imports only; `max-lines: 350`, `max-lines-per-function: 75`, `complexity: 15`, `max-params: 4`.

## History and constraints

- `changes/2026-12-22-rulesync-coupling-cleanup/research/decoupling-philosophy.md` (RFC 9413 virtuous intolerance + Tolerant Reader + `clig.dev` actionable stderr).
- `changes/2026-12-22-rulesync-coupling-cleanup/research/rulesync-coupling-audit.md` (original audit from `2026-12-22-feat-upgrade-tools-and-rulesync`).
- Living specs touched: `specs/init-and-modes/spec.md` (`### Requirement: Rulesync mode and mode switching`, scenario `Runtime path derivation and generic shared JSON merging` — verify if wording needs a small delta or stays accurate).
- Public docs (`README.md`, `docs/`): none mention `PROBE_FEATURES`, `plan.version` error text, or internal config builders; no public CLI flag or behavior changes.

## Surprises & hidden coupling

- **`src/features/rulesync/rulesync-uninstall.ts:28-39` (`OWNCTX_CONFIG_KEYS`)**: lists the exact 10 keys written by `rulesync-config.ts` (`$schema`, `targets`, `features`, `global`, `deriveSubprojectPathFromGlobs`, `delete`, `preserveUnmanagedRuleContent`, `preserveUnownedHooks`, `preserveUnownedSkills`, `preserveUnownedMcpServers`) as a separate set from `rulesync-config.ts`. Optional candidate to unify with `rulesync-config.ts` or leave untouched (YAGNI).
- **Wildcard `features: ["*"]` eliminates `PROBE_FEATURES` completely** without any fallback retry loop or reducing `TargetPaths.writes` (unlike restricting to 5 core features, which would regress `unsupportedWarnings` in `rulesync-init-native.ts`).

## Unverified

- None; all behavior checked directly in `src/`, `node_modules/rulesync/dist`, and live `rulesync@53.1.0` scratch runs.
