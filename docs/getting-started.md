# Getting started

<!-- cspell:ignore bunx -- Bun's own command name. -->

Render one or more AI coding agent context templates into your Git repository, parent folder, or user configuration in
one command (`install`, also aliased as `init`). Once `install` finishes, your project owns every rendered file with
zero runtime dependency on `ownctx`.

You need Node `24.15.0` or later. For project context, run `ownctx` from your repository root or a non-Git parent
directory; for personal agent configuration shared across projects, pass `--scope user` or `-u`
([Teams and organizations](teams.md#user-scope-and-dotfiles-portability)). If you install a `rulesync`-format template
(including `spec-driven` and `template-author`), interactive `install` offers to install `rulesync` when none is found;
if you install a native agent template for its own AI coding agent, no Rulesync install is needed
([Modes and Rulesync](modes.md)).

## Preview and install your first template

From your repository root, preview what `install` plans to write without touching disk:

```sh
npx ownctx install --dry-run
```

`install` inspects your repository (existing agent files, package manager, task runner, CI, and workspaces), asks the
template's questions with detected defaults, and prints the exact file plan. When no existing AI coding agent is
detected on a first multi-agent install, `ownctx` defaults to neutral `agentsmd` rather than forcing a vendor agent:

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

1. **Review and confirm**: `install` writes your rendered context files, `.ownctx/record.json` (which records the
   pinned template source and answers), `.ownctx/bases/<id>.json` (the clean baseline used for future 3-way upgrades),
   and `.ownctx/setup/<id>/setup.md` when the template includes a one-time setup prompt.
2. **Finish project wiring with the setup prompt**: if `.ownctx/setup/<id>/setup.md` was created, open your AI coding
   agent and ask it to read and follow that file. Templates stay stack-agnostic, so this one-time prompt lets your agent
   wire your repository's real lint, typecheck, and test commands into the rendered rules. Delete the setup file once
   finished; re-runs and `upgrade` never recreate it.
3. **Commit your context**: commit the rendered files along with `.ownctx/record.json` and `.ownctx/bases/<id>.json` so
   your team can run 3-way upgrades later.

For scripted or non-interactive runs, pass `--yes` (and `--diff` to inspect unified diffs before applying). Every
command also supports `--json` for scripts and agents. See the [Command guide](commands.md#install) and
[CLI reference](reference.md#ownctx-install) for the full option list.

## Choose persistence

Decide how `ownctx` stores your rendered files and tracking metadata based on who owns them:

| Mode                    | Command flag          | Where files and metadata live                                                      | Changes `git status`?                     | Supports `upgrade` / `module` / `status`? | Best for                                                     |
| ----------------------- | --------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------- | ------------------------------------------------------------ |
| **Committed**           | _(default)_           | Repo files + `.ownctx/record.json` + `.ownctx/bases/`                              | Yes                                       | Yes                                       | Shared team context committed in Git                         |
| **Personal gitignored** | `--gitignored`        | Repo files + `.ownctx/record.local.json`, fenced in `$GIT_COMMON_DIR/info/exclude` | No                                        | Yes                                       | Personal templates (like `template-author`) in a shared repo |
| **One-shot**            | `--no-metadata`       | Repo files only (zero `.ownctx/` files)                                            | Yes (unless combined with `--gitignored`) | No                                        | Copy-and-own renders with no future upgrades                 |
| **User scope**          | `--scope user` (`-u`) | Machine user config dir (`~/.config/ownctx/user` on Linux)                         | No (outside repo)                         | Yes                                       | Personal instructions and skills shared across all projects  |

```sh
npx ownctx install template-author --gitignored --yes
npx ownctx install ./my-template --no-metadata --yes
npx ownctx install @acme/user-kit --scope user --yes
```

- `--gitignored` runs at a Git repository root (main checkout or linked worktree) and keeps tracked `.gitignore` and
  `package.json` untouched. It coexists cleanly alongside committed templates.
- If you try a template with `--gitignored` and later decide to share it with your team, promote it without losing
  edits using `npx ownctx persist committed`
  ([Upgrade, uninstall, and detach](upgrade.md#promote-or-demote-persistence-with-ownctx-persist)).

## Ways to run `ownctx`

- **Try or run on demand**: `npx ownctx <command>` runs the published CLI without editing `package.json`.
- **Pin per project**: `npm i -D ownctx`, then run `npx ownctx` from the repository root so your lockfile pins one
  version for the whole team.
- **Projects without `package.json`**: `npm i -g ownctx` installs the global `ownctx` binary.

If you run a global `ownctx` inside a project whose `package.json` declares `ownctx`, the global binary automatically
defers to the project's local copy in `node_modules/ownctx`. Passing `--scope user`, `-u`, or `--user` bypasses
project-local deferral. Running `npx ownctx@<version>` always runs the version you typed; `pnpm dlx`, `yarn dlx`, and
`bunx` defer like a global install.

## Choose and install templates

Browse official, community, organization catalog, and local `.ownctx/templates/` entries with `ownctx templates`:

```sh
npx ownctx templates
npx ownctx templates --format claudecode --category backend
npx ownctx templates --scope user
```

```text
spec-driven  [official] · rulesync · project · workflow · fits claudecode
  Spec-driven multi-agent development workflow.
  ownctx install spec-driven
```

Pass one or more template sources directly to `install`:

```sh
npx ownctx install spec-driven                    # official ID from ownctx/catalog
npx ownctx install ownctx/spec-driven             # explicit official catalog shorthand
npx ownctx install @acme/template-kit@^1.0.0      # npm package (or npm:<package>)
npx ownctx install gh:acme/templates/kit#main     # GitHub shorthand or Git URL#<ref>
npx ownctx install ./local/template               # local folder
npx ownctx install spec-driven @acme/extra --yes  # stack multiple templates in one run
```

- **Interactive picker vs `--yes --trust` with `config.json`**: when a default `template` is set in `config.json`,
  `managed.json`, or `OWNCTX_TEMPLATE`, interactive `ownctx install` promotes it to the top of the picker as
  `(default)` without duplicating catalog entries, and bare `ownctx install --yes` installs it directly. If that
  template is non-official and contains scripts, hooks, or tool configs, review it first and pass `--trust` alongside
  `--yes`. With no configured default, interactive `ownctx install` opens the picker (official templates first), while
  bare `ownctx install --yes` auto-selects only when one allowed template exists and otherwise asks you to name a
  template or configure `config.json`. See [Set a default template](teams.md#set-a-default-template).
- **Multiple templates in one directory**: run `ownctx install <template>` again anytime to stack templates. Multiple
  `rulesync` templates share one `.rulesync/` folder and combined `rulesync.jsonc`; `rulesync` and `native` templates
  coexist cleanly while preserving shared JSON/JSONC entries.
- **Exact source pinning**: `.ownctx/record.json` (or `.ownctx/record.local.json`) pins each template's exact npm
  version, Git commit, or local folder hash so `upgrade`, `module`, `mode`, and `reconfigure` stay reproducible.
- **Non-official review**: templates outside official `ownctx` origins (`@ownctx/*` npm or `gh:ownctx/*` GitHub) list
  their scripts, hooks, MCP servers, permissions, and non-Markdown files before writing; pass `--trust` with `--yes`
  after reviewing them.

## Bring existing agent files

`install` preserves your repository's existing agent configuration instead of overwriting it:

- **In `rulesync` mode**: `install` imports existing agent files (`CLAUDE.md`, `AGENTS.md`, rules, skills, subagents,
  and commands) into `.rulesync/` via `rulesync import` and validates the render with a dry run before writing. If two
  root files differ, `install` asks which content to keep (`--root-rule`). Shared JSONC configs (`mcp.jsonc`,
  `permissions.jsonc`, `hooks.jsonc`, `models.jsonc`) merge entry by entry while keeping your existing keys and
  comments. Generated agent files are gitignored by default (pass `--generated commit` to commit them).
- **In `native` mode**: existing files stay untouched unless a rendered path collides, in which case `ownctx` merges
  over an empty base and stages any overlapping lines safely under `.ownctx/conflicts/`. File entries declaring `merge`
  in `manifest.json` merge JSON/JSONC entry by entry.

Store secrets in `mcp.jsonc` or shared JSON configs as environment references (`${NAME}`) rather than committing
literal values.

## Next steps: local agents and reconfiguration

- **Cloned a team `rulesync` repository?** Run `npx ownctx local` to choose your personal AI coding agents in
  gitignored `rulesync.local.jsonc` without touching any committed team files ([Modes and Rulesync](modes.md)).
- **Need to change an answer you gave during `install`?** Run `npx ownctx reconfigure` (or
  `npx ownctx reconfigure <template>`) on a terminal. `reconfigure` pre-fills your recorded answers and re-renders
  through a 3-way merge so your manual edits stay intact.
- **Want to inspect state or check every command?** Run `npx ownctx status` or open the
  [Command guide](commands.md).
