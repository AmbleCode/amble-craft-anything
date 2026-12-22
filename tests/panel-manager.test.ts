import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeChild } from "./support/child-process";

const spawned = vi.hoisted(() => ({ children: [] as unknown[], calls: [] as unknown[][] }));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { FakeChild: Child } = await import("./support/child-process");
  return {
    ...actual,
    spawn: vi.fn((...args: unknown[]) => {
      const child = new Child();
      spawned.children.push(child);
      spawned.calls.push(args);
      return child;
    }),
  };
});

import { PanelManager } from "../server/panel";
import { cliFileName } from "../shared/release";

const frame = (seq: number) => ({ type: "frame", seq, width: 10, height: 10, png: "AAAA" });
const children = () => spawned.children as FakeChild[];
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("PanelManager", () => {
  let root: string;
  let manager: PanelManager;
  beforeEach(async () => {
    spawned.children.length = 0;
    spawned.calls.length = 0;
    root = await mkdtemp(path.join(tmpdir(), "craft-panel-"));
    await mkdir(path.join(root, "1.0.0"), { recursive: true });
    await writeFile(path.join(root, "1.0.0", cliFileName(process.platform)), "x");
    manager = new PanelManager(root);
  });
  afterEach(async () => {
    manager.dispose();
    await rm(root, { recursive: true, force: true });
  });

  it("starts the panel on the workspace's project folder with a fixed size and the add-on config dir", async () => {
    await manager.ensure("w", "/work/space");
    const [command, args, options] = spawned.calls[0] as [string, string[], { env: Record<string, string>; windowsHide: boolean }];
    expect(command).toBe(path.join(root, "1.0.0", cliFileName(process.platform)));
    expect(args).toEqual([
      "--project",
      path.join("/work/space", "craft-anything.cany"),
      "--projects-dir",
      path.join("/work/space", "craft-anything"),
      "--width",
      "1280",
      "--height",
      "820",
      "--scale",
      "1",
    ]);
    expect(options.env.CRAFT_ANYTHING_CONFIG_DIR).toBe(path.join(root, "config"));
    expect(options.windowsHide).toBe(true);
  });

  it("keeps one process per workspace while it lives and starts a new one after it exits", async () => {
    await manager.ensure("w", "/a");
    await manager.ensure("w", "/a");
    expect(children()).toHaveLength(1);
    await manager.ensure("other", "/b");
    expect(children()).toHaveLength(2);
    children()[0].emit("exit", 0, null);
    await manager.ensure("w", "/a");
    expect(children()).toHaveLength(3);
  });

  it("passes copy and web link requests on, and nothing else", async () => {
    const events: unknown[] = [];
    const abort = new AbortController();
    const streaming = manager.stream("w", "/a", (event) => events.push(event), abort.signal);
    await expect.poll(() => children().length).toBe(1);
    await tick();
    for (const line of [
      { type: "copy", text: "abc" },
      { type: "openUrl", url: "https://example.com" },
      { type: "openUrl", url: "file:///etc/passwd" },
    ])
      children()[0].stdout.write(`${JSON.stringify(line)}\n`);
    await expect.poll(() => events.length).toBe(2);
    await tick();
    expect(events).toEqual([
      { type: "copy", text: "abc" },
      { type: "openUrl", url: "https://example.com" },
    ]);
    abort.abort();
    await streaming;
  });

  it("starts one process when calls arrive together", async () => {
    await Promise.all([manager.ensure("w", "/a"), manager.ensure("w", "/a")]);
    expect(children()).toHaveLength(1);
  });

  it("translates input events into the one-line JSON commands the binary reads", async () => {
    await manager.command("w", "/a", { kind: "resize", width: 800, height: 600, scale: 2 });
    await manager.command("w", "/a", { kind: "open", path: "/some/file" });
    await manager.command("w", "/a", { kind: "pointerDown", x: 3, y: 4, button: "primary" });
    expect(children()[0].lines).toEqual([
      { type: "resize", width: 800, height: 600, scale: 2 },
      { type: "open", path: "/some/file" },
      { type: "input", event: { kind: "pointerDown", x: 3, y: 4, button: "primary" } },
    ]);
  });

  it("streams valid frames, replays the last frame to a late listener, and ignores noise", async () => {
    const seen: unknown[] = [];
    const abort = new AbortController();
    const streaming = manager.stream("w", "/a", (f) => seen.push(f), abort.signal);
    await tick();
    const child = children()[0];
    child.emitLine("log line that is not json");
    child.emitLine("{broken json");
    child.emitLine(JSON.stringify({ type: "frame", seq: -1, width: 1, height: 1, png: "x" }));
    child.emitLine(JSON.stringify({ ...frame(1), extra: true }));
    child.emitLine(JSON.stringify(frame(2)));
    await tick();
    expect(seen).toEqual([frame(2)]);

    const late: unknown[] = [];
    const lateAbort = new AbortController();
    const lateStreaming = manager.stream("w", "/a", (f) => late.push(f), lateAbort.signal);
    await tick();
    expect(late).toEqual([frame(2)]);
    child.emitLine(JSON.stringify(frame(3)));
    await tick();
    expect(seen).toEqual([frame(2), frame(3)]);
    expect(late).toEqual([frame(2), frame(3)]);

    abort.abort();
    lateAbort.abort();
    await Promise.all([streaming, lateStreaming]);
    child.emitLine(JSON.stringify(frame(4)));
    await tick();
    expect(seen).toHaveLength(2);
  });

  it("ends the stream when the panel process exits", async () => {
    const streaming = manager.stream("w", "/a", () => undefined, new AbortController().signal);
    await tick();
    children()[0].emit("exit", 1, null);
    await expect(streaming).resolves.toBeUndefined();
  });

  it("refuses commands once the process has stopped, and restarts on the next ensure", async () => {
    await manager.ensure("w", "/a");
    children()[0].emit("exit", 1, null);
    // command() starts a fresh process rather than writing to a dead one
    await manager.command("w", "/a", { kind: "text", text: "hi" });
    expect(children()).toHaveLength(2);
    expect(children()[1].lines).toEqual([{ type: "input", event: { kind: "text", text: "hi" } }]);
  });

  it("says to install the panel when no binary exists", async () => {
    const empty = new PanelManager(path.join(root, "nothing-here"));
    const savedPath = process.env.PATH;
    process.env.PATH = "";
    try {
      await expect(empty.ensure("w", "/a")).rejects.toThrow("Install the Craft Anything panel first.");
    } finally {
      process.env.PATH = savedPath;
    }
  });

  it("asks the process to shut down and kills it on dispose", async () => {
    await manager.ensure("w", "/a");
    const child = children()[0];
    manager.dispose();
    expect(child.lines).toContainEqual({ type: "shutdown" });
    expect(child.killed).toBe(true);
    await manager.ensure("w", "/a");
    expect(children()).toHaveLength(2);
  });
});
