// The project's own hooks: an entry is ownctx's only
// when the base holds it, whatever it names.
import { describe, expect, it } from "vite-plus/test";
import { mergeEntries, type Shape } from "./entries.ts";
import { readJsonc } from "./jsonc.ts";

const FILE = "hooks.json";
const SHAPE: Shape = { hooks: { "*": "items" }, "*": "keyed" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const valueOf = (text: string | null): unknown => (text === null ? null : readJsonc(text, FILE));

const OURS = { command: "node .rulesync/skills/ol-hooks/scripts/stop-check.mjs" };
// The project's own entry, named as ownctx's prefix would name it: the base does not hold it.
const LOOKALIKE = { command: "node .rulesync/skills/ol-hooks/scripts/other.mjs" };
const TEAM = { command: "echo team" };

describe("the entries of a shared file, ownctx's by membership in the base", () => {
  const base = json({ hooks: { Stop: [OURS] } });
  const project = json({ hooks: { Stop: [TEAM, OURS, LOOKALIKE] } });

  it("retracts the base's entries alone, the project's kept whatever they name", () => {
    expect(
      valueOf(mergeEntries({ file: FILE, now: project, base, next: null, shape: SHAPE })),
    ).toEqual({
      hooks: { Stop: [TEAM, LOOKALIKE] },
    });
  });

  it("retracts nothing the base does not hold", () => {
    expect(
      mergeEntries({
        file: FILE,
        now: project,
        base: json({ hooks: {} }),
        next: null,
        shape: SHAPE,
      }),
    ).toBe(project);
  });

  it("keeps a keyed entry the project edited away from the base's value", () => {
    const keyedBase = json({ hooks: {}, timeout: 10 });
    const edited = json({ hooks: { Stop: [TEAM] }, timeout: 30 });
    expect(
      mergeEntries({ file: FILE, now: edited, base: keyedBase, next: null, shape: SHAPE }),
    ).toBe(edited);
  });

  it("moves the base's entries to next's, the project's kept, and adds none it already holds", () => {
    const next = json({ hooks: { Stop: [TEAM, { command: "echo next" }] } });
    const merged = mergeEntries({ file: FILE, now: project, base, next, shape: SHAPE });
    expect(valueOf(merged)).toEqual({
      hooks: { Stop: [TEAM, LOOKALIKE, { command: "echo next" }] },
    });
    expect(mergeEntries({ file: FILE, now: merged, base: next, next, shape: SHAPE })).toBe(merged);
  });

  it("takes next whole where the project has no file", () => {
    expect(mergeEntries({ file: FILE, now: null, base, next: base, shape: SHAPE })).toBe(base);
    expect(mergeEntries({ file: FILE, now: null, base, next: null, shape: SHAPE })).toBeNull();
  });

  it("preserves shared entries owned by another installed template (protectedBases) and comments when one template drops them", () => {
    const sharedShape: Shape = {
      mcpServers: { "*": "keyed" },
      hooks: { "*": "items" },
      "*": "keyed",
    };
    const sharedHook = { command: "echo shared" };
    const onlyAHook = { command: "echo only-a" };
    const baseA = json({
      mcpServers: {
        sharedSrv: { command: "shared" },
        onlyA: { command: "a" },
      },
      hooks: { Stop: [sharedHook, onlyAHook] },
    });
    const baseB = json({
      mcpServers: {
        sharedSrv: { command: "shared" },
        onlyB: { command: "b" },
      },
      hooks: { Stop: [sharedHook] },
    });
    const onDiskWithComments = [
      "{",
      "  // team config comment",
      '  "mcpServers": {',
      '    "userSrv": { "command": "user" },',
      '    "sharedSrv": { "command": "shared" },',
      '    "onlyA": { "command": "a" },',
      '    "onlyB": { "command": "b" }',
      "  },",
      '  "hooks": {',
      '    "Stop": [',
      '      { "command": "echo user" },',
      '      { "command": "echo shared" },',
      '      { "command": "echo only-a" }',
      "    ]",
      "  }",
      "}",
      "",
    ].join("\n");

    const afterRemovingA = mergeEntries({
      file: FILE,
      now: onDiskWithComments,
      base: baseA,
      next: null,
      shape: sharedShape,
      protectedBases: [baseB],
    });
    expect(afterRemovingA).toContain("// team config comment");
    expect(valueOf(afterRemovingA)).toEqual({
      mcpServers: {
        userSrv: { command: "user" },
        sharedSrv: { command: "shared" },
        onlyB: { command: "b" },
      },
      hooks: {
        Stop: [{ command: "echo user" }, sharedHook],
      },
    });
  });
});
