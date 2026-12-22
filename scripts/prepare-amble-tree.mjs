// Builds the Amble panel source layout from the pinned upstream baseline without running cargo.
//
// This repeats the copy steps of tools/panel/build.mjs (copy upstream, replace crates/ai with the
// override, add apps/craft-anything-panel, apply tools/panel/patches.mjs). tests/build-layout.test.ts
// fails if build.mjs stops performing the same steps, so the two cannot drift apart silently.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const addonRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} work Directory to (re)create. @param {string} [addon] */
export async function prepareAmbleTree(work, addon = addonRoot, { withAmbleTests = true } = {}) {
  const upstream = path.join(addon, "upstream");
  if (!existsSync(path.join(upstream, "Cargo.toml")))
    throw new Error("upstream baseline is missing; run node scripts/sync-upstream.mjs");
  const { applyPatches } = await import(
    pathToFileURL(path.join(addon, "tools", "panel", "patches.mjs")).href
  );
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  cpSync(upstream, work, { recursive: true });
  rmSync(path.join(work, "crates", "ai"), { recursive: true, force: true });
  const overrides = path.join(addon, "tools", "panel", "overrides");
  cpSync(path.join(overrides, "ai"), path.join(work, "crates", "ai"), { recursive: true });
  cpSync(path.join(overrides, "panel"), path.join(work, "apps", "craft-anything-panel"), {
    recursive: true,
  });
  applyPatches(work);
  // Amble-first Rust tests for the override live outside it and are only added to the test copy.
  const ambleTests = path.join(addon, "tests", "rust", "ai");
  if (withAmbleTests && existsSync(ambleTests))
    cpSync(ambleTests, path.join(work, "crates", "ai", "tests"), { recursive: true });
  return work;
}
