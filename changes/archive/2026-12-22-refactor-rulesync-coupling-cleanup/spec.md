# rulesync-coupling-cleanup — spec

## Problem

Four internal Rulesync coupling friction points remain in `[package]`: live target probing writes a hardcoded
10-feature list that older Rulesync binaries reject under strict feature validation; `generate --json` plan v4
mismatches surface raw schema field errors instead of naming the wire-contract floor and remediation;
shared-config feature and excluded-basename sets are duplicated across core and engine layers (already drifted
on speculative `"settings"`); and global `rulesync.jsonc` construction and managed-key tracking are duplicated
across three modules (`rulesync-config`, global base regeneration, and uninstall).

## Non-goals

- No `rulesyncVersion >= X` feature matrices or version-gated adapters (preserve the two-contract
  thin-orchestrator boundary).
- No changes to public CLI commands, flags, exit codes, JSON Schemas, or user-facing documentation.
- No changes to `TOOL_HOME_ENV_VARS`, `protectedUserRoots`, or project-scope `rulesync.jsonc` keys.

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Runtime path derivation and generic shared JSON merging | `npx vp test run --project core src/engines/rulesync/rulesync-paths.test.ts src/core/generated.test.ts src/engines/rulesync/rulesync-shared.test.ts` |
| Rulesync JSON plan v4 wire-contract refusal | `npx vp test run --project core src/engines/rulesync/rulesync-paths.test.ts` |
| Canonical global `rulesync.jsonc` construction and managed-key detection | `npx vp test run --project core src/engines/rulesync/rulesync-config.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts src/features/uninstall/uninstall-reverse.test.ts` |

# Delta for init-and-modes

## MODIFIED Requirements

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
  using Rulesync's wildcard feature selection (`features: ["*"]`) rather than a hardcoded feature list,
  applies one consistent set of shared-config features (`hooks`, `mcp`, `permissions`, `models`) and excluded
  metadata basenames (`rulesync.jsonc`, `rulesync.local.jsonc`, `.rulesync-hooks-lock.json`) across shared
  JSON/JSONC merging and dropped global config cleanup (continuing to protect `settings.json`,
  `settings.jsonc`, and `config.toml` by basename in global cleanup), and merges shared JSON/JSONC files by
  declarative `manifest.files[].merge` or feature/generic shape without static all-target path tables.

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
