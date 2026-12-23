import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createExecFileMock } from './support/child-process';

const exec = vi.hoisted(() => ({ current: null as null | ReturnType<typeof createExecFileMock> }));
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { createExecFileMock: make } = await import('./support/child-process');
  exec.current = make();
  return { ...actual, execFile: exec.current.execFile, spawn: vi.fn() };
});

import contribute from '../index.server';
import {
  craftAnswerQuestion,
  craftApprovals,
  craftContinueProject,
  craftManageProject,
  craftOpenTarget,
  craftQuestions,
  craftSelectTarget,
  craftProject,
  craftProjects,
  craftStartMake,
  craftStopMake,
  craftWorkbench,
  WORKBENCH_VIEWS,
} from '../shared/actions';
import { CRAFT_ANYTHING_VERSION, cliFileName } from '../shared/release';

type Handler = (input: any, context: any) => Promise<any>;

function setup() {
  const handlers = new Map<string, Handler>();
  const server = { handle: (contract: { name: string }, fn: Handler) => handlers.set(contract.name, fn) };
  const cleanup = contribute(server as never) as () => void;
  return { handlers, cleanup };
}

describe('native panel RPCs', () => {
  let home: string;
  let workspace: string;
  let cliPath: string;
  const saved: Record<string, string | undefined> = {};
  const KEYS = ['AMBLE_HOME', 'LYRE_HOME', 'PASEO_HOME', 'HOME', 'USERPROFILE'];
  const mock = () => exec.current!;
  const hostFor = (directory: string) => ({
    amble: {
      workspaces: { ref: (id: string) => ({ id, directory, refresh: async () => null }) },
      agents: { create: async () => ({}), ref: () => ({}) },
    },
  });

  async function installFakeCli() {
    const dir = path.join(home, 'plugin-data', 'craft-anything', CRAFT_ANYTHING_VERSION);
    await mkdir(dir, { recursive: true });
    cliPath = path.join(dir, cliFileName(process.platform));
    await writeFile(cliPath, 'not a real binary');
    await writeFile(path.join(dir, process.platform === 'win32' ? 'craft-anything-cli.exe' : 'craft-anything-cli'), 'cli');
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'craft-native-home-'));
    workspace = await mkdtemp(path.join(tmpdir(), 'craft-native-ws-'));
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    const user = await mkdtemp(path.join(tmpdir(), 'craft-native-user-'));
    process.env.HOME = user;
    process.env.USERPROFILE = user;
    process.env.AMBLE_HOME = home;
    mock().reset();
  });

  afterEach(async () => {
    await rm(process.env.HOME!, { recursive: true, force: true });
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    await rm(home, { recursive: true, force: true });
    await rm(workspace, { recursive: true, force: true });
  });

  it('declares every new native contract with Clean room as the default mode', () => {
    expect(craftWorkbench.input.parse({ workspaceId: 'w', view: 'targets' })).toEqual({
      workspaceId: 'w',
      view: 'targets',
      mode: 'clean-room',
    });
    expect(craftStartMake.input.parse({ workspaceId: 'w', kind: 'fresh', request: 'x' })).toEqual({
      workspaceId: 'w',
      kind: 'fresh',
      request: 'x',
      mode: 'clean-room',
    });
    expect(craftOpenTarget.input.parse({ workspaceId: 'w', path: 'https://example.com' }).mode).toBe('clean-room');
    expect(craftAnswerQuestion.input.safeParse({ workspaceId: 'w', project: 'Site', id: 'q1' }).success).toBe(false);
    expect(craftAnswerQuestion.input.safeParse({ workspaceId: 'w', project: 'Site', id: 'q1', choice: 'Blue' }).success).toBe(true);
    expect(craftAnswerQuestion.input.safeParse({ workspaceId: 'w', project: 'Site', id: 'q1', allow: true }).success).toBe(true);
    expect(craftAnswerQuestion.input.safeParse({ workspaceId: 'w', project: 'Site', id: 'q1', allow: false }).success).toBe(true);
    expect(craftAnswerQuestion.input.safeParse({ workspaceId: 'w', project: 'Site', id: 'q1', always: true }).success).toBe(false);
    expect(craftAnswerQuestion.input.safeParse({ workspaceId: 'w', project: 'Site', id: '../bad', text: 'x' }).success).toBe(false);
    expect([...WORKBENCH_VIEWS]).toEqual([
      'targets', 'functions', 'strings', 'imports', 'sections', 'classes', 'modules', 'resources', 'saved', 'evidence', 'unknowns', 'log',
    ]);
    const nativeContracts = [
      craftWorkbench,
      craftProjects,
      craftProject,
      craftAnswerQuestion,
      craftApprovals,
      craftQuestions,
      craftStartMake,
      craftStopMake,
      craftContinueProject,
      craftManageProject,
      craftSelectTarget,
      craftOpenTarget,
    ];
    const names = nativeContracts.map((item) => item.name);
    expect(new Set(names).size).toBe(names.length);
    for (const item of nativeContracts) {
      expect((item as { agent?: unknown }).agent).toBeUndefined();
    }
    expect(craftApprovals.input.safeParse({ workspaceId: 'w', project: 'Site' }).success).toBe(true);
    expect(craftApprovals.input.safeParse({ workspaceId: 'w', project: 'Site', kind: 'publish', mode: 'ask' }).success).toBe(true);
    expect(craftApprovals.input.safeParse({ workspaceId: 'w', project: 'Site', kind: 'publish' }).success).toBe(false);
    expect(craftApprovals.input.safeParse({ workspaceId: 'w', project: 'Site', kind: 'publish', mode: 'always' }).success).toBe(false);
    expect(craftQuestions.input.parse({ workspaceId: 'w', project: 'Site' })).toEqual({ workspaceId: 'w', project: 'Site' });
    expect(craftContinueProject.input.parse({ workspaceId: 'w', project: 'Site', request: 'Make it blue' })).toEqual({
      workspaceId: 'w',
      project: 'Site',
      request: 'Make it blue',
      resume: false,
      mode: 'clean-room',
    });
    expect(craftContinueProject.input.safeParse({ workspaceId: 'w', project: 'Site', request: '  ' }).success).toBe(false);
    expect(craftContinueProject.input.parse({ workspaceId: 'w', project: 'Site', resume: true }).mode).toBe('clean-room');
    expect(craftManageProject.input.safeParse({ workspaceId: 'w', project: 'Site', action: 'delete' }).success).toBe(true);
    expect(craftManageProject.input.safeParse({ workspaceId: 'w', project: 'Site', action: 'shell' }).success).toBe(false);
    expect(craftSelectTarget.input.safeParse({ workspaceId: 'w', targetId: 't1' }).success).toBe(true);
  });

  it('reads fixed workbench views and passes explicit mode, group and evidence id', async () => {
    await installFakeCli();
    await mkdir(path.join(workspace, 'craft-anything.cany'));
    mock().respondWith(() => JSON.stringify({ result: { ok: true } }));
    const { handlers, cleanup } = setup();
    const run = (input: object) => handlers.get('craft.workbench')!(input, hostFor(workspace));
    expect(await run({ workspaceId: 'w1', view: 'targets', mode: 'clean-room' })).toEqual({
      exists: true,
      data: { ok: true },
      mode: 'clean-room',
    });
    expect(mock().calls[0].args).toEqual([
      '--call-tool', 'core_session_show', '--project', path.join(workspace, 'craft-anything.cany'), '--params', '{}', '--mode', 'clean-room',
    ]);

    await run({ workspaceId: 'w1', view: 'functions', mode: 'deep' });
    expect(mock().calls[1].args[1]).toBe('native_functions_list');
    expect(mock().calls[1].args.slice(-2)).toEqual(['--mode', 'deep']);

    await run({ workspaceId: 'w1', view: 'saved', mode: 'clean-room', group: 'call_graph' });
    expect(mock().calls[2].args[1]).toBe('core_evidence_groups_list');
    expect(JSON.parse(mock().calls[2].args[mock().calls[2].args.indexOf('--params') + 1])).toEqual({ group: 'call_graph', limit: 100 });

    await run({ workspaceId: 'w1', view: 'evidence', mode: 'clean-room', evidenceId: 'ev_1' });
    expect(JSON.parse(mock().calls[3].args[mock().calls[3].args.indexOf('--params') + 1])).toEqual({ detail: 'complete', evidence_id: 'ev_1' });

    await run({ workspaceId: 'w1', view: 'log', mode: 'clean-room' });
    expect(mock().calls[4].args[1]).toBe('core_journal_read');
    expect(JSON.parse(mock().calls[4].args[mock().calls[4].args.indexOf('--params') + 1])).toEqual({ limit: 100 });
    cleanup();
  });

  it('refuses Clean-room inspection without running a CLI tool and does not create a missing project', async () => {
    await installFakeCli();
    const { handlers, cleanup } = setup();
    const run = (input: object) => handlers.get('craft.workbench')!(input, hostFor(workspace));
    await expect(run({ workspaceId: 'w1', view: 'functions', mode: 'clean-room' })).rejects.toThrow(/Clean room does not look inside/);
    expect(mock().calls).toHaveLength(0);
    expect(await run({ workspaceId: 'w1', view: 'targets', mode: 'clean-room' })).toEqual({ exists: false, data: null, mode: 'clean-room' });
    expect(mock().calls).toHaveLength(0);
    cleanup();
  });

  it('picks the class tool and JS app path from the active target', async () => {
    await installFakeCli();
    await mkdir(path.join(workspace, 'craft-anything.cany'));
    const { handlers, cleanup } = setup();
    const run = (input: object) => handlers.get('craft.workbench')!(input, hostFor(workspace));
    mock().respondWith((call) => {
      if (call.args[1] === 'core_session_show') {
        return JSON.stringify({ result: { active_target: 't1', targets: [{ target_id: 't1', kind: 'jar', path: '/apps/demo.jar' }] } });
      }
      return JSON.stringify({ result: { rows: [{ name: 'Main' }] } });
    });
    expect((await run({ workspaceId: 'w1', view: 'classes', mode: 'deep' })).data).toEqual({ rows: [{ name: 'Main' }] });
    expect(mock().calls.map((call) => call.args[1])).toEqual(['core_session_show', 'java_classes_find']);
    mock().reset();
    mock().respondWith((call) => {
      if (call.args[1] === 'core_session_show') {
        return JSON.stringify({ result: { active_target: 't2', targets: [{ target_id: 't2', kind: 'script', path: '/apps/bundle' }] } });
      }
      return JSON.stringify({ result: { modules: [] } });
    });
    await run({ workspaceId: 'w1', view: 'modules', mode: 'deep' });
    expect(mock().calls[1].args[1]).toBe('js_app_map');
    expect(JSON.parse(mock().calls[1].args[mock().calls[1].args.indexOf('--params') + 1])).toEqual({ input_path: '/apps/bundle' });
    cleanup();
  });

  it('lists, shows and answers build projects by relative key', async () => {
    await installFakeCli();
    const projectsDir = path.join(workspace, 'craft-anything');
    const folder = path.join(projectsDir, 'Site');
    await mkdir(folder, { recursive: true });
    const { handlers, cleanup } = setup();
    mock().respondWith((call) => {
      if (call.args[1] === 'project_list') {
        return JSON.stringify({ result: { projects_dir: projectsDir, count: 1, projects: [{ name: 'Site', folder, status: 'ready' }] } });
      }
      if (call.args[1] === 'project_show') return JSON.stringify({ result: { name: 'Site', status: 'ready', questions: [] } });
      return JSON.stringify({ result: { answered: 'q1', shown: 'Blue' } });
    });
    const listed = await handlers.get('craft.projects')!({ workspaceId: 'w1' }, hostFor(workspace));
    expect(listed.projectsDir).toBe(projectsDir);
    expect(listed.exists).toBe(true);
    expect(listed.data.projects[0].key).toBe('Site');
    expect(listed.runs).toEqual([]);
    expect(mock().calls[0].args).toEqual([
      '--call-tool', 'project_list', '--params', JSON.stringify({ projects_dir: projectsDir }), '--mode', 'clean-room',
    ]);

    const shown = await handlers.get('craft.project')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(shown).toEqual({ exists: true, data: { name: 'Site', status: 'ready', questions: [] } });
    expect(mock().calls[1].args[1]).toBe('project_show');
    expect(JSON.parse(mock().calls[1].args[mock().calls[1].args.indexOf('--params') + 1])).toEqual({ project: folder, limit: 200 });

    const sibling = path.join(path.dirname(cliPath), process.platform === 'win32' ? 'craft-anything-cli.exe' : 'craft-anything-cli');
    const answered = await handlers.get('craft.answer')!({ workspaceId: 'w1', project: 'Site', id: 'q1', choice: 'Blue' }, hostFor(workspace));
    expect(answered).toEqual({ result: { answered: 'q1', shown: 'Blue' } });
    expect(mock().calls[2].command).toBe(sibling);
    expect(mock().calls[2].args[0]).toBe('project-inbox-answer');
    expect(mock().calls[2].args[1]).toBe('--json');
    expect(JSON.parse(mock().calls[2].args[2])).toEqual({ project: folder, id: 'q1', choice: 'Blue' });
    expect((mock().calls[2].options.env as Record<string, string>).CRAFT_ANYTHING_CONFIG_DIR).toBe(
      path.join(home, 'plugin-data', 'craft-anything', 'config'),
    );

    const before = mock().calls.length;
    await expect(handlers.get('craft.project')!({ workspaceId: 'w1', project: '../outside' }, hostFor(workspace))).rejects.toThrow(/not valid/);
    await expect(handlers.get('craft.project')!({ workspaceId: 'w1', project: '/etc' }, hostFor(workspace))).rejects.toThrow(/outside this workspace/);
    expect(await handlers.get('craft.project')!({ workspaceId: 'w1', project: 'Missing' }, hostFor(workspace))).toEqual({ exists: false, data: null });
    expect(mock().calls.length).toBe(before);
    cleanup();
  });

  it('lists and opens a project folder inside the workspace for Work on my project', async () => {
    await installFakeCli();
    const own = path.join(workspace, 'MyApp');
    await mkdir(own, { recursive: true });
    await writeFile(path.join(own, 'craft.json'), '{}');
    const { handlers, cleanup } = setup();
    mock().respondWith((call) =>
      call.args[1] === 'project_list'
        ? JSON.stringify({ result: { projects_dir: path.join(workspace, 'craft-anything'), projects: [] } })
        : JSON.stringify({ result: { name: 'MyApp', folder: own, status: 'building', questions: [] } }),
    );
    const listed = await handlers.get('craft.projects')!({ workspaceId: 'w1' }, hostFor(workspace));
    expect(listed.data.projects).toHaveLength(1);
    expect(listed.data.projects[0].key).toBe(own);
    expect(mock().calls.map((call) => call.args[1])).toEqual(['project_list', 'project_show']);
    const shown = await handlers.get('craft.project')!({ workspaceId: 'w1', project: own }, hostFor(workspace));
    expect(shown.exists).toBe(true);
    expect(shown.data.name).toBe('MyApp');
    await expect(
      handlers.get('craft.project')!({ workspaceId: 'w1', project: '/outside/folder' }, hostFor(workspace)),
    ).rejects.toThrow(/outside this workspace/);
    cleanup();
  });

  it('opens websites in Clean room and local targets only in explicit Deep mode', async () => {
    await installFakeCli();
    mock().respondWith(() => JSON.stringify({ ok: true }));
    const { handlers, cleanup } = setup();
    const open = (input: object) => handlers.get('craft.open')!(input, hostFor(workspace));
    await open({ workspaceId: 'w1', path: 'https://example.com/app', mode: 'clean-room' });
    expect(mock().calls[0].args.slice(0, 2)).toEqual(['--call-tool', 'web_site_open']);
    expect(mock().calls[0].args.slice(-2)).toEqual(['--mode', 'clean-room']);
    await expect(open({ workspaceId: 'w1', path: 'C:/Apps/Demo.exe', mode: 'clean-room' })).rejects.toThrow(/Clean room does not allow it/);
    expect(mock().calls).toHaveLength(1);
    await open({ workspaceId: 'w1', path: 'C:/Apps/Demo.exe', mode: 'deep' });
    expect(mock().calls[1].args[1]).toBe('core_target_open');
    expect(mock().calls[1].args.slice(-2)).toEqual(['--mode', 'deep']);
    cleanup();
  });

  it('answers approvals as the person with allow and always choices', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(folder, { recursive: true });
    const { handlers, cleanup } = setup();
    mock().respondWith(() => JSON.stringify({ result: { answered: 'a1', shown: 'Allowed for this project' } }));
    process.env.CRAFT_ANYTHING_AGENT = 'deep';
    const out = await handlers.get('craft.answer')!(
      { workspaceId: 'w1', project: 'Site', id: 'a1', allow: true, always: true },
      hostFor(workspace),
    );
    expect(out).toEqual({ result: { answered: 'a1', shown: 'Allowed for this project' } });
    expect(mock().calls[0].args[0]).toBe('project-inbox-answer');
    expect(JSON.parse(mock().calls[0].args[2])).toEqual({ project: folder, id: 'a1', allow: true, always: true });
    expect((mock().calls[0].options.env as Record<string, string>).CRAFT_ANYTHING_AGENT).toBeUndefined();
    delete process.env.CRAFT_ANYTHING_AGENT;
    await handlers.get('craft.answer')!({ workspaceId: 'w1', project: 'Site', id: 'a2', allow: false }, hostFor(workspace));
    expect(JSON.parse(mock().calls[1].args[2])).toEqual({ project: folder, id: 'a2', allow: false });
    cleanup();
  });

  it('reads and changes project approvals and builder question mode', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(folder, { recursive: true });
    const { handlers, cleanup } = setup();
    mock().respondWith(() =>
      JSON.stringify({
        result: {
          auto_mode: true,
          kinds: [{ kind: 'publish', what: 'pushing or publishing anything', gets: 'refuse', chosen: null, default: 'refuse' }],
        },
      }),
    );
    const read = await handlers.get('craft.approvals')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(read.result.kinds[0].kind).toBe('publish');
    expect(mock().calls[0].args).toEqual(['project-approvals-set', '--json', JSON.stringify({ project: folder })]);
    await handlers.get('craft.approvals')!({ workspaceId: 'w1', project: 'Site', kind: 'publish', mode: 'allow' }, hostFor(workspace));
    expect(JSON.parse(mock().calls[1].args[2])).toEqual({ project: folder, kind: 'publish', mode: 'allow' });
    await handlers.get('craft.questions')!({ workspaceId: 'w1', project: 'Site', mode: 'decide' }, hostFor(workspace));
    expect(mock().calls[2].args[0]).toBe('project-questions-set');
    expect(JSON.parse(mock().calls[2].args[2])).toEqual({ project: folder, mode: 'decide' });
    cleanup();
  });

  it('renames, duplicates, finishes, opens and deletes a project with confirmation', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(folder, { recursive: true });
    const { handlers, cleanup } = setup();
    mock().respondWith(() => JSON.stringify({ result: { project: folder, name: 'Renamed' } }));
    const manage = (input: object) => handlers.get('craft.manage')!({ workspaceId: 'w1', project: 'Site', ...input }, hostFor(workspace));
    await manage({ action: 'rename', name: 'Renamed' });
    expect(mock().calls[0].args[0]).toBe('project-rename');
    expect(JSON.parse(mock().calls[0].args[2])).toEqual({ project: folder, name: 'Renamed' });
    await manage({ action: 'duplicate' });
    expect(mock().calls[1].args[0]).toBe('project-duplicate');
    await manage({ action: 'finish' });
    expect(mock().calls[2].args[0]).toBe('project-build-finish');
    await manage({ action: 'open-folder' });
    expect(mock().calls[3].args[0]).toBe('project-open-folder');
    await expect(manage({ action: 'delete' })).rejects.toThrow('Deleting a project needs confirmation.');
    expect(mock().calls).toHaveLength(4);
    await manage({ action: 'delete', confirm: true });
    expect(mock().calls[4].args[0]).toBe('project-delete');
    expect(JSON.parse(mock().calls[4].args[2])).toEqual({ project: folder, confirm: true });
    await expect(manage({ action: 'rename', name: '   ' })).rejects.toThrow('Give the project a name.');
    await expect(handlers.get('craft.continue')!({ workspaceId: 'w1', project: 'Missing', resume: true, mode: 'clean-room' }, hostFor(workspace))).rejects.toThrow(/not found/);
    cleanup();
  });

  it('switches the active target through the shared inspection project', async () => {
    await installFakeCli();
    await mkdir(path.join(workspace, 'craft-anything.cany'));
    const { handlers, cleanup } = setup();
    mock().respondWith(() => JSON.stringify({ result: { active: 't2' } }));
    const out = await handlers.get('craft.select-target')!({ workspaceId: 'w1', targetId: 't2' }, hostFor(workspace));
    expect(out).toEqual({ result: { active: 't2' } });
    expect(mock().calls[0].args).toEqual([
      '--call-tool',
      'core_target_select',
      '--project',
      path.join(workspace, 'craft-anything.cany'),
      '--params',
      JSON.stringify({ target_id: 't2' }),
      '--mode',
      'clean-room',
    ]);
    cleanup();
  });

  it('refuses to start or stop without the chosen agent or a matching running job', async () => {
    await installFakeCli();
    const { handlers, cleanup } = setup();
    await expect(
      handlers.get('craft.make.start')!(
        { workspaceId: 'w1', kind: 'fresh', request: 'A site', mode: 'clean-room' },
        hostFor(workspace),
      ),
    ).rejects.toThrow('Choose an agent in Panel setup first.');
    await expect(
      handlers.get('craft.make.stop')!({ workspaceId: 'w1', runId: 'missing' }, hostFor(workspace)),
    ).rejects.toThrow('That build is no longer running.');
    cleanup();
  });
});
