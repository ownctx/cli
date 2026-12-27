// Multi-template install choice: bare-install and duplicate-ID guards, dynamic official route
// with policy-after-resolution, and bare non-interactive single-candidate auto-select or
// `MISSING_TEMPLATE` refusal.
import { describe, expect, it, vi } from "vite-plus/test";
import { bareRepo } from "../../../test/helpers/git-repos.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { unitFixture } from "../../../test/helpers/unit-fixture.ts";
import type { AllRecords } from "../../core/schemas/record-schema.ts";
import {
  checkBareInstall,
  checkNotDuplicateInstall,
  chooseTemplateForInstall,
  type InstallTemplateChoice,
} from "./templates-choice.ts";

describe("multi-template install choice (bare install and duplicate-id guards)", () => {
  const emptyRecords: AllRecords = {
    committed: null,
    local: null,
    scope: "project",
    channel: undefined,
    generated: undefined,
    rulesync: undefined,
    templates: [],
  };
  const withAlphaAndBeta: AllRecords = {
    committed: null,
    local: null,
    scope: "project",
    channel: "repo",
    generated: "ignore",
    rulesync: "50.0.0",
    templates: [
      {
        id: "alpha",
        persistence: "committed",
        record: {
          template: { id: "alpha", version: "1.0.0", source: "npm", package: "@acme/alpha" },
          format: "rulesync",
          mode: "rulesync",
          modules: [],
          variables: {},
        },
      },
      {
        id: "beta",
        persistence: "gitignored",
        record: {
          template: { id: "beta", version: "1.0.0", source: "npm", package: "@acme/beta" },
          format: "cursor",
          mode: "native",
          harnesses: ["cursor"],
          modules: [],
          variables: {},
        },
      },
    ],
  };

  it("refuses bare install on an already-initialized directory naming ownctx local, ownctx install <template>, and ownctx reconfigure", () => {
    expect(() => checkBareInstall(emptyRecords)).not.toThrow();
    expect(() => checkBareInstall(withAlphaAndBeta)).toThrow(
      expect.objectContaining({ code: "TEMPLATES_ALREADY_INSTALLED" }),
    );
    expect(() => checkBareInstall(withAlphaAndBeta)).toThrow(
      /ownctx local.*ownctx install <template>.*ownctx reconfigure/u,
    );
  });

  it("allows adding a second different template id, refuses duplicate same-persistence without --force, and directs cross-persistence duplicates to ownctx persist", () => {
    expect(() => checkNotDuplicateInstall(withAlphaAndBeta, "gamma", "committed")).not.toThrow();

    expect(() => checkNotDuplicateInstall(withAlphaAndBeta, "alpha", "committed")).toThrow(
      expect.objectContaining({ code: "DUPLICATE_TEMPLATE" }),
    );

    const warnings: string[] = [];
    expect(() =>
      checkNotDuplicateInstall(withAlphaAndBeta, "alpha", "committed", {
        force: true,
        onWarn: (message) => warnings.push(message),
      }),
    ).not.toThrow();
    expect(warnings).toEqual([expect.stringContaining("re-installing because --force was passed")]);

    expect(() =>
      checkNotDuplicateInstall(withAlphaAndBeta, "alpha", "gitignored", { force: true }),
    ).toThrow(/ownctx persist gitignored alpha/u);
    expect(() =>
      checkNotDuplicateInstall(withAlphaAndBeta, "beta", "committed", { force: true }),
    ).toThrow(/ownctx persist committed beta/u);
  });

  it("chooseTemplateForInstall adds a second local template cleanly and refuses bare install or duplicate id", async () => {
    await using fixture = await unitFixture({
      files: {
        "second/manifest.json": JSON.stringify({
          id: "gamma",
          version: "1.0.0",
          format: "cursor",
        }),
        "second/files/AGENTS.md": "# Gamma\n",
        "dup/manifest.json": JSON.stringify({
          id: "alpha",
          version: "1.0.0",
          format: "cursor",
        }),
        "dup/files/AGENTS.md": "# Alpha\n",
      },
    });
    const settings = { template: undefined, catalogs: [], community: "" };

    const bareChoice: InstallTemplateChoice = {
      template: undefined,
      records: withAlphaAndBeta,
      persistence: "committed",
      ask: false,
      settings,
    };
    await expect(
      chooseTemplateForInstall(fixture.project, bareChoice, recording()),
    ).rejects.toMatchObject({ code: "TEMPLATES_ALREADY_INSTALLED" });

    await using added = await chooseTemplateForInstall(
      fixture.project,
      {
        template: "./second",
        records: withAlphaAndBeta,
        persistence: "committed",
        ask: false,
        settings,
      },
      recording(),
    );
    expect(added.manifest.id).toBe("gamma");

    await expect(
      chooseTemplateForInstall(
        fixture.project,
        {
          template: "./dup",
          records: withAlphaAndBeta,
          persistence: "committed",
          ask: false,
          settings,
        },
        recording(),
      ),
    ).rejects.toMatchObject({ code: "DUPLICATE_TEMPLATE" });
  });

  it("refuses disallowed explicit and fallback template sources with POLICY_VIOLATION before resolving", async () => {
    await using fixture = await unitFixture({
      files: {
        "evil/manifest.json": JSON.stringify({
          id: "evil",
          version: "1.0.0",
          format: "cursor",
        }),
        "evil/files/AGENTS.md": "# Evil\n",
      },
    });
    const policy = { blockedSources: ["./evil"] };

    await expect(
      chooseTemplateForInstall(
        fixture.project,
        {
          template: "./dir/../evil",
          records: emptyRecords,
          persistence: "committed",
          ask: false,
          settings: { template: undefined, catalogs: [], community: "", policy },
        },
        recording(),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION" });

    await expect(
      chooseTemplateForInstall(
        fixture.project,
        {
          template: undefined,
          records: emptyRecords,
          persistence: "committed",
          ask: false,
          settings: { template: "./evil", catalogs: [], community: "", policy },
        },
        recording(),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION" });
  });

  it("auto-selects on bare non-interactive install when exactly one allowed template exists and refuses with MISSING_TEMPLATE otherwise", async () => {
    await using none = await unitFixture();
    await expect(
      chooseTemplateForInstall(
        none.project,
        {
          template: undefined,
          records: emptyRecords,
          persistence: "committed",
          ask: false,
          settings: { template: undefined, catalogs: [], community: "" },
        },
        recording(),
      ),
    ).rejects.toMatchObject({
      code: "MISSING_TEMPLATE",
      message: expect.stringMatching(/ownctx install <template>.*config\.json/u),
    });

    await using one = await unitFixture({
      files: {
        ".ownctx/templates/sole/manifest.json": JSON.stringify({
          id: "sole",
          version: "1.0.0",
          format: "cursor",
        }),
        ".ownctx/templates/sole/files/AGENTS.md": "# Sole\n",
      },
    });
    await using selected = await chooseTemplateForInstall(
      one.project,
      {
        template: undefined,
        records: emptyRecords,
        persistence: "committed",
        ask: false,
        settings: { template: undefined, catalogs: [], community: "" },
      },
      recording(),
    );
    expect(selected.manifest.id).toBe("sole");

    await using two = await unitFixture({
      files: {
        ".ownctx/templates/one/manifest.json": JSON.stringify({
          id: "one",
          version: "1.0.0",
          format: "cursor",
        }),
        ".ownctx/templates/one/files/AGENTS.md": "# One\n",
        ".ownctx/templates/two/manifest.json": JSON.stringify({
          id: "two",
          version: "1.0.0",
          format: "cursor",
        }),
        ".ownctx/templates/two/files/AGENTS.md": "# Two\n",
      },
    });
    await expect(
      chooseTemplateForInstall(
        two.project,
        {
          template: undefined,
          records: emptyRecords,
          persistence: "committed",
          ask: false,
          settings: { template: undefined, catalogs: [], community: "" },
        },
        recording(),
      ),
    ).rejects.toMatchObject({ code: "MISSING_TEMPLATE" });
  });

  it("resolves dynamic official route before policy.allowedSources: ['official'] check", async () => {
    await using project = await sandbox();
    await using catalogRepo = await bareRepo();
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
    await using templatesRepo = await bareRepo();
    await templatesRepo.commit({
      "cursor/spec-driven/manifest.json": JSON.stringify({
        id: "spec-driven",
        version: "1.0.0",
        format: "cursor",
      }),
      "cursor/spec-driven/files/AGENTS.md": "# Official\n",
    });

    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    vi.stubEnv("GIT_CONFIG_KEY_0", `url.${catalogRepo.url}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_0", "https://github.com/ownctx/catalog.git");
    vi.stubEnv("GIT_CONFIG_KEY_1", `url.${templatesRepo.url}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_1", "https://github.com/ownctx/templates.git");

    await using chosen = await chooseTemplateForInstall(
      project.project,
      {
        template: "ownctx/spec-driven",
        records: emptyRecords,
        persistence: "committed",
        ask: false,
        settings: {
          template: undefined,
          catalogs: [],
          official: catalogRepo.url,
          officialCatalog: true,
          community: "",
          policy: { allowedSources: ["official"] },
        },
      },
      recording(),
    );
    expect(chosen.manifest.id).toBe("spec-driven");
    expect(chosen.pin).toMatchObject({
      source: "git",
      location: "gh:ownctx/templates/cursor/spec-driven",
    });
  });
});
