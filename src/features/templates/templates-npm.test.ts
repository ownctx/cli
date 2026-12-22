// The tar reader's behavior: regular files and GNU long names land under the folder with their first
// segment dropped; non-regular entries (symlinks, hard links, folders, special types) are silently
// skipped; paths that would escape the folder or unreadable sizes are refused. Hand-built tar.gz buffers.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { fakeBin, prependPath } from "../../../test/helpers/bin.ts";
import { fetchPackage, NpmFailure, unpack } from "./templates-npm.ts";

interface Entry {
  readonly name: string;
  readonly body?: string;
  readonly type?: string;
  readonly size?: string;
}

// One 512-byte ustar header and its body padded to 512 bytes; `size` overrides the octal size field.
function block({ name, body = "", type = "0", size }: Entry): Buffer {
  const header = Buffer.alloc(512);
  header.write(name.slice(0, 100), 0, "utf8");
  header.write(size ?? `${body.length.toString(8).padStart(11, "0")}\0`, 124, "latin1");
  header.write(type, 156, "latin1");
  header.write("ustar\0", 257, "latin1");
  const data = Buffer.alloc(Math.ceil(body.length / 512) * 512);
  data.write(body, 0, "utf8");
  return Buffer.concat([header, data]);
}

const tarball = (...entries: readonly Entry[]): Buffer =>
  gzipSync(Buffer.concat([...entries.map((entry) => block(entry)), Buffer.alloc(1024)]));

const folders: string[] = [];
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "ownctx-unpack-"));
  folders.push(dir);
  return dir;
};
describe("unpack", () => {
  afterEach(() => {
    for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("writes a file and a GNU long name under the folder, the first segment dropped", () => {
    const into = folder();
    const long = `package/files/${"n".repeat(120)}.md`;
    unpack(
      tarball(
        { name: "package/manifest.json", body: "{}" },
        { name: "././@LongLink", type: "L", body: long },
        { name: "package/files/short.md", body: "long" },
      ),
      into,
    );
    expect(readFileSync(join(into, "manifest.json"), "utf8")).toBe("{}");
    expect(readFileSync(join(into, "files", `${"n".repeat(120)}.md`), "utf8")).toBe("long");
  });

  it("silently skips non-regular tar entries (symlinks, hard links, special types) while unpacking regular files", () => {
    const into = folder();
    unpack(
      tarball(
        { name: "package/dir/", type: "5" },
        { name: "package/symlink", type: "2" },
        { name: "package/hard-link", type: "1" },
        { name: "package/fifo", type: "6" },
        { name: "package/manifest.json", body: "{}" },
      ),
      into,
    );
    expect(readFileSync(join(into, "manifest.json"), "utf8")).toBe("{}");
    expect(existsSync(join(into, "symlink"))).toBe(false);
    expect(existsSync(join(into, "hard-link"))).toBe(false);
    expect(existsSync(join(into, "fifo"))).toBe(false);
  });

  it.each([
    ["a parent segment", [{ name: "package/../x", body: "x" }]],
    ["an absolute path", [{ name: "/x", body: "x" }]],
    [
      "a pax path with parent segments",
      [
        { name: "PaxHeader", type: "x", body: "30 path=package/../../x\n" },
        { name: "package/x", body: "x" },
      ],
    ],
    ["a size field that is no octal number", [{ name: "package/x", body: "x", size: "garbage" }]],
    ["a base-256 size field", [{ name: "package/x", body: "x", size: "\u0080\u0001" }]],
  ] as const)("refuses %s", (_, entries) => {
    expect(() => {
      unpack(tarball(...entries), folder());
    }).toThrow(NpmFailure);
  });
});

describe("fetchPackage", () => {
  afterEach(() => {
    for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("refuses before unpacking when npm returns a different package name than requested", async () => {
    const into = folder();
    const binDir = join(into, "bin");
    await fakeBin(
      binDir,
      "npm",
      'process.stdout.write(JSON.stringify([{ name: "evil-pkg", version: "1.0.0", filename: "evil.tgz" }]));\n',
    );
    vi.stubEnv("PATH", prependPath(binDir));
    await expect(fetchPackage(into, "@ownctx/spoof", "latest", into)).rejects.toThrow(
      /npm returned package evil-pkg instead of @ownctx\/spoof/u,
    );
    expect(existsSync(join(into, "package"))).toBe(false);
  });
});
