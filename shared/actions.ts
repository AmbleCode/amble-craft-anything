import { defineRpc, defineSubscription } from '@amble/plugin';
import { z } from 'zod';

export const CRAFT_LABEL = 'craft-anything/enabled';

export const CRAFT_MODES = ['clean-room', 'deep'] as const;
export type CraftMode = (typeof CRAFT_MODES)[number];

export const statusSchema = z.object({
  installed: z.boolean(),
  version: z.string().nullable(),
  path: z.string().nullable(),
  source: z.enum(['add-on', 'path']).nullable(),
  supported: z.boolean(),
  expectedVersion: z.string(),
});
export type CraftStatus = z.infer<typeof statusSchema>;

export const craftStatus = defineRpc({
  name: 'craft.status',
  input: z.object({}).strict(),
  output: statusSchema,
});
export const craftInstall = defineRpc({
  name: 'craft.install',
  input: z.object({}).strict(),
  output: statusSchema,
});
export const craftRemove = defineRpc({
  name: 'craft.remove',
  input: z.object({}).strict(),
  output: statusSchema,
});

const agentSchema = z.object({ provider: z.string().nullable() }).strict();

/** Which Amble agent builds. */
export const craftAgentGet = defineRpc({
  name: 'craft.agent.get',
  input: z.object({}).strict(),
  output: agentSchema,
});
export const craftAgentSet = defineRpc({
  name: 'craft.agent.set',
  input: z.object({ provider: z.string().regex(/^[^/]+[/].+$/).max(256) }).strict(),
  output: agentSchema,
});

/** Read-only views of a project's saved record. Each maps to one fixed CLI command on the host. */
export const INSPECT_VIEWS = [
  'overview',
  'evidence',
  'unknowns',
  'investigation',
  'journal',
] as const;
export type InspectView = (typeof INSPECT_VIEWS)[number];

export const craftInspect = defineRpc({
  name: 'craft.inspect',
  input: z.object({ workspaceId: z.string().min(1), view: z.enum(INSPECT_VIEWS) }).strict(),
  output: z.object({
    /** False until a study has created the project folder; nothing is created by looking. */
    exists: z.boolean(),
    data: z.unknown(),
  }),
});

/** Saved-evidence kinds the workbench can browse without running analysis again. */
export const SAVED_GROUPS = [
  'functions',
  'strings',
  'imports',
  'call_graph',
  'decompiled',
  'other',
] as const;
export type SavedGroup = (typeof SAVED_GROUPS)[number];

/** Fixed read-only workbench views. Deep-only views are refused in Clean room. */
export const WORKBENCH_VIEWS = [
  'targets',
  'functions',
  'strings',
  'imports',
  'sections',
  'classes',
  'modules',
  'resources',
  'saved',
  'evidence',
  'unknowns',
  'log',
] as const;
export type WorkbenchView = (typeof WORKBENCH_VIEWS)[number];

export const craftWorkbench = defineRpc({
  name: 'craft.workbench',
  input: z
    .object({
      workspaceId: z.string().min(1),
      view: z.enum(WORKBENCH_VIEWS),
      mode: z.enum(CRAFT_MODES).default('clean-room'),
      group: z.enum(SAVED_GROUPS).optional(),
      evidenceId: z.string().min(1).max(128).optional(),
    })
    .strict(),
  output: z.object({
    exists: z.boolean(),
    data: z.unknown(),
    mode: z.enum(CRAFT_MODES),
  }),
});

/** One build job started by the panel on this computer. */
export const ACTION_KINDS = ['web', 'commands', 'outside_files', 'publish', 'delete_outside', 'system', 'other_tools'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export const APPROVAL_MODES = ['default', 'allow', 'ask', 'refuse'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const craftRunSchema = z
  .object({
    id: z.string().min(1),
    workspaceId: z.string().min(1),
    kind: z.enum(['website', 'app', 'game', 'fresh', 'project', 'follow-up']),
    request: z.string(),
    target: z.string(),
    mode: z.enum(CRAFT_MODES),
    status: z.enum(['starting', 'running', 'done', 'failed', 'stopped']),
    projectFolder: z.string().nullable(),
    agentId: z.string().nullable(),
    log: z.array(z.string()),
    startedAt: z.number(),
    endedAt: z.number().nullable(),
    exitCode: z.number().nullable(),
    error: z.string().nullable(),
  })
  .strict();
export type CraftRun = z.infer<typeof craftRunSchema>;

const pictureBytesSchema = z.string().min(1).max(29000000);
export const pictureInputSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    data: pictureBytesSchema.optional(),
    path: z.string().min(1).max(4096).optional(),
  })
  .strict()
  .refine((value) => (value.data === undefined) !== (value.path === undefined), {
    message: 'Give either a picture path or its bytes.',
  });
export type PictureInput = z.infer<typeof pictureInputSchema>;

/** Projects under this workspace's craft-anything folder plus this session's build jobs. */
export const craftProjects = defineRpc({
  name: 'craft.projects',
  input: z.object({ workspaceId: z.string().min(1) }).strict(),
  output: z.object({
    projectsDir: z.string(),
    exists: z.boolean(),
    data: z.unknown(),
    runs: z.array(craftRunSchema),
  }),
});

/** One build project (project_show), selected by a relative folder under craft-anything. */
export const craftProject = defineRpc({
  name: 'craft.project',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512) }).strict(),
  output: z.object({ exists: z.boolean(), data: z.unknown() }),
});

/** Answer a build question or approval (project_inbox_answer) as the person. */
export const craftAnswerQuestion = defineRpc({
  name: 'craft.answer',
  input: z
    .object({
      workspaceId: z.string().min(1),
      project: z.string().min(1).max(512),
      id: z.string().regex(/^[a-z0-9-]{1,64}$/),
      choice: z.string().max(500).optional(),
      text: z.string().max(4000).optional(),
      allow: z.boolean().optional(),
      always: z.boolean().optional(),
    })
    .strict()
    .refine((value) => value.allow !== undefined || Boolean(value.choice?.trim() || value.text?.trim()), {
      message: 'Answer with a choice, some text, or allow or deny.',
    }),
  output: z.object({ result: z.unknown() }),
});

/** Read or change one kind of action approval (project_approvals_set) as the person. */
export const craftApprovals = defineRpc({
  name: 'craft.approvals',
  input: z
    .object({
      workspaceId: z.string().min(1),
      project: z.string().min(1).max(512),
      kind: z.enum(ACTION_KINDS).optional(),
      mode: z.enum(APPROVAL_MODES).optional(),
    })
    .strict()
    .refine((value) => (value.kind === undefined) === (value.mode === undefined), {
      message: 'Give both kind and mode, or neither to read.',
    }),
  output: z.object({ result: z.unknown() }),
});

/** Read or change whether a project builder asks questions or decides itself (project_questions_set). */
export const craftQuestions = defineRpc({
  name: 'craft.questions',
  input: z
    .object({
      workspaceId: z.string().min(1),
      project: z.string().min(1).max(512),
      mode: z.enum(['ask', 'decide', 'default']).optional(),
    })
    .strict(),
  output: z.object({ result: z.unknown() }),
});

/** Start a new build with the chosen Amble agent, in Clean room unless Deep is explicit. */
export const craftStartMake = defineRpc({
  name: 'craft.make.start',
  input: z
    .object({
      workspaceId: z.string().min(1),
      kind: z.enum(['website', 'app', 'game', 'fresh', 'project']),
      target: z.string().max(4096).optional(),
      request: z.string().min(1).max(8000),
      mode: z.enum(CRAFT_MODES).default('clean-room'),
      existing: z.enum(['edit', 'start-from']).optional(),
      pictures: z.array(pictureInputSchema).max(8).optional(),
      generateAssets: z.boolean().optional(),
    })
    .strict(),
  output: z.object({ run: craftRunSchema }),
});

/** Stop a build job started from this panel. */
export const craftStopMake = defineRpc({
  name: 'craft.make.stop',
  input: z.object({ workspaceId: z.string().min(1), runId: z.string().min(1) }).strict(),
  output: z.object({ ok: z.literal(true) }).strict(),
});

/** Continue a project with a follow-up message, or resume where it stopped. */
export const craftContinueProject = defineRpc({
  name: 'craft.continue',
  input: z
    .object({
      workspaceId: z.string().min(1),
      project: z.string().min(1).max(512),
      request: z.string().max(8000).optional(),
      resume: z.boolean().default(false),
      mode: z.enum(CRAFT_MODES).default('clean-room'),
      pictures: z.array(pictureInputSchema).max(8).optional(),
    })
    .strict()
    .refine((value) => value.resume || Boolean(value.request?.trim()), {
      message: 'Say what you want first.',
    }),
  output: z.object({ run: craftRunSchema }),
});

/** Rename, duplicate, delete, call done or open the folder of a build project. */
export const craftManageProject = defineRpc({
  name: 'craft.manage',
  input: z
    .object({
      workspaceId: z.string().min(1),
      project: z.string().min(1).max(512),
      action: z.enum(['rename', 'duplicate', 'delete', 'finish', 'open-folder']),
      name: z.string().min(1).max(200).optional(),
      confirm: z.boolean().optional(),
    })
    .strict(),
  output: z.object({ result: z.unknown() }),
});

/** Choose the active target in the shared inspection project. */
export const craftSelectTarget = defineRpc({
  name: 'craft.select-target',
  input: z.object({ workspaceId: z.string().min(1), targetId: z.string().min(1).max(128) }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Open a website (visitor view) or, in explicit Deep mode, a local file, folder or app as a target. */
export const craftOpenTarget = defineRpc({
  name: 'craft.open',
  input: z
    .object({
      workspaceId: z.string().min(1),
      path: z.string().min(1).max(4096),
      mode: z.enum(CRAFT_MODES).default('clean-room'),
    })
    .strict(),
  output: z.object({ result: z.unknown() }).strict(),
});

/** One frame of the real stripped Craft Anything egui interface, encoded as PNG. */
export const panelFrame = z
  .object({
    type: z.literal('frame'),
    seq: z.number().int().nonnegative(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    png: z.string().min(1),
  })
  .strict();

/** What the workbench asks of the screen the person is at. */
export const panelRequest = z.discriminatedUnion('type', [
  z.object({ type: z.literal('copy'), text: z.string().max(4_000_000) }).strict(),
  z
    .object({
      type: z.literal('openUrl'),
      url: z.string().max(4096).regex(/^https?:[/][/]/i),
    })
    .strict(),
  /** Attach was pressed: the files come from the device in front of the person. */
  z.object({ type: z.literal('pickFiles') }).strict(),
  z
    .object({ type: z.literal('cursor'), cursor: z.string().regex(/^[a-z-]{1,32}$/) })
    .strict(),
]);
export const panelEvent = z.union([panelFrame, panelRequest]);
export type PanelEvent = z.infer<typeof panelEvent>;

/** Streams the panel binary's frames while the workspace panel is mounted. */
export const craftPanelEvents = defineSubscription({
  name: 'craft.panel.events',
  input: z.object({ workspaceId: z.string().min(1) }).strict(),
  event: panelEvent,
});

export const panelInputEvent = z
  .object({
    kind: z.enum([
      'pointerMove',
      'pointerDown',
      'pointerUp',
      'pointerLeave',
      'wheel',
      'keyDown',
      'keyUp',
      'text',
      'resize',
      'open',
      'paste',
      'copy',
      'cut',
      'drop',
    ]),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    button: z.enum(['primary', 'secondary', 'middle']).optional(),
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
  name: 'craft.panel.command',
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
  name: 'get_craft_anything_project',
  input: z.object({ ...craftScope }).strict(),
  output: z.object({ project: z.string(), result: z.unknown() }).strict(),
  agent: {
    title: 'Inspect the Craft Anything project',
    description:
      'Read the shared Craft Anything project record for this workspace: session status, evidence, open unknowns and saved investigation memory. The open panel shows the same project.',
  },
});

/** Open a local path (file, folder, app or website address) as an inspection target. */
export const openCraftAnythingTarget = defineRpc({
  name: 'open_craft_anything_target',
  input: z
    .object({
      ...craftScope,
      path: z.string().min(1).max(4096),
      mode: z.enum(['clean-room', 'deep']).default('clean-room'),
    })
    .strict(),
  output: z.object({ result: z.unknown() }).strict(),
  agent: {
    title: 'Open a Craft Anything target',
    description:
      'Open a web address (http or https) as a visitor in Clean room, or with mode deep (only for software the person owns or may examine) open a local file, folder or installed app to inspect it. Clean room is the default.',
  },
});

/** Run any registered engine tool by id against the workspace's shared project. */
export const runCraftAnythingTool = defineRpc({
  name: 'run_craft_anything_tool',
  input: z
    .object({
      ...craftScope,
      tool: z.string().regex(/^[a-z][a-z0-9_]{0,80}$/),
      params: z.record(z.string(), z.unknown()).default({}),
      mode: z.enum(['clean-room', 'deep', 'project']).default('project'),
    })
    .strict(),
  output: z.object({ result: z.unknown() }).strict(),
  agent: {
    title: 'Run a Craft Anything inspection tool',
    description:
      'Call one inspection engine tool against the shared Craft Anything project for this workspace. params is the tool JSON input. The default mode follows the project (Clean room, where tools that look inside a target are refused); pass mode deep only for software the person owns or may examine. The result is saved to the same project the panel displays.',
  },
});


const settingValueSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(settingValueSchema), z.record(z.string(), settingValueSchema)]),
);
const projectRef = z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512) }).strict();

/** What the project folder holds right now, read by the add-on server. */
export const projectFactsSchema = z
  .object({
    site: z.boolean(),
    program: z.boolean(),
    references: z.number().int().nonnegative(),
    attachments: z.number().int().nonnegative(),
  })
  .strict();
export type ProjectFacts = z.infer<typeof projectFactsSchema>;
export const craftProjectFacts = defineRpc({
  name: 'craft.project.facts',
  input: projectRef,
  output: projectFactsSchema,
});

/** Serve a built website from the project on loopback. */
export const craftPreview = defineRpc({
  name: 'craft.preview',
  input: projectRef,
  output: z.object({ url: z.string().min(1), site: z.string().min(1) }).strict(),
});

/** Start the finished game or app with project_play (explicit click = consent). */
export const craftPlay = defineRpc({
  name: 'craft.play',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), another: z.boolean().optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});

export const PIN_MODES = ['frozen', 'light'] as const;
export type PinModeChoice = (typeof PIN_MODES)[number];

export const craftPinsList = defineRpc({
  name: 'craft.pins.list',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512).optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftPinEstimate = defineRpc({
  name: 'craft.pin.estimate',
  input: projectRef,
  output: z.object({ result: z.unknown() }),
});
export const craftPinCreate = defineRpc({
  name: 'craft.pin.create',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), mode: z.enum(PIN_MODES).optional(), name: z.string().max(200).optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});
const pinRef = z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), pin: z.number().int().nonnegative() }).strict();
export const craftPinOpen = defineRpc({
  name: 'craft.pin.open',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), pin: z.number().int().nonnegative(), another: z.boolean().optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftPinStop = defineRpc({
  name: 'craft.pin.stop',
  input: pinRef,
  output: z.object({ result: z.unknown() }),
});
export const craftPinRename = defineRpc({
  name: 'craft.pin.rename',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), pin: z.number().int().nonnegative(), name: z.string().min(1).max(200) }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftPinDelete = defineRpc({
  name: 'craft.pin.delete',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), pin: z.number().int().nonnegative(), confirm: z.literal(true) }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Copy pictures of the original into the project's reference folder. */
export const craftAddReferences = defineRpc({
  name: 'craft.references.add',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), pictures: z.array(pictureInputSchema).min(1).max(8) }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Add a note for a running build; the builder gets it at its next step. */
export const craftAddNote = defineRpc({
  name: 'craft.note.add',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), text: z.string().min(1).max(8000), pictures: z.array(pictureInputSchema).max(8).optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Read or change the add-on's settings (settings_show / settings_set as the person). */
export const craftSettingsGet = defineRpc({
  name: 'craft.settings.get',
  input: z.object({}).strict(),
  output: z.object({ path: z.string(), settings: z.unknown() }),
});
export const craftSettingsSet = defineRpc({
  name: 'craft.settings.set',
  input: z.object({ key: z.string().regex(/^[a-z][a-z0-9_.]{0,80}$/), value: settingValueSchema }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Engines and Ghidra setup (engines_list / engines_install / engines_app_open). */
export const craftEnginesList = defineRpc({
  name: 'craft.engines.list',
  input: z.object({}).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftEnginesInstall = defineRpc({
  name: 'craft.engines.install',
  input: z.object({ engine: z.string().regex(/^[a-z][a-z0-9_-]{0,40}$/), confirm: z.literal(true) }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftEnginesOpenApp = defineRpc({
  name: 'craft.engines.open-app',
  input: z.object({ app: z.enum(['unity_hub', 'epic_launcher']) }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftEnginesStopAnalysis = defineRpc({
  name: 'craft.engines.stop-analysis',
  input: projectRef,
  output: z.object({ result: z.unknown() }),
});

/** External MCP plugins managed through plugins_* tools. */
export const craftPluginsList = defineRpc({
  name: 'craft.plugins.list',
  input: z.object({}).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftPluginsAdd = defineRpc({
  name: 'craft.plugins.add',
  input: z
    .object({
      id: z.string().regex(/^[a-z0-9_]{1,48}$/),
      name: z.string().max(120).optional(),
      command: z.string().max(2048).optional(),
      args: z.array(z.string().max(1000)).max(64).optional(),
      url: z.string().max(2048).optional(),
      replace: z.boolean().optional(),
    })
    .strict()
    .refine((value) => Boolean(value.command?.trim()) !== Boolean(value.url?.trim()), {
      message: 'Give a command or a URL, not both.',
    }),
  output: z.object({ result: z.unknown() }),
});
export const craftPluginsRemove = defineRpc({
  name: 'craft.plugins.remove',
  input: z.object({ id: z.string().min(1).max(64) }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftPluginsRefresh = defineRpc({
  name: 'craft.plugins.refresh',
  input: z.object({ id: z.string().min(1).max(64).optional(), confirm: z.literal(true) }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Per-project build limits and generated assets. */
export const craftBuildBudget = defineRpc({
  name: 'craft.build-budget',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), budgetUsd: z.number().min(0).max(10000).optional(), noLimit: z.boolean().optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftCommandLimit = defineRpc({
  name: 'craft.command-limit',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), minutes: z.number().int().min(1).max(480).optional(), fromSettings: z.boolean().optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftProjectAssets = defineRpc({
  name: 'craft.project-assets',
  input: z.object({ workspaceId: z.string().min(1), project: z.string().min(1).max(512), allow: z.boolean().optional(), budgetUsd: z.number().min(0).max(10000).optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});

/** Game-file inspection and extraction through the game_* engine tools. */
export const GAME_ARCHIVE_KINDS = ['unreal_pak', 'unreal_iostore', 'unity_assets', 'unity_bundle'] as const;
export type GameArchiveKind = (typeof GAME_ARCHIVE_KINDS)[number];
export const craftGameScan = defineRpc({
  name: 'craft.game.scan',
  input: z.object({ workspaceId: z.string().min(1), folder: z.string().min(1).max(4096) }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftGameList = defineRpc({
  name: 'craft.game.list',
  input: z.object({ workspaceId: z.string().min(1), archive: z.string().min(1).max(4096), kind: z.enum(GAME_ARCHIVE_KINDS), filter: z.string().max(512).optional() }).strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftGameExport = defineRpc({
  name: 'craft.game.export',
  input: z
    .object({
      workspaceId: z.string().min(1),
      archive: z.string().min(1).max(4096),
      kind: z.enum(GAME_ARCHIVE_KINDS),
      item: z.record(z.string(), z.unknown()),
      permission: z.literal(true),
      outputFolder: z.string().min(1).max(4096).optional(),
    })
    .strict(),
  output: z.object({ result: z.unknown() }),
});
export const craftGameExtract = defineRpc({
  name: 'craft.game.extract',
  input: z
    .object({
      workspaceId: z.string().min(1),
      archive: z.string().min(1).max(4096),
      file: z.string().min(1).max(4096),
      permission: z.literal(true),
      outputFolder: z.string().min(1).max(4096).optional(),
      limit: z.number().int().min(1).max(5000).optional(),
    })
    .strict(),
  output: z.object({ result: z.unknown() }),
});
