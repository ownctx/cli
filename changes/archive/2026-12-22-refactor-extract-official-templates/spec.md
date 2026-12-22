# extract-official-templates — spec

## Problem

Official `ownctx` templates (`spec-driven` and `template-author`) are currently hosted directly inside
`ownctx/catalog/official/`, coupling template source files, template CI validation, and `CODEOWNERS` rules with
the pure JSON catalog index. Extracting official templates into a dedicated `ownctx/templates` repository lets
`ownctx/catalog` index official and community templates identically while preserving full official provenance,
`[official]` UI badges, trust-review exemptions, and dynamic `ownctx install <id>` resolution, and removes all
legacy `ownctx/catalog/official/` references across every `ownctx` repository.

## Cross-repo requirements

### Dedicated official templates repository (`ownctx/templates`)

- Scenario: Official templates live in `ownctx/templates` under `<format>/<id>/` and pass strict validation
  - WHEN `ownctx/templates` is initialized with `rulesync/spec-driven/` and `rulesync/template-author/`, repository docs (`README.md`, `LICENSE`), `.github/CODEOWNERS`, Dependabot, `title.yml`, and `ci.yml` (`validate` failing if zero `*/*/manifest.json` files match + `ownctx validate --strict`, `zizmor`/`gh-actions-lock`, and `ci` rollup with `needs: [validate, zizmor]`), pushed to `main` with green CI, and protected by a GitHub `protect-main` ruleset (`ci`, `title`, squash-only, linear history, CODEOWNERS review)
  - THEN every template manifest under `*/*/manifest.json` passes `ownctx validate --strict`, `gh actions-lock --verify` passes, `spec-driven/README.md` references `ownctx/templates` (not `ownctx/catalog` as host), `main` CI on GitHub is green, and `protect-main` is active on `ownctx/templates`.

### Pure JSON catalog index (`ownctx/catalog`)

- Scenario: `ownctx/catalog` indexes `ownctx/templates` via `templates/ownctx/` and removes `official/` in two CI-compliant PRs
  - WHEN `ownctx/catalog`'s `protect-main` ruleset (`id: 30236237`) is patched (`"tittle"` → `"title"`), PR 1 updates only `templates/ownctx/rulesync/{spec-driven,template-author}.json` (`source` → `gh:ownctx/templates/rulesync/<id>`) and merges cleanly through the single-namespace PR check, and PR 2 deletes `official/` and `MAINTAINERS.md` and updates `.github/{CODEOWNERS,workflows/ci.yml}`, `README.md`, and `CONTRIBUTING.md`
  - THEN `ownctx templates --refresh --json` against `ownctx/catalog` reports zero `skipped` and zero `unreachable` entries, marks both `spec-driven` and `template-author` as `official: true` with `source: "gh:ownctx/templates/rulesync/<id>"`, neither `official/` nor `MAINTAINERS.md` remains in `ownctx/catalog`, and both PRs pass `ci` and `title`.

### CLI repository legacy cleanup (`ownctx/cli`)

- Scenario: Self-hosted `.ownctx/record.json`, repository rules, and public docs reference `ownctx/templates`
  - WHEN `.ownctx/record.json` migrates `spec-driven` to `gh:ownctx/templates/rulesync/spec-driven` at `ownctx/templates` `main` HEAD, `.rulesync/rules/{project,template-practices}.md` and regenerated `AGENTS.md` / `.agents/` update the template workflow, and affected root and `docs/` markdown files update official template hosting links (while catalog-index docs stay pointing to `ownctx/catalog`)
  - THEN zero `official/rulesync/` or stale "official templates hosted/live in `ownctx/catalog`" references remain in CLI docs, rules, or `.ownctx/record.json`, `ownctx status` passes cleanly, and `markdownlint`, `spellcheck`, `docs:check`, and `context:budget` pass.

- Scenario: CLI unit, feature, command, and E2E tests exercise separate `catalog` and `templates` repositories
  - WHEN all 11 core/command test fixtures and `test/e2e/preview.test.ts` update official template sources to `gh:ownctx/templates/<format>/<id>` and split integration/E2E Git fixtures into separate `catalog` and `templates` bare repositories via `GIT_CONFIG_COUNT=2`
  - THEN `test:core`, `test:commands`, and `test:e2e` pass and zero `catalog/official` references remain under `src/` or `test/`.

- Scenario: Hermetic multi-repo VHS demo tapes regenerate demos with zero personal environment or path leaks
  - WHEN `assets/tapes/setup.mjs`, `assets/tapes/hero.tape`, and `assets/tapes/upgrade.tape` use separate local `../catalog` and `../templates` checkouts (updating the renamed `{{prefix}}-gate` skill path in `setup.mjs`), enforce `OWNCTX_NO_SYSTEM_CONFIG=1`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, and `OWNCTX_*` env scrubbing in both `setup.mjs` (including `git()` and `seedUpgrade()`) and the tapes, set `HOME="$DEMO_DIR/home"` after running `setup.mjs` while pinning the resolved `node` executable (`process.execPath`) in `$DEMO_DIR/bin/npx` so `mise` shims are never broken, configure `GIT_CONFIG_COUNT=2` for `catalog.git` + `templates.git`, and re-record `assets/demo-hero.gif` (`<= 500 KB`) and `assets/demo-upgrade.webp` (`<= 400 KB`) via `VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs`
  - THEN both demo setups and VHS recordings succeed reproducibly without reading host `/etc/ownctx/*`, `~/.gitconfig`, or user `ownctx` config and without exposing local machine paths or usernames in tape scripts or recorded output.

### Organization profile, workspace, and redundant `MAINTAINERS.md` cleanup

- Scenario: Organization profile, security policy, and local workspace reflect the three-repo layout
  - WHEN `ownctx/.github/profile/README.md`, `ownctx/.github/SECURITY.md`, and `ownctx.code-workspace` add `ownctx/templates` and describe `ownctx/catalog` as a pure JSON index
  - THEN all three files accurately reflect `ownctx/cli`, `ownctx/templates`, and `ownctx/catalog` with zero stale `official templates in ownctx/catalog` wording.

- Scenario: Redundant `MAINTAINERS.md` files and references are removed across `ownctx` repositories
  - WHEN `MAINTAINERS.md` is deleted from `ownctx/cli`, `ownctx/catalog` (in PR 2), and `ownctx/templates` (via PR), and all `MAINTAINERS.md` links/comments are removed from `ownctx/cli/README.md`, `ownctx/catalog/{README.md,.github/CODEOWNERS}`, and `ownctx/templates/{README.md,.github/CODEOWNERS}`
  - THEN zero `MAINTAINERS.md` files and zero `MAINTAINERS.md` references remain across `ownctx/cli`, `ownctx/catalog`, `ownctx/templates`, and `ownctx/.github` (outside `changes/`), `@ownctx/maintainers` remains active in `CODEOWNERS`, and `markdownlint`, `spellcheck`, and `docs:check` pass in `ownctx/cli`.

## Non-goals

- Changing CLI runtime logic in `src/` (already supports any `gh:ownctx/<repo>[/...]` as official via `src/core/official.ts` and `src/features/catalogs/catalogs.ts`).
- Keeping a compatibility shim or duplicate copy of `official/` inside `ownctx/catalog`.
- Preserving filtered Git history from `ownctx/catalog` in `ownctx/templates` (clean initial commit chosen).
- Publishing official templates to npm (`@ownctx/*`) or releasing a new `ownctx` CLI npm version.

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Official templates live in `ownctx/templates` under `<format>/<id>/` and pass strict validation | `for m in ../templates/*/*/manifest.json; do npx --yes ownctx validate "$(dirname "$m")" --strict; done && (cd ../templates && gh actions-lock --verify)` and `gh run list -R ownctx/templates --branch main` + `gh api repos/ownctx/templates/rulesets` |
| `ownctx/catalog` indexes `ownctx/templates` via `templates/ownctx/` and removes `official/` in two CI-compliant PRs | `vp run pack && test ! -e ../catalog/official && test ! -e ../catalog/MAINTAINERS.md && OWNCTX_NO_SYSTEM_CONFIG=1 OWNCTX_OFFICIAL_CATALOG="file://$PWD/../catalog#HEAD" OWNCTX_COMMUNITY_CATALOG="file://$PWD/../catalog#HEAD" node dist/cli.mjs templates --refresh --json` + read of `../catalog/.github/{CODEOWNERS,workflows/ci.yml}` + `gh api repos/ownctx/catalog/rulesets/30236237` |
| Self-hosted `.ownctx/record.json`, repository rules, and public docs reference `ownctx/templates` | `vp run pack && npm run context && npm run gate:changed -- markdownlint spellcheck docs:check context:budget && node dist/cli.mjs status` + `git grep -nE "official/rulesync/|official template.*ownctx/catalog|Hosted in.*ownctx/catalog|hosted in.*ownctx/catalog|live in.*ownctx/catalog" README.md CONTRIBUTING.md ARCHITECTURE.md SECURITY.md docs/ .rulesync/ AGENTS.md .ownctx/record.json` |
| CLI unit, feature, command, and E2E tests exercise separate `catalog` and `templates` repositories | `npx vp test run --project core src/core/schemas/record-schema.test.ts src/features/catalogs/catalogs.test.ts src/features/preview/preview.test.ts src/features/templates/ && npx vp test run --project commands src/commands/templates.test.ts && npx vp test run --project e2e test/e2e/preview.test.ts` + `git grep -n "catalog/official" src/ test/` |
| Hermetic multi-repo VHS demo tapes regenerate demos with zero personal environment or path leaks | `vp run pack && VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs assets/tapes/hero.tape && VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs assets/tapes/upgrade.tape` + byte-size check (`<= 500 KB` / `<= 400 KB`) + read of `assets/tapes/{setup.mjs,hero.tape,upgrade.tape}` |
| Organization profile, security policy, and local workspace reflect the three-repo layout | read of `../.github/profile/README.md`, `../.github/SECURITY.md`, and `../ownctx.code-workspace` |
| Redundant `MAINTAINERS.md` files and references are removed across `ownctx` repositories | `test ! -e MAINTAINERS.md && test ! -e ../catalog/MAINTAINERS.md && test ! -e ../templates/MAINTAINERS.md && npm run gate:changed -- markdownlint spellcheck docs:check` + `git grep -ni "maintainers\.md" -- ':!changes/'` across `cli`, `catalog`, `templates`, `.github` |
| Official catalog discovery, `[official]` UI, and `--scope` filtering | `npx vp test run --project core src/features/catalogs/catalogs.test.ts src/features/templates/templates-list.test.ts && npx vp test run --project commands src/commands/templates.test.ts` |
| Dynamic official route (`<id>` and `ownctx/<id>`) and non-interactive bare `install --yes` | `npx vp test run --project core src/features/templates/templates-resolve.test.ts src/features/templates/templates-choice.test.ts src/features/preview/preview.test.ts && npx vp test run --project e2e test/e2e/preview.test.ts` |
| Interactive picker deduplication and unlisted default template in `ownctx templates` | `npx vp test run --project core src/features/templates/templates-list.test.ts src/features/templates/templates-choice.test.ts` |

# Delta for templates-and-catalogs

## MODIFIED Requirements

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
