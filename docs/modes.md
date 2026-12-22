# Modes and Rulesync

`ownctx` supports two repository layouts per template: **`native`** for a single AI coding agent with zero intermediate
layer, and **`rulesync`** for generating multiple agents from one shared `.rulesync/` source using optional
[rulesync](https://github.com/dyoshikawa/rulesync).

Mode `native` works completely standalone without Rulesync when you use any lowercase native harness template
(`claudecode`, `antigravity-cli`, `codexcli`, `windsurf`, `orca`, etc.) on its own harness: `ownctx` never looks up,
installs, invokes, or records Rulesync.

## Choose a mode and channel

Settings in `.ownctx/record.json` (and `.ownctx/record.local.json` for personal `--gitignored` templates) control what
each template keeps and how `rulesync` runs:

| Mode       | `rulesync` usage                                                              | Files kept in repository                                                                         |
| ---------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `native`   | None for matching harness-format templates; CLI-only for `rulesync` templates | One harness's own files, `.ownctx/record*.json`, and `.ownctx/bases/<id>.json`                   |
| `rulesync` | Runs after every write (`rulesync generate`)                                  | Shared `.rulesync/` sources, `rulesync.jsonc`, `.ownctx/record*.json`, `.ownctx/bases/<id>.json` |

In mode `rulesync`, directory-level settings choose a **channel** (`--rulesync-install repo|global`) and whether Git
ignores or commits generated files (`--generated ignore|commit`, defaulting to `ignore`):

| Channel  | Where `rulesync` is installed                                               |
| -------- | --------------------------------------------------------------------------- |
| `repo`   | Dev dependency pinned by your lockfile (default when `package.json` exists) |
| `global` | Global install on each machine (default when no `package.json` exists)      |

Passing `--rulesync-install` or `--generated` with `--mode native`, or passing multiple harnesses with `--mode native`,
fails with exit `2`. Passing `--harness` on `ownctx mode` applies when switching to `mode native` (or `commit` /
`--scope user` `rulesync`). When both `.ownctx/record.json` and `.ownctx/record.local.json` exist, committed
`.ownctx/record.json` governs shared `channel`, `generated`, and `rulesync` settings.

## Standalone mode `native`

```sh
npx ownctx install @acme/claude-kit
```

When a template matches your harness format (any lowercase harness ID such as `claudecode`, `antigravity-cli`,
`codexcli`, `windsurf`, or `orca`) and you pass no Rulesync opt-in flags (`--mode rulesync`, `--rulesync-install`,
`--generated`, or another `--harness`), `install` skips the Harnesses, Mode, and Rulesync prompts (including under
`--yes`) and writes every rendered file directly at its project-root path:

- `claudecode`: `CLAUDE.md`, `.claude/rules/`, `.claude/skills/`, `.claude/agents/`, `.claude/commands/`,
  `.claude/settings.json`, `.mcp.json`, and any other project-root file the template ships.
- `antigravity-cli`: `AGENTS.md`, `.agents/rules/`, `.agents/skills/`, `.agents/agents/`, `.agents/hooks.json`, and any
  other project-root file.
- `codexcli`: `AGENTS.md`, `**/AGENTS.md`, `.agents/skills/`, `.codex/agents/**/*.toml`, `.codex/hooks.json`,
  `.codex/config.toml`, and any other project-root file.
- Custom or unlisted harnesses (`windsurf`, `orca`, `openclaw`, etc.): any project-root files declared by the template.

JSON/JSONC file entries declaring `merge` in `manifest.json` merge entry by entry while preserving every other key and
comment. `.ownctx/record.json` omits the `rulesync` field, and your project needs no `rulesync generate` step.

If you render a **`rulesync`-format template** in mode `native`
(`npx ownctx install --mode native --harness claudecode`), `ownctx` uses `rulesync` in a temporary folder to generate
that harness's files, writes no `.rulesync/` or `rulesync.jsonc`, and keeps the harness files directly. When you install
a `rulesync`-format template with `--gitignored` inside a repository that already has committed `rulesync.jsonc`,
`ownctx` defaults the personal template to single-harness `mode: "native"` so committed `.rulesync/` sources stay
untouched.

`rulesync`-format templates read harness paths via `ownctx.layout`, derived automatically from `rulesync`'s runtime
generation plan (falling back to `AGENTS.md` with folded rules, `.agents/skills`, and no hooks file when a target
writes no dedicated rule or hooks path).

### Mix `rulesync` and `native` templates

You can install both `rulesync` and `native` templates in the same directory. All `rulesync` templates share one
`.rulesync/` tree and combined `rulesync.jsonc` features, while `native` templates write directly to target paths. Every
`rulesync`-triggering command (`install`, `upgrade`, `module`, `mode`, `local`, `reconfigure`) runs `rulesync generate`
and then reconciles installed native templates' tracked shared JSON/JSONC entries so neither template's entries nor
user entries are overwritten. Non-merged file collisions between two templates refuse unless `--force` transfers
ownership.

## Cross-format conversion and `--from`

`rulesync` converts templates when template format and target differ:

- Rendering a native harness-format template in mode `rulesync` or for another `--harness` renders its native files
  first, then runs `rulesync import --targets <target>` into temporary `.rulesync/` sources (and generates the
  destination harness in mode `native`).
- If `manifest.format` is a known Rulesync target (such as `claudecode`, `codexcli`, or `antigravity-cli`), `ownctx`
  uses `manifest.format` directly.
- If `manifest.format` is not a Rulesync target (such as `orca` or `windsurf`), `ownctx` uses `--from <target>` when
  passed, prompts interactively to pick or enter a Rulesync import target on a terminal, or refuses off a terminal
  naming `--from <target>`. `ownctx` saves `importTarget` on that template's entry in `.ownctx/record*.json` (and
  writes `[importTarget]` to `rulesync.local.jsonc` for `--generated ignore`, or to `harnesses` for `--generated commit`)
  so later `upgrade`, `module`, and `reconfigure` calls work without re-prompting.
- Before writing, the preview warns once about cross-format conversion (naming source and destination formats) plus any
  `rulesync import` warnings and unsupported file kinds for the harness. Any pre-existing colliding files reconcile via
  3-way merge (staging overlaps under `.ownctx/conflicts/PROCEDURE.md`). Conversion warnings never block a write.

## Which `rulesync` binary runs

When a template format or mode requires Rulesync, `ownctx` accepts any valid installed `rulesync` version:

1. Checks the project root's `node_modules` (or workspace root) first when `package.json` declares `rulesync`. If
   `package.json` declares `rulesync` without installing it, `ownctx` warns and falls back to a `rulesync` binary on
   `PATH`, or refuses with your package manager's install command (`npm ci`, `pnpm install --frozen-lockfile`, etc.).
2. Otherwise uses the first valid `rulesync` on `PATH` (outside `node_modules/.bin`).
3. If none is found on a terminal (and `--gitignored` is not active with `repo` channel), `ownctx` offers to install
   `rulesync` via your package manager (`npm install -D`, `pnpm add -D`, or `yarn add -D` for channel `repo`, or
   `npm install -g` for `global`), choosing the version spec from `--rulesync-version <spec>` if passed, else
   `manifest.rulesync` if declared, else an interactive prompt pre-filled with `latest` (`rulesync@latest` off-TTY).
   That install reads registry, proxy, and auth settings only from `.npmrc` files (ignoring `npm_config_*` environment
   variables) and stays installed even if you cancel the preview. Under `--yes`, `--json`, `--dry-run`, or off a
   terminal, `ownctx` installs nothing and exits with `RULESYNC_UNAVAILABLE`.
4. If the template declares `manifest.rulesync` and the resolved copy falls outside that semver range, `ownctx` emits a
   non-blocking warning on stderr naming the installed version and expected range and proceeds.

After `rulesync` runs, `ownctx` prints its version and path on stderr, records `ran` in `--json`, and saves the exact
installed version under `"rulesync"` in `.ownctx/record.json` (or `.ownctx/record.local.json`).

## Configure or drop local harnesses

- **In `rulesync` with `--generated ignore`**: run `npx ownctx local [harnesses...]` to configure or switch your local
  harnesses in `rulesync.local.jsonc` without touching `.ownctx/record*.json`, `.rulesync/`, `rulesync.jsonc`, or
  tracked `.gitignore`. Switching away from a local harness removes only its unmodified generated copies (preserving
  shared roots still generated by your active targets) without invoking `--retire-targets`.
- **In `rulesync` with `--generated commit`**: updating harnesses via `ownctx reconfigure` with fewer harnesses runs
  `rulesync generate --retire-targets` before regenerating. Rulesync deletes every file it manages for the dropped
  target, including hand-edited files, while keeping shared settings or hooks files holding your own entries (leaving
  the dropped harness's hook entries for you to remove manually). Copy out any edits you want to keep first.
- **In `--scope user` scope**: `ownctx` never invokes `--retire-targets`; it diff-cleans dropped outputs using
  `.ownctx/generated.json` ownership while preserving user configs and fenced blocks.

## Switch modes or channels with `ownctx mode`

Change a template's mode or `rulesync` channel after `install` without losing your edits (`[template]` is required when
2+ templates are installed):

```sh
npx ownctx mode rulesync --rulesync-install global   # switch channel only
npx ownctx mode native --yes                         # switch to native (keeps .rulesync/ by default)
npx ownctx mode native --harness claudecode --yes    # choose the single native target from ignore mode
npx ownctx mode native --prune --yes                 # also delete retired .rulesync/ sources if last rulesync template
npx ownctx mode rulesync --rulesync-install repo --generated ignore
npx ownctx mode rulesync --from claudecode           # convert an unlisted native format via a Rulesync target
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

`mode` re-renders the template pinned in `.ownctx/record*.json`, converts both `.ownctx/bases/<id>.json` and your edited
files through `rulesync`'s runtime generation/import plans into the target mode, merges non-overlapping edits via
3-way merge, stages any overlapping edits or pre-existing file collisions under `.ownctx/conflicts/` with
`.ownctx/conflicts/PROCEDURE.md` (exit `1`), and updates `.ownctx/bases/<id>.json` and `.ownctx/record*.json`.

### Switch channel (`repo` ↔ `global`)

Running `npx ownctx mode rulesync --rulesync-install <channel>` updates `.ownctx/record*.json` and regenerates with
`rulesync` without altering context files.

### Switch from `rulesync` to `native`

- Targets one harness only. When switching from `rulesync` with `--generated ignore`, `mode native` resolves the target
  harness from `rulesync.local.jsonc` (or `--harness <id>`, prompting interactively on a terminal when zero or multiple
  local targets exist).
- Updates hook paths and clears `channel` / `generated` from the record once no `rulesync` template remains.
- Under `--yes`, keeps `.rulesync/`, `rulesync.jsonc`, and `rulesync.local.jsonc` by default; pass `--prune` (or
  `--force`) to delete retired `.rulesync/`, `rulesync.jsonc`, `rulesync.local.jsonc`, and Rulesync ignore blocks once
  no other installed `rulesync` template remains.
- Without `--force`, the switch refuses if `ownctx`'s root rule under `.rulesync/rules/` was deleted or if a hook runs
  a script under `.rulesync/` when pruning.
- After pruning, remove any project script or CI step that runs `rulesync generate`.

### Switch from `native` to `rulesync`

- Imports the harness's files into `.rulesync/` via `rulesync`, writes or merges `rulesync.jsonc` (omitting `targets`
  and writing the active target to `rulesync.local.jsonc` when `--generated ignore` is chosen), records
  `--rulesync-install` (defaulting to `repo` with a `package.json`, else `global`), and regenerates. `--generated`
  applies only in this direction and defaults to `ignore`.
- For an unlisted native format (not a Rulesync target), pass `--from <target>` or choose a Rulesync import target
  interactively; `mode` persists `importTarget` and sets `rulesync.local.jsonc` (for `ignore`) or `harnesses` (for
  `commit`) to `[importTarget]`.
- Without `--force`, refuses if `.rulesync/`, `rulesync.jsonc`, `rulesync.local.jsonc`, or `.rulesync-hooks-lock.json`
  already exists (unless already managed by another installed `rulesync` template).
- Merges the harness's root file into the root rule (overlapping paragraphs or pre-existing collisions stage as conflicts
  with `.ownctx/conflicts/PROCEDURE.md`). If the project uses a native harness-format template, the preview warns about
  cross-format conversion.
