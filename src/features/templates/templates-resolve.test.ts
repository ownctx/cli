// Template resolution: dynamic official catalog route (`ownctx/<id>` and bare `<id>` with
// fail-closed behavior on unreachable catalog), npm packages via `.npmrc`, git repositories at
// refs/default branches, no-prompt credential refusal, and local folder validation.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vite-plus/test";
import { currentPath, fakeBin, prependPath } from "../../../test/helpers/bin.ts";
import { templateRegistry } from "../../../test/helpers/fake-registry.ts";
import { bareRepo, privateRemote } from "../../../test/helpers/git-repos.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { resolveTemplate, resolveTemplateInput } from "./templates-resolve.ts";

const marker = (dir: string): string => readFileSync(`${dir}/files/rules/a.md`, "utf8");

const gitManifest = (version: string, id = "from-git"): string =>
  JSON.stringify({
    id,
    version,
    format: "rulesync",
    ownctx: ">=0.0.0",
    variables: { prefix: { type: "string" } },
    files: [{ source: "" }],
  });

describe("dynamic official route (resolveTemplateInput)", () => {
  it("resolves ownctx/<id> and bare <id> from verified official catalog entries and pins to concrete Git source", async () => {
    await using project = await sandbox();
    await using catalogRepo = await bareRepo();
    await catalogRepo.commit({
      "catalog.json": JSON.stringify({
        name: "ownctx",
        description: "Official catalog",
        categories: ["workflow"],
      }),
      "templates/ownctx/rulesync/spec-driven.json": JSON.stringify({
        source: "gh:ownctx/templates/rulesync/spec-driven",
        description: "Official spec-driven workflow",
        categories: ["workflow"],
      }),
    });
    await using templatesRepo = await bareRepo();
    const commit = await templatesRepo.commit({
      "rulesync/spec-driven/manifest.json": gitManifest("1.0.0", "spec-driven"),
      "rulesync/spec-driven/files/rules/a.md": "official rule\n",
    });

    const settings = {
      template: undefined,
      catalogs: [],
      official: catalogRepo.url,
      officialCatalog: true,
      community: "",
      communityCatalog: false,
    };

    const byShorthand = await resolveTemplateInput("ownctx/spec-driven", settings, recording());
    expect(byShorthand).toEqual({
      source: "gh:ownctx/templates/rulesync/spec-driven",
      pick: {
        source: "gh:ownctx/templates/rulesync/spec-driven",
        format: "rulesync",
        catalog: catalogRepo.url,
      },
    });

    const byBare = await resolveTemplateInput("spec-driven", settings, recording());
    expect(byBare).toEqual(byShorthand);

    // Fetch the resolved gh:ownctx/templates subpath offline via Git insteadOf.
    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    vi.stubEnv("GIT_CONFIG_KEY_0", `url.${catalogRepo.url}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_0", "https://github.com/ownctx/catalog.git");
    vi.stubEnv("GIT_CONFIG_KEY_1", `url.${templatesRepo.url}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_1", "https://github.com/ownctx/templates.git");

    await using resolved = await resolveTemplate(
      project.project,
      { source: byBare.source },
      recording(),
    );
    expect(resolved.pin).toEqual({
      id: "spec-driven",
      version: "1.0.0",
      source: "git",
      location: "gh:ownctx/templates/rulesync/spec-driven",
      ref: "main",
      commit,
    });
    expect(marker(resolved.dir)).toBe("official rule\n");
  });

  it("refuses ownctx/<id> with POLICY_VIOLATION under policy.officialCatalog: false and UNUSABLE_SOURCE when disabled or missing", async () => {
    await using _ = await sandbox();
    await using officialRepo = await bareRepo();
    await officialRepo.commit({
      "catalog.json": JSON.stringify({
        name: "ownctx",
        description: "Official catalog",
        categories: ["workflow"],
      }),
      "templates/ownctx/rulesync/spec-driven.json": JSON.stringify({
        source: "gh:ownctx/templates/rulesync/spec-driven",
        description: "Official spec-driven workflow",
        categories: ["workflow"],
      }),
    });

    await expect(
      resolveTemplateInput(
        "ownctx/spec-driven",
        {
          template: undefined,
          catalogs: [],
          official: "",
          officialCatalog: false,
          community: "",
          policy: { officialCatalog: false },
        },
        recording(),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });

    await expect(
      resolveTemplateInput(
        "ownctx/spec-driven",
        { template: undefined, catalogs: [], official: "", officialCatalog: false, community: "" },
        recording(),
      ),
    ).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });

    await expect(
      resolveTemplateInput(
        "ownctx/missing-kit",
        {
          template: undefined,
          catalogs: [],
          official: officialRepo.url,
          officialCatalog: true,
          community: "",
        },
        recording(),
      ),
    ).rejects.toMatchObject({
      code: "UNUSABLE_SOURCE",
      message: expect.stringContaining("was not found in the official catalog"),
    });
  });

  it("fails closed on bare <id> when official catalog is unreachable with no cache, and falls through to npm when catalog read lacks <id> or is disabled", async () => {
    await using _ = await sandbox();

    // Unreachable official catalog with no cached snapshot: fails closed directing to npm:<id>.
    await expect(
      resolveTemplateInput(
        "my-kit",
        {
          template: undefined,
          catalogs: [],
          official: "file:///nowhere/official-catalog.git",
          officialCatalog: true,
          community: "",
        },
        recording(),
      ),
    ).rejects.toMatchObject({
      code: "UNUSABLE_SOURCE",
      message: expect.stringContaining("npm:my-kit"),
    });

    // Catalog read cleanly without `my-kit`: falls through to unscoped npm.
    await using officialRepo = await bareRepo();
    await officialRepo.commit({
      "catalog.json": JSON.stringify({
        name: "ownctx",
        description: "Official catalog",
        categories: ["workflow"],
      }),
      "templates/ownctx/rulesync/spec-driven.json": JSON.stringify({
        source: "gh:ownctx/templates/rulesync/spec-driven",
        description: "Official spec-driven workflow",
        categories: ["workflow"],
      }),
    });
    expect(
      await resolveTemplateInput(
        "my-kit",
        {
          template: undefined,
          catalogs: [],
          official: officialRepo.url,
          officialCatalog: true,
          community: "",
        },
        recording(),
      ),
    ).toEqual({ source: "my-kit" });

    // Disabled official catalog: falls through immediately without fetching.
    expect(
      await resolveTemplateInput(
        "my-kit",
        { template: undefined, catalogs: [], official: "", officialCatalog: false, community: "" },
        recording(),
      ),
    ).toEqual({ source: "my-kit" });
  });
});

describe("an npm source", () => {
  it("resolves the range through the project's .npmrc and pins the exact version", async () => {
    await using registry = await templateRegistry(
      ["1.2.0", "2.0.0"].map((version) => ({
        name: "@acme/template",
        version,
        files: { "rules/a.md": `version ${version}\n` },
        manifest: { id: "fixture" },
      })),
    );
    await using project = await sandbox({
      files: { ".npmrc": `@acme:registry=${registry.url}\n` },
    });
    await using resolved = await resolveTemplate(
      project.project,
      { source: "npm:@acme/template@^1" },
      recording(),
    );
    expect(resolved.pin).toEqual({
      id: "fixture",
      version: "1.2.0",
      source: "npm",
      package: "@acme/template",
    });
    expect(marker(resolved.dir)).toBe("version 1.2.0\n");
  });

  it("refuses a package the registry does not have, naming the source and npm's reason", async () => {
    await using project = await sandbox();
    const source = "npm:@ownctx/missing@1";
    const resolving = resolveTemplate(project.project, { source }, recording());
    await expect(resolving).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });
    await expect(resolving).rejects.toThrow(/^the template source npm:@ownctx\/missing@1 .*E404/u);
  });
});

describe("a git source", () => {
  it("renders the folder at the ref's commit and pins the ref and the commit", async () => {
    await using project = await sandbox();
    await using remote = await bareRepo();
    const tagged = await remote.commit(
      { "manifest.json": gitManifest("1.0.0"), "files/rules/a.md": "version 1.0.0\n" },
      "v1",
    );
    await remote.commit({
      "manifest.json": gitManifest("1.1.0"),
      "files/rules/a.md": "version 1.1.0\n",
    });
    await using resolved = await resolveTemplate(
      project.project,
      { source: `${remote.url}#v1` },
      recording(),
    );
    expect(resolved.pin).toEqual({
      id: "from-git",
      version: "1.0.0",
      source: "git",
      location: remote.url,
      ref: "v1",
      commit: tagged,
    });
    expect(marker(resolved.dir)).toBe("version 1.0.0\n");
  });

  it("follows the remote's default branch without a ref, recorded by its name", async () => {
    await using project = await sandbox();
    await using remote = await bareRepo();
    await remote.commit({ "manifest.json": gitManifest("1.0.0"), "files/rules/a.md": "one\n" });
    const head = await remote.commit({ "files/rules/a.md": "version 2\n" });
    await using resolved = await resolveTemplate(
      project.project,
      { source: remote.url },
      recording(),
    );
    expect(resolved.pin).toMatchObject({ source: "git", ref: "main", commit: head });
    expect(marker(resolved.dir)).toBe("version 2\n");
  });
});

function installRecordingGitShim(
  bin: string,
  envFile: string,
  originalPath: string,
): Promise<string> {
  return fakeBin(
    bin,
    "git",
    `import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(envFile)}, JSON.stringify({
  args,
  env: {
    GIT_TERMINAL_PROMPT: process.env.GIT_TERMINAL_PROMPT,
    GCM_INTERACTIVE: process.env.GCM_INTERACTIVE,
    SSH_ASKPASS_REQUIRE: process.env.SSH_ASKPASS_REQUIRE,
  },
}) + "\\n");
const env = { ...process.env };
delete env.Path;
env.PATH = ${JSON.stringify(originalPath)};
const result = spawnSync("git", args, { env, stdio: "inherit" });
process.exit(result.status ?? 1);
`,
  );
}

function readFetchEnvs(envFile: string): unknown[] {
  return readFileSync(envFile, "utf8")
    .trimEnd()
    .split("\n")
    .flatMap((line) => {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null) return [];
      const args: unknown = Reflect.get(parsed, "args");
      const env: unknown = Reflect.get(parsed, "env");
      return Array.isArray(args) && args.includes("fetch") ? [env] : [];
    });
}

describe("a git source that cannot be used", () => {
  it("refuses a ref the repository does not have", async () => {
    await using project = await sandbox();
    await using remote = await bareRepo();
    await remote.commit({ "manifest.json": gitManifest("1.0.0") });
    const source = `${remote.url}#v9`;
    const resolving = resolveTemplate(project.project, { source }, recording());
    await expect(resolving).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });
    await expect(resolving).rejects.toThrow(`the template source ${source} could not be fetched`);
  });

  it("never prompts for credentials: passes the no-prompt environment and refuses with credentials needed", async () => {
    await using project = await sandbox();
    await using remote = await privateRemote();
    const bin = project.fs.getPath("bin");
    const envFile = project.fs.getPath("git-env.jsonl");
    const originalPath = currentPath();
    await installRecordingGitShim(bin, envFile, originalPath);
    vi.stubEnv("PATH", prependPath(bin, originalPath));
    const source = `${remote.url}#main`;
    const resolving = resolveTemplate(project.project, { source }, recording());
    await expect(resolving).rejects.toMatchObject({ code: "CREDENTIALS_NEEDED" });
    await expect(resolving).rejects.toThrow(`the template source ${source} needs git credentials`);
    expect(readFetchEnvs(envFile)).toEqual([
      {
        GIT_TERMINAL_PROMPT: "0",
        GCM_INTERACTIVE: "never",
        SSH_ASKPASS_REQUIRE: "never",
      },
    ]);
  });
});

describe.runIf(process.platform !== "win32")("a git source holding a symbolic link", () => {
  it("checks out a repository with a symlinked manifest without refusing", async () => {
    await using project = await sandbox();
    await using remote = await bareRepo();
    await project.fs.writeFile(
      "outside.json",
      JSON.stringify({
        id: "outside",
        version: "1.0.0",
        format: "rulesync",
        ownctx: ">=0.0.0",
        variables: { prefix: { type: "string" } },
        files: [{ source: "" }],
      }),
    );
    await remote.commit({ "files/rules/a.md": "inside\n" }, undefined, {
      "manifest.json": project.fs.getPath("outside.json"),
    });
    await using resolved = await resolveTemplate(
      project.project,
      { source: remote.url },
      recording(),
    );
    expect(resolved.pin).toMatchObject({ id: "outside", version: "1.0.0", source: "git" });
  });
});

describe("a source that cannot be used", () => {
  it("refuses a folder without a manifest, naming the source and the reason", async () => {
    await using project = await sandbox({ files: { "empty/README.md": "no template\n" } });
    const resolving = resolveTemplate(project.project, { source: "./empty" }, recording());
    await expect(resolving).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });
    await expect(resolving).rejects.toThrow(/^the template source \.\/empty .*manifest\.json/u);
  });
});
