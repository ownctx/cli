// The folders a template's variables name, found in the project.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import { templateManifest } from "../template-render/template-render.ts";
import { foldersOf } from "./detect-folders.ts";

const variables = Object.entries(templateManifest(FIXTURE_TEMPLATE).variables);

describe("the folders of the fixture template's variables", () => {
  it("finds the ADR, specs, and change folders the project already has", async () => {
    await using project = await createFixture({
      "docs/adr/0001-x.md": "# x\n",
      "specs/a.md": "",
      "docs/changes/x.md": "",
    });
    expect(await foldersOf(project.path, variables)).toEqual({
      changesFolder: "docs/changes",
      decisionsFolder: "docs/adr",
      specsFolder: "specs",
    });
  });

  it("matches a looser name in docs/ or the root", async () => {
    await using project = await createFixture({
      "docs/Architecture Decision Records/1.md": "",
      "Specifications/a.md": "",
    });
    expect(await foldersOf(project.path, variables)).toEqual({
      decisionsFolder: "docs/Architecture Decision Records",
      specsFolder: "Specifications",
    });
  });
});

describe("the folders of any template's variables", () => {
  it("looks for each variable that declares where, and for no other", async () => {
    await using project = await createFixture({ "wiki/notes/a.md": "", "Journal/b.md": "" });
    const declared = [
      ["notesFolder", { type: "folder", detect: { paths: ["notes", "wiki/notes"] } }],
      ["journal", { type: "folder", detect: { paths: [], names: "^journal$" } }],
      ["title", { type: "string", default: "wiki" }],
    ] as const;
    expect(await foldersOf(project.path, declared)).toEqual({
      notesFolder: "wiki/notes",
      journal: "Journal",
    });
  });
});
