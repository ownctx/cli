# Upgrade, uninstall, and detach

Rendered context files belong to your repository or user directory: edit them directly in Git and run them with zero
dependency on `ownctx`. Keep `.ownctx/record.json` and `.ownctx/bases/<id>.json` committed when you want edit-safe
3-way upgrades later, drop `.ownctx/` anytime with `ownctx detach` while keeping every file, or remove a template
cleanly with `ownctx uninstall`.

## What `.ownctx/` stores

- `.ownctx/record.json` — committed record of installed templates (pinned source, format, mode, modules, variables, and
  baseline SHA-256) plus shared `rulesync` settings.
- `.ownctx/record.local.json` — personal gitignored record (fenced in `$GIT_COMMON_DIR/info/exclude`) for templates
  installed with `--gitignored` or moved with `ownctx persist gitignored`.
- `.ownctx/bases/<id>.json` — each template's clean rendered files from your last write (never your local edits), used
  as the 3-way merge base.
- `.ownctx/generated.json` — machine-local ownership of `rulesync --global` outputs in `--scope user` scope (keep this
  file unversioned in dotfiles repositories).
- `.ownctx/setup/<id>/` — one-time template (`setup.md`) and per-module (`<module>.md`) setup prompts, deleted once
  setup finishes.
- `.ownctx/conflicts/` — temporary conflict staging folder (self-ignored via `.gitignore`) created when a merge
  overlaps or `uninstall --yes` preserves locally edited files.
- `.ownctx/templates/` — your team's local templates (never modified or deleted by `ownctx`).

## Inspect state and integrity with `ownctx status`

Run `ownctx status` anytime for a read-only summary without modifying disk:

```sh
npx ownctx status
npx ownctx status --scope user --json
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

`status` checks every committed and gitignored template, local `rulesync.local.jsonc` agents, pending
`.ownctx/conflicts/`, `.ownctx/bases/<id>.json` SHA-256 integrity, Rulesync availability, and any enterprise policy
drift. It exits `0` when healthy and `1` when integrity errors exist.

## Upgrade to a newer template version

Preview upstream changes as unified diffs, then apply them across all installed templates (or name specific IDs):

```sh
npx ownctx upgrade --diff
npx ownctx upgrade
npx ownctx upgrade spec-driven --to latest --yes
```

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

When multiple templates are installed, `upgrade` applies each template independently: if one template stages a conflict,
the other templates still update cleanly and the command exits `1`.

### How versions resolve by source

- **npm template**: updates to the latest version in the recorded major. If a newer major exists, `upgrade` reports it;
  pass `--to <version>` or `--to latest` to cross majors (single template only). npm runs from the project root so your
  `.npmrc` applies.
- **Git or local folder template**: a Git template moves to the head commit of its tracked ref (a pinned commit hash
  stays put), and a local folder moves to its current files.
- **Non-official templates**: if an update adds, changes, or removes scripts, hooks, tool configs, or non-Markdown
  files, `upgrade` previews those items before confirmation (pass `--trust` with `--yes`).
- **CI update checks**: run `npx ownctx upgrade --dry-run --json` to inspect available updates without writing (exits
  `0` whether or not an update exists).

See the [Command guide](commands.md#upgrade) and [CLI reference](reference.md#ownctx-upgrade) for all flags and exit
codes.

## How 3-way merge works

`.ownctx/bases/<id>.json` stores the clean files rendered by your last install or upgrade. When a new version arrives
(or when you run `reconfigure`, `module`, or `mode`), `ownctx` compares that saved base, your current file on disk, and
the new template render so it can preserve your local edits while applying upstream improvements:

| File state                        | Behavior                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| Unedited (matches base)           | Replaced by the new template version                                                   |
| Edited without overlap            | Merged in place with `git merge-file`, preserving line endings                         |
| Edited with overlap on same lines | Live file stays untouched; conflicted merge stages under `.ownctx/conflicts/`          |
| New template path already on disk | Merged over an empty base; staged if it conflicts                                      |
| Binary file                       | Never merged; unedited is replaced, edited stages as a conflict                        |
| Deleted by your project           | Left deleted                                                                           |
| Dropped by template               | Removed if unedited; edited copies stay under `Kept`                                   |
| Shared JSON / JSONC config        | Merged entry by entry (tracked entries updated/removed; user and other templates kept) |

- **Missing or altered base**: if `.ownctx/bases/<id>.json` is missing or fails its hash check, `upgrade` warns and
  merges from an empty base so no local edit is overwritten.
- **New or removed variables**: new variables take `--var`, then folder detection, then the manifest default; removed
  variables drop from the record.
- **Setup prompts and team files**: files your team created stay untouched, and one-time setup prompts are never
  recreated on `upgrade`.

## Resolve staged conflicts

When an upstream update overlaps your local edits (or when `uninstall --yes` preserves locally edited files), `ownctx`
writes all non-conflicting changes, leaves conflicting live files untouched, writes `.ownctx/conflicts/files/<path>`
beside `.ownctx/conflicts/PROCEDURE.md`, and exits `1`:

```text
Stages .rulesync/rules/oc-core.md: its merge conflicts, staged in .ownctx/conflicts/files/.rulesync/rules/oc-core.md.
```

1. Open `.ownctx/conflicts/PROCEDURE.md` in your AI coding agent (or open `.ownctx/conflicts/files/<path>` directly).
2. Resolve each conflict block, write the final file over your live path, and delete the staged copy.
3. Delete `PROCEDURE.md` once `.ownctx/conflicts/files/` is empty.

While any file remains in `.ownctx/conflicts/files/`, writing commands refuse and name the pending files. Pass
`--force` to clear stale conflicts before writing.

## Promote or demote persistence with `ownctx persist`

If you tried a template privately with `--gitignored` and now want to share it with your team, promote it to committed
persistence without losing your edits or merge base:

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

You can also move templates back to personal storage with `npx ownctx persist gitignored --all --yes`. `persist` moves
entries between `.ownctx/record.local.json` and `.ownctx/record.json`, updates `$GIT_COMMON_DIR/info/exclude`, and
prints the exact `git add` or `git rm --cached` commands to run next without running destructive Git operations itself.
See the [Command guide](commands.md#persist).

## Detach vs uninstall

Choose whether you want to keep your rendered files or remove the template completely:

| Question                         | `ownctx detach`                                              | `ownctx uninstall`                                                       |
| -------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| **Rendered context files**       | Kept 100% intact on disk                                     | Unedited template files deleted; edited files preserved by default       |
| **Shared JSON/JSONC configs**    | Kept as-is                                                   | Template entries removed; your entries and other templates' entries kept |
| **`.ownctx/` tracking metadata** | Removed                                                      | Removed                                                                  |
| **Best when**                    | You want to own the files in Git with zero `ownctx` metadata | You no longer want the template in your repository or user config        |

## Uninstall templates

Remove one, several, or all installed templates while keeping your own edits and other templates' shared config entries
safe:

```sh
npx ownctx uninstall --dry-run                  # preview deletions and shared-config edits
npx ownctx uninstall --diff                     # preview unified diffs before deleting
npx ownctx uninstall template-author --yes      # safe default: preserves and stages local edits (exit 1)
npx ownctx uninstall --all --discard-edits -y   # delete locally modified template files too (exit 0)
npx ownctx uninstall --scope user               # uninstall user-scope template(s)
```

| File or artifact                              | Behavior                                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Unedited template-owned file                  | Deleted (unless another installed template owns a shared entry)                                                              |
| Locally modified template-owned file          | Default on `--yes`: kept on disk and staged in `.ownctx/conflicts/` (exit `1`). With `--discard-edits` or `--force`: deleted |
| Shared JSON / JSONC configs                   | Template keys removed; your keys and other templates' keys stay intact                                                       |
| Rulesync generated files and `rulesync.jsonc` | Recomputed when another `rulesync` template remains; removed only when the last `rulesync` template leaves                   |
| `.ownctx/` metadata                           | Removes the template's entry, base, setup, and exclude entries (removes empty `.ownctx/` when none remain)                   |

- **Missing-base guard**: if `.ownctx/bases/<id>.json` is missing or altered, `uninstall` refuses to delete project
  files; pass `--force` to drop only that template's `.ownctx/` metadata.
- **User-scope safety**: in `--scope user`, `uninstall` never deletes shared user config files or home/tool directories
  such as `~/.claude`, `~/.codex`, `~/.gemini`, `~/.agents`, or `~/.config`.

See the [Command guide](commands.md#uninstall) and [CLI reference](reference.md#ownctx-uninstall).

## Detach templates

Drop `ownctx` tracking metadata while keeping every rendered file, your local edits, and `.ownctx/templates/`:

```sh
npx ownctx detach --dry-run          # preview what deletes and stays
npx ownctx detach spec-driven --yes  # detach one template without prompting
npx ownctx detach --all --yes        # detach every installed template
npx ownctx detach --scope user       # preview or detach in user scope
```

```text
Preview (2 delete):
  - delete .ownctx/record.json
  - delete .ownctx/bases/spec-driven.json
  - remove empty .ownctx
Kept:
  .rulesync/ (and rulesync.jsonc)
  your rendered context files
```

- **Deletes**: the detached template's record entry, `.ownctx/bases/<id>.json`, `.ownctx/setup/<id>/`, its entries in
  `$GIT_COMMON_DIR/info/exclude`, its `.ownctx/generated.json` ownership, and empty `.ownctx/` when no templates remain.
- **Keeps**: `.ownctx/templates/`, all rendered and generated files, merged config entries, and (in `rulesync` mode)
  `.rulesync/` and `rulesync.jsonc` so `rulesync generate` keeps working. If you want single-agent native files without
  Rulesync before detaching, run `npx ownctx mode native --prune --yes` first.
- **After detaching**: `detach` lists any remaining `ownctx` mentions in rendered files and prints your package
  manager's uninstall command (such as `npm uninstall ownctx`) without running it. You can run `npx ownctx install`
  again anytime.

See the [Command guide](commands.md#detach) and [CLI reference](reference.md#ownctx-detach).
