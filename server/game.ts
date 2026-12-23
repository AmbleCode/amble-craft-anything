import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { GameArchiveKind } from '../shared/actions';
import { callPersonTool } from './inspect';
import { settingsDeepMode } from './settings';

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function cleanName(value: string, fallback: string): string {
  const base = value.split(String.fromCharCode(92)).join('/').split('/').pop() ?? '';
  let cleaned = Array.from(base)
    .filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"|?*'.includes(ch))
    .join('')
    .trim();
  while (cleaned.endsWith('.') || cleaned.endsWith(' ')) cleaned = cleaned.slice(0, -1);
  return cleaned || fallback;
}

async function requireDeep(options: { cli: string; configDir?: string }): Promise<void> {
  if (!(await settingsDeepMode(options))) {
    throw new Error('Deep mode is off. Turn on Deep mode to look inside a game — only for games you made or whose owner lets you.');
  }
}

function requireAbsolute(value: string, what: string): string {
  const trimmed = value.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) throw new Error('Use the full path of the ' + what + '.');
  return path.resolve(trimmed);
}

async function resolveWorkspaceFolder(workspaceDirectory: string, requested: string | undefined, fallback: string): Promise<string> {
  const workspace = path.resolve(workspaceDirectory);
  const candidate = requested?.trim() ? (path.isAbsolute(requested.trim()) ? requested.trim() : path.join(workspace, requested.trim())) : path.join(workspace, fallback);
  const resolved = path.resolve(candidate);
  const rel = path.relative(workspace, resolved);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw new Error('Save inside this workspace. Choose a folder under the workspace folder.');
  }
  await mkdir(resolved, { recursive: true });
  return resolved;
}

export async function scanGame(options: {
  cli: string;
  configDir?: string;
  folder: string;
}): Promise<{ folder: string; archives: unknown[]; profile: unknown }> {
  await requireDeep(options);
  const folder = requireAbsolute(options.folder, 'game folder');
  try {
    const info = await stat(folder);
    if (!info.isDirectory()) throw new Error('not a folder');
  } catch {
    throw new Error('That game folder was not found: ' + folder);
  }
  const base = { cli: options.cli, configDir: options.configDir };
  const listed = await callPersonTool({
    ...base,
    tool: 'game-archives-list',
    params: { path: folder },
    timeoutMs: 5 * 60 * 1000,
  });
  const record = recordOf(listed);
  const archives = Array.isArray(record.archives) ? record.archives : [];
  let profile: unknown = null;
  try {
    profile = await callPersonTool({
      ...base,
      tool: 'core-target-triage',
      params: { path: folder },
      timeoutMs: 2 * 60 * 1000,
    });
  } catch {
    profile = null;
  }
  return { folder, archives, profile };
}

export async function listGameArchive(options: {
  cli: string;
  configDir?: string;
  archive: string;
  kind: GameArchiveKind;
  filter?: string;
}): Promise<unknown> {
  await requireDeep({ cli: options.cli, configDir: options.configDir });
  const archive = requireAbsolute(options.archive, 'game archive');
  const base = { cli: options.cli, configDir: options.configDir, timeoutMs: 5 * 60 * 1000 };
  const filter = options.filter?.trim();
  if (options.kind === 'unreal_pak') {
    return callPersonTool({ ...base, tool: 'game-pak-list', params: { path: archive, filter: filter || '.uasset', limit: 20000 } });
  }
  if (options.kind === 'unreal_iostore') {
    return callPersonTool({ ...base, tool: 'game-iostore-list', params: { path: archive, ...(filter ? { filter } : {}), limit: 2000 } });
  }
  if (options.kind === 'unity_assets') {
    return callPersonTool({ ...base, tool: 'game-unity-list', params: { path: archive, filter: filter || 'texture2d', limit: 20000 } });
  }
  return callPersonTool({ ...base, tool: 'game-unity-bundle-list', params: { path: archive, limit: 2000 } });
}

export async function exportGamePicture(options: {
  cli: string;
  configDir?: string;
  workspaceDirectory: string;
  archive: string;
  kind: GameArchiveKind;
  item: Record<string, unknown>;
  outputFolder?: string;
}): Promise<unknown> {
  await requireDeep({ cli: options.cli, configDir: options.configDir });
  if (options.kind === 'unreal_iostore') throw new Error('Pictures cannot be saved from IoStore containers yet; you can see what is inside.');
  const archive = requireAbsolute(options.archive, 'game archive');
  const folder = await resolveWorkspaceFolder(options.workspaceDirectory, options.outputFolder, 'game-files-exports');
  const rawName =
    typeof options.item.path === 'string'
      ? options.item.path
      : typeof options.item.name === 'string'
        ? options.item.name
        : typeof options.item.file === 'string'
          ? options.item.file
          : String(options.item.path_id ?? 'picture');
  const withoutExt = rawName.toLowerCase().endsWith('.uasset') ? rawName.slice(0, -7) : rawName;
  const stem = cleanName(withoutExt, 'picture');
  const output = path.join(folder, stem + '.png');
  const base = { cli: options.cli, configDir: options.configDir, timeoutMs: 5 * 60 * 1000 };
  if (options.kind === 'unreal_pak') {
    if (typeof options.item.path !== 'string' || !options.item.path) throw new Error('That row has no file path to save.');
    return callPersonTool({
      ...base,
      tool: 'game-unreal-texture-export',
      params: { path: archive, file: options.item.path, output, permission: true },
    });
  }
  const params: Record<string, unknown> = { path: archive, path_id: options.item.path_id, output };
  if (typeof options.item.file === 'string' && options.item.file) params.file = options.item.file;
  return callPersonTool({ ...base, tool: 'game-unity-asset-export', params });
}

export async function extractGameFile(options: {
  cli: string;
  configDir?: string;
  workspaceDirectory: string;
  archive: string;
  file: string;
  outputFolder?: string;
  limit?: number;
}): Promise<unknown> {
  await requireDeep({ cli: options.cli, configDir: options.configDir });
  const archive = requireAbsolute(options.archive, 'game archive');
  const folder = await resolveWorkspaceFolder(options.workspaceDirectory, options.outputFolder, 'game-files-exports');
  const wanted = options.file.trim();
  if (!wanted) throw new Error('Choose a file or folder in the pak to take out.');
  let output: string;
  if (wanted.endsWith('/')) {
    output = folder;
  } else {
    const stem = cleanName(wanted, 'extracted-file');
    output = path.join(folder, stem);
  }
  const params: Record<string, unknown> = { path: archive, file: wanted, output };
  if (typeof options.limit === 'number') params.limit = options.limit;
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'game-pak-extract',
    params,
    timeoutMs: 10 * 60 * 1000,
  });
}
