import { describe, expect, it } from "vitest";
import {
  CRAFT_LABEL,
  INSPECT_VIEWS,
  craftInspect,
  craftInstall,
  craftPanelCommand,
  craftPanelEvents,
  craftRemove,
  craftStatus,
  getCraftAnythingProject,
  openCraftAnythingTarget,
  panelFrame,
  panelInputEvent,
  runCraftAnythingTool,
  statusSchema,
} from "../shared/actions";

const agentTools = [getCraftAnythingProject, openCraftAnythingTarget, runCraftAnythingTool];
const rpcs = [craftStatus, craftInstall, craftRemove, craftInspect, craftPanelCommand, ...agentTools];

describe("contract names", () => {
  it("are unique and use the documented prefixes", () => {
    const names = [...rpcs, craftPanelEvents].map((contract) => contract.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^(craft\.[a-z.]+|[a-z_]+)$/u);
    expect(CRAFT_LABEL).toBe("craft-anything/enabled");
  });

  it("expose agent metadata only on the three workspace-agent tools", () => {
    for (const tool of agentTools) {
      const agent = (tool as { agent?: { title: string; description: string } }).agent;
      expect(agent?.title.length).toBeGreaterThan(5);
      expect(agent?.description.length).toBeGreaterThan(40);
    }
    for (const rpc of [craftStatus, craftInstall, craftRemove, craftInspect, craftPanelCommand])
      expect((rpc as { agent?: unknown }).agent).toBeUndefined();
  });

  it("describe Clean room as the default and deep as owner-only", () => {
    const open = (openCraftAnythingTarget as { agent: { description: string } }).agent.description;
    const run = (runCraftAnythingTool as { agent: { description: string } }).agent.description;
    expect(open).toMatch(/Clean room is the default/u);
    expect(open).toMatch(/owns or may examine/u);
    expect(run).toMatch(/owns or may examine/u);
  });
});

describe("run_craft_anything_tool input", () => {
  const schema = runCraftAnythingTool.input;
  it("defaults to project mode and empty params", () => {
    expect(schema.parse({ projectId: "p", workspaceId: "w", tool: "core_session_show" })).toEqual({
      projectId: "p", workspaceId: "w",
      tool: "core_session_show",
      params: {},
      mode: "project",
    });
  });
  it.each(["core_session_show", "a", "web_site_open", `a${"b".repeat(80)}`])("accepts tool id %s", (tool) => {
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", tool }).success).toBe(true);
  });
  it.each([
    "",
    "Core_session",
    "1abc",
    "core-session",
    "core session",
    "../etc",
    "a;rm",
    `a${"b".repeat(81)}`,
    "--call-tool",
  ])("rejects tool id %j so it can never become a CLI flag or path", (tool) => {
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", tool }).success).toBe(false);
  });
  it("rejects unknown keys, empty workspace ids and unknown modes", () => {
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", tool: "a", extra: 1 }).success).toBe(false);
    expect(schema.safeParse({ projectId: "p", workspaceId: "", tool: "a" }).success).toBe(false);
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", tool: "a", mode: "yolo" }).success).toBe(false);
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", tool: "a", params: [1] }).success).toBe(false);
  });
});

describe("open_craft_anything_target input", () => {
  const schema = openCraftAnythingTarget.input;
  it("defaults to Clean room and does not offer project mode", () => {
    expect(schema.parse({ projectId: "p", workspaceId: "w", path: "https://example.com" }).mode).toBe("clean-room");
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", path: "x", mode: "project" }).success).toBe(false);
  });
  it("bounds the path", () => {
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", path: "" }).success).toBe(false);
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", path: "x".repeat(4097) }).success).toBe(false);
    expect(schema.safeParse({ projectId: "p", workspaceId: "w", path: "x".repeat(4096) }).success).toBe(true);
  });
});

describe("craft.inspect", () => {
  it("offers exactly the five read-only views", () => {
    expect([...INSPECT_VIEWS]).toEqual(["overview", "evidence", "unknowns", "investigation", "journal"]);
    for (const view of INSPECT_VIEWS)
      expect(craftInspect.input.safeParse({ workspaceId: "w", view }).success).toBe(true);
    expect(craftInspect.input.safeParse({ workspaceId: "w", view: "shell" }).success).toBe(false);
  });
  it("does not let the caller name a directory", () => {
    expect(
      craftInspect.input.safeParse({ workspaceId: "w", view: "overview", directory: "/" }).success,
    ).toBe(false);
  });
});

describe("panel events", () => {
  const frame = { type: "frame", seq: 0, width: 1, height: 1, png: "AA==" };
  it("accepts a frame and rejects malformed ones", () => {
    expect(panelFrame.safeParse(frame).success).toBe(true);
    for (const bad of [
      { ...frame, type: "other" },
      { ...frame, seq: -1 },
      { ...frame, seq: 1.5 },
      { ...frame, width: 0 },
      { ...frame, height: -2 },
      { ...frame, png: "" },
      { ...frame, extra: 1 },
    ])
      expect(panelFrame.safeParse(bad).success).toBe(false);
  });

  it("accepts each input kind and bounds the fields a page can send", () => {
    for (const kind of panelInputEvent.shape.kind.options)
      expect(panelInputEvent.safeParse({ kind }).success).toBe(true);
    const ok = (value: object) => panelInputEvent.safeParse({ kind: "text", ...value }).success;
    expect(ok({ text: "x".repeat(1_000_000) })).toBe(true);
    expect(ok({ text: "x".repeat(1_000_001) })).toBe(false);
    expect(ok({ key: "k".repeat(65) })).toBe(false);
    expect(ok({ x: Number.NaN })).toBe(false);
    expect(ok({ x: Number.POSITIVE_INFINITY })).toBe(false);
    expect(ok({ width: 8193 })).toBe(false);
    expect(ok({ width: 0 })).toBe(false);
    expect(ok({ scale: 0.4 })).toBe(false);
    expect(ok({ scale: 3.1 })).toBe(false);
    expect(ok({ scale: 3 })).toBe(true);
    expect(ok({ button: "back" })).toBe(false);
    expect(ok({ path: "p".repeat(4097) })).toBe(false);
    expect(panelInputEvent.safeParse({ kind: "bogus" }).success).toBe(false);
    expect(panelInputEvent.safeParse({ kind: "text", unknown: 1 }).success).toBe(false);
  });

  it("wraps the event in craft.panel.command and answers {ok:true}", () => {
    expect(
      craftPanelCommand.input.safeParse({ workspaceId: "w", event: { kind: "pointerLeave" } }).success,
    ).toBe(true);
    expect(craftPanelCommand.output.safeParse({ ok: true }).success).toBe(true);
    expect(craftPanelCommand.output.safeParse({ ok: false }).success).toBe(false);
  });
});

describe("status", () => {
  it("requires every field", () => {
    const status = {
      installed: false,
      version: null,
      path: null,
      source: null,
      supported: true,
      expectedVersion: "0.2.11",
    };
    expect(statusSchema.safeParse(status).success).toBe(true);
    expect(statusSchema.safeParse({ ...status, source: "network" }).success).toBe(false);
    const { expectedVersion: _drop, ...partial } = status;
    expect(statusSchema.safeParse(partial).success).toBe(false);
  });
  it("takes no input", () => {
    for (const rpc of [craftStatus, craftInstall, craftRemove])
      expect(rpc.input.safeParse({ workspaceId: "w" }).success).toBe(false);
  });
});
