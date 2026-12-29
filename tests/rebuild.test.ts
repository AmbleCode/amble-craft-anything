import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeChild } from './support/child-process';

const spawned = vi.hoisted(() => ({ children: [] as unknown[], calls: [] as unknown[][] }));
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { FakeChild: Child } = await import('./support/child-process');
  return {
    ...actual,
    spawn: vi.fn((...args: unknown[]) => {
      const child = new Child();
      spawned.children.push(child);
      spawned.calls.push(args);
      return child;
    }),
  };
});

import type { BridgeHost } from '../server/agent-bridge';
import { writeAgent } from '../server/agent-choice';
import { RebuildManager, resolveSiblingCli } from '../server/rebuild';
import { cliFileName } from '../shared/release';

const children = () => spawned.children as FakeChild[];

function fakeHost(): BridgeHost {
  const agent = {
    id: 'agent-1',
    timeline: {
      subscribe() {
        return Object.assign(() => undefined, { ready: Promise.resolve() });
      },
    },
    send: async () => undefined,
    stop: async () => undefined,
  };
  return { create: async () => agent, ref: () => agent } as unknown as BridgeHost;
}

describe('RebuildManager', () => {
  let root: string;
  let workspace: string;
  let panelPath: string;
  let sibling: string;
  let manager: RebuildManager;

  beforeEach(async () => {
    spawned.children.length = 0;
    spawned.calls.length = 0;
    root = await mkdtemp(path.join(tmpdir(), 'craft-rebuild-root-'));
    workspace = await mkdtemp(path.join(tmpdir(), 'craft-rebuild-ws-'));
    const install = path.join(root, '0.2.11');
    await mkdir(install, { recursive: true });
    panelPath = path.join(install, cliFileName(process.platform));
    sibling = path.join(install, process.platform === 'win32' ? 'craft-anything-cli.exe' : 'craft-anything-cli');
    await writeFile(panelPath, 'panel');
    await writeFile(sibling, 'cli');
    await writeAgent(root, 'claude/large');
    manager = new RebuildManager(root);
  });

  afterEach(async () => {
    manager.dispose();
    await rm(root, { recursive: true, force: true });
    await rm(workspace, { recursive: true, force: true });
  });

  it('starts the sibling CLI in Clean room with the Amble agent bridge and records its log', async () => {
    const started = await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'fresh', request: 'Make a site', mode: 'clean-room' },
      host: fakeHost(),
    });
    expect(started.status).toBe('running');
    expect(started.mode).toBe('clean-room');
    expect(manager.list('w1')).toHaveLength(1);
    expect(manager.list('other')).toHaveLength(0);
    expect(spawned.calls).toHaveLength(1);
    const [command, args, options] = spawned.calls[0] as [string, string[], { env: Record<string, string>; windowsHide: boolean }];
    expect(command).toBe(sibling);
    expect(args).toEqual([
      '--clean-room',
      'rebuild',
      '-',
      'Make a site',
      '--projects-dir',
      path.join(workspace, 'craft-anything'),
      '--backend',
      'Amble agent',
    ]);
    expect(options.windowsHide).toBe(true);
    expect(options.env.CRAFT_ANYTHING_CONFIG_DIR).toBe(path.join(root, 'config'));
    expect(options.env.AMBLE_CRAFT_INBOX_ONLY).toBe('1');
    expect(Number(options.env.AMBLE_CRAFT_BRIDGE_PORT)).toBeGreaterThan(0);
    expect(options.env.AMBLE_CRAFT_BRIDGE_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    const config = await readFile(path.join(root, 'config', 'config.toml'), 'utf8');
    expect(config).toContain('name = "Amble agent"');
    expect(config).toContain('command = ' + JSON.stringify(panelPath));
    expect(config).toContain('acp = true');

    const child = children()[0];
    const folder = path.join(workspace, 'craft-anything', 'Made');
    child.emitLine('Project: ' + folder);
    child.emitLine('Step: building');
    await expect.poll(() => manager.list('w1')[0].projectFolder).toBe(folder);
    expect(manager.list('w1')[0].log).toContain('Step: building');
    child.emit('exit', 0, null);
    await expect.poll(() => manager.list('w1')[0].status).toBe('done');
    expect(manager.list('w1')[0].exitCode).toBe(0);
    expect(manager.list('w1')[0].endedAt).not.toBeNull();
  });

  it('passes Deep mode, URLs and local app paths through after validation', async () => {
    const app = path.join(workspace, 'demo.exe');
    await writeFile(app, 'app');
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'website', target: 'example.com', request: 'Recreate this website', mode: 'deep' },
      host: fakeHost(),
    });
    let [command, args] = spawned.calls[0] as [string, string[]];
    expect(command).toBe(sibling);
    expect(args.slice(0, 3)).toEqual(['--deep', 'rebuild', 'https://example.com']);

    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'app', target: app, request: 'Simplify it', mode: 'clean-room' },
      host: fakeHost(),
    });
    args = (spawned.calls[1] as [string, string[]])[1];
    expect(args.slice(0, 4)).toEqual(['--clean-room', 'rebuild', app, 'Simplify it']);
  });

  it('refuses invalid targets and an unchosen agent before spawning', async () => {
    await expect(
      manager.start({
        workspaceId: 'w1',
        directory: workspace,
        input: { kind: 'website', target: 'not a host', request: 'x', mode: 'clean-room' },
        host: fakeHost(),
      }),
    ).rejects.toThrow(/full web address/);
    await expect(
      manager.start({
        workspaceId: 'w1',
        directory: workspace,
        input: { kind: 'app', target: 'relative/app.exe', request: 'x', mode: 'clean-room' },
        host: fakeHost(),
      }),
    ).rejects.toThrow(/full path/);
    await rm(path.join(root, 'config', 'amble-agent.json'));
    await expect(
      manager.start({
        workspaceId: 'w1',
        directory: workspace,
        input: { kind: 'fresh', request: 'Something', mode: 'clean-room' },
        host: fakeHost(),
      }),
    ).rejects.toThrow('Choose an agent in Panel setup first.');
    expect(spawned.calls).toHaveLength(0);
  });

  it('stops a running build and reports a failed exit with its last line', async () => {
    const run = await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'fresh', request: 'One', mode: 'clean-room' },
      host: fakeHost(),
    });
    expect(() => manager.stop('other', run.id)).toThrow('That build is no longer running.');
    manager.stop('w1', run.id);
    expect(children()[0].killed).toBe(true);
    expect(manager.list('w1')[0].status).toBe('stopped');

    const second = await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'fresh', request: 'Two', mode: 'clean-room' },
      host: fakeHost(),
    });
    const child = children()[1];
    child.stderr.write('builder failed badly' + String.fromCharCode(10));
    child.emit('exit', 1, null);
    await expect.poll(() => manager.list('w1').find((item) => item.id === second.id)?.status).toBe('failed');
    expect(manager.list('w1').find((item) => item.id === second.id)?.error).toBe('builder failed badly');
  });

  it('starts follow-ups, resumes, and works on an existing project folder', async () => {
    const own = path.join(workspace, 'MyApp');
    await mkdir(own, { recursive: true });
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'project', target: own, request: 'Add dark mode', mode: 'clean-room' },
      host: fakeHost(),
    });
    let args = (spawned.calls[0] as [string, string[]])[1];
    expect(args.slice(0, 4)).toEqual(['--clean-room', 'rebuild', '-', 'Add dark mode']);
    expect(args[args.indexOf('--project-folder') + 1]).toBe(own);
    expect(args[args.indexOf('--existing') + 1]).toBe('edit');
    expect(args.slice(-2)).toEqual(['--backend', 'Amble agent']);
    expect(manager.list('w1').some((run) => run.kind === 'project' && run.projectFolder === own)).toBe(true);

    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'craft.json'), '{}');
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'follow-up', target: folder, request: 'Make it blue', mode: 'deep', projectFolder: folder, resume: false },
      host: fakeHost(),
    });
    args = (spawned.calls[1] as [string, string[]])[1];
    expect(args).toEqual(['--deep', 'rebuild', '-', 'Make it blue', '--continue-in', folder, '--backend', 'Amble agent']);
    const followRun = manager.list('w1')[0];
    expect(followRun.kind).toBe('follow-up');
    expect(followRun.projectFolder).toBe(folder);

    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'follow-up', target: folder, request: '', mode: 'clean-room', projectFolder: folder, resume: true },
      host: fakeHost(),
    });
    args = (spawned.calls[2] as [string, string[]])[1];
    expect(args).toEqual(['--clean-room', 'rebuild', '-', '-', '--continue-in', folder, '--resume', '--backend', 'Amble agent']);
    expect(manager.list('w1')[0].request).toBe('Continue building');

    const hasProject = path.join(workspace, 'Existing');
    await mkdir(hasProject, { recursive: true });
    await writeFile(path.join(hasProject, 'craft.json'), '{}');
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'project', target: hasProject, request: 'Tweak it', mode: 'clean-room' },
      host: fakeHost(),
    });
    args = (spawned.calls[3] as [string, string[]])[1];
    expect(args[args.indexOf('--continue-in') + 1]).toBe(hasProject);

    await expect(
      manager.start({
        workspaceId: 'w1',
        directory: workspace,
        input: { kind: 'project', target: 'relative/folder', request: 'X', mode: 'clean-room' },
        host: fakeHost(),
      }),
    ).rejects.toThrow('Choose the full path to your project folder.');
  });

  it('passes --picture for references and attachments and existing mode for a picked folder', async () => {
    const own = path.join(workspace, 'MyOwn');
    await mkdir(own, { recursive: true });
    const picture = path.join(workspace, 'shot.png');
    await writeFile(picture, 'png');
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: {
        kind: 'project',
        target: own,
        request: 'Build beside my files',
        mode: 'clean-room',
        existing: 'start-from',
        pictures: [picture],
      },
      host: fakeHost(),
    });
    const args = (spawned.calls[0] as [string, string[]])[1];
    expect(args).toEqual([
      '--clean-room',
      'rebuild',
      '-',
      'Build beside my files',
      '--project-folder',
      own,
      '--existing',
      'start-from',
      '--backend',
      'Amble agent',
      '--picture',
      path.resolve(picture),
    ]);

    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'craft.json'), '{}');
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: {
        kind: 'follow-up',
        target: folder,
        request: 'Make it blue',
        mode: 'clean-room',
        projectFolder: folder,
        resume: false,
        pictures: [picture],
      },
      host: fakeHost(),
    });
    const follow = (spawned.calls[1] as [string, string[]])[1];
    expect(follow).toEqual([
      '--clean-room',
      'rebuild',
      '-',
      'Make it blue',
      '--continue-in',
      folder,
      '--backend',
      'Amble agent',
      '--picture',
      path.resolve(picture),
    ]);

    const game = path.join(workspace, 'Game.exe');
    await writeFile(game, 'game');
    await manager.start({
      workspaceId: 'w1',
      directory: workspace,
      input: { kind: 'game', target: game, request: 'Make a game', mode: 'clean-room', generateAssets: true },
      host: fakeHost(),
    });
    const gameArgs = (spawned.calls[2] as [string, string[]])[1];
    expect(gameArgs).toContain('--generate-assets');
  });

  it('asks for the panel when the sibling CLI is missing', async () => {
    await rm(sibling);
    await expect(
      manager.start({
        workspaceId: 'w1',
        directory: workspace,
        input: { kind: 'fresh', request: 'Something', mode: 'clean-room' },
        host: fakeHost(),
      }),
    ).rejects.toThrow('The Craft Anything command-line tool is missing beside the panel. Reinstall the panel.');
    expect(spawned.calls).toHaveLength(0);
    await expect(resolveSiblingCli(panelPath)).rejects.toThrow(/missing beside the panel/);
  });
});
