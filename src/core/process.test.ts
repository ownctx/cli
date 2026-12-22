import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, readFile } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it, vi } from "vite-plus/test";
import { envVar, onPath, pathKey, run } from "./process.ts";

const node = process.execPath;
// This module as a URL, for a CLI stand-in that imports it in a process of its own.
const PROCESS = new URL("process.ts", import.meta.url).href;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const holding = (pidFile: string): string => `
  const { spawn } = require("node:child_process");
  const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });
  require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, process.pid + " " + grandchild.pid);
  setInterval(() => {}, 1000);
`;

// Throws until both pids are written, since pid 0 would name the caller's own process group.
async function pidsOf(pidFile: string): Promise<{ child: number; grandchild: number }> {
  const [child = 0, grandchild = 0] = (await readFile(pidFile, "utf8")).split(" ").map(Number);
  if (![child, grandchild].every((pid) => Number.isInteger(pid) && pid > 0))
    throw new Error(`no two pids in ${pidFile} yet`);
  return { child, grandchild };
}

// Never kill pid 0, which targets the caller's own process group.
function killLeft(pids: readonly number[]): void {
  for (const pid of pids.filter((p) => p > 0 && alive(p))) process.kill(pid, "SIGKILL");
}

describe("onPath", () => {
  it("lists a file once when PATH names its folder twice", async () => {
    // An extension Windows' PATHEXT lists, so the same name is found on every OS.
    await using fixture = await createFixture({ "bin/tool.cmd": "" });
    await chmod(fixture.getPath("bin/tool.cmd"), 0o755);
    const bin = fixture.getPath("bin");

    expect(await onPath("tool.cmd", { PATH: [bin, bin].join(delimiter) })).toEqual([
      join(bin, "tool.cmd"),
    ]);
  });

  it("uses the last case-insensitive PATH entry when a later spelling overrides an earlier one", async () => {
    await using fixture = await createFixture({
      "old/tool.cmd": "",
      "new/tool.cmd": "",
    });
    await chmod(fixture.getPath("old/tool.cmd"), 0o755);
    await chmod(fixture.getPath("new/tool.cmd"), 0o755);
    const oldDir = fixture.getPath("old");
    const newDir = fixture.getPath("new");

    expect(await onPath("tool.cmd", { Path: oldDir, PATH: newDir })).toEqual([
      join(newDir, "tool.cmd"),
    ]);
  });
});

describe("envVar", () => {
  it("reads the last case-insensitive match for PATH and PATHEXT", () => {
    expect(envVar({ Path: "/old", PATH: "/new" }, "PATH")).toBe("/new");
    expect(envVar({ pathext: ".CMD" }, "PATHEXT")).toBe(".CMD");
    expect(envVar({ PATHEXT: ".EXE", pathext: ".CMD" }, "PATHEXT")).toBe(".CMD");
    expect(envVar({ OTHER: "1" }, "PATHEXT")).toBeUndefined();
  });
});

describe("pathKey", () => {
  it("folds the case and the separators of a Windows path", () => {
    expect(pathKey("C:\\Tools\\rulesync.CMD", "win32")).toBe(
      pathKey("c:/tools/rulesync.cmd", "win32"),
    );
  });

  it("keeps a POSIX path as it is", () => {
    expect(pathKey("/tools/rulesync", "linux")).not.toBe(pathKey("/Tools/rulesync", "linux"));
  });
});

describe("run with a timeout", () => {
  it("kills the whole tree when a grandchild holds stdout past the timeout", async () => {
    await using fixture = await createFixture();
    const pidFile = fixture.getPath("grandchild.pid");
    const timeout = 1000;
    const started = performance.now();
    const result = await run(node, ["-e", holding(pidFile)], { timeout });
    const elapsed = performance.now() - started;

    expect(result).toMatchObject({ ok: false, reason: "timeout", timeout });
    expect(elapsed).toBeLessThan(timeout + 1500);
    const { grandchild } = await pidsOf(pidFile);
    await vi.waitFor(() => {
      expect(alive(grandchild)).toBe(false);
    });
  });
});

describe("run, killing the tree", () => {
  // `node:*-slim` images have no procps: the kill must not need `ps`. POSIX only: Windows kills a
  // tree with taskkill, never ps.
  it.skipIf(process.platform === "win32")("kills the tree without ps on PATH", async () => {
    await using fixture = await createFixture();
    const pidFile = fixture.getPath("grandchild.pid");
    vi.stubEnv("PATH", dirname(node));
    const result = await run(node, ["-e", holding(pidFile)], { timeout: 500 });

    expect(result).toMatchObject({ ok: false, reason: "timeout" });
    const { grandchild } = await pidsOf(pidFile);
    await vi.waitFor(() => {
      expect(alive(grandchild)).toBe(false);
    });
  });
});

describe("run, forwarding a signal", () => {
  // A child leads its own process group on POSIX, so a closed terminal's SIGHUP reaches the CLI only.
  // Windows has no SIGHUP to send, and a child there stays in the CLI's console.
  it.skipIf(process.platform === "win32")("ends the tree with the CLI on SIGHUP", async () => {
    await using fixture = await createFixture();
    const pidFile = fixture.getPath("pids");
    const script = `import { run } from ${JSON.stringify(PROCESS)};
await run(process.execPath, ["-e", ${JSON.stringify(holding(pidFile))}], { timeout: 60_000 });`;
    const holder = spawn(node, ["--input-type=module", "-e", script], { stdio: "ignore" });
    const exited = once(holder, "exit");
    const pids = await vi.waitFor(() => pidsOf(pidFile), { timeout: 10_000 });
    const both = (): boolean[] => [alive(pids.child), alive(pids.grandchild)];
    try {
      holder.kill("SIGHUP");
      expect(await exited).toEqual([null, "SIGHUP"]);
      await vi.waitFor(
        () => {
          expect(both()).toEqual([false, false]);
        },
        { timeout: 3000 },
      );
    } finally {
      killLeft([pids.child, pids.grandchild]);
    }
  });
});

describe("run", () => {
  it("removes a variable set to undefined and sets the others", async () => {
    vi.stubEnv("npm_config_package", "ownctx");
    const result = await run(
      node,
      ["-e", "process.stdout.write(`${process.env.npm_config_package}|${process.env.OWNCTX_SET}`)"],
      { env: { npm_config_package: undefined, OWNCTX_SET: "set" } },
    );
    expect(result).toMatchObject({ ok: true, stdout: "undefined|set" });
  });
});
