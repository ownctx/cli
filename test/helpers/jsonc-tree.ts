// A JSONC file read back as data from a Tree by the unit and integration tests: null where the tree
// holds no such file.
import { readJsonc } from "../../src/core/jsonc.ts";
import type { Tree } from "../../src/core/tree.ts";

/** The value of the JSONC file `path` as `tree` holds it, null when it holds none. */
export const jsoncIn = (tree: Pick<Tree, "read">, path: string): unknown =>
  readJsonc(tree.read(path) ?? "null", path);
