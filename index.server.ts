import path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { takesTools } from "./shared/agents";
import {
  CRAFT_LABEL,
  craftInspect,
  craftInstall,
  craftRemove,
  craftStatus,
} from "./shared/actions";
import { craftSettings, type CraftSettings } from "./shared/settings";
import { readStatus, resolveCli } from "./server/cli";
import { inspectProject } from "./server/inspect";
import { installCraftAnything, removeCraftAnything } from "./server/install";
import { mcpServerFor } from "./server/mcp";
import { dataDirectory } from "./server/paths";

const SERVER_NAME = "craft_anything";

export default function contribute(server: PluginServerContext) {
  const root = dataDirectory();
  const settings = server.registerSettings(craftSettings);
  const current = async (): Promise<CraftSettings> => {
    const state = await settings.read();
    return state.status === "ready" ? state.values : craftSettings.schema.parse({});
  };

  server.handle(craftStatus, () => readStatus(root));
  server.handle(craftInstall, async () => {
    await installCraftAnything({ root });
    return readStatus(root);
  });
  server.handle(craftRemove, async () => {
    await removeCraftAnything(root);
    return readStatus(root);
  });

  server.handle(craftInspect, async ({ workspaceId, view }, { paseo }) => {
    // The directory comes from the host's own record of the workspace, never from the caller.
    const workspace = paseo.workspaces.ref(workspaceId);
    const directory =
      workspace.directory ?? (await workspace.refresh())?.workspaceDirectory ?? null;
    if (!directory) throw new Error("This workspace has no folder on this computer.");
    const cli = await resolveCli(root);
    if (!cli) throw new Error("Install the Craft Anything tools first.");
    return inspectProject({ cli: cli.path, workspaceDirectory: directory, view });
  });

  // Every agent open re-derives the server, so a provider the person already connected in Amble
  // runs the tools under its own permissions. Nothing is attached unless the CLI is installed and
  // the agent was started here (label) or the owner offered the tools to every agent that takes them.
  const removeHook = server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    if (request.purpose === "history") return;
    const values = await current();
    if (request.labels[CRAFT_LABEL] !== "true") {
      if (!values.allAgents) return;
      // Attaching to an agent that cannot take MCP servers would stop it from opening.
      if (!(await takesTools(paseo.providers, request.provider, request.cwd))) return;
    }
    const cli = await resolveCli(root);
    if (!cli) return;
    // Evidence stays with the workspace so a resumed agent finds its earlier findings.
    const project = path.join(request.cwd, "craft-anything.cany");
    return {
      ...request,
      mcpServers: { ...request.mcpServers, [SERVER_NAME]: mcpServerFor(cli.path, values, project) },
    };
  });
  return () => {
    removeHook();
  };
}
