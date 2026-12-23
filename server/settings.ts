import { callPersonTool } from './inspect';

export interface PersonOptions {
  cli: string;
  configDir?: string;
}

export async function showSettings(options: PersonOptions): Promise<{ path: string; settings: unknown }> {
  const out = await callPersonTool({ cli: options.cli, configDir: options.configDir, tool: 'settings-show', params: {} });
  if (!out || typeof out !== 'object') return { path: '', settings: out };
  const record = out as Record<string, unknown>;
  return {
    path: typeof record.path === 'string' ? record.path : '',
    settings: record.settings ?? null,
  };
}

export async function settingsDeepMode(options: PersonOptions): Promise<boolean> {
  const { settings } = await showSettings(options);
  return Boolean(settings && typeof settings === 'object' && (settings as Record<string, unknown>).deep_mode === true);
}

export async function setSetting(options: PersonOptions & { key: string; value: unknown }): Promise<unknown> {
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'settings-set',
    params: { key: options.key, value: options.value },
  });
}

export async function listEngines(options: PersonOptions): Promise<unknown> {
  return callPersonTool({ cli: options.cli, configDir: options.configDir, tool: 'engines-list', params: {} });
}

export async function installEngine(options: PersonOptions & { engine: string }): Promise<unknown> {
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'engines-install',
    params: { engine: options.engine },
    allowRun: true,
    timeoutMs: 20 * 60 * 1000,
  });
}

export async function openEngineApp(options: PersonOptions & { app: 'unity_hub' | 'epic_launcher' }): Promise<unknown> {
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'engines-app-open',
    params: { app: options.app },
    allowRun: true,
  });
}

export async function stopAnalysis(options: PersonOptions & { project: string }): Promise<unknown> {
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'engines-analysis-stop',
    params: { project: options.project },
  });
}

export async function listPlugins(options: PersonOptions): Promise<unknown> {
  return callPersonTool({ cli: options.cli, configDir: options.configDir, tool: 'plugins-list', params: {} });
}

export async function addPlugin(
  options: PersonOptions & { id: string; name?: string; command?: string; args?: string[]; url?: string; replace?: boolean },
): Promise<unknown> {
  const params: Record<string, unknown> = { id: options.id };
  if (options.name?.trim()) params.name = options.name.trim();
  if (options.command?.trim()) {
    params.command = options.command.trim();
    params.args = options.args ?? [];
  }
  if (options.url?.trim()) params.url = options.url.trim();
  if (options.replace === true) params.replace = true;
  return callPersonTool({ cli: options.cli, configDir: options.configDir, tool: 'plugins-add', params });
}

export async function removePlugin(options: PersonOptions & { id: string }): Promise<unknown> {
  return callPersonTool({ cli: options.cli, configDir: options.configDir, tool: 'plugins-remove', params: { id: options.id } });
}

export async function refreshPlugins(options: PersonOptions & { id?: string }): Promise<unknown> {
  const params: Record<string, unknown> = {};
  if (options.id?.trim()) params.id = options.id.trim();
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'plugins-refresh',
    params,
    allowRun: true,
    timeoutMs: 120_000,
  });
}
