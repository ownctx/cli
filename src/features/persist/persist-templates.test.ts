// Feature tests for `ownctx persist <committed|gitignored> [template...]`: moving records between
// local and committed files, updating `info/exclude`, removing empty record files, refusing
// partial committed-rulesync demotes/split mode, and printing manual Git hints and previews.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import {
  OWNCTX_IGNORE_MARKERS,
  readGitExclude,
  readIgnoreBlockEntries,
} from "../../core/ignore-block.ts";
import { readAllRecords } from "../../core/record.ts";
import { baseFile, RECORD_FILE, RECORD_LOCAL_FILE } from "../../core/schemas/record-schema.ts";
import { CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { installTemplate } from "../install/install-template.ts";
import { persistTemplates } from "./persist-templates.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const diffDocSchema = v.object({
  ok: v.boolean(),
  applied: v.boolean(),
  diffs: v.array(v.object({ path: v.string(), patch: v.string() })),
});

function nativeTemplate(id: string, files: Record<string, string>): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "claudecode",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
    }),
    ...Object.fromEntries(
      Object.entries(files).map(([path, content]) => [`files/${path}`, content]),
    ),
  };
}

function rulesyncTemplate(id: string, skillName: string): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "rulesync",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
    }),
    [`files/skills/${skillName}/SKILL.md`]: `---\nname: ${skillName}\ndescription: "${skillName}"\ntargets: ["*"]\n---\n# ${skillName}\n`,
  };
}

describe("persistTemplates (ownctx persist committed)", () => {
  it("promotes a single gitignored template, previews on --diff --json, strips info/exclude, deletes empty record.local.json, and prints git add without mutating Git", async () => {
    await using tpl = await createFixture(
      nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }),
    );
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      { template: tpl.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(true);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);

    // Dry-run --diff --json previews without touching disk.
    const diffOut = recording(true);
    diffOut.setCommand("persist");
    const dry = await persistTemplates({
      root: env.project,
      persistence: "committed",
      flags: { diff: true, json: true },
      out: diffOut,
    });
    expect(dry.applied).toBe(false);
    expect(dry.moved).toEqual(["alpha"]);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
    const diffDoc = v.parse(diffDocSchema, diffOut.document());
    expect(diffDoc.ok).toBe(true);
    expect(diffDoc.applied).toBe(false);
    expect(diffDoc.diffs.some((d) => d.path === RECORD_FILE)).toBe(true);
    expect(diffDoc.diffs.some((d) => d.path.includes("info/exclude"))).toBe(true);

    // Apply promotion with implicit single target.
    const out = recording();
    out.setCommand("persist");
    const result = await persistTemplates({
      root: env.project,
      persistence: "committed",
      flags: { yes: true },
      out,
    });
    expect(result.applied).toBe(true);
    expect(result.moved).toEqual(["alpha"]);
    expect(result.nextSteps[0]).toMatch(/^git add /u);
    expect(result.nextSteps[0]).toContain(RECORD_FILE);
    expect(result.nextSteps[0]).toContain("docs/alpha.md");
    expect(out.stdout()).toContain("git add ");

    // record.json now holds alpha; empty record.local.json is deleted; ownctx exclude block stripped.
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(true);
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(false);
    const records = readAllRecords(env.project, "0.1.0");
    expect(records.committed?.templates["alpha"]?.mode).toBe("native");
    expect(records.local).toBeNull();
    const exclude = await readGitExclude(env.project);
    expect(readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS)).toEqual([]);

    // Git index was NOT mutated (alpha files are now untracked, waiting for manual `git add`).
    expect((await env.git("ls-files", RECORD_FILE)).stdout.trim()).toBe("");
    const untracked = (await env.git("status", "--porcelain", "--untracked-files=all")).stdout;
    expect(untracked).toContain("docs/alpha.md");
    expect(untracked).toContain(RECORD_FILE);
  });

  it("requires explicit <template...> or --all when 2+ gitignored templates exist, and promotes one while keeping the other fenced", async () => {
    await using tplA = await createFixture(nativeTemplate("alpha", { "docs/a.md": "# A\n" }));
    await using tplB = await createFixture(nativeTemplate("beta", { "docs/b.md": "# B\n" }));
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      { template: tplA.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      { template: tplB.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    await expect(
      persistTemplates({
        root: env.project,
        persistence: "committed",
        flags: { yes: true },
        out: recording(),
      }),
    ).rejects.toMatchObject({
      code: "AMBIGUOUS_TEMPLATE",
      exitCode: 2,
      message: expect.stringMatching(/--all/u),
    });

    const res = await persistTemplates({
      root: env.project,
      persistence: "committed",
      templates: ["alpha"],
      flags: { yes: true },
      out: recording(),
    });
    expect(res.applied).toBe(true);
    expect(res.moved).toEqual(["alpha"]);

    const records = readAllRecords(env.project, "0.1.0");
    expect(Object.keys(records.committed?.templates ?? {})).toEqual(["alpha"]);
    expect(Object.keys(records.local?.templates ?? {})).toEqual(["beta"]);

    // Exclude block keeps beta and record.local.json, removes alpha.
    const exclude = await readGitExclude(env.project);
    const fenced = readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS);
    expect(fenced).toContain(RECORD_LOCAL_FILE);
    expect(fenced).toContain(baseFile("beta"));
    expect(fenced).toContain("docs/b.md");
    expect(fenced).not.toContain(baseFile("alpha"));
    expect(fenced).not.toContain("docs/a.md");
  });

  it("refuses promoting to committed when .ownctx/record.json is ignored by Git (split mode)", async () => {
    await using tpl = await createFixture(nativeTemplate("alpha", { "docs/a.md": "# A\n" }));
    await using env = await sandbox({
      files: {
        ".gitignore": ".ownctx/record.json\n",
      },
    });
    await installTemplate(
      env.project,
      { template: tpl.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    await expect(
      persistTemplates({
        root: env.project,
        persistence: "committed",
        templates: ["alpha"],
        flags: { yes: true },
        out: recording(),
      }),
    ).rejects.toMatchObject({
      code: "SPLIT_MODE",
      exitCode: 1,
    });
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
  });
});

describe("persistTemplates (ownctx persist gitignored)", () => {
  it("demotes a committed template, fences its paths in info/exclude, deletes empty record.json, and prints git rm --cached without mutating Git", async () => {
    await using tpl = await createFixture(
      nativeTemplate("gamma", { "docs/gamma.md": "# Gamma\n" }),
    );
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await env.git("add", RECORD_FILE, baseFile("gamma"), "docs/gamma.md");
    await env.git("commit", "-m", "chore: commit gamma");

    const out = recording();
    out.setCommand("persist");
    const result = await persistTemplates({
      root: env.project,
      persistence: "gitignored",
      flags: { yes: true },
      out,
    });
    expect(result.applied).toBe(true);
    expect(result.moved).toEqual(["gamma"]);
    expect(result.nextSteps[0]).toMatch(/^git rm --cached /u);
    expect(result.nextSteps[0]).toContain("docs/gamma.md");
    expect(result.nextSteps[0]).toContain(RECORD_FILE);
    expect(out.stdout()).toContain("git rm --cached ");
    expect(out.warnings().some((w) => w.includes("git clean -fdx"))).toBe(true);

    // record.local.json holds gamma; empty record.json is deleted.
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(true);
    const exclude = await readGitExclude(env.project);
    const fenced = readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS);
    expect(fenced).toEqual(
      expect.arrayContaining([RECORD_LOCAL_FILE, baseFile("gamma"), "docs/gamma.md"]),
    );

    // Git index was NOT destructively mutated (`docs/gamma.md` is STILL tracked until user runs git rm --cached).
    expect((await env.git("ls-files", "docs/gamma.md")).stdout.trim()).toBe("docs/gamma.md");
  });

  it("refuses demoting a subset of committed rulesync templates while another committed rulesync template remains, and allows demoting all together when generated: ignore", async () => {
    await using tplA = await createFixture(rulesyncTemplate("rs-a", "skill-a"));
    await using tplB = await createFixture(rulesyncTemplate("rs-b", "skill-b"));
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      {
        template: tplA.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "ignore",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      {
        template: tplB.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "ignore",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    // Partial rulesync demote is refused.
    await expect(
      persistTemplates({
        root: env.project,
        persistence: "gitignored",
        templates: ["rs-a"],
        flags: { yes: true },
        out: recording(),
      }),
    ).rejects.toMatchObject({
      code: "PARTIAL_RULESYNC_DEMOTE",
      exitCode: 1,
    });
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(false);

    // Demoting all committed rulesync templates together succeeds and coerces local channel/generated cleanly.
    const allResult = await persistTemplates({
      root: env.project,
      persistence: "gitignored",
      flags: { all: true, yes: true },
      out: recording(),
    });
    expect(allResult.applied).toBe(true);
    expect(allResult.moved).toEqual(["rs-a", "rs-b"]);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
    const records = readAllRecords(env.project, "0.1.0");
    expect(records.local?.channel).toBe("global");
    expect(records.local?.generated).toBe("ignore");
    const exclude = await readGitExclude(env.project);
    const fenced = readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS);
    expect(fenced).toContain(`/${CONFIG_FILE}`);
    expect(fenced).toContain(RECORD_LOCAL_FILE);
  }, 60_000);

  it("refuses demoting a committed rulesync template with generated: commit and refuses outside Git root", async () => {
    await using rsTpl = await createFixture(rulesyncTemplate("rs-commit", "skill-c"));
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      {
        template: rsTpl.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "commit",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    await expect(
      persistTemplates({
        root: env.project,
        persistence: "gitignored",
        templates: ["rs-commit"],
        flags: { yes: true },
        out: recording(),
      }),
    ).rejects.toMatchObject({
      code: "GITIGNORED_GENERATED_COMMIT",
      exitCode: 1,
    });

    // Subdirectory refusal on demote.
    await using natTpl = await createFixture(nativeTemplate("sub-nat", { "a.md": "# A\n" }));
    const sub = join(env.project, "sub");
    mkdirSync(sub, { recursive: true });
    await installTemplate(
      sub,
      { template: natTpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await expect(
      persistTemplates({
        root: sub,
        persistence: "gitignored",
        templates: ["sub-nat"],
        flags: { yes: true },
        out: recording(),
      }),
    ).rejects.toMatchObject({
      code: "NOT_GIT_ROOT",
      exitCode: 1,
    });
    expect(readFileSync(join(sub, RECORD_FILE), "utf8")).toContain("sub-nat");
  }, 60_000);
});
