// Template listing (`listTemplates`), interactive picker (`askTemplate`), `[official]` priority
// ordering, `--author ownctx` filtering, scope/policy filtering, and TTY/off-TTY row formatting.
import { describe, expect, it, vi } from "vite-plus/test";
import { bareRepo } from "../../../test/helpers/git-repos.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { type Choice, select } from "../../core/prompts.ts";
import { askTemplate } from "../catalogs/catalogs-question.ts";
import { installCommand, listTemplates } from "./templates-list.ts";

vi.mock(import("../../core/prompts.ts"));

const catalogFile = (name: string) =>
  JSON.stringify({ name, description: `${name}'s templates`, categories: ["workflow"] });

const catalogEntry = (source: string, scope?: string) =>
  JSON.stringify({
    source,
    description: `the ${source} template`,
    categories: ["workflow"],
    ...(scope === undefined ? {} : { scope }),
  });

const localManifest = (id: string, scope?: string) =>
  JSON.stringify({
    id,
    version: "1.0.0",
    format: "claudecode",
    ...(scope === undefined ? {} : { scope }),
  });

async function scopedFixture() {
  const builtin = await bareRepo();
  await builtin.commit({
    "catalog.json": catalogFile("ownctx"),
    "templates/ownctx/rulesync/spec-driven.json": catalogEntry(
      "gh:ownctx/catalog/official/rulesync/spec-driven",
      "project",
    ),
    "templates/ownctx/rulesync/template-author.json": catalogEntry(
      "gh:ownctx/catalog/official/rulesync/template-author",
      "both",
    ),
    "templates/acme/rulesync/proj-default.json": catalogEntry("@acme/proj-default"),
    "templates/acme/claudecode/user-only.json": catalogEntry("@acme/user-only", "user"),
    "templates/acme/claudecode/dual-kit.json": catalogEntry("@acme/dual-kit", "both"),
    "templates/acme/rulesync/bad-scope.json": catalogEntry("@acme/bad-scope", "global"),
  });
  const setup = await sandbox({
    files: {
      ".ownctx/templates/local-default/manifest.json": localManifest("local-default"),
      ".ownctx/templates/local-user/manifest.json": localManifest("local-user", "user"),
      ".ownctx/templates/local-both/manifest.json": localManifest("local-both", "both"),
    },
  });
  return {
    root: setup.project,
    settings: {
      template: undefined,
      catalogs: [],
      official: builtin.url,
      officialCatalog: true,
      community: builtin.url,
      communityCatalog: true,
    },
    [Symbol.asyncDispose]: async () => {
      await builtin[Symbol.asyncDispose]();
      await setup[Symbol.asyncDispose]();
    },
  };
}

describe("listTemplates scope handling, [official] priority ordering, and --author ownctx", () => {
  it("lists official entries first with official: true, skips invalid scope, and filters by scope and --author ownctx", async () => {
    await using fixture = await scopedFixture();
    const sources = { settings: fixture.settings, harnesses: [], refresh: false };

    const all = await listTemplates(fixture.root, {}, sources);
    expect(all.templates.map(({ name, official, scope }) => [name, official, scope])).toEqual([
      ["spec-driven", true, "project"],
      ["template-author", true, "both"],
      ["acme/dual-kit", false, "both"],
      ["acme/user-only", false, "user"],
      ["acme/proj-default", false, "project"],
      ["local-both", false, "both"],
      ["local-default", false, "project"],
      ["local-user", false, "user"],
    ]);
    expect(all.catalogSkipped).toEqual([
      {
        location: fixture.settings.community,
        skipped: [
          {
            file: "templates/acme/rulesync/bad-scope.json",
            reason: expect.stringMatching(/^scope: /u),
          },
        ],
      },
    ]);

    const projectOnly = await listTemplates(fixture.root, { scope: "project" }, sources);
    expect(projectOnly.templates.map(({ name }) => name)).toEqual([
      "spec-driven",
      "template-author",
      "acme/dual-kit",
      "acme/proj-default",
      "local-both",
      "local-default",
    ]);

    const userOnly = await listTemplates(fixture.root, { scope: "user" }, sources);
    expect(userOnly.templates.map(({ name }) => name)).toEqual([
      "template-author",
      "acme/dual-kit",
      "acme/user-only",
      "local-both",
      "local-user",
    ]);

    const ownctxOnly = await listTemplates(fixture.root, { author: "ownctx" }, sources);
    expect(ownctxOnly.templates.map(({ name, official }) => [name, official])).toEqual([
      ["spec-driven", true],
      ["template-author", true],
    ]);
  });
});

describe("askTemplate scope filtering and [official] display", () => {
  it("offers official entries first labeled `<id> [official]` and filters by active scope", async () => {
    await using fixture = await scopedFixture();
    const seen: Choice[][] = [];
    vi.mocked(select).mockImplementation((_message, choices) => {
      seen.push([...choices]);
      return Promise.resolve(choices[0]?.value ?? "");
    });

    const userPick = await askTemplate({
      root: fixture.root,
      settings: fixture.settings,
      harnesses: [],
      out: recording(),
      scope: "user",
    });
    expect(seen[0]?.map((choice) => choice.label)).toEqual([
      "template-author [official]",
      "acme/dual-kit (ownctx)",
      "acme/user-only (ownctx)",
      "local-both",
      "local-user",
    ]);
    expect(seen[0]?.[0]?.hint).toContain("ownctx install template-author");
    expect(userPick).toMatchObject({
      source: "gh:ownctx/catalog/official/rulesync/template-author",
    });

    const projectPick = await askTemplate({
      root: fixture.root,
      settings: fixture.settings,
      harnesses: [],
      out: recording(),
      scope: "project",
    });
    expect(seen[1]?.map((choice) => choice.label)).toEqual([
      "spec-driven [official]",
      "template-author [official]",
      "acme/dual-kit (ownctx)",
      "acme/proj-default (ownctx)",
      "local-both",
      "local-default",
    ]);
    expect(projectPick).toMatchObject({
      source: "gh:ownctx/catalog/official/rulesync/spec-driven",
    });
  });

  it("auto-selects a single matching user-scoped catalog template without prompting", async () => {
    await using community = await bareRepo();
    await community.commit({
      "catalog.json": catalogFile("Community"),
      "templates/acme/claudecode/user-only.json": catalogEntry("@acme/user-only", "user"),
    });
    await using setup = await sandbox();
    const settings = { template: undefined, catalogs: [], community: community.url };
    const picked = await askTemplate({
      root: setup.project,
      settings,
      harnesses: [],
      out: recording(),
      scope: "user",
    });
    expect(picked).toEqual({
      source: "@acme/user-only",
      pick: {
        source: "@acme/user-only",
        format: "claudecode",
        catalog: community.url,
      },
    });
  });
});

describe("installCommand", () => {
  it("formats ownctx install commands for project and user scopes", () => {
    expect(installCommand("spec-driven")).toBe("ownctx install spec-driven");
    expect(installCommand("template-author", "project")).toBe("ownctx install template-author");
    expect(installCommand("template-author", "user")).toBe(
      "ownctx install --scope user template-author",
    );
  });
});

describe("managed policy filtering, default promotion, and picker deduplication", () => {
  it("filters official/catalog/local rows by policy and prepends an unlisted allowed default subject to filters", async () => {
    await using fixture = await scopedFixture();
    const policy = {
      allowedSources: ["@acme/", "local", "./private/kit"],
      blockedSources: ["@acme/user-only", "./.ownctx/templates/local-default"],
    };

    const unlisted = await listTemplates(
      fixture.root,
      {},
      {
        settings: { ...fixture.settings, template: "./private/kit", policy },
        harnesses: [],
        refresh: false,
      },
    );
    expect(
      unlisted.templates.map(({ name, catalog, source }) => ({ name, catalog, source })),
    ).toEqual([
      { name: "./private/kit", catalog: "default", source: "./private/kit" },
      { name: "acme/dual-kit", catalog: "ownctx", source: "@acme/dual-kit" },
      { name: "acme/proj-default", catalog: "ownctx", source: "@acme/proj-default" },
      {
        name: "local-both",
        catalog: ".ownctx/templates",
        source: "./.ownctx/templates/local-both",
      },
      {
        name: "local-user",
        catalog: ".ownctx/templates",
        source: "./.ownctx/templates/local-user",
      },
    ]);
    expect(unlisted.templates[0]).toMatchObject({
      format: "-",
      scope: "both",
      description: "configured default template",
    });

    const byFormat = await listTemplates(
      fixture.root,
      { format: "claudecode" },
      {
        settings: { ...fixture.settings, template: "./private/kit", policy },
        harnesses: [],
        refresh: false,
      },
    );
    expect(byFormat.templates.map((row) => row.name)).toEqual([
      "acme/dual-kit",
      "local-both",
      "local-user",
    ]);

    const listedDefault = await listTemplates(
      fixture.root,
      {},
      {
        settings: { ...fixture.settings, template: "@acme/dual-kit", policy },
        harnesses: [],
        refresh: false,
      },
    );
    expect(listedDefault.templates.some((row) => row.catalog === "default")).toBe(false);
    expect(listedDefault.templates[0]?.source).toBe("@acme/dual-kit");
    expect(listedDefault.templates.filter((row) => row.source === "@acme/dual-kit")).toHaveLength(
      1,
    );

    const blockedDefault = await listTemplates(
      fixture.root,
      {},
      {
        settings: { ...fixture.settings, template: "@acme/user-only", policy },
        harnesses: [],
        refresh: false,
      },
    );
    expect(blockedDefault.templates.some((row) => row.source === "@acme/user-only")).toBe(false);

    for (const officialPolicy of [
      { officialCatalog: false as const },
      { blockedSources: ["official"] },
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- verify each policy case independently.
      const listed = await listTemplates(
        fixture.root,
        {},
        {
          settings: { ...fixture.settings, template: "ownctx/spec-driven", policy: officialPolicy },
          harnesses: [],
          refresh: false,
        },
      );
      expect(
        listed.templates.some(
          (row) => row.catalog === "default" || row.source === "ownctx/spec-driven",
        ),
      ).toBe(false);

      const pickerChoices: Choice[] = [];
      vi.mocked(select).mockImplementation((_message, choices) => {
        pickerChoices.push(...choices);
        return Promise.resolve(choices[0]?.value ?? "");
      });
      // oxlint-disable-next-line no-await-in-loop -- verify picker filtering per policy case.
      await askTemplate({
        root: fixture.root,
        settings: { ...fixture.settings, template: "ownctx/spec-driven", policy: officialPolicy },
        harnesses: [],
        out: recording(),
      });
      expect(pickerChoices.some((choice) => choice.value === "ownctx/spec-driven")).toBe(false);
    }
  });

  it("promotes an official default once as `<id> [official] (default)` and auto-selects a single allowed entry", async () => {
    await using fixture = await scopedFixture();
    const seen: Choice[] = [];
    vi.mocked(select).mockImplementation((_message, choices) => {
      seen.push(...choices);
      return Promise.resolve(choices[0]?.value ?? "");
    });

    const deduped = await askTemplate({
      root: fixture.root,
      settings: { ...fixture.settings, template: "ownctx/template-author" },
      harnesses: [],
      out: recording(),
    });
    expect(seen[0]?.label).toBe("template-author [official] (default)");
    expect(
      seen.filter((choice) => String(choice.label).startsWith("template-author")),
    ).toHaveLength(1);
    expect(deduped).toMatchObject({
      source: "gh:ownctx/catalog/official/rulesync/template-author",
    });

    vi.mocked(select).mockImplementation(() => Promise.reject(new Error("should not prompt")));
    const autoPicked = await askTemplate({
      root: fixture.root,
      settings: {
        ...fixture.settings,
        policy: { allowedSources: ["@acme/proj-default"] },
      },
      harnesses: [],
      out: recording(),
    });
    expect(autoPicked).toEqual({
      source: "@acme/proj-default",
      pick: {
        source: "@acme/proj-default",
        format: "rulesync",
        catalog: fixture.settings.community,
      },
    });
  });
});
