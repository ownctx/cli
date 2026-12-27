// Local templates: `.ownctx/templates/` subfolder detection and git tree hashing of local folders,
// computed without touching the working tree or the index.
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { unitFixture } from "../../../test/helpers/unit-fixture.ts";
import { scanLocalTemplates } from "./templates-local.ts";
import { resolveTemplate } from "./templates-resolve.ts";

const MANIFEST = JSON.stringify({
  id: "house",
  version: "2.1.0",
  format: "rulesync",
  ownctx: ">=0.0.0",
  variables: { prefix: { type: "string" } },
  files: [{ source: "" }],
});
const TEMPLATE = { "manifest.json": MANIFEST, "files/rules/a.md": "# A\n" };
const under = (folder: string, files: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]));

describe("templates kept in .ownctx/templates/", () => {
  it("lists each subfolder with a valid manifest and skips the others with the reason, writing nothing", async () => {
    await using fixture = await unitFixture({
      files: {
        ...under(".ownctx/templates/house", TEMPLATE),
        ".ownctx/templates/broken/manifest.json": "{ not json",
        ".ownctx/templates/notes/README.md": "not a template\n",
      },
    });
    const before = readdirSync(fixture.project, { recursive: true });
    const detected = scanLocalTemplates(fixture.project);
    expect(detected.found).toEqual([
      { id: "house", source: "./.ownctx/templates/house", version: "2.1.0" },
    ]);
    expect(detected.skipped.map((s) => s.id)).toEqual(["broken", "notes"]);
    expect(detected.skipped[0]?.reason).toMatch(/manifest\.json/u);
    expect(detected.skipped[1]?.reason).toMatch(/no manifest\.json/u);
    expect(readdirSync(fixture.project, { recursive: true })).toEqual(before);
  });

  it("lists nothing when the folder is absent", async () => {
    await using fixture = await unitFixture();
    expect(scanLocalTemplates(fixture.project)).toEqual({ found: [], skipped: [] });
  });
});

describe("a local folder", () => {
  it("pins the folder's path and the tree hash of its uncommitted files, leaving the working tree and index alone", async () => {
    await using project = await sandbox({ files: under("templates/house", TEMPLATE) });
    // An uncommitted edit: the hash is the current files', not the last commit's.
    await project.fs.writeFile("project/templates/house/files/rules/a.md", "# A, edited\n");
    const before = (await project.git("status", "--porcelain")).stdout;
    await using resolved = await resolveTemplate(
      project.project,
      { source: "./templates/house" },
      recording(),
    );
    expect((await project.git("status", "--porcelain")).stdout).toBe(before);
    expect((await project.git("diff", "--cached", "--name-only")).stdout).toBe("");
    await project.commit("the edit");
    const committed = (await project.git("rev-parse", "HEAD:templates/house")).stdout.trim();
    expect(resolved.pin).toEqual({
      id: "house",
      version: "2.1.0",
      source: "local",
      path: "templates/house",
      tree: committed,
    });
  });

  it("hashes a folder outside any git repository", async () => {
    await using project = await sandbox({ files: TEMPLATE, git: false });
    await using resolved = await resolveTemplate(project.project, { source: "." }, recording());
    expect(resolved.pin).toMatchObject({ source: "local", path: "." });
    expect(resolved.pin).toHaveProperty("tree", expect.stringMatching(/^[0-9a-f]{40}$/u));
  });
});

describe("a local folder git ignores", () => {
  it("hashes a folder under an ignored path with its ignored files too", async () => {
    await using project = await sandbox({
      files: {
        ".gitignore": "vendor/\n",
        ...under("vendor/house", { ...TEMPLATE, ".gitignore": "files/\n" }),
      },
    });
    await using resolved = await resolveTemplate(
      project.project,
      { source: "./vendor/house" },
      recording(),
    );
    const tree = String(Reflect.get(resolved.pin, "tree"));
    const listed = (await project.git("ls-tree", "-r", "--name-only", tree)).stdout;
    expect(listed.split("\n").filter((line) => line !== "")).toEqual([
      ".gitignore",
      "files/rules/a.md",
      "manifest.json",
    ]);
  });
});
