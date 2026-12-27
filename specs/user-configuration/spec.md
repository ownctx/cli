# user-configuration

Layered per-user, system-wide, and admin-enforced managed configuration (`config.json`, `managed.json`,
and `OWNCTX_*` environment variables), enterprise policy governance, and private-mirror installation
workflows.

## Non-goals

- Implementing OS-native MDM plist/Registry readers (`com.ownctx.*` macOS profiles or Windows `HKLM`
  registry keys) — MDM tools deploy standard JSON files (`config.json` and `managed.json`) at OS-standard
  paths.
- Replacing real network security boundaries (`.npmrc` registries, corporate proxies, Git SSH/credentials,
  and `CODEOWNERS`) with client-side cryptographic enforcement or sandboxed script execution.
- Automatically modifying or uninstalling already-installed repository templates when `managed.json` policy
  changes retroactively (`ownctx status` reports policy drift non-destructively, and remediation commands
  `uninstall` and `detach` remain allowed so teams can clean up drift deliberately).

## Requirements

### Requirement: Layered user, system, and managed configuration resolution

The system SHALL resolve configuration across three optional OS-standard JSON files and environment
variables in lowest-to-highest soft precedence — system `config.json` (`/etc/ownctx/config.json` on Linux,
`/Library/Application Support/ownctx/config.json` on macOS, `%ProgramData%\ownctx\config.json` with
`C:\ProgramData` fallback on Windows) < `managed.json` `defaults` (`/etc/ownctx/managed.json` on Linux,
`/Library/Application Support/ownctx/managed.json` on macOS, `%ProgramFiles%\ownctx\managed.json` with
`C:\Program Files` fallback on Windows) < per-user `config.json` (`$XDG_CONFIG_HOME/ownctx/config.json` or
`~/.config/ownctx/config.json` on Linux, `~/Library/Application Support/ownctx/config.json` on macOS,
`%APPDATA%\ownctx\config.json` on Windows) < environment variables (`OWNCTX_TEMPLATE`, `OWNCTX_CATALOGS`,
`OWNCTX_USER_DIR`, `OWNCTX_OFFICIAL_CATALOG`, `OWNCTX_COMMUNITY_CATALOG`) < CLI flags — with `managed.json`
`policy` always enforced above all layers, ignoring system `config.json` (but never `managed.json`) when
`OWNCTX_NO_SYSTEM_CONFIG=1` is set. Every soft configuration key (`template`, `catalogs`, `officialCatalog`,
`communityCatalog`, `userDir`) SHALL be optional so `catalogs`-only, `template`-only, and combined
configurations all work cleanly. `catalogs` across system `config.json`, `managed.json` `defaults.catalogs`,
and user `config.json` SHALL merge as a deduplicated union (preserving order from system to user);
`OWNCTX_CATALOGS` SHALL replace soft `catalogs`; and `managed.json` `policy.catalogs` SHALL always remain
included on top. User `config.json` SHALL reject unknown keys strictly, whereas system `config.json` and
`managed.json` SHALL warn on `stderr` and ignore unknown keys (at root and inside `defaults`/`policy`) for
forward-compatible MDM rollouts while still refusing invalid types or invalid source syntax on known keys
(`template` validated as a valid template source including `ownctx/<id>`, `catalogs` entries validated as
git sources). Soft `officialCatalog` and `communityCatalog` SHALL each be a boolean defaulting to `true`
where higher soft layers override lower ones (so user `true` or `OWNCTX_{OFFICIAL,COMMUNITY}_CATALOG=true|1|<git-url>`
can re-enable a system `false`, while `false` or `0` disables that role); `managed.json`
`policy.officialCatalog` and `policy.communityCatalog` SHALL each accept `false` only and unconditionally
disable that built-in role over every soft layer, env var, and declared `catalogs` / `policy.catalogs`.
Disabling only `communityCatalog` SHALL fetch `gh:ownctx/catalog` once and expose verified `ownctx/`
official entries only; disabling both SHALL skip fetching `gh:ownctx/catalog` entirely (zero network calls).
The package SHALL ship generated `schemas/config.json` (from the strict user `config.json` schema) and
`schemas/managed.json` from the same validation schemas and document their fields in `docs/reference.md`.

#### Scenario: Layered config OS paths, precedence, and `OWNCTX_NO_SYSTEM_CONFIG`

- WHEN system `config.json`, `managed.json` `defaults`, user `config.json`, and `OWNCTX_*` environment
  variables each define overlapping keys
- THEN the effective settings follow `system config.json < managed.json defaults < user config.json < env < CLI`,
  the OS paths resolve `/etc/ownctx/`, `/Library/Application Support/ownctx/`, `%ProgramData%\ownctx\config.json`
  (fallback `C:\ProgramData`), and `%ProgramFiles%\ownctx\managed.json` (fallback `C:\Program Files`), and
  setting `OWNCTX_NO_SYSTEM_CONFIG=1` skips system `config.json` without bypassing `managed.json`.

#### Scenario: Forward-compatible unknown keys on system/managed config vs strict user config

- WHEN user `config.json` contains an unknown key
- THEN loading settings refuses naming the unknown key; WHEN system `config.json` or `managed.json`
  contains an unknown key at root, under `defaults`, or under `policy`
- THEN loading settings emits a non-blocking warning naming the file and unknown key, ignores the unknown
  key, and continues applying all valid known keys (still refusing invalid values on known keys).

#### Scenario: `catalogs` deduplicated union, `OWNCTX_CATALOGS` override, and `policy.catalogs`

- WHEN system `config.json`, `managed.json` `defaults.catalogs`, and user `config.json` declare catalogs
- THEN the resolved configuration's catalogs contain their deduplicated union; WHEN `OWNCTX_CATALOGS` is
  set, it replaces soft catalogs while preserving any `managed.json` `policy.catalogs` on top.

#### Scenario: `officialCatalog` and `communityCatalog` soft precedence, env overrides, and `policy.*: false`

- WHEN system `config.json` sets `officialCatalog: false` or `communityCatalog: false` and user `config.json`
  sets `true` (or `OWNCTX_{OFFICIAL,COMMUNITY}_CATALOG=true|1|<git-url>`)
- THEN user config or env overrides the soft system default; WHEN only `communityCatalog` is disabled,
  `gh:ownctx/catalog` is fetched once exposing verified `ownctx/` official entries only; WHEN both are
  disabled, `gh:ownctx/catalog` is never fetched (zero network calls); AND WHEN `managed.json` sets
  `policy.officialCatalog: false` or `policy.communityCatalog: false`, no soft layer, env value, or declared
  catalog can re-enable that role (setting `true` is rejected by schema validation).

#### Scenario: `template` source validation on config load and generated `schemas/config.json` + `schemas/managed.json`

- WHEN a config file or `OWNCTX_TEMPLATE` specifies an invalid template source syntax
- THEN loading settings refuses immediately naming the source and valid source forms; AND
  `schemas/config.json` (strict user schema) and `schemas/managed.json` match the CLI's validation schemas
  and are served by `ownctx docs schema config` and `ownctx docs schema managed`.

### Requirement: Flexible managed presets (`defaults`) and enforced constraints (`policy`)

The system SHALL support a unified `managed.json` containing optional `defaults` (overridable presets for
`template`, `catalogs`, `officialCatalog`, `communityCatalog`, `userDir`, `harnesses`, `mode`, `generated`,
`rulesyncInstall`, and `persistence`) and optional `policy` (non-overridable constraints for
`officialCatalog: false`, `communityCatalog: false`, `catalogs`, `allowedSources`, `blockedSources`,
`allowedHarnesses`, `allowedModes`, `allowedGenerated`, `allowedRulesyncInstall`, `allowedPersistence`,
`allowedScopes`, `allowNoMetadata`, and `allowUntrusted`).
Managed `defaults` SHALL supply fallback values when CLI flags (including `--no-gitignored` on `ownctx install`
to override `defaults.persistence: "gitignored"` back to `"committed"`), recorded answers, and user config do
not specify them. Managed `policy` SHALL be re-read live on every command with zero policy caching: it SHALL
narrow interactive pickers to allowed options, auto-select single-element allowed lists without prompting
when applicable, filter disallowed templates from listings, and refuse non-compliant CLI flags, template
installs, upgrades, module changes, renders, local harness switches, mode switches, persistence moves, or
untrusted non-official template writes with exit `1` (`POLICY_VIOLATION`) before writing or fetching.
`policy.allowedSources` SHALL filter template sources only (never excluding catalog repository URLs or
`policy.catalogs`); catalog repository URLs SHALL be filtered only by `policy.blockedSources` (except
`policy.catalogs`, which are always trusted and included). `policy.allowedScopes` SHALL be checked against
the command's effective target scope (including when running inside a persisted user-scope directory without
`--scope user`) on write-creation/mutation commands while exempting remediation commands (`uninstall`,
`detach`) and read-only commands (`status`, `templates`, `module list`) so teams can always remediate
retroactive drift. `policy.allowUntrusted: false` SHALL allow read-only `--dry-run`/`--diff` previews to
display trust items while refusing writes of non-official templates carrying sensitive artifacts (even when
`--trust` is passed or interactively confirmed) across `install`, `upgrade`, `module add|remove`, and
`render`; `allowUntrusted: true` (or omitted) SHALL preserve normal trust review. Source pattern matching for
`blockedSources` (evaluated before `allowedSources`) and `allowedSources` SHALL support keywords
`"official"` (`@ownctx/*` npm packages and canonical `gh:ownctx/*` / `https://github.com/ownctx/*` Git
sources with strict segment boundaries, never matching `ownctx-evil/*`) and `"local"` (any local folder
path); strip `@<range>` and `#<ref>` before matching; canonicalize `gh:<org>/<repo>[/<path>]` ↔ GitHub
HTTPS/SSH URLs; resolve local paths relative to target root with POSIX `/` separators; treat patterns ending
in `/` as segment prefix matches (stripping optional `npm:` prefix for npm scopes) and patterns not ending
in `/` as exact canonical identity matches; and map stored `TemplatePin` records (`npm`, `git`, `local`)
through the same canonical matcher for `upgrade`, `module`, and `status`.

#### Scenario: Managed `defaults` presets overridable by user config, env, and CLI flags (`--no-gitignored`)

- WHEN `managed.json` declares `defaults` (such as `harnesses: ["copilot"]`, `mode: "native"`,
  `generated: "commit"`, `rulesyncInstall: "global"`, `persistence: "gitignored"`, or `template`)
- THEN `ownctx install --yes` uses those presets as fallbacks instead of built-in defaults (`agentsmd`,
  `rulesync`, `ignore`, `committed`), and explicit user `config.json`, `OWNCTX_*` env vars,
  or CLI flags (including `--no-gitignored` to force `"committed"`) override them cleanly when no `policy`
  restricts them.

#### Scenario: Managed `policy` canonical source allowlist/blocklist, choice narrowing/locking, and remediation exemptions

- WHEN `managed.json` declares `policy` constraints (`allowedSources`, `blockedSources`, `allowedHarnesses`,
  `allowedModes`, `allowedGenerated`, `allowedRulesyncInstall`, `allowedPersistence`, `allowedScopes`,
  `allowNoMetadata: false`, `allowUntrusted: false`, `catalogs`, `officialCatalog: false`, or
  `communityCatalog: false`)
- THEN interactive prompts offer only allowed choices (auto-selecting when exactly one option remains),
  `policy.catalogs` remains fetched even when `allowedSources` restricts template sources to npm scopes,
  canonical equivalents (`https://github.com/evil/kit.git` vs `gh:evil/`, `./dir/../evil` vs `./dir/`,
  `https://github.com/acme-evil` vs `https://github.com/acme/`) match strictly without prefix-boundary or
  alias bypasses, the effective target scope catches user-scope directories even without `--scope user`,
  `allowUntrusted: false` lets `--dry-run` preview trust items while refusing writes even with `--trust`,
  every disallowed write/fetch refuses with `POLICY_VIOLATION` and exit `1` before writing, and `uninstall`,
  `detach`, and `status` remain allowed to inspect and remediate existing drift.

### Requirement: Private registry mirroring and non-`npx` installation workflows

The system SHALL support installing and running the zero-dependency `ownctx` package itself from a private
npm registry or mirror without `npx` (globally or repo-locally via `node_modules/.bin/ownctx` with
automatic global-to-local deferral), emit CLI version-mismatch messages that guide upgrading a global or
local `ownctx` install alongside `npx`, and document user/system/managed configuration, all three config
combinations (`catalogs`-only, `template`-only, combined), MDM deployment, private mirroring, and team
workflows clearly in `docs/teams.md`, `docs/getting-started.md`, and concisely in `README.md`.

#### Scenario: `config.json` combinations (`catalogs`-only, `template`-only, both) in `install`

- WHEN a machine configures `config.json` with `catalogs` only, `template` only (pointing to a private
  template outside official/community catalogs), or both `template` and `catalogs`
- THEN both interactive and `--yes` first-run `ownctx install` resolve and install the expected template
  cleanly (requiring `--trust` under `--yes` for non-official templates with sensitive artifacts).

#### Scenario: Private mirror install of `ownctx` without `npx` and non-`npx`-exclusive version hints

- WHEN `ownctx` is installed into a project from a private `.npmrc` npm mirror (with public npm blocked by a
  refusing proxy) and invoked directly without `npx`, AND when a template requires a newer `ownctx` version
- THEN installing and running the mirrored `ownctx` binary succeeds with zero requests to public npm, and
  version-mismatch errors guide upgrading `ownctx` (globally/locally) in addition to showing the `npx`
  command.

#### Scenario: Enterprise docs structure (`docs/teams.md`, `docs/getting-started.md`, `README.md`, `.rulesync/rules/cli.md`)

- WHEN a developer or platform engineer reads `README.md`, `docs/teams.md`, `docs/getting-started.md`, and
  `.rulesync/rules/cli.md`
- THEN `README.md` highlights team and private-setup readiness concisely (private registries/Git, team
  catalogs, and optional machine configuration) with a clear link to `docs/teams.md`; `docs/teams.md`
  documents system/user/managed configuration (`config.json` and `managed.json` OS paths, optional keys, MDM
  `defaults`/`policy`, and air-gapped `officialCatalog` / `communityCatalog` toggles), catalogs, default
  template, zero-dependency private mirroring of `ownctx` itself, and uses `ownctx` rather than `npx ownctx`
  in team examples; `docs/getting-started.md` clarifies interactive picker vs `--yes --trust` with
  `config.json`; and `.rulesync/rules/cli.md` notes the opt-in `managed.json` enterprise policy carve-out.
