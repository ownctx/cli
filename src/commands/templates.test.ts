// `ownctx templates [word] [--scope] [-u] [--format] [--category] [--author] [--json]` in process
// through the CLI's parser: listing official, catalog, and `.ownctx/templates/` entries with fit
// and `ownctx install` commands, `--scope`/`-u` filtering, and unified `--json` output.
import { join } from "node:path";
import { Writable } from "node:stream";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import { bareRepo } from "../../test/helpers/git-repos.ts";
import { cli } from "../../test/helpers/in-process.ts";
import { RECORD, RECORDED, v3RecordWith } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { withConfigPaths } from "../core/scope.ts";
import { formatTemplateRow } from "./terminal-style.ts";

const HOUSE = {
  ".ownctx/templates/house/manifest.json": JSON.stringify({
    id: "house",
    version: "2.1.0",
    format: "rulesync",
    ownctx: ">=0.0.0",
    variables: { prefix: { type: "string" } },
    files: [{ source: "" }],
  }),
};

const catalogFile = (name: string) =>
  JSON.stringify({ name, description: `${name}'s templates`, categories: ["testing", "web"] });
const entry = (source: string, categories: readonly string[], scope?: string) =>
  JSON.stringify({
    source,
    description: `the ${source} template`,
    categories,
    ...(scope === undefined ? {} : { scope }),
  });

async function catalogs() {
  const community = await bareRepo();
  await community.commit({
    "catalog.json": catalogFile("Community"),
    "templates/ruby/rulesync/rails-kit.json": entry("@ruby/rails-kit", ["web"]),
    "templates/ruby/claudecode/rails-kit.json": entry("gh:ruby/rails-kit/claude", ["web"], "both"),
    "templates/ruby/orca/rails-kit.json": entry("gh:ruby/rails-kit/orca", ["web"]),
    "templates/ruby/rulesync/bad.json": entry("@ruby/bad@1.0.0", ["web"]),
  });
  const acme = await bareRepo();
  await acme.commit({
    "catalog.json": catalogFile("Acme"),
    "templates/qa/rulesync/checks.json": entry("gh:acme/templates/checks", ["testing"]),
    "templates/qa/claudecode/personal.json": entry(
      "gh:acme/templates/personal",
      ["testing"],
      "user",
    ),
  });
  vi.stubEnv("OWNCTX_COMMUNITY_CATALOG", community.url);
  vi.stubEnv("OWNCTX_CATALOGS", acme.url);
  return {
    community,
    acme,
    [Symbol.asyncDispose]: async () => {
      await community[Symbol.asyncDispose]();
      await acme[Symbol.asyncDispose]();
    },
  };
}

const CLAUDE_RECORD = v3RecordWith({ template: RECORDED.template, harnesses: ["claudecode"] });
const CODEX_RECORD = v3RecordWith({ template: RECORDED.template, harnesses: ["codexcli"] });

const Document = v.strictObject({
  ok: v.literal(true),
  command: v.string(),
  applied: v.boolean(),
  changes: v.array(v.unknown()),
  postWriteCommands: v.array(v.unknown()),
  written: v.array(v.unknown()),
  report: v.strictObject({
    templates: v.array(v.unknown()),
    skipped: v.array(v.strictObject({ id: v.string(), reason: v.string() })),
    unreachable: v.array(v.strictObject({ location: v.string(), reason: v.string() })),
  }),
});

const namesListed = async (root: string, args: readonly string[]) =>
  (await cli(root, ["templates", ...args]))
    .stdout()
    .split("\n")
    .filter((line) => /^\S/u.test(line))
    .map((line) => line.split(" — ")[0]);

describe("listing and fit", () => {
  it("lists every catalog's templates with name, format, catalog, categories, fit, and install command", async () => {
    await using setup = await sandbox({
      files: { ...HOUSE, [RECORD]: CLAUDE_RECORD },
    });
    await using _ = await catalogs();
    const out = await cli(setup.project, ["templates"]);
    expect(out.stdout()).toBe(
      [
        "ruby/rails-kit — claudecode · both · Community · web · fits as is — the gh:ruby/rails-kit/claude template",
        "  ownctx install gh:ruby/rails-kit/claude",
        "ruby/rails-kit — orca · project · Community · web · fits by conversion — the gh:ruby/rails-kit/orca template",
        "  ownctx install gh:ruby/rails-kit/orca",
        "ruby/rails-kit — rulesync · project · Community · web · fits as is — the @ruby/rails-kit template",
        "  ownctx install @ruby/rails-kit",
        "qa/personal — claudecode · user · Acme · testing · fits as is — the gh:acme/templates/personal template",
        "  ownctx install gh:acme/templates/personal",
        "qa/checks — rulesync · project · Acme · testing · fits as is — the gh:acme/templates/checks template",
        "  ownctx install gh:acme/templates/checks",
        "house — rulesync · project · .ownctx/templates · fits as is · 2.1.0",
        "  ownctx install ./.ownctx/templates/house",
        "",
      ].join("\n"),
    );
    expect(out.stderr()).toMatch(
      /Skipped in the catalog file:\/\/\S+ \(no valid entry\):\n\s+templates\/ruby\/rulesync\/bad\.json — source: the template source @ruby\/bad@1\.0\.0 carries a version/u,
    );
  });

  it("shows a template written for another harness as fitting by conversion", async () => {
    await using setup = await sandbox({ files: { [RECORD]: CODEX_RECORD } });
    await using _ = await catalogs();
    const out = await cli(setup.project, ["templates", "--author", "ruby"]);
    expect(out.stdout()).toBe(
      [
        "ruby/rails-kit — claudecode · both · Community · web · fits by conversion — the gh:ruby/rails-kit/claude template",
        "  ownctx install gh:ruby/rails-kit/claude",
        "ruby/rails-kit — orca · project · Community · web · fits by conversion — the gh:ruby/rails-kit/orca template",
        "  ownctx install gh:ruby/rails-kit/orca",
        "ruby/rails-kit — rulesync · project · Community · web · fits as is — the @ruby/rails-kit template",
        "  ownctx install @ruby/rails-kit",
        "",
      ].join("\n"),
    );
  });
});

describe("filters, user scope, and --json", () => {
  it("filters rows by --format, --scope, -u, --category, and --author and prints --scope user install hints", async () => {
    await using setup = await sandbox({ files: HOUSE });
    await using _ = await catalogs();
    const names = (args: readonly string[]) => namesListed(setup.project, args);
    expect(await names(["--format", "claudecode"])).toEqual(["ruby/rails-kit", "qa/personal"]);
    expect(await names(["--format", "orca"])).toEqual(["ruby/rails-kit"]);
    expect(await names(["--scope", "user"])).toEqual(["ruby/rails-kit", "qa/personal"]);
    const userShort = await cli(setup.project, ["templates", "-u"]);
    expect(userShort.stdout()).toContain("ownctx install --scope user gh:ruby/rails-kit/claude");
    expect(userShort.stdout()).toContain("ownctx install --scope user gh:acme/templates/personal");
    expect(userShort.stdout()).not.toContain("qa/checks");
    expect(await names(["--scope", "project"])).toEqual([
      "ruby/rails-kit",
      "ruby/rails-kit",
      "ruby/rails-kit",
      "qa/checks",
      "house",
    ]);
    expect(await names(["--category", "testing"])).toEqual(["qa/personal", "qa/checks"]);
    expect(await names(["--author", "ruby"])).toEqual([
      "ruby/rails-kit",
      "ruby/rails-kit",
      "ruby/rails-kit",
    ]);
    expect(await names(["--format", "rulesync", "--author", "qa"])).toEqual(["qa/checks"]);
  });

  it("prints one JSON document for <word> --json with matching templates, skipped, and unreachable", async () => {
    await using setup = await sandbox({ files: HOUSE });
    await using repos = await catalogs();
    const out = await cli(setup.project, ["templates", "RAILS", "--json"]);
    expect(out.stdout()).toBe("");
    const { report, ...rest } = v.parse(Document, out.document());
    expect(rest).toEqual({
      ok: true,
      command: "templates",
      applied: false,
      changes: [],
      postWriteCommands: [],
      written: [],
    });
    expect(report.templates).toEqual([
      {
        name: "ruby/rails-kit",
        official: false,
        format: "claudecode",
        scope: "both",
        catalog: "Community",
        categories: ["web"],
        fit: null,
        source: "gh:ruby/rails-kit/claude",
        version: null,
        description: "the gh:ruby/rails-kit/claude template",
      },
      {
        name: "ruby/rails-kit",
        official: false,
        format: "orca",
        scope: "project",
        catalog: "Community",
        categories: ["web"],
        fit: null,
        source: "gh:ruby/rails-kit/orca",
        version: null,
        description: "the gh:ruby/rails-kit/orca template",
      },
      {
        name: "ruby/rails-kit",
        official: false,
        format: "rulesync",
        scope: "project",
        catalog: "Community",
        categories: ["web"],
        fit: null,
        source: "@ruby/rails-kit",
        version: null,
        description: "the @ruby/rails-kit template",
      },
    ]);
    expect(report.skipped.map(({ id: skipped }) => skipped)).toEqual([
      `${repos.community.url} templates/ruby/rulesync/bad.json`,
    ]);
    expect(report.unreachable).toEqual([]);
  });

  it("emits managed config warnings, skips communityCatalog: false, keeps policy.catalogs, and surfaces unlisted default", async () => {
    await using repos = await catalogs();
    await using setup = await sandbox({
      files: {
        "managed.json": JSON.stringify({
          futureFlag: true,
          defaults: { template: "./private/starter" },
          policy: {
            communityCatalog: false,
            catalogs: [repos.acme.url],
            allowedSources: ["gh:acme/templates/checks", "./private/starter"],
          },
        }),
      },
    });
    vi.stubEnv("OWNCTX_CATALOGS", "");
    const managedFile = join(setup.project, "managed.json");
    const out = await withConfigPaths({ managedFile }, () => cli(setup.project, ["templates"]));
    expect(out.warnings()).toEqual([expect.stringContaining('ignoring unknown key "futureFlag"')]);
    expect(out.stdout()).toContain(
      [
        "./private/starter — - · both · default — configured default template",
        "  ownctx install ./private/starter",
        "qa/checks — rulesync · project · Acme · testing — the gh:acme/templates/checks template",
        "  ownctx install gh:acme/templates/checks",
        "",
      ].join("\n"),
    );
    expect(out.stdout()).not.toContain("Community");
    expect(out.stdout()).not.toContain("qa/personal");
  });

  it("formats official rows with official metadata off-TTY and [official] badge on TTY", () => {
    const row = {
      name: "spec-driven",
      official: true,
      format: "rulesync",
      scope: "project",
      catalog: "ownctx",
      categories: ["workflow"],
      fit: null,
      source: "gh:ownctx/templates/rulesync/spec-driven",
      version: null,
      description: "Spec-driven workflow",
    };

    expect(formatTemplateRow(row)).toBe(
      "spec-driven — official · rulesync · project · ownctx · workflow — Spec-driven workflow\n  ownctx install spec-driven",
    );

    const ttyStream = Object.assign(
      new Writable({
        write(_c, _e, cb) {
          cb();
        },
      }),
      {
        isTTY: true,
        hasColors: () => false,
      },
    );
    const tty = formatTemplateRow(row, ttyStream);
    expect(tty).toContain("spec-driven [official]");
    expect(tty).toContain("ownctx install spec-driven");
  });
});
