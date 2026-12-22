# Code map — extract official templates into `ownctx/templates`

## Area and incumbent

- `cli/src/core/official.ts:6-68` — Single source of truth for official origin checks: `OFFICIAL_SCOPE = "@ownctx"`, `OFFICIAL_GH_ORG = "ownctx"`, `BUILTIN_CATALOG = "gh:ownctx/catalog"`, `isOfficialSource(source)` (`:44`), and `isOfficialPin(pin)` (`:64`). Accepts any `@ownctx/<pkg>` npm package or `gh:ownctx/<repo>[/...]` / `github.com/ownctx/<repo>[/...]` Git URL with strict segment boundaries. **Zero repo name (`catalog`) or `official/` subpath coupling exists in `cli/src/`**.
- `cli/src/features/catalogs/catalogs.ts:81-118,284-359` — Reads built-in (`officialCatalog` / `communityCatalog`, both defaulting to `BUILTIN_CATALOG`) and declared Git catalogs with 24h snapshot caching. `applyRoleFilter` (`:81`) sets `official: true` iff `plan.isBuiltin && entry.namespace === OFFICIAL_GH_ORG && isOfficialSource(entry.source)`. `readOfficialCatalog` (`:319`) serves dynamic `ownctx/<id>` and bare `<id>` resolution.
- `cli/src/features/catalogs/catalogs-read.ts:76-184` & `cli/schemas/catalog-entry.json:1-66` — Pure JSON index reader (`catalog.json` + `templates/<namespace>/<format>/<id>.json`). Every entry declares a concrete unversioned npm or Git `source`; no local-inside-catalog relative path logic exists.
- `cli/src/features/templates/templates-resolve.ts:39-90` — Resolves `ownctx/<id>` strictly and bare `<id>` official-first via `readOfficialCatalog(settings)`, runs `checkSourceAllowed` on the concrete resolved source, and pins that concrete source into `.ownctx/record.json`.
- `cli/src/features/templates/templates-trust.ts:30` — Official trust skip delegates to `isOfficialPin` / `isOfficialSource`.
- `catalog/` (`HEAD 32af3fd`) — Hybrid repository currently hosting both pure JSON index (`catalog.json`, `templates/ownctx/rulesync/{spec-driven,template-author}.json`) and template sources (`official/rulesync/{spec-driven,template-author}/`). CI (`catalog/.github/workflows/ci.yml:29-36`) validates `official/*/*/manifest.json` alongside catalog entries (`ownctx templates --refresh --json`), PR single-namespace check, and `zizmor`/`actions.lock`. `catalog/.github/CODEOWNERS:3` protects `/official/`. GitHub ruleset `protect-main` (`id: 30236237`) has a typo `"context": "tittle"` instead of `"title"`.
- `.github/` (`HEAD dceae12`) — Organization `profile/README.md:22-27` lists `ownctx/cli` and `ownctx/catalog` (describing `catalog` as hosting official templates directly in Git); `SECURITY.md:18` names `official templates in ownctx/catalog`.
- `../ownctx.code-workspace` — Lists `cli`, `catalog`, `.github`.

## Reusable primitives

- `cli/src/core/official.ts:44,64` — `isOfficialSource` and `isOfficialPin` already trust `gh:ownctx/templates/rulesync/<id>` with zero runtime changes.
- `cli/src/features/templates/templates-policy-source.ts:39` — `normalizeGitIdentity` handles `gh:` ↔ GitHub HTTPS/SSH canonicalization.
- `cli/test/helpers/git-repos.ts` — `bareRepo()` helper for multi-repo offline Git fixtures in unit/feature tests.
- `catalog/.github/workflows/{ci.yml,title.yml}`, `catalog/.github/dependabot.yml` — Canonical CI, PR title, Dependabot, and `actions.lock` templates for `ownctx/templates`.

## Blast radius & 1-hop contracts

- **New repository (`../templates` → `ownctx/templates`)**:
  - `rulesync/spec-driven/` (from `catalog/official/rulesync/spec-driven/`, updating `README.md:3-4,202` links from `ownctx/catalog` to `ownctx/templates`).
  - `rulesync/template-author/` (from `catalog/official/rulesync/template-author/`).
  - Repo files: `README.md`, `MAINTAINERS.md`, `LICENSE`, `.gitignore`, `.github/CODEOWNERS`, `.github/dependabot.yml`, `.github/workflows/ci.yml`, `.github/workflows/title.yml`, `.github/workflows/actions.lock`.
  - GitHub config: public repo, squash-only, `delete_branch_on_merge`, `has_wiki: false`, `has_projects: false`, `protect-main` ruleset (`ci`, `title`, `require_code_owner_review: true`).
- **`ownctx/catalog` (`../catalog`)**:
  - Delete `official/`.
  - `templates/ownctx/rulesync/spec-driven.json:3` → `"gh:ownctx/templates/rulesync/spec-driven"`.
  - `templates/ownctx/rulesync/template-author.json:3` → `"gh:ownctx/templates/rulesync/template-author"`.
  - `.github/CODEOWNERS:1,3` (remove `/official/`).
  - `.github/workflows/ci.yml:1,29-36` (remove `Validate official templates with ownctx` step).
  - `README.md:6-20,66-76` and `CONTRIBUTING.md:3-5,44-49` (pure JSON index prose and `ownctx/templates` links).
  - GitHub ruleset `protect-main` (`id: 30236237`): fix `"tittle"` → `"title"`.
- **`ownctx/cli` (`cli/`)**:
  - Self-record: `.ownctx/record.json:12-14` (`location` and `commit` pinned to `gh:ownctx/templates/rulesync/spec-driven`).
  - Rules: `.rulesync/rules/project.md:11,58-59`, `.rulesync/rules/template-practices.md:10,23-25` (+ `npm run context` regenerating `AGENTS.md` and `.agents/`).
  - Living spec: `specs/templates-and-catalogs/spec.md:15-17`.
  - Public & repo docs: `README.md:164-165`, `CONTRIBUTING.md:7,72`, `ARCHITECTURE.md:8,81`, `SECURITY.md:18`, `docs/README.md:46-48`, `docs/getting-started.md:103,128,130,137`, `docs/modules.md:111`, `docs/teams.md:215,228-229,301`, `docs/templates/README.md:12,41,44`, `docs/templates/catalog-repository.md:5`, `docs/templates/formats.md:124`, `docs/templates/test-and-publish.md:193`.
  - VHS demo tapes: `assets/tapes/setup.mjs:21,39,59,69,129`, `assets/tapes/hero.tape:9`, `assets/tapes/upgrade.tape:9`, plus regenerated `assets/demo-hero.gif` and `assets/demo-upgrade.webp`.
- **`ownctx/.github` (`../.github`) & workspace**:
  - `../.github/profile/README.md:22-27`, `../.github/SECURITY.md:18`.
  - `../ownctx.code-workspace`.

## Tests & fixtures

- Unit/feature/command tests (all currently referencing `gh:ownctx/catalog/official/...`):
  - `src/commands/templates.test.ts:265`
  - `src/core/schemas/record-schema.test.ts:32`
  - `src/features/catalogs/catalogs.test.ts:165,167,190,242`
  - `src/features/preview/preview.test.ts:21,25,30,42` (split into 2 bare repos: `catalogRepo` + `templatesRepo`, `GIT_CONFIG_COUNT=2`)
  - `src/features/templates/templates-choice.test.ts:278,282,287,292,315` (split into 2 bare repos, `GIT_CONFIG_COUNT=2`)
  - `src/features/templates/templates-list.test.ts:37,41,153,172,348`
  - `src/features/templates/templates-pin.test.ts:23,27`
  - `src/features/templates/templates-policy.test.ts:35,39,46,137,141,166`
  - `src/features/templates/templates-resolve.test.ts:36,40-41,55,57,66,69,80,97,174` (split into 2 bare repos, `GIT_CONFIG_COUNT=2`)
  - `src/features/templates/templates-source.test.ts:155`
  - `src/features/templates/templates-trust.test.ts:188,197,224`
- E2E test:
  - `test/e2e/preview.test.ts:55,65,105` (split into 2 local Git repos: `catalog` + `templates`, `GIT_CONFIG_COUNT=2`)

## Applicable rules

- `.rulesync/rules/project.md` — Stack, gate (`gate:changed`, `gate`), `npm run context`, `npm run docs:write`.
- `.rulesync/rules/template-practices.md` — `[package]` vs `[repository]` split and re-render workflow.
- `.rulesync/rules/tests.md` — Vitest project layout (`core`, `commands`, `e2e`).
- User global rules — Use `trash` instead of `rm`; keep technical terms in English; read GitHub CI with `gh run list` / `gh run view`.

## History and constraints

- `ownctx@1.0.0` was published recently; its dynamic official lookup already resolves `ownctx/<id>` via `ownctx/catalog` and trusts `gh:ownctx/templates/*` via `isOfficialSource`, so moving templates requires zero breaking CLI release.
- `ownctx/catalog` has only 6 recent commits (all 2026-12-22); clean initial commit in `ownctx/templates` avoids history-rewrite artifacts.
- Rollout order must create and push `ownctx/templates` (Task 1) **before** updating `ownctx/catalog` (Task 2) so catalog entries never point to a nonexistent repository.

## Surprises & hidden coupling

- **Pre-existing bug in `assets/tapes/setup.mjs:21,69`**: defaulted to legacy `../ownctx-catalog` instead of `../catalog` and edited `files/skills/{{prefix}}-check/SKILL.md` (renamed to `{{prefix}}-gate` in `catalog` commit `96d51d7`).
- **VHS tape environment hygiene**: `hero.tape` and `upgrade.tape` set `XDG_CONFIG_HOME` / `XDG_CACHE_HOME` but did not isolate `HOME`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`, or `OWNCTX_*` environment variables, risking host config or personal path leakage when re-recording.
- **Typo in `ownctx/catalog` GitHub ruleset**: `protect-main` (`id: 30236237`) requires status check `"tittle"` instead of `"title"`.

## Unverified

- None; all four repository areas (`cli`, `catalog`, `.github`, workspace) and GitHub repo/ruleset metadata were verified directly at source.
