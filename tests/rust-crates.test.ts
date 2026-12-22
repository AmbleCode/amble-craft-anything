import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { ALL_MEMBERS, EXCLUDED, INCLUDED } from "../scripts/rust-crates.mjs";

const upstream = path.resolve(__dirname, "..", "upstream");

async function workspaceMembers(): Promise<string[]> {
  const members: string[] = [];
  for (const group of ["crates", "apps"])
    for (const dir of await readdir(path.join(upstream, group))) {
      const manifest = path.join(upstream, group, dir, "Cargo.toml");
      try {
        members.push(/^name = "([^"]+)"/mu.exec(await readFile(manifest, "utf8"))![1]);
      } catch {
        // not a crate folder
      }
    }
  members.push("xtask");
  return members;
}

describe("Rust crate classification (scripts/rust-crates.mjs)", () => {
  it("accounts for every upstream workspace member except the Amble-added ones", async () => {
    const members = await workspaceMembers();
    const replacedOrAdded = ["craft-anything-panel"]; // added by tools/panel/overrides/panel
    for (const member of members)
      expect(ALL_MEMBERS, `${member} is neither tested nor excluded; classify it`).toContain(member);
    for (const known of ALL_MEMBERS)
      if (!replacedOrAdded.includes(known))
        expect(members, `${known} no longer exists upstream`).toContain(known);
  });

  it("never lists a crate twice and gives every exclusion a reason", () => {
    expect(new Set(ALL_MEMBERS).size).toBe(ALL_MEMBERS.length);
    for (const entry of EXCLUDED) expect(entry.reason.length, entry.crate).toBeGreaterThan(30);
    for (const entry of INCLUDED) expect(entry.note.length, entry.crate).toBeGreaterThan(5);
  });

  it("tests the override crate and runs the cheap crates before the heavy ones", () => {
    const order = INCLUDED.map((entry: { crate: string }) => entry.crate);
    expect(order).toContain("craft-anything-ai");
    expect(order.indexOf("craft-anything-evidence")).toBeLessThan(order.indexOf("craft-anything-formats"));
    expect(order.indexOf("craft-anything-formats")).toBeLessThan(order.indexOf("craft-anything-engine"));
  });

  it("excludes the UI crate because its tests need the removed AI layer's test double", () => {
    const ui = EXCLUDED.find((entry: { crate: string }) => entry.crate === "craft-anything-ui-egui");
    expect(ui?.reason).toContain("StandIns");
    expect(INCLUDED.map((entry: { crate: string }) => entry.crate)).not.toContain("craft-anything-ui-egui");
  });

  it("is documented crate by crate in docs/test-inheritance.md", async () => {
    const doc = await readFile(path.resolve(__dirname, "..", "docs", "test-inheritance.md"), "utf8");
    for (const crate of ALL_MEMBERS) expect(doc, crate).toContain(crate);
  });
});
