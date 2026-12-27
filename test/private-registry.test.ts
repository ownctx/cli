// Private registry checks: `.npmrc`-configured registries serve official, scoped, and rulesync
// packages while any public-registry fallback hits the refusing proxy (./helpers/private-registry.ts).
import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import spawn from "nano-spawn";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import pkg from "../package.json" with { type: "json" };
import { confirm, text } from "../src/core/prompts.ts";
import { ensureRulesync } from "../src/features/rulesync/rulesync-install.ts";
import { resolveTemplate } from "../src/features/templates/templates-resolve.ts";
import { pathWithoutRulesync } from "./helpers/env.ts";
import { FIXTURE_TEMPLATE } from "./helpers/fixture-template.ts";
import { terminal } from "./helpers/in-process.ts";
import { type PrivateRegistry, privateRegistry } from "./helpers/private-registry.ts";
import { TESTED_MAJOR } from "./helpers/project.ts";
import { RECORDED } from "./helpers/record.ts";
import { recording } from "./helpers/recording.ts";
import { createTempTemplate } from "./helpers/temp-template.ts";

vi.mock(import("../src/core/prompts.ts"));

const OFFICIAL = `@ownctx/template-${RECORDED.template.id}`;
const OFFICIAL_VERSION = `${RECORDED.template.version.split(".")[0] ?? ""}.99.0`;
const RULESYNC_VERSION = `${String(TESTED_MAJOR)}.99.0`;

async function publishedTemplates(): Promise<PrivateRegistry> {
  const official = await createFixture(FIXTURE_TEMPLATE);
  const manifest = await official.readFile("manifest.json", "utf8");
  await official.writeFile(
    "manifest.json",
    manifest.replace(/"version": "[^"]*"/u, `"version": "${OFFICIAL_VERSION}"`),
  );
  const kit = await createTempTemplate({ "rules/a.md": "kit\n" }, { id: "kit", version: "1.2.0" });
  const registry = await privateRegistry([
    { name: OFFICIAL, version: OFFICIAL_VERSION, dir: official.path },
    { name: "@acme/kit", version: "1.2.0", dir: kit.path },
  ]);
  await Promise.all([official.rm(), kit.rm()]);
  return registry;
}

// rulesync stub whose bin prints what ownctx reads of it.
async function publishedRulesync(): Promise<PrivateRegistry> {
  const latest = await createFixture({
    "package.json": JSON.stringify({ bin: { rulesync: "cli.mjs" } }),
    "cli.mjs": `#!/usr/bin/env node\nconsole.log(${JSON.stringify(RULESYNC_VERSION)});\n`,
  });
  const registry = await privateRegistry([
    { name: "rulesync", version: RULESYNC_VERSION, dir: latest.path },
  ]);
  await latest.rm();
  return registry;
}

// Built ownctx package staged with its shipped runtime files and zero dependencies.
async function publishedOwnctx(): Promise<PrivateRegistry> {
  const repoRoot = join(import.meta.dirname, "..");
  const vpBin = join(
    repoRoot,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "vp.cmd" : "vp",
  );
  const staged = await createFixture({});
  try {
    await spawn(vpBin, ["pack", "--out-dir", join(staged.path, "dist")], { cwd: repoRoot });
    await Promise.all([
      cp(join(repoRoot, "schemas"), join(staged.path, "schemas"), { recursive: true }),
      mkdir(join(staged.path, "docs"), { recursive: true }).then(() =>
        cp(join(repoRoot, "docs", "templates"), join(staged.path, "docs", "templates"), {
          recursive: true,
        }),
      ),
      cp(join(repoRoot, "package.json"), join(staged.path, "package.json")),
    ]);
    return await privateRegistry([{ name: pkg.name, version: pkg.version, dir: staged.path }]);
  } finally {
    await staged.rm();
  }
}

function served(publish: () => Promise<PrivateRegistry>) {
  let registry: PrivateRegistry | undefined;
  beforeAll(async () => {
    registry = await publish();
  });
  afterAll(async () => {
    await registry?.[Symbol.asyncDispose]();
  });
  return {
    project: () => registry?.project() ?? Promise.reject(new Error("no registry")),
    proxied: () => registry?.proxied,
  };
}

describe("templates from a private registry the project's .npmrc names", () => {
  const { project, proxied } = served(publishedTemplates);

  it("fetches an @ownctx/* npm template through it", async () => {
    await using scratch = await project();
    const out = recording();
    await using resolved = await resolveTemplate(scratch.project, { source: OFFICIAL }, out);
    expect(out.stderr()).toBe("");
    const pin = { id: RECORDED.template.id, version: OFFICIAL_VERSION, source: "npm" };
    expect(resolved.pin).toEqual({ ...pin, package: OFFICIAL });
    expect(proxied()).toEqual([]);
  });

  it("fetches a package named by its scoped name through it", async () => {
    await using scratch = await project();
    await using resolved = await resolveTemplate(
      scratch.project,
      { source: "@acme/kit" },
      recording(),
    );
    const pin = { id: "kit", version: "1.2.0", source: "npm", package: "@acme/kit" };
    expect(resolved.pin).toEqual(pin);
    expect(proxied()).toEqual([]);
  });
});

describe("npm installs from a private registry the project's .npmrc names", () => {
  const { project, proxied } = served(publishedRulesync);

  // The install drops the calling npm's `npm_config_*` variables, the proxy among them: the project's
  // `.npmrc` names it, as it names the registry.
  it("installs rulesync through it on a terminal's yes, in the project", async () => {
    await using scratch = await project();
    const npmrc = await scratch.fs.readFile("project/.npmrc", "utf8");
    const proxy = String(scratch.env["npm_config_proxy"]);
    await scratch.fs.writeFile(
      "project/.npmrc",
      `${npmrc}proxy=${proxy}\nhttps-proxy=${proxy}\nnoproxy=127.0.0.1\n`,
    );
    await scratch.fs.writeFile("project/package.json", JSON.stringify({ name: "app" }));
    // No rulesync of the machine's is found, so the offer runs.
    vi.stubEnv("PATH", pathWithoutRulesync());
    terminal(true);
    vi.mocked(text).mockResolvedValue("latest");
    vi.mocked(confirm).mockResolvedValue(true);
    const rulesync = await ensureRulesync(scratch.project, { flags: {} });
    expect(rulesync).toMatchObject({ origin: "repo", version: RULESYNC_VERSION });
    expect(proxied()).toEqual([]);
  });
});

describe("ownctx installed from a private registry the project's .npmrc names", () => {
  const { project, proxied } = served(publishedOwnctx);

  it("installs and runs node_modules/.bin/ownctx without npx or public npm access", async () => {
    await using scratch = await project();
    await scratch.fs.writeFile("project/package.json", JSON.stringify({ name: "app" }));
    await spawn("npm", ["install", "-D", "ownctx"], {
      cwd: scratch.project,
      env: scratch.env,
    });
    const bin = join(scratch.project, "node_modules", ".bin", "ownctx");
    const version = await spawn(bin, ["--version"], {
      cwd: scratch.project,
      env: scratch.env,
    });
    expect(version.stdout.trim()).toBe(pkg.version);
    const preview = await spawn(bin, ["install", FIXTURE_TEMPLATE, "--dry-run"], {
      cwd: scratch.project,
      env: scratch.env,
    });
    expect(preview.stdout).toContain(".ownctx/record.json");
    expect(proxied()).toEqual([]);
  });
});
