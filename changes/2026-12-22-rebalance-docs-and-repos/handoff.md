# rebalance-docs-and-repos — handoff

Written from: `main` @ `cde6108`, `changes/archive/2026-12-22-refactor-extract-official-templates`
Language: French

## Goal

Audit and rebalance documentation, schemas, brand/demo assets, and supporting code/scripts across the four
`ownctx` repositories (`ownctx/cli`, `ownctx/templates`, `ownctx/catalog`, `ownctx/.github`) following the
extraction of official templates into `ownctx/templates`, then perform a final end-to-end editorial pass over
all documentation to align messaging, boundaries, and priorities with the developer's product goals.

## Facts

- **Post-extraction repository layout (verified on `main` / draft PR)**:
  - `ownctx/cli` (`main` @ `cde6108`, PR `ownctx/cli#10` merged & archived): CLI runtime,
    tests, `schemas/` (5 JSON schemas: `manifest.json`, `catalog.json`, `catalog-entry.json`, `config.json`,
    `managed.json`), `docs/` (7 CLI guides + `docs/templates/` 7 authoring files), `scripts/docs*.ts`
    generator, `brand/` (`README.md`, `tokens.json`), `assets/` (wordmarks, marks, social preview, VHS demos
    + `assets/tapes/`), root docs (`README.md`, `CONTRIBUTING.md`, `ARCHITECTURE.md`, `SECURITY.md`,
    `CHANGELOG.md`).
  - `ownctx/templates` (`main` @ `46b6f01`, `protect-main` active): `rulesync/spec-driven/` (includes a
    207-line `README.md`, `setup.md`, `setup/*.md`, `LICENSE`), `rulesync/template-author/` (no `README.md`
    yet — only `manifest.json` and `files/skills/template-author/SKILL.md`), root `README.md`, `LICENSE`,
    `.github/` (no `CONTRIBUTING.md`).
  - `ownctx/catalog` (`main` @ `06d2a0b`, `protect-main` active): pure JSON index (`catalog.json`,
    `templates/ownctx/rulesync/{spec-driven,template-author}.json`), `README.md`, `CONTRIBUTING.md`,
    `LICENSE`, `.github/`.
  - `ownctx/.github` (`main` @ `d72a55d`): `profile/README.md` (hotlinks
    `raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-*.svg`) and org-wide `SECURITY.md`.
- **npm package boundary (`ownctx/cli/package.json:45-50`)**: `"files"` ships only `dist`, `schemas`,
  `docs/templates`, and `CHANGELOG.md`. `src/features/docs/docs.ts:23-85` serves 6 authoring topics from
  `docs/templates/*.md` (not `docs/templates/README.md`) and 4 schemas (`manifest`, `catalog`, `config`,
  `managed` — omitting `schemas/catalog-entry.json`, even though `../catalog/CONTRIBUTING.md:27` references
  `https://raw.githubusercontent.com/ownctx/cli/main/schemas/catalog-entry.json`).
- **Generated doc pipeline (`ownctx/cli/scripts/docs.ts:1-45`)**: `npm run docs:write` generates
  `docs/reference.md`, `docs/templates/manifest.md`, and `src/core/harnesses.generated.ts`, checked by
  `docs:check` in `gate:changed` and CI.
- **Identified cross-repo overlaps and gaps**:
  - `ownctx/cli/SECURITY.md` is byte-for-byte identical to `ownctx/.github/SECURITY.md` (currently duplicated
    across both repos).
  - Catalog authoring/submission guidance is split across `ownctx/cli/docs/templates/catalog-repository.md`
    (bundled for `ownctx docs catalog`) and `ownctx/catalog/{README.md,CONTRIBUTING.md}`.
  - Official template docs & contributor workflow are uneven: `spec-driven` has a detailed `README.md` while
    `template-author` has none, `ownctx/templates` has no `CONTRIBUTING.md`, and `ownctx/cli` still hosts
    org-wide `brand/` + `assets/{mark-*,wordmark-*,social-preview.*}` and multi-repo `assets/tapes/` scripts
    (referencing `../catalog` and `../templates`), plus `.rulesync/rules/template-practices.md`.
  - All four repositories are clean and up to date on `main` (`ownctx/cli#10` merged and archived).

## Open questions

1. **Product goals & positioning**: What are the developer's exact target audiences, priorities, and key
   messages for the final documentation pass (end-user onboarding vs template authors vs enterprise/teams vs
   org contributors)?
2. **Repo ownership matrix for docs, assets, and code**:
   - Keep `docs/templates/*.md` and `schemas/*.json` in `ownctx/cli` (required by npm-bundled `ownctx docs`
     and `ownctx validate`) while trimming repo-specific duplication in `catalog`/`templates`, or expose
     `catalog-entry` in `ownctx docs schema` too?
   - Remove duplicate `ownctx/cli/SECURITY.md` so GitHub inherits `ownctx/.github/SECURITY.md`, or keep both?
   - Move org-wide `brand/` and shared visual assets (`wordmark-*`, `mark-*`, `social-preview.*`) to
     `ownctx/.github` (or keep them in `ownctx/cli` for stable `npmjs.com`/README raw URLs)?
   - Keep `assets/tapes/` in `ownctx/cli` (since demos are embedded in `ownctx/cli/README.md` and
     `docs/upgrade.md`) or relocate any template/catalog-specific scripts or tests?
   - Add `CONTRIBUTING.md` to `ownctx/templates` and a `README.md` to `rulesync/template-author/`?
3. **Code/script redistribution**: Are there specific scripts, schemas, fixtures, or CLI helpers the
   developer wants moved between `cli`, `templates`, `catalog`, and `.github` beyond docs and assets?

## Start

```text
/oc-plan .tmp/handoff/2026-12-22-rebalance-docs-and-repos
```
