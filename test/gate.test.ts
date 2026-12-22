// Gate runner checks: `scripts/gate.ts` drives Vite Task steps, writes logs, prints failure
// lines and summaries, selects `--full`/`--fresh`/changed steps, excludes standalone tasks unless
// named, shares cache hits with bare `vp run`, and groups logs in GitHub Actions.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  failLine,
  logOf,
  project,
  replayedIn,
  RUN_FOLDER,
  summary,
  task,
  versionsIn,
  viteConfig,
} from "./helpers/gate-project.ts";
import { MODE_BITS_HOLD } from "./helpers/project.ts";

// The scratch project's three steps: `ok` and `last` pass, `broken` exits 3 in between.
const broken = (logs: string) => failLine(logs, "broken", 3);

describe("a green run", () => {
  it("prints only the summary line when every step passes, and exits 0", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await s.fs.writeFile("project/broken.mjs", task("broken", 0));
    const result = await gate();
    expect(result.exitCode).toBe(0);
    expect(result.lines).toEqual([summary(logs, { passed: 3 })]);
    for (const step of ["ok", "broken", "last"])
      expect(existsSync(join(logs, `${step}.log`))).toBe(true);
    // The version embedded in the task command prefix reaches the step.
    expect(versionsIn(join(logs, "ok.log"))).toEqual({ node: process.version });
  });
});

describe("a failing step", () => {
  it("prints the failing step's line then the summary, runs no later step, and exits 1", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    const result = await gate();
    expect(result.exitCode).toBe(1);
    expect(result.lines).toEqual([
      broken(logs),
      summary(logs, { passed: 1, failed: 1, skipped: 1 }),
    ]);
    expect(existsSync(join(logs, "last.log"))).toBe(false);
    expect(readFileSync(join(logs, "broken.log"), "utf8")).toMatch(/^broken node=v\d+/mu);
    // `.tmp` ignores itself, so the run leaves git status clean.
    expect((await s.git("status", "--porcelain")).stdout).toBe("");
    expect(readFileSync(join(s.project, RUN_FOLDER, ".gitignore"), "utf8")).toBe("*\n");
  });
});

describe("a run folder that cannot be written", () => {
  it.skipIf(!MODE_BITS_HOLD)(
    "logs in the OS temp folder's oc-gate/ when the run folder's gate/ cannot be written",
    async () => {
      const { s, logs, gate } = await project();
      await using _ = s;
      mkdirSync(logs, { recursive: true });
      chmodSync(logs, 0o555);
      const temp = join(s.fs.path, "tmp");
      mkdirSync(temp);
      try {
        const result = await gate(["ok"], { TMPDIR: temp, TEMP: temp, TMP: temp });
        expect(result.lines).toEqual([summary(join(temp, "oc-gate"), { passed: 1 })]);
        expect(existsSync(join(temp, "oc-gate", "ok.log"))).toBe(true);
      } finally {
        chmodSync(logs, 0o755);
      }
    },
  );
});

describe("a failure under GitHub Actions", () => {
  it("prints a failed step's log in a group after its line under GitHub Actions only", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    const local = await gate();
    expect(local.exitCode).toBe(1);
    expect(local.stdout).toContain(broken(logs));
    expect(local.stdout).not.toMatch(/::group::/u);

    const ci = await gate([], { GITHUB_ACTIONS: "true" });
    expect(ci.exitCode).toBe(1);
    const content = readFileSync(join(logs, "broken.log"), "utf8");
    expect(content).toMatch(/^broken node=v\d+/mu);
    expect(ci.stdout).toBe(
      `${broken(logs)}\n::group::broken log\n${content}::endgroup::\n` +
        summary(logs, { passed: 1, replayed: 1, failed: 1, skipped: 1 }),
    );
  });

  it("appends counters to GITHUB_OUTPUT on a failing --full run while preserving prior lines", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await gate(["ok"]);
    await s.fs.writeFile("github-output", "prior=1\n");
    const output = join(s.fs.path, "github-output");

    const result = await gate(["--full"], { GITHUB_ACTIONS: "true", GITHUB_OUTPUT: output });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(summary(logs, { passed: 2, replayed: 1, failed: 1 }));
    expect(readFileSync(output, "utf8")).toBe(
      "prior=1\npassed=2\nreplayed=1\nfailed=1\nskipped=0\n",
    );
  });

  it("appends counters to GITHUB_OUTPUT on a passing run", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    const output = join(s.fs.path, "github-output");

    const result = await gate(["ok", "last"], { GITHUB_ACTIONS: "true", GITHUB_OUTPUT: output });
    expect(result.exitCode).toBe(0);
    expect(result.lines).toEqual([summary(logs, { passed: 2 })]);
    expect(readFileSync(output, "utf8")).toBe("passed=2\nreplayed=0\nfailed=0\nskipped=0\n");
  });

  it("skips GITHUB_OUTPUT outside GitHub Actions or when unset or empty", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await s.fs.writeFile("github-output", "prior=1\n");
    const output = join(s.fs.path, "github-output");

    const outsideCi = await gate(["ok"], { GITHUB_OUTPUT: output });
    expect(outsideCi.exitCode).toBe(0);
    expect(outsideCi.lines).toEqual([summary(logs, { passed: 1 })]);
    expect(readFileSync(output, "utf8")).toBe("prior=1\n");

    const emptyPath = await gate(["ok"], { GITHUB_ACTIONS: "true", GITHUB_OUTPUT: "" });
    expect(emptyPath.exitCode).toBe(0);
    expect(emptyPath.lines).toEqual([summary(logs, { passed: 1, replayed: 1 })]);
    expect(readFileSync(output, "utf8")).toBe("prior=1\n");

    const unsetPath = await gate(["ok"], { GITHUB_ACTIONS: "true" });
    expect(unsetPath.exitCode).toBe(0);
    expect(unsetPath.lines).toEqual([summary(logs, { passed: 1, replayed: 1 })]);
  });
});

describe("the steps a run selects", () => {
  it("runs every gate step under --full", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    const result = await gate(["--full"]);
    expect(result.exitCode).toBe(1);
    expect(result.lines).toEqual([broken(logs), summary(logs, { passed: 2, failed: 1 })]);
  });

  it("replays warm gate:changed passes under --full while running deferred steps, and resets then repopulates cache under --fresh", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await s.fs.writeFile("project/vite.config.ts", viteConfig(["ok", "test:commands", "test:e2e"]));
    await s.fs.writeFile("project/test-commands.mjs", task("test:commands", 0));
    await s.fs.writeFile("project/test-e2e.mjs", task("test:e2e", 0));

    const changed = await gate();
    expect(changed.exitCode).toBe(0);
    expect(changed.lines).toEqual([summary(logs, { passed: 1 })]);
    expect(existsSync(join(logs, "test-commands.log"))).toBe(false);
    expect(existsSync(join(logs, "test-e2e.log"))).toBe(false);

    const full = await gate(["--full"]);
    expect(full.exitCode).toBe(0);
    expect(full.lines).toEqual([summary(logs, { passed: 3, replayed: 1 })]);
    expect(existsSync(join(logs, "test-commands.log"))).toBe(true);
    expect(existsSync(join(logs, "test:commands.log"))).toBe(false);
    expect(replayedIn(logs, "ok")).toBe(true);
    expect(replayedIn(logs, "test:commands")).toBe(false);
    expect(replayedIn(logs, "test:e2e")).toBe(false);
    expect(logOf(logs, "test:commands")).toMatch(/^test:commands node=/mu);
    expect(logOf(logs, "test:e2e")).toMatch(/^test:e2e node=/mu);

    const freshFull = await gate(["--full", "--fresh"]);
    expect(freshFull.exitCode).toBe(0);
    expect(freshFull.lines).toEqual([summary(logs, { passed: 3 })]);
    expect(replayedIn(logs, "ok")).toBe(false);
    expect(replayedIn(logs, "test:commands")).toBe(false);
    expect(replayedIn(logs, "test:e2e")).toBe(false);

    const warmFull = await gate(["--full"]);
    expect(warmFull.exitCode).toBe(0);
    expect(warmFull.lines).toEqual([summary(logs, { passed: 3, replayed: 3 })]);

    const freshChanged = await gate(["--fresh"]);
    expect(freshChanged.exitCode).toBe(0);
    expect(freshChanged.lines).toEqual([summary(logs, { passed: 1 })]);
    expect(replayedIn(logs, "ok")).toBe(false);

    const warmChanged = await gate();
    expect(warmChanged.exitCode).toBe(0);
    expect(warmChanged.lines).toEqual([summary(logs, { passed: 1, replayed: 1 })]);

    await s.fs.writeFile("project/test-commands.mjs", task("test:commands", 3));
    const failedColon = await gate(["test:commands"]);
    expect(failedColon.exitCode).toBe(1);
    expect(failedColon.lines).toEqual([
      failLine(logs, "test:commands", 3),
      summary(logs, { failed: 1 }),
    ]);
    expect(existsSync(join(logs, "test-commands.log"))).toBe(true);
    expect(existsSync(join(logs, "test:commands.log"))).toBe(false);
  });

  it("excludes standalone tasks from default and --full runs, and runs them when explicitly named", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await s.fs.writeFile("project/vite.config.ts", viteConfig(["ok", "pack", "test"]));
    await s.fs.writeFile("project/pack.mjs", task("pack", 0));
    await s.fs.writeFile("project/test.mjs", task("test", 0));

    const changed = await gate();
    expect(changed.exitCode).toBe(0);
    expect(changed.lines).toEqual([summary(logs, { passed: 1 })]);
    expect(existsSync(join(logs, "pack.log"))).toBe(false);
    expect(existsSync(join(logs, "test.log"))).toBe(false);

    const full = await gate(["--full"]);
    expect(full.exitCode).toBe(0);
    expect(full.lines).toEqual([summary(logs, { passed: 1, replayed: 1 })]);
    expect(existsSync(join(logs, "pack.log"))).toBe(false);
    expect(existsSync(join(logs, "test.log"))).toBe(false);

    const named = await gate(["pack", "test"]);
    expect(named.exitCode).toBe(0);
    expect(named.lines).toEqual([summary(logs, { passed: 2 })]);
    expect(logOf(logs, "pack")).toMatch(/^pack node=/mu);
    expect(logOf(logs, "test")).toMatch(/^test node=/mu);
  });
});

describe("an untouched step", () => {
  it("replays an untouched step and still writes its log", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await gate();
    rmSync(join(logs, "ok.log"));
    const again = await gate();
    // A failed step is not cached: it runs again.
    expect(again.lines).toEqual([
      broken(logs),
      summary(logs, { passed: 1, replayed: 1, failed: 1, skipped: 1 }),
    ]);
    expect(replayedIn(logs, "ok")).toBe(true);
    expect(logOf(logs, "ok")).toMatch(/^ok node=/mu);
  });
});

describe("a passing step serves every later run", () => {
  it("refuses --full and --fresh with named steps, keeping every cached pass", async () => {
    const { s, logs, gate } = await project();
    await using _ = s;
    await gate();

    const fullStep = await gate(["--full", "ok"]);
    expect(fullStep.exitCode).toBe(2);
    expect(fullStep.stderr).toMatch(/gate takes no steps; use gate:changed -- <step>/u);

    const freshStep = await gate(["--fresh", "ok"]);
    expect(freshStep.exitCode).toBe(2);
    expect(freshStep.stderr).toMatch(/--fresh takes no steps/u);

    expect((await gate()).lines).toEqual([
      broken(logs),
      summary(logs, { passed: 1, replayed: 1, failed: 1, skipped: 1 }),
    ]);
  });
});

describe("a pass shared with bare `vp run <step>`", () => {
  it("shares a vp tool's pass between gate.ts and bare `vp run <step>`, both ways", async () => {
    const { s, logs, gate, runTask } = await project();
    await using _ = s;
    const nodeEnv = `OWNCTX_NODE=${process.version}`;
    // A vp tool reports the NODE_ENV it ran with, which Vite Task fingerprints: gate.ts must pass the
    // caller's, not the one its own config loading set, and the command prefix removes any external env.
    await s.fs.writeFile(
      "project/vite.config.ts",
      `export default {\n  run: {\n    tasks: {\n      check: { command: "${nodeEnv} vp fmt --check fmt.ts", cache: { untrackedEnv: ["TMPDIR"] } },\n    },\n  },\n};\n`,
    );
    await s.fs.writeFile("project/fmt.ts", "export const one = 1;\n");
    // A first run creates the run folder, which `vp fmt` lists with the workspace root.
    expect((await gate(["check"])).exitCode).toBe(0);

    await s.fs.writeFile("project/fmt.ts", "export const two = 2;\n");
    expect(await runTask("check")).toMatchObject({ exitCode: 0 });
    const replayed = await gate(["check"]);
    expect(replayed.lines).toEqual([summary(logs, { passed: 1, replayed: 1 })]);
    expect(logOf(logs, "check")).not.toMatch(/cache miss/u);

    await s.fs.writeFile("project/fmt.ts", "export const three = 3;\n");
    expect((await gate(["check"])).lines).toEqual([summary(logs, { passed: 1 })]);
    const byHand = await runTask("check");
    expect(byHand.exitCode).toBe(0);
    expect(byHand.stdout).toMatch(/cache hit, replaying/u);
  });
});
