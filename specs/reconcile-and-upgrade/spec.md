# reconcile-and-upgrade

Reconcile template updates, re-runs, module changes, and upgrades against local edits using a stored 3-way
merge base, staged conflict resolution, and a predictable CLI output contract.

## Non-goals

- Embedding Git conflict markers directly into live context files (which breaks tool parsers and Rulesync).
- Silently overwriting user edits or discarding unresolved staged conflicts without `--force`.

## Requirements

### Requirement: Stored base 3-way merge and entry-level config merging

The system SHALL reconcile every writing command (including `ownctx upgrade [template...]`, defaulting to
all installed templates when omitted and executing per-template atomically with per-template status reporting
on partial failure) against each template's stored post-render base in `.ownctx/bases/<id>.json` (SHA-256
verified by its entry in `record.json` or `record.local.json`), merging text files 3-way and shared
JSON/JSONC files entry by entry while preserving other templates' and users' entries.

#### Scenario: Multi-template upgrade with per-template atomic results

- WHEN a user runs `ownctx upgrade --yes` with 2+ installed templates (or `ownctx upgrade <id> --yes` for a
  single template) where Template A upgrades cleanly and Template B encounters a conflict or fetch error
- THEN pre-existing conflicts are checked once before the batch, Template A's rendered files,
  `.ownctx/bases/<A>.json`, and record entry update atomically, Template B stages its conflict (accumulating
  all batch conflicts into one `.ownctx/conflicts/PROCEDURE.md`) or reports its error without corrupting
  Template A, `--json` emits one unified JSON document with a per-template `results[]` summary, and the
  process exits `1` (or `0` when all selected templates succeed); passing single-template flags (`--to`,
  `--var`) when upgrading 2+ templates refuses with exit `2`.

#### Scenario: Missing or mismatched per-template base

- WHEN `.ownctx/bases/<id>.json` is missing or its canonical hash does not match its record entry
- THEN the system warns on `stderr` and reconciles that template against an empty base so every difference
  stages as a conflict instead of silently overwriting local changes.

#### Scenario: Declarative entry-level JSON merge across multiple templates

- WHEN two installed templates both declare `merge` entries in the same shared JSON/JSONC file alongside
  user entries and comments
- THEN each template merges and upgrades only its own tracked entries against its `.ownctx/bases/<id>.json`,
  and removing/uninstalling one template preserves entries still owned by the other template and by the user.

### Requirement: Conflict staging and pending-conflict guard

The system SHALL stage conflicted merges under `.ownctx/conflicts/files/<path>` alongside
`.ownctx/conflicts/PROCEDURE.md` (with a self-ignoring `.ownctx/conflicts/.gitignore`) while leaving the
project's conflicting live files intact.

#### Scenario: Upgrade produces a merge conflict

- WHEN a template change overlaps a user edit on the same lines
- THEN the system writes all non-conflicting files, stages the conflicted file with markers under
  `.ownctx/conflicts/files/<path>` and a resolution checklist in `.ownctx/conflicts/PROCEDURE.md`, leaves the
  live file untouched, and exits `1` (even if `--force` was passed).

#### Scenario: Subsequent write while conflicts remain

- WHEN a user runs another writing command while files remain under `.ownctx/conflicts/files/`
- THEN the system refuses without writing and exits `1` unless `--force` is passed (which warns and clears
  stale staged conflicts).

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
