// What the project already holds for a template's variables: for each variable that declares where to
// look (its manifest's `detect`), the first of its usual paths that exists, else a folder whose name
// matches its `names`, without case, under the parents the detection knows.
import type { Variable } from "../../core/schemas/manifest-schema.ts";
import { PARENTS } from "./detect-lists.ts";
import { list } from "./detect-read.ts";

async function firstPlace(root: string, places: readonly string[]): Promise<string | undefined> {
  const found = await Promise.all(
    places.map(async (path) => {
      const at = path.lastIndexOf("/");
      const entries = await list(root, at < 0 ? "" : path.slice(0, at));
      return entries.some((entry) => entry.dir && entry.name === path.slice(at + 1))
        ? path
        : undefined;
    }),
  );
  return found.find((path) => path !== undefined);
}

async function firstLoose(root: string, loose: Readonly<RegExp>): Promise<string | undefined> {
  const found = await Promise.all(
    PARENTS.map(async (parent) =>
      (await list(root, parent))
        .filter((entry) => entry.dir && loose.test(entry.name))
        .map((entry) => entry.path),
    ),
  );
  return found.flat()[0];
}

/** The folder found in `root` for each of `variables` that declares `detect`, by the variable's name. */
export async function foldersOf(
  root: string,
  variables: readonly (readonly [string, Variable])[],
): Promise<Record<string, string>> {
  const found = await Promise.all(
    variables.map(async ([name, variable]): Promise<readonly [string, string][]> => {
      const detect = variable.type === "folder" ? variable.detect : undefined;
      if (detect === undefined) return [];
      const { paths, names } = detect;
      const place =
        (await firstPlace(root, paths)) ??
        (names === undefined ? undefined : await firstLoose(root, new RegExp(names, "iu")));
      return place === undefined ? [] : [[name, place]];
    }),
  );
  return Object.fromEntries(found.flat());
}
