// Catalog Git fetch, 24h snapshot caching, role-isolated official/community built-in slots,
// spoofed `ownctx/` entry rejection, zero-network air-gapped disable, policy catalog bypass
// prevention, and interactive format-mismatch warning.
import { readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vite-plus/test";
import { bareRepo } from "../../../test/helpers/git-repos.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { BUILTIN_CATALOG } from "../../core/official.ts";
import { type Choice, select } from "../../core/prompts.ts";
import type { AllRecords } from "../../core/schemas/record-schema.ts";
import { chooseTemplateForInstall } from "../templates/templates-choice.ts";
import { readCatalogs } from "./catalogs.ts";
import { catalogCacheFolder, readSnapshot, writeSnapshot } from "./catalogs-cache.ts";

vi.mock(import("../../core/prompts.ts"));

const catalogFile = (name: string) =>
  JSON.stringify({ name, description: `${name}'s templates`, categories: ["testing", "web"] });
const entry = (source: string) =>
  JSON.stringify({ source, description: `the ${source} template`, categories: ["web"] });

async function catalogRepo(name: string, namespace = "acme") {
  const repo = await bareRepo();
  const commit = await repo.commit({
    "catalog.json": catalogFile(name),
    [`templates/${namespace}/rulesync/kit.json`]: entry(`@${namespace}/kit`),
  });
  return Object.assign(repo, { first: commit });
}

const MISSING = "file:///nowhere/catalog.git";
const settings = (catalogs: readonly string[], community = MISSING) => ({
  catalogs,
  community,
});
const only = (catalogs: readonly string[]) => settings(catalogs, catalogs[0] ?? MISSING);
const names = (read: Awaited<ReturnType<typeof readCatalogs>>) =>
  read.catalogs.flatMap((catalog) => catalog.entries.map((listed) => listed.name));
const snapshotFiles = () => readdirSync(catalogCacheFolder());

function snapshotOf(location: string) {
  const snapshot = readSnapshot(location, null);
  if (snapshot === null) throw new Error(`no snapshot of ${location}`);
  return snapshot;
}

function backdate(location: string, hours: number): void {
  const earlier = new Date(Date.now() - hours * 3_600_000).toISOString();
  writeSnapshot({ ...snapshotOf(location), fetchedAt: earlier, attemptedAt: earlier });
}

describe("a catalog with no snapshot", () => {
  it("is fetched into one snapshot file, which a read within 24 hours takes", async () => {
    await using _ = await sandbox();
    await using repo = await catalogRepo("Acme");
    const read = await readCatalogs(only([repo.url]));
    expect(
      read.catalogs.map(({ location, name, declared }) => ({ location, name, declared })),
    ).toEqual([{ location: repo.url, name: "Acme", declared: true }]);
    expect(names(read)).toEqual(["acme/kit"]);
    expect(snapshotFiles()).toHaveLength(1);
    const snapshot = snapshotOf(repo.url);
    expect(snapshot).toMatchObject({ location: repo.url, ref: null, commit: repo.first });
    expect(snapshot.entries.map(({ source }) => source)).toEqual(["@acme/kit"]);
    expect(Date.parse(snapshot.fetchedAt)).toBe(Date.parse(snapshot.attemptedAt));
    await repo.commit({ "templates/beta/rulesync/kit.json": entry("@beta/kit") });
    expect(names(await readCatalogs(only([repo.url])))).toEqual(["acme/kit"]);
  });
});

describe("a snapshot's age", () => {
  it("fetches again a snapshot older than 24 hours, and on refresh", async () => {
    await using _ = await sandbox();
    await using repo = await catalogRepo("Acme");
    await readCatalogs(only([repo.url]));
    await repo.commit({ "templates/beta/rulesync/kit.json": entry("@beta/kit") });
    backdate(repo.url, 25);
    expect(names(await readCatalogs(only([repo.url])))).toEqual(["acme/kit", "beta/kit"]);
    await repo.commit({ "templates/gamma/rulesync/kit.json": entry("@gamma/kit") });
    expect(names(await readCatalogs(only([repo.url])))).toEqual(["acme/kit", "beta/kit"]);
    expect(names(await readCatalogs(only([repo.url]), { refresh: true }))).toEqual([
      "acme/kit",
      "beta/kit",
      "gamma/kit",
    ]);
  });
});

describe("a failed fetch", () => {
  it("keeps the last snapshot, says its date, and counts the attempt", async () => {
    await using _ = await sandbox();
    const repo = await catalogRepo("Acme");
    await readCatalogs(only([repo.url]));
    await repo[Symbol.asyncDispose]();
    backdate(repo.url, 25);
    const fetchedOn = new Date(Date.now() - 25 * 3_600_000).toISOString().slice(0, 10);
    const failed = await readCatalogs(only([repo.url]));
    expect(names(failed)).toEqual(["acme/kit"]);
    expect(
      failed.unreachable.map(({ location, declared, kept }) => [location, declared, kept]),
    ).toEqual([[repo.url, true, true]]);
    expect(failed.unreachable.map(({ reason }) => reason)).toEqual([
      expect.stringMatching(
        new RegExp(`^could not be fetched: .+; its copy of ${fetchedOn} is listed$`, "u"),
      ),
    ]);
    const next = await readCatalogs(only([repo.url]));
    expect(next.unreachable).toEqual([]);
    expect(names(next)).toEqual(["acme/kit"]);
  });
});

describe("a #<ref> in a catalog's declaration", () => {
  it("keys the snapshot by location and ref, and fetches the ref it pins", async () => {
    await using _ = await sandbox();
    await using repo = await catalogRepo("Acme");
    await repo.commit({ "templates/beta/rulesync/kit.json": entry("@beta/kit") }, "v1");
    await repo.commit({ "templates/gamma/rulesync/kit.json": entry("@gamma/kit") });
    expect(names(await readCatalogs(only([`${repo.url}#v1`])))).toEqual(["acme/kit", "beta/kit"]);
    expect(names(await readCatalogs(only([repo.url])))).toEqual([
      "acme/kit",
      "beta/kit",
      "gamma/kit",
    ]);
    expect(snapshotFiles()).toHaveLength(2);
  });
});

describe("the catalogs read by default and those declared", () => {
  it("reads the community catalog and the declared ones", async () => {
    await using _ = await sandbox();
    await using community = await catalogRepo("Community", "ruby");
    await using acme = await catalogRepo("Acme");
    const open = await readCatalogs(settings([acme.url], community.url));
    expect(open.catalogs.map(({ name, declared }) => ({ name, declared }))).toEqual([
      { name: "Community", declared: false },
      { name: "Acme", declared: true },
    ]);
  });
});

describe("a community catalog that cannot be fetched", () => {
  it("lists the other catalogs and notes the community one, refusing nothing", async () => {
    await using _ = await sandbox();
    await using acme = await catalogRepo("Acme");
    const read = await readCatalogs(settings([acme.url]));
    expect(names(read)).toEqual(["acme/kit"]);
    expect(
      read.unreachable.map(({ location, declared, kept }) => [location, declared, kept]),
    ).toEqual([[MISSING, false, false]]);
    expect(read.unreachable.map(({ reason }) => reason)).toEqual([
      expect.stringMatching(/^could not be fetched: .+; no copy on this machine$/u),
    ]);
  });
});

describe("role-isolated built-in official and community catalogs", () => {
  it("verifies ownctx/ entries by source origin, skips spoofed ownctx/ entries, deduplicates shared URL, and isolates roles", async () => {
    await using _ = await sandbox();
    await using builtin = await bareRepo();
    await builtin.commit({
      "catalog.json": catalogFile("ownctx"),
      "templates/ownctx/rulesync/spec-driven.json": entry(
        "gh:ownctx/catalog/official/rulesync/spec-driven",
      ),
      "templates/ownctx/rulesync/spoofed.json": entry("gh:ownctx-evil/catalog/official/spoofed"),
      "templates/ruby/rulesync/rails-kit.json": entry("@ruby/rails-kit"),
    });

    // Both slots on same URL: 1 fetch/catalog, verified official marked true, spoofed skipped, community false.
    const both = await readCatalogs({
      catalogs: [],
      official: builtin.url,
      officialCatalog: true,
      community: builtin.url,
      communityCatalog: true,
    });
    expect(both.catalogs).toHaveLength(1);
    expect(snapshotFiles()).toHaveLength(1);
    expect(
      both.catalogs[0]?.entries.map((item) => ({ name: item.name, official: item.official })),
    ).toEqual([
      { name: "ownctx/spec-driven", official: true },
      { name: "ruby/rails-kit", official: false },
    ]);
    expect(both.catalogs[0]?.skipped).toEqual([
      {
        file: "templates/ownctx/rulesync/spoofed.json",
        reason: expect.stringContaining("gh:ownctx-evil/catalog/official/spoofed"),
      },
    ]);

    // Official-only: communityCatalog disabled exposes verified official entries only.
    const officialOnly = await readCatalogs({
      catalogs: [],
      official: builtin.url,
      officialCatalog: true,
      community: "",
      communityCatalog: false,
    });
    expect(
      officialOnly.catalogs[0]?.entries.map((item) => ({
        name: item.name,
        official: item.official,
      })),
    ).toEqual([{ name: "ownctx/spec-driven", official: true }]);

    // Community-only: officialCatalog disabled exposes non-ownctx entries only.
    const communityOnly = await readCatalogs({
      catalogs: [],
      official: "",
      officialCatalog: false,
      community: builtin.url,
      communityCatalog: true,
    });
    expect(
      communityOnly.catalogs[0]?.entries.map((item) => ({
        name: item.name,
        official: item.official,
      })),
    ).toEqual([{ name: "ruby/rails-kit", official: false }]);

    // Both disabled: zero built-in fetches (no unreachable error even on missing URL).
    const airGapped = await readCatalogs({
      catalogs: [],
      official: "",
      officialCatalog: false,
      community: "",
      communityCatalog: false,
    });
    expect(airGapped.catalogs).toEqual([]);
    expect(airGapped.unreachable).toEqual([]);
  });

  it("prevents declared catalogs or policy.catalogs from bypassing policy.{official,community}Catalog: false or stripping official: true", async () => {
    await using _ = await sandbox();
    await using builtin = await bareRepo();
    await builtin.commit({
      "catalog.json": catalogFile("ownctx"),
      "templates/ownctx/rulesync/spec-driven.json": entry(
        "gh:ownctx/catalog/official/rulesync/spec-driven",
      ),
      "templates/ruby/rulesync/rails-kit.json": entry("@ruby/rails-kit"),
    });

    // Declaring the official catalog URL in `catalogs` while policy.communityCatalog is false
    // keeps `official: true` and MUST NOT leak community entries.
    const noCommunityBypass = await readCatalogs({
      catalogs: [builtin.url],
      official: builtin.url,
      officialCatalog: true,
      community: "",
      communityCatalog: false,
      policy: { communityCatalog: false },
    });
    expect(noCommunityBypass.catalogs).toHaveLength(1);
    expect(
      noCommunityBypass.catalogs[0]?.entries.map((item) => ({
        name: item.name,
        official: item.official,
      })),
    ).toEqual([{ name: "ownctx/spec-driven", official: true }]);

    // Declaring BUILTIN_CATALOG in policy.catalogs while both policy flags are false performs zero fetches.
    const noDoubleBypass = await readCatalogs({
      catalogs: [BUILTIN_CATALOG],
      official: "",
      officialCatalog: false,
      community: "",
      communityCatalog: false,
      policyCatalogs: [BUILTIN_CATALOG],
      policy: { officialCatalog: false, communityCatalog: false, catalogs: [BUILTIN_CATALOG] },
    });
    expect(noDoubleBypass.catalogs).toEqual([]);
    expect(noDoubleBypass.unreachable).toEqual([]);
  });
});

const MANIFEST = JSON.stringify({
  id: "house",
  version: "2.1.0",
  format: "rulesync",
  ownctx: ">=0.0.0",
  variables: { prefix: { type: "string" } },
  files: [{ source: "" }],
});
const RULE =
  '---\nroot: true\ntargets: ["*"]\ndescription: "house"\n---\n# The house rule of {{prefix}}\n';

const picking = (label: string) => (_message: string, choices: readonly Choice[]) =>
  Promise.resolve(choices.find((choice) => String(choice.label).startsWith(label))?.value ?? "");

describe("a template chosen from a catalog", () => {
  it("warns and proceeds when the entry's format differs from the fetched manifest's", async () => {
    await using setup = await sandbox();
    await using template = await bareRepo();
    await template.commit({ "manifest.json": MANIFEST, "files/rules/{{prefix}}-house.md": RULE });
    await using catalog = await bareRepo();
    await catalog.commit({
      "catalog.json": catalogFile("Acme"),
      "templates/acme/claudecode/house.json": entry(template.url),
    });
    vi.mocked(select).mockImplementation(picking("acme/house"));
    const emptyRecords: AllRecords = {
      committed: null,
      local: null,
      scope: "project",
      channel: undefined,
      generated: undefined,
      rulesync: undefined,
      templates: [],
    };
    const choice = {
      template: undefined,
      records: emptyRecords,
      persistence: "committed" as const,
      ask: true,
      settings: { template: undefined, ...settings([catalog.url]) },
    };
    const out = recording();
    await using chosen = await chooseTemplateForInstall(setup.project, choice, out);
    expect(chosen.manifest.format).toBe("rulesync");
    expect(out.warnings()).toEqual([
      `the catalog ${catalog.url} lists ${template.url} as a claudecode template, but its manifest names the format rulesync`,
    ]);
  });
});

describe("community opt-out and managed policy catalog filtering", () => {
  it("skips the community catalog when community is empty or communityCatalog is false", async () => {
    await using _ = await sandbox();
    await using acme = await catalogRepo("Acme");
    const empty = await readCatalogs({ catalogs: [acme.url], community: "" });
    expect(empty.catalogs.map(({ name }) => name)).toEqual(["Acme"]);
    expect(empty.unreachable).toEqual([]);

    const disabled = await readCatalogs({
      catalogs: [acme.url],
      community: MISSING,
      communityCatalog: false,
    });
    expect(disabled.catalogs.map(({ name }) => name)).toEqual(["Acme"]);
    expect(disabled.unreachable).toEqual([]);
  });

  it("never filters catalog URLs by allowedSources, exempts policy.catalogs from blockedSources, and blocks non-policy catalogs", async () => {
    await using _ = await sandbox();
    await using community = await catalogRepo("Community", "ruby");
    await using allowed = await catalogRepo("Allowed", "beta");
    await using blocked = await catalogRepo("Blocked", "evil");
    await using mandated = await catalogRepo("Mandated", "corp");

    const read = await readCatalogs({
      catalogs: [allowed.url, blocked.url],
      community: community.url,
      policyCatalogs: [mandated.url],
      policy: {
        allowedSources: ["@ownctx/"],
        blockedSources: [community.url, blocked.url, mandated.url],
        catalogs: [mandated.url],
      },
    });
    expect(read.catalogs.map(({ name, declared }) => ({ name, declared }))).toEqual([
      { name: "Allowed", declared: true },
      { name: "Mandated", declared: true },
    ]);
    expect(read.unreachable).toEqual([]);
  });
});

describe("picker deduplication when settings.template matches a catalog entry", () => {
  it("promotes the matching catalog choice once labeled (default) and still runs checkFormat", async () => {
    await using setup = await sandbox();
    await using template = await bareRepo();
    await template.commit({ "manifest.json": MANIFEST, "files/rules/{{prefix}}-house.md": RULE });
    await using catalog = await bareRepo();
    await catalog.commit({
      "catalog.json": catalogFile("Acme"),
      "templates/acme/claudecode/house.json": entry(template.url),
      "templates/acme/rulesync/other.json": entry("@acme/other"),
    });
    const seen: Choice[] = [];
    vi.mocked(select).mockImplementation((_message, choices) => {
      seen.push(...choices);
      return Promise.resolve(choices[0]?.value ?? "");
    });
    const emptyRecords: AllRecords = {
      committed: null,
      local: null,
      scope: "project",
      channel: undefined,
      generated: undefined,
      rulesync: undefined,
      templates: [],
    };
    const out = recording();
    await using chosen = await chooseTemplateForInstall(
      setup.project,
      {
        template: undefined,
        records: emptyRecords,
        persistence: "committed",
        ask: true,
        settings: { template: template.url, catalogs: [catalog.url], community: "" },
      },
      out,
    );
    const matching = seen.filter((choice) => String(choice.label).includes("acme/house"));
    expect(matching).toHaveLength(1);
    expect(seen[0]?.label).toBe("acme/house (Acme) (default)");
    expect(chosen.manifest.format).toBe("rulesync");
    expect(out.warnings()).toEqual([
      `the catalog ${catalog.url} lists ${template.url} as a claudecode template, but its manifest names the format rulesync`,
    ]);
  });
});
