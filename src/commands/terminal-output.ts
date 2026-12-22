// The output contract on the terminal's streams: human text on stdout, warnings, notes,
// interactive Clack framing and Diamond Pulse spinners on stderr, one JSON document on stdout
// under `--json`, and zero decoration off a terminal or under `NO_COLOR`.
import { intro, note, outro, spinner } from "@clack/prompts";
import { interactive, type Output } from "../core/output.ts";
import {
  formatDiff,
  formatPreview,
  formatReconcileLine,
  formatWarning,
  styleRole,
} from "./terminal-style.ts";

const SPINNER_FRAMES = ["◇", "◈", "◆", "◈"] as const;
const SPINNER_DELAY_MS = 120;

const hasColors = (stream: NodeJS.WriteStream): boolean =>
  typeof stream.hasColors === "function" && stream.hasColors();

async function runWithSpinner<T>(
  message: string,
  work: () => Promise<T>,
  options: { readonly json: boolean; readonly framed: boolean },
): Promise<T> {
  if (!interactive() || options.json || !hasColors(process.stderr)) return work();
  const active = spinner({
    output: process.stderr,
    frames: [...SPINNER_FRAMES],
    delay: SPINNER_DELAY_MS,
    styleFrame: (frame) => styleRole("accent", frame, process.stderr),
    withGuide: options.framed,
  });
  active.start(message);
  try {
    const value = await work();
    active.clear();
    return value;
  } catch (error) {
    active.clear();
    throw error;
  }
}

export function createOutput(json: boolean): Output {
  let command = "ownctx";
  let framed = false;
  const written: string[] = [];
  const warnings: string[] = [];

  return {
    json,
    command: () => command,
    setCommand: (name) => {
      command = name;
    },
    written: () => [...written],
    wrote: (paths) => {
      written.push(...paths);
    },
    warnings: () => [...warnings],
    warn: (lines) => {
      for (const line of lines)
        if (!json) process.stderr.write(`${formatWarning(line, process.stderr)}\n`);
      warnings.push(...lines);
    },
    say: (text) => {
      if (!json) process.stdout.write(`${text}\n`);
    },
    note: (text) => {
      if (!json) process.stderr.write(`${styleRole("muted", text, process.stderr)}\n`);
    },
    print: (document) => {
      if (json) process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
    },
    intro: (title) => {
      if (!interactive() || json) return;
      framed = true;
      const chevron = styleRole("accent", "▾", process.stderr);
      const heading = styleRole("heading", title, process.stderr);
      intro(`${chevron} ${heading}`, { output: process.stderr });
    },
    outro: (message) => {
      if (!interactive() || json) return;
      framed = false;
      outro(message, { output: process.stderr });
    },
    noteBox: (title, body) => {
      if (!interactive() || json) return;
      note(body, title, { output: process.stderr, withGuide: framed });
    },
    preview: (changes, commands = []) => {
      if (!json) process.stdout.write(`${formatPreview(changes, commands, process.stdout)}\n`);
    },
    diff: (text) => {
      if (!json) process.stdout.write(`${formatDiff(text, process.stdout)}\n`);
    },
    reconcile: (entry) => {
      if (!json) process.stdout.write(`${formatReconcileLine(entry, process.stdout)}\n`);
    },
    spin: (message, work) => runWithSpinner(message, work, { json, framed }),
  };
}
