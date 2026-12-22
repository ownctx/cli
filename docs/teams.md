# Teams and organizations

Roll out `ownctx` across an organization or mixed-tool engineering team with tool-neutral multi-developer repositories,
user-scope dotfiles portability, zero-dependency private mirroring, private templates, layered `config.json` and
`managed.json` configuration, organization catalogs, and a shared default template. `ownctx` reaches the network only
through `npm` and `git`, so your existing registry, proxy, and Git credential settings apply. For threat scope and
vulnerability reporting, see [Security policy](https://github.com/ownctx/.github/blob/main/SECURITY.md).

## Tool-neutral multi-developer repositories

When contributors on the same repository use different AI coding agents, initialize the repository in `rulesync` mode
with default `--generated ignore`:

```sh
ownctx install --mode rulesync --generated ignore
```

- **Zero committed vendor lock-in**: `ownctx` commits tool-neutral `.rulesync/` sources, `.ownctx/bases/<id>.json`,
  `.ownctx/record.json` (omitting vendor tools in `ignore` mode), and `rulesync.jsonc` (sharing `features` and omitting
  `targets` so `rulesync` defaults to `agentsmd` when no local config exists).
- **Per-developer `rulesync.local.jsonc`**: each developer's active local AI coding agents live in gitignored
  `rulesync.local.jsonc` (with `"gitignoreDestination": "gitexclude"`).
- **Tracked `.gitignore` preservation**: whenever `rulesync.local.jsonc` exists, `ownctx` keeps tracked `.gitignore`
  byte-for-byte untouched and writes local ignore entries to `$GIT_COMMON_DIR/info/exclude` (in both main checkouts and
  linked Git worktrees).

### Contributor onboarding and local switching

After cloning an initialized `rulesync` + `ignore` repository, run `ownctx local` to enable your AI coding agents
without modifying any committed team file:

```sh
ownctx local                  # interactive local agent picker on a terminal
ownctx local cursor --yes     # scripted local agent setup
```

`ownctx local` updates only `rulesync.local.jsonc` and `$GIT_COMMON_DIR/info/exclude`, cleans up unmodified generated
copies of previously active local targets, leaves `.ownctx/record.json`, `.ownctx/bases/`, `.rulesync/`,
`rulesync.jsonc`, and `.gitignore` untouched, and never recreates setup prompts.

### Personal templates alongside team context

Contributors can also install personal templates (including `template-author`) with `--gitignored` inside a team
repository without dirtying `.ownctx/record.json`, `.rulesync/`, `rulesync.jsonc`, or `git status`. See
[Choose a persistence mode](getting-started.md#choose-a-persistence-mode).

### Reconfigure, upgrade, and toggle modules across agents

- **Interactive reconfiguration**: maintainers can run `ownctx reconfigure [template]` on a terminal to re-prompt
  project answers pre-filled from `.ownctx/record*.json` and reconcile via 3-way merge.
- **Cross-agent `upgrade` and `module`**: any developer can run `ownctx upgrade`, `ownctx module add <mod>`, or
  `ownctx module remove <mod>` regardless of which local agents `rulesync.local.jsonc` selects. `ownctx` renders
  `.rulesync/` and `.ownctx/bases/<id>.json` deterministically from committed `.ownctx/record.json`, syncs
  `rulesync.local.jsonc` with updated features, preserves tracked `.gitignore`, and regenerates only that developer's
  local agent files.

## User-scope and dotfiles portability

Manage personal instructions, skills, hooks, and MCP configs across every project on your machine with `--scope user`
(or `-u` / `--user`):

```sh
ownctx install @acme/user-kit --scope user
ownctx upgrade -u
ownctx module add specs -u
ownctx status -u
ownctx uninstall --scope user
```

- **Target directory resolution**: `--scope user` resolves its state root in priority order:
  `OWNCTX_USER_DIR` > user `config.json` `userDir` > `managed.json` `defaults.userDir` > system `config.json` `userDir` >
  `<userConfigDir>/user` (`~/.config/ownctx/user` on Linux, `~/Library/Application Support/ownctx/user` on macOS,
  `%APPDATA%\ownctx\user` on Windows). Passing `--scope user`, `-u`, or `--user` also bypasses project-local
  `node_modules/ownctx` deferral.
- **Persistent `scope: "user"`**: `.ownctx/record.json` stores `"scope": "user"`, so commands run directly inside the
  user-scope directory stay in user scope without repeating `--scope user`.
- **Multi-template and mixed-format support**: install multiple `rulesync` and `native` templates under `--scope user`.
  Native user templates render directly in Liquid at the target directory (supporting declarative `files[].merge`).
  `rulesync`-format templates (`scope: "user"` or `"both"`) default to channel `global`, set `global: true` and
  `delete: false` in `rulesync.jsonc`, and skip `rulesync gitignore` and `--retire-targets`.
- **Portable dotfiles vs machine-local `.ownctx/generated.json`**: `.ownctx/bases/<id>.json` stores only post-render
  template sources so you can track `.ownctx/record.json`, `.ownctx/bases/`, `.rulesync/`, and `rulesync.jsonc` in a
  dotfiles Git repository across machines. Machine-local output paths and ownership (honoring tool-home variables such
  as `CLAUDE_CONFIG_DIR` and `KIRO_HOME`) live in `.ownctx/generated.json` — keep `.ownctx/generated.json` unversioned
  in your dotfiles `.gitignore`.

## Install globally or locally

```sh
npm install -g ownctx   # workstation-wide `ownctx` binary
npm install -D ownctx   # project-pinned `node_modules/.bin/ownctx`
```

Global `ownctx` works in every repository, including non-JavaScript projects without a `package.json`. Inside a project
that declares `ownctx` in `package.json`, the global binary defers to the project's local copy in `node_modules/ownctx`
so lockfile-pinned repositories keep their chosen version (unless `--scope user`, `-u`, or `--user` is passed). Calling
`ownctx` or `./node_modules/.bin/ownctx` directly avoids `npx` on workstations that disable ad-hoc package downloads.

## Configure a private registry or mirror

Point npm to your internal registry or mirror in `.npmrc`:

```ini
registry=https://npm.example.com/
@ownctx:registry=https://npm.example.com/
@acme:registry=https://npm.example.com/
```

`ownctx` runs every `npm` call from the project root, so project `.npmrc`, user `.npmrc`, `npm_config_registry`, and
proxy settings (`proxy`, `https-proxy`, and `noproxy`) apply to `ownctx` itself and private packages.

- **Zero-dependency private mirroring of `ownctx`**: `ownctx` ships as a bundled ESM package with zero runtime
  `dependencies`. Mirror `ownctx` onto your internal npm registry, install it globally or with `npm install -D ownctx`,
  and run `ownctx` directly with zero requests to public npm and no `npx`.
- **Mirroring `rulesync`**: if teams use `rulesync`-format templates, host `rulesync` on your mirror and keep registry,
  proxy, and auth settings in `.npmrc` files (interactive `rulesync` installs ignore `npm_config_*` environment
  variables). Teams using standalone native agent templates in `native` mode need no `rulesync` mirror.
- **Official origin trust**: `@ownctx/*` npm packages and canonical `gh:ownctx/*` (`https://github.com/ownctx/*`) Git
  sources count as official across mirrors and private remotes.

## Ship private templates

Distribute internal templates in one of three ways:

```sh
ownctx install @acme/template-kit             # private npm package (uses project .npmrc)
ownctx install gh:acme/templates/kit#main     # private Git repository (uses SSH key or credential helper)
ownctx install ./.ownctx/templates/kit        # in-repo template folder (also listed by `ownctx templates`)
```

Because `git` never prompts during `ownctx` runs, configure an SSH key or Git credential helper for private Git
repositories. Any template outside official `ownctx` origins (`@ownctx/*` and `gh:ownctx/*`) previews its scripts,
hooks, and tool configs before writing; in CI or scripted installs with `--yes`, pass `--trust` after reviewing the
template. See [Templates and authoring](templates/README.md) for authoring and publishing details.

## Configure and distribute settings

`ownctx` reads three optional JSON files at OS-standard paths so developers, teams, and IT/MDM tooling can layer
personal preferences, machine-wide defaults, and optional enforced policies. Run `ownctx docs schema config` and
`ownctx docs schema managed` to print the bundled JSON Schemas, or see
[Configuration files](reference.md#configuration-files) for every field.

### OS configuration paths

| File                   | Linux                                                                    | macOS                                              | Windows                                                            |
| ---------------------- | ------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------ |
| Per-user `config.json` | `$XDG_CONFIG_HOME/ownctx/config.json`, or `~/.config/ownctx/config.json` | `~/Library/Application Support/ownctx/config.json` | `%APPDATA%\ownctx\config.json`                                     |
| System `config.json`   | `/etc/ownctx/config.json`                                                | `/Library/Application Support/ownctx/config.json`  | `%ProgramData%\ownctx\config.json` (fallback `C:\ProgramData`)     |
| Managed `managed.json` | `/etc/ownctx/managed.json`                                               | `/Library/Application Support/ownctx/managed.json` | `%ProgramFiles%\ownctx\managed.json` (fallback `C:\Program Files`) |

`ownctx` only reads these files. Per-user `config.json` rejects unknown keys strictly; system `config.json` and
`managed.json` warn on `stderr` and ignore unknown keys (for forward-compatible MDM rollouts) while still validating
known keys and source syntax.

### Precedence and CI isolation

Effective soft settings resolve from lowest to highest priority:

1. System `config.json`
2. `managed.json` `defaults`
3. Per-user `config.json`
4. Environment variables (`OWNCTX_TEMPLATE`, `OWNCTX_CATALOGS`, `OWNCTX_USER_DIR`, `OWNCTX_OFFICIAL_CATALOG`,
   `OWNCTX_COMMUNITY_CATALOG`)
5. CLI flags

`managed.json` `policy` always enforces on top of every layer and is re-read live on every command with zero caching.
Set `OWNCTX_NO_SYSTEM_CONFIG=1` in CI or isolated builds to skip system `config.json` without bypassing `managed.json`.

### Optional keys and `config.json` combinations

Every key in `config.json` (`$schema`, `template`, `catalogs`, `officialCatalog`, `communityCatalog`, `userDir`) is
optional. Configure only what your team needs:

**Catalogs only** (developers pick from your organization catalogs alongside official templates):

```json
{
  "catalogs": ["gh:acme/ownctx-catalog", "https://git.acme.example/tools/catalog.git#stable"]
}
```

**Template only** (points bare `ownctx install` to a private or unlisted template outside official and community
catalogs):

```json
{
  "template": "@acme/template-kit"
}
```

**Combined** (default template, organization catalogs, and user-scope directory):

```json
{
  "template": "@acme/template-kit",
  "catalogs": ["gh:acme/ownctx-catalog"],
  "userDir": "~/dotfiles/agent-context"
}
```

`catalogs` merges as a deduplicated union across system `config.json`, `managed.json` `defaults.catalogs`, and user
`config.json`. Setting `OWNCTX_CATALOGS` replaces soft catalogs while keeping any `managed.json` `policy.catalogs` on
top.

### Air-gapped official and community catalog toggles

Both built-in catalog roles read from `gh:ownctx/catalog` by default (`officialCatalog` serves verified `ownctx/`
entries; `communityCatalog` serves community entries). Control each role independently in system or user `config.json`,
or via `OWNCTX_OFFICIAL_CATALOG` and `OWNCTX_COMMUNITY_CATALOG` (`false` or `0` disables; `true`, `1`, or a Git URL
overrides a soft `false`):

```json
{
  "officialCatalog": false,
  "communityCatalog": false,
  "catalogs": ["https://git.acme.example/tools/catalog.git#stable"]
}
```

- Disabling only `communityCatalog` fetches `gh:ownctx/catalog` once and exposes verified official entries only.
- Disabling both `officialCatalog` and `communityCatalog` skips `gh:ownctx/catalog` completely (zero public Git calls
  on air-gapped workstations).
- To prevent user settings or environment variables from re-enabling either role, set `policy.officialCatalog: false`
  and/or `policy.communityCatalog: false` in `managed.json`.

### MDM `defaults` and enforced `policy` (`managed.json`)

Deploy one `managed.json` file with your MDM tool to pair overridable `defaults` with optional non-overridable
`policy` constraints:

```json
{
  "defaults": {
    "template": "@acme/template-kit",
    "harnesses": ["claudecode", "codexcli"],
    "mode": "rulesync",
    "generated": "ignore",
    "rulesyncInstall": "global",
    "persistence": "gitignored"
  },
  "policy": {
    "officialCatalog": false,
    "communityCatalog": false,
    "catalogs": ["https://git.acme.example/tools/catalog.git#stable"],
    "allowedSources": ["official", "@acme/", "https://github.com/acme/"],
    "blockedSources": ["gh:untrusted/"],
    "allowedHarnesses": ["claudecode", "codexcli"],
    "allowedModes": ["rulesync"],
    "allowedPersistence": ["committed", "gitignored"],
    "allowedScopes": ["project"],
    "allowNoMetadata": false,
    "allowUntrusted": false
  }
}
```

- **Overridable `defaults`**: provide fallbacks when user config, environment variables, and CLI flags omit a setting.
  Pass `--no-gitignored` to `ownctx install` to override `defaults.persistence: "gitignored"` back to `"committed"`.
- **Choice narrowing and auto-selection**: `allowedHarnesses`, `allowedModes`, `allowedGenerated`,
  `allowedRulesyncInstall`, and `allowedPersistence` narrow interactive pickers to permitted values and auto-select
  when one option remains. Non-compliant flags or writes exit `1` (`POLICY_VIOLATION`) before writing or fetching.
- **Canonical source matching**: `blockedSources` (checked before `allowedSources`) and `allowedSources` accept
  `"official"`, `"local"`, and exact or prefix patterns. `ownctx` strips `@<range>` and `#<ref>`, canonicalizes
  `gh:<org>/<repo>` with GitHub HTTPS/SSH URLs, and treats trailing `/` as a segment boundary. `allowedSources` filters
  template sources only; `policy.catalogs` is always included.
- **Metadata and trust controls**: `allowNoMetadata: false` blocks `--no-metadata` installs so every template stays
  tracked in `.ownctx/`. `allowUntrusted: false` still lets `--dry-run` and `--diff` preview trust items, while
  blocking writes of non-official templates carrying sensitive artifacts even when `--trust` is passed.
- **Scope checks and remediation**: `allowedScopes` enforces scope on write commands while exempting `uninstall`,
  `detach`, and read-only commands (`status`, `templates`, `module list`) so teams can always clean up existing drift.
- **Retroactive drift diagnostics**: when `managed.json` changes retroactively, `ownctx status` never alters installed
  files; it reports non-destructive `POLICY_DRIFT` warnings naming each offending template and rule.

## Declare organization catalogs

Add one or more catalog repositories to `config.json` (with an optional `#<ref>`), or pass `OWNCTX_CATALOGS`
(comma-separated sources) to replace soft catalogs while keeping `managed.json` `policy.catalogs`:

```sh
OWNCTX_CATALOGS="gh:acme/ownctx-catalog" ownctx templates --category backend
```

- Catalogs load only when listing templates (`ownctx templates` or interactive `install` without a `<template>`) or
  resolving official IDs. Explicit npm, Git, or local `install <template>`, `reconfigure`, `module`, `mode`, and
  `upgrade` never fetch catalogs.
- If a catalog fetch fails, `ownctx` falls back to its last cached copy with its timestamp and continues listing
  remaining catalogs.
- Installing from a catalog pins the underlying template source directly in `.ownctx/record.json` (or
  `.ownctx/record.local.json`).

### Host a multi-team catalog with `CODEOWNERS`

Give each team a namespace folder inside your catalog repository and require team review via `.github/CODEOWNERS`:

```text
catalog.json
templates/
  platform/rulesync/api.json
  mobile/rulesync/app.json
  mobile/claudecode/app.json
  data/rulesync/pipelines.json
.github/CODEOWNERS
```

```text
/catalog.json         @acme/platform
/templates/platform/  @acme/platform
/templates/mobile/    @acme/mobile
/templates/data/      @acme/data
```

Define shared categories in `catalog.json`, point each entry at its team's source (`@acme/template-api` or
`gh:acme/templates/app`), and place format ports (such as `claudecode`) under the matching format folder with the same
template ID. When adapting the catalog validation workflow from [Templates and authoring](templates/README.md), drop
the public `namespace` PR-author check and rely on `CODEOWNERS` with branch protection.

## Set a default template

When bare `ownctx install` runs in an uninitialized directory, `ownctx` checks in order:

1. Explicit `<template>` on the command line (`ownctx install <template>`).
2. `OWNCTX_TEMPLATE` in the environment.
3. `template` in per-user `config.json`.
4. `defaults.template` in `managed.json`.
5. `template` in system `config.json`.
6. Interactive picker (showing official templates first as `<id> [official]`); under bare `--yes` with no default
   configured, auto-selects when one allowed template exists or asks you to name a template or configure `config.json`.

Any valid `install` source works (`ownctx/spec-driven`, `@acme/template-kit`, or `gh:acme/templates/kit#main`).

- **Interactive picker deduplication**: when the configured default matches an official ID or catalog entry,
  interactive `ownctx install` shows it once at the top labeled `(default)` (or `(default · official)`).
- **Unlisted default visibility**: when the configured default points outside official and catalog entries,
  `ownctx templates` lists it under catalog `default`.
- **Scripted `--yes` installs**: for non-official default templates carrying scripts, hooks, or tool configs, pass
  `--trust` with `--yes` after reviewing the template. Under `managed.json` `policy.allowUntrusted: false`, writes are
  refused even with `--trust`.
