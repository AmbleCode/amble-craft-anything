import os from "node:os";
import path from "node:path";

/** Add-on storage lives beside the host's other state, never inside the plugin package. */
export function dataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.PASEO_HOME?.trim() || path.join(os.homedir(), ".paseo");
  return path.join(home, "plugin-data", "craft-anything");
}
