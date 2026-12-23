import path from 'node:path';
import { callPersonTool } from './inspect';
import { StaticSiteManager } from './preview';

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function pinKey(folder: string, pin: number): string {
  return path.resolve(folder) + '#' + String(pin);
}

/** Run state that the one-shot CLI cannot keep between calls: served pin sites and started pids. */
export class PinRuntime {
  private readonly sites = new StaticSiteManager();
  private readonly pids = new Map<string, number[]>();

  pidsFor(key: string): number[] {
    const list = (this.pids.get(key) ?? []).filter(alive);
    if (list.length > 0) this.pids.set(key, list);
    else this.pids.delete(key);
    return list;
  }

  addPid(key: string, pid: number): void {
    if (!Number.isInteger(pid) || pid <= 0) return;
    const list = this.pidsFor(key);
    if (!list.includes(pid)) list.push(pid);
    this.pids.set(key, list);
  }

  killPids(key: string): number {
    const list = this.pidsFor(key);
    let stopped = 0;
    for (const pid of list) {
      try {
        process.kill(pid);
        stopped += 1;
      } catch {
        // already gone
      }
    }
    this.pids.delete(key);
    return stopped;
  }

  siteUrl(folder: string): string | null {
    return this.sites.urlOf(folder);
  }

  openSite(folder: string): Promise<string> {
    return this.sites.openUrl(folder);
  }

  stopSite(folder: string): Promise<boolean> {
    return this.sites.stop(folder);
  }

  augment(row: Record<string, unknown>, projectKeyValue?: string): Record<string, unknown> {
    const pin = recordOf(row.pin);
    const id = numberOrNull(pin.id);
    const folder = typeof row.folder === 'string' ? row.folder : '';
    const key = id !== null && folder ? pinKey(folder, id) : '';
    const pids = key ? this.pidsFor(key) : [];
    const site = pin.site === true && folder ? this.sites.urlOf(path.join(folder, 'app')) : null;
    const out: Record<string, unknown> = { ...row, running: Boolean(site) || pids.length > 0, url: site, pids };
    if (projectKeyValue !== undefined) out.projectKey = projectKeyValue;
    return out;
  }

  dispose(): void {
    this.sites.dispose();
    this.pids.clear();
  }
}

export async function listProjectPins(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  projectKey?: string;
  runtime: PinRuntime;
}): Promise<Record<string, unknown>> {
  const data = await callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pins-list',
    params: { project: options.projectFolder },
    timeoutMs: 30_000,
  });
  const record = recordOf(data);
  const pins = (Array.isArray(record.pins) ? record.pins : []).map((row) =>
    options.runtime.augment(recordOf(row), options.projectKey),
  );
  return { ...record, count: pins.length, pins };
}

export async function estimatePin(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
}): Promise<unknown> {
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pin-create',
    params: { project: options.projectFolder, estimate: true },
    timeoutMs: 60_000,
  });
}

export async function createPin(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  mode?: 'frozen' | 'light';
  name?: string;
}): Promise<unknown> {
  const params: Record<string, unknown> = { project: options.projectFolder, mode: options.mode ?? 'frozen' };
  if (options.name?.trim()) params.name = options.name.trim();
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pin-create',
    params,
    timeoutMs: 5 * 60 * 1000,
  });
}

export async function renamePin(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  pin: number;
  name: string;
}): Promise<unknown> {
  const name = options.name.trim();
  if (!name) throw new Error('Give the pin a name.');
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pin-rename',
    params: { project: options.projectFolder, pin: options.pin, name },
  });
}

export async function deletePin(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  pin: number;
  runtime: PinRuntime;
}): Promise<unknown> {
  const listed = await callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pins-list',
    params: { project: options.projectFolder },
  });
  const rows = Array.isArray(recordOf(listed).pins) ? (recordOf(listed).pins as unknown[]) : [];
  const row = rows.map(recordOf).find((item) => numberOrNull(recordOf(item.pin).id) === options.pin);
  if (!row) throw new Error('This project has no pin ' + String(options.pin) + '.');
  if (options.runtime.augment(row).running === true) {
    const name = String(recordOf(row.pin).name ?? 'This pin');
    throw new Error(name + ' is open. Close it first, then remove it.');
  }
  return callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pin-delete',
    params: { project: options.projectFolder, pin: options.pin, confirm: true },
  });
}

export async function openPin(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  pin: number;
  another?: boolean;
  runtime: PinRuntime;
}): Promise<unknown> {
  const listed = await callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pins-list',
    params: { project: options.projectFolder },
  });
  const rows = Array.isArray(recordOf(listed).pins) ? (recordOf(listed).pins as unknown[]) : [];
  const row = rows.map(recordOf).find((item) => numberOrNull(recordOf(item.pin).id) === options.pin);
  if (!row) throw new Error('This project has no pin ' + String(options.pin) + '.');
  const pin = recordOf(row.pin);
  const folder = typeof row.folder === 'string' ? row.folder : '';
  if (pin.site === true && folder) {
    const appDir = path.join(folder, 'app');
    const before = options.runtime.siteUrl(appDir);
    const url = await options.runtime.openSite(appDir);
    return { pin: options.pin, already_running: before !== null, url };
  }
  const key = folder ? pinKey(folder, options.pin) : '';
  const pids = key ? options.runtime.pidsFor(key) : [];
  if (pids.length > 0 && options.another !== true) {
    return { pin: options.pin, already_running: true, brought_to_front: false, pid: pids[0] };
  }
  const params: Record<string, unknown> = { project: options.projectFolder, pin: options.pin };
  if (options.another === true) params.another = true;
  const result = await callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pin-open',
    params,
    allowRun: true,
    timeoutMs: 30_000,
  });
  const record = recordOf(result);
  const pid = numberOrNull(record.pid);
  if (key && pid !== null && record.already_running !== true) options.runtime.addPid(key, pid);
  return { pin: options.pin, ...record };
}

export async function stopPin(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  pin: number;
  runtime: PinRuntime;
}): Promise<unknown> {
  const listed = await callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-pins-list',
    params: { project: options.projectFolder },
  });
  const rows = Array.isArray(recordOf(listed).pins) ? (recordOf(listed).pins as unknown[]) : [];
  const row = rows.map(recordOf).find((item) => numberOrNull(recordOf(item.pin).id) === options.pin);
  if (!row) throw new Error('This project has no pin ' + String(options.pin) + '.');
  const pin = recordOf(row.pin);
  const folder = typeof row.folder === 'string' ? row.folder : '';
  let stopped = 0;
  if (pin.site === true && folder) {
    if (await options.runtime.stopSite(path.join(folder, 'app'))) stopped += 1;
  }
  const key = folder ? pinKey(folder, options.pin) : '';
  if (key) stopped += options.runtime.killPids(key);
  try {
    const result = await callPersonTool({
      cli: options.cli,
      configDir: options.configDir,
      tool: 'project-pin-stop',
      params: { project: options.projectFolder, pin: options.pin },
    });
    const reported = numberOrNull(recordOf(result).stopped);
    if (reported !== null) stopped = Math.max(stopped, reported);
  } catch (error) {
    if (stopped === 0) throw error;
  }
  return { pin: options.pin, stopped };
}

export async function playProject(options: {
  cli: string;
  configDir?: string;
  projectFolder: string;
  another?: boolean;
  runtime: PinRuntime;
}): Promise<unknown> {
  const key = 'play:' + path.resolve(options.projectFolder);
  const pids = options.runtime.pidsFor(key);
  if (pids.length > 0 && options.another !== true) {
    return { already_running: true, brought_to_front: false, pid: pids[0] };
  }
  const params: Record<string, unknown> = { project: options.projectFolder };
  if (options.another === true) params.another = true;
  const result = await callPersonTool({
    cli: options.cli,
    configDir: options.configDir,
    tool: 'project-play',
    params,
    allowRun: true,
    timeoutMs: 30_000,
  });
  const record = recordOf(result);
  const pid = numberOrNull(record.pid);
  if (pid !== null && record.already_running !== true) options.runtime.addPid(key, pid);
  return result;
}
