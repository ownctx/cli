import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { catalogCacheFolder } from "./catalogs-cache.ts";

describe("catalogCacheFolder", () => {
  it("uses LOCALAPPDATA on win32 and falls back to AppData/Local when unset or empty", () => {
    vi.stubEnv("LOCALAPPDATA", "/win/local");
    expect(catalogCacheFolder("win32")).toBe(join("/win/local", "ownctx", "catalogs"));

    vi.stubEnv("LOCALAPPDATA", "");
    expect(catalogCacheFolder("win32")).toBe(
      join(homedir(), "AppData", "Local", "ownctx", "catalogs"),
    );

    vi.stubEnv("LOCALAPPDATA", undefined);
    expect(catalogCacheFolder("win32")).toBe(
      join(homedir(), "AppData", "Local", "ownctx", "catalogs"),
    );
  });

  it("uses Library/Caches on darwin", () => {
    expect(catalogCacheFolder("darwin")).toBe(
      join(homedir(), "Library", "Caches", "ownctx", "catalogs"),
    );
  });

  it("uses XDG_CACHE_HOME on linux and falls back to .cache when unset or empty", () => {
    vi.stubEnv("XDG_CACHE_HOME", "/xdg/cache");
    expect(catalogCacheFolder("linux")).toBe(join("/xdg/cache", "ownctx", "catalogs"));

    vi.stubEnv("XDG_CACHE_HOME", "");
    expect(catalogCacheFolder("linux")).toBe(join(homedir(), ".cache", "ownctx", "catalogs"));

    vi.stubEnv("XDG_CACHE_HOME", undefined);
    expect(catalogCacheFolder("linux")).toBe(join(homedir(), ".cache", "ownctx", "catalogs"));
  });
});
