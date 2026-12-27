import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createExecFileMock } from "./support/child-process";

const exec = vi.hoisted(() => ({ current: null as null | ReturnType<typeof createExecFileMock> }));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { createExecFileMock: make } = await import("./support/child-process");
  exec.current = make();
  return { ...actual, execFile: exec.current.execFile, spawn: vi.fn() };
});

import contribute from "../index.server";
import {
  craftAgentGet,
  craftAgentSet,
  craftAnswerQuestion,
  craftApprovals,
  craftContinueProject,
  craftManageProject,
  craftQuestions,
  craftSelectTarget,
  craftInspect,
  craftInstall,
  craftOpenTarget,
  craftPanelCommand,
  craftPanelEvents,
  craftProject,
  craftProjects,
  craftRemove,
  craftStartMake,
  craftStatus,
  craftStopMake,
  craftWorkbench,
  getCraftAnythingProject,
  openCraftAnythingTarget,
  runCraftAnythingTool,
  craftProjectFacts,
  craftPreview,
  craftPlay,
  craftPinsList,
  craftPinEstimate,
  craftPinCreate,
  craftPinOpen,
  craftPinStop,
  craftPinRename,
  craftPinDelete,
  craftAddReferences,
  craftAddNote,
  craftSettingsGet,
  craftSettingsSet,
  craftEnginesList,
  craftEnginesInstall,
  craftEnginesOpenApp,
  craftEnginesStopAnalysis,
  craftPluginsList,
  craftPluginsAdd,
  craftPluginsRemove,
  craftPluginsRefresh,
  craftBuildBudget,
  craftCommandLimit,
  craftProjectAssets,
  craftGameScan,
  craftGameList,
  craftGameExport,
  craftGameExtract,
} from "../shared/actions";
import { CRAFT_ANYTHING_VERSION, cliFileName } from "../shared/release";

type Handler = (input: any, context: any) => Promise<any>;

function setup() {
  const handlers = new Map<string, Handler>();
  const server = {
    handle: (contract: { name: string }, fn: Handler) => handlers.set(contract.name, fn),
  };
  const cleanup = contribute(server as never) as () => void;
  return { handlers, cleanup };
}

describe("workspace agent tools and the --call-tool bridge", () => {
  let home: string;
  let workspace: string;
  let cliPath: string;
  const saved: Record<string, string | undefined> = {};
  const KEYS = ["AMBLE_HOME", "LYRE_HOME", "PASEO_HOME", "HOME", "USERPROFILE"];
  const mock = () => exec.current!;

  const hostFor = (directory: string | null, refreshed: string | null = null) => ({
    workspaces: {
      ref: (id: string) => ({
        id,
        directory,
        refresh: async () => (refreshed ? { workspaceDirectory: refreshed } : null),
      }),
    },
  });

  async function installFakeCli() {
    const dir = path.join(home, "plugin-data", "craft-anything", CRAFT_ANYTHING_VERSION);
    await mkdir(dir, { recursive: true });
    cliPath = path.join(dir, cliFileName(process.platform));
    await writeFile(cliPath, "not a real binary");
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), "craft-tools-home-"));
    workspace = await mkdtemp(path.join(tmpdir(), "craft-tools-ws-"));
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    // A separate, empty user home so nothing is ever read from or copied out of the real one.
    const user = await mkdtemp(path.join(tmpdir(), "craft-tools-user-"));
    process.env.HOME = user;
    process.env.USERPROFILE = user;
    process.env.AMBLE_HOME = home;
    mock().reset();
  });
  afterEach(async () => {
    await rm(process.env.HOME!, { recursive: true, force: true });
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    await rm(home, { recursive: true, force: true });
    await rm(workspace, { recursive: true, force: true });
  });

  it("registers a handler for every contract the add-on declares", () => {
    const { handlers, cleanup } = setup();
    expect([...handlers.keys()].sort()).toEqual(
      [
        craftStatus,
        craftAgentGet,
        craftAgentSet,
        craftInstall,
        craftRemove,
        craftInspect,
        craftWorkbench,
        craftProjects,
        craftProject,
        craftAnswerQuestion,
        craftApprovals,
        craftContinueProject,
        craftManageProject,
        craftQuestions,
        craftSelectTarget,
        craftStartMake,
        craftStopMake,
        craftOpenTarget,
        craftPanelEvents,
        craftPanelCommand,
        getCraftAnythingProject,
        openCraftAnythingTarget,
        runCraftAnythingTool,
        craftProjectFacts,
        craftPreview,
        craftPlay,
        craftPinsList,
        craftPinEstimate,
        craftPinCreate,
        craftPinOpen,
        craftPinStop,
        craftPinRename,
        craftPinDelete,
        craftAddReferences,
        craftAddNote,
        craftSettingsGet,
        craftSettingsSet,
        craftEnginesList,
        craftEnginesInstall,
        craftEnginesOpenApp,
        craftEnginesStopAnalysis,
        craftPluginsList,
        craftPluginsAdd,
        craftPluginsRemove,
        craftPluginsRefresh,
        craftBuildBudget,
        craftCommandLimit,
        craftProjectAssets,
        craftGameScan,
        craftGameList,
        craftGameExport,
        craftGameExtract,
      ]
        .map((contract) => contract.name)
        .sort(),
    );
    cleanup();
  });

  describe("run_craft_anything_tool", () => {
    it("calls the installed CLI with --call-tool, the project folder and JSON params", async () => {
      await installFakeCli();
      mock().respondWith(() => JSON.stringify({ ok: true, rows: [1, 2] }));
      const { handlers, cleanup } = setup();
      const result = await handlers.get("run_craft_anything_tool")!(
        { workspaceId: "w1", tool: "core_session_show", params: { a: 1 }, mode: "project" },
        { amble: hostFor(workspace) },
      );
      expect(result).toEqual({ result: { ok: true, rows: [1, 2] } });
      expect(mock().calls).toHaveLength(1);
      const [call] = mock().calls;
      expect(call.command).toBe(cliPath);
      expect(call.args).toEqual([
        "--call-tool",
        "core_session_show",
        "--project",
        path.join(workspace, "craft-anything.cany"),
        "--params",
        JSON.stringify({ a: 1 }),
      ]);
      expect(call.options.timeout).toBe(120_000);
      expect(call.options.windowsHide).toBe(true);
      expect(call.options.maxBuffer).toBe(16 * 1024 * 1024);
      expect((call.options.env as Record<string, string>).CRAFT_ANYTHING_CONFIG_DIR).toBe(
        path.join(home, "plugin-data", "craft-anything", "config"),
      );
      cleanup();
    });

    it.each(["clean-room", "deep"] as const)("passes --mode %s through", async (mode) => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      await handlers.get("run_craft_anything_tool")!(
        { workspaceId: "w1", tool: "core_unknowns_show", params: {}, mode },
        { amble: hostFor(workspace) },
      );
      expect(mock().calls[0].args.slice(-2)).toEqual(["--mode", mode]);
      cleanup();
    });

    it("turns a string {error} printed by the CLI into a thrown error with that text", async () => {
      await installFakeCli();
      mock().respondWith(() => JSON.stringify({ error: "plain failure" }));
      const { handlers, cleanup } = setup();
      await expect(
        handlers.get("run_craft_anything_tool")!(
          { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
          { amble: hostFor(workspace) },
        ),
      ).rejects.toThrow("plain failure");
      cleanup();
    });

    it("reports the message of a structured {error} printed by the CLI", async () => {
      await installFakeCli();
      mock().respondWith(() =>
        JSON.stringify({ error: { code: "invalid", message: "nope", retryable: false } }),
      );
      const { handlers, cleanup } = setup();
      await expect(
        handlers.get("run_craft_anything_tool")!(
          { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
          { amble: hostFor(workspace) },
        ),
      ).rejects.toThrow("nope");
      cleanup();
    });

    it("adds the remediation to a structured error and never prints [object Object]", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      const call = () =>
        handlers.get("run_craft_anything_tool")!(
          { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
          { amble: hostFor(workspace) },
        );
      mock().respondWith(() => JSON.stringify({ error: { message: "nope", remediation: "Try x." } }));
      await expect(call()).rejects.toThrow("nope Try x.");
      mock().respondWith(() => JSON.stringify({ error: { code: "invalid" } }));
      await expect(call()).rejects.toThrow('{"code":"invalid"}');
      cleanup();
    });

    it("rejects output that is not JSON", async () => {
      await installFakeCli();
      mock().respondWith(() => "panic: not json");
      const { handlers, cleanup } = setup();
      await expect(
        handlers.get("run_craft_anything_tool")!(
          { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
          { amble: hostFor(workspace) },
        ),
      ).rejects.toThrow(SyntaxError);
      cleanup();
    });

    it("asks for the panel to be installed when no CLI exists", async () => {
      const { handlers, cleanup } = setup();
      const savedPath = process.env.PATH;
      process.env.PATH = "";
      try {
        await expect(
          handlers.get("run_craft_anything_tool")!(
            { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
            { amble: hostFor(workspace) },
          ),
        ).rejects.toThrow("Install the Craft Anything panel first.");
      } finally {
        process.env.PATH = savedPath;
      }
      expect(mock().calls).toHaveLength(0);
      cleanup();
    });

    it("takes the folder from the host's workspace record, falling back to a refresh", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      await handlers.get("run_craft_anything_tool")!(
        { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
        { amble: hostFor(null, workspace) },
      );
      expect(mock().calls[0].args[3]).toBe(path.join(workspace, "craft-anything.cany"));
      await expect(
        handlers.get("run_craft_anything_tool")!(
          { workspaceId: "w1", tool: "x_y", params: {}, mode: "project" },
          { amble: hostFor(null, null) },
        ),
      ).rejects.toThrow("This workspace has no folder on this computer.");
      cleanup();
    });
  });

  describe("open_craft_anything_target", () => {
    it("opens a website as a visitor with web_site_open in the requested mode", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      const out = await handlers.get("open_craft_anything_target")!(
        { workspaceId: "w1", path: "https://example.com/app", mode: "clean-room" },
        { amble: hostFor(workspace) },
      );
      expect(out).toHaveProperty("result");
      const [call] = mock().calls;
      expect(call.args.slice(0, 2)).toEqual(["--call-tool", "web_site_open"]);
      expect(JSON.parse(call.args[call.args.indexOf("--params") + 1])).toEqual({
        url: "https://example.com/app",
      });
      expect(call.args.slice(-2)).toEqual(["--mode", "clean-room"]);
      cleanup();
    });

    it("refuses a local path in Clean room without running anything", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      await expect(
        handlers.get("open_craft_anything_target")!(
          { workspaceId: "w1", path: "C:/Program Files/App", mode: "clean-room" },
          { amble: hostFor(workspace) },
        ),
      ).rejects.toThrow(/Clean room does not allow it/u);
      expect(mock().calls).toHaveLength(0);
      cleanup();
    });

    it("opens a local path with core_target_open only in deep mode", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      await handlers.get("open_craft_anything_target")!(
        { workspaceId: "w1", path: "/opt/app", mode: "deep" },
        { amble: hostFor(workspace) },
      );
      const [call] = mock().calls;
      expect(call.args[1]).toBe("core_target_open");
      expect(JSON.parse(call.args[call.args.indexOf("--params") + 1])).toEqual({ path: "/opt/app" });
      expect(call.args.slice(-2)).toEqual(["--mode", "deep"]);
      cleanup();
    });

    it("treats ftp and file addresses as local paths, not websites", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      await expect(
        handlers.get("open_craft_anything_target")!(
          { workspaceId: "w1", path: "file:///etc/passwd", mode: "clean-room" },
          { amble: hostFor(workspace) },
        ),
      ).rejects.toThrow(/Clean room/u);
      cleanup();
    });
  });

  describe("get_craft_anything_project", () => {
    it("reads the four clean-room record views one at a time", async () => {
      await installFakeCli();
      let active = 0;
      let overlapped = false;
      mock().respondWith(async (call) => {
        active += 1;
        if (active > 1) overlapped = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return JSON.stringify({ tool: call.args[1] });
      });
      const { handlers, cleanup } = setup();
      const out = await handlers.get("get_craft_anything_project")!(
        { workspaceId: "w1" },
        { amble: hostFor(workspace) },
      );
      expect(mock().calls.map((call) => call.args[1])).toEqual([
        "core_session_show",
        "core_evidence_show",
        "core_unknowns_show",
        "core_investigation_show",
      ]);
      for (const call of mock().calls) expect(call.args.slice(-2)).toEqual(["--mode", "clean-room"]);
      expect(JSON.parse(mock().calls[1].args[mock().calls[1].args.indexOf("--params") + 1])).toEqual({
        detail: "summary",
      });
      expect(overlapped).toBe(false);
      expect(out).toEqual({
        project: "craft-anything.cany",
        result: {
          session: { tool: "core_session_show" },
          evidence: { tool: "core_evidence_show" },
          unknowns: { tool: "core_unknowns_show" },
          investigation: { tool: "core_investigation_show" },
        },
      });
      cleanup();
    });
  });

  describe("craft.inspect", () => {
    it("does not run the CLI or create the project before a study has", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      const out = await handlers.get("craft.inspect")!(
        { workspaceId: "w1", view: "overview" },
        { amble: hostFor(workspace) },
      );
      expect(out).toEqual({ exists: false, data: null });
      expect(mock().calls).toHaveLength(0);
      expect(await readdir(workspace)).toEqual([]);
      cleanup();
    });

    it("runs the fixed read-only tool for the view and unwraps {result}", async () => {
      await installFakeCli();
      await mkdir(path.join(workspace, "craft-anything.cany"));
      mock().respondWith(() => JSON.stringify({ result: { sessions: 2 } }));
      const { handlers, cleanup } = setup();
      const out = await handlers.get("craft.inspect")!(
        { workspaceId: "w1", view: "journal" },
        { amble: hostFor(workspace) },
      );
      expect(out).toEqual({ exists: true, data: { sessions: 2 } });
      expect(mock().calls[0].args[1]).toBe("core_journal_read");
      cleanup();
    });

    it("tells the person to install the tools when there is no CLI", async () => {
      await mkdir(path.join(workspace, "craft-anything.cany"));
      const { handlers, cleanup } = setup();
      const savedPath = process.env.PATH;
      process.env.PATH = "";
      try {
        await expect(
          handlers.get("craft.inspect")!(
            { workspaceId: "w1", view: "overview" },
            { amble: hostFor(workspace) },
          ),
        ).rejects.toThrow("Install the Craft Anything tools first.");
      } finally {
        process.env.PATH = savedPath;
      }
      cleanup();
    });
  });

  describe("data from the old Paseo-named home", () => {
    it("is copied to the host's plugin-data folder when the add-on starts, and the old copy stays", async () => {
      const legacy = path.join(process.env.HOME!, ".paseo", "plugin-data", "craft-anything", "0.2.10");
      await mkdir(legacy, { recursive: true });
      await writeFile(path.join(legacy, cliFileName(process.platform)), "old binary");
      const { handlers, cleanup } = setup();
      mock().respondWith(() => `craft-anything-panel ${CRAFT_ANYTHING_VERSION}\n`);
      const status = await handlers.get("craft.status")!({}, {});
      expect(status.path).toBe(
        path.join(home, "plugin-data", "craft-anything", "0.2.10", cliFileName(process.platform)),
      );
      expect((await stat(path.join(legacy, cliFileName(process.platform)))).isFile()).toBe(true);
      cleanup();
    });
  });

  describe("craft.status, craft.install and craft.remove", () => {
    it("reports the expected version and not-installed before anything is installed", async () => {
      const { handlers, cleanup } = setup();
      const savedPath = process.env.PATH;
      process.env.PATH = "";
      try {
        const status = await handlers.get("craft.status")!({}, {});
        expect(status).toMatchObject({
          installed: false,
          version: null,
          path: null,
          expectedVersion: CRAFT_ANYTHING_VERSION,
        });
      } finally {
        process.env.PATH = savedPath;
      }
      cleanup();
    });

    it("reports the add-on's own copy and the version it prints", async () => {
      await installFakeCli();
      mock().respondWith(() => `craft-anything-panel ${CRAFT_ANYTHING_VERSION}\n`);
      const { handlers, cleanup } = setup();
      const status = await handlers.get("craft.status")!({}, {});
      expect(status).toMatchObject({
        installed: true,
        version: CRAFT_ANYTHING_VERSION,
        path: cliPath,
        source: "add-on",
      });
      expect(mock().calls[0].args).toEqual(["--version"]);
      cleanup();
    });

    it("removes everything under the add-on's data folder", async () => {
      await installFakeCli();
      const { handlers, cleanup } = setup();
      const root = path.join(home, "plugin-data", "craft-anything");
      await handlers.get("craft.remove")!({}, {});
      expect(await readdir(root)).toEqual([]);
      // the host's other plugin data stays
      expect((await stat(path.join(home, "plugin-data"))).isDirectory()).toBe(true);
      cleanup();
    });

    it("downloads only from the pinned Amble release when installing", async () => {
      const urls: string[] = [];
      vi.stubGlobal("fetch", async (url: string) => {
        urls.push(String(url));
        throw new Error("offline");
      });
      try {
        const { handlers, cleanup } = setup();
        await expect(handlers.get("craft.install")!({}, {})).rejects.toMatchObject({
          code: expect.stringMatching(/^CRAFT_(DOWNLOAD_FAILED|UNSUPPORTED_PLATFORM)$/u),
        });
        for (const url of urls)
          expect(url).toMatch(
            /^https:\/\/github\.com\/AmbleCode\/amble-craft-anything\/releases\/download\/panel-v0\.2\.10\//u,
          );
        cleanup();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
