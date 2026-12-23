import { describe, expect, it } from 'vitest';
import {
  codeText,
  describeFeedItem,
  evidenceSummary,
  feedEntries,
  findUrl,
  formatBytes,
  isWaitingForPermission,
  lastStageStep,
  listRows,
  makeTargetArg,
  normalizeUrl,
  pendingApprovals,
  prettyJson,
  projectQuestions,
  projectsFrom,
  rowAddress,
  rowDetail,
  rowName,
  rowText,
  runTone,
  savedGroupTitle,
  stageStates,
  statusTone,
  summarizeProject,
  targetLabel,
  urlProblem,
  viewNeedsDeep,
} from '../shared/workbench';

describe('workbench lists and rows', () => {
  it('reads rows from arrays and known list keys', () => {
    expect(listRows([1, 2])).toEqual([1, 2]);
    expect(listRows({ functions: [{ name: 'main' }] })).toEqual([{ name: 'main' }]);
    expect(listRows({ items: [1], other: [2] })).toEqual([1]);
    expect(listRows({ records: [{ id: 'a' }] })).toEqual([{ id: 'a' }]);
    expect(listRows({ nothing: [] })).toEqual([]);
    expect(listRows(null)).toEqual([]);
  });

  it('formats addresses, names, details and text like the workbench', () => {
    expect(rowAddress({ address: 4096 })).toBe('0x1000');
    expect(rowAddress({ start: '0xABC' })).toBe('0xABC');
    expect(rowAddress({ offset: -1 })).toBeNull();
    expect(rowName({ symbol: 'entry', address: 16 })).toBe('entry');
    expect(rowName({ kind: 'import', address: '0x10' })).toBe('import 0x10');
    expect(rowName('plain')).toBe('plain');
    expect(rowDetail({ kind: 'pe', size: 12 })).toBe('kind: pe');
    expect(rowText({ name: 'Main', addr: '0x1' })).toBe('main 0x1');
  });

  it('finds code-like text in results', () => {
    expect(codeText('int main() {}')).toBe('int main() {}');
    expect(codeText({ pseudo_c: 'return 1;' })).toBe('return 1;');
    expect(codeText({ source: '' })).toBeNull();
    expect(codeText({ lines: [] })).toBeNull();
    expect(prettyJson({ a: 1 })).toContain('"a": 1');
  });
});

describe('project stages and status', () => {
  it('maps status to the four stages', () => {
    expect(stageStates('new').map((s) => s.state)).toEqual(['pending', 'pending', 'pending', 'pending']);
    expect(stageStates('inspecting').map((s) => s.state)).toEqual(['active', 'pending', 'pending', 'pending']);
    expect(stageStates('building').map((s) => s.state)).toEqual(['done', 'active', 'pending', 'pending']);
    expect(stageStates('checking').map((s) => s.state)).toEqual(['done', 'done', 'active', 'pending']);
    expect(stageStates('ready').map((s) => s.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(stageStates('needs_you', 'check').map((s) => s.state)).toEqual(['done', 'done', 'paused', 'pending']);
    expect(stageStates('stopped', 'study').map((s) => s.state)).toEqual(['paused', 'pending', 'pending', 'pending']);
    expect(stageStates('needs_you').map((s) => s.state)).toEqual(['done', 'paused', 'pending', 'pending']);
  });

  it('picks tones for projects and runs and knows Deep-only views', () => {
    expect(statusTone('ready')).toBe('success');
    expect(statusTone('needs_you')).toBe('warning');
    expect(statusTone('building')).toBe('info');
    expect(statusTone('new')).toBe('muted');
    expect(runTone('failed')).toBe('danger');
    expect(runTone('done')).toBe('success');
    expect(runTone('stopped')).toBe('warning');
    for (const view of ['functions', 'strings', 'imports', 'sections', 'classes', 'modules', 'resources'])
      expect(viewNeedsDeep(view)).toBe(true);
    for (const view of ['targets', 'saved', 'evidence', 'unknowns', 'log'])
      expect(viewNeedsDeep(view)).toBe(false);
  });
});

describe('make target helpers', () => {
  it('normalises and validates website addresses', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com');
    expect(normalizeUrl('http://localhost:3000')).toBe('http://localhost:3000');
    expect(findUrl('Recreate https://example.com/app, please')).toBe('https://example.com/app');
    expect(findUrl('no address here')).toBeNull();
    expect(urlProblem('')).toBeNull();
    expect(urlProblem('example.com')).toBeNull();
    expect(urlProblem('localhost:8080')).toBeNull();
    expect(urlProblem('has spaces.com')).toMatch(/full web address/);
    expect(urlProblem('not-a-domain')).toMatch(/full web address/);
  });

  it('resolves the CLI target per kind', () => {
    expect(makeTargetArg('fresh', '', 'anything')).toBe('-');
    expect(makeTargetArg('website', '', 'recreate https://site.test')).toBe('https://site.test');
    expect(makeTargetArg('website', 'example.com', 'x')).toBe('https://example.com');
    expect(makeTargetArg('app', ' /apps/Demo ', 'change it')).toBe('/apps/Demo');
  });
});

describe('project summaries, questions and feed', () => {
  it('summarises projects from project_list and marks folder keys', () => {
    const projects = projectsFrom({
      projects: [
        {
          key: 'Site',
          name: 'Site',
          folder: '/w/craft-anything/Site',
          request: 'Recreate it',
          target: { kind: 'website', url: 'https://site.test' },
          stack: 'HTML',
          status: 'needs_you',
          status_label: 'Needs you',
          note: 'A question is waiting',
          waiting: 2,
          updated_ms: 123,
          last_check: { passed: true, similarity: 91.4, note: 'Looks close' },
        },
      ],
    });
    expect(projects).toHaveLength(1);
    expect(projects[0].key).toBe('Site');
    expect(projects[0].statusLabel).toBe('Needs you');
    expect(projects[0].waiting).toBe(2);
    expect(projects[0].similarity).toBe(91.4);
    expect(targetLabel(projects[0].target)).toBe('https://site.test');
    expect(targetLabel({ kind: 'none' })).toBe('Start fresh');
    expect(summarizeProject({ name: 'X', status: 'building' })?.statusLabel).toBe('Building');
  });

  it('reads pending questions and approvals from project_show', () => {
    const data = {
      questions: [
        { id: 'q1', kind: 'question', title: 'Which colour?', detail: 'Pick one', choices: ['Blue', 'Red'], allow_text: true },
        { id: 'a1', kind: 'approval', title: 'Spend more?', detail: '', choices: [], allow_text: false },
        { id: 'bad space', kind: 'question', title: 'x' },
      ],
    };
    const questions = projectQuestions(data);
    expect(questions).toHaveLength(2);
    expect(questions[0].choices).toEqual(['Blue', 'Red']);
    expect(questions[0].allowText).toBe(true);
    expect(pendingApprovals(data)).toHaveLength(1);
    expect(projectQuestions(null)).toEqual([]);
  });

  it('describes each feed item shape and waiting states', () => {
    expect(describeFeedItem('hello')).toMatchObject({ kind: 'user', text: 'hello' });
    expect(describeFeedItem({ User: { text: 'hi', pictures: [] } })).toMatchObject({ kind: 'user', text: 'hi' });
    expect(describeFeedItem({ Step: { step: 'build', text: 'Writing files' } })).toMatchObject({ kind: 'step', title: 'Build', text: 'Writing files' });
    expect(describeFeedItem({ Agent: { text: 'Looking', streaming: false } })).toMatchObject({ kind: 'agent', text: 'Looking' });
    expect(describeFeedItem({ Work: { tools: [['Read', true], ['Bash', false]], notes: [] } })).toMatchObject({ kind: 'work' });
    expect(describeFeedItem({ Ask: { request: { title: 'Colour?', detail: 'Pick' }, answer: null } })).toMatchObject({ kind: 'ask', tone: 'warning' });
    expect(describeFeedItem({ Ask: { request: { title: 'Colour?' }, answer: 'Blue' } })).toMatchObject({ kind: 'ask', tone: 'success', text: 'Answered: Blue' });
    expect(describeFeedItem({ Check: { number: 2, round: 1, passed: true, similarity: 93.2, note: 'Close' } })).toMatchObject({ kind: 'check', title: 'Check 2 · 93% alike', tone: 'success' });
    expect(describeFeedItem({ Error: { message: 'Broke', remediation: 'Fix it' } })).toMatchObject({ kind: 'error', text: 'Broke Fix it' });
    expect(describeFeedItem({ Plan: [{ text: 'Read', status: 'done' }, { text: 'Write', status: 'todo' }] })).toMatchObject({ kind: 'plan' });
    expect(describeFeedItem('Paused')).toMatchObject({ kind: 'paused' });

    const data = {
      conversation: {
        items: [
          { Step: { step: 'study', text: 'Capturing' } },
          { Agent: { text: 'Waiting for your permission: Bash. Answer it in Amble.' } },
        ],
      },
    };
    expect(lastStageStep(data)).toBe('study');
    expect(isWaitingForPermission(data)).toBe(true);
    expect(feedEntries(data)).toHaveLength(2);
  });

  it('formats evidence summaries and saved group names', () => {
    const summary = evidenceSummary({ evidence_id: 'ev_1', summary: 'Found', operation: 'native_functions_list', engine: 'builtin', confidence: 'observed', subject: 'app' });
    expect(summary).toEqual({ id: 'ev_1', summary: 'Found', operation: 'native_functions_list', engine: 'builtin', confidence: 'observed', subject: 'app' });
    expect(savedGroupTitle('call_graph')).toBe('Call graph');
    expect(savedGroupTitle('decompiled')).toBe('Decompiled');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });
});
