// Patches process stdio TTY/color properties and captures stdout/stderr writes for a single test.
import { onTestFinished, vi } from "vite-plus/test";

export interface StreamConfig {
  readonly stdin?: boolean;
  readonly stdout?: boolean;
  readonly stderr?: boolean;
  readonly colorDepth?: number;
}

export function captureStreams(config: StreamConfig) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const depth = config.colorDepth ?? 4;

  const restore: (() => void)[] = [];
  const patch = (target: object, key: string, value: unknown) => {
    const had = Object.prototype.hasOwnProperty.call(target, key);
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
    restore.push(() => {
      if (had && descriptor !== undefined) Object.defineProperty(target, key, descriptor);
      else Reflect.deleteProperty(target, key);
    });
  };

  patch(process.stdin, "isTTY", config.stdin ?? false);
  patch(process.stdout, "isTTY", config.stdout ?? false);
  patch(process.stderr, "isTTY", config.stderr ?? false);
  patch(process.stdout, "getColorDepth", () => depth);
  patch(process.stdout, "hasColors", () => depth > 1);
  patch(process.stderr, "getColorDepth", () => depth);
  patch(process.stderr, "hasColors", () => depth > 1);

  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });

  onTestFinished(() => {
    vi.restoreAllMocks();
    for (const undo of restore.toReversed()) undo();
  });

  return {
    stdout: () => stdout.join(""),
    stderr: () => stderr.join(""),
  };
}
