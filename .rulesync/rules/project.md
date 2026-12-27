---
root: true
targets: ["*"]
description: "ownctx itself: stack, verified commands, checks, and the conventions of its own code and template"
---

# ownctx

Node.js `>=24.15.0` ES modules, TypeScript 7 (type-checked by oxlint), Vite+ 1.12 (oxlint, oxfmt, tsdown, Vitest
`core`/`commands`/`e2e`, Vite Task), markdownlint-cli2, knip, cspell, npm, rulesync in `devDependencies`.
`.rulesync/` renders from `ownctx/templates`'s `spec-driven` (`.ownctx/record.json`); this repo uses prefix `oc`,
harness-neutral `rulesync` + `ignore` (`rulesync.local.jsonc` per developer via `ownctx install` /
`ownctx local <yours>`), `changes/`, `specs/`, `.worktrees/`. `vp pack` bundles runtime libs
into `dist/`, keeping `dependencies` empty (zero-dependency ESM bundle). English, Conventional Commits.

Name the target of each request, task, and question: **[package]** (what npm ships and renders in a host) or
**[repository]** (the workshop and `oc` context); see `CONTRIBUTING.md` § Glossary.

## Gate

Main branch: `main`. `/oc-gate` runs these; failing steps log to `.tmp/gate/<step>.log` (else
`<OS temp>/oc-gate/`), printing one `FAIL` line each + summary (`.tmp/` self-ignores via `.tmp/.gitignore`).

- `npm run gate:changed` (`scripts/gate.ts`) runs `run.tasks` (`config/run.ts`) via `vp run <step>`, fastest
  first, skipping `deferredFromChanged` (`test:commands`, `test:e2e`) and `standaloneTasks` (`pack`, `test`),
  replaying unchanged steps, stopping on first failure (defers `test:commands`/`test:e2e` to `npm run gate` and CI).
- `npm run gate` (`--full`) runs all gate steps cached (replaying unchanged steps, continuing past failures);
  pass `-- --fresh` only to reset cache (`vp cache clean`); `npm run gate:changed -- <step> …` runs named steps.
- CI (`.github/workflows/ci.yml`): `test` (`setup-vp`, Vite Task cache) runs `vp run context` and `npm run gate`
  on PRs (Node `26`) and `main` / manual (`["24.15.0", "26"]`); `audit` runs `npm audit --audit-level=high`;
  `zizmor` checks `actions.lock` (`gh actions-lock` after `uses:`) and workflows. Required checks: `ci`, `title`.
- Atomic `run.tasks` (`config/run.ts`): `check` (`vp check`: format + lint + `tsconfig.json` type check), `knip`,
  `spellcheck`, `markdownlint`, `docs:check`, `context:budget`, `test:core`, `test:commands`, `test:e2e`, plus
  standalone `pack` (`vp pack`) and sequential composite `test` (`test:core` → `test:commands` → `test:e2e`).
- `context:budget`: `node scripts/context-budget.ts` (`AGENTS.md` + `trigger: always_on` files in `.agents/rules/`
  rendered in scratch via `--targets antigravity-cli`, then `rulesync doctor --strict`).
- Hooks (`.agents/hooks.json`): `PostToolUse` runs `scripts/after-edit.ts` on `edit_file|write_file`
  (`vp check --fix --continue-on-error`, silent).
- `test:core`, `test:commands`, `test:e2e`: `vp test run --project <level>` (`config/run.ts`); fixture-backed tests
  (see `.rulesync/rules/tests.md`).

## Commands

- `npm run context` — regenerates local harness files from `.rulesync/` after `ownctx install` or pulls (needs `npm ci`).
- `npm ci && npm run context` — bootstraps a new linked worktree under `.worktrees/` (deps and local harness files).
- `npm run docs:write` — regenerates `scripts/docs.ts` outputs after `schemas/` or command edits.
- `vp check` — standalone format + lint + type-check; `npx vp test run --project <name> <file>` — runs one test file.
- `vp run pack` (or `npx vp pack`) — builds `dist/` (cache-restorable via `vp run pack`).

## Sources of truth

- Rulesync test/generation pin — `devDependencies.rulesync` (`package.json`); `scripts/rulesync-tables.ts`
  generates `src/core/rulesync-targets.generated.ts` from it (runtime accepts any valid installed Rulesync version).
- Exit codes — `EXIT` (`src/core/exit.ts`); `scripts/docs-commands.ts` builds `docs/reference.md`'s table from it.

## Practices

- Official templates live in `ownctx/templates` (`rulesync/spec-driven`); sync `.rulesync/**/oc-*`
  via `npx vp pack`, `node dist/cli.mjs upgrade` (or `install <templates-checkout>/rulesync/spec-driven`), and
  `npm run context` (see `.rulesync/rules/template-practices.md` for customization and authoring rules).
- Make installer re-runs write a file only when its content changes, not to reformat it.
- Keep user-facing docs and CLI hints Rulesync-version-agnostic (use `manifest.rulesync` / `--rulesync-version` / `latest`).
- Follow the two-contract Rulesync thin-orchestrator boundary and upgrade checklist in `.rulesync/rules/lib-rulesync.md`.

## Architecture

`src/cli.ts` → `commands/` → `features/<capability>/` → `engines/` → `core/` (imports go down only, tests included;
`ARCHITECTURE.md`): `commands/<command>.ts` parses, calls one feature, prints;
`features/<capability>/<capability>[-<what>].ts` (unique basename in `src/`) moves to `core/` if product-agnostic,
`engines/<format>/` if format-specific; no barrel, `index.ts`, or facade.
