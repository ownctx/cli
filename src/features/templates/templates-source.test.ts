// Concrete template source specifiers (`parseSource`, `catalogEntrySource`) and dynamic official
// shorthand helpers (`parseOfficialShorthand`, `isBareTemplateId`).
import { describe, expect, it } from "vite-plus/test";
import {
  catalogEntrySource,
  isBareTemplateId,
  parseOfficialShorthand,
  parseSource,
} from "./templates-source.ts";

describe("parseSource", () => {
  it.each([
    ["npm:@acme/kit", { kind: "npm", package: "@acme/kit", range: "latest" }],
    ["npm:kit@^2.1", { kind: "npm", package: "kit", range: "^2.1" }],
    [
      "gh:acme/templates/kits/web#v2",
      {
        kind: "git",
        location: "gh:acme/templates/kits/web",
        url: "https://github.com/acme/templates.git",
        path: "kits/web",
        ref: "v2",
      },
    ],
    [
      "gh:acme/kit",
      { kind: "git", location: "gh:acme/kit", url: "https://github.com/acme/kit.git", path: "" },
    ],
    [
      "git@example.com:acme/kit.git#main",
      {
        kind: "git",
        location: "git@example.com:acme/kit.git",
        url: "git@example.com:acme/kit.git",
        path: "",
        ref: "main",
      },
    ],
    ["./kits/web", { kind: "local", path: "./kits/web" }],
    ["../kit", { kind: "local", path: "../kit" }],
    [".", { kind: "local", path: "." }],
  ])("reads %s", (given, expected) => {
    expect(parseSource(given)).toEqual(expected);
  });
});

describe("parseSource refusals", () => {
  it("refuses bundled:<id>, ownctx/<id>, and malformed specifiers as UNUSABLE_SOURCE", () => {
    for (const given of [
      "bundled:",
      "bundled:spec-driven",
      "bundled:template-author",
      "ownctx/spec-driven",
      "npm:",
      "npm:Not A Name",
      "gh:acme",
      "Kit Name",
    ])
      expect(() => parseSource(given)).toThrow(
        expect.objectContaining({ code: "UNUSABLE_SOURCE" }),
      );
  });
});

describe("parseSource flexible specifiers and git refs", () => {
  it.each([
    ["npm:kit@~1.2 || ^2", { kind: "npm", package: "kit", range: "~1.2 || ^2" }],
    ["npm:kit@next", { kind: "npm", package: "kit", range: "next" }],
    [
      "npm:kit@1.0.0-beta.1+build.2",
      { kind: "npm", package: "kit", range: "1.0.0-beta.1+build.2" },
    ],
    ["@acme/kit@>=1.0.0 <2.0.0", { kind: "npm", package: "@acme/kit", range: ">=1.0.0 <2.0.0" }],
    [
      "gh:acme/kit#-release",
      {
        kind: "git",
        location: "gh:acme/kit",
        url: "https://github.com/acme/kit.git",
        path: "",
        ref: "-release",
      },
    ],
    [
      "https://example.com/kit.git#-v1",
      {
        kind: "git",
        location: "https://example.com/kit.git",
        url: "https://example.com/kit.git",
        path: "",
        ref: "-v1",
      },
    ],
  ])("accepts %s", (given, expected) => {
    expect(parseSource(given)).toEqual(expected);
  });

  it.each([
    ["gh:acme/kit/../../etc#main", /a path segment \., \.\., or empty/u],
    ["gh:acme/kit/./files#main", /a path segment \., \.\., or empty/u],
    ["gh:acme/kit/a//b#main", /a path segment \., \.\., or empty/u],
    ["@ownctx/spoof@file:.", /invalid npm version range or tag/u],
    ["@ownctx/spoof@npm:evil@1.0.0", /invalid npm version range or tag/u],
    ["@ownctx/spoof@https://evil.com/x.tgz", /invalid npm version range or tag/u],
    ["@ownctx/spoof@github:evil/repo", /invalid npm version range or tag/u],
    ["npm:@ownctx/spoof@file:.", /invalid npm version range or tag/u],
    ["@acme/kit@file:../local", /invalid npm version range or tag/u],
    ["kit@evil/repo", /invalid npm version range or tag/u],
  ])("refuses %s", (given, reason) => {
    expect(() => parseSource(given)).toThrow(expect.objectContaining({ code: "UNUSABLE_SOURCE" }));
    expect(() => parseSource(given)).toThrow(reason);
  });
});

describe("parseSource npm names", () => {
  it.each([
    ["@acme/kit", { kind: "npm", package: "@acme/kit", range: "latest" }],
    ["@acme/kit@^2", { kind: "npm", package: "@acme/kit", range: "^2" }],
    ["kit", { kind: "npm", package: "kit", range: "latest" }],
    ["kit@^2", { kind: "npm", package: "kit", range: "^2" }],
  ])("reads %s as npm", (given, expected) => {
    expect(parseSource(given)).toEqual(expected);
    expect(parseSource(`npm:${expected.package}@${expected.range}`)).toEqual(expected);
  });
});

describe("parseOfficialShorthand and isBareTemplateId", () => {
  it("extracts valid ownctx/<id> shorthands and rejects malformed forms", () => {
    expect(parseOfficialShorthand("ownctx/spec-driven")).toBe("spec-driven");
    expect(parseOfficialShorthand("ownctx/template-author")).toBe("template-author");
    expect(parseOfficialShorthand("ownctx/")).toBeNull();
    expect(parseOfficialShorthand("ownctx/BadId")).toBeNull();
    expect(parseOfficialShorthand("ownctx/a/b")).toBeNull();
    expect(parseOfficialShorthand("ownctx-evil/spec-driven")).toBeNull();
    expect(parseOfficialShorthand("spec-driven")).toBeNull();
  });

  it("identifies bare lowercase template ids without matching qualified specifiers", () => {
    expect(isBareTemplateId("spec-driven")).toBe(true);
    expect(isBareTemplateId("kit2")).toBe(true);
    expect(isBareTemplateId("ownctx/spec-driven")).toBe(false);
    expect(isBareTemplateId("npm:spec-driven")).toBe(false);
    expect(isBareTemplateId("kit@1.0.0")).toBe(false);
    expect(isBareTemplateId("@acme/kit")).toBe(false);
    expect(isBareTemplateId("./kit")).toBe(false);
  });
});

describe("catalogEntrySource", () => {
  it.each([
    "@acme/kit",
    "npm:@acme/kit",
    "npm:kit",
    "kit",
    "gh:ownctx/catalog/official/rulesync/spec-driven",
    "gh:acme/kits/web#main",
    "gh:acme/kits/web#-release",
    "https://example.com/kit.git",
  ])("accepts %s", (given) => {
    expect(catalogEntrySource(given)).toEqual(parseSource(given));
  });

  it.each([
    ["@acme/kit@1.2.0", "carries a version: a catalog entry names its npm package alone"],
    ["npm:@acme/kit@latest", "carries a version: a catalog entry names its npm package alone"],
    ["kit@1.0.0", "carries a version: a catalog entry names its npm package alone"],
    ["./kit", "is no catalog entry's source: an npm package or a git repository"],
    ["bundled:template-author", "is no source ownctx reads"],
    ["ownctx/spec-driven", "is no source ownctx reads"],
  ])("refuses %s", (given, reason) => {
    expect(() => catalogEntrySource(given)).toThrow(
      expect.objectContaining({ code: "UNUSABLE_SOURCE" }),
    );
    expect(() => catalogEntrySource(given)).toThrow(reason);
  });
});
