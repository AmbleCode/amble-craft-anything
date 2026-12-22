import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { InspectView } from "../shared/actions";

const run = promisify(execFile);

/** Fixed, read-only engine tools for each panel view. */
const VIEWS: Record<InspectView, { tool: string; params: Record<string, unknown> }> = {
  overview: { tool: "core_session_show", params: {} },
  evidence: { tool: "core_evidence_show", params: { detail: "summary" } },
  unknowns: { tool: "core_unknowns_show", params: {} },
  investigation: { tool: "core_investigation_show", params: {} },
  journal: { tool: "core_journal_read", params: {} },
};

export const PROJECT_FOLDER = "craft-anything.cany";

export async function inspectProject(options: {
  cli: string;
  workspaceDirectory: string;
  view: InspectView;
}): Promise<{ exists: boolean; data: unknown }> {
  const project = path.join(options.workspaceDirectory, PROJECT_FOLDER);
  // The CLI creates a missing project folder, so looking must not reach it before a study has.
  try {
    if (!(await stat(project)).isDirectory()) return { exists: false, data: null };
  } catch {
    return { exists: false, data: null };
  }
  // Clean room is passed explicitly: these views never read inside a target.
  const view = VIEWS[options.view];
  const args = [
    "--call-tool",
    view.tool,
    "--project",
    project,
    "--params",
    JSON.stringify(view.params),
    "--mode",
    "clean-room",
  ];
  const { stdout } = await run(options.cli, args, {
    timeout: 20_000,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  const parsed: unknown = JSON.parse(stdout);
  const data =
    parsed && typeof parsed === "object" && "result" in parsed
      ? (parsed as { result: unknown }).result
      : parsed;
  return { exists: true, data };
}
