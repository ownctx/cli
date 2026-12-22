// `previewTemplate` (`ownctx render`): verifies dynamic official catalog route (`<id>` and
// `ownctx/<id>`), policy-after-resolution (`policy.allowedSources: ["official"]`),
// `policy.officialCatalog: false` refusal, and fail-closed on unreachable official catalog.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { bareRepo } from "../../../test/helpers/git-repos.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { previewTemplate } from "./preview.ts";

async function officialCatalogFixture() {
  const catalogRepo = await bareRepo();
  await catalogRepo.commit({
    "catalog.json": JSON.stringify({
      name: "ownctx",
      description: "Official catalog",
      categories: ["workflow"],
    }),
    "templates/ownctx/cursor/spec-driven.json": JSON.stringify({
      source: "gh:ownctx/templates/cursor/spec-driven",
      description: "Official spec-driven",
      categories: ["workflow"],
    }),
  });
  const templatesRepo = await bareRepo();
  await templatesRepo.commit({
    "cursor/spec-driven/manifest.json": JSON.stringify({
      id: "spec-driven",
      version: "1.0.0",
      format: "cursor",
    }),
    "cursor/spec-driven/files/AGENTS.md": "# Rendered Official\n",
  });
  return {
    catalogUrl: catalogRepo.url,
    templatesUrl: templatesRepo.url,
    async [Symbol.asyncDispose]() {
      await Promise.all([catalogRepo[Symbol.asyncDispose](), templatesRepo[Symbol.asyncDispose]()]);
    },
  };
}

describe("previewTemplate dynamic official route and managed policy", () => {
  it("renders bare <id> and ownctx/<id> through verified official catalog entries under policy.allowedSources: ['official']", async () => {
    await using project = await sandbox();
    await using officialRepos = await officialCatalogFixture();

    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    vi.stubEnv("GIT_CONFIG_KEY_0", `url.${officialRepos.catalogUrl}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_0", "https://github.com/ownctx/catalog.git");
    vi.stubEnv("GIT_CONFIG_KEY_1", `url.${officialRepos.templatesUrl}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_1", "https://github.com/ownctx/templates.git");

    const settings = {
      template: undefined,
      catalogs: [],
      official: officialRepos.catalogUrl,
      officialCatalog: true,
      community: "",
      policy: { allowedSources: ["official"] },
    };

    const bareWritten = await previewTemplate({
      root: project.project,
      source: "spec-driven",
      flags: { out: "out-bare" },
      out: recording(),
      settings,
    });
    expect(bareWritten).toEqual(["AGENTS.md"]);
    expect(readFileSync(join(project.project, "out-bare", "AGENTS.md"), "utf8")).toBe(
      "# Rendered Official\n",
    );

    const shorthandWritten = await previewTemplate({
      root: project.project,
      source: "ownctx/spec-driven",
      flags: { out: "out-shorthand" },
      out: recording(),
      settings,
    });
    expect(shorthandWritten).toEqual(["AGENTS.md"]);
  });

  it("refuses ownctx/<id> with POLICY_VIOLATION under policy.officialCatalog: false and fails closed on unreachable catalog for bare <id>", async () => {
    await using project = await sandbox();

    await expect(
      previewTemplate({
        root: project.project,
        source: "ownctx/spec-driven",
        flags: { out: "out-policy" },
        out: recording(),
        settings: {
          template: undefined,
          catalogs: [],
          official: "",
          officialCatalog: false,
          community: "",
          policy: { officialCatalog: false },
        },
      }),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });

    await expect(
      previewTemplate({
        root: project.project,
        source: "spec-driven",
        flags: { out: "out-unreachable" },
        out: recording(),
        settings: {
          template: undefined,
          catalogs: [],
          official: "file:///nowhere/official-catalog.git",
          officialCatalog: true,
          community: "",
        },
      }),
    ).rejects.toMatchObject({
      code: "UNUSABLE_SOURCE",
      message: expect.stringContaining("npm:spec-driven"),
    });
  });
});
