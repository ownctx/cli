# Template formats

Every template declares `"format"` in `manifest.json`, selecting the engine `ownctx` uses to validate and render it.
`"format"` accepts `"rulesync"` or any lowercase AI coding agent ID (`^[a-z][a-z0-9-]*$`).

| Format                                                    | Best for                                                                   | `rulesync` required? |
| --------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------- |
| Any lowercase agent ID (`claudecode`, `windsurf`, `orca`) | Single-agent or custom-agent teams wanting native files with no middleware | No (standalone)      |
| `rulesync`                                                | Multi-agent teams targeting any `rulesync` target                          | Yes                  |

See [Author a template](authoring.md) for shared manifest, module, variable, Liquid, and upgrade rules,
[Manifest reference](manifest.md) for the full `manifest.json` schema, and
[CLI commands](https://github.com/ownctx/cli/blob/main/docs/commands.md) (or `npx ownctx <command> --help`) for command
usage.

## Native agent formats (any lowercase ID)

A native-format template ships an AI coding agent's own files directly at the project root, renders every file
(including front matter, TOML, YAML, and JSON) through pure Liquid with zero path allowlists or vendor schema
refusals, and never looks up, installs, or runs Rulesync when installed for that same agent:

```sh
npx ownctx install ./my-claude-template
```

Without a Rulesync opt-in flag (`--mode rulesync`, `--rulesync-install`, `--generated`, or another `--harness`),
`install` targets that agent in mode `native` and skips the agent, mode, and Rulesync prompts (including under `--yes`).
Later `upgrade`, `module add`, and `module remove` commands never invoke Rulesync either unless you switch to mode
`rulesync` with `npx ownctx mode rulesync`.

Any lowercase agent ID works out of the box—whether it matches a canonical Rulesync target (`claudecode`,
`antigravity-cli`, `codexcli`, `openclaw`, `hermesagent`) or an unlisted AI coding agent or agent manager (`windsurf`, `orca`,
`paperclip`, `gemini-cli`), and any file path under `files/` (such as `.codex/config.toml`, `.agents/workflows/run.md`,
`SOUL.md`, `config.yaml`, or `openclaw.json`) renders directly at the project root.

To avoid colliding with your template repository's own root file, or to relocate a folder between project and user
scopes, set `path` on a file or folder entry in `manifest.json` (use `"path": ""` on a folder entry to render directly
at the output root):

```json
{ "source": "root/CLAUDE.md", "path": "CLAUDE.md" },
{ "source": "claude-skills/", "path": ".claude/skills", "when": "ownctx.scope == \"project\"" },
{ "source": "claude-skills/", "path": "skills", "when": "ownctx.scope == \"user\"" }
```

### Declarative JSON merging

By default, every file reconciles via 3-way text merge (`git merge-file`), which covers Markdown, TOML (such as
`.codex/config.toml`), YAML, and JSON5 with unquoted keys. To merge a shared JSON or JSONC file entry by entry while
preserving team entries, other templates' entries, and comments across `install`, `upgrade`, `module add`,
`module remove`, and `uninstall`, declare `merge` on its `files[]` entry in `manifest.json`:

```json
"files": [
  {
    "source": ".claude/settings.json",
    "merge": { "permissions": { "*": "items" }, "hooks": { "*": "items" }, "env": { "*": "keyed" }, "*": "keyed" }
  },
  { "source": ".mcp.json", "merge": { "mcpServers": { "*": "keyed" }, "*": "keyed" } },
  { "source": "openclaw.json", "merge": "json" },
  { "source": "" }
]
```

- `"json"` merges top-level entries by key (equivalent to `{ "*": "keyed" }`).
- A 2-level shape object maps top-level keys (or `"*"` fallback) to `"keyed"`, `"items"`, or a nested key map.
- `merge` is allowed only on individual file entries (refused on folder entries ending with `/` or `""`).
- **How user keys survive**: `ownctx` records the exact keys or array items your template contributes in
  `.ownctx/bases/<id>.json`. On `upgrade`, `module remove`, or `uninstall` (including when a merged file is dropped from
  the next render), `ownctx` updates or removes only those tracked entries that no other installed template owns,
  leaving user keys, coexisting templates' entries, and JSONC comments intact.
- When mixed `rulesync` and `native` templates share a JSON/JSONC file (such as `.claude/settings.json` or `.mcp.json`),
  `ownctx` runs `rulesync generate` and then reconciles every installed native template's tracked entries so `rulesync`
  never overwrites them.

Store secrets in shared JSON files as environment references (`${NAME}`) rather than literal values.

### Native validation refusals

Before writing anything, `ownctx` refuses and prints the file and reason if:

- `manifest.json` fails schema validation (`merge` on a folder entry, invalid `ownctx` or `rulesync` semver range, or
  non-lowercase `format`), `files/` is empty, or an explicit `files[]` list leaves files uncovered or entries unmatched;
- a rendered path escapes the project root (such as a variable containing `..`);
- static Liquid validation finds a syntax error, an undeclared variable, or an `ownctx.layout.*` reference (available
  only in `rulesync` format).

Non-official native templates list every non-Markdown file generically as `file` in the `--trust` preview and omit plain
`.md` files.

## Multi-agent `rulesync` format

A template with `"format": "rulesync"` holds `.rulesync/` sources under `files/`. `ownctx` renders them into
`.rulesync/` (or a temporary folder in mode `native`), validates them with the installed `rulesync` binary via
`--dry-run`, and generates files for each selected AI coding agent (project scope, or `rulesync --global` when `scope` is
`"user"` or `"both"` and `--scope user` / `-u` is passed). In contrast, native user templates (`scope: "user"` or
`"both"` with a native format) render directly in pure Liquid at the user-scope directory with zero `rulesync` dependency.
Preview either scope with `npx ownctx render <source> --out <dir> --scope <project|user>`.

Declare an optional `"rulesync"` semver range in `manifest.json` (for example `"rulesync": ">=45.0.0"`) to name the
tested Rulesync range: `ownctx` uses it as the default install spec when no Rulesync copy is installed and warns without
blocking if an installed copy falls outside it.

### Allowed file kinds

Where a file renders under `.rulesync/` sets its feature and trust behavior:

- **`rules/`, `skills/<name>/`, `subagents/`, `commands/`, `checks/`**: Markdown files (plus supporting scripts or
  assets inside `skills/<name>/`).
- **`workflows/`**: workflow files (for example JavaScript workflows exporting `meta`).
- **`mcp.jsonc`, `permissions.jsonc`, `hooks.jsonc`, `models.jsonc`**: shared JSONC files merged entry by entry (MCP
  servers by key, permission rules, hook entries, and model provider or `default` entries) while preserving comments and
  project entries.
- **Future Rulesync paths**: paths under `.rulesync/` outside the built-in kinds are not blocked at render time;
  `ownctx` surfaces any non-Markdown file there as `file` during `--trust` review and lets the installed `rulesync`
  binary validate it during `--dry-run` / `generate`.

If `rulesync` refuses a file during pre-write validation, `ownctx` stops and prints Rulesync's output verbatim. Store
secrets in `mcp.jsonc` as environment references (`${NAME}`) or list them in `envVars`.

### Pure-Liquid front matter and per-agent branching

All `rulesync`-format template files—including YAML front matter—render through pure Liquid. To keep `.rulesync/`
sources agent-neutral across multi-developer repositories using `rulesync.local.jsonc`, emit Rulesync's native
per-target front matter blocks (`claudecode:`, `codexcli:`, `antigravity-cli:`) directly—Rulesync strips unused target
blocks automatically during `rulesync generate` (see
[`rulesync/spec-driven/partials/subagent-front-matter.liquid`](https://github.com/ownctx/templates/blob/main/rulesync/spec-driven/partials/subagent-front-matter.liquid)):

```yaml
---
targets: ["*"]
claudecode:
  model: sonnet
codexcli:
  model: gpt-5
---
```

When a template explicitly branches on `ownctx.harnesses` (such as `hooks.jsonc` or mode-specific overrides), loop over
`ownctx.harnesses` or check `harness.id` in Liquid. Keep hook scripts non-blocking on errors (exiting `0`) so script
failures do not stall a session.

## Cross-format conversion and `--from`

`rulesync` converts templates when a user's target differs from `manifest.format`—for example, running
`npx ownctx install ./my-claude-template --harness codexcli` or `npx ownctx mode rulesync`. `ownctx` renders the
template in its native format, runs `rulesync import --targets <target>` in a temporary folder, and then writes
`.rulesync/` (mode `rulesync`) or generates files for the destination agent (mode `native`).

If `manifest.format` is not a known Rulesync target (such as `windsurf` or `orca`), users select the Rulesync import
target interactively or pass `--from <target>` (`install` and `mode`), which is saved as `importTarget` in
`.ownctx/record*.json`. Cross-format conversion may drop agent-specific keys or unsupported file kinds; the preview
warns once before writing and appends `rulesync import` warnings verbatim (also exposed in `--json` `warnings`) without
blocking. See [CLI commands (`mode`)](https://github.com/ownctx/cli/blob/main/docs/commands.md#mode) (or run
`npx ownctx mode --help`) and
[Modes and Rulesync](https://github.com/ownctx/cli/blob/main/docs/modes.md#switch-modes-or-convert-formats) for mode
switching and `rulesync` lookup rules.
