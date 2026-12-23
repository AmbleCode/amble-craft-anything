export type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

export function formatBytes(bytes: unknown): string {
  const n = typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return String(Math.round(n)) + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

export function formatPercent(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value) + '%';
}

const ADDRESS_KEYS = ['address', 'addr', 'start', 'entry', 'va', 'rva', 'offset'];
const NAME_KEYS = ['name', 'symbol', 'label', 'value', 'text', 'string', 'module', 'path', 'class', 'id'];
const DETAIL_KEYS = ['kind', 'type', 'library', 'dll', 'section', 'size', 'permissions', 'flags'];
const LIST_KEYS = [
  'items',
  'functions',
  'strings',
  'imports',
  'exports',
  'segments',
  'sections',
  'classes',
  'modules',
  'resources',
  'entries',
  'results',
  'instructions',
  'lines',
  'requests',
  'targets',
  'records',
  'projects',
];

export function listRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (!record) return [];
  for (const key of LIST_KEYS) {
    const candidate = record[key];
    if (Array.isArray(candidate)) return candidate;
  }
  for (const candidate of Object.values(record)) {
    if (Array.isArray(candidate) && candidate.length > 0) return candidate;
  }
  return [];
}

export function rowAddress(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ADDRESS_KEYS) {
    const raw = record[key];
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
      return '0x' + raw.toString(16);
    }
    if (typeof raw === 'string' && raw.trim()) return raw;
  }
  return null;
}

export function rowName(value: unknown): string {
  const record = asRecord(value);
  if (record) {
    for (const key of NAME_KEYS) {
      const found = textOf(record[key]);
      if (found !== null && found !== '') return found;
    }
    const address = rowAddress(record);
    const kind = textOf(record.kind) || textOf(record.type);
    if (kind && address) return kind + ' ' + address;
    if (kind) return kind;
    try {
      return JSON.stringify(record).slice(0, 160);
    } catch {
      return 'Item';
    }
  }
  return textOf(value) ?? '';
}

export function rowDetail(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  for (const key of DETAIL_KEYS) {
    const raw = record[key];
    if (typeof raw === 'string' && raw.trim()) return key + ': ' + raw;
    if (typeof raw === 'number' || typeof raw === 'boolean') return key + ': ' + String(raw);
  }
  return null;
}

export function rowText(value: unknown): string {
  let out = rowName(value);
  const address = rowAddress(value);
  if (address) out += ' ' + address;
  return out.toLowerCase();
}

export function codeText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ['pseudo_c', 'pseudocode', 'code', 'source', 'text', 'listing', 'disassembly', 'dot', 'mermaid']) {
    const raw = record[key];
    if (typeof raw === 'string' && raw.length > 0) return raw;
  }
  return null;
}

export function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

export interface StageView {
  id: 'study' | 'build' | 'check' | 'ready';
  label: string;
  state: 'pending' | 'active' | 'done' | 'paused';
}

const STAGE_ORDER: Array<{ id: StageView['id']; label: string }> = [
  { id: 'study', label: 'Study' },
  { id: 'build', label: 'Build' },
  { id: 'check', label: 'Check' },
  { id: 'ready', label: 'Ready' },
];

export type StageId = StageView['id'];

export function stageIndexFromStep(step: unknown): number {
  const name = String(step ?? '').toLowerCase();
  if (name === 'study') return 0;
  if (name === 'build') return 1;
  if (name === 'check') return 2;
  if (name === 'done' || name === 'ready') return 3;
  return -1;
}

export function stageStates(status: unknown, currentStep?: unknown): StageView[] {
  const value = String(status ?? 'new').toLowerCase();
  const last = stageIndexFromStep(currentStep);
  const active = (index: number, state: StageView['state']): StageView[] =>
    STAGE_ORDER.map((stage, i) => ({
      ...stage,
      state: i < index ? 'done' : i === index ? state : 'pending',
    }));
  if (value === 'ready') return STAGE_ORDER.map((stage) => ({ ...stage, state: 'done' }));
  if (value === 'inspecting') return active(0, 'active');
  if (value === 'building') return active(1, 'active');
  if (value === 'checking') return active(2, 'active');
  if (value === 'needs_you') return active(last >= 0 ? last : 1, 'paused');
  if (value === 'stopped') return active(last >= 0 ? last : 1, 'paused');
  return STAGE_ORDER.map((stage) => ({ ...stage, state: 'pending' }));
}

export type Tone = 'muted' | 'info' | 'success' | 'warning' | 'danger';

export function statusTone(status: unknown): Tone {
  const value = String(status ?? 'new').toLowerCase();
  if (value === 'ready') return 'success';
  if (value === 'needs_you' || value === 'stopped') return 'warning';
  if (value === 'failed' || value === 'error') return 'danger';
  if (value === 'inspecting' || value === 'building' || value === 'checking') return 'info';
  return 'muted';
}

export function runTone(status: unknown): Tone {
  const value = String(status ?? '').toLowerCase();
  if (value === 'done') return 'success';
  if (value === 'failed') return 'danger';
  if (value === 'stopped') return 'warning';
  if (value === 'running' || value === 'starting') return 'info';
  return 'muted';
}

export const DEEP_VIEWS = ['functions', 'strings', 'imports', 'sections', 'classes', 'modules', 'resources'] as const;

export function viewNeedsDeep(view: string): boolean {
  return (DEEP_VIEWS as readonly string[]).includes(view);
}

export function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed || trimmed.includes('://')) return trimmed;
  return 'https://' + trimmed;
}

export function findUrl(input: string): string | null {
  for (const word of input.split(/\s+/)) {
    const trimmed = word.replace(/^[('"<>.,;]+|[)'"<>.,;]+$/g, '');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  }
  return null;
}

export function urlProblem(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const url = normalizeUrl(trimmed);
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return 'Enter a full web address, like example.com or https://example.com/page.';
  }
  if (trimmed.split(/\s+/).length > 1) {
    return 'Enter a full web address, like example.com or https://example.com/page.';
  }
  const afterScheme = url.split('://')[1] || '';
  const hostPort = afterScheme.split('/')[0].split('?')[0].split('#')[0];
  const host = (hostPort.split('@').pop() || '').split(':')[0];
  if (!(host === 'localhost' || (host.includes('.') && !host.startsWith('.') && !host.endsWith('.')))) {
    return 'Enter a full web address, like example.com or https://example.com/page.';
  }
  return null;
}

export type MakeKind = 'website' | 'app' | 'game' | 'fresh' | 'project';

export function makeTargetArg(kind: MakeKind | 'follow-up', target: string | undefined, request: string): string {
  if (kind === 'fresh') return '-';
  const trimmed = (target || '').trim();
  if (kind === 'website') {
    const fromTarget = trimmed || findUrl(request) || '';
    return normalizeUrl(fromTarget);
  }
  return trimmed;
}

export function targetLabel(target: unknown): string {
  const record = asRecord(target);
  if (!record) return textOf(target) ?? 'No target';
  const kind = textOf(record.kind) || '';
  if (kind === 'website') return textOf(record.url) || 'Website';
  if (kind === 'local') return textOf(record.path) || 'Local target';
  if (kind === 'none') return 'Start fresh';
  return textOf(record.url) || textOf(record.path) || kind || 'Target';
}

export interface ProjectSummary {
  key: string;
  name: string;
  folder: string;
  request: string;
  target: unknown;
  stack: string;
  status: string;
  statusLabel: string;
  note: string;
  waiting: number;
  similarity: number | null;
  checkNote: string;
  updatedMs: number | null;
  raw: JsonRecord;
}

export function summarizeProject(value: unknown, key?: string): ProjectSummary | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const lastCheck = asRecord(raw.last_check);
  const status = String(raw.status ?? 'new').toLowerCase();
  return {
    key: key ?? textOf(raw.key) ?? '',
    name: textOf(raw.name) ?? 'Untitled project',
    folder: textOf(raw.folder) ?? '',
    request: textOf(raw.request) ?? '',
    target: raw.target ?? null,
    stack: textOf(raw.stack) ?? '',
    status,
    statusLabel: textOf(raw.status_label) ?? (status ? status[0].toUpperCase() + status.slice(1) : 'New'),
    note: textOf(raw.note) ?? '',
    waiting: typeof raw.waiting === 'number' ? raw.waiting : 0,
    similarity: typeof lastCheck?.similarity === 'number' ? lastCheck.similarity : null,
    checkNote: textOf(lastCheck?.note) ?? '',
    updatedMs: typeof raw.updated_ms === 'number' ? raw.updated_ms : null,
    raw,
  };
}

export function projectsFrom(data: unknown): ProjectSummary[] {
  const record = asRecord(data);
  const rows = record && Array.isArray(record.projects) ? record.projects : listRows(data);
  return rows
    .map((row) => summarizeProject(row, textOf(asRecord(row)?.key) ?? ''))
    .filter((row): row is ProjectSummary => row !== null);
}

export interface ProjectQuestion {
  id: string;
  kind: string;
  title: string;
  detail: string;
  choices: string[];
  allowText: boolean;
  action: string | null;
}

export function projectQuestions(data: unknown): ProjectQuestion[] {
  const record = asRecord(data);
  if (!record || !Array.isArray(record.questions)) return [];
  return record.questions.flatMap((value) => {
    const item = asRecord(value);
    if (!item) return [];
    const id = textOf(item.id);
    if (!id) return [];
    if (!/^[a-z0-9-]{1,64}$/.test(id)) return [];
    return [
      {
        id,
        kind: textOf(item.kind) ?? 'question',
        title: textOf(item.title) ?? 'Question',
        detail: textOf(item.detail) ?? '',
        choices: asArray(item.choices).map((choice) => textOf(choice) ?? '').filter(Boolean),
        allowText: item.allow_text !== false,
        action: textOf(item.action) ?? null,
      },
    ];
  });
}

export interface FeedEntry {
  kind: 'user' | 'step' | 'agent' | 'work' | 'ask' | 'check' | 'error' | 'paused' | 'plan' | 'other';
  title: string;
  text: string;
  tone: Tone;
  raw: unknown;
}

export function feedEntries(data: unknown): FeedEntry[] {
  const record = asRecord(data);
  const conversation = record ? asRecord(record.conversation) : null;
  const items = conversation && Array.isArray(conversation.items) ? conversation.items : [];
  return items.map((item) => describeFeedItem(item));
}

export function describeFeedItem(raw: unknown): FeedEntry {
  const entry: FeedEntry = { kind: 'other', title: '', text: '', tone: 'muted', raw };
  if (typeof raw === 'string') {
    if (raw === 'Paused') return { ...entry, kind: 'paused', title: 'Paused', text: 'The build is paused and can be continued.' };
    if (raw === 'PlanDismissed') return { ...entry, title: '' };
    return { ...entry, kind: 'user', title: 'You', text: raw };
  }
  const record = asRecord(raw);
  if (!record) return entry;
  const keys = Object.keys(record);
  if (keys.length === 1) {
    const tag = keys[0];
    const value = record[tag];
    if (tag === 'User') {
      if (typeof value === 'string') return { ...entry, kind: 'user', title: 'You', text: value };
      const body = asRecord(value);
      return { ...entry, kind: 'user', title: 'You', text: textOf(body?.text) ?? '' };
    }
    if (tag === 'Step') {
      const body = asRecord(value);
      const step = textOf(body?.step) ?? '';
      const label = step ? step[0].toUpperCase() + step.slice(1) : 'Step';
      return { ...entry, kind: 'step', title: label, text: textOf(body?.text) ?? '', tone: 'info' };
    }
    if (tag === 'Agent') {
      const body = asRecord(value);
      return { ...entry, kind: 'agent', title: 'Builder', text: textOf(body?.text) ?? '' };
    }
    if (tag === 'Work') {
      const body = asRecord(value);
      const tools = asArray(body?.tools).map((tool) => {
        if (Array.isArray(tool)) return textOf(tool[0]) ?? '';
        return textOf(asRecord(tool)?.tool) ?? textOf(tool) ?? '';
      }).filter(Boolean);
      return { ...entry, kind: 'work', title: 'Work', text: tools.length ? 'Tools: ' + tools.join(', ') : '' };
    }
    if (tag === 'Ask') {
      const body = asRecord(value);
      const request = asRecord(body?.request);
      const answered = textOf(body?.answer);
      const title = textOf(request?.title) ?? 'Question';
      return {
        ...entry,
        kind: 'ask',
        title,
        text: answered ? 'You answered: ' + answered : textOf(request?.detail) ?? 'Waiting for your answer.',
        tone: answered ? 'success' : 'warning',
      };
    }
    if (tag === 'Check') {
      const body = asRecord(value);
      const sim = formatPercent(body?.similarity);
      const passed = body?.passed !== false;
      const note = textOf(body?.note) ?? '';
      const title = 'Check ' + String(body?.number ?? body?.round ?? '') + (sim ? ' · ' + sim + ' alike' : '');
      return {
        ...entry,
        kind: 'check',
        title,
        text: note,
        tone: passed ? (sim ? 'success' : 'info') : 'danger',
      };
    }
    if (tag === 'Error') {
      const body = asRecord(value);
      return {
        ...entry,
        kind: 'error',
        title: 'Something went wrong',
        text: [textOf(body?.message), textOf(body?.remediation)].filter(Boolean).join(' '),
        tone: 'danger',
      };
    }
    if (tag === 'Plan') {
      const steps = asArray(value);
      const lines = steps.map((step) => {
        const body = asRecord(step);
        const status = textOf(body?.status) ?? 'todo';
        return (status === 'done' ? '[done] ' : status === 'doing' ? '[doing] ' : '[ ] ') + (textOf(body?.text) ?? '');
      });
      return { ...entry, kind: 'plan', title: 'Plan', text: lines.join(String.fromCharCode(10)) };
    }
  }
  const kind = textOf(record.kind) ?? textOf(record.type);
  if (kind) return { ...entry, title: kind, text: textOf(record.text) ?? textOf(record.message) ?? '' };
  return { ...entry, title: 'Update', text: textOf(record.text) ?? textOf(record.message) ?? '' };
}

export function lastStageStep(data: unknown): string | null {
  const entries = feedEntries(data);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'step') return entries[i].title.toLowerCase();
  }
  return null;
}

export function isWaitingForPermission(data: unknown): boolean {
  return feedEntries(data).some(
    (entry) => entry.kind === 'agent' && entry.text.includes('Waiting for your permission'),
  );
}

export function pendingApprovals(data: unknown): ProjectQuestion[] {
  return projectQuestions(data).filter((question) => question.kind === 'approval');
}

export function savedGroupTitle(group: string): string {
  const titles: Record<string, string> = {
    functions: 'Functions',
    strings: 'Strings',
    imports: 'Imports / Exports',
    call_graph: 'Call graph',
    decompiled: 'Decompiled',
    other: 'Other',
  };
  return titles[group] ?? group;
}

export function evidenceSummary(value: unknown): {
  summary: string;
  operation: string;
  engine: string;
  confidence: string;
  subject: string;
  id: string;
} {
  const record = asRecord(value) ?? {};
  return {
    id: textOf(record.evidence_id) ?? textOf(record.id) ?? '',
    summary: textOf(record.summary) ?? '',
    operation: textOf(record.operation) ?? '',
    engine: textOf(record.engine) ?? '',
    confidence: textOf(record.confidence) ?? '',
    subject: textOf(record.subject) ?? '',
  };
}

export const ACTION_KIND_NAMES = [
  'web',
  'commands',
  'outside_files',
  'publish',
  'delete_outside',
  'system',
  'other_tools',
] as const;

export const APPROVAL_KIND_LABELS: Record<string, string> = {
  web: 'Reading the web',
  commands: 'Other commands',
  outside_files: 'Files outside the project',
  publish: 'Pushing and publishing',
  delete_outside: 'Deleting outside the project',
  system: 'System changes',
  other_tools: 'Other tools',
};

export const APPROVAL_KIND_WHAT: Record<string, string> = {
  web: 'reading the web',
  commands: 'commands outside the usual build commands',
  outside_files: 'changing files outside the project',
  publish: 'pushing or publishing anything',
  delete_outside: 'deleting anything outside the project or the temp folder',
  system: 'changing the system, its settings or users, system files, or Craft Anything own records',
  other_tools: 'tools with no approval rule of their own',
};

export const APPROVAL_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'default', label: 'Default' },
  { value: 'allow', label: 'Allow' },
  { value: 'ask', label: 'Ask' },
  { value: 'refuse', label: 'Refuse' },
];

export const APPROVAL_AUTO_NOTE =
  'Default follows Auto mode: with it on, what can be undone goes ahead and the rest is refused; with it off, the builder asks.';

export const APPROVAL_CARD_NOTE =
  'This is outside what the builder may do on its own. Nothing happens until you say so.';

export function approvalKindLabel(kind: string): string {
  return APPROVAL_KIND_LABELS[kind] ?? kind;
}

export function approvalKindWhat(kind: string): string {
  return APPROVAL_KIND_WHAT[kind] ?? kind;
}

export function lowerFirst(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return trimmed;
  return trimmed[0].toLowerCase() + trimmed.slice(1);
}

export function approvalTitle(title: string): string {
  return 'May I ' + lowerFirst(title) + '?';
}

export interface ApprovalAction {
  label: string;
  allow: boolean;
  always?: boolean;
}

export interface ApprovalCardModel {
  title: string;
  detail: string;
  canAlways: boolean;
  note: string;
  actions: ApprovalAction[];
}

export const APPROVAL_DENY_LABEL = 'Don' + String.fromCharCode(39) + 't allow';

export function approvalCardModel(question: ProjectQuestion): ApprovalCardModel | null {
  if (question.kind !== 'approval') return null;
  const canAlways = Boolean(question.action);
  const actions: ApprovalAction[] = [{ label: 'Allow once', allow: true }];
  if (canAlways) actions.push({ label: 'Always for this project', allow: true, always: true });
  actions.push({ label: APPROVAL_DENY_LABEL, allow: false });
  return {
    title: approvalTitle(question.title),
    detail: question.detail,
    canAlways,
    note: APPROVAL_CARD_NOTE,
    actions,
  };
}

export interface ApprovalKindRow {
  kind: string;
  label: string;
  what: string;
  gets: string | null;
  chosen: string | null;
  default: string | null;
}

export interface ApprovalsState {
  autoMode: boolean;
  rows: ApprovalKindRow[];
}

function modeText(value: unknown): string | null {
  if (typeof value === 'string' && value) return value;
  return null;
}

export function approvalsStateFrom(data: unknown): ApprovalsState {
  const record = asRecord(data);
  const list = record && Array.isArray(record.kinds) ? record.kinds : [];
  const rows: ApprovalKindRow[] = [];
  for (const value of list) {
    const item = asRecord(value);
    const kind = textOf(item?.kind);
    if (!item || !kind) continue;
    rows.push({
      kind,
      label: approvalKindLabel(kind),
      what: textOf(item.what) ?? approvalKindWhat(kind),
      gets: modeText(item.gets),
      chosen: modeText(item.chosen),
      default: modeText(item.default),
    });
  }
  return { autoMode: record?.auto_mode === true, rows };
}

export function approvalChoiceFor(row: ApprovalKindRow): string {
  return row.chosen ?? 'default';
}

export function approvalModeFromChoice(choice: string): string {
  return choice === 'allow' || choice === 'ask' || choice === 'refuse' ? choice : 'default';
}

export interface QuestionsSetting {
  mode: 'ask' | 'decide';
  chosen: string | null;
  appDefault: string | null;
}

export function questionsSettingFrom(data: unknown): QuestionsSetting {
  const record = asRecord(data);
  const mode = record?.questions === 'decide' ? 'decide' : 'ask';
  return {
    mode,
    chosen: modeText(record?.chosen),
    appDefault: modeText(record?.app_default),
  };
}

export function agentPermissionWaiting(data: unknown, logLines: readonly string[]): string | null {
  const marker = 'Waiting for your permission: ';
  const extract = (text: string): string | null => {
    const at = text.indexOf(marker);
    if (at < 0) return null;
    let rest = text.slice(at + marker.length);
    const end = rest.indexOf('. Answer it');
    if (end >= 0) rest = rest.slice(0, end);
    else {
      const lineEnd = rest.indexOf(String.fromCharCode(10));
      if (lineEnd >= 0) rest = rest.slice(0, lineEnd);
    }
    rest = rest.trim();
    if (rest.endsWith('.')) rest = rest.slice(0, -1);
    return rest || null;
  };
  for (const entry of feedEntries(data)) {
    if (entry.kind !== 'agent') continue;
    const what = extract(entry.text);
    if (what) return what;
  }
  for (let i = logLines.length - 1; i >= 0; i -= 1) {
    const what = extract(logLines[i]);
    if (what) return what;
  }
  return null;
}

export function runActive(run: { status?: string } | null | undefined): boolean {
  return run?.status === 'running' || run?.status === 'starting';
}

export function projectInterrupted(status: unknown, activeRun: boolean): boolean {
  if (activeRun) return false;
  const value = String(status ?? '').toLowerCase();
  return value === 'inspecting' || value === 'building' || value === 'checking';
}

export function projectCanContinue(status: unknown, activeRun: boolean): boolean {
  if (activeRun) return false;
  const value = String(status ?? '').toLowerCase();
  return value === 'stopped' || projectInterrupted(value, false);
}

export function projectCanFinish(status: unknown, activeRun: boolean): boolean {
  if (activeRun) return false;
  const value = String(status ?? '').toLowerCase();
  return value !== 'ready' && value !== 'new';
}
