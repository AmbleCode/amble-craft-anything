import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const craftSettings = defineSettings({
  id: "craft-anything",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Clean room reads nothing inside the original; Deep may read its code, files and page source. */
    mode: z.enum(["clean-room", "deep"]).default("clean-room"),
    /** Lets tools run code or change a device without asking. Off unless the owner turns it on. */
    allowRun: z.boolean().default(false),
    /** Lists every tool instead of the Essentials plus enabled toolsets. */
    allTools: z.boolean().default(false),
    /** Offer the tools to every agent on this computer, not only agents started from this add-on. */
    allAgents: z.boolean().default(false),
  }),
});
export type CraftSettings = z.infer<typeof craftSettings.schema>;
