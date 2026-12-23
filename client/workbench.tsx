import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { Icon, ScrollView } from '@amble/plugin/client/ui';
import {
  craftOpenTarget,
  craftProjects,
  craftSelectTarget,
  craftWorkbench,
  SAVED_GROUPS,
  type CraftMode,
  type CraftRun,
  type SavedGroup,
  type WorkbenchView,
} from '../shared/actions';
import {
  codeText,
  evidenceSummary,
  formatBytes,
  formatPercent,
  listRows,
  prettyJson,
  projectsFrom,
  rowAddress,
  rowDetail,
  rowName,
  rowText,
  runTone,
  savedGroupTitle,
  statusTone,
  viewNeedsDeep,
  type Tone,
} from '../shared/workbench';
import { Surface } from './upstream-panel';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorNotice,
  Field,
  IconButton,
  Segmented,
  toneColors,
  type CraftStyles,
} from './ui';

type Category = WorkbenchView | 'jobs';

const CATEGORIES: ReadonlyArray<{ id: Category; label: string; icon: string }> = [
  { id: 'targets', label: 'Targets', icon: 'Layers' },
  { id: 'functions', label: 'Functions', icon: 'Braces' },
  { id: 'strings', label: 'Strings', icon: 'FileText' },
  { id: 'imports', label: 'Imports / Exports', icon: 'Link' },
  { id: 'sections', label: 'Sections', icon: 'ListTree' },
  { id: 'classes', label: 'Classes', icon: 'Boxes' },
  { id: 'modules', label: 'Modules', icon: 'Package' },
  { id: 'resources', label: 'Resources', icon: 'FolderOpen' },
  { id: 'saved', label: 'Saved findings', icon: 'History' },
  { id: 'evidence', label: 'Evidence', icon: 'FileSearch' },
  { id: 'unknowns', label: 'Unknowns', icon: 'CircleHelp' },
  { id: 'jobs', label: 'Jobs', icon: 'ListChecks' },
  { id: 'log', label: 'Log', icon: 'ScrollText' },
];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function evidenceIdOf(row: unknown): string | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const id = record.evidence_id ?? record.id;
  return typeof id === 'string' && id ? id : null;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function rowsFor(category: Category, data: unknown): unknown[] {
  if (category === 'jobs') {
    const record = recordOf(data);
    return Array.isArray(record?.runs) ? (record.runs as unknown[]) : [];
  }
  const record = recordOf(data);
  if (category === 'saved' || category === 'evidence') {
    return Array.isArray(record?.records) ? (record.records as unknown[]) : [];
  }
  if (category === 'targets') {
    return Array.isArray(record?.targets) ? (record.targets as unknown[]) : listRows(data);
  }
  return listRows(data);
}

function searchText(category: Category, row: unknown): string {
  if (category === 'saved' || category === 'evidence') {
    const summary = evidenceSummary(row);
    return (summary.summary + ' ' + summary.operation + ' ' + summary.engine).toLowerCase();
  }
  if (category === 'unknowns') {
    const record = recordOf(row);
    return String(record?.question ?? record?.title ?? '') + ' ' + rowText(row);
  }
  if (category === 'jobs') {
    const run = recordOf(row);
    return (String(run?.request ?? '') + ' ' + String(run?.kind ?? '') + ' ' + String(run?.target ?? '')).toLowerCase();
  }
  if (category === 'log') {
    const record = recordOf(row);
    return (String(record?.kind ?? '') + ' ' + String(record?.tool ?? '') + ' ' + String(record?.summary ?? '')).toLowerCase();
  }
  return rowText(row);
}

function rowTitle(category: Category, row: unknown): string {
  const record = recordOf(row);
  if (category === 'saved' || category === 'evidence') {
    const summary = evidenceSummary(row);
    return summary.summary || summary.operation || summary.id || 'Evidence record';
  }
  if (category === 'unknowns') return String(record?.question ?? record?.title ?? rowName(row));
  if (category === 'log') return String(record?.kind ?? 'Entry') + (record?.tool ? ' · ' + String(record.tool) : '');
  if (category === 'jobs') return String(record?.request ?? 'Build job');
  return rowName(row);
}

function rowSubtitle(category: Category, row: unknown): string {
  const record = recordOf(row);
  if (category === 'saved' || category === 'evidence') {
    const summary = evidenceSummary(row);
    return [summary.operation, summary.engine, summary.confidence].filter(Boolean).join(' · ');
  }
  if (category === 'unknowns') {
    return [record?.domain, record?.severity, record?.status].filter(Boolean).join(' · ');
  }
  if (category === 'log') {
    const summary = record?.summary ?? record?.message ?? record?.error;
    return typeof summary === 'string' ? summary : '';
  }
  if (category === 'jobs') {
    const run = row as Partial<CraftRun>;
    return [run.kind, run.mode === 'deep' ? 'Deep mode' : 'Clean room', run.status].filter(Boolean).join(' · ');
  }
  if (category === 'targets') {
    const kind = record?.kind ? String(record.kind) : '';
    const bytes = formatBytes(record?.bytes);
    return [kind, bytes, record?.path ? String(record.path) : ''].filter(Boolean).join(' · ');
  }
  const address = rowAddress(row);
  const detail = rowDetail(row);
  return [address, detail].filter(Boolean).join(' · ');
}

function rowTone(category: Category, row: unknown): Tone {
  if (category === 'jobs') return runTone(recordOf(row)?.status);
  if (category === 'unknowns') {
    const status = String(recordOf(row)?.status ?? '').toLowerCase();
    if (status === 'resolved') return 'success';
    if (status === 'blocked' || status === 'contradicted') return 'warning';
    return 'info';
  }
  return 'muted';
}

export function WorkbenchScreen({
  workspaceId,
  theme,
  styles,
  compact,
  platform,
  onBack,
}: {
  workspaceId: string;
  theme: PluginTheme;
  styles: CraftStyles;
  compact: boolean;
  platform: 'ios' | 'android' | 'web';
  onBack: () => void;
}) {
  const readWorkbench = useRpc(craftWorkbench);
  const readProjects = useRpc(craftProjects);
  const openTargetRpc = useRpc(craftOpenTarget);
  const selectTargetRpc = useRpc(craftSelectTarget);
  const [category, setCategory] = useState<Category>('targets');
  const [mode, setMode] = useState<CraftMode>('clean-room');
  const [group, setGroup] = useState<SavedGroup>('functions');
  const [filter, setFilter] = useState('');
  const [result, setResult] = useState<{ exists: boolean; data: unknown } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<unknown>(null);
  const [extraDetail, setExtraDetail] = useState<unknown>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [openPath, setOpenPath] = useState('');
  const [openBusy, setOpenBusy] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);

  const blockedCleanRoom = viewNeedsDeep(category) && mode === 'clean-room';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (category === 'jobs') {
        const projects = await readProjects({ workspaceId });
        setResult({ exists: projects.exists, data: { runs: projects.runs, projects: projectsFrom(projects.data) } });
      } else if (!blockedCleanRoom) {
        const response = await readWorkbench({
          workspaceId,
          view: category,
          mode,
          group: category === 'saved' ? group : undefined,
        });
        setResult({ exists: response.exists, data: response.data });
      } else {
        setResult(null);
      }
    } catch (failure) {
      setError(errorText(failure));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [readWorkbench, readProjects, workspaceId, category, mode, group, blockedCleanRoom]);

  useEffect(() => {
    setSelected(null);
    setExtraDetail(null);
    setDetailError(null);
    setDetailOpen(false);
    void load();
  }, [load]);

  const openTarget = async () => {
    const path = openPath.trim();
    if (!path || openBusy) return;
    setOpenBusy(true);
    setOpenError(null);
    try {
      await openTargetRpc({ workspaceId, path, mode });
      setOpenPath('');
      await load();
    } catch (failure) {
      setOpenError(errorText(failure));
    } finally {
      setOpenBusy(false);
    }
  };

  const useTarget = async (targetId: string) => {
    if (selecting) return;
    setSelecting(true);
    setError(null);
    try {
      await selectTargetRpc({ workspaceId, targetId });
      await load();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSelecting(false);
    }
  };

  const selectRow = async (row: unknown) => {
    setSelected(row);
    setExtraDetail(null);
    setDetailError(null);
    setDetailOpen(true);
    if (category === 'saved' || category === 'evidence') {
      const id = evidenceIdOf(row);
      if (id && mode) {
        setDetailLoading(true);
        try {
          const response = await readWorkbench({ workspaceId, view: 'evidence', mode, evidenceId: id });
          setExtraDetail(response.data);
        } catch (failure) {
          setDetailError(errorText(failure));
        } finally {
          setDetailLoading(false);
        }
      }
    }
  };

  const rows = useMemo(() => {
    const list = rowsFor(category, result?.data);
    const needle = filter.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((row) => searchText(category, row).includes(needle));
  }, [category, result, filter]);

  const savedCounts = useMemo(() => {
    if (category !== 'saved') return {} as Record<string, number>;
    const record = recordOf(result?.data);
    const groups = Array.isArray(record?.groups) ? (record.groups as unknown[]) : [];
    const counts: Record<string, number> = {};
    for (const value of groups) {
      const item = recordOf(value);
      if (item && typeof item.group === 'string' && typeof item.count === 'number') counts[item.group] = item.count;
    }
    return counts;
  }, [category, result]);

  if (showFull) {
    return (
      <View style={styles.fill}>
        <View style={styles.header}>
          <View style={styles.headerMain}>
            <Text style={styles.headerTitle}>Full Craft Anything panel</Text>
            <Text style={styles.tiny}>The upstream workbench stays available as an escape hatch for upstream-only tools such as game-file extraction, pins and attachments.</Text>
          </View>
          <View style={styles.headerActions}>
            <Button label='Native workbench' icon='ChevronLeft' compact onPress={() => setShowFull(false)} theme={theme} styles={styles} />
          </View>
        </View>
        <Surface workspaceId={workspaceId} theme={theme} platform={platform} />
      </View>
    );
  }

  const title = CATEGORIES.find((item) => item.id === category)?.label ?? 'Workbench';
  const activeId = String(recordOf(result?.data)?.active_target ?? '');

  const rail = (
    <View style={compact ? styles.wrap : { width: 176, gap: 4 }}>
      {CATEGORIES.map((item) => {
        const on = item.id === category;
        return (
          <Button
            key={item.id}
            label={item.label}
            icon={item.icon}
            compact
            selected={on}
            ghost={!on}
            onPress={() => setCategory(item.id)}
            theme={theme}
            styles={styles}
            style={compact ? undefined : { justifyContent: 'flex-start', borderColor: 'transparent' }}
          />
        );
      })}
    </View>
  );

  const detail = (
    <View style={[styles.col, { padding: 14 }]}>
      {compact ? (
        <View style={styles.rowBetween}>
          <Button label='Back to list' icon='ChevronLeft' compact onPress={() => setDetailOpen(false)} theme={theme} styles={styles} />
          <Text style={styles.tiny}>{title}</Text>
        </View>
      ) : null}
      {!selected ? (
        <EmptyState icon='MousePointerClick' title='Pick something from the list' body='Its details, evidence and structured JSON appear here.' theme={theme} styles={styles} />
      ) : category === 'jobs' ? (
        <RunDetail run={selected as CraftRun} theme={theme} styles={styles} />
      ) : (
        <View style={styles.col}>
          <View style={styles.rowBetween}>
            <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{rowTitle(category, selected)}</Text>
            <Badge label={category} tone={rowTone(category, selected)} theme={theme} styles={styles} />
          </View>
          {rowSubtitle(category, selected) ? <Text style={styles.muted}>{rowSubtitle(category, selected)}</Text> : null}
          {category === 'targets' && recordOf(selected)?.target_id && recordOf(selected)?.target_id !== activeId ? (
            <View style={styles.wrap}>
              <Button label={selecting ? 'Switching…' : 'Use this target'} icon='Check' compact disabled={selecting} onPress={() => void useTarget(String(recordOf(selected)?.target_id))} theme={theme} styles={styles} />
            </View>
          ) : null}
          {detailError ? <ErrorNotice message={detailError} theme={theme} styles={styles} /> : null}
          {detailLoading ? <Text style={styles.muted}>Loading full evidence…</Text> : null}
          {extraDetail ? (
            <View style={styles.col}>
              <Text style={styles.sectionLabel}>Full evidence</Text>
              {codeText(extraDetail) ? (
                <ScrollView horizontal style={styles.codeBlock}>
                  <Text style={styles.mono}>{String(codeText(extraDetail))}</Text>
                </ScrollView>
              ) : (
                <View style={styles.codeBlock}>
                  <Text style={styles.monoMuted}>{prettyJson(extraDetail)}</Text>
                </View>
              )}
            </View>
          ) : null}
          <Text style={styles.sectionLabel}>Record</Text>
          <View style={styles.codeBlock}>
            <Text style={styles.monoMuted}>{prettyJson(selected)}</Text>
          </View>
        </View>
      )}
    </View>
  );

  const list = (
    <View style={[styles.col, !compact && { width: 340, flexGrow: 0, flexBasis: 340, borderRightWidth: 1, borderColor: theme.colors.border }]}>
      <View style={{ padding: 12, gap: 8 }}>
        <View style={styles.rowBetween}>
          <View style={styles.row}>
            <Text style={styles.sectionLabel}>{title}</Text>
            <Badge label={String(rows.length)} tone='muted' theme={theme} styles={styles} />
          </View>
          <IconButton icon='RefreshCw' label='Reload view' onPress={() => void load()} disabled={loading} theme={theme} styles={styles} />
        </View>
        {category !== 'jobs' && category !== 'targets' && category !== 'log' ? (
          <Field value={filter} onChangeText={setFilter} placeholder='Filter…' theme={theme} styles={styles} />
        ) : null}
        {category === 'saved' ? (
          <View style={styles.wrap}>
            {SAVED_GROUPS.map((item) => (
              <Chip key={item} label={savedGroupTitle(item) + ' ' + String(savedCounts[item] ?? 0)} selected={group === item} onPress={() => setGroup(item)} theme={theme} styles={styles} />
            ))}
          </View>
        ) : null}
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 20, gap: 2 }}>
        {category === 'targets' ? (
          <Card styles={styles}>
            <Text style={styles.sectionLabel}>Open a target</Text>
            <Field value={openPath} onChangeText={setOpenPath} placeholder='https://example.com or a full local path' theme={theme} styles={styles} />
            <Text style={styles.tiny}>
              {mode === 'deep'
                ? 'Deep mode may open a local file, folder or app. Use it only for software you own or may examine.'
                : 'Clean room opens websites as a visitor. A local file, folder or app needs explicit Deep mode.'}
            </Text>
            {openError ? <ErrorNotice message={openError} theme={theme} styles={styles} /> : null}
            <Button label={openBusy ? 'Opening…' : 'Open target'} icon='FolderOpen' primary disabled={openBusy || !openPath.trim()} onPress={() => void openTarget()} theme={theme} styles={styles} />
          </Card>
        ) : null}
        {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
        {blockedCleanRoom ? (
          <Card styles={styles}>
            <EmptyState icon='Lock' title='Deep mode is off' body='Clean room does not look inside a target. Turn on Deep mode only for software you own or may examine.' theme={theme} styles={styles} />
            <Button label='Turn on Deep mode' icon='ShieldAlert' selected onPress={() => setMode('deep')} theme={theme} styles={styles} />
          </Card>
        ) : null}
        {!blockedCleanRoom && loading && !result ? <Text style={styles.muted}>Loading…</Text> : null}
        {!blockedCleanRoom && result && result.exists === false ? (
          <EmptyState icon='FolderOpen' title='Nothing studied yet' body='Open a target in Targets, or start a project from Home. Looking never creates a project folder.' theme={theme} styles={styles} />
        ) : null}
        {!blockedCleanRoom && result && result.exists !== false && rows.length === 0 && !error ? (
          <EmptyState icon='Search' title='Nothing found' body={filter.trim() ? 'No rows match this filter.' : category === 'jobs' ? 'No build jobs started from this panel yet.' : 'This view has no records yet.'} theme={theme} styles={styles} />
        ) : null}
        {!blockedCleanRoom && rows.map((row, index) => {
          const on = selected === row;
          const titleText = rowTitle(category, row);
          const subtitle = rowSubtitle(category, row);
          const badge = category === 'targets' && activeId && recordOf(row)?.target_id === activeId ? 'Active' : null;
          return (
            <PressableRow key={String(index)} onPress={() => void selectRow(row)} selected={on} theme={theme} styles={styles}>
              <View style={styles.col}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.body, { fontWeight: '600', flex: 1 }]} numberOfLines={1}>{category === 'log' ? String(recordOf(row)?.kind ?? titleText) : titleText}</Text>
                  {badge ? <Badge label={badge} tone='info' theme={theme} styles={styles} /> : null}
                  {category === 'jobs' || category === 'unknowns' ? <Badge label={String(category === 'jobs' ? recordOf(row)?.status ?? 'job' : recordOf(row)?.status ?? 'open')} tone={rowTone(category, row)} theme={theme} styles={styles} /> : null}
                </View>
                {subtitle ? <Text style={styles.tiny} numberOfLines={2}>{subtitle}</Text> : null}
              </View>
            </PressableRow>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <Text style={styles.headerTitle}>Inspection workbench</Text>
          <Text style={styles.tiny}>{mode === 'deep' ? 'Deep mode · reads the original' : 'Clean room · observes from outside'}</Text>
        </View>
        <View style={styles.headerActions}>
          <Button label='Home' icon='ChevronLeft' compact ghost onPress={onBack} theme={theme} styles={styles} />
          <Segmented
            options={[
              { value: 'clean-room', label: 'Clean room', icon: 'Shield' },
              { value: 'deep', label: 'Deep', icon: 'ShieldAlert' },
            ]}
            value={mode}
            onChange={setMode}
            theme={theme}
            styles={styles}
          />
          <Button label='Full panel' icon='PanelRight' compact onPress={() => setShowFull(true)} theme={theme} styles={styles} />
        </View>
      </View>
      {compact ? (
        <View style={styles.fill}>
          {detailOpen && selected ? (
            <ScrollView style={styles.fill} contentContainerStyle={{ paddingBottom: 24 }}>{detail}</ScrollView>
          ) : (
            <View style={styles.fill}>
              <ScrollView horizontal style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }} contentContainerStyle={{ padding: 10 }}>
                {rail}
              </ScrollView>
              {list}
            </View>
          )}
        </View>
      ) : (
        <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
          <View style={{ width: 176, borderRightWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
            <ScrollView contentContainerStyle={{ padding: 10, gap: 4 }}>{rail}</ScrollView>
          </View>
          {list}
          <View style={styles.pane}>{detail}</View>
        </View>
      )}
    </View>
  );
}

function PressableRow({
  children,
  onPress,
  selected,
  theme,
  styles,
}: {
  children: ReactNode;
  onPress: () => void;
  selected: boolean;
  theme: PluginTheme;
  styles: CraftStyles;
}) {
  return (
    <Pressable
      accessibilityRole='button'
      onPress={onPress}
      style={({ pressed }) => [styles.listItem, selected && styles.listItemSelected, pressed && { opacity: 0.8 }]}
    >
      {children}
    </Pressable>
  );
}

function RunDetail({ run, theme, styles }: { run: CraftRun; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <View style={styles.col}>
      <View style={styles.rowBetween}>
        <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{run.request}</Text>
        <Badge label={run.status} tone={runTone(run.status)} theme={theme} styles={styles} />
      </View>
      <Text style={styles.muted}>{run.kind} · {run.mode === 'deep' ? 'Deep mode' : 'Clean room'} · {run.target}</Text>
      {run.projectFolder ? <Text style={styles.tiny}>{run.projectFolder}</Text> : null}
      {run.error ? <ErrorNotice message={run.error} theme={theme} styles={styles} /> : null}
      <Text style={styles.sectionLabel}>Build log</Text>
      <View style={styles.codeBlock}>
        {(run.log.length ? run.log : ['No output yet.']).map((line, index) => (
          <Text key={String(index)} style={styles.monoMuted}>{line}</Text>
        ))}
      </View>
    </View>
  );
}
