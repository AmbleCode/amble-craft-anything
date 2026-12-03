import type { CraftSettings } from "../shared/settings";

export interface StdioServer {
  type: "stdio";
  command: string;
  args: string[];
}

/**
 * Arguments for `craft-anything-cli mcp`. Clean room is passed explicitly so a stale desktop
 * setting can never widen what the agent reads; machine-acting tools stay off unless allowed.
 * No inbox is passed: questions and approvals go through the agent's own conversation and
 * permission flow in Amble.
 */
export function mcpArguments(settings: CraftSettings): string[] {
  const args = ["mcp", settings.mode === "deep" ? "--deep" : "--clean-room"];
  if (settings.allowRun) args.push("--allow-run");
  if (settings.allTools) args.push("--all-tools");
  return args;
}

export function mcpServerFor(
  command: string,
  settings: CraftSettings,
  project?: string,
): StdioServer {
  const args = mcpArguments(settings);
  if (project) args.push("--project", project);
  return { type: "stdio", command, args };
}
