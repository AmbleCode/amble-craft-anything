// scripts/prepare-amble-tree.mjs must stay the same layout tools/panel/build.mjs hands to cargo.
import { readFile, readdir, rm } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { prepareAmbleTree } from "../scripts/prepare-amble-tree.mjs";

const addon = path.resolve(__dirname, "..");

describe("the Amble panel build layout", () => {
  let work: string;
  beforeAll(async () => {
    work = path.join(await mkdtemp(path.join(tmpdir(), "craft-layout-")), "tree");
    await prepareAmbleTree(work);
  }, 120_000);
  afterAll(() => rm(path.dirname(work), { recursive: true, force: true }));

  it("keeps upstream's AI crate and adds the panel crate", async () => {
    const ai = await readFile(path.join(work, "crates", "ai", "Cargo.toml"), "utf8");
    expect(ai).toBe(await readFile(path.join(addon, "upstream/crates/ai/Cargo.toml"), "utf8"));
    expect(await readFile(path.join(work, "apps/craft-anything-panel/Cargo.toml"), "utf8")).toContain(
      'name = "craft-anything-panel"',
    );
  });

  it("draws Amble's mark instead of the unlicensed app icon", async () => {
    const icon = await readFile(path.join(work, "assets/app-icon/craft-anything.svg"), "utf8");
    expect(icon).toBe(await readFile(path.join(addon, "tools/panel/overrides/app-icon.svg"), "utf8"));
  });

  it("repeats the steps build.mjs performs, in the same order", async () => {
    const build = await readFile(path.join(addon, "tools/panel/build.mjs"), "utf8");
    const steps = [
      "cpSync(upstream, work, { recursive: true })",
      'cpSync(path.join(here, "overrides", "panel"), path.join(work, "apps", "craft-anything-panel")',
      "applyPatches(work)",
      '"build", "-p", "craft-anything-panel", "-p", "craft-anything-cli", "--release"',
    ];
    let at = -1;
    for (const step of steps) {
      const next = build.indexOf(step);
      expect(next, step).toBeGreaterThan(at);
      at = next;
    }
  });

  it("builds the panel and its CLI in release mode", async () => {
    const build = await readFile(path.join(addon, "tools/panel/build.mjs"), "utf8");
    expect(build).toContain('"-p", "craft-anything-cli"');
    expect(build).toContain('args[0] = "check"');
  });
});
