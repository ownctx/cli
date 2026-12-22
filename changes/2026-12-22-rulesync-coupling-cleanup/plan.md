# rulesync-coupling-cleanup — plan

Status: in progress 2026-12-22 · Lane: change
Base: `main` @ e32f255 · Branch: `refactor/rulesync-coupling-cleanup`
Worktree: `.worktrees/refactor-rulesync-coupling-cleanup`
Models: stronger = Gemini Neon; faster = Gemini Helium · Approvals: commit, push, PR
Language: French

## Resume
- Read first: `spec.md`, then this file's tasks and decision log.
- Done: framing, code map, grill decisions, `spec.md`, `plan.md`, Pass-1 and Pass-2 delta `oc-plan-reviewer` (clean), Task #1, Task #2, Task #3.
- Next: sync `specs/init-and-modes/spec.md`, final whole-change review (§ 3), and `/oc-ship`.
- Step: `/oc-build` — all tasks done; ready for spec sync and final whole-change review.

## Tasks
| # | Task | Status | Owned files | Depends on | Check | Implementer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Use wildcard feature probing and wire-contract plan v4 errors | done | `src/engines/rulesync/rulesync-paths.ts`, `src/engines/rulesync/rulesync-paths.test.ts` | — | `npx vp test run --project core src/engines/rulesync/rulesync-paths.test.ts` | faster · high |
| 2 | Unify shared-config feature and excluded-basename sets in core | done | `src/core/generated-clean.ts`, `src/core/generated.test.ts`, `src/engines/rulesync/rulesync-shared.ts`, `src/engines/rulesync/rulesync-shared.test.ts` | — | `npx vp test run --project core src/core/generated.test.ts src/engines/rulesync/rulesync-shared.test.ts` | faster · medium |
| 3 | Unify global `rulesync.jsonc` builder and managed config keys | done | `src/engines/rulesync/rulesync-config.ts`, `src/engines/rulesync/rulesync-config.test.ts`, `src/features/rulesync/rulesync-reconcile-global.ts`, `src/features/rulesync/rulesync-reconcile-global.test.ts`, `src/features/rulesync/rulesync-uninstall.ts`, `src/features/uninstall/uninstall-reverse.test.ts` | — | `npx vp test run --project core src/engines/rulesync/rulesync-config.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts src/features/uninstall/uninstall-reverse.test.ts` | faster · high |

### #1 Use wildcard feature probing and wire-contract plan v4 errors
- **Scenarios**: `Runtime path derivation and generic shared JSON merging` (wildcard probing), `Rulesync JSON plan v4 wire-contract refusal`.
- **Anchors**: `src/engines/rulesync/rulesync-paths.ts:27-38,96-146,223-268`; reusable helpers `isTable` (`src/core/jsonc.ts`), `RulesyncError` (`src/engines/rulesync/rulesync-run.ts`); covering test `src/engines/rulesync/rulesync-paths.test.ts:20-85` with fixture `recordedOutput("dry-run-claudecode.json")` and `repositoryRulesync()`; rules `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/tests.md`.
- **Deliverables**:
  - Remove `PROBE_FEATURES` and write `features: ["*"]` in `probeTargetPaths`'s temp `rulesync.jsonc` (keep `PROBE_SOURCES` intact so `TargetPaths.writes` stays complete for `unsupportedWarnings` while older Rulesync binaries ignore unrecognized source files/folders).
  - In `planWrites(stdout, command)`: before Valibot's generic `unexpected shape (...)`, inspect `json` with `isTable` when `json["success"] === true` and `isTable(json["data"])`:
    - If `!isTable(json["data"]["plan"])`, throw `new RulesyncError("RULESYNC_FAILED", `${command} returned no JSON plan v4 (ownctx requires Rulesync JSON plan v4; install a compatible rulesync or upgrade ownctx)`)`.
    - Else if `json["data"]["plan"]["version"] !== 4`, throw `new RulesyncError("RULESYNC_FAILED", `${command} returned unsupported plan version ${String(json["data"]["plan"]["version"])} (ownctx requires Rulesync JSON plan v4; install a compatible rulesync or upgrade ownctx)`)`.
    - Keep `PlanDocument` Valibot validation and `${command} printed an unexpected shape (${issues.join("; ")})` for all other schema failures.
  - Extend `src/engines/rulesync/rulesync-paths.test.ts`: test `version: 5`, `version: 3`, and missing `data.plan` against the wire-contract error message; verify malformed `operations` on `version: 4` still reports `unexpected shape`; verify live `probeTargetPaths` in both project and `{ global: true }` scopes returns expected roots, hooks, and non-empty `writes`.

### #2 Unify shared-config feature and excluded-basename sets in core
- **Scenarios**: `Runtime path derivation and generic shared JSON merging` (shared-config classification consistency).
- **Anchors**: `src/core/generated-clean.ts:20-35,109-115`, `src/engines/rulesync/rulesync-shared.ts:10-41`; covering tests `src/core/generated.test.ts`, `src/engines/rulesync/rulesync-shared.test.ts`; rules `ARCHITECTURE.md` (`engines/` → `core/` downward imports), `.rulesync/rules/cli.md`, `.rulesync/rules/tests.md`.
- **Deliverables**:
  - In `src/core/generated-clean.ts`: drop speculative `"settings"` from `SHARED_FEATURES` (leaving `hooks`, `mcp`, `permissions`, `models`), export `SHARED_FEATURES` and `EXCLUDED_SHARED_BASENAMES`, and keep `SHARED_BASENAMES` (`settings.json`, `settings.jsonc`, `config.toml`) intact.
  - In `src/engines/rulesync/rulesync-shared.ts`: remove duplicate `SHARED_FEATURES` and `EXCLUDED_BASENAMES` and import `EXCLUDED_SHARED_BASENAMES` and `SHARED_FEATURES` from `../../core/generated-clean.ts`.
  - Extend `src/core/generated.test.ts` and `src/engines/rulesync/rulesync-shared.test.ts` to assert `isSharedConfig` still protects `settings.json`/`settings.jsonc`/`config.toml`, does not treat an arbitrary non-settings path with feature `"settings"` as shared, rejects excluded metadata basenames, and `isShared` agrees across all shared features (`hooks`, `mcp`, `permissions`, `models`) and excluded basenames (`rulesync.jsonc`, `rulesync.local.jsonc`, `.rulesync-hooks-lock.json`).

### #3 Unify global `rulesync.jsonc` builder and managed config keys
- **Scenarios**: `Canonical global rulesync.jsonc construction and managed-key detection`.
- **Anchors**: `src/engines/rulesync/rulesync-config.ts:100-124`, `src/features/rulesync/rulesync-reconcile-global.ts:68-107`, `src/features/rulesync/rulesync-uninstall.ts:28-40,80-89`; reusable helpers `repositoryRulesync` (`test/helpers/repository-rulesync.ts`), `createFixture` (`fs-fixture`); covering tests `src/engines/rulesync/rulesync-config.test.ts:121-155`, new colocated `src/features/rulesync/rulesync-reconcile-global.test.ts`, `src/features/uninstall/uninstall-reverse.test.ts:295-336` (plus existing command-level coverage in `src/commands/uninstall.test.ts:455-512`); rules `ARCHITECTURE.md` (`features/` → `engines/`), `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/cli.md`, `.rulesync/rules/tests.md`.
- **Deliverables**:
  - In `src/engines/rulesync/rulesync-config.ts`:
    - Extract `GLOBAL_SAFETY_CONFIG` (`delete: false`, `preserveUnmanagedRuleContent: true`, `preserveUnownedHooks: true`, `preserveUnownedSkills: true`, `preserveUnownedMcpServers: true`).
    - Export `globalConfig(targets: readonly string[], features: readonly string[], existing: Config = {}): Config`: destructure `$schema`, `targets`, `features`, `global`, and `deriveSubprojectPathFromGlobs` out of `existing` into `...rest`, and return `{ $schema: $schema ?? CONFIG_SCHEMA, targets, features, global: true, ...GLOBAL_SAFETY_CONFIG, ...rest }` (matching current `configFor` semantics exactly so user custom keys and explicit user overrides of `delete`/`preserveUnowned*` in `existing` stay preserved). Use `globalConfig` in `configFor` when `input.global === true`.
    - Export `OWNCTX_CONFIG_KEYS: ReadonlySet<string>` derived from `["$schema", "targets", "features", "global", "deriveSubprojectPathFromGlobs", ...Object.keys(GLOBAL_SAFETY_CONFIG)]`.
  - In `src/features/rulesync/rulesync-reconcile-global.ts`: replace the inline global config literal in `generateGlobalBase` with `globalConfig([...new Set(previousTargets)], features)`.
  - In `src/features/rulesync/rulesync-uninstall.ts`: remove the duplicated `OWNCTX_CONFIG_KEYS` constant and import `OWNCTX_CONFIG_KEYS` from `../../engines/rulesync/rulesync-config.ts`.
  - Extend `src/engines/rulesync/rulesync-config.test.ts` to verify `globalConfig(...)` output (`$schema`, `global: true`, safety flags, preserving custom user keys and explicit safety-flag overrides) and `OWNCTX_CONFIG_KEYS` covering every key emitted by `globalConfig` plus `deriveSubprojectPathFromGlobs`; add colocated `src/features/rulesync/rulesync-reconcile-global.test.ts` (justified per `.rulesync/rules/tests.md`: `rulesync-reconcile-global.ts` is a 273-line logic-bearing module with no colocated test file yet, and testing `generateGlobalBase` at the `core` level proves scratch global base regeneration directly under `gate:changed`) exercising `generateGlobalBase` with real `repositoryRulesync()` and verifying mapped global outputs; verify `src/features/uninstall/uninstall-reverse.test.ts` passes cleanly.

## Decision log
| Question | Answer | Reason | Evidence |
| --- | --- | --- | --- |
| How to decouple `probeTargetPaths` from hardcoded `PROBE_FEATURES`? | Replace `PROBE_FEATURES` with Rulesync's documented wildcard `features: ["*"]` (keeping `PROBE_SOURCES`). | Rulesync expands `["*"]` to the installed binary's `ALL_FEATURES`, ignores unknown sample files/folders, produces identical plans in project and global scope, and preserves `TargetPaths.writes` for `unsupportedWarnings` without retry logic. | `research/code-map.md`, `rulesync docs guide/configuration`, the developer, 2026-12-22 |
| How should `planWrites` report `PlanDocument` wire-contract mismatches? | Keep strict refusal (`plan.version === 4`) with a dedicated wire-contract `RulesyncError` when `data.plan.version !== 4` OR `data.plan` is missing (naming `plan v4`, actual version or missing plan, and remediation); keep `unexpected shape (...)` for other schema errors. | Explicit virtuous intolerance on the minimal wire-contract floor with actionable stderr remediation (RFC 9413 / `clig.dev`). | `.rulesync/rules/lib-rulesync.md`, `research/decoupling-philosophy.md`, the developer, 2026-12-22 |
| How to deduplicate `SHARED_FEATURES` and `EXCLUDED_BASENAMES` (and what to do with `"settings"`)? | Remove speculative `"settings"` and export `SHARED_FEATURES` (`hooks`, `mcp`, `permissions`, `models`) and `EXCLUDED_SHARED_BASENAMES` from `src/core/generated-clean.ts`, imported by `src/engines/rulesync/rulesync-shared.ts`. | `"settings"` is not a Rulesync feature (`ALL_FEATURES` in `rulesync@53.1.0`) and `settings.json`/`settings.jsonc` remain protected by `SHARED_BASENAMES`; respects downward `engines/` → `core/` imports with zero legacy strings. | `research/code-map.md`, `node_modules/rulesync/dist`, the developer, 2026-12-22 |
| How to unify global `rulesync.jsonc` construction and `OWNCTX_CONFIG_KEYS`? | Export `globalConfig(...)` (backed by `GLOBAL_SAFETY_CONFIG`) and `OWNCTX_CONFIG_KEYS` from `src/engines/rulesync/rulesync-config.ts`, consumed by `configFor`, `generateGlobalBase`, and `rulesync-uninstall.ts`. | Eliminates real 3-way duplication and prevents silent drift between keys written by `rulesync-config.ts` and keys recognized on uninstall, while giving `generateGlobalBase` `$schema`. | `research/code-map.md`, the developer, 2026-12-22 |
