import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { mismatches } from "../scripts/panel-release.mjs";
import { CRAFT_ANYTHING_VERSION, pinnedArtifacts } from "../shared/release";

describe("panel release pins", () => {
  const pin = { file: "panel.zip", sha256: "a".repeat(64) };

  it("passes only the exact bytes that were pinned", () => {
    expect(mismatches([pin], () => pin.sha256)).toEqual([]);
    expect(mismatches([pin], () => "b".repeat(64))[0]).toContain("is not the pinned");
    expect(mismatches([pin], () => null)).toEqual(["panel.zip: missing"]);
  });

  it("refuses an archive with no checksum pinned", () => {
    const unpinned = { file: "panel.zip", sha256: "0".repeat(64) };
    expect(mismatches([unpinned], () => unpinned.sha256)).toEqual([
      "panel.zip: no checksum is pinned yet",
    ]);
  });

  it("names the five archives the build makes", () => {
    expect(pinnedArtifacts()).toHaveLength(5);
  });

  it("builds the panel program at the same version the add-on installs", () => {
    const root = path.join(__dirname, "..");
    const cargo = readFileSync(path.join(root, "tools/panel/overrides/panel/Cargo.toml"), "utf8");
    const panel = /^version\s*=\s*"([^"]+)"/mu.exec(cargo.replace(/^\uFEFF/u, ""))?.[1];
    const addon = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
    expect(panel).toBe(addon);
    expect(panel).toBe(CRAFT_ANYTHING_VERSION);
  });
});
