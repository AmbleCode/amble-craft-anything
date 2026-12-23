import { describe, expect, it } from "vitest";
import { z } from "zod";
import * as actions from "../shared/actions";

interface Operation {
  name: string;
  agent: unknown;
  input: z.ZodType;
}

// The host's own rule (describePluginAgentAction): without both, the whole add-on fails to load.
describe("agent operations", () => {
  const operations = (Object.values(actions) as unknown as Operation[]).filter(
    (value) => typeof value === "object" && value !== null && "agent" in value && value.agent,
  );

  it("publishes three", () => {
    expect(operations.map((operation) => operation.name).sort()).toEqual([
      "get_craft_anything_project",
      "open_craft_anything_target",
      "run_craft_anything_tool",
    ]);
  });

  it.each(operations.map((operation) => [operation.name, operation] as const))(
    "%s requires projectId and workspaceId",
    (_name, operation) => {
      const schema = z.toJSONSchema(operation.input, { io: "input" }) as { required?: string[] };
      expect(schema.required).toEqual(expect.arrayContaining(["projectId", "workspaceId"]));
    },
  );
});
