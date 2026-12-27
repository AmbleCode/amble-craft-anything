import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dataDirectory, hostHome, legacyDataDirectories, migrateLegacyData } from "../server/paths";

const KEYS = ["AMBLE_HOME", "LYRE_HOME", "PASEO_HOME", "HOME", "USERPROFILE"];

describe("data directory (resolved the way the host resolves its home)", () => {
  let user: string;
  const saved: Record<string, string | undefined> = {};
  beforeEach(async () => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    user = await mkdtemp(path.join(tmpdir(), "craft-paths-user-"));
    process.env.HOME = user;
    process.env.USERPROFILE = user;
  });
  afterEach(async () => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    await rm(user, { recursive: true, force: true });
  });
  const dir = (...home: string[]) => path.join(...home, "plugin-data", "craft-anything");

  it("defaults to ~/.amble", () => {
    expect(dataDirectory()).toBe(dir(user, ".amble"));
    expect(hostHome()).toBe(path.join(user, ".amble"));
  });

  it("keeps an existing ~/.lyre-foundation from before the rename, as the host does", async () => {
    await mkdir(path.join(user, ".lyre-foundation"));
    expect(dataDirectory()).toBe(dir(user, ".lyre-foundation"));
    await mkdir(path.join(user, ".amble"));
    expect(dataDirectory()).toBe(dir(user, ".amble"));
  });

  it("uses AMBLE_HOME when set, expanding ~/ and trimming nothing else", () => {
    expect(dataDirectory({ AMBLE_HOME: "/srv/amble" } as never)).toBe(dir(path.resolve("/srv/amble")));
    expect(dataDirectory({ AMBLE_HOME: "~/custom" } as never)).toBe(dir(user, "custom"));
  });

  it("prefers AMBLE_HOME over LYRE_HOME over the legacy PASEO_HOME", () => {
    const env = { AMBLE_HOME: "/a", LYRE_HOME: "/l", PASEO_HOME: "/p" } as never;
    expect(dataDirectory(env)).toBe(dir(path.resolve("/a")));
    expect(dataDirectory({ LYRE_HOME: "/l", PASEO_HOME: "/p" } as never)).toBe(dir(path.resolve("/l")));
  });

  it("falls back to the legacy PASEO_HOME when nothing newer is set", () => {
    expect(dataDirectory({ PASEO_HOME: "/p" } as never)).toBe(dir(path.resolve("/p")));
  });

  it("lists the old ~/.paseo location, and the PASEO_HOME one when it differs from the new one", () => {
    expect(legacyDataDirectories()).toEqual([dir(user, ".paseo")]);
    expect(legacyDataDirectories({ AMBLE_HOME: "/a", PASEO_HOME: "/p" } as never)).toEqual([
      dir(path.resolve("/p")),
      dir(user, ".paseo"),
    ]);
    // PASEO_HOME is the home in use: that is not "legacy" data, nothing to copy from it
    expect(legacyDataDirectories({ PASEO_HOME: "/p" } as never)).toEqual([dir(user, ".paseo")]);
  });
});

describe("one-time migration from the legacy location", () => {
  let base: string;
  let legacy: string;
  let target: string;
  const messages: string[] = [];
  const log = (message: string) => messages.push(message);
  beforeEach(async () => {
    messages.length = 0;
    base = await mkdtemp(path.join(tmpdir(), "craft-migrate-"));
    legacy = path.join(base, "old", "plugin-data", "craft-anything");
    target = path.join(base, "new", "plugin-data", "craft-anything");
    await mkdir(path.join(legacy, "0.2.10", "bin"), { recursive: true });
    await mkdir(path.join(legacy, "config"), { recursive: true });
    await writeFile(path.join(legacy, "0.2.10", "bin", "craft-anything-panel"), "binary");
    await writeFile(path.join(legacy, "config", "settings.toml"), "a = 1");
  });
  afterEach(() => rm(base, { recursive: true, force: true }));

  it("copies the data, keeps the old copy, and leaves no staging folder", async () => {
    const result = migrateLegacyData(target, [legacy], log);
    expect(result).toEqual({ status: "copied", from: legacy });
    expect(await readFile(path.join(target, "0.2.10", "bin", "craft-anything-panel"), "utf8")).toBe("binary");
    expect(await readFile(path.join(target, "config", "settings.toml"), "utf8")).toBe("a = 1");
    expect((await stat(path.join(legacy, "config", "settings.toml"))).isFile()).toBe(true);
    expect(await readdir(path.dirname(target))).toEqual(["craft-anything"]);
    expect(messages.join()).toContain("left in place");
  });

  it("never overwrites or merges into data already in the new location", async () => {
    await mkdir(path.join(target, "config"), { recursive: true });
    await writeFile(path.join(target, "config", "settings.toml"), "a = 2");
    expect(migrateLegacyData(target, [legacy], log).status).toBe("not-needed");
    expect(await readFile(path.join(target, "config", "settings.toml"), "utf8")).toBe("a = 2");
    expect(await readdir(target)).toEqual(["config"]);
  });

  it("is idempotent, and does not bring back data the person removed from the new location", async () => {
    expect(migrateLegacyData(target, [legacy], log).status).toBe("copied");
    await writeFile(path.join(target, "config", "settings.toml"), "a = 3");
    expect(migrateLegacyData(target, [legacy], log).status).toBe("not-needed");
    expect(await readFile(path.join(target, "config", "settings.toml"), "utf8")).toBe("a = 3");
    await rm(path.join(target, "0.2.10"), { recursive: true });
    expect(migrateLegacyData(target, [legacy], log).status).toBe("not-needed");
    expect(await readdir(target)).toEqual(["config"]);
  });

  it("does nothing when there is no legacy data", () => {
    expect(migrateLegacyData(target, [path.join(base, "nowhere")], log)).toEqual({ status: "no-legacy-data" });
    expect(messages).toEqual([]);
  });

  it("uses the first legacy location that exists", async () => {
    const other = path.join(base, "other");
    expect(migrateLegacyData(target, [path.join(base, "missing"), legacy, other], log).from).toBe(legacy);
  });

  it("logs and carries on when copying fails, leaving nothing half-copied", async () => {
    // A file where the new plugin-data folder must be makes the copy impossible.
    await mkdir(path.join(base, "new"), { recursive: true });
    await writeFile(path.join(base, "new", "plugin-data"), "i am a file");
    const result = migrateLegacyData(target, [legacy], log);
    expect(result.status).toBe("failed");
    expect(messages.join()).toContain("could not copy existing data");
    expect(await readdir(path.join(base, "new"))).toEqual(["plugin-data"]);
    expect((await stat(legacy)).isDirectory()).toBe(true);
  });

  it("does not even throw when the logger does", () => {
    const throwing = () => {
      throw new Error("log failed");
    };
    expect(() => migrateLegacyData(target, [legacy], throwing)).not.toThrow();
  });
});
