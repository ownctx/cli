// Identifies rulesync's root rule (`root: true` in its front matter).
import { parse as parseYaml } from "yaml";
import { splitFrontMatter, YAML_READ } from "../../core/front-matter.ts";
import { isJsonRecord } from "../../core/jsonc.ts";
import { lf } from "../../core/text.ts";

/**
 * A rule whose first front matter says `root: true`; an example further down the body does not count.
 */
export function isRootRule(text: string): boolean {
  const split = splitFrontMatter(lf(text));
  if (split === null) return false;
  try {
    const front: unknown = parseYaml(split.yaml, YAML_READ);
    return isJsonRecord(front) && front["root"] === true;
  } catch {
    return false;
  }
}
