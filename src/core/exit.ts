/**
 * The exit codes, the same in every command,
 * with no import, so the Node check
 * in src/cli.ts
 * loads them without the commands. Set on `process.exitCode`, never through `process.exit()`,
 * which can cut a piped output short.
 */
export const EXIT = { success: 0, failure: 1, usage: 2, canceled: 130 } as const;
