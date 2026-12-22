import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artifactFor, cliFileName, CRAFT_ANYTHING_VERSION } from "../shared/release";
import { findCli } from "../server/cli";
import { CraftInstallError, installCraftAnything } from "../server/install";

describe("release table", () => {
  it("pins every supported platform to a version-matching file and a sha256", () => {
    for (const [platform, arch] of [
      ["win32", "x64"],
      ["win32", "arm64"],
      ["linux", "x64"],
      ["linux", "arm64"],
      ["darwin", "x64"],
      ["darwin", "arm64"],
    ]) {
      const artifact = artifactFor(platform, arch);
      expect(artifact?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(artifact?.file).toContain(CRAFT_ANYTHING_VERSION);
      expect(artifact?.url).toMatch(
        /^https:\/\/github\.com\/AmbleCode\/amble-releases\/releases\/download\/craft-anything-v0\.2\.7\//u,
      );
    }
    expect(artifactFor("freebsd", "x64")).toBeNull();
  });
});

describe("install", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "craft-install-"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const bytes = Buffer.from("archive-bytes");
  const artifact = {
    file: "x.zip",
    kind: "zip" as const,
    url: "https://github.com/storytold/craft-anything/releases/download/v0/x.zip",
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const fetcher = (body: Buffer, url = artifact.url) =>
    (async () => {
      const response = new Response(body, { status: 200 });
      Object.defineProperty(response, "url", { value: url });
      return response;
    }) as unknown as typeof fetch;
  const extract = async (_a: string, _k: string, into: string) => {
    await mkdir(path.join(into, "pkg"), { recursive: true });
    await writeFile(path.join(into, "pkg", cliFileName("win32")), "x");
  };

  it("verifies, extracts and installs the CLI", async () => {
    const cli = await installCraftAnything({
      root,
      platform: "win32",
      artifact,
      fetcher: fetcher(bytes),
      extract,
    });
    expect(await findCli(root, "win32")).toBe(cli);
  });

  it("installs nothing when the checksum differs", async () => {
    await expect(
      installCraftAnything({
        root,
        platform: "win32",
        artifact,
        fetcher: fetcher(Buffer.from("tampered")),
        extract,
      }),
    ).rejects.toMatchObject({ code: "CRAFT_CHECKSUM_MISMATCH" });
    expect(await findCli(root, "win32")).toBeNull();
  });

  it("refuses a download served from another host", async () => {
    await expect(
      installCraftAnything({
        root,
        platform: "win32",
        artifact,
        fetcher: fetcher(bytes, "https://evil.example/x.zip"),
        extract,
      }),
    ).rejects.toBeInstanceOf(CraftInstallError);
  });

  it("reports an unsupported platform", async () => {
    await expect(
      installCraftAnything({ root, platform: "freebsd", arch: "x64" }),
    ).rejects.toMatchObject({
      code: "CRAFT_UNSUPPORTED_PLATFORM",
    });
  });
});
