# Contributing

Contribute to the `ownctx` CLI. Name the target of every request, task, and question as **[package]** or
**[repository]** (see [Glossary](#glossary)). For codebase layout and architectural rules, read
[ARCHITECTURE.md](ARCHITECTURE.md) and its [Invariants](ARCHITECTURE.md#invariants); for current CLI behavior, read
`specs/`. Official templates (`spec-driven` and `template-author`) live in
[`ownctx/templates`](https://github.com/ownctx/templates).

## Quickstart

You need Node 24.15.0 or later and Git. Vite+ (`vp`) comes from `devDependencies`, so prefix commands with `npx vp`
unless you have Vite+ installed globally.

Required setup:

```sh
npm ci                     # install dependencies
```

Inner-loop commands:

```sh
npm run gate:changed       # fast inner-loop gate (replays unchanged steps)
npx vp check               # standalone format + lint + type-check
```

Task-specific commands (run when your change needs them):

```sh
npm run context            # regenerate local harness files from .rulesync/ after pulls or context edits
npm run docs:write         # regenerate docs/reference.md, docs/templates/manifest.md, and generated tables
npx vp run pack            # build dist/ (cache-restorable)
node dist/cli.mjs --help   # run the packed CLI locally
```

## Gate and pull requests

Run `npm run gate:changed` while iterating and `npm run gate` before pushing (replays unchanged steps while running
deferred `test:commands` and `test:e2e` suites; pass `npm run gate -- --fresh` only to reset Vite Task's cache). Run a
named step directly with `npm run gate:changed -- <step>` or `npx vp run <step>`, or run one test file with
`npx vp test run --project <core|commands|e2e> <file>`. See [.rulesync/rules/project.md](.rulesync/rules/project.md)
for step definitions and [.rulesync/rules/tests.md](.rulesync/rules/tests.md) for test placement and Vitest project
layout.

- **CI checks**: pull requests run `test` (`npm run gate` with Vite Task cache) on Node 26; `main` runs `test` across
  Node 24.15.0 and 26. Merging requires `ci` and `title` (`.github/workflows/ci.yml` and `title.yml`).
- **Workflow pins**: every GitHub Actions `uses:` pins an exact tag, and `.github/workflows/actions.lock` locks its
  commit SHA. If you edit any `uses:` line, run `gh actions-lock` so `zizmor` passes.
- **PR titles**: title every pull request as a Conventional Commit (`feat: ...`, `fix(scope): ...`, `feat!: ...`).
  Squash merges use the PR title as the commit subject and discard branch commit bodies
  (`squash_merge_commit_message: "BLANK"`), so mark breaking changes with `!` in the PR title (or use
  `BEGIN_COMMIT_OVERRIDE` in the PR body). Use `feat:` or `fix:` for user-facing **[package]** changes (including
  `docs/templates/` and `schemas/`), and use hidden types (`docs:`, `chore:`, `refactor:`, `ci:`, or `test:`) for
  **[repository]** changes.
- **Security**: report vulnerabilities privately via the
  [security policy](https://github.com/ownctx/.github/blob/main/SECURITY.md).

## Releases (maintainers)

`release-please` maintains a release pull request on `main` using minimal default Conventional Commit rules: `feat`,
`fix`, `perf`, and `revert` appear in `CHANGELOG.md` and trigger releases (`fix` bumps patch, `feat` bumps minor, and
`!` or `BREAKING CHANGE:` bumps major). `docs`, `chore`, `refactor`, `ci`, `test`, `build`, and `style` stay hidden
and do not open a release. A template written for `1.0` works across `1.x` (`>=1.0.0 <2.0.0`). Merging the release PR
tags the release and runs `.github/workflows/release.yml`, which executes `npm run gate`, packs the tarball, and
stages `ownctx` on npm via `npm stage publish` with trusted publishing and provenance.

- **Approving a staged release**: After the `publish` job finishes, check the queued version with
  `npm stage list ownctx` and approve it with 2FA (`npm stage approve <stage-id>` or the Staged Packages tab on
  npmjs.com). npm trusted publishing is limited to `npm stage publish` so CI alone cannot publish without maintainer
  2FA.
- **Overriding changelog entries or version bumps**: To fix a merged PR's release note or force a version bump
  retroactively, put rewritten Conventional Commits or `Release-As: x.y.z` inside a `BEGIN_COMMIT_OVERRIDE` /
  `END_COMMIT_OVERRIDE` block in the merged PR body (or enter `Release-As: x.y.z` in the squash commit body at merge
  time; Release Please ignores bare `Release-As:` lines in a PR body). Then re-run the latest `release` workflow run
  on `main` via GitHub's **Re-run all jobs** button or `gh run rerun <run-id>`.
- **Updating a behind release PR**: Under `protect-main`, if the release PR reports `BEHIND`, select GitHub's
  **Update branch** button before merging.
- **Dependency PRs**: Dependabot titles PRs `chore(deps): ...` or `chore(ci): ...` so updates ship with the next
  release. If a bundled library in `dist/` needs an immediate security release, retitle its PR `fix(deps): ...` before
  merging.

For template authoring, read [docs/README.md](docs/README.md) and [docs/templates/manifest.md](docs/templates/manifest.md).

## Glossary

Every request, task, or question names its target with one of two labels.

- **[package]**: what npm ships — `ownctx` (CLI in `src/`, bundled into `dist/` by `vp pack` with zero runtime
  `dependencies`), `schemas/`, `docs/templates/` (runtime authoring guides served by `ownctx docs`, including
  [docs/templates/manifest.md](docs/templates/manifest.md)), and `CHANGELOG.md`, plus the context rendered into a host
  project (`.ownctx/`, `.rulesync/` in mode `rulesync`, or harness files in mode `native`).
- **[repository]**: this workshop — repository-only prose docs (`docs/*.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`),
  brand and demo assets (`brand/`, `assets/`), the `oc` context (`.rulesync/`, `rulesync.jsonc`,
  `.ownctx/`, `AGENTS.md`, and `.agents/`), tooling (`scripts/`, `test/`, `config/`, `vite.config.ts`, `.github/`), and
  records (`changes/` and `specs/`).

Where the two meet:

- **Generated package files**: `scripts/docs.ts` generates `docs/reference.md`, `docs/templates/manifest.md`,
  and `src/core/rulesync-targets.generated.ts`; run `npm run docs:write` instead of editing them by hand.
- **Rendered `oc-*` files**: see `.rulesync/rules/template-practices.md` for syncing `oc-*` copies from
  `ownctx/templates` (`spec-driven`) and applying clean in-place `[repository]` customizations. Hand-written rules in
  `.rulesync/rules/` (`project.md`, `cli.md`, `docs.md`, `tests.md`, `template-practices.md`, and `lib-*.md`)
  belong to **[repository]**; edit them in place.
- **`rulesync`**: pinned as a dev dependency in **[repository]** (`devDependencies.rulesync` in `package.json`) for
  tests and table generation. At runtime, **[package]** invokes any valid Rulesync copy installed in the host project
  (or globally) only when a template format or mode requires Rulesync; a native harness-format template on its own
  harness needs none. See `.rulesync/rules/lib-rulesync.md` for the thin-orchestrator boundary between `ownctx` and
  `rulesync` and the upgrade checklist.

### Terms

- **harness**: the lowercase agent product ID (`claudecode`, `antigravity-cli`, `codexcli`, `cursor`, `windsurf`,
  `orca`, etc.) passed to `--harness` without any `rulesync:` prefix and stored in `.ownctx/record.json` (in
  user-facing prose, write `"AI coding agent"`).
- **target**: Rulesync's canonical destination id (`claudecode`, `codexcli`, `antigravity-cli`, etc.) accepted directly
  by `--harness` and `--from`; in a task runner, a named task (`gate:changed`, `gate`).
- **tool**: an agent tool class or CLI program (`npm`, `git`, `rulesync`), never a harness.
- **format / engine**: a template's file format (`rulesync` or any lowercase native harness id) and its renderer in
  `src/engines/`.
- **mode / channel (`rulesyncInstall`)**: what a host project keeps (`rulesync` sources vs `native` harness files) and
  where mode `rulesync` installs Rulesync (`repo` or `global`) — stored as `channel` in `.ownctx/record.json` and
  exposed as `ownctx.rulesync.channel` in Liquid, configured via `--rulesync-install` on the CLI or `rulesyncInstall`
  in `managed.json`.
- **template / catalog / module**: a LiquidJS template folder (`manifest.json` + `files/`), a git repository listing
  templates (`ownctx templates`), and an optional template feature toggled with `ownctx module add` and
  `ownctx module remove`.
- **record / base / reconcile**: `.ownctx/record.json` / `.ownctx/record.local.json` (installed templates and
  pins), `.ownctx/bases/<id>.json` (per-template stored merge base), and the 3-way merge plan run by every
  writing command.
