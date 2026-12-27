# Author a template

Every `ownctx` template shares the same folder structure, manifest model, format-agnostic modules, variable system,
Liquid rendering, and 3-way upgrade behavior. For format-specific file rules, see [Template formats](formats.md); for
every schema field, see [Manifest reference](manifest.md); for CLI command examples and disk impact, see
[CLI commands](https://github.com/ownctx/cli/blob/main/docs/commands.md) (or run `npx ownctx <command> --help`); to
read any guide or schema from the CLI, run `npx ownctx docs` or `npx ownctx docs schema`.

## Folder layout

A template folder holds:

```text
my-template/
├── manifest.json   # id, version, format, and optional scope, ownctx, rulesync, setup, modules, variables, files
├── files/          # Liquid templates rendered to the output root (at least one file)
├── partials/       # optional Liquid fragments called via {% render %}
├── layouts/        # optional Liquid layouts called via {% layout %}
├── setup.md        # optional setup prompt declared by manifest.setup
└── setup/          # optional per-module setup prompts declared by modules.<name>.setup
```

- `files/` renders under `.rulesync/` for `rulesync` templates or at the output root for native agent templates.
- `partials/` and `layouts/` are never rendered on their own.
- `scope` (`"project"`, `"user"`, or `"both"`, defaulting to `"project"`) controls where the template installs:
  installing a `project` template with `--scope user` (or `-u`) or a `user` template in a project refuses unless
  `--force` is passed. Test either layout with `npx ownctx render <source> --out <dir> --scope <project|user>`
  (defaulting to `"user"` when `manifest.scope` is `"user"`, else `"project"`).
- When `manifest.setup` names a file (such as `setup.md`), `ownctx` renders it to `.ownctx/setup/<id>/setup.md` on the
  first `install` only (outside `.ownctx/bases/<id>.json`, never recreated on re-runs or upgrades).
- When `modules.<name>.setup` names a file (such as `setup/<name>.md`), `ownctx` renders it to
  `.ownctx/setup/<id>/<name>.md` whenever `<name>` transitions from off to on (`install` or
  `ownctx module add <name>`), outside `.ownctx/bases/<id>.json` and `--trust`. Already-enabled modules never recreate
  it on re-install, `module add`, or `upgrade`, and `ownctx module remove <name>` or `ownctx detach` cleans it up if
  still present.
- Point `"$schema"` in `manifest.json` at `schemas/manifest.json` from the `ownctx` package for editor completion.
- Only `id`, `version`, and `format` are required in `manifest.json`. `scope` (defaults to `"project"`), `ownctx`
  (optional CLI compatibility range; skipped when omitted), `rulesync`, `setup`, `modules`, `variables` (defaults to
  `{}`), and `files` (defaults to `[{ "source": "" }]`, rendering every file under `files/` 1:1) may all be omitted for
  simple templates.

If `manifest.ownctx` is declared and the running CLI falls outside that semver range, `ownctx` refuses before reading
the rest of the manifest and prints the `npx ownctx@<version>` command required to render the template. If
`manifest.rulesync` is declared on a `rulesync` template, `ownctx` uses it as the default install spec when Rulesync is
missing and warns without blocking if an installed Rulesync copy falls outside it.

## File entries and overlays

`files` in `manifest.json` is optional (defaulting to `[{ "source": "" }]`). When declared explicitly, `files` is an
ordered list and must cover every file under `files/`. Each file under `files/` takes the first entry whose `source`
matches it (a file path, a directory ending with `/`, or `""` for everything). Put specific entries first and
`{ "source": "" }` last: because matching stops at the first hit, putting `{ "source": "" }` first would catch every
file and leave later entries unmatched. `ownctx` refuses empty `files/` folders, unmatched files under `files/`, and
entries that match no file.

Use `path` on a file or folder entry to remap its destination—for example, to avoid placing a live `CLAUDE.md` at your
template root, relocate a folder between project and user scopes (`"path": ""` maps a subfolder straight to the output
root), or ship mode-specific overlays under opposite `when` conditions—and `merge` on file entries to merge shared
JSON/JSONC files entry by entry while preserving user keys and comments
([Template formats](formats.md#declarative-json-merging)):

```json
"files": [
  { "source": "root/CLAUDE.md", "path": "CLAUDE.md" },
  { "source": "claude-skills/", "path": ".claude/skills", "when": "ownctx.scope == \"project\"" },
  { "source": "claude-skills/", "path": "skills", "when": "ownctx.scope == \"user\"" },
  { "source": "rules/repo.md", "path": "rules/channel.md", "when": "ownctx.rulesync.channel == \"repo\"" },
  { "source": "rules/global.md", "path": "rules/channel.md", "when": "ownctx.rulesync.channel == \"global\"" },
  { "source": "" }
]
```

## Format-agnostic modules

Modules are optional bundles of files, shared JSON/JSONC entries, and variables that users turn on at `install` or
later with `npx ownctx module add <module>` and `npx ownctx module remove <module>` ([Optional modules](https://github.com/ownctx/cli/blob/main/docs/modules.md)).

Modules work identically across `rulesync` and native agent formats and accept any file path: skills, rules,
subagents, commands, checks, workflows, TOML/YAML configs, or shared JSON/JSONC configuration files (such as
`hooks.jsonc`, `models.jsonc`, `.claude/settings.json`, `.mcp.json`, `.agents/hooks.json`, or `.codex/hooks.json`).

### Combine `module` and `when`

A `files[]` entry can declare `module`, `when`, or both together. When both are present, `ownctx` treats them as a
logical AND—the file renders if and only if the module is active and the `when` expression evaluates to `true`:

```json
{
  "modules": {
    "ci": { "description": "CI workflow commands and check rules" },
    "hooks": { "description": "Stop hook and helper script" }
  },
  "files": [
    { "source": "commands/ci-check.md", "module": "ci" },
    { "source": "workflows/release.js", "module": "ci", "when": "ownctx.mode == \"rulesync\"" },
    {
      "source": ".claude/settings.json",
      "module": "hooks",
      "merge": { "hooks": { "*": "items" }, "*": "keyed" }
    },
    { "source": "" }
  ]
}
```

Existing templates that gate a file with `when: "ownctx.modules contains \"ci\" and ownctx.mode == \"rulesync\""` behave
the same way. Inside any rendered file, check `ownctx.modules` directly:

```liquid
{%- if ownctx.modules contains "ci" %}
- Run `/ci-check` before opening a pull request.
{%- endif %}
```

### Module-scoped variables

Set `"module": "<name>"` on a variable declaration when only that module reads it. `install` and `ownctx module add`
prompt for it only while that module is enabled, and `ownctx module remove` drops it from `.ownctx/record*.json`.

### Per-module setup prompts

Set `"setup": "setup/<name>.md"` on a module in `manifest.json` to ship a one-shot onboarding prompt rendered with
Liquid (including `partials/` and module variables) to `.ownctx/setup/<id>/<name>.md` when the module is first enabled
on `install` or `ownctx module add <name>`. Setup-only modules may declare zero `files[]` entries and ship only `setup`.
Static validation checks every declared `modules.<name>.setup` file alongside `manifest.setup` and `files/` before
writing anything.

## Variables

Declare every variable your Liquid files, paths, `when` expressions, and computed values read (except built-in values
under `ownctx`). Never declare a variable named `ownctx`: that namespace is reserved.

### Prompted variables

A non-computed `string`, `folder`, `number`, `boolean`, or `list` variable accepts user input via `--var <name>=<value>`
(single line, at most 200 characters). Non-computed `string` and `folder` variables also prompt interactively during
`install` and `reconfigure`:

```json
"variables": {
  "prefix": {
    "type": "string",
    "pattern": "^[a-z][a-z0-9-]{0,19}$",
    "patternMessage": "lowercase letters, digits, and hyphens starting with a letter",
    "question": "Context prefix",
    "default": "{% if ownctx.project.name != \"\" %}{{ ownctx.project.name }}{% else %}app{% endif %}",
    "description": "Prefix for rules and skills."
  },
  "specsFolder": {
    "type": "folder",
    "question": "Specs folder",
    "default": "specs",
    "detect": {
      "paths": ["specs", "docs/specs"],
      "names": "^(?:specs|specifications?)$"
    },
    "module": "specs",
    "description": "Where living specs live."
  }
}
```

- `default` may read `ownctx.project.name` (the project folder name sanitized to lowercase letters, digits, and single
  hyphens, starting with a letter, up to 20 characters, or empty if nothing remains). Static validation refuses a
  `default` reading any other variable.
- `folder` values must stay inside the project and outside `.git`, `.rulesync`, and `.ownctx`. When `detect` is set,
  `install` proposes the first existing path in `paths`, else the first match for `names` under `docs/`, `doc/`, or the
  project root, else `default`.
- Failed constraints exit `2` and print the variable name and `patternMessage`.

### Computed variables

A variable with `value` computes its value from `ownctx.*`, user answers, and earlier computed variables in manifest
order (and takes no `default`). A `string` `value` is a Liquid template; a `boolean` or `list` `value` is a Liquid
expression:

```json
"hasReview": {
  "type": "boolean",
  "value": "ownctx.modules contains \"review\"",
  "description": "Whether the review module is installed."
}
```

## Built-in `ownctx` values

Every render provides these read-only values under `ownctx` without manifest declaration:

| Name                           | Type    | Value                                                                                               |
| ------------------------------ | ------- | --------------------------------------------------------------------------------------------------- |
| `ownctx.format`                | string  | Template manifest's `format`                                                                        |
| `ownctx.scope`                 | string  | Target scope: `project` or `user`                                                                   |
| `ownctx.mode`                  | string  | Repository mode: `rulesync` or `native`                                                             |
| `ownctx.rulesync.channel`      | string  | `repo` or `global` in mode `rulesync`; empty in mode `native`                                       |
| `ownctx.generated`             | string  | `ignore` or `commit` in mode `rulesync`; empty in mode `native`                                     |
| `ownctx.modules`               | list    | Active module IDs                                                                                   |
| `ownctx.harnesses`             | list    | Selected AI coding agents, each holding `id` (canonical lowercase target or native format ID)       |
| `ownctx.layout.rootFile`       | string  | Root file the agent edits (`rulesync` format only)                                                  |
| `ownctx.layout.rootPerRule`    | boolean | Whether each root rule has its own root file (`rulesync` format only)                               |
| `ownctx.layout.rootRule`       | string  | File holding the context's core rule (`rulesync` format only)                                       |
| `ownctx.layout.projectFile`    | string  | File holding the project rule (`rulesync` format only)                                              |
| `ownctx.layout.rulesFolded`    | boolean | Whether rules fold into the root file (`rulesync` format only)                                      |
| `ownctx.layout.ruleFile`       | string  | Scoped rule path template with `<name>` placeholder; empty when rules fold (`rulesync` format only) |
| `ownctx.layout.skillsFolder`   | string  | Directory where the agent edits skills (`rulesync` format only)                                     |
| `ownctx.layout.hooksPath`      | string  | Hooks config file path; empty when the agent supports no hooks (`rulesync` format only)             |
| `ownctx.layout.contextEntries` | list    | Top-level files and folders owned by the rendered context (`rulesync` format only)                  |

`ownctx.layout` is populated only for `rulesync`-format templates (pointing under `.rulesync/` in mode `rulesync`, and
derived automatically from `rulesync`'s generated paths in mode `native`, falling back to `AGENTS.md` with folded rules
and `.agents/skills`). Static validation refuses `ownctx.layout.*` references in native-format templates and unknown
keys under `ownctx`.

## Liquid syntax, partials, and layouts

`ownctx` renders files, paths, `when` expressions, `setup` prompts, and computed values with LiquidJS under
`strictVariables`. Before writing anything, static validation checks syntax, declared variables, and `ownctx.*` keys
across every template file regardless of active modules. Partials and layouts receive arguments from callers and check
undefined variables at render time.

- **Whitespace**: start tag lines with `{%-` right after a content line and close with `%}` (avoid `-%}`, which strips
  the next line's indentation).
- **Emptiness**: test explicitly with `x != ""` or `x.size > 0` because `""`, `[]`, and `0` are truthy in Liquid.
- **Partials**: place reusable snippets under `partials/` and pass explicit inputs:
  `{% render "partials/note.liquid", ownctx: ownctx %}`.
- **Layouts**: start a file with `{% layout "layouts/base.liquid" %}` and fill `{% block <name> %}` slots. Gate layout
  files with `module` or `when` in `manifest.json` rather than an outer `if`.
- Relative `./` paths resolve from the calling partial or layout; Liquid reads nothing outside `partials/` and
  `layouts/`.

## Design for `ownctx upgrade`

Once teams adopt your template, they customize rendered files in Git and pull your new versions with
`npx ownctx upgrade` ([CLI commands](https://github.com/ownctx/cli/blob/main/docs/commands.md#upgrade), or run
`npx ownctx upgrade --help`). Design your releases so 3-way merges stay clean:

- **Follow `1.x` compatibility and semver**: set `"ownctx": ">=1.0.0 <2.0.0"` for templates targeting `ownctx` `1.0`, or
  `">=1.1.0 <2.0.0"` when using a manifest or engine feature added in `1.1`. Bump your template's patch version for
  fixes, minor version for additive files or modules, and major version for breaking changes (such as renamed skills or
  removed required variables). On npm, `ownctx upgrade` stays within the recorded major unless users pass `--to`.
- **Keep renders deterministic and idempotent**: avoid timestamps, random IDs, or non-deterministic ordering in rendered
  files. `ownctx` compares each file against `.ownctx/bases/<id>.json` and writes a file only when its content changes,
  so re-running `upgrade` with unchanged content produces zero diff.
- **Understand how `.ownctx/bases/<id>.json` preserves local edits**: every `install` and `upgrade` saves the template's
  exact rendered output in `.ownctx/bases/<id>.json`. On the next `upgrade`, `ownctx` runs a 3-way comparison between
  that saved baseline, the team's current file on disk, and your new render:
  - Unedited files matching `.ownctx/bases/<id>.json` update cleanly.
  - Non-overlapping local edits merge in place via `git merge-file`.
  - Overlapping edits leave the team's live file untouched and stage conflicts in `.ownctx/conflicts/` (exit `1`).
  - Keep headings and paragraphs modular so upstream changes touch focused sections rather than rewriting entire files.
- **Add, change, and remove module files safely**:
  - Adding a new file or shared JSON entry to an existing module creates or merges it on `upgrade` without overwriting
    project entries.
  - Removing a file from your template deletes it on `upgrade` only if unedited; edited copies stay on disk under
    `Kept`.
  - On `ownctx module remove <module>`, `ownctx` refuses without `--force` if any module file (skill or non-skill) was
    edited since `.ownctx/bases/<id>.json`, or if a removed skill folder contains an untracked stray file.
- **Provide defaults for new variables**: if you add a variable in a minor release, give it a `default` (or `detect`
  config) so existing projects upgrade without breaking non-interactive runs. Removed variables drop cleanly from
  `.ownctx/record*.json`.
