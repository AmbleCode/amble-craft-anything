import type { PluginClientContext } from "@getpaseo/plugin/client";
import { CraftPanel } from "./client/panel";

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addWorkspacePanel({
    id: "craft-anything",
    title: "Craft Anything",
    icon: "Hammer",
    locations: ["workspace", "explorer"],
    Component: CraftPanel,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-craft-anything",
    title: "Open Craft Anything",
    icon: "Hammer",
    keywords: ["recreate", "clone", "reverse", "study", "rebuild"],
    context: "workspace",
    onSelect({ openPanel }) {
      openPanel("craft-anything");
    },
  });
  return () => {
    removeCommand();
    removePanel();
  };
}
