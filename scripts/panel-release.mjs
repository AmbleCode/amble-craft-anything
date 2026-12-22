// Holds the panel archives to the checksums pinned in shared/release.ts.
//
//   node scripts/panel-release.mjs files <dir>   built archives, before they are published
//   gh release view <tag> --json isDraft,assets | node scripts/panel-release.mjs published
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pinnedArtifacts } from "../shared/release.ts";

/** @param {{file:string,sha256:string}[]} pins @param {(file:string)=>string|null} digestOf */
export function mismatches(pins, digestOf) {
  return pins.flatMap(({ file, sha256 }) => {
    if (/^0+$/u.test(sha256)) return [`${file}: no checksum is pinned yet`];
    const found = digestOf(file);
    if (found === sha256) return [];
    return [found ? `${file}: ${found} is not the pinned ${sha256}` : `${file}: missing`];
  });
}

const sha256File = (file) => {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [mode, directory] = process.argv.slice(2);
  let digestOf;
  if (mode === "files" && directory) {
    digestOf = (file) => sha256File(path.join(directory, file));
  } else if (mode === "published") {
    const release = JSON.parse(readFileSync(0, "utf8"));
    if (release.isDraft) throw new Error("The panel release is still a draft.");
    digestOf = (file) =>
      release.assets.find((asset) => asset.name === file)?.digest?.replace(/^sha256:/u, "") ?? null;
  } else {
    throw new Error("Usage: panel-release.mjs files <dir> | published");
  }
  const problems = mismatches(pinnedArtifacts(), digestOf);
  for (const problem of problems) console.error(`REFUSED: ${problem}`);
  if (problems.length) process.exit(1);
  console.log("Every pinned panel archive matches.");
}
