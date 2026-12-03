import { defineRpc } from "@getpaseo/plugin";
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
