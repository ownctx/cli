// The repository's files the generated docs read, by path from its root.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_ROOT } from "../src/core/package-root.ts";
import { lf } from "../src/core/text.ts";

export function readOrUndefined(path: string): string | undefined {
  try {
    return lf(readFileSync(join(PACKAGE_ROOT, path), "utf8"));
  } catch {
    return undefined;
  }
}
