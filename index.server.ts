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
  craftProjectFacts,
  craftPreview,
  craftPlay,
  craftPinsList,
  craftPinEstimate,
  craftPinCreate,
  craftPinOpen,
  craftPinStop,
  craftPinRename,
  craftPinDelete,
  craftAddReferences,
  craftAddNote,
  craftSettingsGet,
  craftSettingsSet,
  craftEnginesList,
  craftEnginesInstall,
  craftEnginesOpenApp,
  craftEnginesStopAnalysis,
  craftPluginsList,
  craftPluginsAdd,
  craftPluginsRemove,
  craftPluginsRefresh,
  craftBuildBudget,
  craftCommandLimit,
  craftProjectAssets,
  craftGameScan,
  craftGameList,
  craftGameExport,
  craftGameExtract,
} from './shared/actions';
import type { BridgeHost } from './server/agent-bridge';
import { readAgent, writeAgent } from './server/agent-choice';
import { installBundledPanel } from './server/bundled';
import { readStatus, resolveCli } from './server/cli';
import {
  answerQuestion,
  inspectProject,
  listProjects,
  manageProject,
  projectApprovals,
  projectBuildBudget,
  projectCommandLimit,
  projectFolder,
  projectQuestions,
  projectAssets,
  selectTarget,
  showProject,
  workbenchProject,
} from './server/inspect';
import { addBuildNote, addReferences, stagePictures } from './server/pictures';
import {
  createPin,
  deletePin,
  estimatePin,
  listProjectPins,
  openPin,
  PinRuntime,
  playProject,
  renamePin,
  stopPin,
} from './server/pins';
import { builtSiteDir, projectAppDir, projectFacts, StaticSiteManager } from './server/preview';
import {
  addPlugin,
  installEngine,
  listEngines,
  listPlugins,
  openEngineApp,
  refreshPlugins,
  removePlugin,
  setSetting,
  showSettings,
  stopAnalysis,
} from './server/settings';
import { exportGamePicture, extractGameFile, listGameArchive, scanGame } from './server/game';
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
  const previews = new StaticSiteManager();
  const pinRuntime = new PinRuntime();
  const configDir = path.join(root, 'config');
  // The panel arrived with the add-on; unpacking it must not delay the add-on's start.
  const unpacked = installBundledPanel((server as { host?: { pluginDirectory?: string } }).host?.pluginDirectory, {
    root,
  }).catch((error) => {
    console.warn(`[craft-anything] could not unpack the panel: ${(error as Error).message}`);
    return false;
  });
  const findPanel = async () => {
    await unpacked;
    return resolveCli(root);
  };

  async function personCli(): Promise<string> {
    const cli = await findPanel();
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    return resolveSiblingCli(cli.path);
  }

  async function resolveProjectFor(amble: PluginHandlerContext['amble'], workspaceId: string, project: string) {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await findPanel();
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    return { directory, cli: cli.path, folder };
  }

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
    const cli = await findPanel();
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

  server.handle(craftStatus, async () => {
    await unpacked;
    return readStatus(root);
  });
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
    const cli = await findPanel();
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    return inspectProject({ cli: cli.path, workspaceDirectory: directory, view });
  });

  server.handle(craftWorkbench, async ({ workspaceId, view, mode, group, evidenceId }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await findPanel();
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
    const cli = await findPanel();
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const result = await listProjects({ cli: cli.path, workspaceDirectory: directory });
    return { ...result, runs: rebuilds.list(workspaceId) };
  });

  server.handle(craftProject, async ({ workspaceId, project }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await findPanel();
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    return showProject({ cli: cli.path, workspaceDirectory: directory, project });
  });

  server.handle(craftAnswerQuestion, async ({ workspaceId, project, id, choice, text, allow, always }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await findPanel();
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
    const cli = await findPanel();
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
    const cli = await findPanel();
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

  server.handle(craftContinueProject, async ({ workspaceId, project, request, resume, mode, pictures }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    if (resume && pictures && pictures.length > 0) throw new Error('Send pictures with a message, not with Continue.');
    const staged = pictures && pictures.length > 0 ? await stagePictures(root, pictures) : undefined;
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
        pictures: staged,
      },
      host: bridgeHost(amble),
    });
    return { run };
  });

  server.handle(craftManageProject, async ({ workspaceId, project, action, name, confirm }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const cli = await findPanel();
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
    const cli = await findPanel();
    if (!cli) throw new Error('Install the Craft Anything tools first.');
    const result = await selectTarget({ cli: cli.path, workspaceDirectory: directory, targetId });
    return { result };
  });

  server.handle(craftStartMake, async ({ workspaceId, kind, target, request, mode, existing, pictures, generateAssets }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const staged = pictures && pictures.length > 0 ? await stagePictures(root, pictures) : undefined;
    const run = await rebuilds.start({
      workspaceId,
      directory,
      input: { kind, target, request, mode, existing, pictures: staged, generateAssets },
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

  server.handle(craftProjectFacts, async ({ workspaceId, project }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    return projectFacts(folder);
  });

  server.handle(craftPreview, async ({ workspaceId, project }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    const app = await projectAppDir(folder);
    const site = await builtSiteDir(app);
    if (!site) throw new Error('There is no built website in this project yet. Finish a build first; a game or app is started with Play.');
    const url = await previews.openUrl(site);
    return { url, site };
  });

  server.handle(craftPlay, async ({ workspaceId, project, another }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await playProject({ cli: await personCli(), configDir, projectFolder: resolved.folder, another, runtime: pinRuntime });
    return { result };
  });

  server.handle(craftPinsList, async ({ workspaceId, project }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const person = await personCli();
    if (project) {
      const folder = await projectFolder({ workspaceDirectory: directory, project });
      const result = await listProjectPins({ cli: person, configDir, projectFolder: folder, projectKey: project, runtime: pinRuntime });
      return { result };
    }
    // Only the panel program answers --call-tool; its sibling command-line tool refuses it.
    const panel = await findPanel();
    if (!panel) throw new Error('Install the Craft Anything tools first.');
    const listed = await listProjects({ cli: panel.path, workspaceDirectory: directory });
    const raw = listed.data && typeof listed.data === 'object' && !Array.isArray(listed.data) ? (listed.data as Record<string, unknown>) : {};
    const projects = Array.isArray(raw.projects) ? raw.projects : [];
    const rows: unknown[] = [];
    for (const value of projects) {
      const item = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
      const folder = typeof item.folder === 'string' ? item.folder : '';
      const key = typeof item.key === 'string' ? item.key : '';
      if (!folder) continue;
      try {
        const result = await listProjectPins({ cli: person, configDir, projectFolder: folder, projectKey: key, runtime: pinRuntime });
        if (Array.isArray(result.pins)) rows.push(...result.pins);
      } catch {
        // skip a damaged project
      }
    }
    let copied = 0;
    for (const row of rows) {
      const entry = row && typeof row === 'object' && !Array.isArray(row) ? (row as Record<string, unknown>) : {};
      const pin = entry.pin && typeof entry.pin === 'object' ? (entry.pin as Record<string, unknown>) : {};
      if (typeof pin.bytes === 'number') copied += pin.bytes;
    }
    return { result: { count: rows.length, pins: rows, copied_bytes: copied } };
  });

  server.handle(craftPinEstimate, async ({ workspaceId, project }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await estimatePin({ cli: await personCli(), configDir, projectFolder: resolved.folder });
    return { result };
  });

  server.handle(craftPinCreate, async ({ workspaceId, project, mode, name }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await createPin({ cli: await personCli(), configDir, projectFolder: resolved.folder, mode, name });
    return { result };
  });

  server.handle(craftPinOpen, async ({ workspaceId, project, pin, another }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await openPin({ cli: await personCli(), configDir, projectFolder: resolved.folder, pin, another, runtime: pinRuntime });
    return { result };
  });

  server.handle(craftPinStop, async ({ workspaceId, project, pin }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await stopPin({ cli: await personCli(), configDir, projectFolder: resolved.folder, pin, runtime: pinRuntime });
    return { result };
  });

  server.handle(craftPinRename, async ({ workspaceId, project, pin, name }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await renamePin({ cli: await personCli(), configDir, projectFolder: resolved.folder, pin, name });
    return { result };
  });

  server.handle(craftPinDelete, async ({ workspaceId, project, pin }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await deletePin({ cli: await personCli(), configDir, projectFolder: resolved.folder, pin, runtime: pinRuntime });
    return { result };
  });

  server.handle(craftAddReferences, async ({ workspaceId, project, pictures }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    const result = await addReferences(folder, pictures);
    return { result };
  });

  server.handle(craftAddNote, async ({ workspaceId, project, text, pictures }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const folder = await projectFolder({ workspaceDirectory: directory, project });
    const result = await addBuildNote(folder, text, pictures ?? []);
    return { result };
  });

  server.handle(craftSettingsGet, async () => {
    return showSettings({ cli: await personCli(), configDir });
  });

  server.handle(craftSettingsSet, async ({ key, value }) => {
    const result = await setSetting({ cli: await personCli(), configDir, key, value });
    return { result };
  });

  server.handle(craftEnginesList, async () => {
    const result = await listEngines({ cli: await personCli(), configDir });
    return { result };
  });

  server.handle(craftEnginesInstall, async ({ engine }) => {
    const result = await installEngine({ cli: await personCli(), configDir, engine });
    return { result };
  });

  server.handle(craftEnginesOpenApp, async ({ app }) => {
    const result = await openEngineApp({ cli: await personCli(), configDir, app });
    return { result };
  });

  server.handle(craftEnginesStopAnalysis, async ({ workspaceId, project }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await stopAnalysis({ cli: await personCli(), configDir, project: resolved.folder });
    return { result };
  });

  server.handle(craftPluginsList, async () => {
    const result = await listPlugins({ cli: await personCli(), configDir });
    return { result };
  });

  server.handle(craftPluginsAdd, async ({ id, name, command, args, url, replace }) => {
    const result = await addPlugin({ cli: await personCli(), configDir, id, name, command, args, url, replace });
    return { result };
  });

  server.handle(craftPluginsRemove, async ({ id }) => {
    const result = await removePlugin({ cli: await personCli(), configDir, id });
    return { result };
  });

  server.handle(craftPluginsRefresh, async ({ id }) => {
    const result = await refreshPlugins({ cli: await personCli(), configDir, id });
    return { result };
  });

  server.handle(craftBuildBudget, async ({ workspaceId, project, budgetUsd, noLimit }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await projectBuildBudget({ cli: await personCli(), configDir, workspaceDirectory: resolved.directory, project, budgetUsd, noLimit });
    return { result };
  });

  server.handle(craftCommandLimit, async ({ workspaceId, project, minutes, fromSettings }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await projectCommandLimit({ cli: await personCli(), configDir, workspaceDirectory: resolved.directory, project, minutes, fromSettings });
    return { result };
  });

  server.handle(craftProjectAssets, async ({ workspaceId, project, allow, budgetUsd }, { amble }) => {
    const resolved = await resolveProjectFor(amble, workspaceId, project);
    const result = await projectAssets({ cli: await personCli(), configDir, workspaceDirectory: resolved.directory, project, allow, budgetUsd });
    return { result };
  });

  server.handle(craftGameScan, async ({ workspaceId, folder }, { amble }) => {
    await workspaceDirectory(amble, workspaceId);
    const result = await scanGame({ cli: await personCli(), configDir, folder });
    return { result };
  });

  server.handle(craftGameList, async ({ archive, kind, filter }) => {
    const result = await listGameArchive({ cli: await personCli(), configDir, archive, kind, filter });
    return { result };
  });

  server.handle(craftGameExport, async ({ workspaceId, archive, kind, item, outputFolder }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const result = await exportGamePicture({ cli: await personCli(), configDir, workspaceDirectory: directory, archive, kind, item, outputFolder });
    return { result };
  });

  server.handle(craftGameExtract, async ({ workspaceId, archive, file, outputFolder, limit }, { amble }) => {
    const directory = await workspaceDirectory(amble, workspaceId);
    const result = await extractGameFile({ cli: await personCli(), configDir, workspaceDirectory: directory, archive, file, outputFolder, limit });
    return { result };
  });

  return () => {
    panels.dispose();
    rebuilds.dispose();
    previews.dispose();
    pinRuntime.dispose();
  };
}
