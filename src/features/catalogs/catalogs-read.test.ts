// Catalog layout: a catalog's checkout holds `catalog.json`
// and `templates/<namespace>/<format>/<id>.json` entries; a file that does not match is noted, naming it and
// the reason, and the others are listed. The fetch and the cache are in ./catalogs.test.ts.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { readCatalogFolder } from "./catalogs-read.ts";

const CATALOG = JSON.stringify({
  name: "Acme",
  description: "Acme's templates",
  categories: ["testing", "web"],
});
const entry = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ source: "@acme/kit", description: "a kit", categories: ["web"], ...fields });

const VALID = {
  "catalog.json": CATALOG,
  "README.md": "# Acme\n",
  "templates/acme/rulesync/kit.json": entry({ tags: ["rails"], license: "MIT" }),
  "templates/acme/claudecode/kit.json": entry({
    source: "gh:acme/kits/claude#main",
    categories: ["testing", "web"],
  }),
  "templates/acme/orca/kit.json": entry({
    source: "gh:acme/kits/orca#main",
    categories: ["web"],
  }),
};

// What a catalog holding `files` beside the valid entries skips: each file, then each reason.
async function skippedWith(files: Readonly<Record<string, string>>) {
  await using dir = await createFixture({ ...VALID, ...files });
  const { skipped } = readCatalogFolder(dir.path);
  return { files: skipped.map(({ file }) => file), reasons: skipped.map(({ reason }) => reason) };
}

describe("readCatalogFolder's entries", () => {
  it("lists each valid entry by namespace and id, with its format and fields", async () => {
    await using dir = await createFixture(VALID);
    const read = readCatalogFolder(dir.path);
    expect(read.name).toBe("Acme");
    expect(read.skipped).toEqual([]);
    const shared = { name: "acme/kit", namespace: "acme", id: "kit", description: "a kit" };
    expect(read.entries).toEqual([
      {
        ...shared,
        format: "claudecode",
        scope: "project",
        source: "gh:acme/kits/claude#main",
        categories: ["testing", "web"],
        tags: [],
      },
      {
        ...shared,
        format: "orca",
        scope: "project",
        source: "gh:acme/kits/orca#main",
        categories: ["web"],
        tags: [],
      },
      {
        ...shared,
        format: "rulesync",
        scope: "project",
        source: "@acme/kit",
        categories: ["web"],
        tags: ["rails"],
        license: "MIT",
      },
    ]);
  });
});

describe("readCatalogFolder's skipped paths", () => {
  // No folder name differs from another by case alone: Windows and macOS fold `Beta` and `beta` into one.
  it("notes a file or folder off the layout, naming it and the reason", async () => {
    const { files, reasons } = await skippedWith({
      "templates/Gamma/rulesync/kit.json": entry({}),
      "templates/beta/Bad_Format/kit.json": entry({}),
      "templates/beta/rulesync/Bad_Id.json": entry({}),
      "templates/beta/rulesync/notes.txt": "notes\n",
      "templates/stray.json": entry({}),
    });
    expect(files).toEqual([
      "templates/Gamma",
      "templates/beta/Bad_Format",
      "templates/beta/rulesync/Bad_Id.json",
      "templates/beta/rulesync/notes.txt",
      "templates/stray.json",
    ]);
    expect(reasons).toEqual([
      "Gamma is no namespace: expected lowercase letters, digits, and hyphens",
      "Bad_Format is no format: expected rulesync or a lowercase harness id",
      "Bad_Id is no template id: expected lowercase letters, digits, and hyphens",
      "expected a <id>.json entry",
      "expected templates/<namespace>/<format>/<id>.json",
    ]);
  });
});

describe("readCatalogFolder's skipped entries", () => {
  it("notes an entry whose fields do not match, naming it and the reason", async () => {
    const { files, reasons } = await skippedWith({
      "templates/beta/rulesync/broken.json": "{",
      "templates/beta/rulesync/extra.json": entry({ version: "1.0.0" }),
      "templates/beta/rulesync/folder.json": entry({ source: "./kit" }),
      "templates/beta/rulesync/multiline.json": entry({ description: "line 1\nline 2" }),
      "templates/beta/rulesync/unknown-category.json": entry({ categories: ["nope"] }),
      "templates/beta/rulesync/versioned.json": entry({ source: "@beta/kit@1.0.0" }),
    });
    expect(files.map((file) => file.replace("templates/beta/rulesync/", ""))).toEqual([
      "broken.json",
      "extra.json",
      "folder.json",
      "multiline.json",
      "unknown-category.json",
      "versioned.json",
    ]);
    expect(reasons).toEqual([
      expect.stringMatching(/^not valid JSON/u),
      "version: unknown key",
      "source: the template source ./kit is no catalog entry's source: an npm package or a git repository",
      "description: expected one line",
      "categories: expected one of catalog.json's categories: testing, web",
      "source: the template source @beta/kit@1.0.0 carries a version: a catalog entry names its npm package alone",
    ]);
  });
});

describe("readCatalogFolder's catalog.json", () => {
  it("refuses a catalog without a valid catalog.json, naming the file", async () => {
    await using missing = await createFixture({ "templates/acme/rulesync/kit.json": entry({}) });
    expect(() => readCatalogFolder(missing.path)).toThrow(
      "catalog.json: missing, so this is no catalog repository",
    );
    await using invalid = await createFixture({
      "catalog.json": JSON.stringify({ name: "Acme", description: "", categories: [] }),
    });
    expect(() => readCatalogFolder(invalid.path)).toThrow(
      "catalog.json: categories: expected at least one category",
    );
  });
});
