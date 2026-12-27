---
targets: ["*"]
description: "tests: writing checks that fail when the behavior breaks"
globs: ["test/**", "src/**/*.test.ts"]
---

# tests

- Three fixture-backed, folder-based Vitest projects (`vite.config.ts`) use a single `*.test.ts` suffix (zero
  `.integration.test.ts` files, no Node `--permission`) to keep `gate:changed` fast and prove each behavior at the
  lowest level: `core` (`test:core`: `src/{core,engines,features}/**/*.test.ts`, `src/cli.test.ts`, `test/*.test.ts`)
  runs in `gate:changed`; `commands` (`test:commands`: `src/commands/**/*.test.ts`) and `e2e` (`test:e2e`:
  `test/e2e/**/*.test.ts`) run when named, under `npm run gate`, and in CI.
- Colocate every `src/**/*.test.ts` beside a sibling `<stem>.ts` file: at most one `<module>.test.ts` per
  logic-bearing module or command, organized with `describe()` blocks; create zero dedicated test files for thin glue
  and never split tests into `.integration.test.ts` pairs or per-scenario `<command>-<scenario>` micro-files.
- Write no filler tests in `ownctx`: do not pin ANSI/SGR escape codes or spinner frames, do not assert Valibot schema
  or Commander option/help library behavior, and do not repeat shared
  guards across layers or commands.
- Keep command-level repeats out of `commands` — each extra command test spawns two to three rulesync child processes.
  <!-- evidence: 368 of the integration level's 502 tests drove a command, 2.8 s each, 2026-12-10;
  remove when: a command test starts no child process -->
- Apply the shared-guard split (`trustStep`, `checkRemoved`, template pin refusals) with that command's own
  input at each entry point.
  <!-- evidence: multi-command guards were tested repeatedly across every command, 2026-12-09; remove when:
  commands share one guard entry -->
- Test a command's happy path, each exit code, and each refusal that protects a file of the user's once at the
  command level, through the CLI's parser in process (`cli()`, `test/helpers/in-process.ts`) and the real
  rulesync — the command level is where these behaviors exist, and a double of rulesync would test a path
  that does not ship.
  <!-- evidence: the developer chose the real rulesync with fewer command tests over a double or a replay,
  2026-12-10; remove when: the CLI stops running rulesync -->
- Test CLI behavior and docs generation strictly on fixtures under `test/fixtures/`; never couple Vitest tests to
  external official template prose or self-hosted `.rulesync/**/oc-*` copies.
  <!-- evidence: spec-driven rendering tests coupled template prose and self-hosted `.rulesync/**/oc-*` copies to
  Vitest; remove when: templates ship executable runtime code that cannot be verified on fixtures -->
- Test the gate through `scripts/gate.ts`'s own behavior (fail-fast, what it prints, a step's log) in
  `test/gate.test.ts`, and leave each step's detection to its tool — a seeded violation per step tests the tool, whose
  own project tests it.
  <!-- evidence: the developer ruled out checks that weigh on the workflow, 2026-12-10;
  remove when: the gate stops being a script of this repository -->
- Exercise `<NODE_FLOOR` refusal and launcher fallback paths locally via `node --import` overriding
  `process.versions.node` (never downloading Node binaries in tests); `refusingNode()` checks bundled packages and
  Rulesync against the floor while `main` CI runs Node `["24.15.0", 26]`.
- Feed tests inputs the step under test alters (e.g., parseable YAML for an import-skip check) so a broken
  step cannot pass vacuously.
  <!-- evidence: an import-skip check fed only YAML that does not parse, 2026-12-09; a temp-folder check, a
  comment-in-block test, a log-folder check, and "still tracked" passed with their code disabled, 2026-11;
  remove when: a review finds no such test in a quarter -->
- Check a written path per segment (`isInside`, `src/core/schemas/file-entry-schema.ts`), not by a string prefix.
  <!-- evidence: `rowOf`'s `startsWith` (rulesync-kinds.ts:74), 2026-12-09; remove when: path checks share
  one helper -->
- Use a double only at the terminal boundary (the terminal's streams and `src/core/prompts.ts`); `core` and
  `commands` share setup in `test/helpers/worker-setup.ts` to keep child processes offline and free of Vitest's
  `NODE_ENV=test` — any other double tests code that does not ship. Leave to e2e only what needs the installed
  tarball: the bin's exit codes and streams, a real terminal, the installed layout.
  <!-- evidence: the developer chose the real rulesync, 2026-12-10; remove when: the CLI has another boundary
  beside the terminal -->
- Start a child process, git, rulesync, npm, or the CLI, with the environment of `test/helpers/env.ts`
  (`childEnv`, or `sandbox` for the test's own process): it keeps git inside the scratch folder
  (`GIT_CEILING_DIRECTORIES`), points Node's compile cache outside any watched folder, and stubs PATH in one
  spelling, since Windows reads `Path` and `PATH` as one variable — git finding a repository above the temp
  folder would pass for the behavior under test.
  <!-- evidence: the compile cache showed up in a temp-folder check, and restoring a second PATH spelling deleted
  PATH on Windows, 2026-11; remove when: the tests start no child process -->
- Run a fallback that assumes rulesync is absent with `pathWithoutRulesync(…)` (`test/helpers/env.ts`) — the
  PATH of `childEnv` holds the repository's rulesync on purpose, as a host's global copy, so the fallback would
  otherwise find it.
  <!-- evidence: npm and Vite Task serve the repository's devDependencies on PATH, which a project does not
  have; remove when: rulesync leaves the devDependencies -->
