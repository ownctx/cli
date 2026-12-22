# Code & documentation map — `rebalance-docs-and-repos`

## Area and incumbent

### `ownctx/cli` — documentation & generation pipeline
- `README.md` (198 lines) — repository landing page and npm README.
- `docs/README.md` (64 lines) — documentation index (Start / Guides / Reference / Official templates / Repo).
- Hand-written CLI guides (**[repository]** only, excluded from npm tarball):
  - `docs/getting-started.md` (264 lines)
  - `docs/modes.md` (190 lines)
  - `docs/modules.md` (111 lines)
  - `docs/upgrade.md` (237 lines)
  - `docs/teams.md` (362 lines)
- Authoring guides (**[package]**, shipped in npm tarball and served by `ownctx docs`):
  - `docs/templates/README.md` (45 lines — not served by `ownctx docs`)
  - `docs/templates/first-template.md` (194 lines — topic `first-template`)
  - `docs/templates/authoring.md` (253 lines — topic `authoring`)
  - `docs/templates/formats.md` (152 lines — topic `formats`)
  - `docs/templates/test-and-publish.md` (202 lines — topic `test-and-publish`)
  - `docs/templates/catalog-repository.md` (184 lines — topic `catalog`)
  - `docs/templates/manifest.md` (95 lines — **generated**, topic `manifest`)
- Generated CLI reference:
  - `docs/reference.md` (583 lines — **generated** by `scripts/docs.ts`)
- Repo/org & brand docs (**[repository]** only):
  - `CONTRIBUTING.md` (97 lines), `ARCHITECTURE.md` (83 lines), `SECURITY.md` (25 lines — identical copy of `../.github/SECURITY.md`), `brand/README.md` (82 lines), `brand/tokens.json`, `assets/` (wordmarks, marks, social preview, VHS demos, `assets/tapes/`).
- Doc generator pipeline:
  - `scripts/docs.ts:1-45` — CLI entry point for `npm run docs:write` and `docs:check` (`node scripts/docs.ts --check`).
  - `scripts/docs-generate.ts:10-41` — declares generated paths (`docs/reference.md`, `docs/templates/manifest.md`) and assembles `referenceDoc(root)` (note hardcoded guide links at lines 22-24).
  - `scripts/docs-commands.ts:1-117` — walks Commander `root.createHelp()` (`src/commands/program.ts`), so every command/arg/option description in `src/commands/*.ts` feeds `docs/reference.md`; also builds exit codes from `EXIT` (`src/core/exit.ts`) and `--json` contract.
  - `scripts/docs-manifest.ts:1-35`, `scripts/docs-catalog.ts:1-18`, `scripts/docs-config.ts:1-34`, `scripts/docs-state.ts:1-78` — generate schema/state sections from Valibot schemas (`src/core/schemas/*.ts`) and hardcoded `.ownctx/generated.json` table.
- Bundled runtime docs (`ownctx docs`):
  - `src/features/docs/docs.ts:24-127` — `DOC_TOPICS` (6 topics in `docs/templates/*.md`) and `SCHEMA_TOPICS` (`manifest`, `catalog`, `config`, `managed` — `schemas/catalog-entry.json` ships in `schemas/` but is omitted from `SCHEMA_TOPICS`).
  - `src/commands/docs.ts:1-47` — `ownctx docs [topic]` and `ownctx docs schema [name]`.
  - `package.json:41-46` — npm `"files"`: `["dist", "schemas", "docs/templates", "CHANGELOG.md"]`.

### Sibling repositories (local checkouts on `main`)
- `../templates`:
  - `README.md` (50 lines), `LICENSE`, `.github/CODEOWNERS`, `.github/dependabot.yml`, `.github/workflows/{ci.yml,title.yml,actions.lock}` (no `CONTRIBUTING.md`).
  - `rulesync/spec-driven/README.md` (207 lines) + `manifest.json`, `setup.md`, `setup/`, `files/`, `partials/`.
  - `rulesync/template-author/` — `manifest.json` + `files/skills/template-author/SKILL.md` (117 lines), **no `README.md`**.
- `../catalog`:
  - `README.md` (94 lines, includes maintainer `git config insteadOf` section), `CONTRIBUTING.md` (72 lines), `catalog.json`, `templates/ownctx/rulesync/{spec-driven,template-author}.json`.
- `../.github`:
  - `profile/README.md` (36 lines), `SECURITY.md` (25 lines).

## Reusable primitives
- `scripts/docs-stale.ts:1-31` — entry-level drift reporter used by `scripts/docs.ts --check`.
- `scripts/docs-markdown.ts`, `scripts/docs-schema.ts` — Markdown wrapping/table helpers and Valibot JSON Schema extractor.
- `src/core/package-root.ts` (`PACKAGE_ROOT`) and `src/core/text.ts` (`lf`, `listed`).

## Blast radius & 1-hop contracts
- **Wordmark/asset hotlinks**: `README.md:5,9,13,32`, `docs/upgrade.md:67`, `brand/README.md:30,34,38`, `../.github/profile/README.md:4,8,12` all point to `raw.githubusercontent.com/ownctx/cli/main/assets/...`.
- **Security links**: `README.md:198`, `docs/README.md:59`, `docs/teams.md:8`, `docs/templates/test-and-publish.md:185`, `.github/ISSUE_TEMPLATE/bug.yml:9` point to `ownctx/cli`'s `SECURITY.md`; `../.github/profile/README.md:36` points to `ownctx/.github/blob/main/SECURITY.md`.
- **Schema raw URLs**: `../templates/rulesync/{spec-driven,template-author}/manifest.json:2`, `../catalog/catalog.json:2`, `../catalog/CONTRIBUTING.md:28`, `../catalog/templates/ownctx/rulesync/*.json:2` point to `raw.githubusercontent.com/ownctx/cli/main/schemas/*.json`.
- **Cross-repo doc links**:
  - `ownctx/cli` → `ownctx/templates`: `README.md:153,154`, `CONTRIBUTING.md:7`, `docs/README.md:46,49`, `docs/modules.md:111`, `docs/templates/README.md:41,44`, `docs/templates/formats.md:124`.
  - `ownctx/cli` → `ownctx/catalog`: `docs/README.md:47`, `docs/templates/test-and-publish.md:193`.
  - `../templates/rulesync/spec-driven/README.md:11-12,35-37,160` → `ownctx/cli/blob/main/docs/{modes,templates/formats,getting-started,modules,upgrade}.md`.
  - `../catalog/README.md` & `CONTRIBUTING.md` → `ownctx/cli`, `ownctx/templates`, `ownctx/cli/main/schemas/catalog-entry.json`.
- **Generated doc guide links**: `scripts/docs-generate.ts:22-24`, `scripts/docs-catalog.ts:12`, `scripts/docs-config.ts:11` hardcode relative links to `getting-started.md`, `modes.md`, `modules.md`, `upgrade.md`, `teams.md`, `README.md`, `templates/catalog-repository.md`, `teams.md#configure-and-distribute-settings`.
- **CLI `--help` doc anchor links**: `src/commands/program-shared.ts:25,28-29` (`DOCS_BASE_URL = "https://github.com/ownctx/cli/blob/main/docs"`) + `helpAfter(...)` in `src/commands/program.ts:57`, `program-lifecycle.ts:57,89,113,134,151,182`, `program-config.ts:36,113,146,174,203`, `program-authoring.ts:34,57,74` hardcode exact `docs/` paths and `#heading-anchors` for all 14 commands (`getting-started.md`, `upgrade.md#...`, `modes.md#...`, `modules.md`, `templates/test-and-publish.md#...`, `templates/README.md`).
- **VHS demo fixtures**: `assets/tapes/setup.mjs:22-23` defaults to sibling `../catalog` and `../templates`.

## Tests & fixtures
- `test/docs.test.ts:12-13,58,65,79` — asserts exact generated keys `["docs/reference.md", "docs/templates/manifest.md"]`, checks `docs/reference.md` content and `stale()`.
- `test/docs-schemas.test.ts:8-10,61,96-97,142,159` — checks `describedFields()` and generated schema tables.
- `test/e2e/package.test.ts:77,98` — asserts npm tarball includes `["schemas", "docs/templates", "CHANGELOG.md"]` and excludes `assets/`.
- `config/run.ts:28,32,51-54,91` — Vite Task cache inputs (`coreReads` includes `docs/**`; `e2eReads` includes `schemas/**`, `docs/templates/**`, `README.md`; `docs:check` runs `node scripts/docs.ts --check`).
- `cspell.json:16,18,20` — spellchecks `README.md`, `SECURITY.md`, `docs/**/*.md`.

## Applicable rules
- `.rulesync/rules/docs.md` — `globs: ["README.md", "ARCHITECTURE.md", "CONTRIBUTING.md", "SECURITY.md", "docs/**", "specs/**"]`; Diátaxis-Lite 3-Tier CLI Charter, Rule of 1, security isolation, US English style.
- `.rulesync/rules/cli.md` — keep `README.md` and hand-written `docs/` aligned with CLI behavior.
- `.rulesync/rules/template-practices.md` — `spec-driven` sync from `ownctx/templates`.
- `.rulesync/rules/project.md` — gate steps (`docs:check`, `markdownlint`, `spellcheck`, `test:core`), `[package]` vs `[repository]` target naming.
- `brand/README.md:81` — brand guideline: *"Write plain-English public copy; Don't use internal jargon (`harness`, `spec-driven`) in public copy."*

## History and constraints
- `specs/templates-and-catalogs/spec.md:137-156` — `ownctx docs` serves `docs/templates/*.md` and `schemas/*.json`; repo-only `docs/*.md`, `brand/`, `assets/` stay out of npm tarball.
- `specs/user-configuration/spec.md:173-181` — enterprise docs coverage (`README.md` teams section, `docs/teams.md`, `docs/getting-started.md`, `docs/reference.md`, `schemas/{config,managed}.json`).
- `changes/archive/2026-12-22-refactor-extract-official-templates/` — official templates extracted to `ownctx/templates`; `MAINTAINERS.md` dropped.

## Surprises & hidden coupling
- **Missing schema in `ownctx docs schema`**: `schemas/catalog-entry.json` ships in npm and is referenced by `../catalog`, yet `src/features/docs/docs.ts` only exposes `manifest`, `catalog`, `config`, `managed`.
- **Brand vs Docs contradiction**: `brand/README.md:81` explicitly forbids internal jargon (`"harness"`, `"spec-driven"`) in public copy, yet `README.md` and every `docs/*.md` guide rely heavily on `"harness"` and internal template terms without introducing them.
- **Guide link coupling in `scripts/docs-*.ts`**: renaming or removing top-level `docs/*.md` files or headings like `teams.md#configure-and-distribute-settings` requires updating `scripts/docs-generate.ts`, `scripts/docs-config.ts`, `scripts/docs-catalog.ts`, and `../templates/rulesync/spec-driven/README.md`.
- **Spec-driven bloat in prose docs**: `.rulesync/rules/cli.md` required updating prose docs on every behavioral spec change, causing guides (`getting-started.md`, `upgrade.md`, `teams.md`, `modes.md`) to accumulate spec-level edge cases, error codes, and parentheticals in dense paragraphs instead of progressive human-friendly explanations.
- **Per-command discoverability gap**: `.rulesync/rules/docs.md` prohibits per-command pages, leaving users to hunt across 5 long guides or read raw Commander flag tables in `docs/reference.md` (583 lines) to understand individual commands like `detach`, `persist`, `local`, `reconfigure`, `status`, or `mode`.
