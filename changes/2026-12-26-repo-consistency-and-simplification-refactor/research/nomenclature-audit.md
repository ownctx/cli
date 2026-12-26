# Full-Codebase Nomenclature & Semantic Audit

Audited **100%** of production source files (`src/cli.ts`, `src/core/**` [59 files], `src/engines/**`,
`src/commands/**` + lifecycle `src/features/**` [65 files], remaining 9 `src/features/**` [85 files]), plus
`config/**`, `scripts/**`, `test/**` (helpers & e2e), `docs/**`, `specs/**`, and `.rulesync/rules/**`.

## Authoritative Domain Glossary (`CONTRIBUTING.md` & `ARCHITECTURE.md`)

- **`install`**: primary CLI command (`init` is only an alias).
- **`harness`**: lowercase AI coding agent ID (`claudecode`, `cursor`, `antigravity-cli`, …) passed to
  `--harness` and stored in records.
- **`target`**: Rulesync's canonical destination ID (accepted by `--harness` / `--from`); in a task runner,
  a named task. Not an output directory, persistence value, or installed template.
- **`tool`**: an agent tool class or CLI program (`npm`, `git`, `rulesync`), **never** a harness.
  *(Contradiction found: `.rulesync/rules/docs.md:34` still permits `"tool"` in prose for AI coding agents.)*
- **`format` / `engine`**: template file format (`rulesync` or any lowercase native harness ID) and its
  renderer in `src/engines/`.
- **`mode`**: `rulesync` vs `native`.
- **`rulesyncInstall` / `channel`**: where mode `rulesync` installs Rulesync (`repo` | `global`). Currently
  split across CLI `--rulesync-install`, `managed.json` `rulesyncInstall`, `record.json` `channel`, and
  internal `flags.rulesync`.
- **`generated`**: `ignore` | `commit` handling of generated copies in mode `rulesync`. Currently collides
  with `.ownctx/generated.json` (`core/generated*.ts`) and `reconcile-next.ts`'s `generated()`.
- **`scope`**: `project` | `user`. Scope-agnostic modules/functions must not carry `project`-only names.
- **`persistence`**: `committed` | `gitignored` (not `"persistence mode"` or `"local"`).
- **`ARCHITECTURE.md` file invariants**: kebab-case, `<capability>/<capability>-*`, **unique basename in `src/`**.

---

## Consolidated Findings by Theme

### Theme A — Glossary Contradiction & `tool` Used for `harness` / `target`
- **Rule contradiction** `[internal]`: `.rulesync/rules/docs.md:34` (`"AI coding agent" or "tool"`) contradicts
  `CONTRIBUTING.md:110` (`tool` = CLI program, never a harness). `.rulesync/rules/project.md:45` also says
  `"local tool files"`.
- **Files & symbols** `[internal]`:
  - `src/core/tool-homes.ts` (+ `.test.ts`) → `src/core/harness-homes.ts`: `TOOL_HOME_ENV_VARS`,
    `ToolHomeEnvVar`, `COMPANION_TOOL_HOME_ENV_VARS`, `ToolHomeDescriptor`, `SINGLE_VAR_TOOL_HOMES`,
    `configuredToolHomeEntries`, `configuredToolHomes`, `toolHomes`, `matchedToolHomes`, `toolDirMap` →
    `HARNESS_HOME_*` / `HarnessHome*` / `configuredHarnessHome*` / `harnessHomes` / `harnessDirMap`.
  - `src/engines/rulesync/rulesync-targets.ts:12` `checkKnownTools` (does regex syntax check only, no known
    list!) → `checkHarnessSyntax` (and consider moving to `src/core/harnesses.ts` since zero Rulesync runtime
    dependency).
  - `src/features/detect/detect-agents.ts:29,84` `AgentsReport.tools` → `harnesses` (propagates across
    `init-answers.ts`, `init-gitignored.ts`, `init-local.ts`, `init-run.ts`, `init-setup.ts`).
  - `src/features/import/{import-sources,import-checks,import}.ts` `SourceInput.tools`, `toolSources`, `tool`
    → `targets` / `targetSources` / `target`.
  - `src/features/rulesync/{rulesync-init-harness-files,rulesync-init-native,rulesync-init-targets,rulesync-init-import,rulesync-reconcile-convert,rulesync-reconcile-imported,rulesync-reconcile-global}.ts`:
    `checkRecordedTools` → `checkRecordedHarnesses`, `toolFiles` → `generateTargetFiles`, `tool`/`tools` →
    `harness`/`target(s)`, `toolDirMap` → `harnessDirMap`.
  - Comments in `core/conflicts.ts`, `core/ignored.ts`, `engines/rulesync/{rulesync-config,rulesync-kinds}.ts`,
    `features/{detect,import,init,reconcile,rulesync}/`, `test/helpers/{stop-entries,upgrade-project,project}.ts`,
    `test/e2e/helpers/tty.ts`.
- **Error code** `[public-contract]`:
  - `src/features/init/init-mode.ts:86,176`: `"SEVERAL_TOOLS"` → `"SEVERAL_HARNESSES"`.

### Theme B — Stale `init` Naming (`install` is Primary Command)
- **Folders & files** `[internal]`:
  - `src/features/init/` (18 `.ts` + 9 `.test.ts`, `init-*.ts`) → `src/features/install/` (`install-*.ts`, with
    clearer names: `install-native.ts`, `install-template.ts`, `install-select.ts`,
    `install-module-remove-check.ts`, `install-prepare.ts` / `install-setup-prompts.ts`).
  - `src/features/rulesync/rulesync-init-*.ts` (11 `.ts` + 2 `.test.ts`) → `rulesync-install-*.ts`.
  - `src/features/templates/templates-trust-init.ts` → `templates-trust-install.ts` (`InstallTrustInput`, `installTrust`).
  - `specs/init-and-modes/spec.md` → `specs/install-and-modes/spec.md` (update `.rulesync/rules/lib-rulesync.md` glob too).
- **Symbols** `[internal]`:
  - `initAnswers` → `resolveAnswers`, `NativeInit` → `NativeInstall`, `initHarness` / `initHarnessNoMetadata` →
    `installNative` / `installNativeNoMetadata`, `InitProjectOptions` / `initProject` / `runInitProject` →
    `InstallTemplateOptions` / `installTemplate` / `runInstallTemplate`, `InitFlags` → `InstallFlags`,
    `planInit` / `applyInit` → `planInstall` / `applyInstall`, `Initialized` → `InstallResult`, `InitChange` →
    `InstallChange`, `Run` → `InstallRun`, `InitRun` → `InstallRunContext`, `InitPlan` → `InstallPlan`,
    `dispatchInit` → `dispatchInstall`, `initWith` → `runInstall`, `SourceInit` → `SourceInstallInput`,
    `HarnessInit` → `HarnessInstallInput`, `initSources*` → `installSources*`, `buildInitReport` →
    `buildInstallReport`, `initRulesync` → `ensureRulesyncForRun`.
- **Public messages / codes** `[public-contract]`:
  - `src/features/init/init-reconcile.ts:246`: `"init wrote the context"` → `"install wrote the context"`.
  - `src/features/rulesync/rulesync-init-source.ts:53`, `import-collect.ts:13`, `import-run.ts:121`:
    `"then run init again"` → `"then run ownctx install again"`.
  - `src/features/templates/templates-choice.ts:59`: `"ALREADY_INITIALIZED"` → `"TEMPLATES_ALREADY_INSTALLED"`.
  - `src/features/status/status.ts:36`: JSON key `StatusReport.initialized` (and human `"Status: not initialized"`).

### Theme C — Capability / Engine Folder Mismatches & Duplicate Basenames
- `src/features/preview/` (`ownctx render` CLI) vs `src/features/render/` (template rendering engine) `[internal]`:
  rename `src/features/render/` → `src/features/template-render/` (`template-render-*`) and
  `src/features/preview/` → `src/features/render/` (`render-command.ts` / `render-folder.ts`, avoiding basename
  collision with `src/commands/render.ts`).
- `src/engines/harness/harness-engine.ts` (exports `nativeEngine`) `[internal]` →
  `src/engines/native/native-engine.ts` (+ `.test.ts`).
- `src/core/harnesses.generated.ts` (exports only `RULESYNC_TARGETS`) `[internal]` →
  `src/core/rulesync-targets.generated.ts` (update `scripts/rulesync-tables.ts` & `scripts/docs.ts`).
- **Duplicate basenames in `src/`** (violating `ARCHITECTURE.md`) `[internal]`:
  - `src/features/docs/docs.ts` vs `src/commands/docs.ts` → `docs-topics.ts` (and `SCHEMA_TOPICS` → `SCHEMAS`).
  - `src/features/persist/persist.ts` vs `src/commands/persist.ts` → `persist-templates.ts`.
  - `src/features/status/status.ts` vs `src/commands/status.ts` → `status-report.ts`.

### Theme D — Scope-Wrong `*Project*` Naming (Functions/Files Handling Both `project` and `user` Scopes)
- `[internal]`:
  - `src/features/detach/detach-project.ts` (`detachProject`) → `detach-templates.ts` (`detachTemplates`).
  - `src/features/uninstall/uninstall-project.ts` (`uninstallProject`) → `uninstall-templates.ts` (`uninstallTemplates`).
  - `src/features/init/init-reconfigure.ts` (`reconfigureProject`) → `reconfigureTemplate`.
  - `src/features/rulesync/rulesync-init-targets.ts` (`readProjectConfig`) → `readRulesyncConfigs`.
  - `src/features/rulesync/rulesync-reconcile-sources.ts` (`projectTargetsFor`) → `effectiveTargetsFor`.
  - `src/core/entries.ts` (`project`, `projectEntries` → `current`, `currentEntries`), `init-answers.ts`
    (`AnswerContext.project` → `folderName`), `reconcile-plan.ts` (`projectFile` → `currentFile`),
    `rulesync-init-native.ts:43` (`"in project scope"` hardcoded without `scope`).
- `[public-contract]` (user-facing strings / schema descriptions):
  - `src/core/merge.ts:49` `${path} (project)` conflict marker label.
  - `src/core/conflicts.ts:128-144,216`, `src/features/plan/plan.ts:285`, `src/core/schemas/{config,record,variable}-schema.ts`
    hardcoded `"project"` prose for scope-agnostic behavior.

### Theme E — Collisions: `generated` vs `global` vs `user`, `channel` vs `rulesyncInstall`, `local`, `target`, `scope`
- **`generated` / `global` / `user` collision** `[internal]` (disk path `.ownctx/generated.json` stays `[public-contract]`):
  - `src/core/generated.ts`, `generated-clean.ts`, `schemas/generated-schema.ts` collide with `Generated = "ignore" | "commit"`.
  - Rename to `user-outputs.ts` / `user-outputs-clean.ts` / `user-outputs-schema.ts` (or `global-outputs*`) and
    unify `GlobalAction`/`GlobalCleanPlan`/`resolveGlobalOutputPaths`/`isolatedGlobalEnv`/`globalPlan`/`planUserRulesyncGlobalUninstall`
    under one consistent prefix.
  - `src/features/reconcile/reconcile-next.ts:37` `generated()` → `renderNextFiles()`.
  - `src/features/init/init-gitignored.ts:287` `TemplateOwnedPaths.generated` → `rulesyncOutputs`.
  - `src/features/rulesync/rulesync-uninstall.ts:127` `generatedMode` → `generated`.
- **`channel` / `rulesyncInstall` / `flags.rulesync` 3-way split**:
  - `[internal]`: `InitFlags.rulesync`, `ModeFlags.rulesync`, `GitignoredFlagCheck.rulesync` → `rulesyncInstall` (or `channel`);
    `commands/mode.ts:24` `channel` (formatted string) → `channelSuffix`; `templates-policy.ts:169`
    `filterAllowedChannels` → `filterAllowedRulesyncInstall`.
  - `[public-contract]`: `record.json` key `channel` vs CLI `--rulesync-install` vs `managed.json` `rulesyncInstall`;
    `OkDocumentOptions.rulesync` (post-write command strings in `--json`).
- **`target` 6-way overloading**:
  - `[internal]`: `const { root: target } = ...` in 11 `src/commands/*.ts` → keep `root`;
    `VerifiedTarget`/`verifyTargets` → `VerifiedTemplate`/`verifyInstalledBases`;
    `reconcile-target.ts` `Target` → `UpgradeTarget`; `selectUpgradeTargets`/`targets` → `selectTemplatesToUpgrade`/`selectedTemplates`;
    `SHORT_TARGETS` → `SHORT_HARNESSES`; `templates-policy.ts` `localTargets` → `localHarnesses`;
    `templates-list.ts:73,77` `target` → `template`/`root`; `validate-*.ts` `targetPath` → `templateDir`;
    `catalogs-question.ts:41` `installTarget` → `installArg`; `render-template-files.ts` `entryTargetPath` → `entryOutputPath`;
    `persist.ts` internal `target` param → `persistence`.
  - `[public-contract]`: `ownctx persist <target>` → `<persistence>` (`program-config.ts:162`, `docs/reference.md:297`);
    `NO_LOCAL_TARGET` → `NO_LOCAL_HARNESS` (`init-mode.ts:181`); `persist` JSON `report.target`.
- **`local` 4-way overloading**:
  - `[internal]`: `persist.ts` & `reconcile-upgrade-plan.ts` `localTemplates`/`otherLocal`/`collectOtherLocalPaths`
    → `gitignoredTemplates`/`otherGitignored`/`collectOtherGitignoredPaths`.
  - `[public-contract]`: `status.ts:95` `INVALID_LOCAL_CONFIG` → `INVALID_RULESYNC_LOCAL_CONFIG`.
- **`scope` & `mode` overloading** `[internal]`:
  - `src/core/official.ts:6` `OFFICIAL_SCOPE` → `OFFICIAL_NPM_SCOPE`.
  - `src/engines/rulesync/rulesync-start.ts:42,68` `Scope`/`commandScope` → `RunContext`/`commandContext`.
  - `src/features/render/render-variables.ts:234,241` `Scope`/`scopeOf` → `RenderContext`/`renderContextOf`.
  - `src/core/schemas/record-schema.ts:34` `PERSISTENCE_MODES` → `PERSISTENCES`.
  - `reconcile-upgrade-plan.ts:208` `isIgnoreMode` → `usesLocalHarnesses`.

### Theme F — Semantic Inversions, Duplicate/Generic Type Names & Misleading Internal Helpers
- **Semantic inversion**: `src/features/init/init-remove-check.ts:38` `const own = strays(root, sides)` → `strayFiles`.
- **Duplicate/generic exported type names**:
  - `Source` (3×): `TemplateSource`, `ProjectSourceFile`, `CheckSource`.
  - `Found` (2×): `FetchedTemplate`, `FoundTrustItem`.
  - `Conversion` (2×): `rulesync-reconcile-convert.ts` → `ModeConversion` / `ConvertedSides`.
  - `TemplateIssue` vs `ValidateDiagnostic` (duplicated identical shape) → shared `TemplateDiagnostic`.
  - Adjective-only / overly generic types: `Staged` → `StagedConflict`, `Table`/`isTable`/`tableOf` → `JsonRecord`/`isJsonRecord`/`asJsonRecord`,
    `TemplateView` → `TemplateRecordView`, `Retired` → `RetiredTargets`, `Chosen`/`Decided` → `ChosenTemplate`/`DecidedSource`,
    `Listed` → `ListedTemplate`, `Resolved` → `ResolvedTemplate`, `Wanted` → `TemplateRequest`, `Asked` → `TemplateSelection`,
    `Snapshot` → `CatalogSnapshot`, `Report` → `DetectReport`, `Reconciled` → `ApplyReconcileOptions`,
    `Upgrade` → `PlannedUpgrade`, `Need` → `RulesyncResolveOptions`, `Written` → `PlannedSources`, `NpmFailure` → `NpmError`,
    `UntrustedTemplate` → `UntrustedTemplateError`, `CatalogRead`/`CatalogsRead` → `CatalogData`/`CatalogsResult`,
    `Imported`/`Copy`/`Collected`/`Sources`/`SourceInput` → `ImportResult`/`ImportFileSet`/`CollectedImport`/`ImportSources`/`ImportSourceInput`.
- **Misleading / cryptic functions & constants**:
  - `templates-config.ts` `UserSettings`/`userSettings` (loads system + managed + user + env!) → `EffectiveSettings`/`loadSettings`.
  - `templates-npm.ts` `OFFLINE` (does NOT disable network; sets retry/timeout limits) → `OFFICIAL_NPM_LIMITS`.
  - `templates-local.ts` `detectTemplates`/`treeOf` → `scanLocalTemplates`/`gitTreeHash`.
  - `reconcile-review.ts` `checkReviewable` (warns, never throws!) → `warnIfUnreviewable`.
  - `rulesync-init-to-native.ts` `checkDelete` (logs notices, never checks/throws!) → `reportSourceRetention`.
  - `rulesync-plan.ts` `rulesyncTrackedFiles` → `rulesyncFilesToCommit`; `CONFIG_FILE`/`LOCAL_CONFIG` → `LOCAL_CONFIG_FILE`.
  - `init-local.ts` duplicate `LocalFlags.harnesses` + `LocalFlags.harness` → single `harnesses`.
  - `init-gitignored.ts` / `reconcile-upgrade-plan.ts` / `detach` / `uninstall` / `persist-exclude.ts` exclude helper naming symmetry:
    `planGitignoredExcludeFor{Install,Upgrade,Detach,Uninstall,Persist}`.
  - `commands/` handler naming symmetry (`docsCommand`/`renderCommand`/`validateCommand`/`moduleListCommand` vs bare `install`/`detach`/…).
  - `core/process.ts` internal `Output` (shadows `core/output.ts` `Output`) → `ProcessOutput`.
  - `core/schemas/record-schema.ts`: `pin`/`templateSchema` → `pinIdentity`/`templatePinSchema`; reuse `TARGET_SCOPES`/`TargetScope`.
  - `import-reasons.ts:94` `section()` imported cross-feature by `templates-list.ts` → `core/text.ts` `formatSection()`.
  - `core/generated.ts:2`, `core/package-root.ts:1`, `render-template.ts:112,129` stale comments (`.ownctx/base.json`, `templates/`).

### Theme G — `config/`, `scripts/`, `test/helpers/`, `docs/` & `specs/`
- `test/helpers/` stale historical names `[internal]`:
  - `record.ts`: `V3Template`/`V3Recorded`/`v3RecordedIn`/`V3RecordOptions`/`v3RecordWith` → `RecordTemplate`/`RecordedState`/`recordedIn`/`RecordOptions`/`recordWith`.
  - `stop-entries.ts` → `hooks-fixture.ts`.
  - `host-scripts.ts` (`shipped`) → `rendered-fixture.ts` (`renderedFixture`).
  - `older-projects.ts` (`olderProjects`) → `previous-version-projects.ts` (`previousVersionProjects`).
  - `upgrade-older.ts` (solely writes/hashes `.ownctx/bases/<id>.json`!) → `upgrade-base.ts`.
  - `modes-project.ts` (`OVERLAY`, `initialized*`, `INIT_TIMEOUT`) → `installed-project.ts` (`installed*`, `INSTALL_TIMEOUT`).
  - `upgrade-project.ts` (`initializedBy`, `status`) → `installedBy`, `gitStatus`.
  - `upgrade-renders.ts` (`OLDER`, `olderTemplate`) → `PREVIOUS_VERSION`, `createPreviousTemplate`.
  - `integration-setup.ts` → `rulesync-global-setup.ts`; `test-setup.ts` → `worker-setup.ts`.
  - `template.ts` (`templateFixture`) vs `fixture-template.ts` (`FIXTURE_TEMPLATE`) → `temp-template.ts` (`createTempTemplate`).
  - `test/docs.test.ts:10` `"Hybrid C ... v3 state"` → current terminology.
- `config/` & `scripts/` `[internal]`:
  - `config/run.ts`: `leftOutOfChanged` → `deferredFromChanged`; `testLevel`/`level` → `testProject`/`project`.
  - `scripts/context-budget.ts`: `step` → `runCommand`.
  - `scripts/docs-state.ts:55` & `docs/upgrade.md:16`: `"in --scope user scope"` → `"in user scope"`.
- `docs/` & `specs/` `[public-contract]` / `[internal]`:
  - Align `"Rulesync"` vs `` `rulesync` ``, remove `"persistence mode"`, remove `"harness"` vs `"tool"` rule contradiction,
    rename `specs/init-and-modes/` → `specs/install-and-modes/`.
