# Command guide

Look up any `ownctx` command by goal, see a concrete example, and check what it writes on disk before running it. For complete flag lists, exit codes, and `--json` payloads, run `ownctx <command> --help` or open the generated [CLI reference](reference.md).

## What do you want to do?

| Goal                                                                | Command                       |
| ------------------------------------------------------------------- | ----------------------------- |
| Add a template to a repository or user config                       | [`install`](#install)         |
| Pull upstream template updates without losing local edits           | [`upgrade`](#upgrade)         |
| Remove a template cleanly while protecting edited files             | [`uninstall`](#uninstall)     |
| Stop tracking with `ownctx` and keep all rendered files             | [`detach`](#detach)           |
| Check installed templates, local agents, conflicts, or integrity    | [`status`](#status)           |
| Browse or search available templates                                | [`templates`](#templates)     |
| Turn an optional template module on or off                          | [`module`](#module)           |
| Switch between standalone `native` and multi-agent `rulesync`       | [`mode`](#mode)               |
| Pick your local AI coding agents in a team `rulesync` repo          | [`local`](#local)             |
| Share a `--gitignored` template with the team (or make it personal) | [`persist`](#persist)         |
| Change answers you gave during `install`                            | [`reconfigure`](#reconfigure) |
| Preview a template into an empty scratch folder                     | [`render`](#render)           |
| Check a template directory before publishing                        | [`validate`](#validate)       |
| Read bundled authoring guides or JSON Schemas offline               | [`docs`](#docs)               |

---

## `install`

Install one or more templates into project or user scope (`init` works as an alias).

**When to use it**: you are setting up a repository or user-level agent config for the first time, adding another template alongside an existing one, or trying a personal template with `--gitignored`.

```sh
npx ownctx install --dry-run
npx ownctx install spec-driven
npx ownctx install template-author --gitignored --yes
npx ownctx install @acme/user-kit --scope user
```

**What it touches on disk**:

- Writes the template's rendered files (and merges declared JSON/JSONC configs entry by entry).
- Writes `.ownctx/record.json` and `.ownctx/bases/<id>.json` for committed installs, or `.ownctx/record.local.json` plus `$GIT_COMMON_DIR/info/exclude` entries for `--gitignored` installs. Passing `--no-metadata` skips `.ownctx/` altogether.
- Leaves existing unrelated files untouched and previews every change before writing.

See [Getting started](getting-started.md), [Modes and Rulesync](modes.md), and the [CLI reference](reference.md#ownctx-install).

## `upgrade`

Merge upstream template updates around your local edits using a 3-way merge.

**When to use it**: a template publishes a newer version and you want its improvements without overwriting your project-specific changes.

```sh
npx ownctx upgrade --diff
npx ownctx upgrade
npx ownctx upgrade spec-driven --to latest
```

**What it touches on disk**:

- Updates template-managed files in place when upstream changes do not overlap your edits, then refreshes `.ownctx/record.json` (or `.ownctx/record.local.json`) and `.ownctx/bases/<id>.json`.
- When lines overlap, leaves your live file untouched, stages the conflicted merge under `.ownctx/conflicts/files/<path>` alongside `.ownctx/conflicts/PROCEDURE.md`, and exits `1`.
- Never overwrites unrelated repository files.

See [Upgrade, uninstall, and detach](upgrade.md) and the [CLI reference](reference.md#ownctx-upgrade).

## `uninstall`

Remove installed templates and reverse-merge shared configuration files.

**When to use it**: you no longer want a template in your repository or user config and want its managed files cleaned up safely.

```sh
npx ownctx uninstall template-author --yes
npx ownctx uninstall --all --dry-run
```

**What it touches on disk**:

- Deletes unmodified template-owned files, removes template-added keys from shared JSON/JSONC files, and updates `.ownctx/` metadata (removing `.ownctx/` when empty).
- Preserves locally modified files by default (staging them safely under `--yes` unless you pass `--discard-edits`) and strips Rulesync-managed fenced blocks while preserving unmanaged user content outside them.

See [Upgrade, uninstall, and detach](upgrade.md#uninstall-templates) and the [CLI reference](reference.md#ownctx-uninstall).

## `detach`

Drop `ownctx` tracking metadata while keeping every rendered file intact.

**When to use it**: you want to own the rendered files directly in Git with zero `ownctx` metadata left behind.

```sh
npx ownctx detach spec-driven --yes
```

```text
Preview (2 delete):
  - delete .ownctx/bases/spec-driven.json
  - delete .ownctx/record.json
Detached spec-driven. Rendered context files were kept.
Detached.
```

**What it touches on disk**:

- Removes the template's entry from `.ownctx/record.json` (or `.ownctx/record.local.json`), its `.ownctx/bases/<id>.json` baseline, and any unused `.ownctx/` directory.
- Leaves every rendered rule, skill, subagent, hook, and config file untouched on disk.

See [Upgrade, uninstall, and detach](upgrade.md#detach-templates) and the [CLI reference](reference.md#ownctx-detach).

## `status`

Inspect installed templates, local AI coding agents, pending conflicts, and baseline integrity.

**When to use it**: you want to verify which templates and versions are installed, check whether any `upgrade` conflicts are pending, or audit policy drift.

```sh
npx ownctx status
```

```text
Target: /path/to/repo (project scope)
Installed templates (2):
  - spec-driven [committed] · git:gh:ownctx/templates/rulesync/spec-driven#main (e0f60be) · format=rulesync · mode=rulesync · harnesses=local · modules=specs, worktree · base=ok
  - template-author [gitignored] · git:gh:ownctx/templates/rulesync/template-author#main (e0f60be) · format=rulesync · mode=rulesync · harnesses=local · modules=none · base=ok
Local harnesses (rulesync.local.jsonc): claudecode, cursor
Rulesync: <version> (repo)
Integrity: ok
```

**What it touches on disk**:

- Read-only; writes nothing to disk.

See [Upgrade, uninstall, and detach](upgrade.md) and the [CLI reference](reference.md#ownctx-status).

## `templates`

List official, catalog, and local templates.

**When to use it**: you want to discover templates before installing, filter by format or category, or refresh cached catalogs.

```sh
npx ownctx templates
npx ownctx templates --format claudecode
npx ownctx templates --refresh
```

**What it touches on disk**:

- Updates the user cache when fetching or refreshing remote catalogs (`--refresh`).
- Writes nothing inside your repository.

See [Getting started](getting-started.md), [Teams and organizations](teams.md), and the [CLI reference](reference.md#ownctx-templates).

## `module`

List, add, or remove optional template modules (`module list`, `module add`, `module remove`).

**When to use it**: an installed template ships opt-in modules (such as `specs`, `hooks`, or `worktree`) and you want to enable or disable one without reinstalling.

```sh
npx ownctx module list
npx ownctx module add worktree --yes
npx ownctx module remove worktree --yes
```

**What it touches on disk**:

- `module list` is read-only.
- `module add` renders the module's files, merges declared configs, and updates `.ownctx/` records and baselines.
- `module remove` deletes unmodified module files, reverses merged keys, and leaves locally modified files intact for review.

See [Optional modules](modules.md) and the [CLI reference](reference.md#ownctx-module).

## `mode`

Switch an installed template between standalone `native` mode and multi-agent `rulesync` mode.

**When to use it**: a solo project grows into a multi-agent team (switching `native` → `rulesync`), or a team standardizes on one AI coding agent and wants to drop Rulesync (`rulesync` → `native`).

```sh
npx ownctx mode rulesync --rulesync-install repo --yes
npx ownctx mode native --harness cursor --prune --yes
```

**What it touches on disk**:

- Re-renders the template in the target mode and updates `.ownctx/` records and baselines.
- In `rulesync` mode, writes shared `.rulesync/` sources and `rulesync.jsonc`; in `native` mode with `--prune`, removes retired `.rulesync/` sources when switching the last `rulesync` template.
- Leaves unrelated repository files untouched.

See [Modes and Rulesync](modes.md) and the [CLI reference](reference.md#ownctx-mode).

## `local`

Configure your local AI coding agents in gitignored `rulesync.local.jsonc` and regenerate local agent files.

**When to use it**: you just cloned a team repository that uses `rulesync`, or you want to add or switch your personal AI coding agents without modifying committed team files.

```sh
npx ownctx local claudecode cursor --yes
```

```text
Preview (1 update):
  ~ update rulesync.local.jsonc
Then runs:
  rulesync generate
Configured local harnesses: claudecode, cursor.
Done.
```

**What it touches on disk**:

- Updates gitignored `rulesync.local.jsonc` (and ensures ignore entries are in place) and runs `rulesync` to generate your selected local agent files.
- Leaves committed `.rulesync/` sources, `rulesync.jsonc`, and `.ownctx/record.json` untouched.

See [Modes and Rulesync](modes.md) and the [CLI reference](reference.md#ownctx-local).

## `persist`

Promote or demote installed templates between `committed` and `gitignored` persistence.

**When to use it**: you tried a template privately with `--gitignored` and now want to commit it for your team (`persist committed`), or you want to move a template back to personal gitignored storage (`persist gitignored`).

```sh
npx ownctx persist committed spec-driven --yes
```

```text
Preview (1 create, 1 delete):
  + create .ownctx/record.json
  - delete .ownctx/record.local.json

Next (run manually — ownctx never executes destructive Git commands):
  git add -- .ownctx/record.json rulesync.jsonc .ownctx/bases/spec-driven.json .rulesync/rules/oc-core.md
Moved spec-driven to committed.
```

**What it touches on disk**:

- Moves the template's metadata between `.ownctx/record.local.json` and `.ownctx/record.json` and adds or removes its private entries in `$GIT_COMMON_DIR/info/exclude`.
- Leaves your rendered template files and local edits untouched.

See [Upgrade, uninstall, and detach](upgrade.md) and the [CLI reference](reference.md#ownctx-persist).

## `reconfigure`

Interactively re-prompt answers for an installed template and re-render with a 3-way merge.

**When to use it**: a project setting you entered during `install` changed (such as a command prefix or workflow option) and you want the template re-rendered without losing manual edits.

```sh
npx ownctx reconfigure spec-driven
```

```text
Preview (3 update):
  ~ update .ownctx/bases/spec-driven.json
  ~ update .ownctx/record.json
  ~ update .rulesync/rules/oc-core.md
Then runs:
  rulesync generate
Done.
```

**What it touches on disk**:

- Re-renders affected files using a 3-way merge against `.ownctx/bases/<id>.json` and updates stored answers in `.ownctx/record.json` (or `.ownctx/record.local.json`).
- Stages any overlapping line conflicts under `.ownctx/conflicts/` without touching live files.

See [Getting started](getting-started.md) and the [CLI reference](reference.md#ownctx-reconfigure).

## `render`

Render a template into an empty directory without creating `.ownctx/` metadata.

**When to use it**: you are authoring or inspecting a template and want to see its exact rendered output in a scratch folder before installing or publishing.

```sh
npx ownctx render ./my-template --out ./preview
npx ownctx render spec-driven --out ./preview --json
```

**What it touches on disk**:

- Creates `--out` (which must be empty or missing) and writes only the rendered template files.
- Creates no `.ownctx/` metadata and touches nothing outside `--out`.

See [Templates and authoring](templates/README.md) and the [CLI reference](reference.md#ownctx-render).

## `validate`

Validate a template directory without writing files.

**When to use it**: you are authoring a template or running CI and want to check `manifest.json`, Liquid syntax, variable references, modules, path collisions, and an in-memory dry render.

```sh
npx ownctx validate ./my-template
npx ownctx validate . --strict --json
```

**What it touches on disk**:

- Read-only; runs an in-memory dry render and writes nothing to disk.

See [Templates and authoring](templates/README.md) and the [CLI reference](reference.md#ownctx-validate).

## `docs`

Read built-in template authoring guides and JSON Schemas straight from the installed CLI (`docs [topic]` and `docs schema [name]`).

**When to use it**: you (or your AI coding agent) are writing a template or catalog entry and need version-matched authoring docs or raw JSON Schemas (`manifest`, `catalog`, `catalog-entry`, `config`, `managed`) offline.

```sh
npx ownctx docs
npx ownctx docs authoring
npx ownctx docs schema catalog-entry
```

**What it touches on disk**:

- Read-only; prints documentation or JSON Schema to `stdout` without a pager and writes nothing to disk.

See [Templates and authoring](templates/README.md) and the [CLI reference](reference.md#ownctx-docs).
