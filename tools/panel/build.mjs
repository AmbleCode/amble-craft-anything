#!/usr/bin/env node
// Builds the stripped Craft Anything panel binary from the pinned upstream baseline.
//
//   node tools/panel/build.mjs --work <dir> --out <file> [--check-only]
//
// The upstream baseline in ../../upstream is never modified. It is copied to --work, the reviewed
// overrides and patches are applied there, and cargo builds `craft-anything-panel` from that tree.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyPatches } from "./patches.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const addon = path.resolve(here, "../..");
const upstream = path.join(addon, "upstream");
const value = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : null;
};
const work = value("--work") ? path.resolve(value("--work")) : path.join(addon, ".panel-build");
const out = value("--out") ? path.resolve(value("--out")) : null;
const target = value("--target");
const checkOnly = process.argv.includes("--check-only");

if (!existsSync(path.join(upstream, "Cargo.toml")))
  throw new Error("upstream baseline is missing; run node scripts/sync-upstream.mjs");
if (existsSync(work)) rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
console.log(`copying upstream baseline into ${work}`);
cpSync(upstream, work, { recursive: true });

cpSync(path.join(here, "overrides", "panel"), path.join(work, "apps", "craft-anything-panel"), {
  recursive: true,
});
// The ArtCraft app icon is not open source, so the panel draws Amble's own mark in its place.
cpSync(
  path.join(here, "overrides", "app-icon.svg"),
  path.join(work, "assets", "app-icon", "craft-anything.svg"),
);
applyPatches(work);

// The CLI ships beside the panel: it is the tool server a building agent is handed.
const args = ["build", "-p", "craft-anything-panel", "-p", "craft-anything-cli", "--release"];
if (target) args.push("--target", target);
if (checkOnly) args[0] = "check";
const start = Date.now();
console.log(`cargo ${args.join(" ")}`);
execFileSync("cargo", args, {
  cwd: work,
  stdio: "inherit",
  env: { ...process.env, CARGO_TERM_COLOR: "always" },
});
console.log(`cargo finished in ${((Date.now() - start) / 1000).toFixed(1)}s`);
if (checkOnly) process.exit(0);
const suffix = process.platform === "win32" ? ".exe" : "";
const targetDir = path.join(work, "target");
const builtDir = target ? path.join(targetDir, target, "release") : path.join(targetDir, "release");
if (!out) throw new Error("Pass --out <file>");
mkdirSync(path.dirname(out), { recursive: true });
cpSync(path.join(builtDir, `craft-anything-panel${suffix}`), out);
cpSync(
  path.join(builtDir, `craft-anything-cli${suffix}`),
  path.join(path.dirname(out), `craft-anything-cli${suffix}`),
);
console.log(`wrote ${out} (${readFileSync(out).length} bytes) and the CLI beside it`);
