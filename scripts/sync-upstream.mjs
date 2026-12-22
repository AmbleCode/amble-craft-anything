#!/usr/bin/env node
// Copies the pinned upstream Craft Anything source into ./upstream/ (without .git) or checks it.
//
//   node scripts/sync-upstream.mjs          fetch and replace upstream/
//   node scripts/sync-upstream.mjs --check  fail when upstream/ differs from the pinned commit
//
// Network is used only when updating; the baseline is committed so the add-on builds offline from
// that tree plus its reviewed patch series. Set UPSTREAM_SOURCE=<checkout> to copy from an existing
// full/shallow checkout of the pinned commit instead of cloning.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pin = JSON.parse(readFileSync(path.join(root, "UPSTREAM.json"), "utf8"));
const target = path.join(root, "upstream");
const check = process.argv.includes("--check");

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Hash of every file path and its bytes, ignoring .git. */
function treeDigest(directory) {
  const hash = createHash("sha256");
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === ".git") continue;
      const full = path.join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      const stat = statSync(full);
      if (stat.isDirectory()) walk(full, rel);
      else {
        hash.update(rel);
        hash.update("\0");
        hash.update(readFileSync(full));
        hash.update("\0");
      }
    }
  };
  walk(directory, "");
  return hash.digest("hex");
}

if (check) {
  assert.ok(existsSync(target), "upstream/ is missing; run node scripts/sync-upstream.mjs");
  const digest = treeDigest(target);
  assert.equal(
    digest,
    pin.treeDigest,
    "upstream/ differs from the pinned baseline; the baseline is not edited in place",
  );
  console.log(`upstream ${pin.commit.slice(0, 12)} clean (${digest.slice(0, 16)})`);
} else {
  let source = process.env.UPSTREAM_SOURCE;
  let temporary = null;
  if (!source) {
    temporary = mkdtempSync(path.join(tmpdir(), "craft-upstream-"));
    source = path.join(temporary, "repo");
    execFileSync(
      "git",
      [
        "clone",
        "--quiet",
        "--no-checkout",
        "--depth",
        "1",
        "--filter=blob:none",
        `https://github.com/${pin.repository}.git`,
        source,
      ],
      { stdio: "inherit" },
    );
    execFileSync("git", ["-C", source, "fetch", "--quiet", "--depth", "1", "origin", pin.commit], {
      stdio: "inherit",
    });
    execFileSync("git", ["-C", source, "checkout", "--quiet", "--detach", "FETCH_HEAD"], {
      stdio: "inherit",
    });
  }
  try {
    assert.equal(
      git(source, ["rev-parse", "HEAD"]).slice(0, 40),
      pin.commit,
      "source checkout is not the pinned commit",
    );
    const replacement = `${target}.new`;
    rmSync(replacement, { recursive: true, force: true });
    cpSync(source, replacement, {
      recursive: true,
      filter: (from) => path.basename(from) !== ".git",
    });
    rmSync(target, { recursive: true, force: true });
    cpSync(replacement, target, { recursive: true });
    rmSync(replacement, { recursive: true, force: true });
    const digest = treeDigest(target);
    const recordFile = path.join(root, "UPSTREAM.json");
    const record = JSON.parse(readFileSync(recordFile, "utf8"));
    record.treeDigest = digest;
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    console.log(
      `upstream ${pin.commit.slice(0, 12)} copied into ${path.relative(process.cwd(), target)} (${digest.slice(0, 16)})`,
    );
    console.log("Review the upstream diff, then commit upstream/ and UPSTREAM.json together.");
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
}
