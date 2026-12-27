// `ownctx upgrade` in process with real git and rulesync: refusals, pending conflicts, three-way
// merge and staging (binary, worktree, base, root files, hooks), source/variable upgrades, and
// shared review/trust guard smoke tests.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { chmod, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import pkg from "../../package.json" with { type: "json" };
import { fakeBin } from "../../test/helpers/bin.ts";
import { pathWithoutRulesync } from "../../test/helpers/env.ts";
import { fakeRegistry, templateRegistry } from "../../test/helpers/fake-registry.ts";
import { FIXTURE_TEMPLATE } from "../../test/helpers/fixture-template.ts";
import { bareRepo } from "../../test/helpers/git-repos.ts";
import { cli, documentOf } from "../../test/helpers/in-process.ts";
import { committed, installed, installedOnce } from "../../test/helpers/installed-project.ts";
import { previousVersionProjects } from "../../test/helpers/previous-version-projects.ts";
import {
  contents,
  has,
  MODE_BITS_HOLD,
  previousRulesyncVersion,
  PROJECT,
  read,
  withExclude,
} from "../../test/helpers/project.ts";
import { NPM_PIN, RECORDED, recordWith } from "../../test/helpers/record.ts";
import { type Recording, recording } from "../../test/helpers/recording.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { type Files, type Scratch, scratch } from "../../test/helpers/scratch.ts";
import { BASE, basePathFor, hashOf } from "../../test/helpers/upgrade-base.ts";
import {
  checked,
  installedBy,
  nextOf,
  recorded,
  stageIn,
  gitStatus,
} from "../../test/helpers/upgrade-project.ts";
import {
  ARCHIVE,
  BRIEFS,
  firstLine,
  GRILL,
  LEGACY,
  OLD_NOTES,
  createPreviousTemplate,
  rendered,
  TEMPLATES,
  withFirst,
  WRITING,
} from "../../test/helpers/upgrade-renders.ts";
import { stageConflicts } from "../core/conflicts.ts";
import { readJsonc } from "../core/jsonc.ts";
import { CliError } from "../core/output.ts";

// Shared sandbox initialized by an older template version, copied per test.
const olderProject = previousVersionProjects();

const TEAM_ARCHIVE = "# Team archive";
const CORE = ".rulesync/rules/project-core.md";
const LEGACY_COPY = ".claude/agents/project-legacy.md";
const MCP = ".rulesync/mcp.jsonc";
const PERMISSIONS = ".rulesync/permissions.jsonc";
const TEMPLATE_RULE = { "git status": "allow" };
const STOP_COMMAND = `${JSON.stringify({ command: ["npm", "run", "check-changed"] }, null, 2)}\n`;
const REVIEW_CHECK_PATH = "kit/files/checks/review.md";
const TEAM_REVIEW = "# Our review\n";

const RULE = "rules/{{prefix}}-a.md";
const RENDERED_RULE = ".rulesync/rules/demo-a.md";
const PACKAGE = "@acme/template";
const FUTURE = "@acme/future";
const OFFICIAL = `@ownctx/template-${RECORDED.template.id}`;
const FIXTURE_MAJOR = Number(RECORDED.template.version.split(".")[0]);
const OFFICIAL_SCRIPT = "skills/{{prefix}}-hooks/scripts/stop-check.mjs";

const DEMO_ANSWERS = ["--var", "prefix=demo", "--harness", "claudecode", "--modules", "none"];
const DEMO_INIT = ["install", "--yes", ...DEMO_ANSWERS];
const TRUST_SCRIPT = "skills/demo-hooks/scripts/stop-check.mjs";
const TRUST_KIT_SCRIPT = "kit/files/skills/{{prefix}}-hooks/scripts/stop-check.mjs";
const TRUST_KIT_ADDED = "kit/files/skills/{{prefix}}-hooks/scripts/notify.sh";
const TRUST_CHANGED = [
  { kind: "script", item: ".rulesync/skills/demo-hooks/scripts/notify.sh", change: "added" },
  { kind: "script", item: `.rulesync/${TRUST_SCRIPT}`, change: "changed" },
];

const LOG_FOLDER = { type: "folder", default: "out/logs", detect: { paths: ["logs"] } };
const BUILD_FOLDER = { type: "folder", default: "out/build", detect: { paths: ["build"] } };

const Features = v.looseObject({ features: v.array(v.string()) });
const Preserve = v.looseObject({ preserveUnownedHooks: v.optional(v.boolean()) });
const JsonRecord = v.record(v.string(), v.unknown());
const Config = v.object({ features: v.array(v.string()) });

// Published npm packages shared across the npm template upgrade and refusal tests.
const PUBLISHED: readonly [string, string, Readonly<Record<string, unknown>>][] = [
  [PACKAGE, "1.4.0", {}],
  [PACKAGE, "1.6.0", {}],
  [PACKAGE, "2.0.0", {}],
  [FUTURE, "1.0.0", {}],
  // Unknown manifest field behind a range that excludes this CLI version.
  [FUTURE, "1.1.0", { ownctx: ">=99.0.0", trust: { future: true } }],
];

// The trees compared may hold binary files: every byte counts.
const tree = (root: string) => contents(root, { encoding: "latin1" });
const at = (path: string): string => join("project", path);
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const configOf = (root: string): unknown => JSON.parse(read(root, "rulesync.jsonc"));
const rule = (body: string): string =>
  `---\nroot: true\ntargets: ["*"]\ndescription: "a"\n---\n# ${body}\n`;
const checkFrontMatter = (text: string): string =>
  `---\ntargets: ["*"]\ndescription: "Review"\n---\n\n${text}\n`;
const kitManifest = (
  version = "1.0.0",
  variables: Readonly<Record<string, unknown>> = {},
): string =>
  JSON.stringify({
    id: "fixture",
    version,
    format: "rulesync",
    ownctx: ">=0.0.0",
    variables: { prefix: { type: "string" }, ...variables },
    files: [{ source: "" }],
  });

const missingBase = (project: Scratch): Promise<void> => project.fs.rm(at(BASE));

async function alteredBase(project: Scratch): Promise<void> {
  const text = read(project.project, BASE);
  expect(text).toContain("Old grill tail.");
  await project.fs.writeFile(at(BASE), text.replace("Old grill tail.", "Hand-edited tail."));
}

async function pendingOutcome(root: string, ...args: readonly string[]) {
  const error = await cli(root, args).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof CliError)) return { error };
  const { code, exitCode, message } = error;
  return { code, exitCode, names: message.includes(ARCHIVE), tree: tree(root) };
}

async function upgradedWithConflicts(
  project: Awaited<ReturnType<typeof olderProject>>,
): Promise<Recording> {
  const root = project.project;
  await writeFile(join(root, WRITING), `${read(root, WRITING)}\nTeam note.\n`);
  await writeFile(join(root, ARCHIVE), withFirst(read(root, ARCHIVE), TEAM_ARCHIVE));
  await writeFile(join(root, BRIEFS), "# Team briefs\n");
  await rm(join(root, TEMPLATES));
  await writeFile(join(root, OLD_NOTES), "# Old notes\n\nTeam addition.\n");
  await project.commit("team edits");
  const out = recording();
  const upgrading = cli(root, ["upgrade", "--yes"], out);
  await expect(upgrading).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });
  await expect(upgrading).rejects.toThrow(join(stageIn(root), "PROCEDURE.md"));
  return out;
}

async function olderFilesWithRootFiles(): Promise<Files> {
  await using older = await scratch({ git: false });
  const template = older.fs.getPath("template");
  await createPreviousTemplate(template);
  await writeFile(
    `${template}/files/mcp.jsonc`,
    json({ mcpServers: { docs: { command: "docs-mcp" } } }),
  );
  await writeFile(
    `${template}/files/permissions.jsonc`,
    json({ permission: { bash: TEMPLATE_RULE } }),
  );
  const baseFiles = await installedBy(template);
  const config = v.parse(JsonRecord, JSON.parse(String(baseFiles["rulesync.jsonc"])));
  const { features } = v.parse(Config, config);
  return {
    ...baseFiles,
    "rulesync.jsonc": json({ ...config, features: [...features, "mcp", "permissions"] }),
    [PERMISSIONS]: json({ permission: { bash: { ...TEMPLATE_RULE, "npm test": "allow" } } }),
  };
}

async function upgradeWithStopCommand(project: Scratch, skills: string, file: string) {
  const root = project.project;
  const command = `${skills}/project-hooks/stop-check.json`;
  await writeFile(join(root, command), STOP_COMMAND);
  await project.commit("the check-changed command");
  const before = read(root, file);
  await cli(root, ["upgrade", "--yes"]);
  return { before, after: read(root, file), command: read(root, command) };
}

async function initDemo(source?: string, files: Files = {}): Promise<Scratch> {
  const project = await sandbox({ files });
  const template = source === undefined ? [] : [source];
  await cli(project.project, [...DEMO_INIT, ...template]);
  await project.commit("init");
  return project;
}

async function officialAt(version: string) {
  const dir = await createFixture(FIXTURE_TEMPLATE);
  const manifest = await dir.readFile("manifest.json", "utf8");
  await dir.writeFile(
    "manifest.json",
    manifest.replace(/"version": "[^"]*"/u, `"version": "${version}"`),
  );
  await dir.writeFile(`files/${OFFICIAL_SCRIPT}`, "console.log('new');\n");
  return dir;
}

async function publishedOfficialAt(versions: readonly string[]) {
  const dirs = await Promise.all(versions.map((version) => officialAt(version)));
  const registry = await fakeRegistry(
    versions.map((version, i) => ({ name: OFFICIAL, version, dir: dirs[i]?.path ?? "" })),
  );
  await Promise.all(dirs.map((dir) => dir.rm()));
  return registry;
}

async function shiftedVariableRecord(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  body: string,
  extraFiles: Files = {},
): Promise<Scratch> {
  const kit = {
    "kit/manifest.json": kitManifest("1.0.0", before),
    [`kit/files/${RULE}`]: rule("first"),
  };
  const project = await sandbox({ files: { ...kit, ...extraFiles } });
  const root = project.project;
  await cli(root, [...DEMO_INIT, "./kit"]);
  await project.commit("init");
  await writeFile(join(root, "kit/manifest.json"), kitManifest("1.0.0", after));
  await writeFile(join(root, `kit/files/${RULE}`), rule(body));
  await project.commit("kit updated");
  return project;
}

describe("refusals and pending conflicts", () => {
  const ciOnce = installedOnce(["--modules", "ci"]);

  it("refuses without .ownctx/record.json, naming ownctx install, and writes nothing", async () => {
    await using project = await createFixture(PROJECT);
    const refused = cli(project.path, ["upgrade", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "NO_RECORD", exitCode: 1 });
    await expect(refused).rejects.toThrow("ownctx install");
    expect(contents(project.path)).toEqual(PROJECT);
  });

  it("refuses a legacy bundled pin as invalid record data and writes nothing", async () => {
    const state = recordWith({
      id: "house",
      template: { id: "house", version: RECORDED.template.version, source: "bundled" },
    });
    await using project = await createFixture({ ...PROJECT, ".ownctx/record.json": state });
    const before = contents(project.path);
    const refused = cli(project.path, ["upgrade", "--dry-run", "--json"]);
    await expect(refused).rejects.toMatchObject({ name: "DataError" });
    await expect(refused).rejects.toThrow(/template\.source/u);
    expect(contents(project.path)).toEqual(before);
  });

  it("refuses module add, module remove, mode, and upgrade while conflicts are staged, naming them", async () => {
    await using project = await ciOnce();
    const root = project.project;
    const staged = { path: ARCHIVE, content: "<<<<<<< merged\n", binary: false };
    await stageConflicts(root, [staged], { generate: "rulesync generate", command: "upgrade" });
    const before = tree(root);
    const outcomes = [
      await pendingOutcome(root, "module", "add", "hooks", "--yes"),
      await pendingOutcome(root, "module", "remove", "ci", "--yes"),
      await pendingOutcome(root, "mode", "rulesync", "--rulesync-install", "repo", "--yes"),
      await pendingOutcome(root, "upgrade", "--yes"),
    ];
    const refused = { code: "PENDING_CONFLICTS", exitCode: 1, names: true, tree: before };
    expect(outcomes).toEqual(outcomes.map(() => refused));
  });

  it("bypasses pending conflicts with --force, clears stale staged files on write, and keeps CONFLICTS exit 1 for newly staged conflicts", async () => {
    await using project = await committed(ciOnce);
    const root = project.project;
    const stale = { path: ARCHIVE, content: "<<<<<<< stale\n", binary: false };
    await stageConflicts(root, [stale], { generate: "rulesync generate", command: "upgrade" });

    const dry = await cli(root, ["module", "add", "decisions", "--dry-run", "--force"]);
    expect(dry.warnings().join("\n")).toContain(ARCHIVE);
    expect(has(root, `.ownctx/conflicts/files/${ARCHIVE}`)).toBe(true);

    const forced = await cli(root, ["module", "add", "decisions", "--yes", "--force"]);
    expect(forced.warnings().join("\n")).toContain(ARCHIVE);
    expect(has(root, `.ownctx/conflicts/files/${ARCHIVE}`)).toBe(false);
    expect(has(root, ".ownctx/conflicts/PROCEDURE.md")).toBe(false);

    await stageConflicts(root, [stale], { generate: "rulesync generate", command: "upgrade" });
    await writeFile(
      join(root, CORE),
      read(root, CORE).replace(/^- `\/project-.*$/gmu, "- `/project-custom`: team line."),
    );
    await project.commit("edit core");
    const out = recording();
    const failed = cli(root, ["module", "add", "hooks", "--yes", "--force", "--trust"], out);
    await expect(failed).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });
    expect(has(root, `.ownctx/conflicts/files/${ARCHIVE}`)).toBe(false);
    expect(has(root, `.ownctx/conflicts/files/${CORE}`)).toBe(true);
    expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).not.toContain(ARCHIVE);
  });
});

describe("3-way merge, conflict staging, base, entries, and carry", () => {
  const hooksRulesyncOnce = installedOnce([
    "--generated",
    "commit",
    "--harness",
    "claudecode,codexcli",
    "--modules",
    "hooks",
  ]);

  it("writes clean merges, records version, generates tool files from consistent tree, and stages only conflicts", async () => {
    await using project = await olderProject();
    const root = project.project;
    expect(read(root, ".claude/skills/project-grill/SKILL.md")).toContain("Old grill tail.");
    expect(has(root, LEGACY_COPY)).toBe(true);
    const out = await upgradedWithConflicts(project);
    expect(out.stdout()).toContain(`Merges ${WRITING}: edited by the project, merged in place.`);
    expect(out.stdout()).not.toContain(`Merges ${ARCHIVE}`);
    expect(out.stdout()).toContain(OLD_NOTES);
    expect(firstLine(read(root, WRITING))).toBe("# Writing context");
    expect(read(root, BRIEFS)).toBe("# Team briefs\n");
    expect(has(root, TEMPLATES)).toBe(false);
    expect(has(root, LEGACY)).toBe(false);
    expect(recorded(root).ownctx).toBe(pkg.version);
    expect(read(root, ".claude/skills/project-grill/SKILL.md")).not.toContain("Old grill tail.");
    expect(read(root, ".claude/skills/project-ship/archive.md")).toContain(TEAM_ARCHIVE);
    expect(has(root, LEGACY_COPY)).toBe(false);

    const stage = stageIn(root);
    expect(firstLine(read(root, ARCHIVE))).toBe(TEAM_ARCHIVE);
    const staged = read(stage, `files/${ARCHIVE}`);
    expect(staged).toContain("<<<<<<<");
    expect(staged).toContain(TEAM_ARCHIVE);
    expect(staged).toContain("# Archive");
    expect(read(stage, `files/${BRIEFS}`)).toContain("# Team briefs");
    const procedure = read(stage, "PROCEDURE.md");
    for (const path of [ARCHIVE, BRIEFS]) expect(procedure).toContain(path);
    for (const path of [WRITING, GRILL]) expect(procedure).not.toContain(path);
    const statusResult = await project.git("status", "--porcelain", "--untracked-files=all");
    expect(statusResult.stdout).not.toContain(".ownctx/conflicts");
    expect(read(stage, ".gitignore")).toBe("*\n");
  });

  it("never merges a binary file, stages the new version's copy, and keeps the run folder's .gitignore", async () => {
    await using project = await olderProject();
    const root = project.project;
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0x00]);
    await writeFile(join(root, WRITING), bytes);
    await project.commit("binary");
    await mkdir(stageIn(root));
    await writeFile(join(stageIn(root), ".gitignore"), "*\n# the team's\n");
    const upgrading = cli(root, ["upgrade", "--yes"]);
    await expect(upgrading).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });
    expect((await readFile(join(root, WRITING))).equals(bytes)).toBe(true);
    expect(read(stageIn(root), ".gitignore")).toBe("*\n# the team's\n");
    const staged = read(stageIn(root), `files/${WRITING}`);
    expect(staged).not.toContain("<<<<<<<");
    expect(firstLine(staged)).toBe("# Writing context");
  });

  it("stages under a linked worktree's own .ownctx/conflicts/, lists staged files in --json written, and blocks its writes", async () => {
    await using project = await olderProject();
    const worktree = join(project.fs.path, "worktree");
    await project.git("worktree", "add", "--quiet", worktree);
    await writeFile(join(worktree, ARCHIVE), withFirst(read(worktree, ARCHIVE), TEAM_ARCHIVE));
    await project.git("-C", worktree, "commit", "--quiet", "--all", "--message", "team");
    const out = recording(true);
    const upgrading = cli(worktree, ["upgrade", "--yes", "--json"], out);
    await expect(upgrading).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });
    const stage = stageIn(worktree);
    expect(out.written()).toContain(GRILL);
    expect(out.written()).toContain(join(stage, "files", ...ARCHIVE.split("/")));
    expect(out.written()).toContain(join(stage, "PROCEDURE.md"));
    expect(read(stage, `files/${ARCHIVE}`)).toContain("<<<<<<<");
    const refused = cli(worktree, ["module", "add", "ci", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "PENDING_CONFLICTS", exitCode: 1 });
    await expect(refused).rejects.toThrow(ARCHIVE);
  });

  it.skipIf(!MODE_BITS_HOLD)(
    "refuses STAGE_UNWRITABLE when .ownctx/conflicts/ is unwritable, leaving the project unchanged",
    async () => {
      await using project = await olderProject();
      const root = project.project;
      await writeFile(join(root, ARCHIVE), withFirst(read(root, ARCHIVE), TEAM_ARCHIVE));
      await project.commit("team");
      await mkdir(stageIn(root));
      await chmod(stageIn(root), 0o555);
      try {
        const before = tree(root);
        const out = recording(true);
        const upgrading = cli(root, ["upgrade", "--yes", "--json"], out);
        await expect(upgrading).rejects.toMatchObject({ code: "STAGE_UNWRITABLE", exitCode: 1 });
        await expect(upgrading).rejects.toThrow(stageIn(root));
        expect(out.written()).toEqual([]);
        expect(tree(root)).toEqual(before);
      } finally {
        await chmod(stageIn(root), 0o755);
      }
    },
  );

  it("rolls back partial staging on STAGE_UNWRITABLE so the next run does not refuse on pending conflicts", async () => {
    await using project = await olderProject();
    const root = project.project;
    await writeFile(join(root, WRITING), withFirst(read(root, WRITING), "# Team writing"));
    await writeFile(join(root, ARCHIVE), withFirst(read(root, ARCHIVE), TEAM_ARCHIVE));
    await project.commit("team");
    const blocker = join(stageIn(root), "files", ARCHIVE);
    await mkdir(blocker, { recursive: true });
    const before = tree(root);
    const out = recording(true);
    const upgrading = cli(root, ["upgrade", "--yes", "--json"], out);
    await expect(upgrading).rejects.toMatchObject({ code: "STAGE_UNWRITABLE", exitCode: 1 });
    await expect(upgrading).rejects.toThrow(stageIn(root));
    expect(out.written()).toEqual([]);
    expect(has(stageIn(root), `files/${WRITING}`)).toBe(false);
    expect(has(stageIn(root), "PROCEDURE.md")).toBe(false);
    expect(tree(root)).toEqual(before);

    await rm(blocker, { recursive: true });
    const again = cli(root, ["upgrade", "--yes", "--json"], recording(true));
    await expect(again).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });
    expect(has(stageIn(root), `files/${WRITING}`)).toBe(true);
    expect(has(stageIn(root), `files/${ARCHIVE}`)).toBe(true);
  });

  it("merges from .ownctx/base.json, stores next as the base with its hash, and is a no-op on re-run", async () => {
    await using project = await olderProject();
    const root = project.project;
    await project.fs.writeFile(at(WRITING), `${read(root, WRITING)}\nTeam note.\n`);
    await project.commit("team edit");
    await cli(root, ["upgrade", "--yes"]);
    const next = nextOf(root);
    expect(read(root, GRILL)).toBe(next.get(GRILL));
    expect(firstLine(read(root, WRITING))).toBe("# Writing context");
    expect(read(root, WRITING)).toContain("Team note.");
    expect(JSON.parse(read(root, BASE))).toEqual({ files: Object.fromEntries(next) });
    expect(recorded(root).base).toBe(hashOf(next));

    await project.commit("upgraded");
    const again = await cli(root, ["upgrade", "--yes"]);
    expect(again.stdout()).toContain("Nothing to change");
  });

  it.each([
    ["missing", missingBase, `${BASE} is missing`],
    ["altered", alteredBase, `${BASE} is not the base ownctx last wrote`],
  ])(
    "warns when the base is %s and stages every file that differs from next, losing nothing",
    async (_case, change, warning) => {
      await using project = await olderProject();
      const root = project.project;
      await change(project);
      await project.commit("base changed");
      const before = contents(root);
      const out = recording();
      const upgrading = cli(root, ["upgrade", "--yes"], out);
      await expect(upgrading).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });
      expect(out.warnings().join("\n")).toContain(warning);
      expect(out.warnings().join("\n")).toContain("merges from an empty base");
      const next = nextOf(root);
      const procedure = read(stageIn(root), "PROCEDURE.md");
      for (const path of [GRILL, WRITING, ARCHIVE, TEMPLATES]) {
        expect(read(root, path)).toBe(before[path]);
        expect(read(stageIn(root), `files/${path}`)).toContain(firstLine(String(next.get(path))));
        expect(procedure).toContain(path);
      }
      for (const path of [LEGACY, OLD_NOTES]) expect(read(root, path)).toBe(before[path]);
      expect(read(root, BRIEFS)).toBe(next.get(BRIEFS));
      expect(recorded(root).base).toBe(hashOf(next));
    },
  );

  it("writes only the base and its hash when install stored no base and nothing else changes", async () => {
    await using project = await sandbox({ files: PROJECT });
    const root = project.project;
    await cli(root, ["install", FIXTURE_TEMPLATE, "--trust", "--yes", "--generated", "commit"]);
    await project.fs.rm(`project/${BASE}`);
    const raw = v.parse(
      v.looseObject({ templates: v.record(v.string(), JsonRecord) }),
      JSON.parse(read(root, ".ownctx/record.json")),
    );
    const { base: _hash, ...withoutHash } = raw.templates["fixture"] ?? {};
    await project.fs.writeFile(
      "project/.ownctx/record.json",
      json({ ...raw, templates: { ...raw.templates, fixture: withoutHash } }),
    );
    await project.commit("install, no base stored");
    const out = recording();
    await cli(root, ["upgrade", "--yes"], out);
    expect(out.warnings().join("\n")).toContain(`${BASE} is missing`);
    const statusResult = await project.git("status", "--porcelain", "--untracked-files=all");
    const changed = statusResult.stdout.split("\n").filter((line) => line !== "");
    expect(changed.toSorted()).toEqual([" M .ownctx/record.json", `?? ${BASE}`]);
    const next = new Map(rendered(recorded(root).answers).map((file) => [file.path, file.content]));
    expect(JSON.parse(read(root, BASE))).toEqual({ files: Object.fromEntries(next) });
    expect(recorded(root).base).toBe(hashOf(next));
  });

  it("keeps an edited generated copy of a dropped source and reports it as Kept", async () => {
    await using project = await olderProject();
    const root = project.project;
    await project.fs.writeFile(at(LEGACY_COPY), `${read(root, LEGACY_COPY)}\nTeam note.\n`);
    await project.commit("team edits generated copy");
    const out = await cli(root, ["upgrade", "--yes"]);
    expect(read(root, LEGACY_COPY)).toContain("Team note.");
    expect(out.stdout()).toContain(
      `Kept ${LEGACY_COPY}: edited by the project and no longer rendered.`,
    );
  });

  it("does not report AGENTS.md as Kept when another rule still generates it on a folded target", async () => {
    const second = '---\nroot: false\ntargets: ["*"]\ndescription: "b"\n---\n# second\n';
    const kit = {
      "kit/manifest.json": kitManifest(),
      "kit/files/rules/{{prefix}}-a.md": rule("first"),
      "kit/files/rules/{{prefix}}-b.md": second,
    };
    await using project = await sandbox({ files: kit });
    const root = project.project;
    await cli(root, [
      "install",
      "--yes",
      "--var",
      "prefix=demo",
      "--harness",
      "codexcli",
      "--modules",
      "none",
      "--generated",
      "commit",
      "./kit",
    ]);
    await project.commit("init");
    await rm(join(root, "kit/files/rules/{{prefix}}-b.md"));
    await project.commit("drop second rule");

    const preview = await cli(root, ["upgrade", "--dry-run", "--json"]);
    expect(preview.document()).toMatchObject({ report: { kept: [] } });

    const out = await cli(root, ["upgrade", "--yes"]);
    expect(out.stdout()).not.toContain("Kept AGENTS.md");
    expect(read(root, "AGENTS.md")).toContain("# first");
    expect(read(root, "AGENTS.md")).not.toContain("# second");
  });

  it("removes dropped template root-file entries, keeps project entries, turns off unused features, and is a no-op on re-run", async () => {
    const files = await olderFilesWithRootFiles();
    await using project = await sandbox({ files });
    const root = project.project;
    await cli(root, ["upgrade", "--yes"]);

    expect(readJsonc(read(root, PERMISSIONS), PERMISSIONS)).toEqual({
      permission: { bash: { "npm test": "allow" } },
    });
    expect(has(root, MCP)).toBe(false);
    const config = v.parse(Config, readJsonc(read(root, "rulesync.jsonc"), "rulesync.jsonc"));
    expect(config.features).not.toContain("mcp");
    expect(config.features).toContain("permissions");
    expect(v.parse(JsonRecord, JSON.parse(read(root, ".ownctx/record.json")))).not.toHaveProperty(
      "features",
    );

    await project.commit("upgraded");
    const before = tree(root);
    await cli(root, ["upgrade", "--yes"]);
    expect(tree(root)).toEqual(before);
  }, 180_000);

  it("restores implied features and preserveUnownedHooks in rulesync.jsonc on upgrade", async () => {
    await using project = await committed(hooksRulesyncOnce);
    const root = project.project;
    const written = v.parse(Features, configOf(root));
    expect(written.features).toContain("commands");
    const { preserveUnownedHooks: _preserve, ...base } = v.parse(Preserve, written);
    const altered = { ...base, features: written.features.filter((f) => f !== "commands") };
    await writeFile(join(root, "rulesync.jsonc"), json(altered));
    await project.commit("drop commands feature and preserveUnownedHooks");
    await cli(root, ["upgrade", "--yes"]);
    expect(v.parse(Features, configOf(root)).features).toContain("commands");
    expect(v.parse(Preserve, configOf(root)).preserveUnownedHooks).toBe(true);
  });

  it("keeps the stop-check command file and hooks.jsonc Stop entries in mode rulesync", async () => {
    await using project = await committed(hooksRulesyncOnce);
    const upgraded = await upgradeWithStopCommand(
      project,
      ".rulesync/skills",
      ".rulesync/hooks.jsonc",
    );
    expect(upgraded.after).toBe(upgraded.before);
    expect(upgraded.command).toBe(STOP_COMMAND);
  });

  it.each([
    [
      ".claude/settings.json",
      ".claude/skills",
      ["--mode", "native", "--harness", "claudecode", "--modules", "hooks"],
    ],
    [
      ".codex/hooks.json",
      ".agents/skills",
      ["--mode", "native", "--harness", "codexcli", "--modules", "hooks"],
    ],
  ] as const)(
    "keeps in mode native the stop-check command file and Stop entry of %s",
    async (file, skills, args) => {
      await using project = await installed(args);
      await project.commit("ownctx");
      const upgraded = await upgradeWithStopCommand(project, skills, file);
      expect(upgraded.after).toBe(upgraded.before);
      expect(upgraded.command).toBe(STOP_COMMAND);
    },
  );

  it("stages a conflict on a locally replaced REVIEW.md during native upgrade when template checks change", async () => {
    const kit = {
      "kit/manifest.json": kitManifest(),
      "kit/files/rules/{{prefix}}-a.md": rule("A"),
      [REVIEW_CHECK_PATH]: checkFrontMatter("First check."),
    };
    await using project = await sandbox({ files: kit });
    const root = project.project;
    await cli(root, ["install", "--yes", "--trust", "--mode", "native", ...DEMO_ANSWERS, "./kit"]);
    await writeFile(join(root, "REVIEW.md"), TEAM_REVIEW);
    await project.commit("init and replace REVIEW.md with team review");
    await writeFile(join(root, REVIEW_CHECK_PATH), checkFrontMatter("Second check."));
    await project.commit("kit edited");

    await expect(cli(root, ["upgrade", "--yes", "--trust"])).rejects.toMatchObject({ exitCode: 1 });
    expect(read(root, "REVIEW.md")).toBe(TEAM_REVIEW);
    expect(read(root, ".ownctx/conflicts/files/REVIEW.md")).toContain("Our review");
    expect(read(root, ".ownctx/conflicts/files/REVIEW.md")).toContain("Second check.");
    expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).toContain("REVIEW.md");
  });
});

describe("template sources, variables, --dry-run/--diff/--json, and rulesync upgrades", () => {
  describe("npm templates", () => {
    let registry: ({ readonly url: string } & AsyncDisposable) | undefined;
    const npmrc: Record<string, string> = {};

    beforeAll(async () => {
      registry = await templateRegistry(
        PUBLISHED.map(([name, version, manifest]) => ({
          name,
          version,
          files: { [RULE]: rule(`version ${version}`) },
          manifest,
        })),
      );
      npmrc[".npmrc"] = `@acme:registry=${registry.url}\n`;
    }, 120_000);
    afterAll(async () => {
      await registry?.[Symbol.asyncDispose]();
    });

    describe(`from ${PACKAGE} 1.4.0`, () => {
      const fromOlderOnce = installedOnce([...DEMO_ANSWERS, `npm:${PACKAGE}@1.4.0`], npmrc);

      it("checks for an update with --dry-run --json, upgrades within its major reporting the newer major, and reports no update after", async () => {
        await using project = await committed(fromOlderOnce);
        const root = project.project;
        const update = { recorded: "1.4.0", target: "1.6.0", latest: "2.0.0" };
        expect(await checked(root)).toEqual(update);
        expect(await gitStatus(project)).toBe("");
        expect(recorded(root).template.version).toBe("1.4.0");

        const out = await cli(root, ["upgrade", "--yes"]);
        expect(read(root, RENDERED_RULE)).toContain("version 1.6.0");
        expect(recorded(root).template).toEqual({
          id: "fixture",
          version: "1.6.0",
          source: "npm",
          package: PACKAGE,
        });
        expect(out.stderr()).toContain(`${PACKAGE} 2.0.0`);
        expect(out.stderr()).toContain("--to 2.0.0");

        await project.commit("upgraded");
        expect(await checked(root)).toEqual({ ...update, recorded: "1.6.0" });
      });

      it("crosses a major with --to, previewed by --dry-run --json and --diff", async () => {
        await using project = await committed(fromOlderOnce);
        const root = project.project;
        expect(await checked(root, "--to", "latest")).toMatchObject({ target: "2.0.0" });
        const diff = await cli(root, ["upgrade", "--to", "2.0.0", "--diff"]);
        expect(diff.stdout()).toContain("+# version 2.0.0");
        expect(await gitStatus(project)).toBe("");
        await cli(root, ["upgrade", "--to", "2.0.0", "--yes"]);
        expect(read(root, RENDERED_RULE)).toContain("version 2.0.0");
        expect(recorded(root).template).toMatchObject({ version: "2.0.0", package: PACKAGE });
      });

      it("refuses a --to version the package does not publish, and writes nothing", async () => {
        await using project = await committed(fromOlderOnce);
        const refused = cli(project.project, ["upgrade", "--to", "1.5.0", "--yes"]);
        await expect(refused).rejects.toMatchObject({ code: "UNKNOWN_VERSION", exitCode: 1 });
        await expect(refused).rejects.toThrow(`npm:${PACKAGE} publishes no version 1.5.0`);
        expect(await gitStatus(project)).toBe("");
      });
    });

    describe(`from ${FUTURE} 1.0.0`, () => {
      const fromFutureOnce = installedOnce([...DEMO_ANSWERS, `npm:${FUTURE}@1.0.0`], npmrc);

      it("reports a target needing a newer ownctx in the update check, exiting 0 and writing nothing", async () => {
        await using project = await committed(fromFutureOnce);
        expect(await checked(project.project)).toEqual({
          recorded: "1.0.0",
          target: "1.1.0",
          latest: "1.1.0",
          ownctx: ">=99.0.0",
          command: "npx ownctx@99.0.0 upgrade",
        });
        const out = recording();
        await cli(project.project, ["upgrade", "--dry-run"], out);
        expect(out.stdout()).toContain("upgrade your global or local ownctx install");
        expect(out.stdout()).toContain("npx ownctx@99.0.0 upgrade");
        expect(await gitStatus(project)).toBe("");
      });

      it("refuses a version whose ownctx range excludes this one, guiding upgrade alongside npx, even with unknown fields", async () => {
        await using project = await committed(fromFutureOnce);
        const refused = cli(project.project, ["upgrade", "--yes"]);
        await expect(refused).rejects.toMatchObject({ code: "CLI_RANGE" });
        await expect(refused).rejects.toThrow("upgrade your global or local ownctx install");
        await expect(refused).rejects.toThrow("npx ownctx@99.0.0");
        expect(await gitStatus(project)).toBe("");
        expect(recorded(project.project).template.version).toBe("1.0.0");
      });
    });

    it("refuses a recorded major npm lists no version of, and writes nothing", async () => {
      const pin = { id: "fixture", version: "0.9.0", source: "npm", package: PACKAGE };
      await using project = await sandbox({
        files: {
          ".npmrc": npmrc[".npmrc"] ?? "",
          ".ownctx/record.json": recordWith({ id: "fixture", template: pin }),
        },
      });
      const refused = cli(project.project, ["upgrade", "--dry-run", "--json"]);
      await expect(refused).rejects.toMatchObject({ code: "NO_VERSION_IN_MAJOR", exitCode: 1 });
      await expect(refused).rejects.toThrow(`npm:${PACKAGE} lists no version 0.x`);
      expect(await gitStatus(project)).toBe("");
    });

    it("refuses VERSION_LOOKUP when npm cannot list versions of an official npm pin without falling back to bundled", async () => {
      const pin = { ...NPM_PIN, package: `@ownctx/template-${NPM_PIN.id}` };
      await using project = await sandbox({
        files: { ".ownctx/record.json": recordWith({ id: NPM_PIN.id, template: pin }) },
      });
      const refused = cli(project.project, ["upgrade", "--dry-run", "--json"]);
      await expect(refused).rejects.toMatchObject({ code: "VERSION_LOOKUP", exitCode: 1 });
      await expect(refused).rejects.toThrow(new RegExp(`npm:${pin.package} .*E404`, "u"));
      expect(await gitStatus(project)).toBe("");
    });
  });

  describe("git, local, and official templates", () => {
    it("upgrades a git template to its ref's head commit, refusing --to and writing nothing", async () => {
      await using remote = await bareRepo();
      await remote.commit({ "manifest.json": kitManifest(), [`files/${RULE}`]: rule("first") });
      await using project = await initDemo(`${remote.url}#main`);
      const head = await remote.commit({ [`files/${RULE}`]: rule("second") });
      const root = project.project;
      expect(await checked(root)).toEqual({ recorded: "1.0.0", target: "1.0.0", latest: null });
      const refused = cli(root, ["upgrade", "--to", "2.0.0", "--yes"]);
      await expect(refused).rejects.toMatchObject({ code: "TO_UNSUPPORTED", exitCode: 1 });
      await expect(refused).rejects.toThrow(`${remote.url} is a git template`);
      expect(await gitStatus(project)).toBe("");
      await cli(root, ["upgrade", "--yes"]);
      expect(read(root, RENDERED_RULE)).toContain("second");
      expect(recorded(root).template).toMatchObject({ source: "git", ref: "main", commit: head });
    });

    it("upgrades a local template to the folder's current files and records their git tree", async () => {
      const kit = { "kit/manifest.json": kitManifest(), [`kit/files/${RULE}`]: rule("first") };
      await using project = await initDemo("./kit", kit);
      const root = project.project;
      await writeFile(join(root, `kit/files/${RULE}`), rule("edited"));
      await project.commit("kit edited");
      await cli(root, ["upgrade", "--yes"]);
      expect(read(root, RENDERED_RULE)).toContain("edited");
      const gitTree = (await project.git("rev-parse", "HEAD:kit")).stdout.trim();
      expect(recorded(root).template).toMatchObject({
        source: "local",
        path: "kit",
        tree: gitTree,
      });
    });

    it("upgrades an official @ownctx/* npm project within its major, writing changed code under --yes alone", async () => {
      const base = `${String(FIXTURE_MAJOR)}.1.0`;
      const within = `${String(FIXTURE_MAJOR)}.99.0`;
      const above = `${String(FIXTURE_MAJOR + 1)}.0.0`;
      await using registry = await publishedOfficialAt([base, within, above]);
      await using project = await sandbox();
      const root = project.project;
      vi.stubEnv("npm_config_@ownctx:registry", registry.url);
      await cli(root, [
        "install",
        `npm:${OFFICIAL}@${base}`,
        "--yes",
        "--var",
        "prefix=demo",
        "--harness",
        "claudecode",
        "--modules",
        "hooks",
      ]);
      await project.commit("init");
      expect(recorded(root).template).toEqual({
        id: RECORDED.template.id,
        version: base,
        source: "npm",
        package: OFFICIAL,
      });
      const out = await cli(root, ["upgrade", "--yes"]);
      expect(recorded(root).template).toEqual({
        id: RECORDED.template.id,
        version: within,
        source: "npm",
        package: OFFICIAL,
      });
      expect(out.stderr()).toContain(`${OFFICIAL} ${above}`);
      expect(out.stdout()).not.toContain("is not an official template");
      expect(read(root, ".rulesync/skills/demo-hooks/scripts/stop-check.mjs")).toBe(
        "console.log('new');\n",
      );
    });
  });

  describe("variables across template upgrades", () => {
    it("fills newly declared folder variables from detection or default, renders with them, and records them", async () => {
      await using project = await shiftedVariableRecord(
        {},
        { logFolder: LOG_FOLDER, buildFolder: BUILD_FOLDER },
        "{{logFolder}}/ and {{buildFolder}}/",
        { "logs/.keep": "" },
      );
      const root = project.project;
      expect(recorded(root).answers.variables).not.toHaveProperty("logFolder");
      await cli(root, ["upgrade", "--yes"]);
      expect(recorded(root).answers.variables).toMatchObject({
        prefix: "demo",
        logFolder: "logs",
        buildFolder: "out/build",
      });
      expect(read(root, RENDERED_RULE)).toContain("# logs/ and out/build/");
    });

    it("drops a recorded variable the new template no longer declares", async () => {
      await using project = await shiftedVariableRecord(
        { legacy: { type: "string", default: "old" } },
        {},
        "updated",
      );
      const root = project.project;
      expect(recorded(root).answers.variables).toEqual({ prefix: "demo", legacy: "old" });
      await cli(root, ["upgrade", "--yes"]);
      expect(recorded(root).answers.variables).toEqual({ prefix: "demo" });
      expect(read(root, RENDERED_RULE)).toContain("# updated");
    });

    it("refuses a new required variable with no default, and accepts it through --var", async () => {
      await using project = await shiftedVariableRecord(
        {},
        { team: { type: "string" } },
        "{{team}}",
      );
      const root = project.project;
      const refused = cli(root, ["upgrade", "--yes"]);
      await expect(refused).rejects.toMatchObject({ code: "MISSING_VARIABLE", exitCode: 1 });
      await expect(refused).rejects.toThrow("team");
      await expect(refused).rejects.toThrow("--var team=<value>");
      expect(read(root, RENDERED_RULE)).toContain("# first");

      await cli(root, ["upgrade", "--yes", "--var", "team=platform"]);
      expect(recorded(root).answers.variables).toEqual({ prefix: "demo", team: "platform" });
      expect(read(root, RENDERED_RULE)).toContain("# platform");
    });
  });

  describe("rulesync version and no-npx", () => {
    it("replaces an older recorded rulesync version with the installed one, staging no merge", async () => {
      await using project = await sandbox({ files: PROJECT });
      const root = project.project;
      await cli(root, [
        "install",
        FIXTURE_TEMPLATE,
        "--trust",
        "--yes",
        "--var",
        "prefix=project",
        "--mode",
        "native",
        "--harness",
        "claudecode",
      ]);
      const installedRulesync = recorded(root).rulesync;
      const older = previousRulesyncVersion();
      expect(installedRulesync).not.toBe(older);
      const state = read(root, ".ownctx/record.json").replace(
        `"${installedRulesync}"`,
        `"${older}"`,
      );
      await writeFile(join(root, ".ownctx/record.json"), state);
      await project.commit("recorded rulesync");
      expect(recorded(root).rulesync).toBe(older);

      await cli(root, ["upgrade", "--yes"]);
      expect(recorded(root).rulesync).toBe(installedRulesync);
      expect(has(join(root, ".ownctx"), "conflicts")).toBe(false);
    });

    it("starts no npx when upgrading from another ownctx version, and records this version", async () => {
      await using project = await olderProject();
      expect(recorded(project.project).ownctx).not.toBe(pkg.version);
      const log = join(project.fs.path, "npx.log");
      const bin = join(project.fs.path, "bin");
      await fakeBin(
        bin,
        "npx",
        `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n"); process.exit(1);`,
      );
      vi.stubEnv("PATH", pathWithoutRulesync(bin));
      await cli(project.project, ["upgrade", "--yes"]);
      expect(recorded(project.project).ownctx).toBe(pkg.version);
      expect(has(project.fs.path, "npx.log")).toBe(false);
    });
  });
});

describe("shared guard wiring", () => {
  it("review guard smoke: warns on a base git ignores, naming it, and writes it anyway", async () => {
    await using project = await olderProject();
    const root = project.project;
    await project.fs.writeFile("project/.gitignore", `${BASE}\n`);
    await project.git("rm", "--cached", "--quiet", BASE);
    await project.commit("base ignored");
    const out = await cli(root, ["upgrade", "--yes"]);
    expect(out.warnings().join("\n")).toContain(`${BASE} (.gitignore:`);
    const next = nextOf(root);
    expect(JSON.parse(read(root, BASE))).toEqual({ files: Object.fromEntries(next) });
    expect(recorded(root).base).toBe(hashOf(next));
  });

  it("trust guard smoke: lists changed code in --dry-run --json, refuses --yes without --trust, and writes with --trust", async () => {
    await using project = await sandbox();
    const root = project.project;
    await cp(FIXTURE_TEMPLATE, join(root, "kit"), { recursive: true });
    await cli(root, [
      "install",
      "--yes",
      "--trust",
      "--mode",
      "native",
      "--modules",
      "hooks,ci",
      "--var",
      "prefix=demo",
      "--harness",
      "claudecode",
      "--var",
      "changesFolder=changes",
      "./kit",
    ]);
    await project.commit("init");
    await writeFile(join(root, TRUST_KIT_SCRIPT), "console.log('changed');\n");
    await writeFile(join(root, TRUST_KIT_ADDED), "echo notify\n");
    await project.commit("kit: new code");

    const before = withExclude(root);
    const preview = (await cli(root, ["upgrade", "--json", "--dry-run"])).document();
    expect(preview).toMatchObject({
      ok: true,
      applied: false,
      report: { trust: { items: TRUST_CHANGED } },
    });
    const refused = cli(root, ["upgrade", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "UNTRUSTED_TEMPLATE", exitCode: 1 });
    await expect(refused).rejects.toThrow(
      `brings code: script .rulesync/skills/demo-hooks/scripts/notify.sh (added); script .rulesync/${TRUST_SCRIPT} (changed)`,
    );
    expect(withExclude(root)).toEqual(before);

    await cli(root, ["upgrade", "--yes", "--trust"]);
    expect(read(root, `.claude/${TRUST_SCRIPT}`)).toBe("console.log('changed');\n");
  });
});

describe("upgrading in user scope", () => {
  it("upgrades cleanly via --user and directly inside userDir (via persisted record.scope), merging edits without Git warnings and diff-cleaning dropped global copies", async () => {
    await using repo = await sandbox({
      files: {
        "kit/manifest.json": JSON.stringify({
          id: "user-up-kit",
          version: "1.0.0",
          format: "rulesync",
          scope: "both",
          files: [
            { source: "rules/root.md" },
            { source: "skills/keep/" },
            { source: "skills/legacy/" },
          ],
        }),
        "kit/files/rules/root.md":
          '---\nroot: true\ntargets: ["*"]\ndescription: "Root"\n---\n\n# Header ({{ ownctx.scope }})\n\nLine 1\n\nLine 2\n',
        "kit/files/skills/keep/SKILL.md":
          '---\nname: keep\ndescription: "Keep"\ntargets: ["*"]\n---\n\n# Keep v1 ({{ ownctx.scope }})\n',
        "kit/files/skills/legacy/SKILL.md":
          '---\nname: legacy\ndescription: "Legacy"\ntargets: ["*"]\n---\n\n# Legacy\n',
      },
    });
    const userDir = join(repo.home, "user-up");
    const claudeDir = join(repo.home, "claude-up");
    mkdirSync(claudeDir, { recursive: true });
    vi.stubEnv("OWNCTX_USER_DIR", userDir);
    vi.stubEnv("CLAUDE_CONFIG_DIR", claudeDir);

    await cli(repo.project, [
      "install",
      "./kit",
      "--scope",
      "user",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    const legacyCopy = join(claudeDir, "skills/legacy/SKILL.md");
    const keepCopy = join(claudeDir, "skills/keep/SKILL.md");
    expect(existsSync(legacyCopy)).toBe(true);

    // Local non-overlapping edit in userDir (which is NOT a git repo).
    const rootRulePath = join(userDir, ".rulesync/rules/root.md");
    await writeFile(rootRulePath, `${readFileSync(rootRulePath, "utf8")}\nUser personal note.\n`);

    // Update template to v1.1.0: drop `legacy`, update `keep`.
    await writeFile(
      join(repo.project, "kit/manifest.json"),
      JSON.stringify({
        id: "user-up-kit",
        version: "1.1.0",
        format: "rulesync",
        scope: "both",
        files: [{ source: "rules/root.md" }, { source: "skills/keep/" }],
      }),
    );
    await writeFile(
      join(repo.project, "kit/files/skills/keep/SKILL.md"),
      '---\nname: keep\ndescription: "Keep"\ntargets: ["*"]\n---\n\n# Keep v2 ({{ ownctx.scope }})\n',
    );
    await rm(join(repo.project, "kit/files/skills/legacy"), { recursive: true, force: true });
    await repo.commit("kit v1.1.0");

    // Run `ownctx upgrade --yes` directly inside userDir WITHOUT --user: persisted record.scope="user" keeps user scope!
    const out = await cli(userDir, ["upgrade", "--yes"]);
    expect(out.warnings()).toEqual([]);
    expect(read(userDir, ".rulesync/rules/root.md")).toContain("# Header (user)");
    expect(read(userDir, ".rulesync/rules/root.md")).toContain("User personal note.");
    expect(readFileSync(keepCopy, "utf8")).toContain("# Keep v2 (user)");
    expect(existsSync(legacyCopy)).toBe(false);
    expect(JSON.parse(read(userDir, "rulesync.jsonc"))).toMatchObject({ global: true });
    expect(JSON.parse(read(userDir, ".ownctx/record.json"))).toMatchObject({ scope: "user" });
  });
});

describe("harness-neutral cross-harness upgrade", () => {
  it("renders identical .rulesync/ and base.json across harnesses, syncs features, preserves .gitignore, and cleans dropped copies for the local harness only", async () => {
    const kitV1: Files = {
      ".gitignore": "dist/\n",
      "kit/manifest.json": JSON.stringify({
        id: "team-kit",
        version: "1.0.0",
        format: "rulesync",
        variables: { prefix: { type: "string", default: "demo" } },
        files: [{ source: "" }],
      }),
      "kit/files/rules/{{prefix}}-core.md":
        '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Core v1\n',
      "kit/files/rules/{{prefix}}-drop.md":
        '---\ntargets: ["*"]\ndescription: "drop"\n---\n# Drop v1\n',
    };
    await using maintainer = await sandbox({ files: kitV1 });
    await cli(maintainer.project, [
      "install",
      "./kit",
      "--yes",
      "--trust",
      "--generated",
      "ignore",
      "--harness",
      "claudecode",
    ]);
    await maintainer.commit("maintainer install");

    // Simulate contributor on `cursor`: remove maintainer's gitignored files and configure `cursor`.
    const root = maintainer.project;
    await rm(join(root, "rulesync.local.jsonc"));
    await rm(join(root, "CLAUDE.md"));
    await rm(join(root, ".claude"), { recursive: true, force: true });
    await cli(root, ["local", "cursor", "--yes"]);
    expect(has(root, ".cursor/rules/demo-drop.mdc")).toBe(true);
    expect(has(root, "CLAUDE.md")).toBe(false);

    // Update template to v1.1.0: drop `demo-drop.md`, add `mcp.jsonc` feature.
    await writeFile(
      join(root, "kit/manifest.json"),
      JSON.stringify({
        id: "team-kit",
        version: "1.1.0",
        format: "rulesync",
        variables: { prefix: { type: "string", default: "demo" } },
        files: [{ source: "" }],
      }),
    );
    await rm(join(root, "kit/files/rules/{{prefix}}-drop.md"));
    await writeFile(
      join(root, "kit/files/mcp.jsonc"),
      JSON.stringify({ mcpServers: { docs: { command: "docs-mcp" } } }, null, 2),
    );
    await maintainer.commit("kit v1.1.0");

    // Upgrade as contributor on cursor.
    await cli(root, ["upgrade", "--yes", "--trust"]);
    expect(read(root, ".gitignore")).toBe("dist/\n");
    expect(configOf(root)).not.toHaveProperty("targets");
    expect(configOf(root)).toMatchObject({ features: expect.arrayContaining(["mcp"]) });
    expect(JSON.parse(read(root, "rulesync.local.jsonc"))).toEqual({
      targets: ["cursor"],
      gitignoreDestination: "gitexclude",
    });
    expect(has(root, ".cursor/rules/demo-drop.mdc")).toBe(false);
    expect(has(root, ".cursor/mcp.json")).toBe(true);
    expect(has(root, "CLAUDE.md")).toBe(false);
    expect(has(root, ".claude")).toBe(false);
    const cursorBase = read(root, basePathFor("team-kit"));

    // Compare against upgrading the exact same template update as a claudecode developer.
    await using claudeDev = await sandbox({ files: kitV1 });
    await cli(claudeDev.project, [
      "install",
      "./kit",
      "--yes",
      "--trust",
      "--generated",
      "ignore",
      "--harness",
      "claudecode",
    ]);
    await claudeDev.commit("install");
    await writeFile(join(claudeDev.project, "kit/manifest.json"), read(root, "kit/manifest.json"));
    await rm(join(claudeDev.project, "kit/files/rules/{{prefix}}-drop.md"));
    await writeFile(
      join(claudeDev.project, "kit/files/mcp.jsonc"),
      read(root, "kit/files/mcp.jsonc"),
    );
    await claudeDev.commit("kit v1.1.0");
    await cli(claudeDev.project, ["upgrade", "--yes", "--trust"]);
    expect(read(claudeDev.project, basePathFor("team-kit"))).toBe(cursorBase);
  });
});

describe("multi-template atomic batch upgrade", () => {
  it("upgrades Template A atomically when Template B conflicts, emits unified results[] JSON, refuses --to/--var on 2+ targets (exit 2), and upgrades a single template cleanly", async () => {
    const kits: Files = {
      ...PROJECT,
      "pack-a/manifest.json": JSON.stringify({
        id: "pack-a",
        version: "1.0.0",
        format: "claudecode",
        files: [{ source: "a.md", path: ".claude/rules/a.md" }],
      }),
      "pack-a/files/a.md": "# Pack A v1\n",
      "pack-b/manifest.json": JSON.stringify({
        id: "pack-b",
        version: "1.0.0",
        format: "claudecode",
        files: [{ source: "b.md", path: ".claude/rules/b.md" }],
      }),
      "pack-b/files/b.md": "# Pack B v1\n",
    };
    await using project = await sandbox({ files: kits });
    const root = project.project;
    await cli(root, ["install", "./pack-a", "--yes"]);
    await cli(root, ["install", "./pack-b", "--yes"]);
    await project.commit("installed pack-a and pack-b");

    // Passing single-template flags (--to, --var) when targeting 2+ templates refuses with exit 2.
    await expect(cli(root, ["upgrade", "--to", "2.0.0", "--yes"])).rejects.toMatchObject({
      code: "MULTI_TEMPLATE_FLAG",
      exitCode: 2,
    });
    await expect(
      cli(root, ["upgrade", "pack-a", "pack-b", "--var", "x=1", "--yes"]),
    ).rejects.toMatchObject({
      code: "MULTI_TEMPLATE_FLAG",
      exitCode: 2,
    });

    // Update both templates; create a local conflicting edit on pack-b's file.
    await writeFile(join(root, "pack-a/files/a.md"), "# Pack A v2\n");
    await writeFile(join(root, "pack-b/files/b.md"), "# Pack B v2\n");
    await writeFile(join(root, ".claude/rules/b.md"), "# Team local B\n");
    await project.commit("updated kits and local edit on b");

    // Batch upgrade via `documentOf` emits unified JSON envelope with per-template `results[]` and exits 1.
    const doc = await documentOf(root, ["upgrade", "--yes", "--json"]);
    expect(doc).toMatchObject({
      ok: false,
      command: "upgrade",
      error: { code: "CONFLICTS" },
      results: [
        { id: "pack-a", ok: true, applied: true },
        { id: "pack-b", ok: false, error: { code: "CONFLICTS" } },
      ],
    });
    // Template A updated atomically; Template B staged its conflict into PROCEDURE.md without corrupting A.
    expect(read(root, ".claude/rules/a.md")).toBe("# Pack A v2\n");
    expect(read(root, ".claude/rules/b.md")).toBe("# Team local B\n");
    expect(read(root, ".ownctx/conflicts/files/.claude/rules/b.md")).toContain("# Pack B v2");
    expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).toContain(".claude/rules/b.md");

    // Single-template `ownctx upgrade pack-a --yes` succeeds (exit 0) after clearing conflict.
    await rm(join(root, ".ownctx/conflicts"), { recursive: true, force: true });
    await writeFile(join(root, "pack-a/files/a.md"), "# Pack A v3\n");
    await project.commit("pack-a v3");
    const single = await cli(root, ["upgrade", "pack-a", "--yes"]);
    expect(single.exitCode()).toBe(0);
    expect(read(root, ".claude/rules/a.md")).toBe("# Pack A v3\n");
    expect(read(root, ".claude/rules/b.md")).toBe("# Team local B\n");
  });
});
