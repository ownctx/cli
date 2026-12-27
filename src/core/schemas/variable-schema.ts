// A template variable, as its manifest declares it: its type, which its value is checked against, the
// question install asks and the default it proposes, the folders it detects, or the value it computes; and
// the floor every value passes, read in shell commands and Markdown.
import * as v from "valibot";
import { isInside } from "./file-entry-schema.ts";
import { lowerName } from "./record-schema.ts";
import type { DeepReadonly } from "./schema-validate.ts";

const description = v.optional(v.pipe(v.string(), v.description("What the variable holds.")));

const module = v.optional(
  v.pipe(
    lowerName,
    v.description(
      "The module that reads the variable: the files receive it only while that module is installed.",
    ),
  ),
);

const detect = v.optional(
  v.pipe(
    v.strictObject({
      paths: v.pipe(
        v.array(
          v.pipe(
            v.string(),
            v.check(
              (path) => !path.endsWith("/") && isInside(path),
              'expected a folder path in the target directory, "/"-separated, with no "..", ".", or empty segment',
            ),
          ),
        ),
        v.description("The target directory's folders install proposes, the first that exists."),
      ),
      names: v.optional(
        v.pipe(
          v.string(),
          v.description(
            "A regular expression, matched without case, for a folder named otherwise under docs/, doc/, or the target root, when none of the paths exists.",
          ),
        ),
      ),
    }),
    v.description(
      "Where install looks for the target directory's own value before proposing the default.",
    ),
  ),
);

/** A template variable's value, read in shell commands and Markdown: one bounded line. */
export const VALUE_FLOOR = v.pipe(
  v.string(),
  v.maxLength(200, "expected at most 200 characters"),
  v.regex(/^[^\r\n]*$/u, "expected one line"),
);

// A folder inside the project, outside Git's, rulesync's, and ownctx's own.
// Case-insensitive file systems read .GIT as .git.
const PROTECTED = new Set([".git", ".rulesync", ".ownctx"]);
const isFolder = (path: string): boolean =>
  !path.endsWith("/") && isInside(path) && !PROTECTED.has(path.split("/")[0]?.toLowerCase() ?? "");

/** The check of a value of type folder, which this CLI implements. */
export const FOLDER = v.check(
  isFolder,
  'expected a relative folder inside the project, outside .git, .rulesync, and .ownctx, with no ".." or trailing slash',
);

const computedValue = v.optional(
  v.pipe(
    v.string(),
    v.description(
      'Computes the value from the values ownctx provides (`ownctx.*`), the template\'s variables, and the computed ones above it: a Liquid template for a string, a Liquid expression evaluated to the type for a boolean or a list (`ownctx.modules contains "ci"`).',
    ),
  ),
);

const TYPE_DESCRIPTION =
  "The variable's type, which its value is checked against: a string; a folder, a relative folder inside the target directory, outside .git, .rulesync, and .ownctx; a number; a boolean; or a list of strings.";
const type = <const Type extends string>(name: Type) =>
  v.pipe(v.literal(name), v.description(TYPE_DESCRIPTION));

const choicesField = v.optional(
  v.pipe(
    v.array(v.string()),
    v.description("The values the variable accepts, each item's for a list."),
  ),
);

const defaultField = v.optional(
  v.pipe(
    v.string(),
    v.description(
      "The value install proposes when none is given; a Liquid template where it reads the project folder's name, `ownctx.project.name`, the one value ownctx provides before the answers.",
    ),
  ),
);
const question = v.optional(
  v.pipe(v.string(), v.description("What install asks for the variable.")),
);

// A variable the answers give is checked against its type, and may carry the question install asks and
// the `default` it proposes, held to its pattern, choices, or folder check; a folder's, the folders it
// detects; a computed one takes its `value` from the provided values, the answers, and the computed ones
// above it, a boolean's or a list's of that type, and takes no default. A variable of a module exists
// only while the module is installed.
const isRegex = (value: string): boolean => {
  try {
    return Boolean(new RegExp(value, "u"));
  } catch {
    return false;
  }
};

const variants = v.variant("type", [
  v.strictObject({
    type: type("string"),
    pattern: v.optional(
      v.pipe(
        v.string(),
        v.check(isRegex, "expected a valid regular expression"),
        v.description("A regular expression the value must match."),
      ),
    ),
    patternMessage: v.optional(
      v.pipe(
        v.string(),
        v.description(
          "What the pattern accepts, in words, which the refusal of a value names instead of the regular expression.",
        ),
      ),
    ),
    choices: choicesField,
    value: computedValue,
    default: defaultField,
    question,
    module,
    description,
  }),
  v.strictObject({
    type: type("folder"),
    default: defaultField,
    question,
    detect,
    module,
    description,
  }),
  v.strictObject({ type: type("number"), module, description }),
  v.strictObject({ type: type("boolean"), value: computedValue, module, description }),
  v.strictObject({
    type: type("list"),
    choices: choicesField,
    value: computedValue,
    module,
    description,
  }),
]);

type StringVariable = Extract<v.InferOutput<typeof variants>, { type: "string" }>;
function accepts({ pattern, choices }: DeepReadonly<StringVariable>, value: string): boolean {
  if (choices !== undefined && !choices.includes(value)) return false;
  if (pattern === undefined) return true;
  try {
    return new RegExp(pattern, "u").test(value);
  } catch {
    // Valibot's outer pipe still runs `accepts` after `pattern`'s inner `isRegex` check failed; return `true` to avoid a `SyntaxError` or duplicate default-mismatch issue.
    return true;
  }
}

/** Whether `text` holds Liquid markup, which install renders before it checks the value. */
export const isLiquid = (text: string): boolean => text.includes("{{") || text.includes("{%");

/** A template variable, checked against its type, with what install asks and proposes for it. */
export const variable = v.pipe(
  variants,
  v.check(
    (x) => x.type !== "string" || x.value === undefined || x.default === undefined,
    "expected no default on a variable with a value",
  ),
  v.check(
    (x) => x.type !== "string" || x.value === undefined || x.question === undefined,
    "expected no question on a variable with a value",
  ),
  v.check(
    (x) =>
      x.type !== "string" ||
      x.default === undefined ||
      isLiquid(x.default) ||
      accepts(x, x.default),
    "expected a default the variable's pattern and choices accept",
  ),
  v.check(
    (x) =>
      x.type !== "folder" ||
      x.default === undefined ||
      isLiquid(x.default) ||
      v.is(v.pipe(v.string(), FOLDER), x.default),
    "expected a default the variable's type accepts",
  ),
);
