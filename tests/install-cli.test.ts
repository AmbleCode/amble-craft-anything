import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findCli, resolveCli } from "../server/cli";
import { CraftInstallError, installCraftAnything, removeCraftAnything } from "../server/install";
import { dataDirectory } from "../server/paths";
import { CRAFT_ANYTHING_TAG, CRAFT_ANYTHING_VERSION, artifactFor, cliFileName } from "../shared/release";

describe("release pin", () => {
  it("matches package.json and names the tag and files consistently", async () => {
    const pkg = JSON.parse(await readFile(path.join(__dirname, "..", "package.json"), "utf8"));
    expect(pkg.version).toBe(CRAFT_ANYTHING_VERSION);
    expect(CRAFT_ANYTHING_TAG).toBe(`craft-anything-v${CRAFT_ANYTHING_VERSION}`);
    const manifest = JSON.parse(await readFile(path.join(__dirname, "..", "paseo-plugin.json"), "utf8"));
    expect(manifest.id).toBe("craft-anything");
    expect(manifest.category).toBe("addon");
  });

  it("uses a distinct checksum per platform family and the right archive kind", () => {
    const win = artifactFor("win32", "x64")!;
    const linux = artifactFor("linux", "x64")!;
    const mac = artifactFor("darwin", "arm64")!;
    expect(win.kind).toBe("zip");
    expect(linux.kind).toBe("tar.gz");
    expect(mac.kind).toBe("zip");
    expect(new Set([win.sha256, linux.sha256, mac.sha256]).size).toBe(3);
    // macOS ships one universal archive
    expect(artifactFor("darwin", "x64")).toMatchObject({ file: mac.file, sha256: mac.sha256 });
    expect(artifactFor("win32", "ia32")).toBeNull();
    expect(artifactFor("linux", "riscv64")).toBeNull();
  });

  it("names the binary per platform", () => {
    expect(cliFileName("win32")).toBe("craft-anything-panel.exe");
    expect(cliFileName("linux")).toBe("craft-anything-panel");
    expect(cliFileName("darwin")).toBe("craft-anything-panel");
  });
});

describe("dataDirectory", () => {
  it("lives under PASEO_HOME/plugin-data, never inside the package", () => {
    expect(dataDirectory({ PASEO_HOME: "/h" } as never)).toBe(path.join("/h", "plugin-data", "craft-anything"));
    expect(dataDirectory({ PASEO_HOME: "  /h  " } as never)).toBe(
      path.join("/h", "plugin-data", "craft-anything"),
    );
    expect(dataDirectory({} as never)).toMatch(/\.paseo[\\/]plugin-data[\\/]craft-anything$/u);
  });
});

describe("findCli and resolveCli", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "craft-cli-"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("finds the binary in a nested folder and ignores same-named directories", async () => {
    await mkdir(path.join(root, "a", cliFileName("linux")), { recursive: true });
    await mkdir(path.join(root, "b", "c"), { recursive: true });
    await writeFile(path.join(root, "b", "c", cliFileName("linux")), "x");
    expect(await findCli(root, "linux")).toBe(path.join(root, "b", "c", cliFileName("linux")));
  });

  it("returns null for a missing root", async () => {
    expect(await findCli(path.join(root, "nope"), "linux")).toBeNull();
  });

  it("prefers the add-on's copy over one on PATH", async () => {
    const own = path.join(root, "own");
    const other = path.join(root, "other");
    await mkdir(own);
    await mkdir(other);
    await writeFile(path.join(own, cliFileName(process.platform)), "x");
    await writeFile(path.join(other, cliFileName(process.platform)), "y");
    const saved = process.env.PATH;
    process.env.PATH = other;
    try {
      expect(await resolveCli(own)).toEqual({ path: path.join(own, cliFileName(process.platform)), source: "add-on" });
      expect(await resolveCli(path.join(root, "empty"))).toEqual({
        path: path.join(other, cliFileName(process.platform)),
        source: "path",
      });
    } finally {
      process.env.PATH = saved;
    }
  });
});

describe("install failure modes", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "craft-install2-"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const bytes = Buffer.from("archive");
  const artifact = {
    file: "x.tar.gz",
    kind: "tar.gz" as const,
    url: "https://github.com/AmbleCode/amble-releases/releases/download/craft-anything-v0.2.7/x.tar.gz",
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const respond = (body: Buffer | null, init: ResponseInit = { status: 200 }, url = artifact.url) =>
    (async () => {
      const response = new Response(body, init);
      Object.defineProperty(response, "url", { value: url });
      return response;
    }) as unknown as typeof fetch;
  const extractWith = (files: Record<string, string>) => async (_a: string, _k: string, into: string) => {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(into, name)), { recursive: true });
      await writeFile(path.join(into, name), content);
    }
  };

  it("fails with CRAFT_DOWNLOAD_FAILED when the network throws or the status is not ok", async () => {
    await expect(
      installCraftAnything({
        root,
        platform: "linux",
        artifact,
        fetcher: (async () => {
          throw new Error("offline");
        }) as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "CRAFT_DOWNLOAD_FAILED" });
    await expect(
      installCraftAnything({ root, platform: "linux", artifact, fetcher: respond(bytes, { status: 404 }) }),
    ).rejects.toMatchObject({ code: "CRAFT_DOWNLOAD_FAILED" });
  });

  it("accepts a redirect to githubusercontent but not to a look-alike host", async () => {
    const ok = await installCraftAnything({
      root,
      platform: "linux",
      artifact,
      fetcher: respond(bytes, { status: 200 }, "https://objects.githubusercontent.com/x"),
      extract: extractWith({ [`pkg/${cliFileName("linux")}`]: "bin" }),
    });
    expect(ok).toContain(cliFileName("linux"));
    for (const host of ["https://githubusercontent.com.evil.example/x", "https://notgithub.com/x", "https://github.com.evil.example/x"])
      await expect(
        installCraftAnything({
          root,
          platform: "linux",
          artifact,
          fetcher: respond(bytes, { status: 200 }, host),
          extract: extractWith({ [cliFileName("linux")]: "bin" }),
        }),
      ).rejects.toMatchObject({ code: "CRAFT_DOWNLOAD_FAILED" });
  });

  it("reports extractor failure and an archive without the binary, installing nothing", async () => {
    await expect(
      installCraftAnything({
        root,
        platform: "linux",
        artifact,
        fetcher: respond(bytes),
        extract: async () => {
          throw new Error("corrupt");
        },
      }),
    ).rejects.toMatchObject({ code: "CRAFT_EXTRACT_FAILED" });
    await expect(
      installCraftAnything({
        root,
        platform: "linux",
        artifact,
        fetcher: respond(bytes),
        extract: extractWith({ "README.txt": "no binary" }),
      }),
    ).rejects.toMatchObject({ code: "CRAFT_CLI_MISSING" });
    expect(await readdir(root)).toEqual([]);
  });

  it("leaves no staging folder behind on success and installs under the version folder", async () => {
    const cli = await installCraftAnything({
      root,
      platform: "win32",
      artifact,
      fetcher: respond(bytes),
      extract: extractWith({ [`deep/er/${cliFileName("win32")}`]: "bin" }),
    });
    expect(cli.startsWith(path.join(root, CRAFT_ANYTHING_VERSION))).toBe(true);
    expect(await readdir(root)).toEqual([CRAFT_ANYTHING_VERSION]);
  });

  it("replaces an older install of the same version", async () => {
    const options = { root, platform: "win32", artifact, fetcher: respond(bytes) } as const;
    await installCraftAnything({ ...options, extract: extractWith({ [cliFileName("win32")]: "old", "stale.txt": "x" }) });
    const cli = await installCraftAnything({ ...options, fetcher: respond(bytes), extract: extractWith({ [cliFileName("win32")]: "new" }) });
    expect(await readFile(cli, "utf8")).toBe("new");
    expect(await readdir(path.join(root, CRAFT_ANYTHING_VERSION))).toEqual([cliFileName("win32")]);
  });

  it("shares one in-flight install between concurrent callers", async () => {
    let fetches = 0;
    const fetcher = (async () => {
      fetches += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      const response = new Response(bytes, { status: 200 });
      Object.defineProperty(response, "url", { value: artifact.url });
      return response;
    }) as unknown as typeof fetch;
    const options = { root, platform: "win32", artifact, fetcher, extract: extractWith({ [cliFileName("win32")]: "b" }) } as const;
    const [a, b] = await Promise.all([installCraftAnything(options), installCraftAnything(options)]);
    expect(a).toBe(b);
    expect(fetches).toBe(1);
  });

  it("rejects a download larger than the cap", async () => {
    // A stream that keeps producing data; the installer must stop and fail, not buffer forever.
    const chunk = new Uint8Array(64 * 1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ > 8) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const fetcher = (async () => {
      const response = new Response(body, { status: 200 });
      Object.defineProperty(response, "url", { value: artifact.url });
      return response;
    }) as unknown as typeof fetch;
    await expect(
      installCraftAnything({ root, platform: "linux", artifact, fetcher, extract: extractWith({}) }),
    ).rejects.toBeInstanceOf(CraftInstallError);
    expect(await readdir(root)).toEqual([]);
  }, 60_000);
});

describe("removeCraftAnything", () => {
  it("empties the folder, tolerates a missing one, and keeps the root", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "craft-remove-"));
    await mkdir(path.join(root, "0.2.7", "x"), { recursive: true });
    await writeFile(path.join(root, "f"), "x");
    await removeCraftAnything(root);
    expect(await readdir(root)).toEqual([]);
    await rm(root, { recursive: true });
    await expect(removeCraftAnything(root)).resolves.toBeUndefined();
  });
});
