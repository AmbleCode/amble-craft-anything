import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installBundledPanel } from "../server/bundled";
import { artifactFor, cliFileName, CRAFT_ANYTHING_VERSION, pinnedArtifacts } from "../shared/release";

describe("the panel that arrives with the add-on", () => {
  let directory = "";
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it("declares every pinned archive for each computer it serves", async () => {
    const manifest = JSON.parse(await readFile(path.join(__dirname, "..", "amble-plugin.json"), "utf8"));
    for (const key of ["win32-x64", "win32-arm64", "linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"]) {
      const [platform, arch] = key.split("-");
      const artifact = artifactFor(platform, arch);
      const declared = manifest.installFiles.find(
        (file: { platform: string; arch?: string }) =>
          file.platform === platform && (file.arch ?? arch) === arch,
      );
      expect(declared).toMatchObject({
        name: `panel.${artifact?.kind}`,
        url: artifact?.url,
        sha256: artifact?.sha256,
      });
    }
    expect(manifest.installFiles).toHaveLength(pinnedArtifacts().length);
  });

  async function prepare(bytes: string, pinned: string) {
    directory = await mkdtemp(path.join(tmpdir(), "craft-bundled-"));
    await mkdir(path.join(directory, "installed-files"));
    await writeFile(path.join(directory, "installed-files", "panel.zip"), bytes);
    return {
      root: path.join(directory, "data"),
      platform: "win32",
      arch: "x64",
      artifact: {
        file: "panel.zip",
        kind: "zip" as const,
        url: "https://github.com/AmbleCode/amble-craft-anything/releases/download/t/panel.zip",
        sha256: createHash("sha256").update(pinned).digest("hex"),
      },
      extract: async (_archive: string, _kind: string, into: string) => {
        await writeFile(path.join(into, cliFileName("win32")), "cli");
      },
    };
  }

  it("is unpacked from disk, once", async () => {
    const options = await prepare("archive", "archive");
    expect(await installBundledPanel(directory, options)).toBe(true);
    expect(
      await readFile(path.join(options.root, CRAFT_ANYTHING_VERSION, cliFileName("win32")), "utf8"),
    ).toBe("cli");
    expect(await installBundledPanel(directory, options)).toBe(false);
  });

  it("is refused when it does not match the pin", async () => {
    const options = await prepare("changed", "archive");
    await expect(installBundledPanel(directory, options)).rejects.toMatchObject({
      code: "CRAFT_CHECKSUM_MISMATCH",
    });
  });

  it("is left alone on an Amble that sent none", async () => {
    const options = await prepare("archive", "archive");
    expect(await installBundledPanel(undefined, options)).toBe(false);
  });
});
