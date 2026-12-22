#!/usr/bin/env node
// Lists the tracked files that make up the runnable add-on: package.json plus everything the
// "files" list in package.json names (a file, or a folder and everything tracked under it).
// Tests, docs, scripts, the panel build tooling, lockfiles and CI files are not shipped.
//
//   node scripts/packaged-files.mjs        one path per line
//   node scripts/packaged-files.mjs -z     NUL-separated (used by .github/workflows/release.yml)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string[]} tracked @param {string[]} files */
export function selectPackaged(tracked, files) {
  const entries = files.map((entry) => entry.replace(/^\.\//u, "").replace(/\/+$/u, ""));
  const picked = tracked.filter(
    (name) => name === "package.json" || entries.some((e) => name === e || name.startsWith(`${e}/`)),
  );
  return [...new Set(picked)].sort();
}

export function packagedFiles(directory = root) {
  const pkg = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
  const tracked = execFileSync("git", ["-C", directory, "ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  return selectPackaged(tracked, pkg.files ?? []);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = packagedFiles();
  process.stdout.write(process.argv.includes("-z") ? list.join("\0") + "\0" : list.join("\n") + "\n");
}
