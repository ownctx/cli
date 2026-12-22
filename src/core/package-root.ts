// The package's own folder, which holds `templates/` and `schemas/`: the repository when run
// from these sources, the installed package once bundled into `dist/`, whose chunks sit at another
// depth than the sources, so no fixed `../` reaches it from both.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

function folderWithManifest(start: string): string {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) return dir;
    if (dirname(dir) === dir) throw new Error(`no package.json above ${start}`);
  }
}

export const PACKAGE_ROOT = folderWithManifest(import.meta.dirname);
