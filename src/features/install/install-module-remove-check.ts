// Guards `module remove` plans against deleting user files inside removed skill folders (which
// rulesync refuses without `SKILL.md`) or project-edited module files unless `--force` is passed.
import { filesUnder } from "../../core/files.ts";
import { CliError } from "../../core/output.ts";
import { lf } from "../../core/text.ts";
import { onDisk } from "../../core/tree.ts";
import type { InstallRunContext } from "./install-types.ts";

type CheckPlan = NonNullable<InstallRunContext["checkPlan"]>;
type Sides = Parameters<CheckPlan>[2];

const SKILL = /^(.*\/skills\/[^/]+)\/SKILL\.md$/u;

// The files neither base nor next holds in the folder of each skill whose SKILL.md next drops: the project's.
function strays(root: string, sides: Sides): string[] {
  const folders = [...sides.base.keys()].flatMap((path) => {
    const folder = SKILL.exec(path)?.[1];
    return folder === undefined || sides.next.has(path) ? [] : [folder];
  });
  return folders.flatMap((folder) =>
    filesUnder(root, folder)
      .map((rel) => `${folder}/${rel}`)
      .filter((path) => !sides.base.has(path) && !sides.next.has(path)),
  );
}

// Whether the project's file at `path` differs from what ownctx wrote there (`base`).
const isEdited = (root: string, path: string, base: string | undefined): boolean =>
  base === undefined || lf(onDisk(root, path)?.toString("utf8") ?? "") !== base;

/**
 * remove's check of `module`'s plan in `root`; `force` deletes edited and stray files with a warning
 * instead of refusing.
 */
export const checkRemoved =
  (root: string, module: string, force: boolean, onWarn?: (message: string) => void): CheckPlan =>
  (plan, tree, sides) => {
    const strayFiles = strays(root, sides);
    if (strayFiles.length > 0) {
      if (!force)
        throw new CliError(
          "EDITED_FILES",
          `${module}'s skill folders hold ${strayFiles.join(", ")}, which ownctx did not write; move or delete ${strayFiles.length > 1 ? "them" : "it"} by hand, or run ownctx module remove ${module} --force to delete ${strayFiles.length > 1 ? "them" : "it"}; nothing was removed`,
        );
      onWarn?.(
        `Warning: deleting ${strayFiles.join(", ")} in ${module}'s skill folders because --force was passed.`,
      );
      for (const path of strayFiles) tree.delete(path);
      plan.removed.push(...strayFiles);
    }
    const edited = plan.kept.filter((path) => isEdited(root, path, sides.base.get(path)));
    if (edited.length > 0 && !force)
      throw new CliError(
        "EDITED_FILES",
        `${module}'s files ${edited.join(", ")} were edited since ownctx wrote them; restore them, or run ownctx module remove ${module} --force to delete them; nothing was removed`,
      );
    for (const path of plan.kept) tree.delete(path);
    plan.removed.push(...plan.kept.splice(0));
  };
