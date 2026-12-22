// `ownctx reconfigure [template]` in process through the CLI's parser: re-prompting pre-filled
// template answers on a TTY, picking among 2+ installed templates, reconciling via stored-base
// 3-way merge, and refusing off-TTY / `--no-input` / uninitialized directories.
import { describe, expect, it, vi } from "vite-plus/test";
import { cli, terminal } from "../../test/helpers/in-process.ts";
import { read } from "../../test/helpers/project.ts";
import { RECORD, v3RecordedIn } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { confirm, multiselect, select, text } from "../core/prompts.ts";

vi.mock(import("../core/prompts.ts"));

const PACKS = {
  "alpha/manifest.json": JSON.stringify({
    id: "alpha",
    version: "1.0.0",
    format: "claudecode",
    modules: { extra: { description: "extra rule" } },
    variables: { team: { type: "string", default: "core", question: "Team name" } },
    files: [{ source: "CLAUDE.md" }, { source: ".claude/rules/extra.md", module: "extra" }],
  }),
  "alpha/files/CLAUDE.md": "# Team: {{ team }}\n",
  "alpha/files/.claude/rules/extra.md": "# Extra for {{ team }}\n",
  "beta/manifest.json": JSON.stringify({
    id: "beta",
    version: "1.0.0",
    format: "cursor",
    variables: { tag: { type: "string", default: "v1", question: "Tag" } },
    files: [{ source: ".cursor/rules/beta.mdc" }],
  }),
  "beta/files/.cursor/rules/beta.mdc": "# Beta {{ tag }}\n",
};

describe("ownctx reconfigure", () => {
  it("refuses off-TTY, under --no-input, or when no templates are installed", async () => {
    await using project = await sandbox({ files: PACKS });
    terminal(false);
    await expect(cli(project.project, ["reconfigure"])).rejects.toMatchObject({
      code: "RECONFIGURE_NEEDS_TTY",
      exitCode: 2,
    });

    terminal(true);
    await expect(cli(project.project, ["reconfigure", "--no-input"])).rejects.toMatchObject({
      code: "RECONFIGURE_NEEDS_TTY",
      exitCode: 2,
    });

    await expect(cli(project.project, ["reconfigure"])).rejects.toMatchObject({
      code: "NO_RECORD",
      exitCode: 1,
    });
  });

  it("re-prompts pre-filled answers on a TTY, picks template when 2+ are installed, and reconciles", async () => {
    await using project = await sandbox({ files: PACKS });
    await cli(project.project, ["install", "./alpha", "--var", "team=core", "--yes"]);
    await cli(project.project, ["install", "./beta", "--var", "tag=v1", "--yes", "--trust"]);
    await project.commit("install both");

    terminal(true);
    vi.mocked(select).mockResolvedValueOnce("alpha");
    vi.mocked(multiselect).mockResolvedValueOnce(["extra"]);
    vi.mocked(text).mockResolvedValueOnce("platform");
    vi.mocked(confirm).mockResolvedValueOnce(true);

    const out = await cli(project.project, ["reconfigure"]);
    expect(out.exitCode()).toBe(0);
    expect(read(project.project, "CLAUDE.md")).toBe("# Team: platform\n");
    expect(read(project.project, ".claude/rules/extra.md")).toBe("# Extra for platform\n");
    const rec = v3RecordedIn(project.project, RECORD);
    expect(rec.templates["alpha"]?.modules).toEqual(["extra"]);
    expect(rec.templates["alpha"]?.variables["team"]).toBe("platform");
    // Unselected template beta stays untouched.
    expect(read(project.project, ".cursor/rules/beta.mdc")).toBe("# Beta v1\n");
  });
});
