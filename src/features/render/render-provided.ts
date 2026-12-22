// Builds the reserved `ownctx` Liquid context (format, scope, mode, harnesses, modules, and
// rulesync-only `layout`), plus `projectName` for variable defaults evaluated before answers.
import { basename } from "node:path";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import { type Answers, prefixOf, recordedChannel } from "../../core/schemas/record-schema.ts";
import type { Layout } from "../../engines/engine.ts";
import { engineFor } from "../../engines/engines.ts";

interface LayoutValues {
  readonly rootFile: string;
  readonly rootPerRule: boolean;
  readonly rootRule: string;
  readonly projectFile: string;
  readonly rulesFolded: boolean;
  readonly ruleFile: string;
  readonly skillsFolder: string;
  readonly hooksPath: string;
  readonly contextEntries: readonly string[];
}

interface HarnessValues {
  readonly id: string;
}

/** Everything under `ownctx` in a render's scope. */
export interface OwnctxValues {
  readonly format: string;
  readonly scope: TargetScope;
  readonly mode: string;
  /** Mode rulesync's channel; "" in mode native, which has none. */
  readonly rulesync: { readonly channel: string };
  readonly generated: string;
  readonly harnesses: readonly HarnessValues[];
  readonly modules: readonly string[];
  /** Present for `rulesync`-format templates only; omitted for native-format templates. */
  readonly layout?: LayoutValues;
}

const BASE_OWNCTX_KEYS = {
  format: null,
  scope: null,
  mode: null,
  rulesync: { channel: null },
  generated: null,
  harnesses: null,
  modules: null,
} as const;

const LAYOUT_KEYS = {
  rootFile: null,
  rootPerRule: null,
  rootRule: null,
  projectFile: null,
  rulesFolded: null,
  ruleFile: null,
  skillsFolder: null,
  hooksPath: null,
  contextEntries: null,
} as const;

// null stops static property checking at leaf values or arrays iterated by Liquid loops.
const OWNCTX_KEYS = {
  ...BASE_OWNCTX_KEYS,
  layout: LAYOUT_KEYS,
} as const;

/** The keys a template may read under `ownctx`: native templates omit `layout`. */
export const ownctxKeys = (runsRulesync: boolean): Readonly<Record<string, unknown>> =>
  runsRulesync ? OWNCTX_KEYS : BASE_OWNCTX_KEYS;

/**
 * The project folder's name, normalized as a prefix of names: lowercase letters, digits, and single
 * hyphens, starting with a letter, at most 20 characters; "" where nothing of it remains.
 */
export const projectName = (root: string): string =>
  basename(root)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replace(/^[^a-z]+/u, "")
    .slice(0, 20)
    .replace(/-+$/u, "");

/** The layout's values for a template whose core rule is `<prefix>-core`, or `core` with no prefix. */
export function layoutValues(prefix: string, layout: Layout): LayoutValues {
  const { root, rule, skills, hooks, entries } = layout;
  // A root file named after its rule (Cursor's .cursor/rules/<rule>.mdc) holds one root rule; any
  // other holds them all.
  const perRule = root.includes("<name>") || /(?:^|\/)root\.[^/]+$/u.test(root);
  const rootOf = (ruleName: string): string =>
    (root.includes("<name>") ? root : root.replace(/(^|\/)root(\.[^/]+)$/u, "$1<name>$2")).replace(
      "<name>",
      ruleName,
    );
  return {
    rootFile: root,
    rootPerRule: perRule,
    rootRule: perRule ? rootOf(prefix === "" ? "core" : `${prefix}-core`) : root,
    projectFile: perRule ? rootOf("project") : root,
    rulesFolded: rule === null,
    ruleFile: rule ?? "",
    skillsFolder: skills,
    hooksPath: hooks ?? "",
    contextEntries: entries,
  };
}

interface ProvidedOptions {
  readonly layout?: Layout | undefined;
  readonly scope?: TargetScope | undefined;
}

/**
 * The values under `ownctx` of a render of a template written in `format` for `answers`:
 * `ownctx.layout` is populated for `rulesync`-format templates only and omitted for native templates;
 * `ownctx.scope` defaults to `"project"` when omitted.
 */
export function ownctxValues(
  format: string,
  answers: Answers,
  { layout, scope = "project" }: ProvidedOptions = {},
): OwnctxValues {
  const engine = engineFor(format);
  const effectiveLayout = engine.runsRulesync ? (layout ?? engine.layout) : null;
  return {
    format,
    scope,
    mode: answers.mode,
    // Mode native has no channel: an empty value, which no `channel == "…"` matches.
    rulesync: { channel: recordedChannel(answers) ?? "" },
    generated: answers.mode === "rulesync" ? answers.generated : "",
    harnesses: answers.harnesses.map((id) => ({ id })),
    modules: answers.modules,
    ...(effectiveLayout === null
      ? {}
      : { layout: layoutValues(prefixOf(answers), effectiveLayout) }),
  };
}
