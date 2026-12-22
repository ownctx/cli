# Optional modules

A template can group optional files, shared-config entries, and module-scoped variables into named **modules** in its
`manifest.json` ([Manifest reference](templates/manifest.md)). Modules are format-agnostic: any artifact kind (skills,
rules, commands, workflows, agents, hooks, or shared JSON/JSONC entries) works in both `rulesync` and native harness
templates, and file entries can combine `module` with a Liquid `when` condition.

## List modules

Inspect available and active modules per installed template without modifying disk:

```sh
npx ownctx module list
npx ownctx module list --template spec-driven --json
```

## Add a module

```sh
npx ownctx module add specs
npx ownctx module add hooks --yes
npx ownctx module add hooks --template spec-driven --yes
```

Example preview:

```text
Preview (2 create, 3 update):
  + create .rulesync/skills/oc-specs/SKILL.md
  + create .rulesync/skills/oc-specs/templates/README.md
  ~ update .rulesync/rules/oc-core.md
  ~ update .ownctx/bases/spec-driven.json
  ~ update .ownctx/record.json
Then runs:
  rulesync generate
```

- When multiple installed templates declare `<module>`, pass `--template <id>` (or pick interactively on a TTY); when
  only one installed template declares it, `ownctx` resolves that template automatically.
- `module add <module>` re-renders the exact template version, commit, or folder tree pinned in `.ownctx/record.json` or
  `.ownctx/record.local.json` (failing with `UNUSABLE_SOURCE` if unavailable) with `<module>` enabled.
- If the module declares `setup` in `manifest.json`, `module add` renders it to `.ownctx/setup/<id>/<module>.md`
  (outside `.ownctx/bases/<id>.json` and `--trust`) when the module transitions from off to on — including zero-file
  setup-only modules — and prints the prompt path. Re-running `module add` on an already-enabled module never recreates
  the prompt.
- If the module declares variables, `module add` prompts with detected or default values (taken automatically under
  `--yes`) and stores them under `variables` in that template's record entry.
- If `<module>` is not declared by any installed template, `module add` refuses and lists the available modules.
- If the template is non-official and the module adds or changes non-Markdown files or Rulesync scripts, hooks, or
  tool configs, `module add` previews them before confirmation; under `--yes`, also pass `--trust`.
- Core files referencing active modules reconcile against `.ownctx/bases/<id>.json` with a 3-way merge: non-overlapping
  edits merge in place, and overlapping edits stage under `.ownctx/conflicts/` with exit `1`
  ([Upgrade, uninstall, and detach](upgrade.md)).
- In mode `rulesync`, `rulesync.jsonc` sets `preserveUnownedHooks: true` by default so `rulesync generate`
  keeps hooks you wrote manually while tracking its own in `.rulesync-hooks-lock.json`.

## Remove a module

```sh
npx ownctx module remove specs
npx ownctx module remove specs --yes
npx ownctx module remove specs --template spec-driven --yes
```

Example preview:

```text
Preview (3 update, 2 delete):
  ~ update .rulesync/rules/oc-core.md
  ~ update .ownctx/bases/spec-driven.json
  ~ update .ownctx/record.json
  - delete .rulesync/skills/oc-specs/SKILL.md
  - delete .rulesync/skills/oc-specs/templates/README.md
Then runs:
  rulesync generate
```

- `module remove <module>` deletes the module's unmodified files (both skill and non-skill files, plus generated copies
  not owned by another template in mode `rulesync`), deletes any unexecuted `.ownctx/setup/<id>/<module>.md` prompt
  (pruning empty setup directories safely and succeeding cleanly when already deleted), removes tracked entries from
  shared JSON/JSONC files (entries declaring `merge` in `manifest.json`, plus `.rulesync/*.jsonc` and Rulesync native
  shared files) only when no remaining installed template owns them, merges affected core files, and drops the module
  and its variables from `.ownctx/record*.json`.
- Files your team created while using the module (such as specs or change folders) stay untouched.
- If `<module>` is declared but not currently enabled, `module remove` reports nothing to change and writes nothing.
- `module remove` adds no code and skips trust prompts.

### Safety checks on removal

Without `--force`, `module remove` refuses and writes nothing when:

- **Edited module files**: any file owned by `<module>` (skill or non-skill) differs from `.ownctx/bases/<id>.json`.
  Restore the file or pass `--force` to delete it.
- **Stray files in a removed skill folder**: a skill directory being removed contains a file `ownctx` did not write.
  Move or delete the stray file, or pass `--force`. (Shared folders such as `rules/` or `agents/` are never scanned for
  unrelated team files.)

Uncommitted changes, gitignored targets, or running outside Git emit a warning without blocking.

## Modules in mode `native`

- **Native harness-format template on its own harness**: `module add` and `module remove` render directly with no
  Rulesync run and update or remove tracked entries in any JSON/JSONC file declaring `merge` in `manifest.json` while
  keeping other keys, comments, and other templates' entries.
- **`rulesync`-format template in mode `native`**: `module add` and `module remove` generate the harness's files with
  `rulesync` in a temporary folder and merge or remove tracked shared-file entries.
- **Deletion confirmation**: in mode `native`, `module remove <module>` asks for confirmation before deleting files; pass
  `--yes` off a terminal, or `module remove` refuses and deletes nothing.

For the official `spec-driven` template's modules (`decisions`, `specs`, `hooks`, `ci`, and `worktree`), see
[`spec-driven` optional modules](https://github.com/ownctx/catalog/blob/main/official/rulesync/spec-driven/README.md#optional-modules).
