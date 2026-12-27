# install-and-modes

Install and manage one or more owned agent context templates in committed or personal gitignored persistence
across `rulesync` and `native` modes, switch modes or persistence, inspect status, and detach cleanly.

## Non-goals

- Running on Node versions older than `24.15.0` (startup exits `1` with a version message).
- Acting as a policy scanner or blocking teams on local repository state that can safely warn.
- Implementing an internal multi-harness compiler (cross-format conversion delegates to installed `rulesync`).

## Requirements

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

### Requirement: Standalone native harness rendering without Rulesync

The system SHALL render any template whose `manifest.format` is a non-`rulesync` lowercase harness
identifier directly at target-root paths in pure Liquid without per-harness adapters, path allowlists, or
vendor content checks, and without detecting, prompting for, running, or recording Rulesync when targeting
its own harness.

#### Scenario: Native harness template on its own harness

- WHEN a user installs a native harness-format template without opting into `--mode rulesync`,
  `--rulesync-install`, `--generated`, or another `--harness`
- THEN the system skips Harnesses, Mode, and Rulesync prompts and Rulesync execution, renders every declared
  file directly in pure Liquid, and records the template entry with `mode: "native"`,
  `harnesses: [manifest.format]`, and no `rulesync` field.

#### Scenario: Cross-format conversion from a native template

- WHEN a user installs or switches mode on a native harness-format template while opting into
  `--mode rulesync` or another `--harness`
- THEN if `manifest.format` is a known Rulesync target, the system converts rendered files via
  `rulesync import --targets <format>` and warns once on `stderr`; if unlisted, the system uses
  `--from <target>` when passed, prompts interactively on a TTY, or refuses off a TTY naming
  `--from <target>`, persisting `importTarget` on that template's record entry so subsequent `upgrade` and
  `module` calls work without re-prompting.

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

### Requirement: Harness-neutral multi-developer repositories via `rulesync.local.jsonc`

The system SHALL keep `rulesync` + `ignore` repositories free of committed vendor harness lists: first-time
`ownctx install` without `--harness` defaults to detected short-list harnesses or `["agentsmd"]`,
`rulesync.jsonc` omits `targets`, per-developer targets live in gitignored `rulesync.local.jsonc` with
`gitignoreDestination: "gitexclude"`, dedicated `ownctx local [harnesses...]` configures or switches local
harnesses without modifying committed files or `.gitignore`, and dedicated `ownctx reconfigure [template]`
re-runs interactive TTY answers for an installed template.

#### Scenario: Neutral default harness selection without vendor bias

- WHEN a user runs first-time `ownctx install` without `--harness` in a directory with detected short-list
  tools or in a clean directory
- THEN the system defaults strictly to detected tools or `["agentsmd"]`, never injecting `claudecode`
  automatically.

#### Scenario: Harness-neutral repository and `ownctx local` configuration

- WHEN a contributor clones a `rulesync` + `ignore` repository and runs `ownctx local cursor --yes` (or
  interactively on a TTY)
- THEN the system leaves `.ownctx/record.json`, `.ownctx/bases/`, `.rulesync/`, `rulesync.jsonc`, and
  tracked `.gitignore` byte-for-byte untouched, writes `rulesync.local.jsonc` with
  `gitignoreDestination: "gitexclude"`, updates `$GIT_COMMON_DIR/info/exclude`, cleans unmodified copies of
  switched-away local harnesses, and generates only the active local harness(es); running `ownctx local`
  without a `rulesync` + `ignore` installation or in user scope refuses cleanly without writing.

#### Scenario: Interactive project reconfiguration via `ownctx reconfigure`

- WHEN a user runs `ownctx reconfigure [template]` on a TTY inside an initialized project or user scope
- THEN the system re-prompts pre-filled template answers (modules, variables, and applicable harnesses;
  picking the template interactively if 2+ are installed and omitted) and reconciles via stored-base 3-way
  merge; running `ownctx reconfigure` non-interactively or without installed templates refuses cleanly.

#### Scenario: Contributor on a different harness runs upgrade or module changes

- WHEN a contributor using `rulesync.local.jsonc` runs `ownctx upgrade` or `ownctx module add|remove`
- THEN `.rulesync/` and `.ownctx/bases/<id>.json` reconcile deterministically from committed state while
  keeping `rulesync.local.jsonc` synchronized with updated features and preserving tracked `.gitignore`.

### Requirement: Personal gitignored mode, coexistence, persistence switching, and zero-metadata one-shot

The system SHALL support personal gitignored installations via `--gitignored` storing state in
`.ownctx/record.local.json` (coexisting alongside committed `.ownctx/record.json` without touching it,
refusing duplicate template IDs across the two record files, refusing `--gitignored` + `--generated commit`
or `--gitignored` + `--rulesync-install repo` with exit `2`, defaulting `rulesync`-format templates
installed with `--gitignored` into single-harness `mode: "native"` whenever a committed `rulesync.jsonc`
already exists — resolving the target harness from `--harness`, else the sole harness in
`rulesync.local.jsonc` / detected / `agentsmd`, prompting on a TTY or refusing off a TTY naming
`--harness <id>` when 2+ local/detected harnesses exist — and refusing explicit
`--gitignored --mode rulesync`, `ownctx mode rulesync <gitignored-template>`, or
`ownctx persist gitignored <committed-rulesync-template>` whenever a committed `rulesync.jsonc` or another
committed `rulesync` template remains so committed `.rulesync/` and `rulesync.jsonc` stay untouched in both
`ignore` and `commit` repos), fencing `.ownctx/record.local.json`, per-template bases/setup, and
gitignored rendered files inside `$GIT_COMMON_DIR/info/exclude` under a dedicated `# Generated by ownctx`
block via external-to-`Tree` planned operations (working in both main checkouts and linked Git worktrees,
preserving tracked `.gitignore` byte-for-byte, never editing `package.json`, reusing an already-installed
repo-local `rulesync` binary read-only while restricting new installs to `global`, disabling
`git rm --cached`, and refusing collisions with already-tracked Git files unless `--force` is passed),
support zero-metadata one-shot installs via `--no-metadata`, support promoting or demoting persistence via
`ownctx persist <committed|gitignored> [template...]` (with committed `record.json` governing shared
directory-level `channel`/`generated`/`rulesync` settings when both files exist), and explicitly refuse
split mode (committed renders with gitignored `.ownctx/record.json`).

#### Scenario: Personal gitignored install in a non-ownctx repo

- WHEN a user runs `ownctx install <template> --gitignored --yes` at the root of a Git repository without
  committed `ownctx` files
- THEN the system writes `.ownctx/record.local.json`, `.ownctx/bases/<id>.json`, and rendered files locally,
  fences them inside `$GIT_COMMON_DIR/info/exclude` (previewed on `--dry-run`/`--diff`), leaves tracked
  `.gitignore` and `package.json` untouched (reusing an existing repo-local `rulesync` binary read-only or
  restricting new installs to `global`), emits honest risk warnings on `stderr` and in `--json` `warnings[]`
  (covering `git clean -fdx`, absence in new worktrees, loss of CI/team 3-way merge, and ripgrep/`@`-picker
  visibility), leaves `git status` clean, and exits `0`.

#### Scenario: Gitignored template coexisting with team-committed templates

- WHEN a repository already has a committed template in `.ownctx/record.json` (with committed
  `rulesync.jsonc`) and a developer runs `ownctx install template-author --gitignored --yes`
- THEN the system installs `template-author` in single-harness `mode: "native"` by default (resolving the
  target harness from `--harness`, else the sole harness in `rulesync.local.jsonc` / detected / `agentsmd`,
  prompting on a TTY or refusing off a TTY naming `--harness <id>` when 2+ local/detected harnesses exist),
  records it in `.ownctx/record.local.json`, writes its base under `.ownctx/bases/template-author.json`,
  fences only `template-author`'s metadata and rendered files in `$GIT_COMMON_DIR/info/exclude`, refuses
  installing an ID already present in `.ownctx/record.json` (directing to `ownctx persist`), refuses
  explicit `--gitignored --mode rulesync`, `ownctx mode rulesync template-author`, or
  `ownctx persist gitignored` on a subset of committed `rulesync` templates while committed `rulesync.jsonc`
  remains, and leaves `.ownctx/record.json`, `.rulesync/`, `rulesync.jsonc`, tracked `.gitignore`, and
  `git status` completely clean.

#### Scenario: Tracked upstream file collision refusal and `--force` override

- WHEN a `--gitignored` install targets a path already tracked in Git (e.g. `AGENTS.md` or
  `.claude/settings.json`)
- THEN the system refuses without writing and exits `1` (never running `git rm --cached`); passing `--force`
  emits an explicit warning that `git status` will be dirtied and proceeds without running `git rm --cached`.

#### Scenario: Linked worktree `$GIT_COMMON_DIR/info/exclude` fencing

- WHEN `ownctx` reads, writes, or removes fenced ignore blocks inside a linked Git worktree where
  `git rev-parse --git-path info/exclude` resolves outside the worktree path
- THEN the system resolves and updates the shared `$GIT_COMMON_DIR/info/exclude` file cleanly instead of
  skipping it.

#### Scenario: Refusing `--gitignored` outside Git root and split mode

- WHEN a user runs `--gitignored` outside a Git repository or inside a Git subdirectory, OR passes
  `--gitignored` together with `--generated commit` or `--rulesync-install repo`, OR runs a committed
  install when `.ownctx/record.json` is ignored by Git (split mode)
- THEN `--gitignored` + `--generated commit` or `--rulesync-install repo` refuses with exit `2`, and
  `--gitignored` outside a Git root or split mode refuses without writing, explains why, and points to
  supported alternatives (`--no-metadata`, repo root, committed `.ownctx/`, or `ownctx detach`), exiting `1`.

#### Scenario: Zero-metadata one-shot install via `--no-metadata`

- WHEN a user runs `ownctx install <template> --no-metadata --yes` (optionally with `--gitignored` at a Git
  repo root to fence rendered outputs in `$GIT_COMMON_DIR/info/exclude`)
- THEN the system renders and writes the template files directly with zero `.ownctx/` metadata files created,
  emits an honest warning that `upgrade`, `uninstall`, `module`, `mode`, `reconfigure`, and `status` tracking
  are unavailable, and exits `0`.

#### Scenario: Promote or demote persistence via `ownctx persist`

- WHEN a user runs `ownctx persist committed [template...]` on gitignored template(s) (or
  `ownctx persist gitignored [template...]` on committed template(s)) with `--yes`
- THEN the system moves each selected template entry between `.ownctx/record.local.json` and
  `.ownctx/record.json`, removes or adds its paths in the `# Generated by ownctx` block in
  `$GIT_COMMON_DIR/info/exclude`, deletes whichever record file becomes empty, prints explicit next-step
  `git add` or `git rm --cached` commands without executing destructive Git mutations, and exits `0`.

### Requirement: Multi-template composition and mixed rulesync/native orchestration

The system SHALL allow installing multiple templates in the same target directory across `rulesync` and
`native` formats, sharing one `.rulesync/` directory and combined `rulesync.jsonc` features across `rulesync`
templates, enforcing strict path ownership on non-merged files across both direct base paths and runtime
`rulesync generate --dry-run --json` output paths, and orchestrating shared JSON/JSONC files after
`rulesync generate` on every `rulesync`-triggering command (`install`, `upgrade`, `module`, `mode`, `local`,
`reconfigure`) so `rulesync generate` never clobbers native template entries.

#### Scenario: Mixed rulesync and native templates with shared JSON preservation

- WHEN a target directory installs a `rulesync`-format template and a `native`-format template that both
  contribute entries to a shared JSON/JSONC file (such as `.claude/settings.json` or `.mcp.json`) and runs
  any `rulesync`-triggering command (`install`, `upgrade`, `module`, `mode`, `local`, `reconfigure`)
- THEN the system runs `rulesync generate` and reconciles/preserves all installed native templates' tracked
  entries in the shared JSON/JSONC file without losing either template's entries or user entries.

#### Scenario: Non-merged file collision between two templates

- WHEN installing Template B produces a non-merged file path already owned by installed Template A (whether
  as a direct `native`/`.rulesync/` base path or as a runtime `rulesync generate --dry-run --json` output
  path)
- THEN the system refuses without writing, names the owning template (`Template A`) and colliding path, and
  exits `1` unless `--force` is passed to transfer ownership.

### Requirement: Read-only status and integrity inspection

The system SHALL provide `ownctx status` (supporting `--scope <project|user>` / `-u` and `--json`) to
display all installed templates (both committed and personal gitignored), their pins, formats, modes,
persistence, active modules, local harnesses, pending conflicts, active gitignored risk warnings, active
managed configuration status and unknown-key warnings, non-destructive retroactive policy drift diagnostics
(`POLICY_DRIFT` warnings for installed templates violating live `managed.json` `policy`), and integrity
checks (base hash verification, Rulesync availability, exclude-block consistency, split-mode detection).

#### Scenario: Read-only `ownctx status` with integrity checks

- WHEN a user runs `ownctx status` (optionally with `--scope user` or `--json`) in a directory with
  installed templates (or an uninitialized directory)
- THEN the system writes nothing to disk, reports every installed committed and gitignored template with its
  metadata and integrity diagnostics (including missing/mismatched `.ownctx/bases/<id>.json`, pending
  conflicts, or missing Rulesync), and exits `0` (or `1` when integrity errors are detected).

#### Scenario: Retroactive managed policy compliance diagnostics in `ownctx status`

- WHEN `managed.json` is present and an already-installed template (or local harness/mode/persistence/scope)
  violates live `managed.json` `policy`
- THEN `ownctx status` (human and `--json`) reports the active managed configuration and any unknown-key
  warnings, emits non-destructive `POLICY_DRIFT` warning diagnostics naming each offending template and
  policy rule without modifying disk, and exits `0` when no integrity errors exist.

### Requirement: Detach templates without deleting rendered context

The system SHALL provide `ownctx detach [template...]` (supporting `--all`, `--scope/-u`, `-y/--yes`,
`--no-input`, `-n/--dry-run`, `--diff`, `--json`, `--force`) to remove `ownctx` tracking metadata for one,
several, or all installed templates while preserving all rendered context files and `.ownctx/templates/`.

#### Scenario: Detach one or all templates via `ownctx detach`

- WHEN a user runs `ownctx detach <template> --yes` (or `ownctx detach --all --yes`, or `ownctx detach --yes`
  when only 1 template is installed)
- THEN the system removes the template entry from `record.json` or `record.local.json`, deletes its
  `.ownctx/bases/<id>.json`, `.ownctx/setup/<id>/`, and its `# Generated by ownctx` exclude entries (removing
  `.ownctx/generated.json` entries and empty `.ownctx/` when no templates remain), preserves all rendered
  context files and `.ownctx/templates/`, refuses pending conflicts unless `--force` is passed, and exits `0`
  (while `--dry-run` / `--diff` preview without deleting).
