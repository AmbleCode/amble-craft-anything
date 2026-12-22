// Type-only shim for "@amble/plugin/server" (see ./index.ts). Only what index.server.ts uses.
import type { ZodType, output as ZodOutput } from "zod";
import type { PluginRpcContract, PluginSubscriptionContract } from "./index";

export interface PluginHandlerContext {
  /** The host's handle on workspaces. The property name is the host's, not the add-on's. */
  paseo: {
    workspaces: {
      ref(id: string): {
        directory?: string | null;
        refresh(): Promise<{ workspaceDirectory?: string | null } | null | undefined>;
      };
    };
  };
  push(event: unknown): void | Promise<void>;
  signal: AbortSignal;
}

export interface PluginServerContext {
  handle<Input extends ZodType>(
    contract: PluginRpcContract<Input, ZodType> | PluginSubscriptionContract<Input, ZodType>,
    handler: (input: ZodOutput<Input>, context: PluginHandlerContext) => unknown,
  ): void;
}
