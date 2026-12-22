# Upgrade, uninstall, and detach

Rendered context files belong to your repository or user directory: edit them directly and run them with zero
dependency on `ownctx`. Keep `.ownctx/record.json` and `.ownctx/bases/<id>.json` committed if you want 3-way upgrades
later, inspect state with `ownctx status`, move templates between committed and gitignored persistence with
`ownctx persist`, drop `ownctx` metadata while keeping rendered files with `ownctx detach`, or remove installed
templates cleanly with `ownctx uninstall`.

## What `.ownctx/` stores

- `.ownctx/record.json` — committed record storing CLI version, optional `scope` (`"user"` when initialized
  with `--scope user`), shared `rulesync`/`channel`/`generated` settings, and per-template `templates.<id>` entries
  (pinned source, format, mode, harnesses, `importTarget`, modules, variables, and base SHA-256).
- `.ownctx/record.local.json` — personal gitignored record (fenced inside `$GIT_COMMON_DIR/info/exclude`) for
  templates installed with `--gitignored` or moved with `ownctx persist gitignored`.
- `.ownctx/bases/<id>.json` — each template's rendered side from the last write (never your team's edits), used as its
  3-way merge base (kept machine-independent in `--scope user` scope).
- `.ownctx/generated.json` — machine-local paths, SHA-256 hashes, feature names, and `templates[]` ownership of
  `rulesync --global` outputs in `--scope user` scope (keep this file unversioned in dotfiles repositories).
- `.ownctx/setup/<id>/setup.md` — one-time setup prompt written on first `install` for `<id>` (deleted once setup
  finishes).
- `.ownctx/setup/<id>/<module>.md` — per-module ephemeral setup prompts written when a module declaring
  `modules.<name>.setup` transitions from off to on (deleted once that module's setup finishes or the module is
  removed).
- `.ownctx/conflicts/` — temporary conflict staging area with its own `.gitignore` (`*`), created when a merge
  overlaps or `uninstall --yes` stages locally modified template files.
- `.ownctx/templates/` — your team's local templates (never managed or deleted by `ownctx`).

## Inspect state and integrity with `ownctx status`

Run `ownctx status` anytime for a read-only summary without modifying disk:

```sh
npx ownctx status
npx ownctx status --scope user --json
```

`status` reports every installed committed and gitignored template, its pinned source, format, mode, active modules,
local `rulesync.local.jsonc` harnesses, pending `.ownctx/conflicts/`, active gitignored risk warnings, and integrity
checks (verifying each `.ownctx/bases/<id>.json` SHA-256 hash, Rulesync availability, `$GIT_COMMON_DIR/info/exclude`
block consistency, and split-mode detection). `status` exits `0` when healthy and `1` when integrity errors exist.

## Upgrade to a newer template version

Preview upstream changes as a unified diff, then apply them across all installed templates (or name specific template
IDs):

```sh
npx ownctx upgrade --diff
npx ownctx upgrade
npx ownctx upgrade spec-driven --to latest --yes
```

Example reconcile output:

```text
Merges .rulesync/rules/oc-core.md: edited by the project, merged in place.
Preview (4 update):
  ~ update .ownctx/bases/spec-driven.json
  ~ update .ownctx/record.json
  ~ update .rulesync/rules/oc-core.md
  ~ update .rulesync/skills/oc-build/SKILL.md
Then runs:
  rulesync generate
```

![Terminal demo of running ownctx upgrade with a 3-way merge summary](https://raw.githubusercontent.com/ownctx/cli/main/assets/demo-upgrade.webp)

Common upgrade options:

```sh
npx ownctx upgrade --dry-run                 # preview all installed templates without writing
npx ownctx upgrade spec-driven --to 2.0.0    # cross a template major (single template only)
npx ownctx upgrade spec-driven --var specsFolder=specs
npx ownctx upgrade --scope user              # upgrade user-scope templates
npx ownctx@1.2.0 upgrade                     # run a specific CLI version
```

When 2+ templates are installed, `upgrade` executes each template atomically: if Template A succeeds and Template B
stages a conflict or fails to fetch, Template A's files, `.ownctx/bases/<A>.json`, and record entry still update cleanly
while Template B stages its conflicts without corrupting Template A, `--json` emits one document with per-template
`results[]`, and the process exits `1`. Single-template flags (`--to`, `--var`) refuse with exit `2` when targeting 2+
templates.

### Version resolution by source

`upgrade` moves each template independently of the CLI, using the pin recorded in `.ownctx/record.json` or
`.ownctx/record.local.json`:

- **npm template**: updates to the latest version in the recorded major. If a newer major exists, `upgrade` reports it;
  pass `--to <version>` or `--to latest` to cross majors. npm runs from the project root so your `.npmrc` applies.
- **Git or local folder template**: a Git template moves to the head commit of its tracked ref (a pinned commit hash
  stays put), and a local folder moves to its current files. Neither accepts `--to` (`TO_UNSUPPORTED`).
- **Non-official templates**: if the update adds, changes, or removes non-Markdown files (or Rulesync scripts, hooks, or
  tool configs), `upgrade` lists those changes before confirmation; under `--yes`, also pass `--trust`. If no such
  file changed, no extra prompt appears.
- **Range and version errors**: if the target manifest's `ownctx` range excludes the running CLI, `upgrade` exits with
  `CLI_RANGE` and prints the required `npx ownctx@<version> upgrade` command. Unknown `--to` versions exit with
  `UNKNOWN_VERSION`; majors with no published version exit with `NO_VERSION_IN_MAJOR`.

For CI update checks, run `npx ownctx upgrade --dry-run --json`. It writes nothing and exits `0` whether or not an
update exists, reporting `report.template.recorded`, `target`, `latest`, and (when another CLI version is required)
`command` (or `results[]` when upgrading multiple templates). Unreachable non-official npm packages exit `1` with
`VERSION_LOOKUP`.

## How 3-way merge reconciliation works

`upgrade` (as well as `reconfigure`, `module add`, `module remove`, and `mode`) compares `.ownctx/bases/<id>.json`,
your current file on disk, and the new template render:

| File state                        | Behavior                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| Unedited (matches base)           | Replaced by the new template version                                                  |
| Edited without overlap            | Merged in place with `git merge-file`, preserving line endings                        |
| Edited with overlap on same lines | Live file stays untouched; conflicted merge stages under `.ownctx/conflicts/`         |
| New template path already on disk | Merged over an empty base; staged if it conflicts                                     |
| Binary file                       | Never merged; unedited is replaced, edited stages as a conflict                       |
| Deleted by your project           | Left deleted                                                                          |
| Dropped by template               | Removed (with unedited generated copies) if unedited; edited copies stay under `Kept` |
| Shared JSON / JSONC config        | Merged entry by entry (tracked entries updated/removed; user & other templates kept)  |

- **Missing or altered `.ownctx/bases/<id>.json`**: if a template's base is missing, invalid, or fails its SHA-256 hash
  check, `upgrade` warns and merges from an empty base so no local edit is overwritten. Pure reformatting or CRLF
  checkout still matches the canonical hash.
- **New or removed variables**: new variables take `--var`, then folder detection, then the manifest default (refusing
  if required with no default). Variables removed from the template drop from the template's record entry.
- **Mode `native` vs `rulesync`**: native harness-format templates rendered on their own harness write directly
  without Rulesync. `rulesync` or converted templates validate with `rulesync --dry-run` first; mode `rulesync` runs
  `rulesync generate` after writing, reconciles any coexisting native templates' shared JSON/JSONC entries, and cleans
  up dropped features in `rulesync.jsonc` (syncing `rulesync.local.jsonc` in `--generated ignore`, or diff-cleaning
  dropped global copies via `.ownctx/generated.json` `templates[]` ownership in `--scope user` scope).
- **Project files and record checks**: files your project created on its own stay untouched, and
  `.ownctx/setup/<id>/setup.md` and `.ownctx/setup/<id>/<module>.md` are never recreated on `upgrade`. If a record came
  from a newer `ownctx` version, `upgrade` warns when the schema still matches and refuses (`NEWER_RECORD`) otherwise.

## Resolve staged conflicts

When an upstream change overlaps your local edits (or when `uninstall --yes` preserves locally edited files), `ownctx`
writes all non-conflicting changes, leaves conflicting live files intact, writes `.ownctx/conflicts/files/<path>` beside
`.ownctx/conflicts/PROCEDURE.md`, and exits `1`:

```text
Stages .rulesync/rules/oc-core.md: its merge conflicts, staged in .ownctx/conflicts/files/.rulesync/rules/oc-core.md.
```

1. Open `.ownctx/conflicts/PROCEDURE.md` in your AI coding agent (or inspect `.ownctx/conflicts/files/<path>` manually).
2. Resolve each conflict block, write the resolved result over your live file, and delete the staged copy.
3. Delete `PROCEDURE.md` once `.ownctx/conflicts/files/` is empty.

While any file remains in `.ownctx/conflicts/files/`, every writing command refuses and names the staged files. Pass
`--force` to clear stale conflicts before writing.

## Promote or demote persistence with `ownctx persist`

Move templates between personal gitignored `.ownctx/record.local.json` and team-committed `.ownctx/record.json` without
losing edits or bases:

```sh
npx ownctx persist committed template-author --yes
npx ownctx persist gitignored --all --yes
```

`persist` moves each selected template entry between `.ownctx/record.local.json` and `.ownctx/record.json` (deleting
whichever record file becomes empty), updates the `# Generated by ownctx` block in `$GIT_COMMON_DIR/info/exclude`, and
prints the exact next-step `git add` or `git rm --cached` commands without running destructive Git mutations. Demoting
only a subset of committed `rulesync` templates while committed `rulesync.jsonc` remains is refused so shared
`.rulesync/` sources stay consistent.

## Uninstall templates

Remove one, several, or all installed templates' files, unmodified generated copies, and `ownctx` metadata while
preserving user-owned and remaining-template-owned entries in shared configs and fenced files:

```sh
npx ownctx uninstall --dry-run                  # preview deletions, reverse merges, and warnings
npx ownctx uninstall --diff                     # preview unified diffs before deleting
npx ownctx uninstall template-author --yes      # safe-by-default: preserves & stages local edits (exit 1)
npx ownctx uninstall --all --discard-edits -y   # delete locally modified template files too (exit 0)
npx ownctx uninstall --scope user               # uninstall user-scope template(s)
```

`ownctx uninstall` handles each file category against `.ownctx/bases/<id>.json`:

| File or artifact                                                          | Behavior                                                                                                                    |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Unedited template-owned file (`current === base`)                         | Deleted (unless another installed template still owns a shared entry)                                                       |
| Locally modified template-owned file (`current !== base`)                 | Default on `--yes`: kept on disk and staged in `.ownctx/conflicts/` (exit `1`). With `--discard-edits` / `--force`: deleted |
| Shared JSON / JSONC (`merge` entries and Rulesync shared configs)         | Reverse-merged so user and other templates' entries stay intact (never whole-deleted in `--scope user`)                     |
| Rulesync fenced blocks (`<!-- Generated by Rulesync -->`, exclude blocks) | Stripped only when no other `rulesync` template remains (deleting the file only if whitespace remains)                      |
| Unmodified generated copies (`rulesync` mode)                             | Deleted when no remaining template owns them (via local targets in project scope or `.ownctx/generated.json` in user scope) |
| `rulesync.jsonc` and `rulesync.local.jsonc`                               | Recomputed and regenerated when another `rulesync` template remains; removed only when the last `rulesync` template leaves  |
| `.ownctx/` metadata                                                       | Removes only the uninstalled template's entry, base, setup, and exclude entries (removes empty `.ownctx/` when none remain) |

- **Safe-by-default `--yes`**: running `ownctx uninstall --yes` keeps locally modified template-owned files intact on
  disk, stages them under `.ownctx/conflicts/files/<path>` beside an uninstall `PROCEDURE.md`, and exits `1`. Pass
  `--discard-edits` (or `--force`) to delete modified template files without staging, or choose interactively on a TTY.
- **Missing or altered base guard**: if a template's `.ownctx/bases/<id>.json` is missing, invalid, or fails its SHA-256
  hash check, `ownctx uninstall` refuses without deleting project files. Pass `--force` to remove only that template's
  `.ownctx/` metadata with a warning.
- **User-scope safety**: in `--scope user`, `uninstall` never invokes `rulesync generate --delete`, never deletes shared
  user config files, and never prunes `$HOME`, tool-home directories (`$CLAUDE_CONFIG_DIR`, etc.), or shared user roots
  such as `~/.claude`, `~/.codex`, `~/.gemini`, `~/.agents`, or `~/.config`.

## Detach templates

Remove `ownctx` tracking metadata for one, several, or all templates while keeping every rendered file, your local
edits, and `.ownctx/templates/`:

```sh
npx ownctx detach --dry-run          # preview what deletes and stays
npx ownctx detach spec-driven --yes  # detach one template without prompting
npx ownctx detach --all --yes        # detach every installed template
npx ownctx detach --scope user       # preview or detach in user scope
```

Example preview:

```text
Preview (2 delete):
  - delete .ownctx/record.json
  - delete .ownctx/bases/spec-driven.json
  - remove empty .ownctx
Kept:
  .rulesync/ (and rulesync.jsonc)
  your rendered context files
```

- **Deletes**: the detached template's entry in `record.json` or `record.local.json`, its `.ownctx/bases/<id>.json`,
  `.ownctx/setup/<id>/`, its entries from `# Generated by ownctx` in `$GIT_COMMON_DIR/info/exclude`, its ownership in
  `.ownctx/generated.json`, and empty `.ownctx/` when no templates remain.
- **Keeps**: `.ownctx/templates/`, all rendered and generated files, merged shared-config entries, and (in mode
  `rulesync`) `.rulesync/`, `rulesync.jsonc`, and ignore blocks so `rulesync generate` keeps working. If you want
  single-harness native files without Rulesync before detaching, run `npx ownctx mode native --prune --yes` first.
- **Refusals**: exits `1` on missing records (`NO_RECORD`) or unresolved files under `.ownctx/conflicts/files/`
  (`PENDING_CONFLICTS` unless `--force` is passed).
- **After detaching**: `detach` lists any residual `ownctx` mentions in rendered files and prints your package manager's
  uninstall command (such as `npm uninstall ownctx`) without running it. You can run `npx ownctx install` again later.
