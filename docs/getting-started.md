# Getting started

<!-- cspell:ignore bunx -- Bun's own command name. -->

Render one or more agent context templates into your Git repository, parent folder, or user configuration in one
command (`install`, also aliased as `init`). Once `install` finishes, your environment owns every rendered file with
zero runtime dependency on `ownctx`.

You need Node `24.15.0` or later (older versions exit `1` with a version message). For project context, run `ownctx`
from your repository root or a non-Git parent directory; for user-level agent configuration across projects, pass
`--scope user` or `-u` ([Teams and organizations](teams.md#user-scope-and-dotfiles-portability)). If you render a
`rulesync`-format template (including `spec-driven` and `template-author`), interactive `install` offers to install
`rulesync` when none is found (using `--rulesync-version`, `manifest.rulesync`, or `latest`); if you render a native
harness-format template for its own harness, no Rulesync install is needed ([Modes and Rulesync](modes.md)).

## Preview and render your first context

From the root of your repository, preview what `install` plans to write:

```sh
npx ownctx install --dry-run
```

`install` detects existing harness files, your package manager, task runner, CI, workspaces (pnpm, `package.json`
`workspaces`, Cargo, uv, `go.work`, nx, and turbo), and matching project folders. If no existing harness is detected on
first `install`, multi-agent `install` defaults to neutral `agentsmd` rather than forcing a vendor harness. It asks its
questions one at a time with detected defaults and prints the planned changes without touching disk:

```text
Preview (14 create):
  + create .ownctx/bases/spec-driven.json
  + create .ownctx/record.json
  + create .ownctx/setup/spec-driven/setup.md
  + create .rulesync/rules/oc-core.md
  + create rulesync.jsonc
  ...
Then runs:
  rulesync generate
  rulesync gitignore

Dry run: nothing was written.
```

Run the same command without `--dry-run` to write the files:

```sh
npx ownctx install
```

1. Confirm the preview to write the rendered files, `.ownctx/record.json`, `.ownctx/bases/<id>.json`, and (when
   declared) `.ownctx/setup/<id>/setup.md`.
2. Commit the rendered files, `.ownctx/record.json`, and `.ownctx/bases/<id>.json`.
3. If `install` creates `.ownctx/setup/<id>/setup.md`, open your AI coding agent, run that setup prompt to complete
   repository-specific wiring, and delete it. Re-runs and `upgrade` never recreate setup prompts for already-enabled
   templates or modules.

For a non-interactive run, pass `--yes` with explicit flags (or pass `--scope user` / `-u` for user-level scope, or
run `npx ownctx install` in a non-Git parent folder where `--rulesync-install` defaults to `global` and Git-only ignore
prompts are skipped):

```sh
npx ownctx install --yes --harness claudecode --mode rulesync --rulesync-install repo --modules specs,hooks
npx ownctx install @acme/user-kit --scope user --yes
```

## Ways to run `ownctx`

- **Try or upgrade on demand**: `npx ownctx <command>` runs the published CLI without editing `package.json`.
- **Pin per project**: `npm i -D ownctx`, then run `npx ownctx` from the project root so the lockfile pins one version
  for your team.
- **Projects without `package.json`**: `npm i -g ownctx` installs the global `ownctx` command.

If you run a global `ownctx` inside a project whose `package.json` declares `ownctx` in `dependencies` or
`devDependencies`, the global binary defers to the project's local copy in `node_modules/ownctx` and prints one line on
stderr so `--json` keeps a single JSON document on stdout. Passing `--scope user`, `-u`, or `--user` bypasses
project-local deferral. Running `npx ownctx@<version>` from npm's npx cache always runs the version you typed;
`pnpm dlx`, `yarn dlx`, and `bunx` defer like a global install.

## Common flags across writing commands

Every mutating command (`install`, `upgrade`, `uninstall`, `detach`, `module add`, `module remove`, `mode`, `local`,
`persist`, and `reconfigure`) shares these flags (`--trust` applies only to template-rendering commands, and `reconfigure`
requires an interactive terminal without `--yes`):

- `-n, --dry-run` — preview file changes and post-write commands without writing.
- `--diff` — show unified diffs for each planned change (implies `--dry-run` and includes `diffs: [{ path, patch }]`
  under `--json`).
- `-y, --yes` — apply changes without interactive prompts, using defaults for omitted options.
- `--no-input` — disable interactive prompts even on a TTY (same non-interactive behavior as `CI=true`).
- `--json` — emit one JSON document on stdout with no prompts (human warnings go to stderr).
- `--scope <project|user>` / `-u, --user` — target project scope or user scope (`OWNCTX_USER_DIR` > user `config.json`
  `userDir` > `managed.json` `defaults.userDir` > system `config.json` `userDir` > `<userConfigDir>/user`) and bypass
  project-local CLI deferral.
- `--trust` — paired with `--yes`, accept a non-official template's scripts, hooks, or tool configs after review.
- `-f, --force` — bypass conflict, collision, or state-safety refusals.

If a mutating command runs off a terminal (or under `--no-input`, `CI=true`, or `--json`) without `--yes`, `--dry-run`,
or `--diff`, `ownctx` refuses with exit `2` and names the missing flags. See [CLI reference](reference.md#commands)
for all commands, flags, exit codes, and the `--json` contract.

## Choose and install multiple templates

Browse available templates from the official catalog (`ownctx/catalog`), the community catalog, your organization
catalogs, and `.ownctx/templates/`. Official templates appear first (immediately after any configured default) with an
`[official]` badge on TTY (`official` in off-TTY metadata and `official: true` in `--json`):

```sh
npx ownctx templates
npx ownctx templates --author ownctx
npx ownctx templates --format claudecode --category backend
npx ownctx templates --scope user
```

Example output:

```text
spec-driven  [official] · rulesync · project · workflow · fits claudecode
  Spec-driven multi-agent development workflow.
  ownctx install spec-driven
```

Filter rows with an optional search word, `--format`, `--scope <project|user>` (or `-u`), `--category`,
`--author <namespace>`, `--refresh`, or `--json`.

Pass any source directly to `npx ownctx install <source>` (or pass multiple sources in one variadic call):

```sh
npx ownctx install spec-driven                    # official id resolved from ownctx/catalog
npx ownctx install ownctx/spec-driven             # explicit official catalog shorthand
npx ownctx install template-author                # official template-authoring helper from ownctx/catalog
npx ownctx install @acme/template-kit@^1.0.0      # npm package (also npm:<package>[@<range>])
npx ownctx install gh:acme/templates/kit#main     # GitHub shorthand or any Git URL#<ref>
npx ownctx install ./local/template               # local folder, committed or uncommitted
npx ownctx install spec-driven @acme/extra --yes  # install multiple templates in one run
```

- **Official ID resolution**: `ownctx/<id>` resolves strictly against verified `ownctx/` entries in `ownctx/catalog`
  (refusing without querying npm if disabled or missing). A bare `<id>` checks verified `ownctx/` entries first when
  `officialCatalog` is enabled — failing closed if the official catalog is unreachable with no cached snapshot (use
  `npm:<id>` for unscoped npm packages) and falling through to npm only when the catalog is disabled or successfully
  read without `<id>`.
- **Default template and bare `install`**: when `OWNCTX_TEMPLATE`, user `config.json` `template`, `managed.json`
  `defaults.template`, or system `config.json` `template` is configured, interactive `ownctx install` promotes it to
  the top of the picker as `(default)` (deduplicated against official and catalog entries) and `--yes` installs it
  directly (requiring `--trust` for non-official templates carrying sensitive artifacts). With no configured default,
  interactive `ownctx install` opens the picker (showing official templates first as `<id> [official]`), while bare
  non-interactive `ownctx install --yes` auto-selects when exactly one allowed template exists or refuses
  (`MISSING_TEMPLATE`) naming `ownctx install <template>` and `config.json`. See
  [Teams and organizations](teams.md#set-a-default-template). On an already-initialized directory, bare `ownctx install`
  refuses and points to `ownctx local`, `ownctx install <template>`, and `ownctx reconfigure`.
- **Multi-template composition**: install additional templates into the same directory at any time with
  `ownctx install <template>`. Multiple `rulesync` templates share one `.rulesync/` folder and combined `rulesync.jsonc`
  features; `rulesync` and `native` templates coexist cleanly while preserving shared JSON/JSONC entries; non-merged file
  collisions between two templates refuse unless `--force` transfers ownership. Single-template flags (`--var`,
  `--modules`, `--from`) are refused with exit `2` when targeting 2+ templates in one variadic `install`.
- **Non-official templates**: any template outside official `ownctx` origins (`@ownctx/*` npm or `gh:ownctx/*` GitHub)
  previews its non-Markdown files (listed generically as `file` in native templates) plus any Rulesync scripts, hooks,
  permissions, MCP servers, commands, checks, workflows, and model entries before writing. Under `--yes`, also pass
  `--trust`.
- **Template pinning**: `.ownctx/record.json` (or `.ownctx/record.local.json`) pins each template's exact source
  (npm `package` + exact `version`, Git `location` + `ref` + `commit`, or folder `path` + Git `tree` hash). Later
  `module`, `mode`, `reconfigure`, and `upgrade` runs re-fetch that exact pin (failing with `UNUSABLE_SOURCE` if
  unavailable).
- **npm and Git credentials**: npm calls run from the project root so your `.npmrc` applies and no package script runs;
  Git never prompts, so private repositories require an SSH key or credential helper.

## Personal gitignored and zero-metadata modes

Use `--gitignored` or `--no-metadata` when you want personal context in a shared repository without modifying committed
files or `git status`:

```sh
npx ownctx install template-author --gitignored --yes
npx ownctx install ./my-template --no-metadata --yes
```

- **`--gitignored`**: must run at a Git repository root (main checkout or linked worktree). Stores personal state in
  `.ownctx/record.local.json`, per-template baselines in `.ownctx/bases/<id>.json`, and setup prompts in
  `.ownctx/setup/<id>/`, fencing all metadata and gitignored rendered files inside `$GIT_COMMON_DIR/info/exclude` under
  `# Generated by ownctx` without touching tracked `.gitignore` or `package.json`. Coexists alongside committed
  `.ownctx/record.json` templates (`rulesync`-format gitignored templates default to single-harness `mode: "native"`
  when a committed `rulesync.jsonc` exists so committed `.rulesync/` stays untouched). Refuses collisions with
  already-tracked Git files unless `--force` is passed (which dirties `git status` without running `git rm --cached`),
  and refuses `--generated commit` or `--rulesync-install repo` (exit `2`).
- **`--no-metadata`**: renders template files directly with zero `.ownctx/` writes (combine with `--gitignored` at a Git
  repo root to fence rendered outputs in `$GIT_COMMON_DIR/info/exclude`). Lifecycle tracking commands (`status`,
  `upgrade`, `module`, `mode`, `reconfigure`, `uninstall`) cannot track a zero-metadata install.
- **Promote or demote later**: move installed templates between `.ownctx/record.local.json` and `.ownctx/record.json`
  with `npx ownctx persist committed` or `npx ownctx persist gitignored`
  ([Upgrade, uninstall, and detach](upgrade.md#promote-or-demote-persistence-with-ownctx-persist)).

## What `install` asks

- **Native harness-format template on its own harness** (any lowercase harness ID such as `claudecode`,
  `antigravity-cli`, `codexcli`, `windsurf`, or `orca`): without a Rulesync opt-in flag (`--mode rulesync`,
  `--rulesync-install`, `--generated`, or another `--harness`), `install` renders directly in mode `native`, skips
  Harnesses, Mode, and Rulesync prompts (including under `--yes`), and asks only optional modules and template variables.
- **`rulesync`-format template (or Rulesync opt-in)**: `install` asks for harnesses (`--harness`, taking canonical
  Rulesync target IDs such as `claudecode`, `codexcli`, `antigravity-cli`, `cursor`, or any lowercase harness ID
  without any `rulesync:` prefix), mode (`--mode rulesync|native`), channel (`--rulesync-install repo|global`, mode
  `rulesync` only), optional install spec (`--rulesync-version <spec>` when Rulesync is missing), conversion target
  (`--from <target>` when converting an unlisted native format), generated-file handling (`--generated ignore|commit`,
  mode `rulesync` only), optional modules (`--modules`), and variables (`--var <name>=<value>`).

## Bring existing agent files

`install` preserves your repository's existing agent configuration instead of overwriting it.

### In mode `rulesync`

- `install` imports existing files of each detected harness (`CLAUDE.md`, `AGENTS.md`, rules, skills, subagents, and
  commands) into `.rulesync/` via `rulesync import` and untracks imported originals that a selected harness regenerates
  (disabled when `--gitignored` is active). If two root files differ, `install` asks which content to keep (`--root-rule
  both` or the chosen file).
- Before writing, `rulesync` validates the render with `--dry-run` in a temporary folder; if Rulesync refuses a file
  or if two targets fold rules into the same root file (`FOLD_CONFLICT`), `install` writes nothing.
- Files skipped by import stay tracked with instructions in the preview. If `rulesync generate` would overwrite a
  project file with no `.rulesync/` source, `install` refuses and names it.
- Shared JSONC files (`mcp.jsonc`, `permissions.jsonc`, `hooks.jsonc`, and `models.jsonc`) merge entry by entry while
  keeping your existing entries and comments.
- Generated harness files are gitignored by default (`.gitignore`, or `$GIT_COMMON_DIR/info/exclude` for local targets).
  Pass `--generated commit` to commit them.

### In mode `native`

- **Native harness-format template on its own harness**: existing files stay untouched unless a rendered path collides
  (merged over an empty base, conflicts staged under `.ownctx/conflicts/`), and file entries declaring `merge` in
  `manifest.json` merge JSON/JSONC entry by entry. No Rulesync runs.
- **`rulesync` or converted template in mode `native`**: `install` renders the template through `rulesync` in a temporary
  workspace (generating the chosen harness's files directly) and previews every file before writing. Shared JSON/JSONC
  config files merge entry by entry; non-template files stay untouched, while colliding rendered paths reconcile by
  3-way merge (staging any overlaps or pre-existing file collisions under `.ownctx/conflicts/` with
  `.ownctx/conflicts/PROCEDURE.md`). Without `--force`, `install` refuses if `.rulesync/` or `rulesync.jsonc` already
  exists, or if you pass `--root-rule`.

Store secrets in `mcp.jsonc` or shared JSON files as environment references (`${NAME}`) or in `envVars` rather than
committing literal values. `ownctx` validates JSON syntax and does not scan for secrets; some Rulesync targets receive
references verbatim (reported in Rulesync's dry-run warnings).

## Configure local harnesses or reconfigure answers

In a repository initialized in mode `rulesync` with `--generated ignore`, committed `rulesync.jsonc` omits `targets` so
the repository stays harness-neutral. When you clone that repository, run `ownctx local` to write only your active
harness(es) into gitignored `rulesync.local.jsonc`:

```sh
npx ownctx local                  # interactive local harness picker on a terminal
npx ownctx local cursor --yes     # scripted local harness setup
```

`ownctx local` leaves `.ownctx/record.json`, `.ownctx/bases/`, `.rulesync/`, `rulesync.jsonc`, and tracked `.gitignore`
byte-for-byte untouched, updates `$GIT_COMMON_DIR/info/exclude`, removes unmodified generated copies of any previously
active local harness, and never recreates setup prompts.

To change recorded project answers interactively on any initialized project or `--scope user` directory, run:

```sh
npx ownctx reconfigure
npx ownctx reconfigure spec-driven
```

`reconfigure` re-prompts pre-filled template answers (modules, variables, and applicable harnesses) on a TTY and
reconciles via `.ownctx/bases/<id>.json` 3-way merge. Inspect all installed templates and integrity checks anytime with
`npx ownctx status`.
