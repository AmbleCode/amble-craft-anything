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

  it("replaces crates/ai with the override and adds the panel crate", async () => {
    const manifest = await readFile(path.join(work, "crates", "ai", "Cargo.toml"), "utf8");
    expect(manifest).toBe(await readFile(path.join(addon, "tools/panel/overrides/ai/Cargo.toml"), "utf8"));
    expect(await readdir(path.join(work, "crates", "ai", "src"))).toEqual(["lib.rs"]);
    expect(await readFile(path.join(work, "apps/craft-anything-panel/Cargo.toml"), "utf8")).toContain(
      'name = "craft-anything-panel"',
    );
    // the workspace picks up both without editing Cargo.toml
    const workspace = await readFile(path.join(work, "Cargo.toml"), "utf8");
    expect(workspace).toContain('members = ["crates/*", "apps/*", "xtask"]');
    expect(workspace).toContain('craft-anything-ai = { path = "crates/ai" }');
  });

  it("adds the Amble-first Rust tests to the test copy only", async () => {
    expect(await readdir(path.join(work, "crates", "ai", "tests"))).toEqual(["no_ai.rs"]);
    expect(await readdir(path.join(addon, "tools/panel/overrides/ai"))).not.toContain("tests");
  });

  it("has applied the patches", async () => {
    expect(await readFile(path.join(work, "crates/ui-egui/src/state.rs"), "utf8")).toContain(
      "screen: Screen::Workbench,",
    );
  });

  it("repeats the steps build.mjs performs, in the same order", async () => {
    const build = await readFile(path.join(addon, "tools/panel/build.mjs"), "utf8");
    const steps = [
      "cpSync(upstream, work, { recursive: true })",
      'rmSync(path.join(work, "crates", "ai")',
      'cpSync(path.join(here, "overrides", "ai"), path.join(work, "crates", "ai")',
      'cpSync(path.join(here, "overrides", "panel"), path.join(work, "apps", "craft-anything-panel")',
      "applyPatches(work)",
      '"build", "-p", "craft-anything-panel", "--release"',
    ];
    let at = -1;
    for (const step of steps) {
      const next = build.indexOf(step);
      expect(next, step).toBeGreaterThan(at);
      at = next;
    }
  });

  it("builds only the panel crate, in release mode, with the pinned upstream untouched", async () => {
    const build = await readFile(path.join(addon, "tools/panel/build.mjs"), "utf8");
    expect(build).toContain('const args = ["build", "-p", "craft-anything-panel", "--release"]');
    expect(build).toContain('args[0] = "check"');
  });
});
