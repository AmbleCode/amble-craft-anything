import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ambleAiSection, stripAiTables, withAmbleAgentConfig } from '../server/rebuild-config';
import { cliSiblingPath } from '../server/rebuild';

describe('Amble agent config for the build CLI', () => {
  it('writes a fresh config with the add-on backend, roles and workspace projects dir', () => {
    const text = withAmbleAgentConfig(null, 'C:/data/craft-anything-panel.exe', 'C:/ws/craft-anything');
    expect(text).toContain('first_run_done = true');
    expect(text).toContain('projects_dir = "C:/ws/craft-anything"');
    expect(text).toContain('[ai]');
    expect(text).toContain('[[ai.backends]]');
    expect(text).toContain('name = "Amble agent"');
    expect(text).toContain('kind = "agent_cli"');
    expect(text).toContain('model = "amble"');
    expect(text).toContain('command = "C:/data/craft-anything-panel.exe"');
    expect(text).toContain('acp = true');
    expect(text).toContain('[ai.roles]');
    expect(text.split('[ai]')).toHaveLength(2);
  });

  it('replaces only existing AI tables and keeps unrelated settings', () => {
    const existing = [
      'theme = "studio"',
      '',
      '[ai]',
      'fallback_chain = ["Claude"]',
      '[[ai.backends]]',
      'name = "Claude"',
      'kind = "anthropic"',
      '[ai.roles]',
      'builder = "Claude"',
      '[build]',
      'good_enough = 80',
      '',
    ].join(String.fromCharCode(10));
    const merged = withAmbleAgentConfig(existing, '/plugins/panel', '/ws/craft-anything');
    expect(merged).toContain('theme = "studio"');
    expect(merged).toContain('[build]');
    expect(merged).toContain('good_enough = 80');
    expect(merged).not.toContain('Claude');
    expect(merged).not.toContain('fallback_chain');
    expect(merged).toContain('name = "Amble agent"');
    expect(merged.split('[ai]')).toHaveLength(2);
  });

  it('escapes Windows paths in TOML basic strings', () => {
    const section = ambleAiSection('C:/Users/Jon/App Data/craft-anything-panel.exe');
    expect(section).toContain('command = "C:/Users/Jon/App Data/craft-anything-panel.exe"');
    const quoted = ambleAiSection('C:/A "quoted" path/panel.exe');
    expect(quoted).toContain('panel.exe');
  });

  it('strips nested ai tables but leaves the next table intact', () => {
    const body = ['[ai.prices.x]', 'input = 1', '[other]', 'keep = true'].join(String.fromCharCode(10));
    expect(stripAiTables(body)).toBe('[other]' + String.fromCharCode(10) + 'keep = true');
  });

  it('locates the CLI beside the panel on each platform', () => {
    expect(cliSiblingPath('C:/pkg/craft-anything-panel.exe', 'win32')).toBe(path.join('C:/pkg', 'craft-anything-cli.exe'));
    expect(cliSiblingPath('/pkg/craft-anything-panel', 'darwin')).toBe(path.join('/pkg', 'craft-anything-cli'));
  });
});
