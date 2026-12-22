import { readFileSync } from "node:fs";
import type { JsonObject } from "jsonc-morph";
import { describe, expect, it } from "vite-plus/test";
import { editJsonc, readJsonc } from "./jsonc.ts";

const fixture = (name: string): string =>
  readFileSync(new URL(`../../test/fixtures/jsonc/${name}`, import.meta.url), "utf8");

const sample = fixture("sample.jsonc");

const crlf = (text: string): string => text.replaceAll("\n", "\r\n");

const BOM = String.fromCodePoint(0xfe_ff);

type Edit = (root: JsonObject) => void;

const addKey: Edit = (root) => {
  root.append("delete", false);
};

const addHookGroup: Edit = (root) => {
  root.append("hooks", {
    postToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "npm run gate" }] }],
  });
};

const edits: Readonly<Record<string, Edit>> = {
  setArray: (root) => {
    root.getOrThrow("targets").setValue(["claudecode", "codexcli", "antigravity"]);
  },
  appendFeature: (root) => {
    root.getIfArrayOrThrow("features").append("hooks");
  },
  removeFeature: (root) => {
    root
      .getIfArrayOrThrow("features")
      .elements()
      .find((item) => item.asString() === "skills")
      ?.remove();
  },
  setNested: (root) => {
    root.getIfObjectOrThrow("gitignoreDestination").append("codexcli", "gitexclude");
  },
  addKey,
  removeKey: (root) => {
    root.getOrThrow("baseDirs").remove();
  },
  addHookGroup,
};

describe("editJsonc", () => {
  for (const [name, edit] of Object.entries(edits))
    it(`${name} gives ${name}.expected.jsonc byte for byte`, () => {
      expect(editJsonc(sample, "rulesync.jsonc", edit)).toBe(fixture(`${name}.expected.jsonc`));
    });

  it("addHookGroup keeps CRLF and writes inserted lines with it", () => {
    expect(editJsonc(crlf(sample), "rulesync.jsonc", addHookGroup)).toBe(
      crlf(fixture("addHookGroup.expected.jsonc")),
    );
  });

  it("keeps a leading BOM", () => {
    expect(editJsonc(`${BOM}${sample}`, "rulesync.jsonc", addKey)).toBe(
      `${BOM}${fixture("addKey.expected.jsonc")}`,
    );
  });
});

describe("editJsonc on a file it cannot edit", () => {
  it("names the file when the text is not JSONC", () => {
    expect(() => editJsonc('{ "a": ', "rulesync.jsonc", addKey)).toThrow(/^rulesync\.jsonc: /u);
  });

  it("names the file when the root is not an object", () => {
    expect(() => editJsonc("[1]", "rulesync.jsonc", addKey)).toThrow(/^rulesync\.jsonc: /u);
  });
});

describe("readJsonc", () => {
  it("names the file when the text is not JSONC", () => {
    expect(() => readJsonc('{ "a": ', "rulesync.jsonc")).toThrow(/^rulesync\.jsonc: /u);
  });
});
