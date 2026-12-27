// The projects the command-level upgrade tests start from: the files of a project a previous template
// version installed, its base stored (./upgrade-project.ts), made once per file, then a sandbox per
// test holding them.
import { beforeAll } from "vite-plus/test";
import { sandbox } from "./sandbox.ts";
import { type Files, type Scratch, scratch } from "./scratch.ts";
import { installedBy } from "./upgrade-project.ts";
import { createPreviousTemplate } from "./upgrade-renders.ts";

// A hook's own timeout: an install that runs rulesync, then a generate.
const SETUP_TIMEOUT = 180_000;

/**
 * Makes the files of a project the previous version installed in `beforeAll`; each call of the
 * function returned gives a new sandbox holding them, committed unless `git` is false.
 */
export function previousVersionProjects(): (git?: boolean) => Promise<Scratch> {
  let files: Files | undefined;
  beforeAll(async () => {
    await using previous = await scratch({ git: false });
    const template = previous.fs.getPath("template");
    await createPreviousTemplate(template);
    files = await installedBy(template, ["--harness", "claudecode"]);
  }, SETUP_TIMEOUT);
  return (git = true) => {
    if (files === undefined) throw new Error("previousVersionProjects: its beforeAll did not run");
    return sandbox({ files, git });
  };
}
