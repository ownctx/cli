// The older template of the upgrade tests: `FIXTURE_TEMPLATE` copied and edited, each edit setting
// up one case of the upgrade from it to this version, and a template's render made in process.
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { render, type RenderedFile } from "../../src/features/template-render/template-render.ts";
import type { Answers } from "../../src/core/schemas/record-schema.ts";
import { FIXTURE_TEMPLATE } from "./fixture-template.ts";

export const PREVIOUS_VERSION = "0.0.9";
const SKILLS = ".rulesync/skills";
/** Replaced: the older version had a last line this one dropped. */
export const GRILL = `${SKILLS}/project-grill/SKILL.md`;
/** Merged and in conflict: the older version had another title. */
export const WRITING = `${SKILLS}/project-learn/writing.md`;
export const ARCHIVE = `${SKILLS}/project-ship/archive.md`;
export const TEMPLATES = `${SKILLS}/project-plan/templates.md`;
/** Added by this version: the older one did not render it. */
export const BRIEFS = `${SKILLS}/project-build/briefs.md`;
/** Dropped by this version: a skill file and a subagent. */
export const OLD_NOTES = `${SKILLS}/project-plan/old-notes.md`;
export const LEGACY = ".rulesync/subagents/project-legacy.md";

export const firstLine = (text: string): string => text.split(/\r?\n/u)[0] ?? "";
export const withFirst = (text: string, line: string): string => text.replace(/^[^\r\n]*/u, line);

/** Copies this version's template into `template`, then makes it the previous version's. */
export async function createPreviousTemplate(template: string): Promise<void> {
  await cp(FIXTURE_TEMPLATE, template, { recursive: true });
  const change = async (path: string, to: (text: string) => string): Promise<void> => {
    const file = join(template, path);
    await writeFile(file, to(await readFile(file, "utf8")));
  };
  await change("files/skills/{{prefix}}-grill/SKILL.md", (text) => `${text}\nOld grill tail.\n`);
  await change("files/skills/{{prefix}}-learn/writing.md", (text) =>
    withFirst(text, "# Old writing"),
  );
  await change("files/skills/{{prefix}}-ship/archive.md", (text) =>
    withFirst(text, "# Old archive"),
  );
  await change(
    "files/skills/{{prefix}}-plan/templates.md",
    (text) => `${text}\nOld templates tail.\n`,
  );
  await rm(join(template, "files/skills/{{prefix}}-build/briefs.md"));
  const explorer = await readFile(join(template, "files/subagents/{{prefix}}-explorer.md"), "utf8");
  await writeFile(
    join(template, "files/subagents/{{prefix}}-legacy.md"),
    explorer.replaceAll("explorer", "legacy"),
  );
  await writeFile(join(template, "files/skills/{{prefix}}-plan/old-notes.md"), "# Old notes\n");
}

/** The template in `templateDir`, this version's by default, rendered for `answers`. */
export const rendered = (answers: Answers, templateDir = FIXTURE_TEMPLATE): RenderedFile[] =>
  render({ answers, templateDir });
