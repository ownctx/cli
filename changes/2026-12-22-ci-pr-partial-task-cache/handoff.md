# ci-pr-partial-task-cache — handoff

Written from: `feat/upgrade-tools-and-rulesync` @ 321a9f7, `changes/2026-12-22-upgrade-tools-and-rulesync`
Language: French

## Goal

Optimize the GitHub Actions CI Vite Task cache (`[repository]`) so a failing `pull_request` run still saves
`node_modules/.vite/task-cache` when at least one gate step passed (and produced new cache entries), letting
subsequent pushes on that same PR replay already-green steps — while strictly keeping partial caches scoped
to that PR and never polluting `main` or release PRs.

## Facts

- Current CI cache wiring — `.github/workflows/ci.yml:49-66`: restores `node_modules/.vite/task-cache` via
  `actions/cache/restore@v6.1.0` (`key: vite-task-v1-${{ runner.os }}-${{ runner.arch }}-node-${{ matrix.node }}-${{ github.run_id }}-${{ github.run_attempt }}`,
  `restore-keys: vite-task-v1-${{ runner.os }}-${{ runner.arch }}-node-${{ matrix.node }}-`), runs
  `vp run context` then `npm run gate`, and saves via `actions/cache/save@v6.1.0` only when `if: success()`.
- `npm run gate` (`node scripts/gate.ts --full`) does NOT clear the Vite Task cache — `scripts/gate.ts:76-88`
  only runs `vp cache clean` when `--fresh` is passed; `--full` runs all 9 steps and continues past failures,
  reporting `gate: <passed> passed (<replayed> replayed), <failed> failed, <skipped> skipped` (`scripts/gate.ts:138-140`).
- GitHub Actions native cache isolation — official GitHub Actions caching docs:
  - A `pull_request` workflow run writes caches exclusively to `refs/pull/<n>/merge`; neither `main`
    (`refs/heads/main`) nor any other PR (including `release-please` PRs on their own `refs/pull/<m>/merge`)
    can read caches written by another PR.
  - A `pull_request` run can read from its own `refs/pull/<n>/merge` and fall back to its base/default branch
    (`main`).
  - Conversely, a `push` to `main` or `workflow_dispatch` on `main` writes directly into `refs/heads/main`,
    which every future PR inherits.
- Release workflows isolation — `.github/workflows/release.yml:55-68`: the `build` job sets `cache: false` on
  `setup-vp` and never restores or saves `node_modules/.vite/task-cache`; `release-please` PRs run `ci.yml`
  under `on: pull_request` with head branch `release-please--branches--main` (isolated to their own
  `refs/pull/<m>/merge`).
- Cache size & avoidance of redundant uploads — observed in run `51151098433` (PR #6): `node_modules/.vite/task-cache`
  is ~235 KiB. Because `Restore Vite Task cache` already populated `node_modules/.vite/task-cache` from `main`
  before `npm run gate` runs, checking folder existence alone cannot distinguish "new steps passed" from
  "0 new steps passed (or `npm ci` / `vp run context` failed before gate)".
- CI security linter — `.github/workflows/ci.yml:87-92`: `zizmor` runs on all workflows with `persona: regular`
  and must stay clean (watch for expression/template-injection or cache-poisoning rules).

## Open questions

- **When to save on failure**: save partial cache only when `github.event_name == 'pull_request'` AND
  `steps.gate.outcome == 'failure'` AND at least one **new** step passed (`passed > replayed`, avoiding
  re-uploading an unchanged `main` cache), or whenever `passed > 0`?
- **How to detect newly passed steps**: emit a lightweight step output from `scripts/gate.ts` via
  `GITHUB_OUTPUT` when `GITHUB_ACTIONS === "true"` (e.g. `passed`, `replayed`, `failed`), or parse the
  summary line in `.github/workflows/ci.yml`?
- **Explicit key scoping & restore priority**: keep the current key (relying on GitHub Actions' ref scope
  isolation) or use a PR-specific key prefix on `pull_request` (e.g. `vite-task-v1-...-pr-<n>-...` with
  two-level `restore-keys`: PR prefix first, then shared `main` prefix) — and verify in `/oc-grill` whether
  GitHub Actions always prefers same-ref matches over newer `main` caches when both match the same
  `restore-keys` prefix?
- **Release PRs exclusion**: exclude `startsWith(github.head_ref, 'release-please--')` from partial-failure
  cache saves (even though their ref scope is already isolated), or allow any `pull_request`?
- **Cache-write safety on failed Vite Task steps**: empirically verify against installed `vite-plus@1.11.1`
  that a failing `vp run <step>` never writes a cacheable/corrupt entry into `node_modules/.vite/task-cache`.

## Start

```text
/oc-plan .tmp/handoff/2026-12-22-ci-pr-partial-task-cache
```
