// Template pin re-fetch behavior: pin formatting (`pinName`) and local pins on folders inside git,
// outside git, and not yet committed.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import type { Scratch } from "../../../test/helpers/scratch.ts";
import type { ProjectRecord } from "../../core/schemas/record-schema.ts";
import { treeOf } from "./templates-local.ts";
import { fetchPinned, pinName } from "./templates-pin.ts";

describe("pinName formatting", () => {
  it("formats npm, git, and local pins with their exact version, commit, or tree", () => {
    const SHA = "a".repeat(40);
    expect(pinName({ id: "kit", version: "1.2.3", source: "npm", package: "@ownctx/kit" })).toBe(
      "npm:@ownctx/kit@1.2.3",
    );
    expect(
      pinName({
        id: "spec-driven",
        version: "0.1.0",
        source: "git",
        location: "gh:ownctx/catalog/official/rulesync/spec-driven",
        ref: "main",
        commit: SHA,
      }),
    ).toBe(`gh:ownctx/catalog/official/rulesync/spec-driven#${SHA}`);
    expect(
      pinName({
        id: "house",
        version: "2.1.0",
        source: "local",
        path: "templates/house",
        tree: SHA,
      }),
    ).toBe(`templates/house (tree ${SHA})`);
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
const RULE = "files/rules/a.md";
const TEMPLATE = { "manifest.json": MANIFEST, [RULE]: "# A\n" };
const FOLDER = "templates/house";
const under = (files: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [`${FOLDER}/${path}`, text]));

async function pinOf(
  project: Scratch,
): Promise<Extract<ProjectRecord["template"], { source: "local" }>> {
  const tree = await treeOf(`./${FOLDER}`, join(project.project, FOLDER));
  return { source: "local", path: FOLDER, tree, id: "house", version: "2.1.0" };
}

async function fetched(project: Scratch, pin: ProjectRecord["template"]) {
  const temp = join(project.fs.path, `temp-${String(Math.random()).slice(2)}`);
  await mkdir(temp);
  return fetchPinned(project.project, pin, () => Promise.resolve(temp));
}

const edit = (project: Scratch) =>
  writeFile(join(project.project, FOLDER, RULE), "# A, edited after the render\n");

describe("a local pin inside git", () => {
  it("fetches the recorded tree of a folder not yet committed, though the folder changed since", async () => {
    await using project = await sandbox({ files: { "README.md": "# Project\n" } });
    await mkdir(join(project.project, FOLDER, "files/rules"), { recursive: true });
    await writeFile(join(project.project, FOLDER, "manifest.json"), MANIFEST);
    await writeFile(join(project.project, FOLDER, RULE), "# A\n");
    const pin = await pinOf(project);
    await edit(project);
    const found = await fetched(project, pin);
    expect(found.pin).toEqual(pin);
    expect(found.manifest.id).toBe("house");
    expect(await readFile(join(found.dir, RULE), "utf8")).toBe("# A\n");
  });

  it("refuses a recorded tree that holds no valid template", async () => {
    await using project = await sandbox({ files: under({ [RULE]: "# A\n" }) });
    const pin = await pinOf(project);
    const fetching = fetched(project, pin);
    await expect(fetching).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });
    await expect(fetching).rejects.toThrow(
      `the template source ${FOLDER} (tree ${pin.tree}) holds no valid template`,
    );
  });
});

describe("a local pin whose tree git has not", () => {
  it("fetches the folder outside git while its files hash to the recorded tree", async () => {
    await using project = await sandbox({ files: under(TEMPLATE), git: false });
    const pin = await pinOf(project);
    const found = await fetched(project, pin);
    expect(found).toMatchObject({ dir: join(project.project, FOLDER), pin });
  });

  it("refuses the folder outside git once it changed since its render", async () => {
    await using project = await sandbox({ files: under(TEMPLATE), git: false });
    const pin = await pinOf(project);
    await edit(project);
    const fetching = fetched(project, pin);
    await expect(fetching).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });
    await expect(fetching).rejects.toThrow(
      `the template source ${FOLDER} (tree ${pin.tree}) has changed since its render, and git has not its recorded tree`,
    );
  });

  it("refuses a folder that is gone", async () => {
    await using project = await sandbox({ files: under(TEMPLATE), git: false });
    const pin = await pinOf(project);
    await rm(join(project.project, FOLDER), { recursive: true });
    const fetching = fetched(project, pin);
    await expect(fetching).rejects.toMatchObject({ code: "UNUSABLE_SOURCE" });
    await expect(fetching).rejects.toThrow(
      `the template source ${FOLDER} (tree ${pin.tree}) names no folder any more, and git has not its recorded tree`,
    );
  });
});
