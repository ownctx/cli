// The projects the command-level upgrade tests start from: the files of a project an older template's
// version initialized, its base stored (./upgrade-project.ts), made once per file, then a sandbox per
// test holding them.
import { beforeAll } from "vite-plus/test";
import { sandbox } from "./sandbox.ts";
import { type Files, type Scratch, scratch } from "./scratch.ts";
import { initializedBy } from "./upgrade-project.ts";
import { olderTemplate } from "./upgrade-renders.ts";

// A hook's own timeout: an init that runs rulesync, then a generate.
const SETUP_TIMEOUT = 180_000;

/**
 * Makes the files of a project the older version initialized in `beforeAll`; each call of the
 * function returned gives a new sandbox holding them, committed unless `git` is false.
 */
export function olderProjects(): (git?: boolean) => Promise<Scratch> {
  let files: Files | undefined;
  beforeAll(async () => {
    await using older = await scratch({ git: false });
    const template = older.fs.getPath("template");
    await olderTemplate(template);
    files = await initializedBy(template, ["--harness", "claudecode"]);
  }, SETUP_TIMEOUT);
  return (git = true) => {
    if (files === undefined) throw new Error("olderProjects: its beforeAll did not run");
    return sandbox({ files, git });
  };
}
