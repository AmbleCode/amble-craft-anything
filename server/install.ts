import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { CRAFT_ANYTHING_VERSION, artifactFor, type ReleaseArtifact } from "../shared/release";
import { findCli } from "./cli";

const run = promisify(execFile);
const MAX_BYTES = 400 * 1024 * 1024;
const ALLOWED_HOSTS = [/^github\.com$/, /(^|\.)githubusercontent\.com$/];

export type CraftInstallCode =
  | "CRAFT_UNSUPPORTED_PLATFORM"
  | "CRAFT_DOWNLOAD_FAILED"
  | "CRAFT_CHECKSUM_MISMATCH"
  | "CRAFT_EXTRACT_FAILED"
  | "CRAFT_CLI_MISSING";

export class CraftInstallError extends Error {
  constructor(
    readonly code: CraftInstallCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}

export type Extractor = (
  archive: string,
  kind: ReleaseArtifact["kind"],
  into: string,
) => Promise<void>;

/** bsdtar ships with Windows 10+ and reads zips; macOS uses ditto; Linux uses tar. */
export const extractArchive: Extractor = async (archive, kind, into) => {
  if (kind === "tar.gz") await run("tar", ["-xzf", archive, "-C", into], { timeout: 300_000 });
  else if (process.platform === "darwin")
    await run("ditto", ["-x", "-k", archive, into], { timeout: 300_000 });
  else {
    // Use Windows' own bsdtar by full path: a GNU tar earlier on PATH (Git Bash) reads "C:" as a remote host.
    const tar =
      process.platform === "win32"
        ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    await run(tar, ["-xf", archive, "-C", into], { timeout: 300_000, windowsHide: true });
  }
};

export interface InstallOptions {
  root: string;
  platform?: string;
  arch?: string;
  fetcher?: typeof fetch;
  extract?: Extractor;
  /** Test seam: replaces the pinned artifact. */
  artifact?: ReleaseArtifact & { url: string };
}

let inflight: Promise<string> | null = null;

/** Downloads the pinned release, verifies its SHA-256, extracts it and returns the CLI path. */
export function installCraftAnything(options: InstallOptions): Promise<string> {
  inflight ??= doInstall(options).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function doInstall(options: InstallOptions): Promise<string> {
  const platform = options.platform ?? process.platform;
  const artifact = options.artifact ?? artifactFor(platform, options.arch ?? process.arch);
  if (!artifact)
    throw new CraftInstallError(
      "CRAFT_UNSUPPORTED_PLATFORM",
      "Craft Anything publishes no build for this computer.",
    );
  const fetcher = options.fetcher ?? fetch;
  const staging = path.join(options.root, `.staging-${randomUUID()}`);
  const archive = path.join(staging, artifact.file);
  const unpacked = path.join(staging, "out");
  await mkdir(unpacked, { recursive: true });
  try {
    let response: Response;
    try {
      response = await fetcher(artifact.url, { redirect: "follow" });
    } catch (error) {
      throw new CraftInstallError("CRAFT_DOWNLOAD_FAILED", (error as Error).message);
    }
    const finalUrl = response.url || artifact.url;
    const hostAllowed = ALLOWED_HOSTS.some((h) => h.test(new URL(finalUrl).hostname));
    if (!response.ok || !response.body || !hostAllowed)
      throw new CraftInstallError("CRAFT_DOWNLOAD_FAILED", `Could not download ${artifact.file}.`);
    const hash = createHash("sha256");
    let size = 0;
    const body = Readable.fromWeb(response.body as never);
    body.on("data", (chunk: Buffer) => {
      size += chunk.length;
      hash.update(chunk);
      if (size > MAX_BYTES) body.destroy(new Error("The download is larger than expected."));
    });
    try {
      await pipeline(body, createWriteStream(archive));
    } catch (error) {
      throw new CraftInstallError("CRAFT_DOWNLOAD_FAILED", (error as Error).message);
    }
    if (hash.digest("hex") !== artifact.sha256)
      throw new CraftInstallError(
        "CRAFT_CHECKSUM_MISMATCH",
        `${artifact.file} does not match the pinned checksum; nothing was installed.`,
      );
    try {
      await (options.extract ?? extractArchive)(archive, artifact.kind, unpacked);
    } catch (error) {
      throw new CraftInstallError("CRAFT_EXTRACT_FAILED", (error as Error).message);
    }
    if (!(await findCli(unpacked, platform)))
      throw new CraftInstallError("CRAFT_CLI_MISSING", "The archive holds no command-line tool.");
    const target = path.join(options.root, CRAFT_ANYTHING_VERSION);
    await rm(target, { recursive: true, force: true });
    await rename(unpacked, target);
    const cli = (await findCli(target, platform)) as string;
    if (process.platform !== "win32" && platform !== "win32") {
      // The CLI beside the panel is the tool server a building agent starts.
      await run("chmod", ["+x", cli]);
      const tools = path.join(path.dirname(cli), "craft-anything-cli");
      await chmod(tools, 0o755).catch(() => {});
    }
    return cli;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function removeCraftAnything(root: string): Promise<void> {
  let names: string[] = [];
  try {
    names = await readdir(root);
  } catch {
    return;
  }
  await Promise.all(
    names.map((name) => rm(path.join(root, name), { recursive: true, force: true })),
  );
}
