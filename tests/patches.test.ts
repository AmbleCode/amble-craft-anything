// Every reviewed source transformation in tools/panel/patches.mjs must still find its exact anchor
// in the pinned upstream baseline, exactly once, and leave the tree changed.
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const addon = path.resolve(__dirname, "..");
const upstream = path.join(addon, "upstream");
const patchesUrl = pathToFileURL(path.join(addon, "tools", "panel", "patches.mjs")).href;

interface Anchor {
  file: string;
  occurrences: number;
  anchor: string;
}

describe("tools/panel/patches.mjs against the pinned upstream", () => {
  let work: string;
  beforeEach(async () => {
    work = await mkdtemp(path.join(tmpdir(), "craft-patches-"));
    await cp(path.join(upstream, "crates", "ui-egui", "src"), path.join(work, "crates", "ui-egui", "src"), {
      recursive: true,
    });
  });
  afterEach(() => rm(work, { recursive: true, force: true }));

  /** Applies the patches while recording, per patch, how often its anchor occurs in the file. */
  async function applyRecording(root: string): Promise<Anchor[]> {
    const { applyPatches } = await import(`${patchesUrl}?${Math.random()}`);
    const recorded: Anchor[] = [];
    const original = String.prototype.replace;
    // patches.mjs calls before.replace(from, to) with a string anchor; observe those calls only.
    String.prototype.replace = function (this: string, pattern: unknown, replacement: unknown) {
      if (typeof pattern === "string" && typeof replacement === "string" && pattern.length > 20) {
        let occurrences = 0;
        for (let at = this.indexOf(pattern); at !== -1; at = this.indexOf(pattern, at + pattern.length))
          occurrences += 1;
        recorded.push({ file: "", occurrences, anchor: pattern });
      }
      return original.call(this, pattern as never, replacement as never);
    } as typeof String.prototype.replace;
    try {
      applyPatches(root);
    } finally {
      String.prototype.replace = original;
    }
    return recorded;
  }

  it("applies every patch to the pinned upstream without a missing anchor", async () => {
    await expect(applyRecording(work)).resolves.toBeDefined();
  });

  it("finds each anchor exactly once (a second occurrence would be silently left unpatched)", async () => {
    const anchors = await applyRecording(work);
    const source = await readFile(path.join(addon, "tools", "panel", "patches.mjs"), "utf8");
    // one recorded anchor per replace(...) call in the source
    const calls = source.split("\n").filter((line) => /^\s{2}replace\(\s*$/u.test(line)).length;
    expect(calls).toBeGreaterThanOrEqual(9);
    expect(anchors.length).toBe(calls);
    for (const entry of anchors)
      expect(entry.occurrences, `anchor appears ${entry.occurrences}x: ${entry.anchor.slice(0, 70)}`).toBe(1);
  });

  it("changes the tree in the documented ways", async () => {
    await applyRecording(work);
    const ui = (name: string) => readFile(path.join(work, "crates", "ui-egui", "src", name), "utf8");
    const lib = await ui("lib.rs");
    expect(lib).toContain("settings.first_run_done = true;");
    expect(lib).toContain("craft_anything_engine::Mode::Experienced");
    expect(lib).toContain("if false {");
    const state = await ui("state.rs");
    expect(state).toContain("screen: Screen::Workbench,");
    expect(state).toContain("bottom: BottomTab::Jobs,");
    const settings = await ui("settings_ui.rs");
    expect(settings).not.toContain('(SettingsTab::Ai, "bot", "AI")');
    expect(settings).not.toContain('(SettingsTab::Builds, "hammer", "Builds")');
    const bench = await ui("workbench.rs");
    expect(bench).toContain('let tabs = vec![("activity", jobs_title.as_str()), ("terminal", "Log")];');
    expect(bench).not.toContain('("bot", "Agent")');
    const title = await ui("titlebar.rs");
    expect(title).toContain('"Amble Craft Anything"');
    expect(title).toContain("Since Amble Craft Anything opened.");
    expect(title).not.toContain("app_icon(22.0");
  });

  it("fails loudly when an anchor is gone, so an upstream bump cannot slip through", async () => {
    const { applyPatches } = await import(`${patchesUrl}?second`);
    applyPatches(work);
    // The anchors were consumed by the first run; a second run on the patched tree must throw.
    expect(() => applyPatches(work)).toThrow(/patch anchor not found/u);
  });

  it("never edits the baseline itself", async () => {
    const before = await readFile(path.join(upstream, "crates", "ui-egui", "src", "state.rs"), "utf8");
    await applyRecording(work);
    expect(await readFile(path.join(upstream, "crates", "ui-egui", "src", "state.rs"), "utf8")).toBe(before);
  });
});
