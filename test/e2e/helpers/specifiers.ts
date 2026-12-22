import { isBuiltin } from "node:module";
import * as v from "valibot";
import { parseSync } from "vite-plus";

const StringLiteral = v.object({ type: v.literal("Literal"), value: v.string() });

// The AST nodes that load a module from a literal: static imports, re-exports, `import()`, and
// `require()`. A text scan would also match the examples in the bundled libraries' comments and
// the code they generate as strings.
const Loading = v.union([
  v.object({
    type: v.picklist([
      "ImportDeclaration",
      "ExportNamedDeclaration",
      "ExportAllDeclaration",
      "ImportExpression",
    ]),
    source: StringLiteral,
  }),
  // The bundler routes the requires of the CommonJS libraries it inlines through `__require`.
  v.object({
    type: v.literal("CallExpression"),
    callee: v.object({ type: v.literal("Identifier"), name: v.picklist(["require", "__require"]) }),
    arguments: v.looseTuple([StringLiteral]),
  }),
]);

interface Specifier {
  readonly value: string;
  readonly required: boolean;
}

const loadingTypes = new Set<unknown>([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
  "CallExpression",
]);

function moduleSpecifiers(source: string, filename: string): Specifier[] {
  const { program, errors } = parseSync(filename, source);
  // A module that fails to parse would hide its specifiers.
  if (errors.length > 0) throw new Error(`${filename}: ${errors[0]?.message ?? ""}`);
  const found: Specifier[] = [];
  const pending: unknown[] = [program];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (typeof node !== "object" || node === null) continue;
    if (loadingTypes.has((node as { type?: unknown }).type)) {
      const loading = v.safeParse(Loading, node);
      if (loading.success) {
        const { output } = loading;
        found.push(
          "source" in output
            ? { value: output.source.value, required: false }
            : { value: output.arguments[0].value, required: true },
        );
      }
    }
    for (const child of Object.values(node)) pending.push(child);
  }
  return found;
}

/**
 * The specifiers of `source` that are neither relative nor a `node:` built-in; a require may also
 * name a built-in without the prefix, as the bundled CommonJS libraries do.
 */
export function outsideSpecifiers(source: string, filename: string): string[] {
  return moduleSpecifiers(source, filename)
    .filter(
      ({ value, required }) =>
        !/^(?:\.{1,2}\/|node:)/u.test(value) && !(required && isBuiltin(value)),
    )
    .map(({ value }) => value);
}
