import { defineRpc, defineSubscription } from "@amble/plugin";
import { z } from "zod";

export const CRAFT_LABEL = "craft-anything/enabled";

export const statusSchema = z.object({
  installed: z.boolean(),
  version: z.string().nullable(),
  path: z.string().nullable(),
  source: z.enum(["add-on", "path"]).nullable(),
  supported: z.boolean(),
  expectedVersion: z.string(),
});
export type CraftStatus = z.infer<typeof statusSchema>;

export const craftStatus = defineRpc({
  name: "craft.status",
  input: z.object({}).strict(),
  output: statusSchema,
});
export const craftInstall = defineRpc({
  name: "craft.install",
  input: z.object({}).strict(),
  output: statusSchema,
});
export const craftRemove = defineRpc({
  name: "craft.remove",
  input: z.object({}).strict(),
  output: statusSchema,
});

const agentSchema = z.object({ provider: z.string().nullable() }).strict();

/** Which Amble agent builds. */
export const craftAgentGet = defineRpc({
  name: "craft.agent.get",
  input: z.object({}).strict(),
  output: agentSchema,
});
export const craftAgentSet = defineRpc({
  name: "craft.agent.set",
  input: z.object({ provider: z.string().regex(/^[^/]+\/.+$/).max(256) }).strict(),
  output: agentSchema,
});

/** Read-only views of a project's saved record. Each maps to one fixed CLI command on the host. */
export const INSPECT_VIEWS = [
  "overview",
  "evidence",
  "unknowns",
  "investigation",
  "journal",
] as const;
export type InspectView = (typeof INSPECT_VIEWS)[number];

export const craftInspect = defineRpc({
  name: "craft.inspect",
  input: z.object({ workspaceId: z.string().min(1), view: z.enum(INSPECT_VIEWS) }).strict(),
  output: z.object({
    /** False until a study has created the project folder; nothing is created by looking. */
    exists: z.boolean(),
    data: z.unknown(),
  }),
});

/** One frame of the real stripped Craft Anything egui interface, encoded as PNG. */
export const panelFrame = z
  .object({
    type: z.literal("frame"),
    seq: z.number().int().nonnegative(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    png: z.string().min(1),
  })
  .strict();

/** What the workbench asks of the screen the person is at. */
export const panelRequest = z.discriminatedUnion("type", [
  z.object({ type: z.literal("copy"), text: z.string().max(4_000_000) }).strict(),
  z
    .object({
      type: z.literal("openUrl"),
      url: z
        .string()
        .max(4096)
        .regex(/^https?:\/\//i),
    })
    .strict(),
  /** Attach was pressed: the files come from the device in front of the person. */
  z.object({ type: z.literal("pickFiles") }).strict(),
  z
    .object({ type: z.literal("cursor"), cursor: z.string().regex(/^[a-z-]{1,32}$/) })
    .strict(),
]);
export const panelEvent = z.union([panelFrame, panelRequest]);
export type PanelEvent = z.infer<typeof panelEvent>;

/** Streams the panel binary's frames while the workspace panel is mounted. */
export const craftPanelEvents = defineSubscription({
  name: "craft.panel.events",
  input: z.object({ workspaceId: z.string().min(1) }).strict(),
  event: panelEvent,
});

export const panelInputEvent = z
  .object({
    kind: z.enum([
      "pointerMove",
      "pointerDown",
      "pointerUp",
      "pointerLeave",
      "wheel",
      "keyDown",
      "keyUp",
      "text",
      "resize",
      "open",
      "paste",
      "copy",
      "cut",
      "drop",
    ]),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    button: z.enum(["primary", "secondary", "middle"]).optional(),
    dx: z.number().finite().optional(),
    dy: z.number().finite().optional(),
    key: z.string().max(64).optional(),
    text: z.string().max(1_000_000).optional(),
    ctrl: z.boolean().optional(),
    alt: z.boolean().optional(),
    shift: z.boolean().optional(),
    meta: z.boolean().optional(),
    width: z.number().positive().max(8192).optional(),
    height: z.number().positive().max(8192).optional(),
    scale: z.number().min(0.5).max(3).optional(),
    path: z.string().max(4096).optional(),
    /** Files dropped on or picked for the workbench, as base64. */
    files: z
      .array(
        z
          .object({ name: z.string().min(1).max(255), data: z.string().max(14_000_000) })
          .strict(),
      )
      .max(8)
      .optional(),
  })
  .strict();
export type PanelInputEvent = z.infer<typeof panelInputEvent>;

/** Forwards one pointer/keyboard/resize/open event to the workspace's panel process. */
export const craftPanelCommand = defineRpc({
  name: "craft.panel.command",
  input: z.object({ workspaceId: z.string().min(1), event: panelInputEvent }).strict(),
  output: z.object({ ok: z.literal(true) }).strict(),
});

// The host fills both in for agent operations and refuses to load an add-on whose operations
// do not require them.
const craftScope = {
  projectId: z.string().min(1),
  workspaceId: z.string().min(1),
};

/** Read the shared workspace project's overview from the stripped Craft Anything engine. */
export const getCraftAnythingProject = defineRpc({
  name: "get_craft_anything_project",
  input: z.object({ ...craftScope }).strict(),
  output: z.object({ project: z.string(), result: z.unknown() }).strict(),
  agent: {
    title: "Inspect the Craft Anything project",
    description:
      "Read the workspace's shared Craft Anything project record: session status, evidence, open unknowns and saved investigation memory. The open panel shows the same project.",
  },
});

/** Open a local path (file, folder, app or website address) as an inspection target. */
export const openCraftAnythingTarget = defineRpc({
  name: "open_craft_anything_target",
  input: z
    .object({
      ...craftScope,
      path: z.string().min(1).max(4096),
      mode: z.enum(["clean-room", "deep"]).default("clean-room"),
    })
    .strict(),
  output: z.object({ result: z.unknown() }).strict(),
  agent: {
    title: "Open a Craft Anything target",
    description:
      "Open a web address (http or https) as a visitor in Clean room, or with mode deep (only for software the person owns or may examine) open a local file, folder or installed app to inspect it. Clean room is the default.",
  },
});

/** Run any registered engine tool by id against the workspace's shared project. */
export const runCraftAnythingTool = defineRpc({
  name: "run_craft_anything_tool",
  input: z
    .object({
      ...craftScope,
      tool: z.string().regex(/^[a-z][a-z0-9_]{0,80}$/),
      params: z.record(z.string(), z.unknown()).default({}),
      mode: z.enum(["clean-room", "deep", "project"]).default("project"),
    })
    .strict(),
  output: z.object({ result: z.unknown() }).strict(),
  agent: {
    title: "Run a Craft Anything inspection tool",
    description:
      "Call one inspection engine tool against the workspace's shared Craft Anything project. params is the tool's JSON input. The default mode follows the project (Clean room, where tools that look inside a target are refused); pass mode deep only for software the person owns or may examine. The result is saved to the same project the panel displays.",
  },
});
