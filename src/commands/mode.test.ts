// `ownctx mode <rulesync|native>` in process with real git and rulesync: pre-write refusals,
// channel switches and preview, rulesync <-> native transitions, and shared-guard smoke tests.
// The terminal boundary (`src/core/prompts.ts`) is the only double.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it, vi } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../../test/helpers/fixture-template.ts";
import { cli, terminal } from "../../test/helpers/in-process.ts";
import {
  committed as committedOnce,
  edit,
  installed,
  installedOnce,
  SETUP_RULESYNC_FILE,
  REFUSED,
  refusal,
} from "../../test/helpers/installed-project.ts";
import {
  contents,
  filesOf,
  has,
  previousRulesyncVersion,
  PROJECT,
  read,
} from "../../test/helpers/project.ts";
import { RECORD, recordedIn } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { basePathFor } from "../../test/helpers/upgrade-base.ts";
import { recorded } from "../../test/helpers/upgrade-project.ts";
import { confirm, select } from "../core/prompts.ts";

vi.mock(import("../core/prompts.ts"));

const COMMITTED = ["--generated", "commit", "--harness", "claudecode"];
const HARNESS = ["--mode", "native", "--harness"];
const TO_REPO = ["mode", "rulesync", "--rulesync-install", "repo", "--yes"];
const TO_HARNESS = ["mode", "native", "--yes", "--prune"];
const FRESH_RULESYNC = [
  "--mode",
  "rulesync",
  "--rulesync-install",
  "repo",
  "--generated",
  "commit",
];

const BASE = basePathFor("fixture");
const LOCK = ".claude/.rulesync-hooks-lock.json";
const LEARN = "skills/project-learn/SKILL.md";
const LESSONS = "rules/project-lessons.md";
const CORE = ".rulesync/rules/project-core.md";
const LESSON = "- Ours: a lesson.";
const TEAM_REVIEW = "# Our review\n";
const TEAM_RULE =
  '---\ntargets: ["*"]\ndescription: "Team"\nglobs: ["**/*"]\n---\n\n# Team\n\nOur rule.\n';
const DOCS_SERVER = '{ "mcpServers": { "docs": { "command": "docs-mcp" } } }\n';
const GIT_STATUS = '{ "permission": { "bash": { "git status": "allow" } } }\n';
const OWN_SERVER = '{ "mcpServers": { "own": { "command": "own-mcp" } } }\n';
const REVIEW_CHECK = '---\ntargets: ["*"]\ndescription: "Review"\n---\n\nCheck the tests.\n';
const AUDIT_WORKFLOW =
  'export const meta = { name: "audit", description: "Audit routes." };\nreturn "ok";\n';

const HOUSE_RULE = '---\nroot: true\ntargets: ["*"]\ndescription: "house"\n---\n# The house rule\n';
const DOCS = { mcpServers: { docs: { command: "docs-mcp" } } };
const PERMS = { permission: { bash: { "git status": "allow" } } };
const KIT_FLAGS = ["--yes", "--trust", "--var", "prefix=demo", "--modules", "none"];
const MODE_RULE = ".rulesync/rules/demo-mode.md";
const REPO_OVERLAY = "kit/files/rules/{{prefix}}-mode.repo.md";

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const valueOf = (root: string, path: string): unknown => JSON.parse(read(root, path));
const overlay = (channel: string): string =>
  `---\nroot: false\ntargets: ["*"]\ndescription: "mode"\n---\n# The ${channel} overlay, recorded\n`;
const houseManifest = (files: readonly unknown[]): string =>
  JSON.stringify({
    id: "house",
    version: "2.1.0",
    format: "rulesync",
    ownctx: ">=0.0.0",
    variables: { prefix: { type: "string" } },
    files: [...files, { source: "" }],
  });

const coreFiles = (files: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(files).filter(
      ([path]) =>
        !path.endsWith("/rulesync.md") &&
        path !== RECORD &&
        path !== BASE &&
        !path.includes("lock"),
    ),
  );
const sourcesOf = (root: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(contents(root)).filter(([path]) => path.startsWith(".rulesync/")),
  );
const isClaudeTool = (path: string) => path === "CLAUDE.md" || /^\.claude\/(?!.*lock)/u.test(path);
const claudeToolFilesOf = (root: string) =>
  Object.fromEntries(Object.entries(contents(root)).filter(([path]) => isClaudeTool(path)));

async function withChecks(root: string, review: string): Promise<void> {
  await edit(root, "rulesync.jsonc", (text) => text.replace('"commands"', '"commands", "checks"'));
  await mkdir(join(root, ".rulesync/checks"), { recursive: true });
  await writeFile(join(root, ".rulesync/checks/review.md"), REVIEW_CHECK);
  await writeFile(join(root, "REVIEW.md"), review);
}

// Shared sandboxes initialized once for the file and copied per test.
const claudeRulesyncOnce = installedOnce(COMMITTED);
const claudeRulesync = () => committedOnce(claudeRulesyncOnce);
const claudeNativeOnce = installedOnce([...HARNESS, "claudecode"]);
const claudeNative = () => committedOnce(claudeNativeOnce);
const codexRulesyncOnce = installedOnce(["--generated", "commit", "--harness", "codexcli"]);

describe("refusals", () => {
  it("refuses without .ownctx/record.json, naming ownctx install, and writes nothing", async () => {
    await using project = await createFixture(PROJECT);
    const refused = cli(project.path, TO_REPO);
    await expect(refused).rejects.toMatchObject({ code: "NO_RECORD", exitCode: 1 });
    await expect(refused).rejects.toThrow("ownctx install");
    expect(contents(project.path)).toEqual(PROJECT);
  });

  it("keeps .rulesync/ and rulesync.jsonc under --yes without --prune or --force, and prunes cleanly with --yes --force", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    const kept = await cli(root, ["mode", "native", "--yes"]);
    expect(kept.exitCode()).toBe(0);
    expect(kept.stdout()).toContain("Keeping .rulesync/");
    expect(has(root, ".rulesync")).toBe(true);
    expect(has(root, "rulesync.jsonc")).toBe(true);
    expect(has(root, "CLAUDE.md")).toBe(true);
    expect(recorded(root).answers.mode).toBe("native");

    await using project2 = await claudeRulesync();
    const root2 = project2.project;
    const forced = await cli(root2, ["mode", "native", "--yes", "--force"]);
    expect(forced.warnings().join("\n")).toContain("mode native deletes");
    expect(has(root2, ".rulesync")).toBe(false);
    expect(has(root2, "rulesync.jsonc")).toBe(false);
    expect(has(root2, "CLAUDE.md")).toBe(true);
  });

  it("refuses several harnesses when switching to mode native", async () => {
    const args = ["--generated", "commit", "--harness", "claudecode,codexcli"];
    await using project = await installed(args);
    const outcome = await refusal(project.project, TO_HARNESS, "one harness, and this project has");
    expect(outcome).toMatchObject(REFUSED);
  });

  it("refuses a hook of the project's own that runs a script under .rulesync/, and proceeds with --force", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    const hook =
      '{ "version": 1, "hooks": { "stop": [{ "command": ".rulesync/scripts/stop.sh" }] } }\n';
    await writeFile(join(root, ".rulesync/hooks.jsonc"), hook);
    const outcome = await refusal(root, TO_HARNESS, "runs a script under .rulesync/");
    expect(outcome).toMatchObject(REFUSED);

    const forced = await cli(root, [...TO_HARNESS, "--force"]);
    expect(forced.warnings().join("\n")).toContain("runs a script under .rulesync/");
    expect(has(root, ".rulesync")).toBe(false);
  });

  it("refuses a deleted root rule, naming it, and proceeds with --force", async () => {
    await using project = await claudeRulesync();
    await rm(join(project.project, CORE));
    const outcome = await refusal(project.project, TO_HARNESS, CORE);
    expect(outcome).toMatchObject(REFUSED);

    const forced = await cli(project.project, [...TO_HARNESS, "--force"]);
    expect(forced.warnings().join("\n")).toContain(CORE);
    expect(has(project.project, ".rulesync")).toBe(false);
  });

  it("refuses a leftover rulesync.local.jsonc when switching from mode native without --force, and proceeds with --force", async () => {
    await using project = await claudeNative();
    await writeFile(join(project.project, "rulesync.local.jsonc"), '{ "targets": ["cursor"] }\n');
    const outcome = await refusal(project.project, TO_REPO, "rulesync.local.jsonc");
    expect(outcome).toMatchObject(REFUSED);

    const forced = await cli(project.project, [...TO_REPO, "--force"]);
    expect(forced.warnings().join("\n")).toContain("rulesync.local.jsonc");
    expect(has(project.project, "rulesync.jsonc")).toBe(true);
  });

  it("refuses rulesync's hooks lock when switching from mode native without --force, and proceeds with --force", async () => {
    await using project = await claudeNative();
    await writeFile(join(project.project, LOCK), '{ "lockfileVersion": 1, "owned": [] }\n');
    const retract = `${LOCK} lists hooks rulesync would retract`;
    const outcome = await refusal(project.project, TO_REPO, retract, "nothing was written");
    expect(outcome).toMatchObject(REFUSED);

    const forced = await cli(project.project, [...TO_REPO, "--force"]);
    expect(forced.warnings().join("\n")).toContain(LOCK);
    expect(has(project.project, "rulesync.jsonc")).toBe(true);
  });

  it("refuses the hooks lock of a target where the generated paths table puts it", async () => {
    const lock = ".github/hooks/.rulesync-hooks-lock.json";
    await using project = await installed(["--mode", "native", "--harness", "copilot"]);
    await mkdir(join(project.project, ".github/hooks"), { recursive: true });
    await writeFile(join(project.project, lock), '{ "lockfileVersion": 1, "owned": [] }\n');
    await project.commit("add hooks lock");
    const retract = `${lock} lists hooks rulesync would retract`;
    const outcome = await refusal(project.project, TO_REPO, retract, "nothing was written");
    expect(outcome).toMatchObject(REFUSED);
  });
});

describe("rulesync channel switches and preview", () => {
  it("global → repo → global swaps the overlay, records the channel, and changes no core file", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    const before = contents(root);

    const toRepo = await cli(root, TO_REPO);
    expect(toRepo.stdout()).toContain(`update ${SETUP_RULESYNC_FILE}`);
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "repo" });
    const repo = contents(root);
    expect(repo[SETUP_RULESYNC_FILE]).not.toBe(before[SETUP_RULESYNC_FILE]);
    expect(repo[".claude/skills/project-setup/rulesync.md"]).toBe(repo[SETUP_RULESYNC_FILE]);
    expect(coreFiles(repo)).toEqual(coreFiles(before));

    await project.commit("switched to repo");
    await cli(root, ["mode", "rulesync", "--rulesync-install", "global", "--yes"]);
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "global" });
    expect(coreFiles(contents(root))).toEqual(coreFiles(before));
    expect(read(root, SETUP_RULESYNC_FILE)).toBe(before[SETUP_RULESYNC_FILE]);
  });

  it("global → repo records the channel, and the --json report names the copy that ran", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    // No seam: the project holds no copy, so the rulesync on the isolated PATH runs.
    const out = await cli(root, [...TO_REPO, "--json"], undefined, { seam: false });
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "repo" });
    expect(out.document()).toMatchObject({
      ok: true,
      applied: true,
      report: { from: "rulesync", to: "rulesync", channel: "repo", ran: "global" },
    });
  });

  it("warns on --generated on a switch from mode rulesync and keeps the recorded answer", async () => {
    await using project = await claudeRulesync();
    const out = await cli(project.project, [...TO_REPO, "--generated", "ignore"]);
    expect(out.warnings().join("\n")).toContain(
      "--generated goes with a switch from mode native only",
    );
    expect(recorded(project.project).answers).toMatchObject({
      mode: "rulesync",
      channel: "repo",
      generated: "commit",
    });
  });

  it("leaves the rulesync version install recorded, whatever copy the switch ran", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    const older = previousRulesyncVersion();
    const ran = recorded(root).rulesync;
    expect(ran).not.toBe(older);
    await writeFile(join(root, RECORD), read(root, RECORD).replace(`"${ran}"`, `"${older}"`));
    await project.commit("an older rulesync recorded");
    await cli(root, TO_REPO);
    expect(recorded(root)).toMatchObject({ rulesync: older, answers: { channel: "repo" } });
  });

  it("lists the switch under --dry-run without writing; the same mode changes nothing", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    const before = contents(root);
    const dry = await cli(root, ["mode", "rulesync", "--rulesync-install", "repo", "--dry-run"]);
    expect(dry.stdout()).toContain(`update ${SETUP_RULESYNC_FILE}`);
    expect(dry.stdout()).toContain(`update ${RECORD}`);
    expect(dry.stdout()).toContain("rulesync generate");
    expect(contents(root)).toEqual(before);

    const same = await cli(root, ["mode", "rulesync", "--yes", "--json"]);
    expect(same.document()).toMatchObject({ ok: true, changes: [], written: [] });
    expect(contents(root)).toEqual(before);
  });

  it("moves a template's root-file overlay entries to the new channel and keeps the project's own", async () => {
    const overlaid = {
      "kit/manifest.json": houseManifest(
        ["global", "repo"].map((channel) => ({
          source: `mcp.${channel}.jsonc`,
          path: "mcp.jsonc",
          when: `ownctx.rulesync.channel == "${channel}"`,
        })),
      ),
      "kit/files/rules/{{prefix}}-house.md": HOUSE_RULE,
      "kit/files/mcp.global.jsonc": json({ mcpServers: { global: { command: "global-mcp" } } }),
      "kit/files/mcp.repo.jsonc": json({ mcpServers: { repo: { command: "repo-mcp" } } }),
    };
    await using project = await sandbox({ files: overlaid });
    const root = project.project;
    await cli(root, ["install", ...KIT_FLAGS, ...COMMITTED, "./kit"]);
    const own = { command: "own-mcp" };
    await writeFile(
      join(root, ".rulesync/mcp.jsonc"),
      json({ mcpServers: { global: { command: "global-mcp" }, own } }),
    );
    await project.commit("install, then a server of the project's own");
    await cli(root, ["mode", "rulesync", "--rulesync-install", "repo", "--yes", "--trust"]);
    expect(valueOf(root, ".rulesync/mcp.jsonc")).toEqual({
      mcpServers: { own, repo: { command: "repo-mcp" } },
    });
  });
});

describe("rulesync to native transitions and carrying", () => {
  it("writes on a terminal's yes, the deletions included, without --prune", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    terminal(true);
    vi.mocked(confirm).mockResolvedValue(true);
    const out = await cli(root, ["mode", "native"]);
    expect(out.stdout()).toContain("delete rulesync.jsonc");
    expect(has(root, ".rulesync")).toBe(false);
    expect(has(root, "rulesync.jsonc")).toBe(false);
    expect(recorded(root).answers.mode).toBe("native");
  });

  it("lists every deletion under --dry-run, the project's own sources under their own heading", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await writeFile(join(root, ".rulesync/rules/team.md"), TEAM_RULE);
    await writeFile(join(root, LOCK), '{ "lockfileVersion": 1, "owned": [] }\n');
    const before = contents(root);
    const dry = await cli(root, ["mode", "native", "--dry-run"]);
    expect(dry.stdout()).toContain("delete rulesync.jsonc");
    expect(dry.stdout()).toContain(`delete ${SETUP_RULESYNC_FILE}`);
    expect(dry.stdout()).toContain(`delete ${LOCK}`);
    expect(dry.stdout()).toContain(
      "The project's own sources, deleted once rulesync generates them into the harness's files:\n  .rulesync/rules/team.md",
    );
    expect(contents(root)).toEqual(before);
  });

  it("deletes a stale hooks lock and the folder it leaves empty when the hooks file was deleted by hand", async () => {
    await using project = await installed(["--generated", "commit", "--harness", "copilot"]);
    const root = project.project;
    const lock = ".github/hooks/.rulesync-hooks-lock.json";
    await mkdir(join(root, ".github/hooks"), { recursive: true });
    await writeFile(join(root, lock), '{ "lockfileVersion": 1, "owned": [] }\n');
    await project.commit("the project's edits");
    const outcome = await cli(root, TO_HARNESS);
    expect(outcome.stdout()).toContain("Mode native.");
    expect(has(root, lock)).toBe(false);
    expect(has(root, ".github/hooks")).toBe(false);
  });

  it("carries the project's own .rulesync/rules/team.md into the tool's files", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await writeFile(join(root, ".rulesync/rules/team.md"), TEAM_RULE);
    await project.commit("the project's edits");
    await cli(root, TO_HARNESS);
    expect(read(root, ".claude/rules/team.md")).toContain("Our rule.");
    expect(has(root, ".rulesync")).toBe(false);
  });

  it("carries an edit of an ownctx source into the tool's file by three-way merge", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await edit(root, `.rulesync/${LEARN}`, (text) => `${text}\nOur step.\n`);
    await project.commit("the project's edits");
    await cli(root, TO_HARNESS);
    const tool = read(root, `.claude/${LEARN}`);
    expect(tool).toContain("Our step.");
    expect(tool).toContain(".claude/rules/project-lessons.md");
  });

  it("stores the native render as base, so an upgrade after the switch merges an edit of the root file", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await cli(root, TO_HARNESS);
    await edit(root, "CLAUDE.md", (text) => `${text}\nOur paragraph.\n`);
    await project.commit("switched to mode native, CLAUDE.md edited");
    await cli(root, ["upgrade", "--yes"]);
    expect(read(root, "CLAUDE.md")).toContain("Our paragraph.");
    expect(has(root, ".ownctx/conflicts")).toBe(false);
  });

  it("leaves the tool's files of a clone with generated: ignore as a fresh init in mode native writes them", async () => {
    await using project = await installed(["--generated", "ignore", "--harness", "claudecode"]);
    const root = project.project;
    await project.commit("ownctx init");
    const ignored = await project.git("ls-files", "--others", "--ignored", "--exclude-standard");
    const generated = ignored.stdout.split("\n").filter((path) => path !== "");
    await Promise.all(generated.map((path) => rm(join(root, path))));
    await cli(root, [...TO_HARNESS, "--harness", "claudecode"]);
    await using fresh = await installed(["--mode", "native", "--harness", "claudecode"]);
    const tool = claudeToolFilesOf(fresh.project);
    expect(Object.keys(tool).length).toBeGreaterThan(0);
    expect(claudeToolFilesOf(root)).toEqual(tool);
  });

  it("after a default install with hooks, git tracks the harness files, ignores none, and the hook script exists", async () => {
    await using project = await installed(["--harness", "claudecode", "--modules", "hooks"]);
    const root = project.project;
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", generated: "ignore" });
    expect(has(root, LOCK)).toBe(true);
    await project.commit("ownctx install");
    await cli(root, [...TO_HARNESS, "--trust"]);

    const files = Object.keys(contents(root));
    expect(files.filter((path) => path.startsWith(".rulesync/"))).toEqual([]);
    expect(files).not.toContain("rulesync.jsonc");
    expect(files).not.toContain(LOCK);
    expect(recorded(root).answers).toMatchObject({ mode: "native" });
    expect(recorded(root).answers).not.toHaveProperty("generated");
    await project.git("add", "--all");
    const harness = [
      "CLAUDE.md",
      ".claude/skills/project-setup/SKILL.md",
      ".claude/skills/project-setup/rulesync.md",
      ".claude/settings.json",
    ];
    expect((await project.git("ls-files")).stdout.split("\n")).toEqual(
      expect.arrayContaining([...harness, RECORD]),
    );
    // git check-ignore exits 1 when it ignores none of the paths.
    await expect(project.git("check-ignore", "--no-index", "-v", ...harness)).rejects.toThrow(
      /^git check-ignore .* exited 1: $/u,
    );
    const settings = read(root, ".claude/settings.json");
    const script = /\/(\.claude\/skills\/project-hooks\/scripts\/[^"' \\]+)/u.exec(settings)?.[1];
    expect(has(root, String(script))).toBe(true);
    expect(settings).not.toContain(".rulesync/");
  });

  it("warns in the switch preview of a kind the tool does not take (pi subagents)", async () => {
    await using project = await sandbox();
    await cli(project.project, [
      "install",
      FIXTURE_TEMPLATE,
      "--trust",
      "--yes",
      "--var",
      "prefix=demo",
      "--harness",
      "pi",
      "--modules",
      "none",
      "--mode",
      "rulesync",
      "--rulesync-install",
      "repo",
      "--generated",
      "commit",
    ]);
    await project.commit("init");
    const out = await cli(project.project, TO_HARNESS);
    expect(out.stdout()).toContain("Mode native.");
    expect(out.stdout()).toMatch(/pi: the template's .*subagents.*writes none for pi/u);
  });

  it("carries Claude Code's mcp, permissions, checks, and workflows into its own files, keeping the project's server", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await edit(root, "rulesync.jsonc", (text) =>
      text.replace('"commands"', '"commands", "mcp", "permissions", "checks", "workflows"'),
    );
    await writeFile(join(root, ".rulesync/mcp.jsonc"), DOCS_SERVER);
    await writeFile(join(root, ".rulesync/permissions.jsonc"), GIT_STATUS);
    await writeFile(join(root, ".mcp.json"), OWN_SERVER);
    await mkdir(join(root, ".rulesync/checks"), { recursive: true });
    await writeFile(join(root, ".rulesync/checks/review.md"), REVIEW_CHECK);
    await mkdir(join(root, ".rulesync/workflows"), { recursive: true });
    await writeFile(join(root, ".rulesync/workflows/audit.js"), AUDIT_WORKFLOW);
    await project.commit("the project's edits");
    const dry = await cli(root, ["mode", "native", "--dry-run"]);
    expect(dry.stdout()).toMatch(
      /deleted once rulesync generates them[^\n]*\n {2}\.rulesync\/checks\/review\.md\n {2}\.rulesync\/mcp\.jsonc\n {2}\.rulesync\/permissions\.jsonc\n {2}\.rulesync\/workflows\/audit\.js/u,
    );
    await cli(root, TO_HARNESS);
    expect(JSON.parse(read(root, ".mcp.json"))).toEqual({
      mcpServers: { own: { command: "own-mcp" }, docs: { command: "docs-mcp" } },
    });
    expect(JSON.parse(read(root, ".claude/settings.json"))).toMatchObject({
      permissions: { allow: ["Bash(git status)"] },
    });
    expect(read(root, "REVIEW.md")).toContain("Check the tests.");
    expect(read(root, ".claude/workflows/audit.js")).toContain('name: "audit"');
    expect(has(root, ".rulesync")).toBe(false);
  });

  it("carries Codex CLI's checks into AGENTS.md without triggering Claude Code's REVIEW.md refusal", async () => {
    await using project = await codexRulesyncOnce();
    const root = project.project;
    await edit(root, "rulesync.jsonc", (text) =>
      text.replace('"commands"', '"commands", "checks"'),
    );
    await mkdir(join(root, ".rulesync/checks"), { recursive: true });
    await writeFile(join(root, ".rulesync/checks/review.md"), REVIEW_CHECK);
    await writeFile(join(root, "REVIEW.md"), TEAM_REVIEW);
    await project.commit("codex checks and unrelated REVIEW.md");
    const switched = await cli(root, TO_HARNESS);
    expect(read(root, "AGENTS.md")).toContain("Check the tests.");
    expect(read(root, "REVIEW.md")).toBe(TEAM_REVIEW);
    expect(switched.stdout()).not.toContain("are not written");
    expect(has(root, ".rulesync")).toBe(false);
  });

  describe("pre-existing tool-file collision staging on the switch", () => {
    it("stages a colliding REVIEW.md under .ownctx/conflicts/ with PROCEDURE.md when a project check source collides, leaving the team file untouched", async () => {
      await using project = await claudeRulesync();
      const root = project.project;
      await withChecks(root, TEAM_REVIEW);
      await project.commit("project checks and pre-existing REVIEW.md");
      await expect(cli(root, TO_HARNESS)).rejects.toMatchObject({ exitCode: 1 });
      expect(read(root, "REVIEW.md")).toBe(TEAM_REVIEW);
      expect(read(root, ".ownctx/conflicts/files/REVIEW.md")).toContain("Our review");
      expect(read(root, ".ownctx/conflicts/files/REVIEW.md")).toContain("Check the tests.");
      expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).toContain("REVIEW.md");
      expect(has(root, ".rulesync")).toBe(false);
      expect(recorded(root).answers.mode).toBe("native");
    });

    it("stages a colliding REVIEW.md under .ownctx/conflicts/ with PROCEDURE.md when a template check collides, leaving the team file untouched", async () => {
      await using project = await installed([
        "--generated",
        "commit",
        "--harness",
        "claudecode",
        "--modules",
        "ci",
      ]);
      const root = project.project;
      await writeFile(join(root, "REVIEW.md"), TEAM_REVIEW);
      await project.commit("ownctx install with pre-existing REVIEW.md");
      await expect(cli(root, TO_HARNESS)).rejects.toMatchObject({ exitCode: 1 });
      expect(read(root, "REVIEW.md")).toBe(TEAM_REVIEW);
      expect(read(root, ".ownctx/conflicts/files/REVIEW.md")).toContain("Our review");
      expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).toContain("REVIEW.md");
      expect(has(root, ".rulesync")).toBe(false);
      expect(recorded(root).answers.mode).toBe("native");
    });
  });
});

describe("native to rulesync transitions", () => {
  it("writes .rulesync/ as a fresh install and rulesync.jsonc, records the mode, and regenerates", async () => {
    await using project = await claudeNative();
    const root = project.project;
    const out = await cli(root, TO_REPO);
    expect(out.stdout()).toContain(
      "Mode rulesync with --rulesync-install repo. Commit .rulesync/, rulesync.jsonc, and .ownctx/record.json.",
    );
    expect(out.stdout()).not.toContain("run /project-setup");
    expect(has(root, SETUP_RULESYNC_FILE)).toBe(true);
    expect(has(root, "rulesync.jsonc")).toBe(true);
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "repo" });
    expect(read(root, ".claude/skills/project-setup/rulesync.md")).toBe(
      read(root, SETUP_RULESYNC_FILE),
    );
    expect(read(root, ".claude/skills/project-setup/SKILL.md")).toContain(".rulesync/");

    await using fresh = await installed([...FRESH_RULESYNC, "--harness", "claudecode"]);
    expect(sourcesOf(root)).toEqual(sourcesOf(fresh.project));
  });

  it("switches Codex CLI cleanly when unedited, and stages a conflict with PROCEDURE.md when a folded section in AGENTS.md was edited", async () => {
    await using clean = await installed([...HARNESS, "codexcli", "--modules", "ci"]);
    await clean.commit("codex native install");
    await cli(clean.project, TO_REPO);
    expect(has(clean.project, ".rulesync/checks/project-scope.md")).toBe(true);
    expect(has(clean.project, ".ownctx/conflicts")).toBe(false);
    expect(recorded(clean.project).answers).toMatchObject({ mode: "rulesync", channel: "repo" });

    await using edited = await installed([...HARNESS, "codexcli", "--modules", "ci"]);
    const root = edited.project;
    await edit(root, "AGENTS.md", (text) =>
      text.replace(/^(<!-- Added through \/project-learn only.*)$/mu, `$1\n${LESSON}`),
    );
    await edited.commit("a lesson inside folded AGENTS.md");
    await expect(cli(root, TO_REPO)).rejects.toMatchObject({ exitCode: 1 });
    expect(read(root, `.ownctx/conflicts/files/${CORE}`)).toContain(LESSON);
    expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).toContain(CORE);
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "repo" });
  });

  it("imports a team rule and merges edits to a mode-differing harness skill and root file into .rulesync/", async () => {
    await using project = await claudeNative();
    const root = project.project;
    await writeFile(join(root, ".claude/rules/team.md"), "# Team\n\nOur rule.\n");
    await edit(root, `.claude/${LEARN}`, (text) => `${text}\nOur step.\n`);
    const heading = "# project — working rules\n";
    await edit(root, "CLAUDE.md", (text) => text.replace(heading, `${heading}Our intro.\n`));
    await project.commit("team rule, learn step, and root intro");

    await cli(root, TO_REPO);

    expect(read(root, ".rulesync/rules/team.md")).toContain("Our rule.");
    expect(read(root, ".claude/rules/team.md")).toContain("Our rule.");

    const source = read(root, `.rulesync/${LEARN}`);
    expect(source).toContain("Our step.");
    expect(source).toContain(`.rulesync/${LESSONS}`);
    expect(source).not.toContain(`.claude/${LESSONS}`);
    expect(read(root, `.claude/${LEARN}`)).toContain("Our step.");

    expect(read(root, CORE)).toContain("Our intro.");
    expect(read(root, "CLAUDE.md")).toContain("Our intro.");
  });

  it("stages an edit overlapping the switch's own change as a conflict, exit 1, the switch written", async () => {
    await using project = await claudeNative();
    const root = project.project;
    const toolOverlay = ".claude/skills/project-setup/rulesync.md";
    await edit(root, toolOverlay, (text) => text.replace(/^.*$/mu, "# Ours"));
    await project.commit("our overlay");
    await expect(cli(root, TO_REPO)).rejects.toMatchObject({ exitCode: 1 });
    expect(read(root, `.ownctx/conflicts/files/${SETUP_RULESYNC_FILE}`)).toContain("# Ours");
    expect(read(root, ".ownctx/conflicts/PROCEDURE.md")).toContain(SETUP_RULESYNC_FILE);
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "repo" });
  });

  it("omits the setup-skill hint when switching a non-official template", async () => {
    const kit = {
      "kit/manifest.json": JSON.stringify({
        id: "house",
        version: "1.0.0",
        format: "rulesync",
        ownctx: ">=0.0.0",
        variables: { prefix: { type: "string" } },
        files: [{ source: "" }],
      }),
      "kit/files/rules/{{prefix}}-house.md":
        '---\nroot: true\ntargets: ["*"]\ndescription: "house"\n---\n# House\n',
    };
    await using project = await installed(
      [...HARNESS, "claudecode", "--trust", "--var", "prefix=demo", "--modules", "none", "./kit"],
      kit,
    );
    await project.commit("install native");
    const out = await cli(project.project, TO_REPO);
    expect(out.stdout()).toContain(
      "Mode rulesync with --rulesync-install repo. Commit .rulesync/, rulesync.jsonc, and .ownctx/record.json.",
    );
    expect(out.stdout()).not.toContain("-setup");
  });

  it("writes a template's root files back as sources, turns their features on, and imports nothing as the team's", async () => {
    const roots = {
      "kit/manifest.json": houseManifest([]),
      "kit/files/rules/{{prefix}}-house.md": HOUSE_RULE,
      "kit/files/mcp.jsonc": json(DOCS),
      "kit/files/permissions.jsonc": json(PERMS),
    };
    await using project = await sandbox({ files: roots });
    const root = project.project;
    await cli(root, [
      "install",
      ...KIT_FLAGS,
      "--mode",
      "native",
      "--harness",
      "claudecode",
      "./kit",
    ]);
    await project.commit("install in mode native");
    const out = await cli(root, [
      "mode",
      "rulesync",
      "--rulesync-install",
      "repo",
      "--yes",
      "--trust",
      "--json",
    ]);
    expect(valueOf(root, ".rulesync/mcp.jsonc")).toEqual(DOCS);
    expect(valueOf(root, ".rulesync/permissions.jsonc")).toEqual(PERMS);
    expect(valueOf(root, "rulesync.jsonc")).toHaveProperty(
      "features",
      expect.arrayContaining(["mcp", "permissions"]),
    );
    expect(filesOf(root).filter((path) => path.startsWith(".rulesync/rules/"))).toEqual([
      ".rulesync/rules/demo-house.md",
    ]);
    expect(out.document()).not.toHaveProperty("report.import");
  });

  it("switches an unlisted native template to mode rulesync via --from, updates harnesses to importTarget, and refuses off-TTY without --from", async () => {
    const orcaKit = {
      "kit/manifest.json": JSON.stringify({
        id: "orca-kit",
        version: "1.0.0",
        format: "orca",
        ownctx: ">=0.1.0",
        variables: {},
        files: [
          { source: "CLAUDE.md", path: "CLAUDE.md" },
          { source: "agents/reviewer.md", path: ".claude/agents/reviewer.md" },
        ],
      }),
      "kit/files/CLAUDE.md": "# Orca rules\n\nFollow the team checklist.\n",
      "kit/files/agents/reviewer.md":
        "---\nname: reviewer\ndescription: Reviews diffs\n---\n\nYou review a diff.\n",
    };
    await using project = await sandbox({ files: orcaKit });
    const root = project.project;
    await cli(root, ["install", "./kit", "--yes"]);
    await project.commit("install orca native");
    expect(recorded(root).answers).toMatchObject({ mode: "native", harnesses: ["orca"] });

    // Off-TTY refusal without --from names --from <target> and writes nothing.
    const before = contents(root);
    const refused = cli(root, ["mode", "rulesync", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "UNSUPPORTED_CONVERSION", exitCode: 1 });
    await expect(refused).rejects.toThrow("--from <target>");
    expect(contents(root)).toEqual(before);

    // Passing --from claudecode converts, updates harnesses to ["claudecode"], and persists importTarget.
    await cli(root, ["mode", "rulesync", "--from", "claudecode", "--yes"]);
    expect(has(root, ".rulesync/subagents/reviewer.md")).toBe(true);
    expect(recorded(root)).toMatchObject({
      format: "orca",
      importTarget: "claudecode",
      answers: { mode: "rulesync", harnesses: ["claudecode"] },
    });

    // Subsequent upgrade works without re-prompting or passing --from.
    await project.commit("switched orca to rulesync");
    await writeFile(
      join(root, "kit/files/CLAUDE.md"),
      "# Orca rules v2\n\nFollow the team checklist.\n",
    );
    await project.commit("orca kit updated");
    await cli(root, ["upgrade", "--yes"]);
    expect(read(root, "CLAUDE.md")).toContain("# Orca rules v2");
    expect(recorded(root)).toMatchObject({ importTarget: "claudecode" });
  });
});

describe("shared guard wiring", () => {
  it("review guard smoke: warns on a switch over an uncommitted change and writes anyway", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await edit(root, `.rulesync/${LEARN}`, (text) => `${text}\nOur step.\n`);
    const out = await cli(root, TO_HARNESS);
    expect(out.warnings().join("\n")).toContain("uncommitted changes");
    expect(out.warnings().join("\n")).toContain(LEARN);
    expect(out.stdout()).toContain("Mode native.");
    expect(read(root, `.claude/${LEARN}`)).toContain("Our step.");
  });

  it("missing base: lists none of the template's sources as the project's own under --dry-run", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await rm(join(root, BASE));
    await project.commit("the base deleted");
    const dry = await cli(root, ["mode", "native", "--dry-run"]);
    expect(dry.stdout()).toContain("delete rulesync.jsonc");
    expect(dry.stdout()).not.toContain("The project's own sources");
  });

  it("missing base: still refuses a deleted root rule", async () => {
    await using project = await claudeRulesync();
    const root = project.project;
    await rm(join(root, BASE));
    await rm(join(root, CORE));
    const outcome = await refusal(root, TO_HARNESS, CORE);
    expect(outcome).toMatchObject(REFUSED);
    expect(outcome.message).toContain("root rule");
  });

  it("template pin smoke: renders the switch from the recorded tree of a local template edited since, keeping the pin", async () => {
    const kit = {
      "kit/manifest.json": houseManifest(
        ["global", "repo"].map((channel) => ({
          source: `rules/{{prefix}}-mode.${channel}.md`,
          path: "rules/{{prefix}}-mode.md",
          when: `ownctx.rulesync.channel == "${channel}"`,
        })),
      ),
      "kit/files/rules/{{prefix}}-house.md": HOUSE_RULE,
      "kit/files/rules/{{prefix}}-mode.global.md": overlay("global"),
      "kit/files/rules/{{prefix}}-mode.repo.md": overlay("repo"),
    };
    await using project = await sandbox({ files: kit });
    const root = project.project;
    const flags = ["--yes", "--var", "prefix=demo", "--modules", "none", ...COMMITTED];
    await cli(root, ["install", ...flags, "./kit"]);
    await writeFile(
      join(root, REPO_OVERLAY),
      read(root, REPO_OVERLAY).replace("recorded", "edited"),
    );
    await project.commit("install, then the kit edited");
    const pin = recorded(root).template;
    await cli(root, TO_REPO);
    expect(read(root, MODE_RULE)).toContain("# The repo overlay, recorded");
    expect(filesOf(root).filter((path) => path.startsWith(".rulesync/skills/"))).toEqual([]);
    expect(recorded(root).answers).toMatchObject({ mode: "rulesync", channel: "repo" });
    expect(recorded(root).template).toEqual(pin);
  });
});

describe("harness-neutral local targets (rulesync.local.jsonc) and multi-template mode switching", () => {
  it("resolves target harness from rulesync.local.jsonc on mode native, prunes rulesync.local.jsonc on --prune, refuses multi-target without --harness, and prompts on TTY", async () => {
    await using single = await installed(["--generated", "ignore", "--harness", "claudecode"]);
    const root = single.project;
    expect(has(root, "rulesync.local.jsonc")).toBe(true);
    await single.commit("install ignore mode");

    await cli(root, TO_HARNESS);
    expect(has(root, "rulesync.local.jsonc")).toBe(false);
    expect(has(root, "rulesync.jsonc")).toBe(false);
    expect(has(root, ".rulesync")).toBe(false);
    expect(has(root, "CLAUDE.md")).toBe(true);
    expect(recorded(root).answers).toMatchObject({ mode: "native", harnesses: ["claudecode"] });

    // Multi-target rulesync.local.jsonc: refuses without --harness off TTY, succeeds on TTY via select.
    await using multi = await installed([
      "--generated",
      "ignore",
      "--harness",
      "claudecode,cursor",
    ]);
    await multi.commit("install multi");
    await expect(cli(multi.project, TO_HARNESS)).rejects.toMatchObject({
      code: "SEVERAL_HARNESSES",
      exitCode: 1,
    });
    expect(has(multi.project, "rulesync.local.jsonc")).toBe(true);

    terminal(true);
    vi.mocked(select).mockResolvedValue("cursor");
    vi.mocked(confirm).mockResolvedValue(true);
    await cli(multi.project, ["mode", "native"]);
    expect(has(multi.project, "rulesync.local.jsonc")).toBe(false);
    expect(recorded(multi.project).answers).toMatchObject({
      mode: "native",
      harnesses: ["cursor"],
    });
  });

  it("writes target into rulesync.local.jsonc and omits targets from rulesync.jsonc when switching native to rulesync --generated ignore, preserving .gitignore", async () => {
    await using project = await claudeNative();
    const root = project.project;
    const trackedIgnore = "dist/\nnode_modules/\n";
    await writeFile(join(root, ".gitignore"), trackedIgnore);
    await project.commit("tracked gitignore");

    await cli(root, ["mode", "rulesync", "--generated", "ignore", "--yes"]);
    expect(read(root, ".gitignore")).toBe(trackedIgnore);
    const mainConfig = valueOf(root, "rulesync.jsonc");
    expect(mainConfig).not.toHaveProperty("targets");
    expect(valueOf(root, "rulesync.local.jsonc")).toEqual({
      targets: ["claudecode"],
      gitignoreDestination: "gitexclude",
    });
    const rawRecord = recordedIn(root, RECORD);
    expect(rawRecord).toMatchObject({ generated: "ignore" });
    expect(rawRecord.templates["fixture"]?.mode).toBe("rulesync");
    expect(recorded(root).answers.harnesses).toEqual([]);
  });

  it("keeps .rulesync/ and rulesync.jsonc on mode native --prune while another rulesync template remains, refuses mode rulesync on a gitignored template alongside committed rulesync.jsonc, and preserves native shared JSON", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "rs-a/manifest.json": JSON.stringify({
          id: "rs-a",
          version: "1.0.0",
          format: "rulesync",
          files: [{ source: "rules/a.md" }],
        }),
        "rs-a/files/rules/a.md":
          '---\nroot: true\ntargets: ["*"]\ndescription: "A"\n---\n\n# Rule A\n',
        "rs-b/manifest.json": JSON.stringify({
          id: "rs-b",
          version: "1.0.0",
          format: "rulesync",
          files: [{ source: "skills/b-skill/SKILL.md" }],
        }),
        "rs-b/files/skills/b-skill/SKILL.md":
          '---\nname: b-skill\ndescription: "B"\ntargets: ["*"]\n---\n\n# Skill B\n',
        "personal/manifest.json": JSON.stringify({
          id: "personal",
          version: "1.0.0",
          format: "rulesync",
          files: [{ source: "skills/personal-skill/SKILL.md" }],
        }),
        "personal/files/skills/personal-skill/SKILL.md":
          '---\nname: personal-skill\ndescription: "Personal"\ntargets: ["*"]\n---\n\n# Personal\n',
        "native-mcp/manifest.json": JSON.stringify({
          id: "native-mcp",
          version: "1.0.0",
          format: "claudecode",
          files: [
            { source: "mcp.json", path: ".mcp.json", merge: { mcpServers: { "*": "keyed" } } },
          ],
        }),
        "native-mcp/files/mcp.json": json({ mcpServers: { keepNative: { command: "keep-mcp" } } }),
      },
    });
    const root = project.project;

    await cli(root, [
      "install",
      "./rs-a",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    await cli(root, [
      "install",
      "./rs-b",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    await cli(root, ["install", "./native-mcp", "--yes", "--trust"]);
    await project.commit("installed committed templates");
    await cli(root, ["install", "./personal", "--gitignored", "--harness", "claudecode", "--yes"]);

    // 1. Refuses switching gitignored template to mode rulesync while committed rulesync.jsonc exists.
    await expect(cli(root, ["mode", "rulesync", "personal", "--yes"])).rejects.toMatchObject({
      code: "GITIGNORED_COEXISTENCE_MODE",
      exitCode: 1,
    });

    // 2. Switching `rs-b` to native with `--prune` keeps `.rulesync/` & `rulesync.jsonc` because `rs-a` remains in rulesync mode.
    const switchB = await cli(root, ["mode", "native", "rs-b", "--prune", "--yes"]);
    expect(switchB.warnings().join("\n")).toContain(
      "another installed template still uses mode rulesync",
    );
    expect(has(root, ".rulesync")).toBe(true);
    expect(has(root, "rulesync.jsonc")).toBe(true);
    expect(recorded(root, "rs-b").answers.mode).toBe("native");
    expect(recorded(root, "rs-a").answers.mode).toBe("rulesync");

    // 3. Switching `rs-b` back to `rulesync` preserves `native-mcp`'s shared `.mcp.json` entry across `rulesync generate`.
    await project.commit("rs-b native");
    await cli(root, ["mode", "rulesync", "rs-b", "--yes"]);
    expect(valueOf(root, ".mcp.json")).toMatchObject({
      mcpServers: { keepNative: { command: "keep-mcp" } },
    });
  });
});
