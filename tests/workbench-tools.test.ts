import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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
  craftAddNote,
  craftAddReferences,
  craftBuildBudget,
  craftCommandLimit,
  craftEnginesInstall,
  craftEnginesList,
  craftEnginesOpenApp,
  craftGameExport,
  craftGameExtract,
  craftGameList,
  craftGameScan,
  craftPinCreate,
  craftPinDelete,
  craftPinEstimate,
  craftPinOpen,
  craftPinRename,
  craftPinsList,
  craftPinStop,
  craftPlay,
  craftPluginsAdd,
  craftPluginsList,
  craftPluginsRefresh,
  craftPluginsRemove,
  craftPreview,
  craftProjectAssets,
  craftProjectFacts,
  craftSettingsGet,
  craftSettingsSet,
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

  it('validates new native contracts: confirm, permission, modes and pictures', () => {
    expect(craftEnginesInstall.input.safeParse({ engine: 'ghidra' }).success).toBe(false);
    expect(craftEnginesInstall.input.safeParse({ engine: 'ghidra', confirm: true }).success).toBe(true);
    expect(craftGameExport.input.safeParse({ workspaceId: 'w1', archive: 'C:/a.pak', kind: 'unreal_pak', item: {} }).success).toBe(false);
    expect(craftGameExport.input.safeParse({ workspaceId: 'w1', archive: 'C:/a.pak', kind: 'unreal_pak', item: {}, permission: true }).success).toBe(true);
    expect(craftGameExtract.input.safeParse({ workspaceId: 'w1', archive: 'C:/a.pak', file: 'a', permission: false }).success).toBe(false);
    expect(craftPinDelete.input.safeParse({ workspaceId: 'w1', project: 'Site', pin: 1 }).success).toBe(false);
    expect(craftPinDelete.input.safeParse({ workspaceId: 'w1', project: 'Site', pin: 1, confirm: true }).success).toBe(true);
    expect(craftPinCreate.input.safeParse({ workspaceId: 'w1', project: 'Site', mode: 'live' }).success).toBe(false);
    expect(craftStartMake.input.safeParse({ workspaceId: 'w1', kind: 'game', request: 'x', pictures: [{ name: 'a.png' }] }).success).toBe(false);
    expect(craftStartMake.input.safeParse({ workspaceId: 'w1', kind: 'game', request: 'x', pictures: [{ name: 'a.png', data: 'AAAA' }] }).success).toBe(true);
    expect(craftAddReferences.input.safeParse({ workspaceId: 'w1', project: 'Site', pictures: [] }).success).toBe(false);
    expect(craftSettingsSet.input.safeParse({ key: 'Bad Key', value: true }).success).toBe(false);
    expect(craftSettingsSet.input.safeParse({ key: 'build.good_enough', value: 90 }).success).toBe(true);
  });

  it('reads and changes settings, installs engines and manages plugins as the person', async () => {
    await installFakeCli();
    const { handlers, cleanup } = setup();
    mock().respondWith((call) => {
      const tool = call.args[0];
      if (tool === 'settings-show') return JSON.stringify({ result: { path: '/cfg/config.toml', settings: { auto_mode: false, deep_mode: true } } });
      if (tool === 'settings-set') return JSON.stringify({ result: { set: 'auto_mode', path: '/cfg/config.toml' } });
      if (tool === 'engines-list') return JSON.stringify({ result: { engines: [], game_engines: [], deep_mode: { enabled: true } } });
      if (tool === 'engines-install') return JSON.stringify({ result: { installed: 'ghidra', path: '/engines/ghidra' } });
      if (tool === 'engines-app-open') return JSON.stringify({ result: { opened: '/apps/Unity Hub.exe' } });
      if (tool === 'plugins-add') return JSON.stringify({ result: { added: 'demo' } });
      if (tool === 'plugins-refresh') return JSON.stringify({ result: { refreshed: [] } });
      if (tool === 'plugins-remove') return JSON.stringify({ result: { removed: 'demo' } });
      if (tool === 'plugins-list') return JSON.stringify({ result: { plugins: [] } });
      return JSON.stringify({ result: {} });
    });
    const settings = await handlers.get('craft.settings.get')!({}, {});
    expect(settings).toEqual({ path: '/cfg/config.toml', settings: { auto_mode: false, deep_mode: true } });
    const calls = mock().calls;
    const byTool = (tool: string) => calls.find((call) => call.args[0] === tool)!;
    expect(byTool('settings-show').args).toEqual(['settings-show', '--json', '{}']);
    expect((byTool('settings-show').options.env as Record<string, string>).CRAFT_ANYTHING_CONFIG_DIR).toBe(
      path.join(home, 'plugin-data', 'craft-anything', 'config'),
    );
    const set = await handlers.get('craft.settings.set')!({ key: 'auto_mode', value: true }, {});
    expect(set).toEqual({ result: { set: 'auto_mode', path: '/cfg/config.toml' } });
    expect(JSON.parse(byTool('settings-set').args[2])).toEqual({ key: 'auto_mode', value: true });
    await handlers.get('craft.engines.install')!({ engine: 'ghidra', confirm: true }, {});
    expect(byTool('engines-install').args).toEqual(['engines-install', '--json', JSON.stringify({ engine: 'ghidra' }), '--allow-run']);
    await handlers.get('craft.engines.open-app')!({ app: 'unity_hub' }, {});
    expect(byTool('engines-app-open').args).toEqual(['engines-app-open', '--json', JSON.stringify({ app: 'unity_hub' }), '--allow-run']);
    const eng = await handlers.get('craft.engines.list')!({}, {});
    expect(eng.result.deep_mode.enabled).toBe(true);
    await handlers.get('craft.plugins.add')!({ id: 'demo', command: 'npx', args: ['-y', 'demo'] }, {});
    expect(JSON.parse(byTool('plugins-add').args[2])).toEqual({ id: 'demo', command: 'npx', args: ['-y', 'demo'] });
    expect(byTool('plugins-add').args.includes('--allow-run')).toBe(false);
    await handlers.get('craft.plugins.refresh')!({ id: 'demo', confirm: true }, {});
    expect(byTool('plugins-refresh').args).toEqual(['plugins-refresh', '--json', JSON.stringify({ id: 'demo' }), '--allow-run']);
    await handlers.get('craft.plugins.remove')!({ id: 'demo' }, {});
    expect(JSON.parse(byTool('plugins-remove').args[2])).toEqual({ id: 'demo' });
    cleanup();
  });

  it('reads and changes project build limits and generated assets', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(folder, { recursive: true });
    const { handlers, cleanup } = setup();
    mock().respondWith((call) => {
      const tool = call.args[0];
      if (tool === 'project-build-budget') return JSON.stringify({ result: { budget_usd: 5, api_billed_usd: 1.25, usage_unreadable: false } });
      if (tool === 'project-command-limit') return JSON.stringify({ result: { minutes: 30, settings_minutes: 120, in_effect_minutes: 30 } });
      if (tool === 'project-assets-allow') return JSON.stringify({ result: { generate_assets: true } });
      if (tool === 'project-assets-budget') return JSON.stringify({ result: { budget_usd: 10, spent_usd: 2.5 } });
      return JSON.stringify({ result: {} });
    });
    const budget = await handlers.get('craft.build-budget')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(budget.result.budget_usd).toBe(5);
    const calls = mock().calls;
    const byTool = (tool: string) => calls.filter((call) => call.args[0] === tool).pop()!;
    expect(byTool('project-build-budget').args).toEqual(['project-build-budget', '--json', JSON.stringify({ project: folder })]);
    await handlers.get('craft.build-budget')!({ workspaceId: 'w1', project: 'Site', noLimit: true }, hostFor(workspace));
    expect(JSON.parse(byTool('project-build-budget').args[2])).toEqual({ project: folder, no_limit: true });
    await handlers.get('craft.command-limit')!({ workspaceId: 'w1', project: 'Site', minutes: 30 }, hostFor(workspace));
    expect(JSON.parse(byTool('project-command-limit').args[2])).toEqual({ project: folder, minutes: 30 });
    await handlers.get('craft.command-limit')!({ workspaceId: 'w1', project: 'Site', fromSettings: true }, hostFor(workspace));
    expect(JSON.parse(byTool('project-command-limit').args[2])).toEqual({ project: folder, from_settings: true });
    const assets = await handlers.get('craft.project-assets')!({ workspaceId: 'w1', project: 'Site', allow: true, budgetUsd: 10 }, hostFor(workspace));
    expect(assets.result).toEqual({ generate_assets: true, budget_usd: 10, spent_usd: 2.5 });
    expect(JSON.parse(byTool('project-assets-allow').args[2])).toEqual({ project: folder, allow: true });
    expect(JSON.parse(byTool('project-assets-budget').args[2])).toEqual({ project: folder, budget_usd: 10 });
    cleanup();
  });

  it('reads the projects of every pinned build from the panel program', async () => {
    await installFakeCli();
    const { handlers, cleanup } = setup();
    mock().respondWith(() => JSON.stringify({ result: { projects: [] } }));
    const listed = await handlers.get('craft.pins.list')!({ workspaceId: 'w1' }, hostFor(workspace));
    expect(listed.result).toEqual({ count: 0, pins: [], copied_bytes: 0 });
    const call = mock().calls.find((entry) => entry.args[0] === '--call-tool')!;
    expect(call.args[1]).toBe('project_list');
    expect(path.basename(call.command)).toBe(cliFileName(process.platform));
    cleanup();
  });

  it('creates, lists, serves, stops, renames and removes pinned builds', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Site');
    const pinFolder = path.join(folder, 'pinned', '1');
    await mkdir(path.join(pinFolder, 'app'), { recursive: true });
    await writeFile(path.join(pinFolder, 'app', 'index.html'), 'pinned website');
    const { handlers, cleanup } = setup();
    const pinRow = {
      project: folder,
      project_name: 'Site',
      pin: { version: 3, id: 1, name: 'Site pin', mode: 'frozen', created_ms: 1, bytes: 123, site: true },
      folder: pinFolder,
      running: false,
      url: null,
      pids: [],
    };
    mock().respondWith((call) => {
      const tool = call.args[0];
      if (tool === 'project-pins-list') return JSON.stringify({ result: { count: 1, copied_bytes: 123, pins: [pinRow] } });
      if (tool === 'project-pin-create') return JSON.stringify({ result: { pin: { id: 2, name: 'New pin', mode: 'frozen' }, folder: path.join(folder, 'pinned', '2') } });
      if (tool === 'project-pin-stop') return JSON.stringify({ result: { pin: 1, stopped: 1 } });
      if (tool === 'project-pin-rename') return JSON.stringify({ result: { pin: { ...pinRow.pin, name: 'Keeper' } } });
      if (tool === 'project-pin-delete') return JSON.stringify({ result: { removed: 1 } });
      return JSON.stringify({ result: {} });
    });
    await handlers.get('craft.pin.create')!({ workspaceId: 'w1', project: 'Site', mode: 'light', name: 'Keep' }, hostFor(workspace));
    const calls = mock().calls;
    const byTool = (tool: string) => calls.filter((call) => call.args[0] === tool).pop()!;
    expect(JSON.parse(byTool('project-pin-create').args[2])).toEqual({ project: folder, mode: 'light', name: 'Keep' });
    expect(byTool('project-pin-create').args.includes('--allow-run')).toBe(false);
    await handlers.get('craft.pin.estimate')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(JSON.parse(byTool('project-pin-create').args[2])).toEqual({ project: folder, estimate: true });
    const listed = await handlers.get('craft.pins.list')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(listed.result.pins[0].running).toBe(false);
    const opened = await handlers.get('craft.pin.open')!({ workspaceId: 'w1', project: 'Site', pin: 1 }, hostFor(workspace));
    expect(opened.result.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(await (await fetch(opened.result.url)).text()).toBe('pinned website');
    const again = await handlers.get('craft.pins.list')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(again.result.pins[0].running).toBe(true);
    await expect(
      handlers.get('craft.pin.delete')!({ workspaceId: 'w1', project: 'Site', pin: 1, confirm: true }, hostFor(workspace)),
    ).rejects.toThrow(/is open/);
    const stopped = await handlers.get('craft.pin.stop')!({ workspaceId: 'w1', project: 'Site', pin: 1 }, hostFor(workspace));
    expect(stopped.result.stopped).toBe(1);
    await handlers.get('craft.pin.rename')!({ workspaceId: 'w1', project: 'Site', pin: 1, name: 'Keeper' }, hostFor(workspace));
    expect(JSON.parse(byTool('project-pin-rename').args[2])).toEqual({ project: folder, pin: 1, name: 'Keeper' });
    await handlers.get('craft.pin.delete')!({ workspaceId: 'w1', project: 'Site', pin: 1, confirm: true }, hostFor(workspace));
    expect(JSON.parse(byTool('project-pin-delete').args[2])).toEqual({ project: folder, pin: 1, confirm: true });
    cleanup();
  });

  it('plays a built project and remembers it is already running', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Game');
    await mkdir(folder, { recursive: true });
    const { handlers, cleanup } = setup();
    mock().respondWith(() => JSON.stringify({ result: { started: 'C:/Games/Game.exe', pid: process.pid } }));
    const first = await handlers.get('craft.play')!({ workspaceId: 'w1', project: 'Game' }, hostFor(workspace));
    expect(first.result.started).toBe('C:/Games/Game.exe');
    const playCall = mock().calls.find((call) => call.args[0] === 'project-play')!;
    expect(playCall.args).toEqual(['project-play', '--json', JSON.stringify({ project: folder }), '--allow-run']);
    const second = await handlers.get('craft.play')!({ workspaceId: 'w1', project: 'Game' }, hostFor(workspace));
    expect(second.result.already_running).toBe(true);
    expect(mock().calls.filter((call) => call.args[0] === 'project-play')).toHaveLength(1);
    cleanup();
  });

  it('serves a built site, reports project facts, adds reference pictures and queues notes', async () => {
    await installFakeCli();
    const folder = path.join(workspace, 'craft-anything', 'Site');
    await mkdir(path.join(folder, 'app', 'dist'), { recursive: true });
    await mkdir(path.join(folder, 'reference'), { recursive: true });
    await writeFile(path.join(folder, 'app', 'dist', 'index.html'), '<h1>Built site</h1>');
    await writeFile(path.join(folder, 'craft.json'), JSON.stringify({ app_in_root: false }));
    const firstPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    await writeFile(path.join(folder, 'reference', 'picture-1.png'), firstPng);
    const { handlers, cleanup } = setup();
    const facts = await handlers.get('craft.project.facts')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(facts).toEqual({ site: true, program: false, references: 1, attachments: 0 });
    const preview = await handlers.get('craft.preview')!({ workspaceId: 'w1', project: 'Site' }, hostFor(workspace));
    expect(preview.site).toBe(path.join(folder, 'app', 'dist'));
    expect(await (await fetch(preview.url)).text()).toContain('Built site');
    expect(await (await fetch(preview.url + 'some/route')).text()).toContain('Built site');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1]).toString('base64');
    const added = await handlers.get('craft.references.add')!(
      { workspaceId: 'w1', project: 'Site', pictures: [{ name: 'shot.png', data: png }] },
      hostFor(workspace),
    );
    expect(added.result.added).toBe(1);
    expect(added.result.total).toBe(2);
    expect(await readFile(path.join(folder, 'reference', 'picture-2.png'))).toEqual(Buffer.from(png, 'base64'));
    await expect(
      handlers.get('craft.references.add')!(
        { workspaceId: 'w1', project: 'Site', pictures: [{ name: 'bad.png', data: 'not-base64!!' }] },
        hostFor(workspace),
      ),
    ).rejects.toThrow(/valid base64|not a PNG|picture/i);
    const note = await handlers.get('craft.note.add')!(
      { workspaceId: 'w1', project: 'Site', text: 'Make the header blue', pictures: [{ name: 'shot.png', data: png }] },
      hostFor(workspace),
    );
    expect(note.result.queued).toBe(true);
    expect(await readFile(path.join(folder, 'attachments', 'picture-1.png'))).toEqual(Buffer.from(png, 'base64'));
    const files = await readdir(path.join(folder, 'inbox', 'amble-notes'));
    expect(files).toHaveLength(1);
    const saved = JSON.parse(await readFile(path.join(folder, 'inbox', 'amble-notes', files[0]), 'utf8'));
    expect(saved.text).toContain('Make the header blue');
    expect(saved.text).toContain('Attached pictures: attachments/picture-1.png');
    expect(saved.shown).toContain('(1 picture attached)');
    expect(saved.pictures[0]).toBe(path.join(folder, 'attachments', 'picture-1.png'));
    const empty = path.join(workspace, 'craft-anything', 'Empty');
    await mkdir(path.join(empty, 'app'), { recursive: true });
    await writeFile(path.join(empty, 'craft.json'), JSON.stringify({ app_in_root: false }));
    await expect(
      handlers.get('craft.preview')!({ workspaceId: 'w1', project: 'Empty' }, hostFor(workspace)),
    ).rejects.toThrow(/no built website/);
    cleanup();
  });

  it('gates game files behind Deep mode and exports or extracts only inside the workspace', async () => {
    await installFakeCli();
    const { handlers, cleanup } = setup();
    const folder = path.join(workspace, 'Games', 'Demo');
    await mkdir(folder, { recursive: true });
    const archive = path.join(folder, 'Content', 'Paks', 'Demo.pak');
    mock().respondWith((call) => {
      if (call.args[0] === 'settings-show') return JSON.stringify({ result: { path: '', settings: { deep_mode: false } } });
      return JSON.stringify({ result: {} });
    });
    await expect(
      handlers.get('craft.game.scan')!({ workspaceId: 'w1', folder }, hostFor(workspace)),
    ).rejects.toThrow(/Deep mode is off/);
    expect(mock().calls.map((call) => call.args[0])).toEqual(['settings-show']);
    mock().reset();
    mock().respondWith((call) => {
      const tool = call.args[0];
      if (tool === 'settings-show') return JSON.stringify({ result: { path: '', settings: { deep_mode: true } } });
      if (tool === 'game-archives-list') {
        return JSON.stringify({ result: { folder, archives: [{ path: archive, kind: 'unreal_pak', size: 2048 }] } });
      }
      if (tool === 'core-target-triage') return JSON.stringify({ result: { game: { engine: 'Unreal', files: 3, bytes: 2048 } } });
      if (tool === 'game-pak-list') {
        return JSON.stringify({ result: { file_count: 2, matching: 1, files: [{ path: 'Game/Content/Art/Hero.uasset', size: 10 }] } });
      }
      if (tool === 'game-unreal-texture-export') return JSON.stringify({ result: { output: 'saved.png', saved_as: 'png' } });
      if (tool === 'game-pak-extract') {
        return JSON.stringify({ result: { output: path.join(workspace, 'extracts'), taken: 2, left: 0 } });
      }
      return JSON.stringify({ result: {} });
    });
    const scan = await handlers.get('craft.game.scan')!({ workspaceId: 'w1', folder }, hostFor(workspace));
    expect(scan.result.archives).toHaveLength(1);
    expect(scan.result.profile.game.engine).toBe('Unreal');
    const list = await handlers.get('craft.game.list')!({ workspaceId: 'w1', archive, kind: 'unreal_pak' }, hostFor(workspace));
    expect(list.result.files[0].path).toContain('Hero.uasset');
    const params = (tool: string) => JSON.parse(mock().calls.filter((call) => call.args[0] === tool).pop()!.args[2]);
    expect(params('game-pak-list')).toEqual({ path: archive, filter: '.uasset', limit: 20000 });
    const exported = await handlers.get('craft.game.export')!(
      { workspaceId: 'w1', archive, kind: 'unreal_pak', item: { path: 'Game/Content/Art/Hero.uasset' }, permission: true },
      hostFor(workspace),
    );
    expect(exported.result.saved_as).toBe('png');
    expect(params('game-unreal-texture-export')).toEqual({
      path: archive,
      file: 'Game/Content/Art/Hero.uasset',
      output: path.join(workspace, 'game-files-exports', 'Hero.png'),
      permission: true,
    });
    expect(await readdir(path.join(workspace, 'game-files-exports'))).toEqual([]);
    await expect(
      handlers.get('craft.game.export')!(
        {
          workspaceId: 'w1',
          archive,
          kind: 'unreal_pak',
          item: { path: 'Game/Content/Art/Hero.uasset' },
          permission: true,
          outputFolder: path.resolve(workspace, '..', 'outside'),
        },
        hostFor(workspace),
      ),
    ).rejects.toThrow(/Save inside this workspace/);
    await expect(
      handlers.get('craft.game.export')!(
        { workspaceId: 'w1', archive, kind: 'unreal_iostore', item: { path: 'x' }, permission: true },
        hostFor(workspace),
      ),
    ).rejects.toThrow(/IoStore/);
    await handlers.get('craft.game.extract')!(
      { workspaceId: 'w1', archive, file: 'Game/Content/UI/', permission: true, outputFolder: 'extracts' },
      hostFor(workspace),
    );
    expect(params('game-pak-extract')).toEqual({
      path: archive,
      file: 'Game/Content/UI/',
      output: path.join(workspace, 'extracts'),
    });
    cleanup();
  });
});
