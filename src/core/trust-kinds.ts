/** What the trust step lists a rendered file or entry as, in its display order. */
export const TRUST_KINDS = [
  "file",
  "script",
  "hook",
  "grant",
  "server",
  "command",
  "check",
  "workflow",
  "model",
] as const;

export type TrustKind = (typeof TRUST_KINDS)[number];
