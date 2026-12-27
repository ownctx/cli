# Architecture

**[repository]**: a map of `src/` for contributors and AI agents. It describes coarse layers, capabilities, and
invariants rather than listing every helper file (`git ls-files src` lists current files).

## Bird's-eye view

`ownctx` renders one or more agent context templates (official templates hosted in `gh:ownctx/templates`, npm packages,
Git refs, or local folders) with a project's or user's answers through a per-format engine: `rulesync` for shared
`.rulesync/` sources, or standalone `native` for any lowercase harness format without Rulesync. Installed state lives in
`.ownctx/record.json` (committed) and `.ownctx/record.local.json` (personal `--gitignored`, fenced in
`$GIT_COMMON_DIR/info/exclude`), with per-template 3-way merge bases in `.ownctx/bases/<id>.json`. Every writing command
records edits in an in-memory tree, previews changes, flushes atomically on confirmation, and runs an optional
post-write hook.

```mermaid
flowchart LR
  CLI["src/cli.ts"] --> CMD["src/commands/"]
  CMD --> FEAT["src/features/"]
  FEAT --> ENG["src/engines/"]
  FEAT --> CORE["src/core/"]
  ENG --> CORE
  CORE --> PROC["core/process.ts"]
  PROC -. child processes .-> EXT["git · npm · optional rulesync"]
```

## Code map

| Folder                | Owns                                                                          | Key boundary                                    |
| --------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------- |
| `src/cli.ts`          | Bin entry: Node floor check, local `node_modules/ownctx` deferral, boot       | Nothing imports `cli.ts`                        |
| `src/commands/`       | Commander tree (`program*.ts`), thin command handlers, terminal output/errors | Parses flags, calls one feature, prints         |
| `src/features/<cap>/` | Domain workflows, one folder per capability (files prefixed `<cap>-*`)        | No terminal UI imports; returns structured data |
| `src/engines/`        | Per-format renderers: `rulesync/` and standalone `native/` (`nativeEngine`)   | Peer engines cannot import each other           |
| `src/core/`           | Product-agnostic primitives, schemas, `official.ts`, `tree.ts`, `process.ts`  | Imports no feature or engine                    |
| `test/`               | Root tooling/docs tests, shared `test/helpers/`, packed tarball `test/e2e/`   | See `.rulesync/rules/tests.md`                  |

Capabilities under `src/features/`:

- `install` — `install`, `local`, `reconfigure`, `module`, `mode`, `--gitignored`/`--no-metadata`, and interactive prompts.
- `detect` — project environment detectors (existing agent files, package manager, runner, CI, workspaces).
- `template-render` — manifest loading, static Liquid/variable checks, path containment, and pure-Liquid rendering.
- `reconcile` — 3-way merge against `.ownctx/bases/<id>.json`, entry-level JSON/JSONC merge, conflict staging, `upgrade`.
- `plan` — Rulesync-free preview, unified diffs, atomic `HostTree` flush, external ignore edits, and `PostWrite` runner.
- `uninstall` — safe-by-default template removal, reverse-merging shared JSON/JSONC, and conditional Rulesync teardown.
- `detach` — removing `.ownctx/` tracking metadata while preserving rendered files and `.ownctx/templates/`.
- `status` — read-only inspection of installed templates, integrity hashes, exclude blocks, and managed policy drift.
- `persist` — moving templates between `.ownctx/record.local.json` and `.ownctx/record.json`.
- `validate` — deterministic zero-side-effect template validation and in-memory dry rendering.
- `docs` — serving shipped authoring guides (`docs/templates/`) and JSON Schemas (`schemas/`) from `PACKAGE_ROOT`.
- `rulesync` — Rulesync binary resolution/installation, dry-run validation, `PostWrite` hooks, and teardown helpers.
- `import` — importing existing project agent files into `.rulesync/`.
- `render` — standalone `ownctx render` output without `.ownctx/` metadata or Rulesync.
- `templates` — source parsing, official/npm/Git/local resolution, layered `config.json`/`managed.json`, policy, trust.
- `catalogs` — Git catalog cloning, caching, and role-isolated official (`ownctx/`) vs community entry reads.

## Invariants

- **Downward imports only**: `cli.ts` → `commands/` → `features/` → `engines/` → `core/` (including tests); features
  never form import cycles.
- **Engine and Rulesync isolation**: in production code, `engines/native/` and `engines/rulesync/` never import each
  other, and only `features/rulesync/` and `features/import/` import `engines/rulesync/`.
- **Terminal I/O at the edge**: `commander` and `@clack/prompts` load only in `src/cli.ts`, `src/commands/`, and
  `src/core/prompts.ts`; features write through the `Output` interface (`src/core/output.ts`).
- **No barrels or facades**: named exports only, no `index.ts`, kebab-case filenames, and every basename unique in `src/`.
- **Controlled process and network boundary**: no HTTP client or network module in `src/`; every external call (`git`,
  `npm`, `npx`, `rulesync`) runs through `src/core/process.ts`.
- **Bundle-safe package paths**: modules reach shipped `docs/templates/` and `schemas/` via `PACKAGE_ROOT`
  (`src/core/package-root.ts`), never relative `import.meta.url` paths.

`vp check` (or `vp lint`) enforces dependency arrows, engine/Rulesync isolation, terminal library boundaries,
network/spawn restrictions, and kebab-case filenames via `config/lint.ts`.

## Design trade-offs

| Decision                                                 | Why                                                                                   | Rejected                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Zero-dependency `vp pack` ESM bundle on Node `>=24.15.0` | Fast `npx ownctx` with no transitive install tree; native TS for repo scripts         | Runtime `dependencies`; raw `.ts` on npm; standalone binaries       |
| Agent-first `--json` contract + `process.exitCode`       | Deterministic stdout parsing and flushed pipes (`0`/`1`/`2`/`130`)                    | `process.exit()` truncation; prompting on EOF                       |
| In-memory `HostTree` + stored `.ownctx/bases/<id>.json`  | Atomic previews, offline 3-way merges, clean staged conflicts in `.ownctx/conflicts/` | Conflict markers in live files; re-rendering old versions via `npx` |
| Repo-hosted official templates (`gh:ownctx/templates`)   | Single release pipeline for CLI; official templates versioned in Git                  | Bundling templates inside the npm CLI tarball                       |
| Documented tool CLIs (`rulesync --json`, `git`) only     | Survives upstream updates; keeps standalone native templates Rulesync-free            | Bundling `rulesync`; internal API patches; per-harness adapters     |
| Non-blocking local CLI + opt-in `managed.json` policy    | Keeps local workflows unblocked while letting IT enforce source/mode rules            | Host-filesystem sandboxing; heuristic secret scanners               |
