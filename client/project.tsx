import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { Icon, ScrollView } from '@amble/plugin/client/ui';
import {
  craftAnswerQuestion,
  craftProject,
  craftProjects,
  craftStopMake,
  type CraftRun,
} from '../shared/actions';
import {
  feedEntries,
  lastStageStep,
  pendingApprovals,
  projectQuestions,
  stageStates,
  statusTone,
  summarizeProject,
  targetLabel,
  type FeedEntry,
  type ProjectQuestion,
  type StageView,
} from '../shared/workbench';
import { Surface } from './upstream-panel';
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, IconButton, InfoNotice, toneColors, type CraftStyles } from './ui';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ProjectScreen({
  workspaceId,
  projectKey,
  pendingRun,
  theme,
  styles,
  compact,
  platform,
  onBack,
  onOpenMake,
  onOpenWorkbench,
}: {
  workspaceId: string;
  projectKey: string | null;
  pendingRun?: CraftRun | null;
  theme: PluginTheme;
  styles: CraftStyles;
  compact: boolean;
  platform: 'ios' | 'android' | 'web';
  onBack: () => void;
  onOpenMake: () => void;
  onOpenWorkbench: () => void;
}) {
  const readProject = useRpc(craftProject);
  const readProjects = useRpc(craftProjects);
  const answer = useRpc(craftAnswerQuestion);
  const stopRun = useRpc(craftStopMake);
  const [key, setKey] = useState<string | null>(projectKey);
  const [data, setData] = useState<unknown>(null);
  const [exists, setExists] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<CraftRun[]>(pendingRun ? [pendingRun] : []);
  const [busyQuestion, setBusyQuestion] = useState<string | null>(null);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, string>>({});
  const [showFull, setShowFull] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const currentRun = useMemo(() => {
    if (pendingRun) {
      const found = runs.find((run) => run.id === pendingRun.id);
      return found ?? pendingRun;
    }
    return runs.find((run) => run.status === 'running' || run.status === 'starting') ?? runs[0] ?? null;
  }, [pendingRun, runs]);

  const loadRuns = useCallback(async () => {
    try {
      const result = await readProjects({ workspaceId });
      setRuns(result.runs);
      if (!key && result.runs.length > 0) {
        const run = pendingRun ? result.runs.find((item) => item.id === pendingRun.id) ?? result.runs[0] : result.runs[0];
        if (run?.projectFolder) {
          const project = (Array.isArray((result.data as Record<string, unknown> | null)?.projects)
            ? ((result.data as Record<string, unknown>).projects as Array<Record<string, unknown>>)
            : []
          ).find((item) => item.folder === run.projectFolder);
          if (project && typeof project.key === 'string' && project.key) setKey(project.key);
        }
      }
    } catch {
      // keep the last state while polling
    }
  }, [readProjects, workspaceId, key, pendingRun]);

  const loadProject = useCallback(async () => {
    if (!key) return;
    try {
      const result = await readProject({ workspaceId, project: key });
      setExists(result.exists);
      setData(result.data);
      setError(null);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setRefreshing(false);
    }
  }, [readProject, workspaceId, key]);

  useEffect(() => {
    void loadRuns();
    const timer = setInterval(() => void loadRuns(), 2000);
    return () => clearInterval(timer);
  }, [loadRuns]);

  useEffect(() => {
    void loadProject();
    const timer = setInterval(() => void loadProject(), 2500);
    return () => clearInterval(timer);
  }, [loadProject]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadRuns();
    void loadProject();
  }, [loadRuns, loadProject]);

  const sendAnswer = async (question: ProjectQuestion, choice?: string) => {
    if (!key || busyQuestion) return;
    const typed = (typing[question.id] || '').trim();
    if (choice === undefined && !typed) return;
    setBusyQuestion(question.id);
    setAnswerError(null);
    try {
      await answer({
        workspaceId,
        project: key,
        id: question.id,
        choice,
        text: choice === undefined ? typed : undefined,
      });
      setTyping((current) => ({ ...current, [question.id]: '' }));
      await loadProject();
    } catch (failure) {
      setAnswerError(errorText(failure));
    } finally {
      setBusyQuestion(null);
    }
  };

  const stopCurrent = async () => {
    if (!currentRun) return;
    try {
      await stopRun({ workspaceId, runId: currentRun.id });
      await loadRuns();
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  if (showFull) {
    return (
      <View style={styles.fill}>
        <View style={styles.header}>
          <View style={styles.headerMain}>
            <Text style={styles.headerTitle}>Full Craft Anything panel</Text>
            <Text style={styles.tiny}>The upstream workbench remains available as an escape hatch for screens not yet native.</Text>
          </View>
          <View style={styles.headerActions}>
            <Button label='Native view' icon='ChevronLeft' compact onPress={() => setShowFull(false)} theme={theme} styles={styles} />
          </View>
        </View>
        <Surface workspaceId={workspaceId} theme={theme} platform={platform} />
      </View>
    );
  }

  if (!key) {
    const run = currentRun;
    return (
      <View style={styles.fill}>
        <View style={styles.header}>
          <View style={styles.headerMain}>
            <Text style={styles.headerTitle}>Starting your project</Text>
            <Text style={styles.tiny}>Your Amble agent is getting ready.</Text>
          </View>
          <View style={styles.headerActions}>
            <Button label='Home' icon='ChevronLeft' compact ghost onPress={onBack} theme={theme} styles={styles} />
          </View>
        </View>
        <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
          <Card styles={styles}>
            {run ? (
              <>
                <View style={styles.rowBetween}>
                  <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{run.request}</Text>
                  <Badge label={run.status} tone={run.status === 'failed' ? 'danger' : run.status === 'done' ? 'success' : 'info'} theme={theme} styles={styles} />
                </View>
                <Text style={styles.tiny}>{run.kind} · {run.mode === 'deep' ? 'Deep mode' : 'Clean room'} · {run.target}</Text>
                {run.error ? <ErrorNotice message={run.error} theme={theme} styles={styles} /> : null}
                <View style={styles.codeBlock}>
                  {(run.log.length ? run.log.slice(-12) : ['Starting…']).map((line, index) => (
                    <Text key={String(index)} style={styles.monoMuted} numberOfLines={2}>{line}</Text>
                  ))}
                </View>
                {run.status === 'running' || run.status === 'starting' ? (
                  <Button label='Stop build' onPress={() => void stopCurrent()} theme={theme} styles={styles} />
                ) : (
                  <View style={styles.wrap}>
                    <Button label='Try again' icon='Sparkles' primary onPress={onOpenMake} theme={theme} styles={styles} />
                    <Button label='Back to Home' onPress={onBack} theme={theme} styles={styles} />
                  </View>
                )}
              </>
            ) : (
              <EmptyState icon='Hammer' title='No project yet' body='Start something from Make, or pick a project on Home.' theme={theme} styles={styles} />
            )}
          </Card>
        </ScrollView>
      </View>
    );
  }

  const summary = summarizeProject(data, key);
  const stages = stageStates(summary?.status, lastStageStep(data));
  const questions = projectQuestions(data);
  const approvals = pendingApprovals(data);
  const feed = feedEntries(data);
  const waitingPermission = feed.some((entry) => entry.kind === 'agent' && entry.text.includes('Waiting for your permission'));
  const raw = (data && typeof data === 'object' ? (data as Record<string, unknown>) : null);
  const lastReply = typeof raw?.last_reply === 'string' ? raw.last_reply : '';

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <View style={styles.row}>
            <Text style={styles.headerTitle} numberOfLines={1}>{summary?.name ?? 'Project'}</Text>
            {summary ? <Badge label={summary.statusLabel} tone={statusTone(summary.status)} theme={theme} styles={styles} /> : null}
          </View>
          <Text style={styles.tiny} numberOfLines={1}>{summary?.request ?? ''}</Text>
        </View>
        <View style={styles.headerActions}>
          <Button label='Home' icon='ChevronLeft' compact ghost onPress={onBack} theme={theme} styles={styles} />
          <Button label='Full panel' icon='PanelRight' compact onPress={() => setShowFull(true)} theme={theme} styles={styles} />
          <IconButton icon='RefreshCw' label='Refresh project' onPress={refresh} disabled={refreshing} theme={theme} styles={styles} />
        </View>
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
        {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
        {exists === false ? (
          <Card styles={styles}>
            <EmptyState icon='FolderOpen' title='Project not found' body='This project folder is not in craft-anything in this workspace.' theme={theme} styles={styles} />
            <Button label='Back to Home' onPress={onBack} theme={theme} styles={styles} />
          </Card>
        ) : null}
        {exists !== false && !summary ? <Text style={styles.muted}>Loading project…</Text> : null}
        {summary ? (
          <View style={compact ? styles.col : styles.rowTop}>
            <View style={[styles.col, !compact && { width: 360, flexGrow: 0, flexBasis: 360 }]}>
              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Progress</Text>
                <StageRow stages={stages} theme={theme} styles={styles} />
                {summary.note ? <Text style={styles.muted}>{summary.note}</Text> : null}
                {summary.status === 'needs_you' || questions.length > 0 ? (
                  <InfoNotice theme={theme} styles={styles}>
                    <Text style={[styles.body, { fontWeight: '700', color: theme.colors.statusWarning }]}>Needs you</Text>
                    <Text style={styles.muted}>The builder is waiting for an answer. You can reply below.</Text>
                  </InfoNotice>
                ) : null}
                {waitingPermission ? (
                  <InfoNotice theme={theme} styles={styles}>
                    <Text style={[styles.body, { fontWeight: '700' }]}>Waiting for your permission</Text>
                    <Text style={styles.muted}>Your Craft Anything agent asked for permission. Answer it in that agent chat in Amble; the build continues when you do.</Text>
                    <Button label='Open Workbench' icon='Wrench' compact onPress={onOpenWorkbench} theme={theme} styles={styles} />
                  </InfoNotice>
                ) : null}
              </Card>

              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Details</Text>
                <DetailRow label='Target' value={targetLabel(summary.target)} theme={theme} styles={styles} />
                {summary.stack ? <DetailRow label='Stack' value={summary.stack} theme={theme} styles={styles} /> : null}
                {summary.similarity !== null ? <DetailRow label='Alike' value={Math.round(summary.similarity) + '%'} theme={theme} styles={styles} /> : null}
                {summary.checkNote ? <DetailRow label='Latest check' value={summary.checkNote} theme={theme} styles={styles} /> : null}
                {lastReply ? <DetailRow label='Latest reply' value={lastReply} theme={theme} styles={styles} /> : null}
                <View style={styles.wrap}>
                  <Button label='Start another' icon='Sparkles' onPress={onOpenMake} theme={theme} styles={styles} />
                  {currentRun && (currentRun.status === 'running' || currentRun.status === 'starting') ? (
                    <Button label='Stop build' onPress={() => void stopCurrent()} theme={theme} styles={styles} />
                  ) : null}
                </View>
              </Card>

              {currentRun && currentRun.log.length > 0 ? (
                <Card styles={styles}>
                  <Text style={styles.sectionLabel}>Build console</Text>
                  <View style={styles.codeBlock}>
                    {currentRun.log.slice(-14).map((line, index) => (
                      <Text key={String(index)} style={styles.monoMuted} numberOfLines={2}>{line}</Text>
                    ))}
                  </View>
                </Card>
              ) : null}
            </View>

            <View style={styles.col}>
              {answerError ? <ErrorNotice message={answerError} theme={theme} styles={styles} /> : null}
              {questions.map((question) => (
                <QuestionCard
                  key={question.id}
                  question={question}
                  theme={theme}
                  styles={styles}
                  busy={busyQuestion === question.id}
                  typed={typing[question.id] || ''}
                  onTyped={(value) => setTyping((current) => ({ ...current, [question.id]: value }))}
                  onChoose={(choice) => void sendAnswer(question, choice)}
                  onSendText={() => void sendAnswer(question)}
                  onOpenFull={() => setShowFull(true)}
                />
              ))}

              <Card styles={styles}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionLabel}>Activity</Text>
                  <Text style={styles.tiny}>{feed.length} updates</Text>
                </View>
                {feed.length === 0 ? (
                  <EmptyState icon='MessageSquare' title='No activity yet' body='The builder shows its plan, work and checks here as it goes.' theme={theme} styles={styles} />
                ) : (
                  <View style={styles.gap12}>
                    {feed.map((entry, index) => (
                      <FeedRow key={String(index)} entry={entry} theme={theme} styles={styles} />
                    ))}
                  </View>
                )}
              </Card>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function StageRow({ stages, theme, styles }: { stages: StageView[]; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <View style={styles.wrap}>
      {stages.map((stage, index) => {
        const done = stage.state === 'done';
        const active = stage.state === 'active';
        const paused = stage.state === 'paused';
        return (
          <View key={stage.id} style={styles.row}>
            <View style={[styles.stageDot, done ? styles.stageDotDone : active ? styles.stageDotActive : paused ? styles.stageDotPaused : styles.stageDotPending]}>
              {done ? <Icon name='Check' size={13} color={theme.colors.accentForeground} /> : null}
              {active ? <Text style={[styles.stageDotText, styles.stageDotTextOn]}>{String(index + 1)}</Text> : null}
              {paused ? <Icon name='TriangleAlert' size={12} color={theme.colors.accentForeground} /> : null}
              {stage.state === 'pending' ? <Text style={[styles.stageDotText, styles.stageDotTextPending]}>{String(index + 1)}</Text> : null}
            </View>
            <Text style={[styles.body, { fontWeight: done || active || paused ? '700' : '500', color: done || active || paused ? theme.colors.foreground : theme.colors.foregroundMuted }]}>{stage.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

function DetailRow({ label, value, theme, styles }: { label: string; value: string; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <View style={styles.col}>
      <Text style={styles.tiny}>{label}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
  );
}

function QuestionCard({
  question,
  theme,
  styles,
  busy,
  typed,
  onTyped,
  onChoose,
  onSendText,
  onOpenFull,
}: {
  question: ProjectQuestion;
  theme: PluginTheme;
  styles: CraftStyles;
  busy: boolean;
  typed: string;
  onTyped: (value: string) => void;
  onChoose: (choice: string) => void;
  onSendText: () => void;
  onOpenFull: () => void;
}) {
  if (question.kind === 'approval') {
    return (
      <Card styles={styles} selected>
        <View style={styles.row}>
          <Icon name='ShieldAlert' size={18} color={theme.colors.statusWarning} />
          <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{question.title}</Text>
          <Badge label='Approval' tone='warning' theme={theme} styles={styles} />
        </View>
        {question.detail ? <Text style={styles.muted}>{question.detail}</Text> : null}
        <Text style={styles.tiny}>Open the full Craft Anything panel to review and answer an approval request.</Text>
        <Button label='Open full panel' compact onPress={onOpenFull} theme={theme} styles={styles} />
      </Card>
    );
  }
  const canType = question.allowText || question.choices.length === 0;
  return (
    <Card styles={styles} selected>
      <View style={styles.row}>
        <Icon name='CircleHelp' size={18} color={theme.colors.statusWarning} />
        <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{question.title}</Text>
        <Badge label='Question' tone='warning' theme={theme} styles={styles} />
      </View>
      {question.detail ? <Text style={styles.muted}>{question.detail}</Text> : null}
      {question.choices.length > 0 ? (
        <View style={styles.wrap}>
          {question.choices.map((choice) => (
            <Button key={choice} label={choice} compact disabled={busy} onPress={() => onChoose(choice)} theme={theme} styles={styles} />
          ))}
        </View>
      ) : null}
      {canType ? (
        <View style={styles.row}>
          <Field value={typed} onChangeText={onTyped} placeholder='Type your answer' theme={theme} styles={styles} style={{ flex: 1 }} />
          <Button label='Send' primary compact disabled={busy || !typed.trim()} onPress={onSendText} theme={theme} styles={styles} />
        </View>
      ) : null}
    </Card>
  );
}

function FeedRow({ entry, theme, styles }: { entry: FeedEntry; theme: PluginTheme; styles: CraftStyles }) {
  if (!entry.title && !entry.text) return null;
  const colors = toneColors(theme, entry.tone);
  if (entry.kind === 'user') {
    return (
      <View style={[styles.cardSoft, { backgroundColor: withAlpha(theme.colors.accent, 0.1), borderLeftWidth: 3, borderLeftColor: theme.colors.accent }]}>
        <Text style={styles.tiny}>You</Text>
        <Text style={styles.body}>{entry.text}</Text>
      </View>
    );
  }
  if (entry.kind === 'step' || entry.kind === 'check' || entry.kind === 'error' || entry.kind === 'ask') {
    return (
      <View style={[styles.cardSoft, { borderLeftWidth: 3, borderLeftColor: colors.fg }]}>
        <Text style={[styles.tiny, { color: colors.fg, fontWeight: '700' }]}>{entry.title}</Text>
        {entry.text ? <Text style={styles.body}>{entry.text}</Text> : null}
      </View>
    );
  }
  return (
    <View style={styles.col}>
      {entry.title && entry.kind !== 'agent' ? <Text style={styles.tiny}>{entry.title}</Text> : null}
      {entry.text ? <Text style={entry.kind === 'plan' ? styles.mono : styles.body}>{entry.text}</Text> : null}
    </View>
  );
}

function withAlpha(color: string, alpha: number): string {
  const cleaned = color.replace('#', '');
  if (cleaned.length !== 6) return color;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
}
