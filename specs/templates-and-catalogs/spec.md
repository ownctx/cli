# templates-and-catalogs

Discover, validate, preview, trust-check, and render agent context templates from official IDs, npm packages,
Git repositories, local folders, and catalogs.

## Non-goals

- Executing template scripts, hooks, or lifecycle commands during `install`, `upgrade`, `templates`, `validate`, or `render`.
- Maintaining a hardcoded allowlist of harness-specific front matter or config keys (unknown keys pass through).

## Requirements

### Requirement: Template discovery and source resolution

The system SHALL resolve official templates dynamically from verified `ownctx/` entries in the built-in
catalog (`gh:ownctx/catalog`, indexing official templates such as `spec-driven` and `template-author` hosted
in `gh:ownctx/templates/<format>/<id>` with zero bundled templates in the CLI package), resolve `ownctx/<id>`,
bare `<id>`, npm packages, Git sources, and local folders (rejecting legacy `bundled` / `bundled:<id>`
cleanly), and list available templates via `ownctx templates [word]` with unified `--scope <project|user>` /
`-u, --user`, `--format`, `--category`, `--author`, `--refresh`, and `--json`. `ownctx/<id>` SHALL resolve
strictly against verified `ownctx/` entries (refusing with `POLICY_VIOLATION` when
`policy.officialCatalog: false`, or `UNUSABLE_SOURCE` when disabled/missing without querying npm); bare `<id>`
SHALL check verified `ownctx/` entries first when `officialCatalog` is enabled — failing closed with an
actionable error directing unscoped npm users to `npm:<id>` if the official catalog is unreachable with no
cached snapshot, and falling through to unscoped npm only when the catalog was read from network or cache
without `<id>` or when `officialCatalog` is disabled — running `checkSourceAllowed` on the resolved concrete
source before fetching/cloning and pinning the concrete Git/npm source. Bare non-interactive
`ownctx install --yes` with no configured `template` SHALL auto-select when exactly one allowed template
exists or refuse cleanly (`MISSING_TEMPLATE`) naming `ownctx install <template>` and `config.json`. Both
`ownctx templates` and interactive `ownctx install` SHALL order verified official entries first (right after
any promoted configured `(default)`), render `<id> [official]` in the interactive picker and a styled
`[official]` badge on TTY (`official` off-TTY, `official: true` in `--json`) with `ownctx install <id>` as
the install command, support `--author ownctx`, honor `officialCatalog` and `communityCatalog` controls
(role-isolating `ownctx/` vs non-`ownctx/` entries, rejecting spoofed `ownctx/` entries pointing outside
`ownctx` as skipped, and performing zero network fetches when both are disabled), deduplicate a configured
default `template` against official and catalog entries (or surface unlisted defaults in `ownctx templates`),
filter template rows and choices by `managed.json` `policy.allowedSources` / `policy.blockedSources`, and
filter non-policy catalog repository URLs by `policy.blockedSources` while always keeping `policy.catalogs`.

#### Scenario: Official catalog discovery, `[official]` UI, and `--scope` filtering

- WHEN a user runs `ownctx templates` (TTY, off-TTY, or `--json`, optionally with `--scope user` / `-u` or
  `--author ownctx`) or interactive `ownctx install`
- THEN verified `ownctx/` official templates (`spec-driven` and `template-author`) appear first (immediately
  after any promoted configured `(default)`), display `<id> [official]` in the picker and `[official]` on TTY
  (`official` off-TTY, `official: true` in `--json`), print `ownctx install <id>`, filter cleanly by declared
  `scope`, and mark any spoofed `ownctx/` entry whose source points outside `ownctx` as skipped without
  promoting it as official.

#### Scenario: Dynamic official route (`<id>` and `ownctx/<id>`) and non-interactive bare `install --yes`

- WHEN a user runs `ownctx install spec-driven`, `ownctx install ownctx/spec-driven`, `ownctx render
  spec-driven`, `ownctx render ownctx/spec-driven`, or bare `ownctx install --yes` without `settings.template`
- THEN `ownctx/<id>` resolves strictly against verified `ownctx/` catalog entries (refusing with
  `POLICY_VIOLATION` when `policy.officialCatalog: false` or `UNUSABLE_SOURCE` when disabled/missing without
  querying npm), bare `<id>` checks verified `ownctx/` entries first and fails closed directing unscoped npm
  users to `npm:<id>` if unreachable with no cached snapshot, managed source policy runs on the resolved
  concrete source before fetching, resolved official entries pin to their concrete Git/npm source, and bare
  `ownctx install --yes` auto-selects when exactly one allowed template exists or refuses (`MISSING_TEMPLATE`)
  naming `ownctx install <template>` and `config.json`.

#### Scenario: Interactive picker deduplication and unlisted default template in `ownctx templates`

- WHEN `settings.template` matches an official template ID or the `source` of a declared catalog entry
- THEN interactive `ownctx install` lists that template once at the top labeled `(default)` (preserving
  catalog metadata and format verification) without a duplicate entry; AND when `settings.template` points to
  an unlisted template outside official templates and catalogs, `ownctx templates` includes a row for it with
  catalog `"default"` and its exact `ownctx install` command.

### Requirement: Manifest and template validation

The system SHALL validate every template's `manifest.json` (requiring `id`, `version`, and a valid lowercase `format` — suggesting `rulesync` and copied Rulesync targets in JSON Schema completion without blocking unlisted lowercase harness IDs — while allowing `scope` (`"project" | "user" | "both"`, default `"project"`), `ownctx`, `rulesync`, `setup`, `modules` (with optional per-module `setup` prompt paths), `variables` (default `{}`), and `files` (default `[{ source: "" }]`, exhaustive when explicitly declared) to be omitted across all formats, with optional declarative `merge` on file entries and optional `path` relocation on both file and folder entries), static Liquid syntax and declared variable references across template files, `manifest.setup`, and every declared `modules.<name>.setup` (exposing `ownctx.scope`, rejecting missing prompt files and `ownctx.layout.*` references in native-format templates), and path containment inside the target folder before writing files, rendering all template files (including front matter) through one pure-Liquid pipeline without per-harness adapters, vendor content checks, or blocking unknown `.rulesync/` paths.

#### Scenario: Invalid template manifest or undefined variable

- WHEN a template manifest fails schema validation (including a missing or non-lowercase `format`, invalid `scope`, invalid `ownctx` or `rulesync` semver range, invalid `setup` or `modules.<name>.setup` path, or `merge` declared on a folder entry), or a declared `setup` or `modules.<name>.setup` file is missing, or an explicit `files` list leaves a file under `files/` uncovered, or `files/` is empty, or a template or setup file references an undeclared variable, or a native-format template references `ownctx.layout.*`, or a rendered path escapes the target root
- THEN the system refuses before writing any files and exits `1`.

#### Scenario: Dual-scope template with folder path relocation and scope guard

- WHEN a template declares `scope: "both"` (or `scope: "user"`) and uses `ownctx.scope` in `files[].when` and folder-level `path` relocation (e.g. mapping `files/claude-skills` to `.claude/skills` in project scope and `skills` in user scope)
- THEN schema validation, static template checking, and rendering succeed for both scopes, and attempting to install a `scope: "project"` (or omitted-scope) template with `--user` or a `scope: "user"` template in project scope refuses cleanly unless `--force` is passed.

#### Scenario: Minimal manifest omitting optional keys

- WHEN a template (in `rulesync` or any native lowercase format) declares only `id`, `version`, and `format` in `manifest.json` (omitting `scope`, `ownctx`, `variables`, and `files`) with one or more files under `files/`
- THEN the system defaults `scope` to `"project"`, skips the CLI compatibility range check, defaults `variables` to `{}` and `files` to `[{ source: "" }]`, and renders every file under `files/` 1:1 under the format's output root; declaring an explicit `files` list continues to enforce exhaustive coverage of `files/` and an empty `files/` folder is still refused.

#### Scenario: Pure-Liquid native rendering with arbitrary harness paths and formats

- WHEN an author creates a native template for any lowercase harness ID (such as `codexcli`, `antigravity-cli`, `claudecode`, `openclaw`, `hermesagent`, `windsurf`, or `orca`) containing `.codex/config.toml`, `.agents/workflows/run.md`, `SOUL.md`, `config.yaml`, or `openclaw.json`
- THEN the system renders every file in pure Liquid with zero path allowlist, format-list, or vendor schema refusals.

#### Scenario: Non-blocking rulesync kind check for future Rulesync features

- WHEN a `rulesync`-format template renders a file under `.rulesync/` outside the built-in Rulesync kinds
- THEN `ownctx` does not block it at render time and lets the installed Rulesync binary validate it during dry-run/generate.

### Requirement: Non-official template trust review

The system SHALL determine official trust by canonical source origin (`@ownctx/<pkg>` npm packages and
canonical `https://github.com/ownctx/<repo>[/...]` / `gh:ownctx/*` Git sources with strict segment
boundaries, never matching `ownctx-evil/*`) and list executable or tool-configuration artifacts before
writing any non-official template — listing every non-Markdown file as `file` for native templates, and
known sensitive kinds/entries plus the same non-Markdown `file` fallback for unknown `.rulesync/` paths on
`rulesync` templates — requiring interactive confirmation or `--trust` alongside `--yes`.

#### Scenario: Scripted install of a non-official template with sensitive artifacts

- WHEN a user runs `ownctx install <non-official-template> --yes` without `--trust` and the template includes sensitive artifacts
- THEN the system refuses without writing and exits `1`; passing `--yes --trust` writes the files.

#### Scenario: Generic non-Markdown trust listing for non-official native templates

- WHEN a user previews or installs a non-official native template containing `.md` files alongside `.sh`, `.mjs`, `.json`, `.toml`, or `.yaml` files
- THEN the trust review lists every non-Markdown file as `file` (and omits plain `.md` files) without per-harness trust key tables or extension heuristics.

### Requirement: Standalone template rendering for authors

The system SHALL render a template's files in its own format into an empty target directory via
`ownctx render <template> --out <dir>` (resolving `ownctx/<id>` and bare `<id>` through the same dynamic
official route and managed source policy as `install`, and supporting `--scope <project|user>` / `-u`,
`--harness <ids>`, `--modules`, `--var`, and `--json` emitting the unified JSON envelope) without creating
`.ownctx/` metadata or invoking Rulesync.

#### Scenario: Standalone `ownctx render` with unified JSON envelope

- WHEN an author runs `ownctx render <template> --out <dir> --json`
- THEN the system renders the template into `<dir>` without `.ownctx/` metadata or Rulesync and prints the
  unified JSON envelope (`ok`, `command`, `applied`, `changes`, `rulesync`, `written`) on `stdout`.

### Requirement: Template validation and shipped authoring documentation

The system SHALL provide `ownctx validate [path]` (default `.`, supporting `--strict` and `--json`) for
deterministic zero-side-effect validation of a template directory (`manifest.json` schema and `ownctx`
range, Liquid syntax, undeclared and unused variables, module consistency, internal path collisions, and
in-memory dry-render across declared scopes, default harnesses, and modules) and `ownctx docs [topic]`
(supporting `schema [manifest|catalog|catalog-entry|config|managed]` and `--json`) reading the shipped
`docs/templates/*.md` and `schemas/*.json` files directly from the installed package (while keeping
repository-only prose `docs/*.md`, `brand/`, and `assets/` out of the npm tarball).

#### Scenario: Validate a template via `ownctx validate`

- WHEN an author or agent runs `ownctx validate <dir>` (optionally with `--strict` or `--json`)
- THEN the system validates `manifest.json`, Liquid syntax, variable references, modules, internal path
  collisions, and an in-memory dry render without writing files, reports structured diagnostics (`severity`,
  `code`, `file`, `message`, `remediation`), and exits `0` when valid (`1` on errors, or on warnings with
  `--strict`; `2` on invalid usage/missing path).

#### Scenario: Read shipped authoring docs and schemas via `ownctx docs`

- WHEN an author or agent runs `ownctx docs`, `ownctx docs <topic>`, or
  `ownctx docs schema [manifest|catalog|catalog-entry|config|managed]` (optionally with `--json`)
- THEN `ownctx docs` lists all available authoring topics and all five schemas (including `catalog-entry`),
  `ownctx docs <topic>` prints the installed package's markdown document directly to `stdout` without a pager,
  `ownctx docs schema` prints the raw JSON Schema (including `schemas/catalog-entry.json`, `schemas/config.json`,
  and `schemas/managed.json`), and `--json` wraps topics or content in the unified JSON envelope.
