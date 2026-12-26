// Version-decoupled `ensureRulesync`: install spec precedence (`--rulesync-version` >
// `manifest.rulesync` > prompt/"latest"), shell-quoting of non-plain specs, package-manager
// detection, and non-blocking warning when the installed copy falls outside `manifest.rulesync`.
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { fakeBin } from "../../../test/helpers/bin.ts";
import { confirm, text } from "../../core/prompts.ts";
import { ensureRulesync, type RulesyncResolveOptions } from "./rulesync-install.ts";

vi.mock(import("../../core/prompts.ts"));

const APP = JSON.stringify({ name: "app" });

function emptyPath(): void {
  vi.stubEnv("PATH", "");
  if (process.platform === "win32") vi.stubEnv("Path", "");
}

function stubTty(on: boolean): void {
  for (const stream of [process.stdin, process.stdout, process.stderr]) {
    const before = Object.getOwnPropertyDescriptor(stream, "isTTY");
    Object.defineProperty(stream, "isTTY", { value: on, configurable: true, writable: true });
    onTestFinished(() => {
      if (before === undefined) Reflect.deleteProperty(stream, "isTTY");
      else Object.defineProperty(stream, "isTTY", before);
    });
  }
}

const installed = (version: string): Record<string, string> => ({
  "node_modules/rulesync/package.json": JSON.stringify({
    name: "rulesync",
    version,
    bin: { rulesync: "dist/cli/index.js" },
  }),
  "node_modules/rulesync/dist/cli/index.js": `console.log(${JSON.stringify(version)});`,
});

const line = (install: string) =>
  new RegExp(
    `: run ${install.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")}, then run the command again`,
    "u",
  );

async function refusal(
  files: Readonly<Record<string, string>>,
  options: RulesyncResolveOptions = {},
  folder = ".",
): Promise<string> {
  emptyPath();
  await using project = await createFixture(files);
  const root = join(project.path, folder);
  try {
    await ensureRulesync(root, options);
  } catch (error) {
    if (error instanceof Error && error.name === "RulesyncError") return error.message;
    throw error;
  }
  throw new Error("ensureRulesync succeeded with no rulesync installed");
}

describe("the install line (2-step spec selection and shell quoting)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses --rulesync-version over manifest.rulesync, unquoted when plain and quoted when a range", async () => {
    const files = { "package.json": APP };
    expect(await refusal(files, { version: "50.0.0", range: ">=45.0.0" })).toMatch(
      line("npm install -D rulesync@50.0.0"),
    );
    expect(await refusal(files, { version: "^48.0.0" })).toMatch(
      line('npm install -D "rulesync@^48.0.0"'),
    );
  });

  it("uses manifest.rulesync with shell quoting when --rulesync-version is absent", async () => {
    const files = { "package.json": APP };
    expect(await refusal(files, { range: ">=45.0.0" })).toMatch(
      line('npm install -D "rulesync@>=45.0.0"'),
    );
  });

  it("defaults to rulesync@latest off-TTY when neither version nor range is set", async () => {
    const files = { "package.json": APP, "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" };
    const message = await refusal(files);
    expect(message).toMatch(line("pnpm add -D rulesync@latest"));
  });

  it("finds a workspace member's manager from the lockfile at its workspace root", async () => {
    const files = {
      "package.json": JSON.stringify({ name: "mono", private: true }),
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
      "packages/app/package.json": APP,
    };
    expect(await refusal(files, {}, "packages/app")).toMatch(line("pnpm add -D rulesync@latest"));
  });

  it("adds -W for yarn classic at a workspace root, which refuses the add without it", async () => {
    const workspace = { name: "mono", private: true, workspaces: ["packages/*"] };
    const files = {
      "package.json": JSON.stringify(workspace),
      "yarn.lock": "# yarn lockfile v1\n",
    };
    expect(await refusal(files)).toMatch(line("yarn add -D rulesync@latest -W"));
  });

  it("installs as a devDependency when no channel is given (mode native) and the project has a package.json", async () => {
    const files = { "package.json": APP };
    expect(await refusal(files, { channel: undefined })).toMatch(
      line("npm install -D rulesync@latest"),
    );
  });

  it("advises npm ci when package.json already declares rulesync without node_modules", async () => {
    const files = {
      "package.json": JSON.stringify({ name: "app", devDependencies: { rulesync: "^48.0.0" } }),
    };
    expect(await refusal(files, { version: "50.0.0" })).toMatch(line("npm ci"));
  });

  it("prompts interactively pre-filled with latest when neither version nor range is set", async () => {
    stubTty(true);
    vi.mocked(text).mockImplementationOnce(async (_message, initial, check) => {
      expect(initial).toBe("latest");
      expect(check("bad spec")).toBeDefined();
      expect(check("50.0.0")).toBeUndefined();
      return "50.0.0";
    });
    let asked = "";
    vi.mocked(confirm).mockImplementationOnce(async (message) => {
      asked = message;
      return false;
    });
    const message = await refusal({ "package.json": APP }, { flags: {} });
    expect(asked).toContain("npm install -D rulesync@50.0.0");
    expect(message).toMatch(line("npm install -D rulesync@50.0.0"));
  });
});

describe("range mismatch warning (non-blocking)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("warns naming installed version and expected range without blocking when pre-installed copy is outside range", async () => {
    emptyPath();
    await using project = await createFixture({
      "package.json": APP,
      ...installed("44.0.0"),
    });
    const warnings: string[] = [];
    const found = await ensureRulesync(project.path, {
      range: ">=45.0.0",
      onWarn: (message) => {
        warnings.push(message);
      },
    });
    expect(found).toMatchObject({ origin: "repo", version: "44.0.0" });
    expect(warnings).toEqual([expect.stringMatching(/44\.0\.0.*>=45\.0\.0/u)]);
  });

  it("emits no warning when pre-installed copy satisfies range", async () => {
    emptyPath();
    await using project = await createFixture({
      "package.json": APP,
      ...installed("50.0.0"),
    });
    const warnings: string[] = [];
    const found = await ensureRulesync(project.path, {
      range: ">=45.0.0",
      onWarn: (message) => {
        warnings.push(message);
      },
    });
    expect(found).toMatchObject({ origin: "repo", version: "50.0.0" });
    expect(warnings).toEqual([]);
  });

  it("warns after a fresh install when the newly installed copy falls outside manifest.rulesync", async () => {
    stubTty(true);
    await using project = await createFixture({ "package.json": APP });
    const bin = project.getPath("fake-bin");
    // A fake `npm` that writes a 44.0.0 copy into node_modules/rulesync when invoked.
    await fakeBin(
      bin,
      "npm",
      `const fs = require("node:fs");
fs.mkdirSync("node_modules/rulesync/dist/cli", { recursive: true });
fs.writeFileSync("node_modules/rulesync/package.json", JSON.stringify({ name: "rulesync", version: "44.0.0", bin: { rulesync: "dist/cli/index.js" } }));
fs.writeFileSync("node_modules/rulesync/dist/cli/index.js", 'console.log("44.0.0");');`,
    );
    vi.stubEnv("PATH", bin);
    if (process.platform === "win32") vi.stubEnv("Path", bin);
    vi.mocked(confirm).mockResolvedValueOnce(true);
    const warnings: string[] = [];
    const found = await ensureRulesync(project.path, {
      flags: {},
      version: "44.0.0",
      range: ">=45.0.0",
      onWarn: (message) => {
        warnings.push(message);
      },
    });
    expect(found).toMatchObject({ origin: "repo", version: "44.0.0" });
    expect(warnings).toEqual([expect.stringMatching(/44\.0\.0.*>=45\.0\.0/u)]);
  });
});
