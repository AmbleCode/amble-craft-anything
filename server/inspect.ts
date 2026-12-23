import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CraftMode, InspectView, SavedGroup, WorkbenchView } from '../shared/actions';
import { viewNeedsDeep } from '../shared/workbench';

const run = promisify(execFile);

/** Fixed, read-only engine tools for each panel view. */
const VIEWS: Record<InspectView, { tool: string; params: Record<string, unknown> }> = {
  overview: { tool: 'core_session_show', params: {} },
  evidence: { tool: 'core_evidence_show', params: { detail: 'summary' } },
  unknowns: { tool: 'core_unknowns_show', params: {} },
  investigation: { tool: 'core_investigation_show', params: {} },
  journal: { tool: 'core_journal_read', params: {} },
};

export const PROJECT_FOLDER = 'craft-anything.cany';
export const BUILD_PROJECTS_FOLDER = 'craft-anything';

interface PanelToolOptions {
  cli: string;
  tool: string;
  params?: Record<string, unknown>;
  mode?: CraftMode;
  project?: string;
  timeoutMs?: number;
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const { message, remediation } = error as { message?: unknown; remediation?: unknown };
    if (typeof message === 'string' && message) {
      return typeof remediation === 'string' && remediation ? message + ' ' + remediation : message;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

/** One fixed --call-tool invocation; unwraps {result} and turns {error} into a thrown Error. */
export async function callPanelTool(options: PanelToolOptions): Promise<unknown> {
  const args = ['--call-tool', options.tool];
  if (options.project) args.push('--project', options.project);
  args.push('--params', JSON.stringify(options.params ?? {}));
  if (options.mode) args.push('--mode', options.mode);
  let stdout = '';
  try {
    const out = await run(options.cli, args, {
      timeout: options.timeoutMs ?? 20_000,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
    stdout = out.stdout;
  } catch (failure) {
    const failed = failure as { stdout?: unknown };
    if (typeof failed.stdout === 'string' && failed.stdout.trim()) stdout = failed.stdout;
    else throw failure;
  }
  const parsed: unknown = JSON.parse(stdout);
  if (parsed && typeof parsed === 'object' && 'error' in parsed) {
    throw new Error(errorText((parsed as { error: unknown }).error));
  }
  const data =
    parsed && typeof parsed === 'object' && 'result' in parsed
      ? (parsed as { result: unknown }).result
      : parsed;
  return data;
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

export async function inspectProject(options: {
  cli: string;
  workspaceDirectory: string;
  view: InspectView;
}): Promise<{ exists: boolean; data: unknown }> {
  const project = path.join(options.workspaceDirectory, PROJECT_FOLDER);
  // The CLI creates a missing project folder, so looking must not reach it before a study has.
  if (!(await isDirectory(project))) return { exists: false, data: null };
  // Clean room is passed explicitly: these views never read inside a target.
  const view = VIEWS[options.view];
  const data = await callPanelTool({
    cli: options.cli,
    tool: view.tool,
    params: view.params,
    mode: 'clean-room',
    project,
  });
  return { exists: true, data };
}

function activeTarget(session: unknown): { path: string; kind: string } | null {
  if (!session || typeof session !== 'object') return null;
  const record = session as Record<string, unknown>;
  const targets = Array.isArray(record.targets) ? record.targets : [];
  const activeId = typeof record.active_target === 'string' ? record.active_target : null;
  const candidates = targets.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === 'object'));
  const chosen = candidates.find((target) => target.target_id === activeId) ?? candidates[candidates.length - 1];
  if (!chosen) return null;
  const targetPath = typeof chosen.path === 'string' ? chosen.path : '';
  const kind = typeof chosen.kind === 'string' ? chosen.kind : '';
  if (!targetPath) return null;
  return { path: targetPath, kind };
}

function classTool(kind: string): string {
  if (kind === 'managed') return 'managed_members_list';
  if (kind === 'jar' || kind === 'java-class') return 'java_classes_find';
  if (kind === 'apk' || kind === 'dex') return 'android_classes_find';
  return 'apple_objc_classes_list';
}

/** Fixed read-only workbench views; Clean room refuses the views that look inside a target. */
export async function workbenchProject(options: {
  cli: string;
  workspaceDirectory: string;
  view: WorkbenchView;
  mode: CraftMode;
  group?: SavedGroup;
  evidenceId?: string;
}): Promise<{ exists: boolean; data: unknown; mode: CraftMode }> {
  const mode = options.mode;
  if (mode === 'clean-room' && viewNeedsDeep(options.view)) {
    throw new Error('Clean room does not look inside a target. Turn on Deep mode for software you own or may examine.');
  }
  const project = path.join(options.workspaceDirectory, PROJECT_FOLDER);
  if (!(await isDirectory(project))) return { exists: false, data: null, mode };
  const base = { cli: options.cli, project, mode, timeoutMs: 30_000 };
  switch (options.view) {
    case 'targets':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'core_session_show', params: {} }), mode };
    case 'functions':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'native_functions_list', params: {} }), mode };
    case 'strings':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'native_strings_browse', params: {} }), mode };
    case 'imports':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'native_named_addresses_list', params: {} }), mode };
    case 'sections':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'native_sections_list', params: {} }), mode };
    case 'resources':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'native_pe_resources_list', params: {} }), mode };
    case 'saved':
      return {
        exists: true,
        data: await callPanelTool({
          ...base,
          tool: 'core_evidence_groups_list',
          params: { group: options.group ?? 'functions', limit: 100 },
        }),
        mode,
      };
    case 'evidence': {
      const params = options.evidenceId
        ? { detail: 'complete', evidence_id: options.evidenceId }
        : { detail: 'summary' };
      return {
        exists: true,
        data: await callPanelTool({ ...base, tool: 'core_evidence_show', params }),
        mode,
      };
    }
    case 'unknowns':
      return { exists: true, data: await callPanelTool({ ...base, tool: 'core_unknowns_show', params: {} }), mode };
    case 'log':
      return {
        exists: true,
        data: await callPanelTool({ ...base, tool: 'core_journal_read', params: { limit: 100 } }),
        mode,
      };
    case 'modules': {
      const session = await callPanelTool({ ...base, tool: 'core_session_show', params: {} });
      const target = activeTarget(session);
      if (!target) throw new Error('Open a target first.');
      return {
        exists: true,
        data: await callPanelTool({
          ...base,
          tool: 'js_app_map',
          params: { input_path: target.path },
        }),
        mode,
      };
    }
    case 'classes': {
      const session = await callPanelTool({ ...base, tool: 'core_session_show', params: {} });
      const target = activeTarget(session);
      if (!target) throw new Error('Open a target first.');
      return {
        exists: true,
        data: await callPanelTool({
          ...base,
          tool: classTool(target.kind),
          params: {},
        }),
        mode,
      };
    }
  }
}

/** The relative folder key of a build project under <workspace>/craft-anything, or null if outside. */
export function projectKey(projectsDir: string, folder: string): string | null {
  if (!folder) return null;
  const relative = path.relative(path.resolve(projectsDir), path.resolve(folder));
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join('/');
}

/** Resolves a caller-supplied project key inside <workspace>/craft-anything, refusing traversal. */
export function resolveProjectDirectory(projectsDir: string, key: string): string {
  const trimmed = key.trim();
  if (!trimmed || trimmed.includes(':')) throw new Error('That project name is not valid.');
  if (path.isAbsolute(trimmed)) throw new Error('That project name is not valid.');
  const normalized = path.normalize(trimmed);
  if (normalized === '..' || normalized.startsWith('..' + path.sep)) throw new Error('That project name is not valid.');
  const resolved = path.resolve(projectsDir, normalized);
  const relative = path.relative(path.resolve(projectsDir), resolved);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('That project name is not valid.');
  }
  return resolved;
}

function projectsDirOf(workspaceDirectory: string): string {
  return path.join(workspaceDirectory, BUILD_PROJECTS_FOLDER);
}

export async function listProjects(options: {
  cli: string;
  workspaceDirectory: string;
}): Promise<{ projectsDir: string; exists: boolean; data: unknown }> {
  const projectsDir = projectsDirOf(options.workspaceDirectory);
  const data = await callPanelTool({
    cli: options.cli,
    tool: 'project_list',
    params: { projects_dir: projectsDir },
    mode: 'clean-room',
  });
  if (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).projects)) {
    const record = data as Record<string, unknown>;
    const projects = (record.projects as unknown[]).map((value) => {
      if (!value || typeof value !== 'object') return value;
      const project = value as Record<string, unknown>;
      const folder = typeof project.folder === 'string' ? project.folder : '';
      return { ...project, key: projectKey(projectsDir, folder) ?? '' };
    });
    return { projectsDir, exists: await isDirectory(projectsDir), data: { ...record, projects } };
  }
  return { projectsDir, exists: await isDirectory(projectsDir), data };
}

export async function showProject(options: {
  cli: string;
  workspaceDirectory: string;
  project: string;
}): Promise<{ exists: boolean; data: unknown }> {
  const projectsDir = projectsDirOf(options.workspaceDirectory);
  const folder = resolveProjectDirectory(projectsDir, options.project);
  if (!(await isDirectory(folder))) return { exists: false, data: null };
  const data = await callPanelTool({
    cli: options.cli,
    tool: 'project_show',
    params: { project: folder, limit: 200 },
    mode: 'clean-room',
  });
  return { exists: true, data };
}

export async function answerQuestion(options: {
  cli: string;
  workspaceDirectory: string;
  project: string;
  id: string;
  choice?: string;
  text?: string;
}): Promise<unknown> {
  const projectsDir = projectsDirOf(options.workspaceDirectory);
  const folder = resolveProjectDirectory(projectsDir, options.project);
  const params: Record<string, unknown> = { project: folder, id: options.id };
  if (options.choice !== undefined && options.choice.trim()) params.choice = options.choice.trim();
  if (options.text !== undefined && options.text.trim()) params.text = options.text.trim();
  return callPanelTool({
    cli: options.cli,
    tool: 'project_inbox_answer',
    params,
    mode: 'clean-room',
  });
}
