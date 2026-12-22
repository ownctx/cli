# rebalance-docs-and-repos — spec

## Problem

Following the extraction of official templates into `ownctx/templates`, documentation across the four `ownctx`
repositories (`ownctx/cli`, `ownctx/templates`, `ownctx/catalog`, and `ownctx/.github`) suffers from dense,
spec-mirror prose that feels AI-written, unexplained internal jargon (`harness`, `double-locked adaptive review
loop`), implicit onboarding steps, poor per-command discoverability, duplicated security policy (`SECURITY.md`),
an unexposed bundled schema (`schemas/catalog-entry.json`), and uneven sibling-repo docs (missing
`template-author/README.md`, missing `ownctx/templates/CONTRIBUTING.md`, and maintainer-only `insteadOf` notes
inside `ownctx/catalog/README.md`). Rebalancing both cross-repo ownership and editorial clarity makes `ownctx`
immediately approachable to a developer with zero prior context while keeping the documentation lightweight for a
small open-source project.

## Cross-repo & documentation requirements

### Editorial charter and centralized security policy (`ownctx/cli` + `ownctx/.github`)

- Scenario: Editorial charter encodes human-first progressive disclosure and zero implicit steps
  - WHEN `.rulesync/rules/docs.md` is updated and `npm run context` regenerates local harness rules
  - THEN `.rulesync/rules/docs.md` defines the exact cut-vs-keep boundary (keep `README.md` focused on core
    strengths and trust pillars; cut duplicated flag/schema reference from guides in favor of `--help` and
    generated `docs/reference.md`; keep pre-execution trust explanations, mental models, and multi-step
    workflows explicit with zero implicit steps — explain how each step works or link directly to its exact
    section), bans internal jargon (`harness` in prose except for CLI flags/keys, aligning with
    `brand/README.md`), requires benefit-first descriptions before internal mechanics, and points security
    references to `https://github.com/ownctx/.github/blob/main/SECURITY.md`.

- Scenario: `SECURITY.md` is centralized in `ownctx/.github` with zero broken local references in `ownctx/cli`
  - WHEN `ownctx/cli/SECURITY.md` is deleted via `trash`, all remaining `ownctx/cli` references
    (`README.md`, `docs/README.md`, `docs/teams.md`, `docs/templates/test-and-publish.md`,
    `.github/ISSUE_TEMPLATE/bug.yml`, `CONTRIBUTING.md`, `.rulesync/rules/docs.md`, `cspell.json`) point to
    `https://github.com/ownctx/.github/blob/main/SECURITY.md` (or omit the deleted local filename), and
    `../.github/SECURITY.md` clarifies private vulnerability reporting across all `ownctx` repositories
  - THEN `ownctx/cli/SECURITY.md` no longer exists, zero stale `ownctx/cli/blob/main/SECURITY.md` or local
    `SECURITY.md` links remain in `ownctx/cli` (outside `changes/`), and `markdownlint`, `spellcheck`, and
    `context:budget` pass.

### Accessible `README.md`, command hub (`docs/commands.md`), and aligned CLI `--help` (`ownctx/cli`)

- Scenario: `README.md` showcases core human strengths and a scannable 14-command overview
  - WHEN a newcomer with zero prior context reads `ownctx/cli/README.md`
  - THEN `README.md` opens with a plain-English problem/value statement and the hero demo, leads with the seven
    agreed core strengths (zero lock-in & plain Git files with `detach`; edit-safe 3-way `upgrade` with its
    visual diff; standalone `native` vs multi-agent `rulesync` + `local`; safe preview `--dry-run`/`--diff`,
    `--gitignored`, `persist`, and edit-preserving `uninstall`; composable `modules`, multi-templates, and
    `--scope user`; a concise 3-line teams/private pointer linking to `docs/teams.md`; and benefit-first 2-line
    pitches for `spec-driven` and `template-author` linking to `ownctx/templates`), provides a scannable table
    of all 14 CLI commands linking to `docs/commands.md#<cmd>`, omits advanced flag walls, MDM schemas, dual
    directory trees, and internal template jargon, and links to `docs/README.md` and
    `ownctx/.github/blob/main/SECURITY.md`.

- Scenario: `docs/commands.md` makes every CLI command independently investigable and synced with `--help`
  - WHEN a developer opens `docs/commands.md`, navigates from `docs/README.md` or `docs/reference.md`, or runs
    `ownctx <command> --help` on any of the 14 commands
  - THEN `docs/commands.md` provides a clear section for each of the 14 commands (`install`, `upgrade`,
    `uninstall`, `detach`, `status`, `templates`, `module`, `mode`, `local`, `persist`, `reconfigure`, `render`,
    `validate`, `docs`) stating its human purpose, when to use it, a concrete example (including realistic
    output where helpful such as `status`, `detach`, `local`, and `persist`), what it writes or leaves untouched
    on disk, and explicit links to the corresponding workflow guide and `docs/reference.md`; every command's
    `--help` `Docs:` footer resolves to a valid file and heading anchor verified by `src/commands/program.test.ts`;
    and `docs/reference.md` links to `docs/commands.md` in its intro.

### Streamlined, explicit CLI guides and bundled authoring guides (`ownctx/cli`)

- Scenario: CLI workflow guides explain every step explicitly without duplicated reference bloat
  - WHEN a developer reads `docs/getting-started.md`, `docs/modes.md`, `docs/modules.md`, `docs/upgrade.md`, and
    `docs/teams.md`
  - THEN each guide uses plain English (avoiding unexplained internal jargon like `harness` in prose outside
    flag/key names), trims duplicated flag tables and error-code walls in favor of links to `docs/commands.md`
    and `docs/reference.md`, explains every non-obvious step explicitly or links directly to its exact section
    (including how 3-way merge works with `.ownctx/bases/`, how and why to run `.ownctx/setup/<id>/setup.md`,
    committed vs `--gitignored` vs `--no-metadata` vs `detach` vs `uninstall`, and concrete `local` / `persist`
    / `reconfigure` / `status` flows), preserves `docs/teams.md#configure-and-distribute-settings` (and all
    team/MDM/mirroring coverage required by `specs/user-configuration/spec.md`), and passes `markdownlint`,
    `spellcheck`, and `docs:check`.

- Scenario: Bundled authoring guides under `docs/templates/` stay crisp, explicit, and accurate for `ownctx docs`
  - WHEN a human author or AI agent reads `docs/templates/{README,first-template,authoring,formats,test-and-publish,catalog-repository}.md` (directly or via `ownctx docs <topic>`)
  - THEN each guide remains accurate and concise for both humans and agents, eliminates unexplained jargon and
    implicit leaps, links to `https://github.com/ownctx/cli/blob/main/docs/commands.md` (or `ownctx <cmd> --help`)
    in `ownctx docs`-served topics where commands are referenced, documents `ownctx docs schema catalog-entry` in
    `docs/templates/README.md` and `docs/templates/catalog-repository.md`, links security reporting to
    `ownctx/.github/blob/main/SECURITY.md`, and passes `markdownlint`, `spellcheck`, and `src/commands/docs.test.ts`.

### Coordinated sibling repositories (`ownctx/.github`, `ownctx/templates`, `ownctx/catalog`)

- Scenario: `ownctx/.github` presents a concise org landing page and org-wide security policy
  - WHEN `../.github/profile/README.md` and `../.github/SECURITY.md` are updated on a clean branch
  - THEN `profile/README.md` clearly maps `ownctx/cli`, `ownctx/templates`, and `ownctx/catalog` with plain
    value-first wording and updated `ownctx/cli` docs links, and `SECURITY.md` explains private vulnerability
    reporting across all `ownctx` repositories cleanly.

- Scenario: `ownctx/templates` documents both official templates in human terms and adds `CONTRIBUTING.md`
  - WHEN `../templates/README.md`, `../templates/CONTRIBUTING.md`, `../templates/rulesync/spec-driven/README.md`,
    and `../templates/rulesync/template-author/README.md` are created/updated on a clean branch
  - THEN `spec-driven/README.md` leads with the concrete workflow problems it solves and human benefits before
    architecture tables, `template-author/README.md` documents what it extracts, `--gitignored` installation,
    usage, and clean `uninstall`, `CONTRIBUTING.md` documents official template layout, `ownctx validate --strict`,
    and PR conventions, all links to `ownctx/cli/docs/` match the finalized anchors, and every official template
    passes `ownctx validate <dir> --strict`.

- Scenario: `ownctx/catalog` separates user-facing catalog docs from maintainer testing and trims duplication
  - WHEN `../catalog/README.md` and `../catalog/CONTRIBUTING.md` are updated on a clean branch
  - THEN `../catalog/README.md` focuses on discovering/installing templates and how the pure JSON index works
    without burying users in maintainer-only `git config insteadOf` steps, `../catalog/CONTRIBUTING.md` holds
    concise submission steps, points to `ownctx docs catalog` and `ownctx docs schema catalog-entry` instead of
    re-explaining the full spec, and houses the local `insteadOf` testing snippet for maintainers/contributors,
    while `ownctx templates --refresh --json` against `../catalog` passes with zero skipped or unreachable entries.

## Non-goals

- Building a separate documentation website (VitePress, Docusaurus, Mintlify, GitHub Pages); stay on lean
  GitHub-native Markdown.
- Moving `brand/`, `assets/` (wordmarks, marks, social previews, VHS tapes), `schemas/`, or `scripts/docs*.ts`
  out of `ownctx/cli` (moving `assets/` would break already-published `1.0.0` `npmjs.com` image URLs).
- Rewriting CLI runtime error messages or adding doc URLs inside runtime `CliError` strings.
- Re-recording VHS demo GIF/WebP files (`assets/demo-hero.gif`, `assets/demo-upgrade.webp`).
- Changing `package.json` `"files"` tarball boundaries (repo-only `docs/*.md` including `docs/commands.md` stay
  outside the npm tarball).

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Editorial charter encodes human-first progressive disclosure and zero implicit steps | `npm run context && npm run gate:changed -- markdownlint spellcheck context:budget` + read of `.rulesync/rules/docs.md` |
| `SECURITY.md` is centralized in `ownctx/.github` with zero broken local references in `ownctx/cli` | `test ! -e SECURITY.md && ! git grep -n "SECURITY\.md" -- ':!changes/' ':!specs/' ':!docs/reference.md' \| grep -v "ownctx/\.github/blob/main/SECURITY\.md"` + `npm run gate:changed -- markdownlint spellcheck context:budget` + read of `../.github/SECURITY.md` |
| `README.md` showcases core human strengths and a scannable 14-command overview | `npm run gate:changed -- markdownlint spellcheck` + read of `README.md` |
| `docs/commands.md` makes every CLI command independently investigable and synced with `--help` | `npx vp test run --project commands src/commands/program.test.ts && npx vp test run --project core test/docs.test.ts && npm run gate:changed -- docs:check markdownlint spellcheck` + read of `docs/commands.md` and `docs/README.md` |
| CLI workflow guides explain every step explicitly without duplicated reference bloat | `npm run gate:changed -- markdownlint spellcheck docs:check && grep -q "^## Configure and distribute settings$" docs/teams.md` + read of `docs/{getting-started,modes,modules,upgrade,teams}.md` |
| Bundled authoring guides under `docs/templates/` stay crisp, explicit, and accurate for `ownctx docs` | `npm run gate:changed -- markdownlint spellcheck && npx vp test run --project commands src/commands/docs.test.ts` + read of `docs/templates/*.md` |
| `ownctx/.github` presents a concise org landing page and org-wide security policy | read of `../.github/profile/README.md` and `../.github/SECURITY.md` |
| `ownctx/templates` documents both official templates in human terms and adds `CONTRIBUTING.md` | `vp run pack && for m in ../templates/*/*/manifest.json; do node dist/cli.mjs validate "$(dirname "$m")" --strict; done` + read of `../templates/{README,CONTRIBUTING}.md` and `../templates/rulesync/{spec-driven,template-author}/README.md` |
| `ownctx/catalog` separates user-facing catalog docs from maintainer testing and trims duplication | `vp run pack && OWNCTX_NO_SYSTEM_CONFIG=1 OWNCTX_OFFICIAL_CATALOG="file://$PWD/../catalog#HEAD" OWNCTX_COMMUNITY_CATALOG="file://$PWD/../catalog#HEAD" node dist/cli.mjs templates --refresh --json \| node -e 'const d = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!d.ok \|\| d.report.skipped.length > 0 \|\| d.report.unreachable.length > 0) process.exit(1);'` + read of `../catalog/{README,CONTRIBUTING}.md` |
| Validate a template via `ownctx validate` | `npx vp test run --project commands src/commands/validate.test.ts` |
| Read shipped authoring docs and schemas via `ownctx docs` (including `catalog-entry`) | `npx vp test run --project commands src/commands/docs.test.ts && npx vp test run --project core test/docs.test.ts && npm run gate:changed -- docs:check` |
| `config.json` combinations (`catalogs`-only, `template`-only, both) in `install` | `npx vp test run --project core src/features/templates/templates-choice.test.ts` |
| Private mirror install of `ownctx` without `npx` and non-`npx`-exclusive version hints | `npx vp test run --project e2e test/e2e/package.test.ts` |
| Enterprise docs structure (`docs/teams.md`, `docs/getting-started.md`, `README.md`, `.rulesync/rules/cli.md`) | `npm run gate:changed -- markdownlint spellcheck docs:check` + read of `README.md`, `docs/teams.md`, `docs/getting-started.md`, and `.rulesync/rules/cli.md` |

# Delta for templates-and-catalogs

## MODIFIED Requirements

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

# Delta for user-configuration

## MODIFIED Requirements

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
