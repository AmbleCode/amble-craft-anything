// Test shim for the "@amble/plugin" root entry. Amble's plugin SDK ships inside the Amble host
// (app/packages/plugin in AmbleCode/Amble) and is not published to npm, so this suite never links
// a host package. The shim keeps the two contract builders the add-on uses, with the same name
// validation and the optional `agent` discovery metadata. Vitest and tsc both map
// "@amble/plugin" here (vitest.config.ts, tsconfig.tests.json).
import type { ZodType } from "zod";

export interface PluginRpcAgentMetadata {
  title?: string;
  description: string;
  inputSchema?: ZodType;
}
export interface PluginRpcContract<
  InputSchema extends ZodType = ZodType,
  OutputSchema extends ZodType = ZodType,
> {
  name: string;
  input: InputSchema;
  output: OutputSchema;
  agent?: PluginRpcAgentMetadata;
}
export interface PluginSubscriptionContract<
  InputSchema extends ZodType = ZodType,
  EventSchema extends ZodType = ZodType,
> {
  name: string;
  input: InputSchema;
  event: EventSchema;
}

const RPC_NAME = /^[a-z][a-z0-9._-]*$/;

export function defineRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
  definition: PluginRpcContract<InputSchema, OutputSchema>,
): PluginRpcContract<InputSchema, OutputSchema> {
  const name = definition.name.trim();
  if (!RPC_NAME.test(name)) throw new Error(`Invalid plugin RPC method: ${definition.name}`);
  return { ...definition, name };
}

export function defineSubscription<InputSchema extends ZodType, EventSchema extends ZodType>(
  definition: PluginSubscriptionContract<InputSchema, EventSchema>,
): PluginSubscriptionContract<InputSchema, EventSchema> {
  const name = definition.name.trim();
  if (!RPC_NAME.test(name)) throw new Error(`Invalid plugin subscription: ${definition.name}`);
  return { ...definition, name };
}
