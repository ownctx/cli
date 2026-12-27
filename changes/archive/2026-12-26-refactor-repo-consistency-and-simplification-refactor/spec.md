# repo-consistency-and-simplification-refactor — spec

## Problem

Over successive feature waves in `ownctx/cli`, divergences, ad-hoc workarounds, and semantic nomenclature
drift accumulated across `[package]` (`src/`) and `[repository]` (`scripts/`, `config/`, `test/`,
`.github/workflows/`, `docs/`, `specs/`, `.rulesync/rules/`): user-scope tool-home resolution and global
dry-run isolation lag behind Rulesync 56.0.0 (`HOME_DIR`, `omp` profile/config variables, per-variable tilde
expansion, `KIRO_HOME` validation, unisolated global target probes, `.yml`/`.yaml` config classification,
and missing `"hooks"` in global base regeneration); `$GIT_COMMON_DIR/info/exclude`, directory-record
construction, catalog default matching, and `uninstall`'s plan execution are duplicated across features;
dead pre-harness-neutral code (`GITEXCLUDE_TARGETS`/`excluded`, `removeOwnctxTraces`, `reconcile-base.ts`)
and obsolete internal nomenclature (`Arch 2B`, `format-3`, `ProjectRecord`) remain scattered across the
codebase; `docs/reference.md` documents a nonexistent required `version: 1` field on `.ownctx/generated.json`
because `scripts/docs-state.ts` hand-codes that table instead of deriving it from a schema; and a
full-codebase nomenclature audit uncovered systemic domain mismatches — `tool` used for harnesses (with
`.rulesync/rules/docs.md` contradicting `CONTRIBUTING.md`), historical `init` folder/file/error names after
`install` became primary, swapped `features/preview/` vs `features/render/` and `engines/harness/` folder
names, four duplicate basenames in `src/` (`docs.ts`, `persist.ts`, `status.ts`, `validate.ts`), `*Project*`
names on scope-agnostic code, `generated`/`global`/`user`, `target`, `local`, and `scope` collisions,
misleading internal symbols/test helpers (`const own = strays`, `UserSettings`, `OFFLINE`, `V3*`,
`older-projects.ts`, `stop-entries.ts`), and 4 glossary-violating `--json` error codes plus 3 `--json`
output keys (`rulesync`, `status.initialized`, `persist` `report.target`).

## Non-goals

- Changing user-facing CLI flags, exit codes, Liquid context variables (`ownctx.rulesync.channel`), or
  on-disk `.ownctx/record*.json` (including `channel`) / `.ownctx/bases/<id>.json` /
  `.ownctx/generated.json` JSON formats (existing multi-template and harness-neutral disk contracts stay
  intact).
- Removing `TemplateRecordView` (renamed from `ProjectRecord`) completely across 25+ call sites in favor of
  passing `(InstalledTemplate, AllRecords)` pairs everywhere.
- Re-enabling `npm audit signatures` in `.github/workflows/ci.yml` without first verifying Node 24's bundled
  `npm` on CI (the workflow comment is updated accurately instead).
- Rewriting `scripts/docs-stale.ts` or refactoring `config/lint.ts` overrides beyond path updates (verified
  working as intended).

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Multi-template install and clean-slate metadata layout | `npx vp test run --project commands src/commands/install.test.ts` |
| Runtime path derivation and generic shared JSON merging | `npx vp test run --project core src/engines/rulesync/rulesync-paths.test.ts src/engines/rulesync/rulesync-config.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts` |
| User-scope harness-home resolution, user-scope env isolation, and schema-derived tracker docs | `npx vp test run --project core src/core/harness-homes.test.ts src/core/user-outputs.test.ts src/engines/rulesync/rulesync-paths.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts` and `vp run docs:check` |
| Unified dry-run, `--diff` JSON patches, `--json` arg parsing, and stderr warnings | `npx vp test run --project commands src/commands/program.test.ts src/commands/validate.test.ts src/commands/status.test.ts src/commands/persist.test.ts` |
| Safe-by-default uninstall of one or all templates | `npx vp test run --project core src/features/uninstall/uninstall-templates.test.ts src/features/plan/plan.test.ts` and `npx vp test run --project commands src/commands/uninstall.test.ts` |
| Uninstall with `--discard-edits` or partial template removal | `npx vp test run --project commands src/commands/uninstall.test.ts` |
| Exclude-block and record consistency across lifecycle commands | `npx vp test run --project core src/core/record.test.ts src/core/ignore-block.test.ts src/features/install/install-gitignored.test.ts src/features/persist/persist-templates.test.ts src/features/detach/detach-templates.test.ts` |
| Catalog and template default resolution | `npx vp test run --project core src/features/templates/templates-list.test.ts src/features/catalogs/catalogs.test.ts` |
| Domain-aligned JSON contract, error codes, CLI help, and codebase nomenclature | `npx vp test run --project commands src/commands/install.test.ts src/commands/mode.test.ts src/commands/status.test.ts src/commands/persist.test.ts src/commands/render.test.ts` and read of `CONTRIBUTING.md`, `ARCHITECTURE.md`, `.rulesync/rules/docs.md`, `.rulesync/rules/lib-rulesync.md`, `docs/reference.md`, `.github/workflows/ci.yml`, `specs/install-and-modes/spec.md`, `specs/reconcile-and-upgrade/spec.md`, and `specs/user-configuration/spec.md` |

# Delta for install-and-modes

## MODIFIED Requirements

### Requirement: Initialize project context

The system SHALL install one or more templates via `ownctx install [template...]` (with `init` as an alias),
supporting `--scope <project|user>` (and `-u, --user`), storing multi-template state in
`.ownctx/record.json` (committed) and/or `.ownctx/record.local.json` (gitignored), storing each template's
post-render merge base in `.ownctx/bases/<id>.json` (SHA-256 verified by its record entry), writing setup
prompts under `.ownctx/setup/<id>/setup.md` and `.ownctx/setup/<id>/<module>.md`, refusing duplicate
installation of an already-installed template ID (across either `record.json` or `record.local.json`) unless
`--force` is passed (and directing cross-persistence moves to `ownctx persist`), refusing bare
`ownctx install` / `ownctx init` (with no template argument) on an already-initialized directory while
pointing to `ownctx local`, `ownctx install <template>`, and `ownctx reconfigure`, refusing single-template
flags (`--to`, `--var`, `--modules`, `--from`) with exit `2` when targeting 2+ templates in one variadic
invocation, and previewing changes before writing unless `-y, --yes` is passed.

#### Scenario: Multi-template install and clean-slate metadata layout

- WHEN a user runs `ownctx install <template-a>` followed by `ownctx install <template-b>` with `--yes` (or
  confirms the interactive preview)
- THEN the system renders each template with its answers, stores both template entries under `templates` in
  `.ownctx/record.json`, writes `.ownctx/bases/<id>.json` per template, writes optional
  setup prompts under `.ownctx/setup/<id>/setup.md` and `.ownctx/setup/<id>/<module>.md` without recreating
  prompts for already-enabled templates or modules on re-install, emits one unified JSON document
  (`results[]`) for variadic multi-template installs, and exits `0`; re-installing an already-installed
  template ID refuses without writing unless `--force` is passed, bare `ownctx install`/`init` on an
  already-initialized directory refuses cleanly naming `ownctx local`, `ownctx install <template>`, and
  `ownctx reconfigure`, and passing single-template flags (`--to`, `--var`, `--modules`, `--from`) with 2+
  templates refuses with exit `2`.

#### Scenario: Non-interactive call with missing-flag guidance

- WHEN a user runs a writing command off a TTY, with `--no-input`, with `CI=true`, or with `--json` without
  `--yes`, `--dry-run`, or `--diff` (or missing required non-interactive flags)
- THEN the system refuses without prompting or writing, names the exact missing flags in the error message,
  and exits `2`.

### Requirement: Rulesync mode and mode switching

The system SHALL support `rulesync` mode (keeping `.rulesync/` sources with `--rulesync-install repo|global`
and `--generated ignore|commit`) and `native` mode, allow switching via `ownctx mode <rulesync|native> [template]`
using Rulesync's runtime `generate`/`import` plans and `ownctx`'s 3-way merge, accept canonical `--harness <ids>`
without any `rulesync:` prefix (passing unknown IDs through to Rulesync), accept any installed Rulesync
version (warning on `stderr` when outside `manifest.rulesync`), enforce the Rulesync JSON plan v4
wire-contract floor with an actionable error on mismatch, and default Rulesync installation to
`--rulesync-version <spec>`, `manifest.rulesync`, or `latest`.

#### Scenario: Switch mode and prune retired Rulesync sources

- WHEN a user runs `ownctx mode <rulesync|native> [template]` (with optional `--harness <ids>`)
- THEN the system converts and reconciles that template's files into the target mode via Rulesync runtime
  generation/import and 3-way merge, updates the template's record entry and `.ownctx/bases/<id>.json`;
  switching `rulesync` + `ignore` to `native` resolves the target harness from `rulesync.local.jsonc` or
  `--harness <ids>` and keeps `.rulesync/` / `rulesync.jsonc` / `rulesync.local.jsonc` on `--yes` by default
  (pruning retired Rulesync files only when `--prune` or `--force` is passed AND no other installed
  `rulesync` template remains).

#### Scenario: Runtime path derivation and generic shared JSON merging

- WHEN `ownctx` computes harness layouts, shared JSON/JSONC entry merges, or dropped generated copies in
  `rulesync` or `native` mode (project or global scope)
- THEN the system derives output paths from the installed Rulesync binary's `generate --dry-run --json` plan
  using Rulesync's wildcard feature selection (`features: ["*"]`) in an isolated environment when probing
  global scope (so ambient home or tool-home variables never perturb cached target paths), classifies
  `.json`, `.jsonc`, `.toml`, `.yml`, and `.yaml` outputs consistently as config files rather than root rule
  files, includes `"hooks"` consistently alongside core and shipped features during project copy reconciliation,
  native generation, and global base regeneration, applies one consistent set of shared-config features
  (`hooks`, `mcp`, `permissions`, `models`), excluded metadata basenames (`rulesync.jsonc`,
  `rulesync.local.jsonc`, `.rulesync-hooks-lock.json`), and shared config basenames across shared JSON/JSONC
  merging and dropped global config cleanup, and merges shared JSON/JSONC files by declarative
  `manifest.files[].merge` or feature/generic shape without static all-target path tables or per-target
  `gitexclude` special-casing in `rulesync.jsonc`.

#### Scenario: Rulesync JSON plan v4 wire-contract refusal

- WHEN `rulesync generate --json` or `rulesync generate --dry-run --json` prints a JSON document whose
  `data.plan` is missing or whose `data.plan.version` is not `4` (older `< v4` or newer `v5+`)
- THEN `ownctx` refuses strictly with an actionable error naming the required Rulesync JSON plan v4 wire
  contract, the received version (or missing plan), and remediation to install a compatible `rulesync` or
  upgrade `ownctx`, while malformed `plan.version === 4` payloads continue to report schema shape issues.

#### Scenario: Canonical global `rulesync.jsonc` construction and managed-key detection

- WHEN `ownctx` writes a user-scope global `rulesync.jsonc`, regenerates a previous global base in a scratch
  folder, or checks whether `rulesync.jsonc` holds only `ownctx`-managed keys on uninstall
- THEN both global config writes emit the same canonical configuration (`$schema`, `targets`, `features`,
  `global: true`, `delete: false`, `preserveUnmanagedRuleContent: true`, `preserveUnownedHooks: true`,
  `preserveUnownedSkills: true`, `preserveUnownedMcpServers: true`, preserving any user keys and explicit
  overrides on existing files) and uninstall recognizes the canonical `ownctx`-managed key set covering both
  global and project configs (those global keys plus `deriveSubprojectPathFromGlobs`).

#### Scenario: Canonical harness IDs without rulesync prefix

- WHEN a user runs `ownctx install --harness claudecode,cursor,future-tool --yes` on a `rulesync`-format
  template
- THEN the CLI accepts canonical target IDs directly without any `rulesync:` prefix, does not reject
  `future-tool` at flag-parse time, and delegates final target validation to Rulesync at runtime.

#### Scenario: Version-decoupled Rulesync resolution and install spec

- WHEN a `rulesync`-format template runs with a Rulesync version outside `manifest.rulesync` or with no
  Rulesync installed
- THEN an out-of-range version emits a non-blocking warning on `stderr` and proceeds, and missing Rulesync
  offers installation using `--rulesync-version <spec>` > `manifest.rulesync` > `latest`.

### Requirement: User-scope and non-repo directory targeting

The system SHALL support managing multiple user-scoped templates (including mixed `rulesync` and `native`
templates) via `--scope user` / `-u` / `--user` across all commands (including `templates`, `status`, and
`render`), bypassing project-local CLI deferral whenever `--scope user`, `-u`, or `--user` is passed,
resolving the user-scope directory (`OWNCTX_USER_DIR` > user `config.json` `userDir` > `managed.json`
`defaults.userDir` > system `config.json` `userDir` > `<userConfigDir>/user`), enforcing `managed.json`
`policy.allowedScopes` against the effective target scope on write-creation/mutation commands (while
exempting remediation commands `uninstall`/`detach` and read-only commands), honoring Rulesync's user-scope
home (`HOME_DIR` before OS home) and tool-home environment variables (including `omp` profile/config overrides,
per-variable tilde expansion, and `KIRO_HOME` absolute-path filtering) consistently across path resolution,
isolated dry-runs, and protected-root cleanup, storing per-template ownership in `.ownctx/generated.json`
(`{ files: { <path>: { sha256, feature, templates: string[] } } }`, documented directly from its schema) so
removing or upgrading one template cleans only global outputs no longer owned by any remaining template, and
operating cleanly in non-Git parent directories.

#### Scenario: User-scope multi-template in rulesync global and native modes

- WHEN a user installs a `rulesync` template and a `native` template with `--scope user --yes` (or `-u -y`)
- THEN the CLI bypasses project-local `ownctx` deferral, stores both templates under the resolved user-scope
  directory (`OWNCTX_USER_DIR` > user `config.json` `userDir` > `managed.json` `defaults.userDir` > system
  `config.json` `userDir` > `<userConfigDir>/user`) with `scope: "user"`, records per-template ownership in
  `.ownctx/generated.json` for `rulesync --global` copies, and never invokes `rulesync --delete` or
  `rulesync gitignore`.

#### Scenario: User-scope harness-home resolution, user-scope env isolation, and schema-derived tracker docs

- WHEN user-scope tracking, isolated dry-run planning, or user-scope cleanup runs with `HOME_DIR`, `omp`
  overrides (`OMP_PROFILE`, `PI_PROFILE`, `PI_CODING_AGENT_DIR` with its `PI_PROFILE`-derived guard,
  `PI_CONFIG_DIR`), tilde-prefixed `DEEPAGENTS_HOME` / `DSH_HOME` / `KIMCHI_CODING_AGENT_DIR`,
  non-tilde-expanding variables (`CLAUDE_CONFIG_DIR`, `FREEHAND_HOME`, `HERMES_HOME`, `KIMI_CODE_HOME`,
  `PI_CODING_AGENT_DIR`), or a relative `KIRO_HOME`
- THEN effective home resolution honors `HOME_DIR` before OS home, tilde expansion applies only to the
  variables Rulesync expands (`DEEPAGENTS_HOME`, `DSH_HOME`, `KIMCHI_CODING_AGENT_DIR`), relative `KIRO_HOME`
  values are ignored, `omp` resolves its relocated agent directory using Rulesync's profile/config precedence
  (and skips `PI_PROFILE`-derived `PI_CODING_AGENT_DIR` and the default `~/.omp/agent`), isolated global
  dry-runs clear `HOME_DIR` and all harness-home / companion variables so ambient host state never leaks, and
  `docs/reference.md` derives its `.ownctx/generated.json` field table from the runtime schema (`files`
  without any nonexistent `version` field).

#### Scenario: Non-Git parent directory initialization

- WHEN a user initializes a template in a directory outside any Git repository
- THEN the system completes cleanly without invoking `git` or requiring `.git/info/exclude`, skipping
  Git-only warnings and exclude edits.

# Delta for reconcile-and-upgrade

## MODIFIED Requirements

### Requirement: Dry-run preview, JSON output, and exit code contract

The system SHALL provide a consistent CLI contract across all commands: `-n, --dry-run`, `--diff` (implying
`--dry-run` and including structured `diffs: [{ path, patch }]` in `--json`), `-y, --yes` / `--no-input` /
`CI=true`, `--json` emitting one uniform envelope on `stdout` across every command (including `render`,
`detach`, `uninstall`, `status`, `validate`, `docs`, no-ops, and errors) with domain-aligned field and error
names (`postWriteCommands` for planned post-write CLI commands, `status` `report.installed`, `persist`
`report.persistence` and CLI argument `<persistence>`, and error codes `SEVERAL_HARNESSES`,
`NO_LOCAL_HARNESS`, `TEMPLATES_ALREADY_INSTALLED`, and `INVALID_RULESYNC_LOCAL_CONFIG`), without treating
`--json` after `--` as a CLI output flag, human warnings on `stderr`, scope-agnostic conflict markers
(`<path> (on disk)`) and messages referencing `ownctx install`, and deterministic exit codes (`0` success,
`1` refusal/conflict/validation failure, `2` invalid usage, `130` cancel).

#### Scenario: Unified dry-run, `--diff` JSON patches, `--json` arg parsing, and stderr warnings

- WHEN a user runs a writing command with `--diff --json`, runs `ownctx validate --json` on an invalid
  template, passes `--json` only after `--`, or encounters a warning on human output
- THEN `--diff` implies `--dry-run` without writing to disk, `--json` emits the uniform envelope including
  `postWriteCommands` and `diffs: [{ path, patch }]` on `stdout` (and `ok: false` with exit `1` for invalid
  `validate` reports), `--json` after `--` does not enable JSON mode, and human warnings are emitted on
  `stderr` so `stdout` stays clean.

#### Scenario: Domain-aligned JSON contract, error codes, CLI help, and codebase nomenclature

- WHEN a user runs `ownctx status --json`, `ownctx persist <persistence> --json`, bare `ownctx install` on an
  already-installed directory, `ownctx mode native` with multiple harnesses or no local harness, or inspects
  `ownctx persist --help` and staged conflict markers
- THEN `status --json` reports `report.installed`, `persist --json` reports `report.persistence`, every
  `--json` envelope uses `postWriteCommands`, bare `ownctx install` refuses with
  `TEMPLATES_ALREADY_INSTALLED`, `mode native` refuses with `SEVERAL_HARNESSES` or `NO_LOCAL_HARNESS`,
  malformed `rulesync.local.jsonc` reports `INVALID_RULESYNC_LOCAL_CONFIG`, `persist --help` documents
  `<persistence>`, staged conflict markers label local edits `<path> (on disk)`, and codebase folders,
  unique `src/` basenames, domain symbols, rules, docs, and `specs/install-and-modes/spec.md` follow the
  strict domain glossary (`tool` for CLI programs only, `harness` / `target` in code, `"AI coding agent"` in
  user prose, `install` as primary command, and `user-outputs` for `.ownctx/generated.json` internals).

### Requirement: Full template uninstallation with reverse merge and conflict staging

The system SHALL provide `ownctx uninstall [template...]` (supporting `--all`, `--scope/-u`, `-y/--yes`,
`--no-input`, `-n/--dry-run`, `--diff`, `--json`, `--force`, `--discard-edits`) through the shared plan
preview, dry-run/diff, and flush pipeline to remove one, several, or all installed templates cleanly:
preserving user-owned and remaining-template-owned entries in shared JSON/JSONC and fenced files (never
deleting shared user-scope config files or pruning `$HOME` / shared user-scope harness roots such as
`$CLAUDE_CONFIG_DIR`, `~/.claude`, `~/.codex`, `~/.gemini`, `~/.agents`, `~/.config`), refusing without
deleting project files when a template's `.ownctx/bases/<id>.json` is missing or hash-mismatched (`--force`
removes only that template's `.ownctx/` metadata with a warning), **preserving user-modified template files
by default on `--yes`** (staging them under `.ownctx/conflicts/` with a single batch uninstall `PROCEDURE.md`
and exiting `1`) unless `--discard-edits` or `--force` is passed (and prompting interactively on a TTY to
keep vs discard vs cancel), tearing down `rulesync.jsonc`, `rulesync.local.jsonc`, and Rulesync ignore blocks
only when the last `rulesync` template is removed — and when 1+ other `rulesync` templates remain, keeping
shared `<!-- Generated by Rulesync -->` fences and remaining-template copies intact, recomputing
`rulesync.jsonc`/`rulesync.local.jsonc` `features` from the remaining `rulesync` templates, and running
post-write Rulesync synchronization (`rulesync generate`, `rulesync gitignore` in `ignore` mode, native
shared-JSON preservation, and user-scope `generated.json` ownership sync) — and removing only the uninstalled
template's entries from `$GIT_COMMON_DIR/info/exclude`.

#### Scenario: Safe-by-default uninstall of one or all templates

- WHEN a user runs `ownctx uninstall <template> --yes` (or `ownctx uninstall --all --yes`) where one
  template-owned file has local edits
- THEN unmodified template files and unmodified generated copies not owned by any remaining template are
  deleted (preserving shared user-scope config files and never pruning `$HOME` or shared user-scope harness
  roots), shared JSON/JSONC entries not owned by remaining templates are reverse-merged, locally modified
  template files stay intact on disk and are staged under `.ownctx/conflicts/files/<path>` with an uninstall
  `PROCEDURE.md`, if another `rulesync` template remains installed its shared `<!-- Generated by Rulesync -->`
  fences and copies stay intact while `rulesync.jsonc`/`rulesync.local.jsonc` `features` are recomputed and
  regenerated cleanly via post-write Rulesync synchronization, and the command exits `1` (or `0` when no
  template files were locally modified); if `.ownctx/bases/<id>.json` is missing or hash-mismatched,
  `ownctx uninstall` refuses without deleting project files (`--force` removes only that template's `.ownctx/`
  metadata with a warning).

#### Scenario: Uninstall with `--discard-edits` or partial template removal

- WHEN a user runs `ownctx uninstall <template> --yes --discard-edits` on a directory with 2 installed
  templates (or removes the last `rulesync` template)
- THEN locally modified files owned exclusively by `<template>` are deleted after warning on `stderr`,
  remaining templates' files, bases, shared JSON entries, and `.ownctx/record*.json` entries remain intact
  (recomputing `rulesync.jsonc`/`rulesync.local.jsonc` `features` and re-running post-write Rulesync
  synchronization when another `rulesync` template remains, and removing
  `rulesync.jsonc`/`rulesync.local.jsonc`/Rulesync ignore blocks only once no `rulesync` template remains),
  exiting `0`.

# Delta for user-configuration

## MODIFIED Requirements

### Requirement: Layered user, system, and managed configuration resolution

The system SHALL resolve configuration across three optional OS-standard JSON files and environment
variables in lowest-to-highest soft precedence — system `config.json` (`/etc/ownctx/config.json` on Linux,
`/Library/Application Support/ownctx/config.json` on macOS, `%ProgramData%\ownctx\config.json` with
`C:\ProgramData` fallback on Windows) < `managed.json` `defaults` (`/etc/ownctx/managed.json` on Linux,
`/Library/Application Support/ownctx/managed.json` on macOS, `%ProgramFiles%\ownctx\managed.json` with
`C:\Program Files` fallback on Windows) < per-user `config.json` (`$XDG_CONFIG_HOME/ownctx/config.json` or
`~/.config/ownctx/config.json` on Linux, `~/Library/Application Support/ownctx/config.json` on macOS,
`%APPDATA%\ownctx\config.json` on Windows) < environment variables (`OWNCTX_TEMPLATE`, `OWNCTX_CATALOGS`,
`OWNCTX_USER_DIR`, `OWNCTX_OFFICIAL_CATALOG`, `OWNCTX_COMMUNITY_CATALOG`) < CLI flags — with `managed.json`
`policy` always enforced above all layers, ignoring system `config.json` (but never `managed.json`) when
`OWNCTX_NO_SYSTEM_CONFIG=1` is set. Every soft configuration key (`template`, `catalogs`, `officialCatalog`,
`communityCatalog`, `userDir`) SHALL be optional so `catalogs`-only, `template`-only, and combined
configurations all work cleanly. `catalogs` across system `config.json`, `managed.json` `defaults.catalogs`,
and user `config.json` SHALL merge as a deduplicated union (preserving order from system to user);
`OWNCTX_CATALOGS` SHALL replace soft `catalogs`; and `managed.json` `policy.catalogs` SHALL always remain
included on top. User `config.json` SHALL reject unknown keys strictly, whereas system `config.json` and
`managed.json` SHALL warn on `stderr` and ignore unknown keys (at root and inside `defaults`/`policy`) for
forward-compatible MDM rollouts while still refusing invalid types or invalid source syntax on known keys
(`template` validated as a valid template source including `ownctx/<id>`, `catalogs` entries validated as
git sources). Soft `officialCatalog` and `communityCatalog` SHALL each be a boolean defaulting to `true`
where higher soft layers override lower ones (so user `true` or `OWNCTX_{OFFICIAL,COMMUNITY}_CATALOG=true|1|<git-url>`
can re-enable a system `false`, while `false` or `0` disables that role); `managed.json`
`policy.officialCatalog` and `policy.communityCatalog` SHALL each accept `false` only and unconditionally
disable that built-in role over every soft layer, env var, and declared `catalogs` / `policy.catalogs`.
Disabling only `communityCatalog` SHALL fetch `gh:ownctx/catalog` once and expose verified `ownctx/`
official entries only; disabling both SHALL skip fetching `gh:ownctx/catalog` entirely (zero network calls).
The package SHALL ship generated `schemas/config.json` (from the strict user `config.json` schema) and
`schemas/managed.json` from the same validation schemas and document their fields in `docs/reference.md`.

#### Scenario: Layered config OS paths, precedence, and `OWNCTX_NO_SYSTEM_CONFIG`

- WHEN system `config.json`, `managed.json` `defaults`, user `config.json`, and `OWNCTX_*` environment
  variables each define overlapping keys
- THEN the effective settings follow `system config.json < managed.json defaults < user config.json < env < CLI`,
  the OS paths resolve `/etc/ownctx/`, `/Library/Application Support/ownctx/`, `%ProgramData%\ownctx\config.json`
  (fallback `C:\ProgramData`), and `%ProgramFiles%\ownctx\managed.json` (fallback `C:\Program Files`), and
  setting `OWNCTX_NO_SYSTEM_CONFIG=1` skips system `config.json` without bypassing `managed.json`.

#### Scenario: Forward-compatible unknown keys on system/managed config vs strict user config

- WHEN user `config.json` contains an unknown key
- THEN loading settings refuses naming the unknown key; WHEN system `config.json` or `managed.json`
  contains an unknown key at root, under `defaults`, or under `policy`
- THEN loading settings emits a non-blocking warning naming the file and unknown key, ignores the unknown
  key, and continues applying all valid known keys (still refusing invalid values on known keys).

#### Scenario: `catalogs` deduplicated union, `OWNCTX_CATALOGS` override, and `policy.catalogs`

- WHEN system `config.json`, `managed.json` `defaults.catalogs`, and user `config.json` declare catalogs
- THEN the resolved configuration's catalogs contain their deduplicated union; WHEN `OWNCTX_CATALOGS` is
  set, it replaces soft catalogs while preserving any `managed.json` `policy.catalogs` on top.

#### Scenario: `officialCatalog` and `communityCatalog` soft precedence, env overrides, and `policy.*: false`

- WHEN system `config.json` sets `officialCatalog: false` or `communityCatalog: false` and user `config.json`
  sets `true` (or `OWNCTX_{OFFICIAL,COMMUNITY}_CATALOG=true|1|<git-url>`)
- THEN user config or env overrides the soft system default; WHEN only `communityCatalog` is disabled,
  `gh:ownctx/catalog` is fetched once exposing verified `ownctx/` official entries only; WHEN both are
  disabled, `gh:ownctx/catalog` is never fetched (zero network calls); AND WHEN `managed.json` sets
  `policy.officialCatalog: false` or `policy.communityCatalog: false`, no soft layer, env value, or declared
  catalog can re-enable that role (setting `true` is rejected by schema validation).

#### Scenario: `template` source validation on config load and generated `schemas/config.json` + `schemas/managed.json`

- WHEN a config file or `OWNCTX_TEMPLATE` specifies an invalid template source syntax
- THEN loading settings refuses immediately naming the source and valid source forms; AND
  `schemas/config.json` (strict user schema) and `schemas/managed.json` match the CLI's validation schemas
  and are served by `ownctx docs schema config` and `ownctx docs schema managed`.

### Requirement: Flexible managed presets (`defaults`) and enforced constraints (`policy`)

The system SHALL support a unified `managed.json` containing optional `defaults` (overridable presets for
`template`, `catalogs`, `officialCatalog`, `communityCatalog`, `userDir`, `harnesses`, `mode`, `generated`,
`rulesyncInstall`, and `persistence`) and optional `policy` (non-overridable constraints for
`officialCatalog: false`, `communityCatalog: false`, `catalogs`, `allowedSources`, `blockedSources`,
`allowedHarnesses`, `allowedModes`, `allowedGenerated`, `allowedRulesyncInstall`, `allowedPersistence`,
`allowedScopes`, `allowNoMetadata`, and `allowUntrusted`).
Managed `defaults` SHALL supply fallback values when CLI flags (including `--no-gitignored` on `ownctx install`
to override `defaults.persistence: "gitignored"` back to `"committed"`), recorded answers, and user config do
not specify them. Managed `policy` SHALL be re-read live on every command with zero policy caching: it SHALL
narrow interactive pickers to allowed options, auto-select single-element allowed lists without prompting
when applicable, filter disallowed templates from listings, and refuse non-compliant CLI flags, template
installs, upgrades, module changes, renders, local harness switches, mode switches, persistence moves, or
untrusted non-official template writes with exit `1` (`POLICY_VIOLATION`) before writing or fetching.
`policy.allowedSources` SHALL filter template sources only (never excluding catalog repository URLs or
`policy.catalogs`); catalog repository URLs SHALL be filtered only by `policy.blockedSources` (except
`policy.catalogs`, which are always trusted and included). `policy.allowedScopes` SHALL be checked against
the command's effective target scope (including when running inside a persisted user-scope directory without
`--scope user`) on write-creation/mutation commands while exempting remediation commands (`uninstall`,
`detach`) and read-only commands (`status`, `templates`, `module list`) so teams can always remediate
retroactive drift. `policy.allowUntrusted: false` SHALL allow read-only `--dry-run`/`--diff` previews to
display trust items while refusing writes of non-official templates carrying sensitive artifacts (even when
`--trust` is passed or interactively confirmed) across `install`, `upgrade`, `module add|remove`, and
`render`; `allowUntrusted: true` (or omitted) SHALL preserve normal trust review. Source pattern matching for
`blockedSources` (evaluated before `allowedSources`) and `allowedSources` SHALL support keywords
`"official"` (`@ownctx/*` npm packages and canonical `gh:ownctx/*` / `https://github.com/ownctx/*` Git
sources with strict segment boundaries, never matching `ownctx-evil/*`) and `"local"` (any local folder
path); strip `@<range>` and `#<ref>` before matching; canonicalize `gh:<org>/<repo>[/<path>]` ↔ GitHub
HTTPS/SSH URLs; resolve local paths relative to target root with POSIX `/` separators; treat patterns ending
in `/` as segment prefix matches (stripping optional `npm:` prefix for npm scopes) and patterns not ending
in `/` as exact canonical identity matches; and map stored `TemplatePin` records (`npm`, `git`, `local`)
through the same canonical matcher for `upgrade`, `module`, and `status`.

#### Scenario: Managed `defaults` presets overridable by user config, env, and CLI flags (`--no-gitignored`)

- WHEN `managed.json` declares `defaults` (such as `harnesses: ["copilot"]`, `mode: "native"`,
  `generated: "commit"`, `rulesyncInstall: "global"`, `persistence: "gitignored"`, or `template`)
- THEN `ownctx install --yes` uses those presets as fallbacks instead of built-in defaults (`agentsmd`,
  `rulesync`, `ignore`, `committed`), and explicit user `config.json`, `OWNCTX_*` env vars,
  or CLI flags (including `--no-gitignored` to force `"committed"`) override them cleanly when no `policy`
  restricts them.

#### Scenario: Managed `policy` canonical source allowlist/blocklist, choice narrowing/locking, and remediation exemptions

- WHEN `managed.json` declares `policy` constraints (`allowedSources`, `blockedSources`, `allowedHarnesses`,
  `allowedModes`, `allowedGenerated`, `allowedRulesyncInstall`, `allowedPersistence`, `allowedScopes`,
  `allowNoMetadata: false`, `allowUntrusted: false`, `catalogs`, `officialCatalog: false`, or
  `communityCatalog: false`)
- THEN interactive prompts offer only allowed choices (auto-selecting when exactly one option remains),
  `policy.catalogs` remains fetched even when `allowedSources` restricts template sources to npm scopes,
  canonical equivalents (`https://github.com/evil/kit.git` vs `gh:evil/`, `./dir/../evil` vs `./dir/`,
  `https://github.com/acme-evil` vs `https://github.com/acme/`) match strictly without prefix-boundary or
  alias bypasses, the effective target scope catches user-scope directories even without `--scope user`,
  `allowUntrusted: false` lets `--dry-run` preview trust items while refusing writes even with `--trust`,
  every disallowed write/fetch refuses with `POLICY_VIOLATION` and exit `1` before writing, and `uninstall`,
  `detach`, and `status` remain allowed to inspect and remediate existing drift.
