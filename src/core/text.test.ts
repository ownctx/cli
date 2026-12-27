// Shared text and path normalization helpers.
import { describe, expect, it } from "vite-plus/test";
import { formatSection, forwardSlashes, lf, listed } from "./text.ts";

describe("lf", () => {
  it("normalizes CRLF line endings to LF while preserving LF text", () => {
    expect(lf("a\r\nb\r\nc\n")).toBe("a\nb\nc\n");
    expect(lf("already\nunix\n")).toBe("already\nunix\n");
  });
});

describe("forwardSlashes", () => {
  it("replaces backslashes with forward slashes across a path", () => {
    expect(forwardSlashes(".rulesync\\skills\\review\\SKILL.md")).toBe(
      ".rulesync/skills/review/SKILL.md",
    );
    expect(forwardSlashes(".rulesync/rules/a.md")).toBe(".rulesync/rules/a.md");
  });
});

describe("listed", () => {
  it("formats zero, one, two, and three or more items with a serial comma", () => {
    expect(listed([])).toBe("");
    expect(listed(["a"])).toBe("a");
    expect(listed(["a", "b"])).toBe("a and b");
    expect(listed(["a", "b", "c"])).toBe("a, b, and c");
    expect(listed(["a", "b", "c", "d"])).toBe("a, b, c, and d");
  });
});

describe("formatSection", () => {
  it("omits empty sections and indents title and lines otherwise", () => {
    expect(formatSection("Items:", [])).toEqual([]);
    expect(formatSection("Items:", ["one", "two"])).toEqual(["  Items:", "    one", "    two"]);
  });
});
