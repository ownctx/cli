# Code map — repo-consistency-and-simplification-refactor

Verified on `main` @ `6b29ce1` (includes PR #15: Rulesync `56.0.0`, Vite+ `1.12.0`, `diff` `10.0.1`).

## 1. User-scope tool homes, env isolation & Rulesync consistency (`[package]`)

### Verified drifts against Rulesync 56.0.0
1. **`HOME_DIR` & `omp` tool-home model (`src/core/generated.ts`)**:
   - Rulesync's `getHomeDirectory()` (`node_modules/rulesync/dist/skills-processor-0739c343.js:5744-5749`) prefers `process.env.HOME_DIR` before `os.homedir()`; `homeOf()` (`src/core/generated.ts:57-61`) ignores `HOME_DIR`.
   - Rulesync's `TOOL_HOME_ENV_VARS` / `TOOL_HOME_RESOLVERS` (`node_modules/rulesync/dist/import-8f79a49d.js:105360-105383`) and `getOmpAgentDir()` (`skills-processor-0739c343.js:15735-15810`) consult `OMP_PROFILE`, `PI_PROFILE`, `PI_CODING_AGENT_DIR` (with a `PI_PROFILE`-derived guard), and `PI_CONFIG_DIR`. `src/core/generated.ts:14-24,68-83` only tracks `PI_CODING_AGENT_DIR` and hardcodes a Kimchi-only conditional.
   - `hermesagent` does **not** read `LOCALAPPDATA` in Rulesync 56.0.0 (`getHermesagentGlobalDir()` at `skills-processor-0739c343.js:16123-16125` returns home-relative `AppData/Local/hermes` on `win32` and `.hermes` elsewhere) — no `LOCALAPPDATA` drift.
2. **Per-var tilde expansion & `KIRO_HOME` validation (`src/core/generated.ts:68-83`)**:
   - `configuredToolHomeEntries` uniformly calls `resolve(value)` after `.trim()`.
   - Rulesync 56.0.0 expands `~` / `~/` (relative to `getHomeDirectory()`) for `DEEPAGENTS_HOME` (`20882`), `DSH_HOME` (`21301`), and `KIMCHI_CODING_AGENT_DIR` (`22332`), and does **not** expand `~` for `CLAUDE_CONFIG_DIR`, `FREEHAND_HOME`, `KIRO_HOME`, `HERMES_HOME`, `KIMI_CODE_HOME`, or `PI_CODING_AGENT_DIR`.
   - `resolveKiroHome()` (`10110-10128`) ignores non-absolute paths (`!isAbsolute(value)`), filesystem root, and home/ancestors (and does not trim `KIRO_HOME`).
3. **`isolatedGlobalEnv` gaps & unisolated `probeTargetPaths`**:
   - `isolatedGlobalEnv` (`src/features/rulesync/rulesync-reconcile-copies.ts:35-65`) duplicates `homeOf()` (`46-49`), clears Kimchi vars only, and omits clearing `HOME_DIR`, `OMP_PROFILE`, `PI_PROFILE`, and `PI_CONFIG_DIR` (plus any unset tool-home vars so host env never leaks).
   - `probeTargetPaths(..., { global: true })` (`src/engines/rulesync/rulesync-paths.ts:226-267`) runs without env isolation at all and caches by `(file, prefix, global, target)`. Moving `isolatedGlobalEnv` into `src/core/generated.ts` respects `features/ → engines/ → core/` and lets `probeTargetPaths` reuse it cleanly.
4. **Config-extension & shared-config asymmetry**:
   - `CONFIG_EXT` (`src/core/generated-clean.ts:19`) matches `/\.(?:json|jsonc|toml|ya?ml)$/iu`, while `isConfig` (`src/engines/rulesync/rulesync-paths.ts:196`) matches only `/\.(?:json|jsonc|toml)$/u` (omitting `.yml`/`.yaml` and `/i`).
   - `JSON_EXT` / `JSON_FILE` regex is duplicated 4 times: `src/core/generated-clean.ts:18`, `src/engines/rulesync/rulesync-shared.ts:9`, `src/features/rulesync/rulesync-reconcile-global.ts:26`, `src/features/rulesync/rulesync-uninstall-copies.ts:31`.
   - `SHARED_BASENAMES` (`src/core/generated-clean.ts:33-37`) lists only `settings.json`, `settings.jsonc`, `config.toml`, whereas Rulesync's `SHARED_USER_MANAGED_CONFIG_PATHS` (`skills-processor-0739c343.js:10335-10397`) includes additional basenames (`settings.local.json`, `settings.yaml`, `config.json`, `config.yml`, `cordis.patch.yml`, `hooks.json`, `permissions.json`, `sandbox.toml`, `constitution.json`, etc.).
5. **Hardcoded `"hooks"` feature list & `checkKnownTools` duplication**:
   - `harnessFeatures` (`src/features/rulesync/rulesync-init-native.ts:32-34`) is inlined in `src/engines/rulesync/rulesync-native.ts:48`, `src/features/rulesync/rulesync-reconcile-copies.ts:86`, and `src/features/rulesync/rulesync-uninstall-copies.ts:198,207`, while `generateGlobalBase` (`src/features/rulesync/rulesync-reconcile-global.ts:79`) omits `"hooks"`.
   - `src/features/rulesync/rulesync-init-targets.ts:169-174` duplicates `checkKnownTools` (`src/engines/rulesync/rulesync-targets.ts:12-17`).
6. **Mathematically dead `GITEXCLUDE_TARGETS` / `excluded` pre-Arch-2B plumbing**:
   - `orderTargets` (`src/features/rulesync/rulesync-init-targets.ts:125-128`) sets `excluded` non-empty only when `ignoresGenerated(answers)` is true.
   - Every `writeConfig` call site (`rulesync-init-source.ts:123`, `rulesync-init-source-plan.ts:152`, `rulesync-reconcile-sources.ts:124`, `rulesync-uninstall.ts:142`) forces `excluded: []` whenever `isUser || isArch2B` (where `isArch2B = !isUser && ignoresGenerated(answers)`).
   - Therefore `excluded` is always `[]` at every production call site; `GITEXCLUDE_TARGETS` (`src/engines/rulesync/rulesync-config.ts:40`) is dead code. Reading user-authored object-form `targets` in `rulesync-config.ts` remains active for existing project configs.

## 2. Core & lifecycle feature duplications and dead code (`[package]`)

1. **Duplicate `$GIT_COMMON_DIR/info/exclude` read-modify-prune logic (5 sites)**:
   - `src/features/init/init-gitignored.ts:256-302` (`planGitignoredExcludeForInstall`)
   - `src/features/detach/detach-project.ts:75-110` (`planGitignoredDetachExclude`)
   - `src/features/persist/persist-exclude.ts:87-124,143-171` (`planPromoteExclude`, `planPersistExclude`)
   - `src/features/uninstall/uninstall-plan.ts:122-170` (`planGitignoredUninstallExclude` + `mergeComposedExcludeEdit`)
   - `src/features/reconcile/reconcile-upgrade-plan.ts:151-198` (`planGitignoredUpgradeExclude`)
   - Plus `persist-exclude.ts:44-76` (`collectOwnedMaps`) duplicates `collectExcludeRemovalSets` (`init-gitignored.ts:352-392`).
   - Six features import helpers directly from `src/features/init/init-gitignored.ts`.
2. **Duplicate directory-record reconstruction (3 sites)**:
   - `src/core/record.ts:327-336`, `src/features/init/init-reconcile.ts:70-154`, `src/features/persist/persist.ts:123-155` each independently enforce `hasRulesync` ↔ `channel`/`generated` and `scope: "user"` / `rulesync` preservation.
3. **Duplicate `otherTemplateBases` loop (3 sites)**:
   - `src/features/init/init-reconcile.ts:55-68`, `src/features/uninstall/uninstall-plan.ts:172-183`, `src/features/reconcile/reconcile-upgrade-plan.ts:138-147`.
4. **Duplicate `loadInstalledRecords` bootstrap**:
   - `src/features/persist/persist.ts:237-257` re-implements `loadInstalledRecords` (`src/features/init/init-targets.ts:41-69`).
5. **Dead / redundant helpers**:
   - `removeOwnctxTraces` (`src/core/record.ts:359-377`): 0 production callers (only `src/core/record.test.ts`).
   - `readTemplateBase` (`src/features/reconcile/reconcile-base.ts:1-22`): 1 production caller (`reconcile-renders.ts:113`), trivial wrapper over `readVerifiedBase`.
6. **Active contracts (NOT dead legacy)**:
   - `answers.harnesses` optional default in `src/core/schemas/record-schema.ts:83-102` (active Arch 2B contract in `specs/init-and-modes/spec.md`).
   - Forward-compatible unknown-key handling in `config-schema.ts` / `scope.ts` (active `specs/user-configuration/spec.md` contract).
   - `ProjectRecord` synthetic single-template view (`record-schema.ts:195-204`, 25+ files) and `flushUninstall` (`uninstall-project.ts:171-229`): wide structural coupling, high churn if rewritten.

## 3. Commands, catalogs & templates (`[package]`)

1. **Duplicate configured-default matching & promotion**:
   - `matchesDefaultPick` (`src/features/catalogs/catalogs-question.ts:101-105`) vs `matchesConfiguredDefault` (`src/features/templates/templates-list.ts:149-153`).
   - Default-entry promotion block (`catalogs-question.ts:139-158` vs `templates-list.ts:163-186`).
   - Identical interfaces `CatalogPick` (`catalogs-question.ts:22-26`) vs `ResolvedCatalogPick` (`templates-resolve.ts:16-20`).
2. **Command-layer consistency**:
   - `src/commands/program.ts:89`: `argv.includes("--json")` does not stop at `--` (unlike `src/cli.ts:12-22`).
   - `src/commands/validate.ts:26-36`: manually spreads `okDocument` to set `ok: result.valid` instead of passing `ok` to `printReport` (`src/commands/scoped-command.ts:26-36`).
   - `src/commands/mode.ts:21` & `src/commands/install.ts:106`: unused `noop: ""` argument to `outroFor(true, ...)`.
   - `src/commands/docs.ts:36,46`: duplicate trailing-newline strip; `src/commands/templates.ts:47-61`: duplicate skipped-list flattening.

## 4. Repository tooling, docs, CI & living specs (`[repository]`)

1. **Real docs/schema mismatch (`scripts/docs-state.ts:43-85` vs `src/core/generated.ts:31-33`)**:
   - `generatedDoc()` hardcodes a manual table claiming `.ownctx/generated.json` has a required `version: 1` field, whereas `generatedSchema` (`v.strictObject({ files: ... })`) has **no** `version` field and rejects it. Extracting `src/core/schemas/generated-schema.ts` and deriving `generatedDoc()` via `toJsonSchema` + `describedFields` fixes `docs/reference.md` and eliminates future drift.
2. **Minor script cleanups**:
   - `scripts/after-edit.ts:47`: `.replaceAll("\\", "/")` duplicates `forwardSlashes()` from `src/core/text.ts`.
   - `scripts/docs-commands.ts:86`: builds `new Map(Object.entries(EXIT_MEANINGS))` per row instead of direct indexing.
3. **CI workflow (`.github/workflows/ci.yml:112-114`)**:
   - Comment still cites `npm 11.19.1` / `vite@8.3.8001` (`ETARGET`). Lockfile now has `@voidzero-dev/vite-plus-core@8.4.5000`; `npm audit signatures` passes locally on Node 26 / npm 11.20.0 (`360 packages have verified registry signatures`). Caveat: CI `audit` job uses `node-version: 24` and runs post-merge (`if: github.event_name != 'pull_request'`).
4. **Living specs (`specs/`) minor drift**:
   - `specs/init-and-modes/spec.md:19` lists `(--to, --var, --modules, --from)` while line 35 omits `--to`.
   - Internal symbol leaks across living specs: `deferToProject` (`init-and-modes/spec.md:139`), `rulesyncPostWrite` (`reconcile-and-upgrade/spec.md:83,99,109`), `userSettings().catalogs` (`user-configuration/spec.md:70`), `effectiveScope` (`user-configuration/spec.md:144`).

## Applicable rules & tests
- Rules: `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/cli.md`, `.rulesync/rules/docs.md`, `.rulesync/rules/tests.md`, `ARCHITECTURE.md`, `config/lint.ts` (note: `config/lint.ts:154-203` overrides are NOT redundant — lines 158-160 govern `*.test.ts` while lines 173-200 govern production files via `excludeFiles: tests`).
- Tests: `npx vp test run --project core <file>`, `npx vp test run --project commands <file>`, `npm run docs:write`, `npm run gate:changed`, `npm run gate`.
