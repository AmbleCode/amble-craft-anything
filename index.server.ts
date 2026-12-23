import path from 'node:path';
import type { PluginHandlerContext, PluginServerContext } from '@amble/plugin/server';
import {
  craftAgentGet,
  craftAgentSet,
  craftAnswerQuestion,
  craftApprovals,
  craftContinueProject,
  craftManageProject,
  craftQuestions,
  craftSelectTarget,
  craftInspect,
  craftInstall,
  craftOpenTarget,
  craftPanelCommand,
  craftPanelEvents,
  craftProject,
  craftProjects,
  craftRemove,
  craftStartMake,
  craftStatus,
  craftStopMake,
  craftWorkbench,
  CRAFT_LABEL,
  getCraftAnythingProject,
  openCraftAnythingTarget,
  runCraftAnythingTool,
} from './shared/actions';
import type { BridgeHost } from './server/agent-bridge';
import { readAgent, writeAgent } from './server/agent-choice';
import { readStatus, resolveCli } from './server/cli';
import {
  answerQuestion,
  inspectProject,
  listProjects,
  manageProject,
  projectApprovals,
  projectFolder,
  projectQuestions,
  selectTarget,
  showProject,
  workbenchProject,
} from './server/inspect';
import { installCraftAnything, removeCraftAnything } from './server/install';
import { PanelManager } from './server/panel';
import { dataDirectory, legacyDataDirectories, migrateLegacyData } from './server/paths';
import { RebuildManager, resolveSiblingCli } from './server/rebuild';

async function workspaceDirectory(
  amble: PluginHandlerContext['amble'],
  workspaceId: string,
): Promise<string> {
  const workspace = amble.workspaces.ref(workspaceId);
  const directory = workspace.directory ?? (await workspace.refresh())?.workspaceDirectory ?? null;
  if (!directory) throw new Error('This workspace has no folder on this computer.');
  return directory;
}

/** The host's own agent API, so builds run under its providers and permission rules. */
function bridgeHost(amble: PluginHandlerContext['amble']): BridgeHost {
  return {
    create: (options) =>
      amble.agents.create({ ...options, labels: { [CRAFT_LABEL]: 'true' } } as never),
    ref: (id) => amble.agents.ref(id),
  } as BridgeHost;
}

/** The panel binary prints {"error": "text"} or {"error": ToolError} with a message field. */
function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const { message, remediation } = error as { message?: unknown; remediation?: unknown };
    if (typeof message === 'string' && message) {
      if (typeof remediation === 'string' && remediation) return message + ' ' + remediation;
      return message;
    }
    return JSON.stringify(error);
  }
  return String(error);
}

export default function contribute(server: PluginServerContext) {
  const root = dataDirectory();
  // Earlier versions kept their data under the old home (~/.paseo); copy it over once.
  migrateLegacyData(root, legacyDataDirectories());
  const panels = new PanelManager(root);
  const rebuilds = new RebuildManager(root);

  async function runTool(
    amble: PluginHandlerContext['amble'],
    workspaceId: string,
    tool: string,
    params: Record<string, unknown>,
    mode: 'clean-room' | 'deep' | 'project',
    timeoutMs: number,
  ): Promise<unknown> {
    const directory = await workspaceDirectory(amble, workspaceId);
    const project = path.join(directory, 'craft-anything.cany');
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything panel first.');
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);
    const args = ['--call-tool', tool, '--project', project, '--params', JSON.stringify(params)];
    if (mode !== 'project') args.push('--mode', mode);
    const { stdout } = await run(cli.path, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, CRAFT_ANYTHING_CONFIG_DIR: path.join(root, 'config') },
    });
    const parsed: unknown = JSON.parse(stdout);
    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
      throw new Error(errorText((parsed as { error: unknown }).error));
    }
    return parsed;
  }

  async function openTarget(
    amble: PluginHandlerContext['amble'],
    workspaceId: string,
    target: string,
    mode: 'clean-room' | 'deep',
  ): Promise<{ result: unknown }> {
    const isWeb = /^https?:[/][/]/iu.test(target);
    if (isWeb) {
      // Websites open as a visitor in Clean room; Deep mode adds reading the page's source.
      const result = await runTool(
        amble,
        workspaceId,
        'web_site_open',
        { url: target },
        mode,
        120_000,
      );
      return { result };
    }
    if (mode !== 'deep') {
      throw new Error(
        'Opening a local file, folder or app reads the original, so Clean room does not allow it. Pass mode deep only for software the person owns or may examine.',
      );
    }
    const result = await runTool(
      amble,
      workspaceId,
      'core_target_open',
      { path: target },
      mode,
      120_000,
    );
    return { result };
  }

  server.handle(craftStatus, () => readStatus(root));
  server.handle(craftAgentGet, async () => ({ provider: await readAgent(root) }));
  server.handle(craftAgentSet, async ({ provider }) => {
    await writeAgent(root, provider);
    return { provider };
  });
  server.handle(craftInstall, async () => {
    await installCraftAnything({ root });
    panels.dispose();
    return readStatus(root);
  });
  server.handle(craftRemove, async () => {
    panels.dispose();
    rebuilds.dispose();
    await removeCraftAnything(root);
    return readStatus(root);
  });

  server.handle(craftInspect, async ({ workspaceId, view }, { amble }) => {
    // The directory comes from the host's own record of the workspace, never from the caller.
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    return inspectProject({ cli: cli.path, workspaceDirectory: directory, view });
  });

  server.handle(craftWorkbench, async ({ workspaceId, view, mode, group, evidenceId }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    return workbenchProject({
      cli: cli.path,
      workspaceDirectory: directory,
      view,
      mode,
      group,
      evidenceId,
    });
  });

  server.handle(craftProjects, async ({ workspaceId }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const result = await listProjects({ cli: cli.path, workspaceDirectory: directory });
    return { ...result, runs: rebuilds.list(workspaceId) };
  });

  server.handle(craftProject, async ({ workspaceId, project }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    return showProject({ cli: cli.path, workspaceDirectory: directory, project });
  });

  server.handle(craftAnswerQuestion, async ({ workspaceId, project, id, choice, text, allow, always }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const person = await resolveSiblingCli(cli.path);
    const result = await answerQuestion({
      cli: person,
      configDir: path.join(root, 'config'),
      workspaceDirectory: directory,
      project,
      id,
      choice,
      text,
      allow,
      always,
    });
    return { result };
  });

  server.handle(craftApprovals, async ({ workspaceId, project, kind, mode }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const person = await resolveSiblingCli(cli.path);
    const result = await projectApprovals({
      cli: person,
      configDir: path.join(root, 'config'),
      workspaceDirectory: directory,
      project,
      kind,
      mode,
    });
    return { result };
  });

  server.handle(craftQuestions, async ({ workspaceId, project, mode }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const person = await resolveSiblingCli(cli.path);
    const result = await projectQuestions({
      cli: person,
      configDir: path.join(root, 'config'),
      workspaceDirectory: directory,
      project,
      mode,
    });
    return { result };
  });

  server.handle(craftContinueProject, async ({ workspaceId, project, request, resume, mode }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    const run = await rebuilds.start({
      workspaceId,
      directory,
      input: {
        kind: 'follow-up',
        target: folder,
        request: resume ? '' : (request ?? ''),
        mode,
        projectFolder: folder,
        resume,
      },
      host: bridgeHost(amble),
    });
    return { run };
  });

  server.handle(craftManageProject, async ({ workspaceId, project, action, name, confirm }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    if (action === 'delete') {
      const active = rebuilds
        .list(workspaceId)
        .some((run) => (run.status === 'running' || run.status === 'starting') && run.projectFolder === folder);
      if (active) throw new Error('Pause the build first, then delete the project.');
    }
    const person = await resolveSiblingCli(cli.path);
    const result = await manageProject({
      cli: person,
      configDir: path.join(root, 'config'),
      workspaceDirectory: directory,
      project,
      action,
      name,
      confirm,
    });
    return { result };
  });

  server.handle(craftSelectTarget, async ({ workspaceId, targetId }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await resolveCli(root);
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const result = await selectTarget({ cli: cli.path, workspaceDirectory: directory, targetId });
    return { result };
  });

  server.handle(craftStartMake, async ({ workspaceId, kind, target, request, mode }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const run = await rebuilds.start({
      workspaceId,
      directory,
      input: { kind, target, request, mode },
      host: bridgeHost(amble),
    });
    return { run };
  });

  server.handle(craftStopMake, async ({ workspaceId, runId }) => {
    rebuilds.stop(workspaceId, runId);
    return { ok: true as const };
  });

  server.handle(craftOpenTarget, async ({ workspaceId, path: target, mode }, { amble }) => {
    return openTarget(amble, workspaceId, target, mode);
  });

  server.handle(craftPanelEvents, async ({ workspaceId }, { amble, push, signal }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    await panels.stream(
      workspaceId,
      directory,
      (frame) => void push(frame),
      signal,
      bridgeHost(amble),
    );
  });

  server.handle(craftPanelCommand, async ({ workspaceId, event }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    await panels.command(workspaceId, directory, event, bridgeHost(amble));
    return { ok: true as const };
  });

  server.handle(getCraftAnythingProject, async ({ workspaceId }, { amble }) => {
    // Clean-room-safe read tools over the shared .cany project record; none look inside a target.
    // Run one at a time: every call also appends an entry to the project journal.
    const session = await runTool(
      amble,
      workspaceId,
      'core_session_show',
      {},
      'clean-room',
      30_000,
    );
    const evidence = await runTool(
      amble,
      workspaceId,
      'core_evidence_show',
      { detail: 'summary' },
      'clean-room',
      30_000,
    );
    const unknowns = await runTool(
      amble,
      workspaceId,
      'core_unknowns_show',
      {},
      'clean-room',
      30_000,
    );
    const investigation = await runTool(
      amble,
      workspaceId,
      'core_investigation_show',
      {},
      'clean-room',
      30_000,
    );
    return {
      project: 'craft-anything.cany',
      result: { session, evidence, unknowns, investigation },
    };
  });

  server.handle(openCraftAnythingTarget, async ({ workspaceId, path: target, mode }, { amble }) => {
    return openTarget(amble, workspaceId, target, mode);
  });

  server.handle(runCraftAnythingTool, async ({ workspaceId, tool, params, mode }, { amble }) => {
    const result = await runTool(amble, workspaceId, tool, params, mode, 120_000);
    return { result };
  });

  return () => {
    panels.dispose();
    rebuilds.dispose();
  };
}
