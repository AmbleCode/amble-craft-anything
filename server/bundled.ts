import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { CRAFT_ANYTHING_VERSION, artifactFor } from "../shared/release";
import { findCli } from "./cli";
import { installCraftAnything, type InstallOptions } from "./install";

/**
 * Amble downloads this computer's panel archive while it installs the add-on (`installFiles` in
 * amble-plugin.json). Unpack that local copy, with the same checksum check as a download. Returns
 * false when there is none (an older Amble) or this version is already unpacked.
 */
export async function installBundledPanel(
  pluginDirectory: string | undefined,
  options: InstallOptions,
): Promise<boolean> {
  const artifact =
    options.artifact ??
    artifactFor(options.platform ?? process.platform, options.arch ?? process.arch);
  if (!pluginDirectory || !artifact) return false;
  const archive = path.join(pluginDirectory, "installed-files", `panel.${artifact.kind}`);
  if (!existsSync(archive)) return false;
  if (await findCli(path.join(options.root, CRAFT_ANYTHING_VERSION), options.platform))
    return false;
  const fromDisk = (async () => {
    const response = new Response(Readable.toWeb(createReadStream(archive)) as ReadableStream);
    Object.defineProperty(response, "url", { value: artifact.url });
    return response;
  }) as typeof fetch;
  await installCraftAnything({ ...options, fetcher: fromDisk });
  return true;
}
