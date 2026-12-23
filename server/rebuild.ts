// Starts and tracks the upstream headless rebuild CLI as an ordinary Amble-agent build.
// Each job gets its own loopback ACP bridge, so Craft Anything's Study/Build/Check flow runs with
// the Amble agent chosen in the panel setup and every permission request stays in Amble chat.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CraftMode, CraftRun } from '../shared/actions';
import { makeTargetArg, urlProblem, type MakeKind } from '../shared/workbench';
import { startAgentBridge, type AgentBridge, type BridgeHost } from './agent-bridge';
import { readAgent } from './agent-choice';
import { resolveCli } from './cli';
import { withAmbleAgentConfig } from './rebuild-config';

const NL = String.fromCharCode(10);
const MAX_LOG_LINES = 160;
const MAX_LOG_LINE = 600;

export interface RebuildInput {
  kind: MakeKind;
  target?: string;
  request: string;
  mode: CraftMode;
}

export interface RebuildStartOptions {
  workspaceId: string;
  directory: string;
  input: RebuildInput;
  host: BridgeHost;
}

interface InternalRun {
  run: CraftRun;
  child: ChildProcessWithoutNullStreams;
  bridge: AgentBridge;
  stopped: boolean;
  finished: boolean;
}

/** The command-line tool ships beside the panel binary in the same verified archive. */
export function cliSiblingPath(panelPath: string, platform: string = process.platform): string {
  const name = platform === 'win32' ? 'craft-anything-cli.exe' : 'craft-anything-cli';
  return path.join(path.dirname(panelPath), name);
}

export async function resolveSiblingCli(panelPath: string, platform: string = process.platform): Promise<string> {
  const candidate = cliSiblingPath(panelPath, platform);
  try {
    if ((await stat(candidate)).isFile()) return candidate;
  } catch {
    // missing
  }
  throw new Error('The Craft Anything command-line tool is missing beside the panel. Reinstall the panel.');
}

async function writeAgentConfig(root: string, panelPath: string, projectsDir: string): Promise<void> {
  const file = path.join(root, 'config', 'config.toml');
  let existing: string | null = null;
  try {
    existing = await readFile(file, 'utf8');
  } catch {
    existing = null;
  }
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, withAmbleAgentConfig(existing, panelPath, projectsDir), 'utf8');
}

function validateInput(input: RebuildInput): string {
  const request = input.request.trim();
  if (!request) throw new Error('Say what you want first.');
  if (input.kind === 'website') {
    const target = makeTargetArg(input.kind, input.target, request);
    const problem = urlProblem(target);
    if (!target) throw new Error('Enter the website address first.');
    if (problem) throw new Error(problem);
    return target;
  }
  if (input.kind === 'fresh') return '-';
  const target = makeTargetArg(input.kind, input.target, request);
  if (!target) throw new Error(input.kind === 'game' ? 'Choose the game file or folder first.' : 'Choose the app file or folder first.');
  if (!path.isAbsolute(target)) throw new Error('Choose the full path to the app or game.');
  return target;
}

function pushLog(run: CraftRun, line: string): void {
  const trimmed = line.replaceAll(String.fromCharCode(13), '').trimEnd();
  if (!trimmed) return;
  run.log.push(trimmed.slice(0, MAX_LOG_LINE));
  if (run.log.length > MAX_LOG_LINES) run.log.splice(0, run.log.length - MAX_LOG_LINES);
  const marker = 'Project: ';
  if (trimmed.startsWith(marker)) {
    const folder = trimmed.slice(marker.length).trim();
    if (folder) run.projectFolder = folder;
  }
}

export class RebuildManager {
  private readonly runs = new Map<string, InternalRun>();

  constructor(private readonly root: string) {}

  list(workspaceId: string): CraftRun[] {
    return [...this.runs.values()]
      .filter((entry) => entry.run.workspaceId === workspaceId)
      .map((entry) => ({ ...entry.run, log: [...entry.run.log] }))
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  async start(options: RebuildStartOptions): Promise<CraftRun> {
    const request = options.input.request.trim();
    const targetArg = validateInput(options.input);
    const agent = await readAgent(this.root);
    if (!agent) throw new Error('Choose an agent in Panel setup first.');
    const panel = await resolveCli(this.root);
    if (!panel) throw new Error('Install the Craft Anything panel first.');
    const cli = await resolveSiblingCli(panel.path);
    if (options.input.kind === 'app' || options.input.kind === 'game') {
      try {
        await stat(targetArg);
      } catch {
        throw new Error('That app or game path does not exist.');
      }
    }
    const projectsDir = path.join(options.directory, 'craft-anything');
    await mkdir(projectsDir, { recursive: true });
    await writeAgentConfig(this.root, panel.path, projectsDir);
    const bridge = await startAgentBridge({
      host: options.host,
      selection: () => readAgent(this.root),
    });
    const args = [
      options.input.mode === 'deep' ? '--deep' : '--clean-room',
      'rebuild',
      targetArg,
      request,
      '--projects-dir',
      projectsDir,
      '--backend',
      'Amble agent',
    ];
    const child = spawn(cli, args, {
      cwd: options.directory,
      env: {
        ...process.env,
        CRAFT_ANYTHING_CONFIG_DIR: path.join(this.root, 'config'),
        AMBLE_CRAFT_BRIDGE_PORT: String(bridge.port),
        AMBLE_CRAFT_BRIDGE_TOKEN: bridge.token,
        AMBLE_CRAFT_INBOX_ONLY: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const run: CraftRun = {
      id: randomUUID(),
      workspaceId: options.workspaceId,
      kind: options.input.kind,
      request,
      target: targetArg,
      mode: options.input.mode,
      status: 'running',
      projectFolder: null,
      log: [],
      startedAt: Date.now(),
      endedAt: null,
      exitCode: null,
      error: null,
    };
    const entry: InternalRun = { run, child, bridge, stopped: false, finished: false };
    this.runs.set(run.id, entry);
    const stdoutState = { buffer: '' };
    const stderrState = { buffer: '' };
    const consume = (state: { buffer: string }, chunk: Buffer | string) => {
      state.buffer += chunk.toString();
      const lines = state.buffer.split(NL);
      state.buffer = lines.pop() ?? '';
      for (const line of lines) pushLog(run, line);
    };
    child.stdout?.on('data', (chunk: Buffer) => consume(stdoutState, chunk));
    child.stderr?.on('data', (chunk: Buffer) => consume(stderrState, chunk));
    const finish = (code: number | null, failure?: string) => {
      if (entry.finished) return;
      entry.finished = true;
      if (stdoutState.buffer.trim()) pushLog(run, stdoutState.buffer);
      if (stderrState.buffer.trim()) pushLog(run, stderrState.buffer);
      run.endedAt = Date.now();
      run.exitCode = code;
      if (entry.stopped) {
        run.status = 'stopped';
      } else if (failure) {
        run.status = 'failed';
        run.error = failure;
      } else if (code === 0) {
        run.status = 'done';
      } else {
        run.status = 'failed';
        const last = run.log.slice().reverse().find((line) => line.trim());
        run.error = last ?? 'The build stopped with code ' + String(code ?? 'unknown') + '.';
      }
      void bridge.close().catch(() => undefined);
    };
    child.on('exit', (code: number | null) => finish(code));
    child.on('error', (error: Error) => finish(-1, error.message));
    return { ...run, log: [...run.log] };
  }

  stop(workspaceId: string, runId: string): void {
    const entry = this.runs.get(runId);
    if (!entry || entry.run.workspaceId !== workspaceId) throw new Error('That build is no longer running.');
    if (entry.run.status === 'done' || entry.run.status === 'failed' || entry.run.status === 'stopped') return;
    entry.stopped = true;
    entry.child.kill();
  }

  dispose(): void {
    for (const entry of this.runs.values()) {
      if (!entry.finished) {
        entry.stopped = true;
        try {
          entry.child.kill();
        } catch {
          // already gone
        }
      }
      void entry.bridge.close().catch(() => undefined);
    }
    this.runs.clear();
  }
}
