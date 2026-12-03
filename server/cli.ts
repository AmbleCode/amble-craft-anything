import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { CRAFT_ANYTHING_VERSION, artifactFor, cliFileName } from "../shared/release";
import type { CraftStatus } from "../shared/actions";

const run = promisify(execFile);

export async function findCli(
  root: string,
  platform: string = process.platform,
): Promise<string | null> {
  const name = cliFileName(platform);
  const queue = [root];
  for (let visited = 0; queue.length && visited < 2000; visited++) {
    const directory = queue.shift() as string;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isFile() && entry.name === name) return full;
      if (entry.isDirectory()) queue.push(full);
    }
  }
  return null;
}

export async function cliVersion(command: string): Promise<string | null> {
  try {
    const { stdout } = await run(command, ["--version"], { timeout: 15_000, windowsHide: true });
    return /(\d+\.\d+\.\d+\S*)/.exec(stdout)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function onPath(platform: string): Promise<string | null> {
  const name = cliFileName(platform);
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!directory) continue;
    const candidate = path.join(directory, name);
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

/** The add-on's own verified copy wins; a CLI the person installed themselves is the fallback. */
export async function resolveCli(
  installRoot: string,
  platform = process.platform,
): Promise<{ path: string; source: "add-on" | "path" } | null> {
  const own = await findCli(installRoot, platform);
  if (own) return { path: own, source: "add-on" };
  const external = await onPath(platform);
  return external ? { path: external, source: "path" } : null;
}

export async function readStatus(installRoot: string): Promise<CraftStatus> {
  const supported = artifactFor(process.platform, process.arch) !== null;
  const found = await resolveCli(installRoot);
  const version = found ? await cliVersion(found.path) : null;
  return {
    installed: Boolean(found && version),
    version,
    path: found?.path ?? null,
    source: found?.source ?? null,
    supported,
    expectedVersion: CRAFT_ANYTHING_VERSION,
  };
}
