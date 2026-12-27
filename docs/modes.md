# Modes and Rulesync

Choose the repository layout that fits how many AI coding agents work on your project:

| Your setup                                        | Recommended mode            | Needs Rulesync?                                                   | What stays in Git                                          |
| ------------------------------------------------- | --------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| **1 AI coding agent** (solo or single-agent team) | `native`                    | No (for matching native templates)                                | Your agent's own files + `.ownctx/`                        |
| **Multiple AI coding agents** (mixed-agent team)  | `rulesync` + `ownctx local` | Yes (optional [rulesync](https://github.com/dyoshikawa/rulesync)) | Agent-neutral `.rulesync/` + `rulesync.jsonc` + `.ownctx/` |

Both modes store per-template state in `.ownctx/record.json` (or `.ownctx/record.local.json` for `--gitignored`) and
merge bases in `.ownctx/bases/<id>.json`.

## Standalone `native` mode

```sh
npx ownctx install @acme/claude-kit
```

When a template matches your agent's native format (any lowercase agent ID such as `claudecode`, `antigravity-cli`,
`codexcli`, `cursor`, `windsurf`, or `orca`) and you pass no Rulesync flags, `install` runs standalone in `native` mode.
It skips all Rulesync prompts, never installs or runs `rulesync`, and renders files straight to their project-root
paths (for example `CLAUDE.md` and `.claude/` for Claude Code, or `AGENTS.md` and `.agents/` for Antigravity CLI).
Shared JSON/JSONC configs declaring `merge` in `manifest.json` merge entry by entry while preserving your existing keys
and comments.

You can also install a **`rulesync`-format template** in `native` mode
(`npx ownctx install spec-driven --mode native --harness claudecode`). `ownctx` uses `rulesync` once in a temporary
folder to generate that agent's files directly, leaving no `.rulesync/` or `rulesync.jsonc` in your repository.

### Mix `rulesync` and `native` templates

You can install both `rulesync` and `native` templates in the same directory. All `rulesync` templates share one
`.rulesync/` tree and combined `rulesync.jsonc`, while `native` templates write directly to their target paths. After
each `rulesync generate`, `ownctx` reconciles tracked shared JSON/JSONC entries from installed `native` templates so
neither template overwrites the other's or your own entries.

## Multi-agent `rulesync` mode and `ownctx local`

In `rulesync` mode, committed `rulesync.jsonc` shares template features without hardcoding vendor targets (under the
default `--generated ignore`). Each developer picks their own AI coding agents locally in gitignored
`rulesync.local.jsonc`, and `ownctx` keeps tracked `.gitignore` untouched by writing local ignore rules to
`$GIT_COMMON_DIR/info/exclude`.

Choose where `rulesync` lives with `--rulesync-install`:

- **`repo`** (default when `package.json` exists): dev dependency pinned by your lockfile.
- **`global`** (default when no `package.json` exists): global install on each workstation.

### Just cloned a team repository? Run `ownctx local`

When you clone a repository initialized in `rulesync` mode with `--generated ignore`, run `ownctx local` to generate
files for your AI coding agents without changing any committed team files:

```sh
npx ownctx local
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

`ownctx local` updates only `rulesync.local.jsonc` and `$GIT_COMMON_DIR/info/exclude`, cleans up unmodified generated
copies of previously active local agents, leaves `.ownctx/record.json`, `.rulesync/`, `rulesync.jsonc`, and tracked
`.gitignore` byte-for-byte untouched, and never recreates setup prompts.

- **Under `--generated commit`**: reducing active agents via `ownctx reconfigure` runs
  `rulesync generate --retire-targets`, which deletes files managed by the dropped target (including hand-edited ones).
  Copy out any edits you want to keep before dropping a target in `commit` mode.
- **Under `--scope user`**: `ownctx` never invokes `--retire-targets`; it removes only unowned dropped outputs tracked
  in `.ownctx/generated.json`.

### Which `rulesync` binary runs

When a template or mode needs Rulesync, `ownctx` accepts any valid installed `rulesync` version:

1. Project `node_modules` first when `package.json` declares `rulesync`.
2. Otherwise the first valid `rulesync` on `PATH`.
3. If none is found on a terminal, `ownctx` offers to install `rulesync` with your package manager (defaulting to
   `--rulesync-version`, `manifest.rulesync`, or `latest`, reading registry/auth settings from `.npmrc` files only).
   Under `--yes`, `--dry-run`, `--json`, or off a terminal, `ownctx` installs nothing and exits with instructions.

## Switch modes or convert formats

Use `ownctx mode` to switch an installed template between `native` and `rulesync` (or change the `rulesync` channel)
without losing your local edits:

```sh
npx ownctx mode rulesync --rulesync-install repo --yes
npx ownctx mode native --harness cursor --yes
npx ownctx mode native --harness cursor --prune --yes
npx ownctx mode rulesync --rulesync-install global
```

Example preview when switching from `rulesync` to `native` with `--prune`:

```text
Preview (2 create, 2 update, 2 delete):
  + create .claude/rules/oc-core.md
  + create CLAUDE.md
  ~ update .ownctx/bases/spec-driven.json
  ~ update .ownctx/record.json
  - delete .rulesync/rules/oc-core.md
  - delete rulesync.jsonc
```

`mode` re-renders the pinned template, converts both `.ownctx/bases/<id>.json` and your edited files into the target
layout, merges non-overlapping edits via 3-way merge, and stages any overlapping edits under `.ownctx/conflicts/`
([Upgrade, uninstall, and detach](upgrade.md#resolve-staged-conflicts)).

- **`rulesync` → `native`**: targets one AI coding agent (picked from `rulesync.local.jsonc` or `--harness <id>`).
  Keeps `.rulesync/`, `rulesync.jsonc`, and `rulesync.local.jsonc` by default; pass `--prune` to remove them once no
  other `rulesync` template remains, then remove any project script or CI step that runs `rulesync generate`.
- **`native` → `rulesync`**: imports your agent's files into `.rulesync/`, writes or merges `rulesync.jsonc` (and
  `rulesync.local.jsonc` under default `--generated ignore`), and runs `rulesync generate`.
- **Cross-format conversion (`--from`)**: when converting a native template to `rulesync` or another `--harness`,
  `ownctx` imports its rendered files through `rulesync`. Known Rulesync target formats (`claudecode`, `codexcli`,
  `antigravity-cli`, and others) convert automatically; for an unlisted format (such as `orca`), pass
  `--from <target>` (or pick interactively on a terminal). `ownctx` saves `importTarget` in `.ownctx/record*.json` so
  later `upgrade`, `module`, and `reconfigure` runs work without re-prompting.

See the [Command guide](commands.md#mode) (`mode` and [`local`](commands.md#local)) and the
[CLI reference](reference.md#ownctx-mode) for every flag.
