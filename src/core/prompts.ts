// Lazy-loaded `@clack/prompts` wrappers writing to stderr so stdout stays clean for reports;
// called only when stdin/stdout are terminals (clack hangs on closed input).
import type { CANCEL_SYMBOL, Option } from "@clack/prompts";
import { canceled } from "./output.ts";

const streams = (): { input: NodeJS.ReadStream; output: NodeJS.WriteStream } => ({
  input: process.stdin,
  output: process.stderr,
});

// A cancel (Ctrl+C, Escape) comes back as clack's cancel symbol: it ends the command with exit 130.
async function answered<Value>(value: Value | typeof CANCEL_SYMBOL): Promise<Value> {
  const { isCancel } = await import("@clack/prompts");
  if (isCancel(value)) throw canceled();
  return value;
}

/** A yes or no; Enter takes `initial`. */
export async function confirm(message: string, initial = true): Promise<boolean> {
  const clack = await import("@clack/prompts");
  return answered(await clack.confirm({ message, initialValue: initial, ...streams() }));
}

/** A line of text; `check` returns the reason a value is refused, or undefined. */
export async function text(
  message: string,
  initial: string,
  check: (value: string) => string | undefined,
): Promise<string> {
  const clack = await import("@clack/prompts");
  return answered(
    await clack.text({
      message,
      initialValue: initial,
      validate: (value) => check(value ?? ""),
      ...streams(),
    }),
  );
}

/** An option of a question: its value, its label, and a hint beside it. */
export type Choice = Readonly<Option<string>>;

/** One option among `choices`. */
export async function select(
  message: string,
  choices: readonly Choice[],
  initial: string,
): Promise<string> {
  const clack = await import("@clack/prompts");
  return answered(
    await clack.select({ message, options: [...choices], initialValue: initial, ...streams() }),
  );
}

/** Any options among `choices`; `required` refuses an empty selection. */
export async function multiselect(
  message: string,
  choices: readonly Choice[],
  initial: readonly string[],
  required: boolean,
): Promise<string[]> {
  const clack = await import("@clack/prompts");
  return answered(
    await clack.multiselect({
      message,
      options: [...choices],
      initialValues: [...initial],
      required,
      ...streams(),
    }),
  );
}
