// Conversion import target resolution for native harness-format templates: known Rulesync targets
// convert directly, while unlisted native formats use `--from`, persisted `importTarget`, an
// interactive prompt on a terminal, or refuse cleanly off a terminal.
import { afterEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { select, text } from "../../core/prompts.ts";
import { resolveImportTarget } from "./rulesync-import-target.ts";

vi.mock(import("../../core/prompts.ts"));

function stubTty(on: boolean): void {
  for (const stream of [process.stdin, process.stdout, process.stderr]) {
    const before = Object.getOwnPropertyDescriptor(stream, "isTTY");
    Object.defineProperty(stream, "isTTY", { value: on, configurable: true, writable: true });
    onTestFinished(() => {
      if (before === undefined) Reflect.deleteProperty(stream, "isTTY");
      else Object.defineProperty(stream, "isTTY", before);
    });
  }
}

describe("resolveImportTarget", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns undefined when no conversion takes place", async () => {
    expect(
      await resolveImportTarget({
        format: "rulesync",
        answers: { mode: "rulesync", harnesses: ["claudecode"] },
      }),
    ).toBeUndefined();
    expect(
      await resolveImportTarget({
        format: "orca",
        answers: { mode: "native", harnesses: ["orca"] },
      }),
    ).toBeUndefined();
  });

  it("uses manifest.format directly when converting a known Rulesync target", async () => {
    expect(
      await resolveImportTarget({
        format: "claudecode",
        answers: { mode: "rulesync", harnesses: ["claudecode"] },
      }),
    ).toBe("claudecode");
    expect(
      await resolveImportTarget({
        format: "claudecode",
        answers: { mode: "native", harnesses: ["codexcli"] },
      }),
    ).toBe("claudecode");
  });

  it("uses --from or persisted importTarget for unlisted native formats (--from taking precedence)", async () => {
    expect(
      await resolveImportTarget({
        format: "orca",
        answers: { mode: "rulesync", harnesses: ["claudecode"] },
        from: "claudecode",
      }),
    ).toBe("claudecode");
    expect(
      await resolveImportTarget({
        format: "orca",
        answers: { mode: "rulesync", harnesses: ["cursor"] },
        recorded: "cursor",
      }),
    ).toBe("cursor");
    expect(
      await resolveImportTarget({
        format: "orca",
        answers: { mode: "native", harnesses: ["codexcli"] },
        from: "claudecode",
        recorded: "cursor",
      }),
    ).toBe("claudecode");
  });

  it("prompts interactively via select for unlisted native formats on a TTY", async () => {
    stubTty(true);
    vi.mocked(select).mockResolvedValueOnce("codexcli");
    expect(
      await resolveImportTarget({
        format: "orca",
        answers: { mode: "rulesync", harnesses: ["codexcli"] },
        flags: {},
      }),
    ).toBe("codexcli");
  });

  it("prompts for a custom target ID when Other is chosen, validating lowercase syntax", async () => {
    stubTty(true);
    vi.mocked(select).mockResolvedValueOnce("__other__");
    vi.mocked(text).mockImplementationOnce(async (_message, _initial, check) => {
      expect(check("Bad_Name")).toBeDefined();
      expect(check("rulesync:windsurf")).toBeDefined();
      expect(check("windsurf")).toBeUndefined();
      return "windsurf";
    });
    expect(
      await resolveImportTarget({
        format: "orca",
        answers: { mode: "rulesync", harnesses: ["windsurf"] },
        flags: {},
      }),
    ).toBe("windsurf");
  });

  it("refuses cleanly off a TTY when an unlisted native format has neither --from nor recorded importTarget", async () => {
    stubTty(false);
    const resolving = resolveImportTarget({
      format: "orca",
      answers: { mode: "rulesync", harnesses: ["claudecode"] },
      flags: { yes: true },
    });
    await expect(resolving).rejects.toMatchObject({ code: "UNSUPPORTED_CONVERSION" });
    await expect(resolving).rejects.toThrow(/orca.*--from <target>/u);
  });
});
