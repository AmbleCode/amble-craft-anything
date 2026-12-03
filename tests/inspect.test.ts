import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inspectProject } from "../server/inspect";

describe("inspectProject", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "craft-inspect-"));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("reports a missing project without running the tool or creating the folder", async () => {
    // The CLI would create craft-anything.cany; a nonexistent command proves it never runs.
    const result = await inspectProject({
      cli: path.join(directory, "does-not-exist"),
      workspaceDirectory: directory,
      view: "overview",
    });
    expect(result).toEqual({ exists: false, data: null });
    expect(await readdir(directory)).toEqual([]);
  });
});
