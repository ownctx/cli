---
type: refactor
status: approved
summary: Extract official templates from ownctx/catalog into ownctx/templates and align CLI docs, tests, demos, specs, and repos.
paths: [.ownctx/record.json, .rulesync/rules/, docs/, src/, test/, assets/tapes/, specs/templates-and-catalogs/]
topics: [templates-and-catalogs, templates, catalog, vhs, docs]
---

# extract-official-templates

## Summary

Official `ownctx` templates (`spec-driven` and `template-author`) have been extracted from
`ownctx/catalog/official/` into a dedicated `ownctx/templates` repository, leaving `ownctx/catalog` as a pure
JSON metadata index. This branch updates `ownctx/cli` to match the three-repository layout: migrating
`.ownctx/record.json`, self-hosted rules, public docs, and `specs/templates-and-catalogs/spec.md`, splitting
integration and E2E Git test fixtures into separate `catalog` and `templates` bare repositories, hardening
VHS demo scripts for multi-repo hermeticity and regenerating both demos, and removing redundant
`MAINTAINERS.md` files across repositories.

## Approach

- **Dedicated `ownctx/templates` monorepo (`<format>/<id>/`) with zero CLI runtime changes** — `src/core/official.ts`
  and `src/features/catalogs/catalogs.ts` already trust any `gh:ownctx/<repo>[/...]` indexed under
  `templates/ownctx/`, so separating hosting from the catalog index required no runtime code changes.
- **Two-PR catalog migration** — `ownctx/catalog#1` updated `templates/ownctx/` pointers first to satisfy the
  single-namespace PR check, then `ownctx/catalog#2` removed `official/` and `MAINTAINERS.md` without touching
  `templates/`.
- **Hermetic two-repo VHS demos** — `assets/tapes/setup.mjs` and both `.tape` files isolate `HOME`, `XDG_*`,
  `GIT_CONFIG_*`, and `OWNCTX_*` while symlinking `bin/node` and pinning `process.execPath` in `bin/npx` so
  `mise` shims never break after `HOME` changes.
- **Redundant `MAINTAINERS.md` removal** — Dropped across `ownctx/cli`, `ownctx/catalog`, and `ownctx/templates`
  since `@ownctx/maintainers` in `CODEOWNERS` and `SECURITY.md` already cover ownership and security reporting.

## Review

- `specs/templates-and-catalogs/spec.md` and `docs/` — verify official template hosting links point to
  `ownctx/templates` while catalog-index docs stay on `ownctx/catalog`.
- `assets/tapes/{setup.mjs,hero.tape,upgrade.tape}` and regenerated `assets/demo-{hero.gif,upgrade.webp}` —
  verify two-repo hermeticity and clean rendered demos.
- `test/e2e/preview.test.ts` and `src/features/{preview,templates}/*.test.ts` — verify separate `catalog` +
  `templates` bare Git fixtures (`GIT_CONFIG_COUNT=2`).

## Verification

- Companion repositories landed and verified on `main`: `ownctx/templates` (`46b6f01`, `protect-main` active,
  `ownctx/templates#1` merged), `ownctx/catalog` (`06d2a0b`, `protect-main` `"tittle"` → `"title"` fixed,
  `ownctx/catalog#1` and `#2` merged), `ownctx/.github` (`d72a55d`).
- Local `ownctx status` passes on migrated `.ownctx/record.json`, offline `ownctx templates --refresh --json`
  against `../catalog` reports zero `skipped`/`unreachable`, and both regenerated VHS demos pass size budgets
  (`demo-hero.gif` 289 KB <= 500 KB, `demo-upgrade.webp` 75 KB <= 400 KB).
