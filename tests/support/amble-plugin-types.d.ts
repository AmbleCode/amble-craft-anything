// Type-check only. The published @getpaseo/plugin lacks the optional `agent` discovery metadata
// that Amble's own plugin SDK (app/packages/plugin/src/rpc.ts in AmbleCode/Amble) adds to
// defineRpc. tsconfig.tests.json maps "@getpaseo/plugin" here so shared/actions.ts is checked
// against the shape the host really offers. Vitest runs against the real package.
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
export declare function defineRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
  definition: PluginRpcContract<InputSchema, OutputSchema>,
): PluginRpcContract<InputSchema, OutputSchema>;
export interface PluginSubscriptionContract<
  InputSchema extends ZodType = ZodType,
  EventSchema extends ZodType = ZodType,
> {
  name: string;
  input: InputSchema;
  event: EventSchema;
}
export declare function defineSubscription<InputSchema extends ZodType, EventSchema extends ZodType>(
  definition: PluginSubscriptionContract<InputSchema, EventSchema>,
): PluginSubscriptionContract<InputSchema, EventSchema>;
