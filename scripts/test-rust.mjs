#!/usr/bin/env node
// Runs the inherited upstream `cargo test` suites against the Amble panel build layout:
// upstream/ + tools/panel/overrides/ai (replacing crates/ai) + overrides/panel + patches.mjs.
//
//   node scripts/test-rust.mjs [--work <dir>] [--target-dir <dir>] [--crates a,b]
//                              [--jobs <n>] [--keep-going] [--list] [--prepare-only]
//
// One cargo process at a time, a bounded number of build jobs and test threads (the defaults keep
// memory use modest; builds are heavy). Exits non-zero when any crate fails; failures are never
// filtered or retried away. Crates that are not run are listed in scripts/rust-crates.mjs.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { addonRoot, prepareAmbleTree } from "./prepare-amble-tree.mjs";
import { EXCLUDED, INCLUDED } from "./rust-crates.mjs";

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name, fallback) => {
  const at = argv.indexOf(name);
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback;
};

const work = path.resolve(value("--work", path.join(addonRoot, ".cargo-test-work")));
const targetDir = path.resolve(value("--target-dir", path.join(work, "target")));
const jobs = value("--jobs", "4");
const threads = value("--test-threads", "4");
const wanted = value("--crates", "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const plan = INCLUDED.filter((entry) => wanted.length === 0 || wanted.includes(entry.crate));

if (flag("--list")) {
  for (const entry of plan) console.log(`run      ${entry.crate}`);
  for (const entry of EXCLUDED) console.log(`excluded ${entry.crate}`);
  process.exit(0);
}

console.log(`preparing the Amble panel layout in ${work}`);
await prepareAmbleTree(work);
if (flag("--prepare-only")) process.exit(0);

// The agent crate's build tests check for the command-line tool beside them before starting a builder.
if (plan.some((entry) => entry.crate === "craft-anything-ai")) {
  const built = spawnSync("cargo", ["build", "-p", "craft-anything-cli", "-j", jobs], {
    cwd: work,
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: targetDir, CARGO_TERM_COLOR: "never" },
  });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const results = [];
for (const entry of plan) {
  console.log(`\n=== cargo test -p ${entry.crate} ===`);
  const started = Date.now();
  const run = spawnSync(
    "cargo",
    ["test", "-p", entry.crate, "--no-fail-fast", "-j", jobs, "--", `--test-threads=${threads}`],
    {
      cwd: work,
      stdio: "inherit",
      env: { ...process.env, CARGO_TARGET_DIR: targetDir, CARGO_TERM_COLOR: "never" },
    },
  );
  results.push({ crate: entry.crate, status: run.status, seconds: (Date.now() - started) / 1000 });
  if (run.status !== 0 && !flag("--keep-going")) break;
}

console.log("\n=== summary ===");
for (const r of results)
  console.log(`${r.status === 0 ? "ok    " : "FAILED"} ${r.crate} (${r.seconds.toFixed(0)}s)`);
const failed = results.filter((r) => r.status !== 0);
process.exit(failed.length || results.length === 0 ? 1 : 0);
