// Builds the Amble panel source layout from the pinned upstream baseline without running cargo.
//
// This repeats the copy steps of tools/panel/build.mjs (copy upstream, add apps/craft-anything-panel, replace the app icon, apply tools/panel/patches.mjs). tests/build-layout.test.ts
// fails if build.mjs stops performing the same steps, so the two cannot drift apart silently.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const addonRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} work Directory to (re)create. @param {string} [addon] */
export async function prepareAmbleTree(work, addon = addonRoot) {
  const upstream = path.join(addon, "upstream");
  if (!existsSync(path.join(upstream, "Cargo.toml")))
    throw new Error("upstream baseline is missing; run node scripts/sync-upstream.mjs");
  const { applyPatches } = await import(
    pathToFileURL(path.join(addon, "tools", "panel", "patches.mjs")).href
  );
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  cpSync(upstream, work, { recursive: true });
  const overrides = path.join(addon, "tools", "panel", "overrides");
  cpSync(path.join(overrides, "panel"), path.join(work, "apps", "craft-anything-panel"), {
    recursive: true,
  });
  cpSync(path.join(overrides, "app-icon.svg"), path.join(work, "assets/app-icon/craft-anything.svg"));
  applyPatches(work);
  return work;
}
