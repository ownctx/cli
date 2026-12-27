# Optional modules

Templates can group opt-in features — such as specs, hooks, CI checks, or worktree workflows — into named **modules**
in `manifest.json` ([Manifest reference](templates/manifest.md)). Modules keep a base template lean while letting each
repository turn extra capabilities on or off anytime without reinstalling.

Modules work identically across `rulesync` and native agent templates, and can include any mix of rules, skills,
subagents, commands, hooks, shared JSON/JSONC config entries, and module-scoped variables.

## List modules

Inspect available and active modules per installed template without writing to disk:

```sh
npx ownctx module list
npx ownctx module list --template spec-driven --json
```

```text
spec-driven [committed]:
  - hooks [off] — silent after-edit formatter and linter safe-fix hook
  - ci [off] — a pipeline when the project has none; advice when it has one
  - specs [on] — living specs per capability, synced before review and verified against code
  - decisions [off] — one-paragraph records of costly, invisible decisions
  - worktree [on] — isolated Git worktrees for parallel changes across harnesses
```

## Add a module

Enable a module on an installed template:

```sh
npx ownctx module add specs
npx ownctx module add hooks --yes
npx ownctx module add hooks --template spec-driven --yes
```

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

- **Template selection**: if only one installed template declares `<module>`, `ownctx` selects it automatically. If
  multiple templates declare it, pass `--template <id>` or pick interactively on a terminal.
- **Exact pinned source**: `module add` re-renders the exact version, commit, or folder hash recorded in
  `.ownctx/record.json` (or `.ownctx/record.local.json`) with `<module>` enabled.
- **Per-module setup prompts**: if the module declares a `setup` prompt in `manifest.json`, enabling it renders
  `.ownctx/setup/<id>/<module>.md` (even for setup-only modules with no other files) and prints the path. Open your AI
  coding agent, ask it to read and follow that file to finish module-specific wiring, then delete the setup file.
  Re-running `module add` on an already-active module never recreates the prompt.
- **Module variables and trust**: if the module declares variables, `module add` prompts with detected defaults (used
  automatically under `--yes`). For non-official templates, any new scripts, hooks, or tool configs appear in the
  preview before confirmation (pass `--trust` alongside `--yes`).
- **3-way merge on shared files**: core files that reference active modules merge against `.ownctx/bases/<id>.json`.
  Non-overlapping edits merge in place; overlapping lines stage safely under `.ownctx/conflicts/`
  ([Upgrade, uninstall, and detach](upgrade.md#resolve-staged-conflicts)).

## Remove a module

Disable a module and clean up its unmodified files:

```sh
npx ownctx module remove specs
npx ownctx module remove specs --yes
npx ownctx module remove specs --template spec-driven --yes
```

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

- `module remove` deletes unmodified files owned by `<module>`, removes any unexecuted `.ownctx/setup/<id>/<module>.md`
  prompt, removes tracked entries from shared JSON/JSONC configs when no other installed template owns them, merges
  affected core files, and drops the module and its variables from `.ownctx/record*.json`.
- Files your team created while using the module (such as specs or change folders) stay untouched.
- **Safety checks**: without `--force`, `module remove` refuses and writes nothing if any file owned by `<module>` was
  locally edited or if a removed skill folder contains stray files `ownctx` did not write. Restore or move those files,
  or pass `--force` to delete them.

## Modules in `native` mode

- **Native agent template on its own AI coding agent**: `module add` and `module remove` render directly with no Rulesync run and
  update or remove tracked entries in JSON/JSONC files declaring `merge` in `manifest.json`.
- **`rulesync`-format template in `native` mode**: `module add` and `module remove` generate files through `rulesync` in
  a temporary folder and reconcile shared configs.
- **Deletion confirmation**: in `native` mode, `module remove` asks before deleting files; pass `--yes` off a terminal.

See the [Command guide](commands.md#module), [CLI reference](reference.md#ownctx-module), and the official
[`spec-driven` optional modules](https://github.com/ownctx/templates/blob/main/rulesync/spec-driven/README.md#optional-modules).
