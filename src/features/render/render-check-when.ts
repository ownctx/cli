// Static mutual-exclusivity analysis for Liquid `when` expressions in manifest file entries, used
// to avoid false-positive path collision errors between conditionally guarded variants.

type Predicate =
  | { readonly kind: "equal"; readonly key: string; readonly value: string }
  | { readonly kind: "notEqual"; readonly key: string; readonly value: string }
  | { readonly kind: "truthy"; readonly key: string }
  | { readonly kind: "falsy"; readonly key: string };

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_.]*$/u;

// Returns the index where the opening `(` at index 0 closes, or -1 if unmatched.
function findEnclosingEnd(text: string): number {
  let depth = 0;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function stripOuterParentheses(expression: string): string {
  let text = expression.trim();
  while (text.startsWith("(") && text.endsWith(")") && findEnclosingEnd(text) === text.length - 1) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

// Splits a Liquid boolean expression on a top-level keyword (`or` / `and`) outside quotes and parentheses.
function splitTopLevel(expression: string, keyword: "and" | "or"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let start = 0;
  const word = ` ${keyword} `;
  for (let i = 0; i < expression.length; i += 1) {
    const ch = expression[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && expression.startsWith(word, i)) {
      parts.push(expression.slice(start, i).trim());
      i += word.length - 1;
      start = i + 1;
    }
  }
  parts.push(expression.slice(start).trim());
  return parts.filter((part) => part.length > 0);
}

function normalizeLiteral(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  )
    return JSON.stringify(trimmed.slice(1, -1));
  if (trimmed === "true" || trimmed === "false" || /^-?\d+(?:\.\d+)?$/u.test(trimmed))
    return trimmed;
  return undefined;
}

function impliedPredicates(key: string, op: string, literal: string): Predicate[] {
  if (op !== "==") return [];
  // In mode native, ownctx.rulesync.channel and ownctx.generated are always "".
  if (key === "ownctx.mode" && literal === '"native"') {
    return [
      { kind: "equal", key: "ownctx.rulesync.channel", value: '""' },
      { kind: "equal", key: "ownctx.generated", value: '""' },
    ];
  }
  if ((key === "ownctx.rulesync.channel" || key === "ownctx.generated") && literal !== '""') {
    return [{ kind: "equal", key: "ownctx.mode", value: '"rulesync"' }];
  }
  return [];
}

function parseComparison(text: string): Predicate[] | undefined {
  const comparison = /^([A-Za-z_][A-Za-z0-9_.]*)\s*(==|!=)\s*(.+)$/u.exec(text);
  if (comparison === null) return undefined;
  const [, key, op, right] = comparison;
  if (key === undefined || op === undefined || right === undefined) return undefined;
  const literal = normalizeLiteral(right);
  if (literal === undefined) return undefined;
  return [
    { kind: op === "==" ? "equal" : "notEqual", key, value: literal },
    ...impliedPredicates(key, op, literal),
  ];
}

function parsePredicates(clause: string): Predicate[] {
  const text = stripOuterParentheses(clause);
  const compared = parseComparison(text);
  if (compared !== undefined) return compared;
  const negated = /^not\s+([A-Za-z_][A-Za-z0-9_.]*)$/u.exec(text);
  if (negated?.[1] !== undefined) return [{ kind: "falsy", key: negated[1] }];
  if (IDENTIFIER.test(text)) return [{ kind: "truthy", key: text }];
  return [];
}

function orderedConflict(a: Predicate, b: Predicate): boolean {
  if (a.kind === "equal" && b.kind === "equal") return a.value !== b.value;
  if (a.kind === "equal" && b.kind === "notEqual") return a.value === b.value;
  if (a.kind === "truthy" && b.kind === "falsy") return true;
  if (a.kind === "equal" && a.value === "true" && b.kind === "falsy") return true;
  return a.kind === "equal" && a.value === "false" && b.kind === "truthy";
}

function predicatesConflict(a: Predicate, b: Predicate): boolean {
  return a.key === b.key && (orderedConflict(a, b) || orderedConflict(b, a));
}

function clausesConflict(a: string, b: string): boolean {
  const predicatesA = splitTopLevel(stripOuterParentheses(a), "and").flatMap(parsePredicates);
  const predicatesB = splitTopLevel(stripOuterParentheses(b), "and").flatMap(parsePredicates);
  return predicatesA.some((first) =>
    predicatesB.some((second) => predicatesConflict(first, second)),
  );
}

/** Whether two manifest `when` expressions can be proven statically never to hold together. */
export function areConditionsMutuallyExclusive(
  whenA: string | undefined,
  whenB: string | undefined,
): boolean {
  if (whenA === undefined || whenB === undefined) return false;
  const branchesA = splitTopLevel(stripOuterParentheses(whenA), "or");
  const branchesB = splitTopLevel(stripOuterParentheses(whenB), "or");
  if (branchesA.length === 0 || branchesB.length === 0) return false;
  return branchesA.every((branchA) =>
    branchesB.every((branchB) => clausesConflict(branchA, branchB)),
  );
}
