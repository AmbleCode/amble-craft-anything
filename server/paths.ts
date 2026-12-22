import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ADDON_ID = "craft-anything";

function expandHome(input: string): string {
  if (input === "~") return os.homedir();
  if (input.startsWith("~/")) return path.join(os.homedir(), input.slice(2));
  return input;
}

/**
 * The host's home folder, resolved the way the host does (app/packages/server/src/server/
 * amble-home.ts): AMBLE_HOME, then the older LYRE_HOME and PASEO_HOME, otherwise ~/.amble
 * (or an existing ~/.lyre-foundation from before the rename).
 */
export function hostHome(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.AMBLE_HOME ?? env.LYRE_HOME ?? env.PASEO_HOME;
  if (raw !== undefined) return path.resolve(expandHome(raw));
  const current = path.join(os.homedir(), ".amble");
  if (existsSync(current)) return current;
  const previous = path.join(os.homedir(), ".lyre-foundation");
  return existsSync(previous) ? previous : current;
}

/** Add-on storage lives beside the host's other plugin data, never inside the plugin package. */
export function dataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(hostHome(env), "plugin-data", ADDON_ID);
}

/** Where earlier versions kept the same data: the old Paseo-named home. */
export function legacyDataDirectories(env: NodeJS.ProcessEnv = process.env): string[] {
  const homes = [env.PASEO_HOME?.trim() ? path.resolve(expandHome(env.PASEO_HOME.trim())) : null];
  homes.push(path.join(os.homedir(), ".paseo"));
  const target = path.resolve(dataDirectory(env));
  return [...new Set(homes.filter((home): home is string => home !== null))]
    .map((home) => path.join(home, "plugin-data", ADDON_ID))
    .filter((dir) => path.resolve(dir) !== target);
}

export interface MigrationResult {
  status: "copied" | "not-needed" | "no-legacy-data" | "failed";
  from?: string;
  error?: string;
}

/**
 * One-time copy of data from the legacy location into `target`. It copies (the old folder stays),
 * runs only while `target` does not exist so it never overwrites or merges into data already
 * there, and never throws: a failure is logged and the add-on carries on. Running it again is a
 * no-op once `target` exists.
 */
export function migrateLegacyData(
  target: string,
  legacy: readonly string[],
  log: (message: string) => void = (message) => console.warn(`[craft-anything] ${message}`),
): MigrationResult {
  try {
    if (existsSync(target)) return { status: "not-needed" };
    const from = legacy.find((dir) => existsSync(dir));
    if (!from) return { status: "no-legacy-data" };
    const staging = `${target}.migrating-${process.pid}`;
    try {
      rmSync(staging, { recursive: true, force: true });
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(from, staging, { recursive: true, force: false, errorOnExist: false });
      renameSync(staging, target);
    } catch (error) {
      rmSync(staging, { recursive: true, force: true });
      throw error;
    }
    log(`copied existing data from ${from} to ${target}; the old copy was left in place`);
    return { status: "copied", from };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      log(`could not copy existing data to ${target}: ${message}`);
    } catch {
      // logging must not fail the add-on either
    }
    return { status: "failed", error: message };
  }
}
