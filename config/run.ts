// The `run` block of `vite.config.ts`: atomic Vite Task tasks and gate selection lists.
import type { UserConfig } from "vite-plus";

// Prefixing each atomic command with the running Node version lets Vite Task invalidate entries on
// Node upgrades while keeping bare `vp run <task>` and `scripts/gate.ts` on identical cache keys
// without external env vars (Vite Task parses `VAR=value cmd` natively on every platform).
// The rulesync the tests run is the installed devDependency, which the lockfile among the inputs pins.
const nodeEnv = `OWNCTX_NODE=${process.version}`;
// TMPDIR reaches every atomic task untracked: Vite Task passes TMP and TEMP but not TMPDIR, so on
// POSIX child scratch folders would land in the system /tmp whatever the caller set.
const gateCache = { untrackedEnv: ["TMPDIR"] };

// What builds `dist/`: the sources, the pack config, and the modules it imports, the installed
// packages by the lockfile.
const built = [
  "src/**",
  "vite.config.ts",
  "config/**",
  "tsconfig.json",
  "package.json",
  "package-lock.json",
];

// What a CLI test project reads or starts, so that a project runs whole when one of them changed
// and replays otherwise. Explicit, since automatic tracking would also follow the child processes
// the tests start. Beside the build and the tests (their fixtures and helpers): the scripts the
// tests import and run (the gate's), and what `src/` reads at run time (the schemas).
const cliTestReads = [...built, "test/**", "scripts/**", "schemas/**"];
// Core tests (`src/{core,engines,features}/**/*.test.ts`, `src/cli.test.ts`, `test/*.test.ts`):
// include `docs/**` for `test/docs*.test.ts` and exclude e2e and command test files so editing
// those suites replays `test:core`.
const coreReads = [...cliTestReads, "docs/**", "!test/e2e/**", "!src/commands/**/*.test.ts"];
// Command tests (`src/commands/**/*.test.ts`): share `src/`, `test/helpers/`, and fixtures,
// excluding non-command test files so edits there replay `test:commands`.
const commandsReads = [
  ...cliTestReads,
  "!test/e2e/**",
  "!test/*.test.ts",
  "!src/core/**/*.test.ts",
  "!src/engines/**/*.test.ts",
  "!src/features/**/*.test.ts",
  "!src/cli.test.ts",
];
// These are the files the packed tarball and the e2e tests read: no e2e test reads a test
// outside test/e2e/ or a script.
const e2eReads = [
  ...built,
  // The tests beside the sources build nothing.
  "!src/**/*.test.ts",
  // package.json `files`, and what npm always packs.
  "schemas/**",
  "docs/templates/**",
  "CHANGELOG.md",
  "README.md",
  "LICENSE",
  "test/e2e/**",
  "test/helpers/**",
  "test/fixtures/**",
];

// A test step's log holds only its failures, as the gate's output does: Vitest picks its agent reporter
// by itself only when it sees an agent's variable, which Vite Task does not pass the step; a named
// reporter replaces the default one, and with it the `::error` annotations a GitHub Actions run shows
// under a failing step (scripts/gate.ts), so that reporter is named too.
const REPORTERS = "--reporter=agent --reporter=github-actions";
const testProject = (project: string, input: readonly string[]) => ({
  command: `${nodeEnv} vp test run --project ${project} ${REPORTERS}`,
  cache: { ...gateCache, input: [...input], output: [] },
});

export const run = {
  // The gate's steps, in the order `scripts/gate.ts` runs them: by duration on a miss, fastest first,
  // since `gate:changed` stops at the first failure; the steps under ~3 s by kind (static checks of
  // code then prose, generated files), then the tests. Each misses the cache when a file it read or the
  // Node version changes. Standalone tasks (`pack`, `test`) live at the end and are excluded from the
  // gate unless explicitly named.
  tasks: {
    check: { command: `${nodeEnv} vp check`, cache: gateCache },
    knip: {
      command: `${nodeEnv} knip --max-issues 0 --treat-config-hints-as-errors`,
      cache: gateCache,
    },
    // cspell's own cache rechecks only the changed files on a miss; it reads and writes it, which
    // Vite Task tracks as a rebuildable input.
    spellcheck: {
      command: `${nodeEnv} cspell lint --no-progress --cache --cache-location .tmp/cspell/.cspellcache`,
      cache: gateCache,
    },
    markdownlint: { command: `${nodeEnv} markdownlint-cli2`, cache: gateCache },
    // Fast generated docs + rulesync tables only (no child processes); auto-tracked by Vite Task.
    "docs:check": { command: `${nodeEnv} node scripts/docs.ts --check`, cache: gateCache },
    "context:budget": { command: `${nodeEnv} node scripts/context-budget.ts`, cache: gateCache },
    // Explicit inputs and no outputs on the three test projects, so Vite Task does not trace the suite:
    // tracing its thousands of child processes filled /tmp with `vite-task-fspy-*.shm` (exit 135), and
    // a traced task cannot start the cached `vp run` that the tests of `scripts/gate.ts`
    // and the shipped gate contract run ("Failed to spawn process: Invalid argument").
    "test:core": testProject("core", coreReads),
    // Deferred out of gate:changed (`deferredFromChanged`), run by `npm run gate` and CI.
    "test:commands": testProject("commands", commandsReads),
    "test:e2e": testProject("e2e", e2eReads),
    // Standalone tasks excluded from `gate:changed` and `gate` unless explicitly named.
    pack: { command: `${nodeEnv} vp pack`, cache: gateCache },
    test: { command: ["vp run test:core", "vp run test:commands", "vp run test:e2e"] },
  },
} satisfies UserConfig["run"];

// Steps left out of `gate:changed` unless named, which `scripts/gate.ts` reads: heavier test
// suites stay deferred to `npm run gate` and CI so the inner loop remains fast without losing
// pre-push coverage.
export const deferredFromChanged: readonly (keyof typeof run.tasks)[] = [
  "test:commands",
  "test:e2e",
];

// Standalone tasks skipped by both `gate:changed` and `gate` (`--full`) unless explicitly named.
export const standaloneTasks: readonly (keyof typeof run.tasks)[] = ["pack", "test"];
