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
  kind: MakeKind | 'follow-up';
  target?: string;
  request: string;
  mode: CraftMode;
  projectFolder?: string;
  resume?: boolean;
  pictures?: string[];
  existing?: 'edit' | 'start-from';
  generateAssets?: boolean;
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
  if (!target) {
    if (input.kind === 'project') throw new Error('Choose your project folder first.');
    throw new Error(input.kind === 'game' ? 'Choose the game file or folder first.' : 'Choose the app file or folder first.');
  }
  if (!path.isAbsolute(target)) {
    throw new Error(input.kind === 'project' ? 'Choose the full path to your project folder.' : 'Choose the full path to the app or game.');
  }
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
    const modeFlag = options.input.mode === 'deep' ? '--deep' : '--clean-room';
    const projectsDir = path.join(options.directory, 'craft-anything');
    let runKind: CraftRun['kind'] = options.input.kind;
    let targetArg = '-';
    let initialFolder: string | null = null;
    let args: string[];
    const continueFolder = options.input.projectFolder ? path.resolve(options.input.projectFolder) : null;
    if (continueFolder) {
      if (!options.input.resume && !request) throw new Error('Say what you want first.');
      runKind = 'follow-up';
      targetArg = continueFolder;
      initialFolder = continueFolder;
      args = [
        modeFlag,
        'rebuild',
        '-',
        options.input.resume ? '-' : request,
        '--continue-in',
        continueFolder,
        ...(options.input.resume ? ['--resume'] : []),
        '--backend',
        'Amble agent',
      ];
    } else {
      targetArg = validateInput(options.input);
      if (options.input.kind === 'project') {
        try {
          if (!(await stat(targetArg)).isDirectory()) throw new Error('Choose a project folder.');
        } catch (failure) {
          if (failure instanceof Error && failure.message === 'Choose a project folder.') throw failure;
          throw new Error('That project folder does not exist.');
        }
        const rel = path.relative(path.resolve(options.directory), path.resolve(targetArg));
        if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
          throw new Error('Choose a project folder inside this workspace.');
        }
        runKind = 'project';
        initialFolder = targetArg;
        const hasProject = await stat(path.join(targetArg, 'craft.json')).then((info) => info.isFile()).catch(() => false);
        args = hasProject
          ? [modeFlag, 'rebuild', '-', request, '--continue-in', targetArg, '--backend', 'Amble agent']
          : [
              modeFlag,
              'rebuild',
              '-',
              request,
              '--project-folder',
              targetArg,
              '--existing',
              options.input.existing === 'start-from' ? 'start-from' : 'edit',
              '--backend',
              'Amble agent',
            ];
      } else {
        if (options.input.kind === 'app' || options.input.kind === 'game') {
          try {
            await stat(targetArg);
          } catch {
            throw new Error('That app or game path does not exist.');
          }
        }
        args = [
          modeFlag,
          'rebuild',
          targetArg,
          request,
          '--projects-dir',
          projectsDir,
          '--backend',
          'Amble agent',
        ];
      }
    }
    if (options.input.kind === 'game' && !options.input.projectFolder && options.input.generateAssets === true) {
      args.push('--generate-assets');
    }
    if (options.input.pictures && options.input.pictures.length > 0) {
      for (const picture of options.input.pictures) {
        if (!picture.trim()) continue;
        args.push('--picture', path.resolve(picture));
      }
    }
    const agent = await readAgent(this.root);
    if (!agent) throw new Error('Choose an agent in Panel setup first.');
    const panel = await resolveCli(this.root);
    if (!panel) throw new Error('Install the Craft Anything panel first.');
    const cli = await resolveSiblingCli(panel.path);
    await mkdir(projectsDir, { recursive: true });
    await writeAgentConfig(this.root, panel.path, projectsDir);
    const run: CraftRun = {
      id: randomUUID(),
      workspaceId: options.workspaceId,
      kind: runKind,
      request: options.input.resume ? 'Continue building' : request,
      target: targetArg,
      mode: options.input.mode,
      status: 'running',
      projectFolder: initialFolder,
      agentId: null,
      log: [],
      startedAt: Date.now(),
      endedAt: null,
      exitCode: null,
      error: null,
    };
    const wrappedHost: BridgeHost = {
      create: async (createOptions) => {
        const created = await options.host.create(createOptions);
        run.agentId = created.id;
        return created;
      },
      ref: (id) => options.host.ref(id),
    };
    const bridge = await startAgentBridge({
      host: wrappedHost,
      selection: () => readAgent(this.root),
    });
    const env: Record<string, string | undefined> = {
      ...process.env,
      CRAFT_ANYTHING_CONFIG_DIR: path.join(this.root, 'config'),
      AMBLE_CRAFT_BRIDGE_PORT: String(bridge.port),
      AMBLE_CRAFT_BRIDGE_TOKEN: bridge.token,
      AMBLE_CRAFT_INBOX_ONLY: '1',
    };
    delete env.CRAFT_ANYTHING_AGENT;
    const child = spawn(cli, args, {
      cwd: options.directory,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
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
