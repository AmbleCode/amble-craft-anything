import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { Icon, ScrollView } from '@amble/plugin/client/ui';
import {
  craftAddNote,
  craftAddReferences,
  craftAnswerQuestion,
  craftApprovals,
  craftBuildBudget,
  craftCommandLimit,
  craftContinueProject,
  craftManageProject,
  craftPlay,
  craftPreview,
  craftProject,
  craftProjectAssets,
  craftProjectFacts,
  craftProjects,
  craftQuestions,
  craftStopMake,
  type CraftMode,
  type CraftRun,
  type ProjectFacts,
} from '../shared/actions';
import {
  APPROVAL_AUTO_NOTE,
  APPROVAL_CHOICES,
  agentPermissionWaiting,
  asRecord,
  approvalCardModel,
  approvalChoiceFor,
  approvalModeFromChoice,
  approvalsStateFrom,
  feedEntries,
  lastStageStep,
  projectCanContinue,
  projectCanFinish,
  projectInterrupted,
  projectQuestions,
  questionsSettingFrom,
  runActive,
  stageStates,
  statusTone,
  summarizeProject,
  targetLabel,
  type ApprovalAction,
  type ApprovalKindRow,
  type ApprovalsState,
  type FeedEntry,
  type ProjectQuestion,
  type StageView,
} from '../shared/workbench';
import { PicturePicker, type PictureDraft } from './pictures';
import { PinsPanel } from './pins';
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
  InfoNotice,
  Segmented,
  toneColors,
  type CraftStyles,
} from './ui';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const DONE_LABEL = 'It' + String.fromCharCode(39) + 's done';
const SPENDING_CHOICES = [5, 10, 25, 50, 100];
const COMMAND_CHOICES = [10, 20, 30, 60, 120, 240, 480];

function picturePayload(list: PictureDraft[]) {
  return list.map((picture) =>
    picture.path ? { name: picture.name, path: picture.path } : { name: picture.name, data: picture.data ?? '' },
  );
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
  onOpenAgent,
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
  onOpenAgent?: (agentId: string) => void;
}) {
  const readProject = useRpc(craftProject);
  const readProjects = useRpc(craftProjects);
  const answer = useRpc(craftAnswerQuestion);
  const readApprovals = useRpc(craftApprovals);
  const readQuestions = useRpc(craftQuestions);
  const continueProject = useRpc(craftContinueProject);
  const manageProject = useRpc(craftManageProject);
  const stopRun = useRpc(craftStopMake);
  const readFacts = useRpc(craftProjectFacts);
  const previewWebsite = useRpc(craftPreview);
  const playBuild = useRpc(craftPlay);
  const addReferences = useRpc(craftAddReferences);
  const addNote = useRpc(craftAddNote);
  const readBudget = useRpc(craftBuildBudget);
  const setCommandLimitRpc = useRpc(craftCommandLimit);
  const readProjectAssets = useRpc(craftProjectAssets);
  const [key, setKey] = useState<string | null>(projectKey);
  const [data, setData] = useState<unknown>(null);
  const [exists, setExists] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<CraftRun[]>(pendingRun ? [pendingRun] : []);
  const [focusedRunId, setFocusedRunId] = useState<string | null>(pendingRun?.id ?? null);
  const [busyQuestion, setBusyQuestion] = useState<string | null>(null);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<ApprovalsState>({ autoMode: false, rows: [] });
  const [approvalsError, setApprovalsError] = useState<string | null>(null);
  const [approvalsBusy, setApprovalsBusy] = useState<string | null>(null);
  const [showApprovals, setShowApprovals] = useState(false);
  const [questionsMode, setQuestionsMode] = useState<'ask' | 'decide'>('ask');
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [questionsBusy, setQuestionsBusy] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [promptMode, setPromptMode] = useState<CraftMode>('clean-room');
  const [continueBusy, setContinueBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [facts, setFacts] = useState<ProjectFacts | null>(null);
  const [showReferencePicker, setShowReferencePicker] = useState(false);
  const [referencePictures, setReferencePictures] = useState<PictureDraft[]>([]);
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [messagePictures, setMessagePictures] = useState<PictureDraft[]>([]);
  const [noteText, setNoteText] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [playBusy, setPlayBusy] = useState(false);
  const [budget, setBudget] = useState<Record<string, unknown> | null>(null);
  const [commandLimit, setCommandLimit] = useState<Record<string, unknown> | null>(null);
  const [assetSettings, setAssetSettings] = useState<{ generate_assets: boolean; budget_usd: number; spent_usd: number } | null>(null);
  const [limitsBusy, setLimitsBusy] = useState<string | null>(null);

  const currentRun = useMemo(() => {
    if (focusedRunId) {
      const focused = runs.find((run) => run.id === focusedRunId);
      if (focused) return focused;
    }
    if (pendingRun) {
      const found = runs.find((run) => run.id === pendingRun.id);
      return found ?? pendingRun;
    }
    return runs.find((run) => runActive(run)) ?? runs[0] ?? null;
  }, [focusedRunId, runs, pendingRun]);

  const loadRuns = useCallback(async () => {
    try {
      const result = await readProjects({ workspaceId });
      setRuns(result.runs);
      if (!key && result.runs.length > 0) {
        const run = pendingRun ? result.runs.find((item) => item.id === pendingRun.id) ?? result.runs[0] : result.runs[0];
        if (run?.projectFolder) {
          const rawProjects = result.data && typeof result.data === 'object'
            ? ((result.data as Record<string, unknown>).projects as Array<Record<string, unknown>> | undefined) ?? []
            : [];
          const project = rawProjects.find((item) => item.folder === run.projectFolder);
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

  const loadSettings = useCallback(async () => {
    if (!key) return;
    try {
      const result = await readApprovals({ workspaceId, project: key });
      setApprovals(approvalsStateFrom(result.result));
      setApprovalsError(null);
    } catch (failure) {
      setApprovalsError(errorText(failure));
    }
    try {
      const result = await readQuestions({ workspaceId, project: key });
      setQuestionsMode(questionsSettingFrom(result.result).mode);
      setQuestionsError(null);
    } catch (failure) {
      setQuestionsError(errorText(failure));
    }
  }, [readApprovals, readQuestions, workspaceId, key]);

  const loadFacts = useCallback(async () => {
    if (!key) return;
    try {
      setFacts(await readFacts({ workspaceId, project: key }));
    } catch {
      // keep the last facts while polling
    }
  }, [readFacts, workspaceId, key]);

  const loadLimits = useCallback(async () => {
    if (!key) return;
    try {
      const [b, c, a] = await Promise.all([
        readBudget({ workspaceId, project: key }),
        setCommandLimitRpc({ workspaceId, project: key }),
        readProjectAssets({ workspaceId, project: key }),
      ]);
      setBudget(asRecord(b.result));
      setCommandLimit(asRecord(c.result));
      const assets = asRecord(a.result);
      if (assets) {
        setAssetSettings({
          generate_assets: assets.generate_assets === true,
          budget_usd: typeof assets.budget_usd === 'number' ? assets.budget_usd : 0,
          spent_usd: typeof assets.spent_usd === 'number' ? assets.spent_usd : 0,
        });
      }
    } catch {
      // keep the last limits
    }
  }, [readBudget, setCommandLimitRpc, readProjectAssets, workspaceId, key]);

  useEffect(() => {
    void loadRuns();
    const timer = setInterval(() => void loadRuns(), 2000);
    return () => clearInterval(timer);
  }, [loadRuns]);

  useEffect(() => {
    void loadProject();
    void loadFacts();
    const timer = setInterval(() => {
      void loadProject();
      void loadFacts();
    }, 2500);
    return () => clearInterval(timer);
  }, [loadProject, loadFacts]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    void loadLimits();
  }, [loadLimits]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadRuns();
    void loadProject();
    void loadSettings();
    void loadFacts();
    void loadLimits();
  }, [loadRuns, loadProject, loadSettings, loadFacts, loadLimits]);

  const sendAnswer = async (
    question: ProjectQuestion,
    payload: { choice?: string; text?: string; allow?: boolean; always?: boolean },
  ) => {
    if (!key || busyQuestion) return;
    if (payload.allow === undefined && payload.choice === undefined && !(payload.text || '').trim()) return;
    setBusyQuestion(question.id);
    setAnswerError(null);
    try {
      await answer({
        workspaceId,
        project: key,
        id: question.id,
        choice: payload.choice,
        text: payload.text,
        allow: payload.allow,
        always: payload.always,
      });
      setTyping((current) => ({ ...current, [question.id]: '' }));
      await loadProject();
    } catch (failure) {
      setAnswerError(errorText(failure));
    } finally {
      setBusyQuestion(null);
    }
  };

  const setRunResponse = (run: CraftRun) => {
    setFocusedRunId(run.id);
    setRuns((current) => [run, ...current.filter((item) => item.id !== run.id)]);
  };

  const sendFollowUp = async () => {
    if (!key || !prompt.trim() || continueBusy) return;
    setContinueBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const pictures = picturePayload(messagePictures);
      const result = await continueProject({
        workspaceId,
        project: key,
        request: prompt.trim(),
        resume: false,
        mode: promptMode,
        ...(pictures.length > 0 ? { pictures } : {}),
      });
      setPrompt('');
      setMessagePictures([]);
      setRunResponse(result.run);
      await loadRuns();
      await loadProject();
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setContinueBusy(false);
    }
  };

  const resumeProject = async () => {
    if (!key || continueBusy) return;
    setContinueBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await continueProject({ workspaceId, project: key, resume: true, mode: promptMode });
      setRunResponse(result.run);
      await loadRuns();
      await loadProject();
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setContinueBusy(false);
    }
  };

  const stopCurrent = async () => {
    if (!currentRun) return;
    try {
      await stopRun({ workspaceId, runId: currentRun.id });
      setActionNotice('Paused. Continue picks up where it stopped.');
      await loadRuns();
    } catch (failure) {
      setActionError(errorText(failure));
    }
  };

  const addReferencePictures = async (list: PictureDraft[]) => {
    if (!key || list.length === 0 || referenceBusy) return;
    setReferenceBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await addReferences({ workspaceId, project: key, pictures: picturePayload(list) });
      const data = asRecord(result.result);
      const added = typeof data?.added === 'number' ? data.added : list.length;
      setActionNotice('Added ' + String(added) + (added === 1 ? ' picture' : ' pictures') + ' of the original for the builder to match.');
      setReferencePictures([]);
      setShowReferencePicker(false);
      await loadFacts();
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setReferenceBusy(false);
    }
  };

  const sendNote = async () => {
    if (!key || !noteText.trim() || noteBusy) return;
    setNoteBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const pictures = picturePayload(messagePictures);
      await addNote({
        workspaceId,
        project: key,
        text: noteText.trim(),
        ...(pictures.length > 0 ? { pictures } : {}),
      });
      setNoteText('');
      setMessagePictures([]);
      setActionNotice('Note queued. The builder gets it at its next step, and you can keep working.');
      await loadProject();
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setNoteBusy(false);
    }
  };

  const openPreview = async () => {
    if (!key || previewBusy) return;
    setPreviewBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await previewWebsite({ workspaceId, project: key });
      await Linking.openURL(result.url);
      setActionNotice('Preview served from your built website at ' + result.url);
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setPreviewBusy(false);
    }
  };

  const openPlay = async () => {
    if (!key || playBusy) return;
    setPlayBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await playBuild({ workspaceId, project: key });
      const data = asRecord(result.result);
      if (data?.already_running === true) setActionNotice('It is already running.');
      else if (typeof data?.started === 'string') setActionNotice('Started ' + data.started);
      else setActionNotice('Started the finished project.');
      await loadFacts();
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setPlayBusy(false);
    }
  };

  const changeBudget = async (usd: number | null) => {
    if (!key || limitsBusy) return;
    setLimitsBusy('budget');
    setActionError(null);
    try {
      const result = await readBudget(
        usd === null
          ? { workspaceId, project: key, noLimit: true }
          : { workspaceId, project: key, budgetUsd: usd },
      );
      setBudget(asRecord(result.result));
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setLimitsBusy(null);
    }
  };

  const changeCommandLimit = async (choice: number | 'settings') => {
    if (!key || limitsBusy) return;
    setLimitsBusy('command');
    setActionError(null);
    try {
      const result = await setCommandLimitRpc(
        choice === 'settings'
          ? { workspaceId, project: key, fromSettings: true }
          : { workspaceId, project: key, minutes: choice },
      );
      setCommandLimit(asRecord(result.result));
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setLimitsBusy(null);
    }
  };

  const changeAssets = async (next: { allow?: boolean; budgetUsd?: number }) => {
    if (!key || limitsBusy) return;
    setLimitsBusy('assets');
    setActionError(null);
    try {
      const result = await readProjectAssets({
        workspaceId,
        project: key,
        ...(next.allow !== undefined ? { allow: next.allow } : {}),
        ...(next.budgetUsd !== undefined ? { budgetUsd: next.budgetUsd } : {}),
      });
      const assets = asRecord(result.result);
      if (assets) {
        setAssetSettings({
          generate_assets: assets.generate_assets === true,
          budget_usd: typeof assets.budget_usd === 'number' ? assets.budget_usd : 0,
          spent_usd: typeof assets.spent_usd === 'number' ? assets.spent_usd : 0,
        });
      }
    } catch (failure) {
      setActionError(errorText(failure));
    } finally {
      setLimitsBusy(null);
    }
  };

  const changeApproval = async (row: ApprovalKindRow, choice: string) => {
    if (!key || approvalsBusy) return;
    setApprovalsBusy(row.kind);
    setApprovalsError(null);
    try {
      const result = await readApprovals({
        workspaceId,
        project: key,
        kind: row.kind as never,
        mode: approvalModeFromChoice(choice) as never,
      });
      setApprovals(approvalsStateFrom(result.result));
    } catch (failure) {
      setApprovalsError(errorText(failure));
    } finally {
      setApprovalsBusy(null);
    }
  };

  const changeQuestions = async (mode: 'ask' | 'decide') => {
    if (!key || questionsBusy) return;
    setQuestionsBusy(true);
    setQuestionsError(null);
    try {
      const result = await readQuestions({ workspaceId, project: key, mode });
      setQuestionsMode(questionsSettingFrom(result.result).mode);
    } catch (failure) {
      setQuestionsError(errorText(failure));
    } finally {
      setQuestionsBusy(false);
    }
  };

  const runManage = async (
    action: 'rename' | 'duplicate' | 'delete' | 'finish' | 'open-folder',
    extra?: { name?: string; confirm?: boolean },
  ) => {
    if (!key) return;
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await manageProject({ workspaceId, project: key, action, ...extra });
      if (action === 'delete') {
        onBack();
        return;
      }
      if (action === 'rename') {
        setRenameOpen(false);
        await loadProject();
        await loadRuns();
        return;
      }
      if (action === 'duplicate') {
        const raw = result.result && typeof result.result === 'object' ? (result.result as Record<string, unknown>) : null;
        const name = raw && typeof raw.name === 'string' ? raw.name : 'copy';
        setActionNotice('Made a copy: ' + name + '. It is listed on Home.');
        return;
      }
      if (action === 'finish') {
        setActionNotice('Ready: you called it done. Everything so far is kept; a new message carries on from here.');
        await loadProject();
        return;
      }
      setActionNotice('Opened the project folder.');
    } catch (failure) {
      setActionError(errorText(failure));
    }
  };

  if (showFull) {
    return (
      <View style={styles.fill}>
        <View style={styles.header}>
          <View style={styles.headerMain}>
            <Text style={styles.headerTitle}>Full Craft Anything panel</Text>
            <Text style={styles.tiny}>Debug escape hatch: every ordinary study, build, check, workbench, pin and picture flow is native.</Text>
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
                {runActive(run) ? (
                  <Button label='Pause build' onPress={() => void stopCurrent()} theme={theme} styles={styles} />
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
  const approvalsPending = questions.filter((question) => question.kind === 'approval');
  const plainQuestions = questions.filter((question) => question.kind !== 'approval');
  const feed = feedEntries(data);
  const visibleFeed = feed.filter((entry) => !(entry.kind === 'ask' && entry.tone !== 'success'));
  const active = runActive(currentRun);
  const statusValue = summary?.status ?? 'new';
  const interrupted = projectInterrupted(statusValue, active);
  const canContinue = projectCanContinue(statusValue, active);
  const canFinish = projectCanFinish(statusValue, active);
  const permissionWhat = agentPermissionWaiting(data, currentRun?.log ?? []);
  const raw = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const lastReply = typeof raw?.last_reply === 'string' ? raw.last_reply : '';
  const deleteWording = 'Its folder is deleted with everything in it: what was built, the checks and the conversation. If Craft Anything was editing your own files in place, those files stay.';
  const budgetUsd = budget && typeof budget.budget_usd === 'number' ? budget.budget_usd : null;
  const billedUsd = budget && typeof budget.api_billed_usd === 'number' ? budget.api_billed_usd : null;
  const usageUnreadable = budget?.usage_unreadable === true;
  const ownCommandMinutes = commandLimit && typeof commandLimit.minutes === 'number' ? commandLimit.minutes : null;
  const settingsCommandMinutes = commandLimit && typeof commandLimit.settings_minutes === 'number' ? commandLimit.settings_minutes : null;
  const effectCommandMinutes = commandLimit && typeof commandLimit.in_effect_minutes === 'number' ? commandLimit.in_effect_minutes : null;
  const stackText = (summary?.stack ?? '').toLowerCase();
  const gameProject = ['godot', 'unity', 'unreal', 'macroquad', 'rust'].some((word) => stackText.includes(word));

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
        {actionNotice ? (
          <InfoNotice theme={theme} styles={styles}>
            <Text style={styles.body}>{actionNotice}</Text>
          </InfoNotice>
        ) : null}
        {actionError ? <ErrorNotice message={actionError} theme={theme} styles={styles} /> : null}
        {exists === false ? (
          <Card styles={styles}>
            <EmptyState icon='FolderOpen' title='Project not found' body='This project folder is not in craft-anything in this workspace.' theme={theme} styles={styles} />
            <Button label='Back to Home' onPress={onBack} theme={theme} styles={styles} />
          </Card>
        ) : null}
        {exists !== false && !summary ? <Text style={styles.muted}>Loading project…</Text> : null}
        {summary ? (
          <View style={compact ? styles.col : styles.rowTop}>
            <View style={[styles.col, !compact && { width: 370, flexGrow: 0, flexBasis: 370 }]}>
              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Progress</Text>
                <StageRow stages={stages} theme={theme} styles={styles} />
                {summary.note ? <Text style={styles.muted}>{summary.note}</Text> : null}
                {statusValue === 'needs_you' || questions.length > 0 ? (
                  <InfoNotice theme={theme} styles={styles}>
                    <Text style={[styles.body, { fontWeight: '700', color: theme.colors.statusWarning }]}>Needs you</Text>
                    <Text style={styles.muted}>The builder is waiting for your answer. Reply below to continue.</Text>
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
                  <Button label='Inspect' icon='Wrench' onPress={onOpenWorkbench} theme={theme} styles={styles} />
                  {canFinish ? <Button label={DONE_LABEL} icon='Check' onPress={() => void runManage('finish')} theme={theme} styles={styles} /> : null}
                  <Button label='Start another' icon='Sparkles' onPress={onOpenMake} theme={theme} styles={styles} />
                </View>
              </Card>

              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Pictures of the original</Text>
                <Text style={styles.muted}>
                  {facts
                    ? facts.references === 0
                      ? 'None yet. Screenshots help it look right.'
                      : String(facts.references) + (facts.references === 1 ? ' picture' : ' pictures') + ' to match.'
                    : 'Checking pictures…'}
                </Text>
                <View style={styles.wrap}>
                  <Button
                    label={showReferencePicker ? 'Close' : 'Add pictures of the original'}
                    icon='Image'
                    compact
                    onPress={() => setShowReferencePicker((value) => !value)}
                    theme={theme}
                    styles={styles}
                  />
                </View>
                {showReferencePicker ? (
                  <View style={styles.col}>
                    <PicturePicker
                      pictures={referencePictures}
                      onChange={setReferencePictures}
                      placeholder='Or a picture path on this computer'
                      theme={theme}
                      styles={styles}
                      disabled={referenceBusy}
                    />
                    {referencePictures.length > 0 ? (
                      <Button
                        label={referenceBusy ? 'Adding…' : 'Add these pictures'}
                        icon='Plus'
                        primary
                        compact
                        disabled={referenceBusy}
                        onPress={() => void addReferencePictures(referencePictures)}
                        theme={theme}
                        styles={styles}
                      />
                    ) : null}
                  </View>
                ) : null}
              </Card>

              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Build limits</Text>
                <Text style={styles.tiny}>Spending limit</Text>
                <View style={styles.wrap}>
                  <Chip label='No limit' selected={budgetUsd === null} onPress={() => void changeBudget(null)} theme={theme} styles={styles} />
                  {SPENDING_CHOICES.map((usd) => (
                    <Chip
                      key={usd}
                      label={String.fromCharCode(36) + usd.toFixed(2)}
                      selected={budgetUsd !== null && Math.abs(budgetUsd - usd) < 0.005}
                      onPress={() => void changeBudget(usd)}
                      theme={theme}
                      styles={styles}
                    />
                  ))}
                </View>
                <Text style={styles.tiny}>
                  {usageUnreadable
                    ? 'What API keys were billed is not known: the usage record cannot be read.'
                    : billedUsd !== null
                      ? 'Billed to API keys so far: ' + String.fromCharCode(36) + billedUsd.toFixed(2)
                      : 'Loading spending…'}
                </Text>
                <View style={styles.divider} />
                <Text style={styles.tiny}>Command time limit</Text>
                <View style={styles.wrap}>
                  <Chip
                    label={'From Settings' + (settingsCommandMinutes !== null ? ' (' + String(settingsCommandMinutes) + ' min)' : '')}
                    selected={ownCommandMinutes === null}
                    onPress={() => void changeCommandLimit('settings')}
                    theme={theme}
                    styles={styles}
                  />
                  {COMMAND_CHOICES.map((minutes) => (
                    <Chip
                      key={minutes}
                      label={String(minutes) + ' min'}
                      selected={ownCommandMinutes === minutes}
                      onPress={() => void changeCommandLimit(minutes)}
                      theme={theme}
                      styles={styles}
                    />
                  ))}
                </View>
                <Text style={styles.tiny}>
                  {effectCommandMinutes !== null
                    ? 'In effect: ' + String(effectCommandMinutes) + ' min' + (ownCommandMinutes === null ? ' (from Settings)' : '')
                    : 'Loading command limit…'}
                </Text>
              </Card>

              {gameProject && assetSettings ? (
                <Card styles={styles}>
                  <Text style={styles.sectionLabel}>Generated assets</Text>
                  <Text style={styles.muted}>Let the builder generate pictures and 3D models for this game? Paid per asset from the project budget, and only with an asset provider key.</Text>
                  <View style={styles.wrap}>
                    <Chip
                      label='Allow generated assets'
                      selected={assetSettings.generate_assets}
                      onPress={() => void changeAssets({ allow: !assetSettings.generate_assets })}
                      theme={theme}
                      styles={styles}
                    />
                  </View>
                  <Text style={styles.tiny}>
                    {String.fromCharCode(36) + assetSettings.spent_usd.toFixed(2) + ' spent of ' + String.fromCharCode(36) + assetSettings.budget_usd.toFixed(2)}
                  </Text>
                  <Button
                    label='Raise budget by $5'
                    icon='Plus'
                    compact
                    disabled={limitsBusy !== null}
                    onPress={() => void changeAssets({ budgetUsd: assetSettings.budget_usd + 5 })}
                    theme={theme}
                    styles={styles}
                  />
                </Card>
              ) : null}

              <Card styles={styles}>
                <View style={styles.rowBetween}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.sectionLabel}>Approvals</Text>
                    <Icon name='Shield' size={15} color={theme.colors.foregroundMuted} />
                  </View>
                  <Button
                    label={showApprovals ? 'Hide' : 'Show'}
                    compact
                    selected={showApprovals}
                    onPress={() => setShowApprovals((value) => !value)}
                    theme={theme}
                    styles={styles}
                  />
                </View>
                <Text style={styles.tiny}>What the builder may do without asking you, in this project.</Text>
                {showApprovals ? (
                  <View style={styles.col}>
                    {approvalsError ? <ErrorNotice message={approvalsError} theme={theme} styles={styles} /> : null}
                    {approvals.rows.length === 0 && !approvalsError ? <Text style={styles.muted}>Loading approvals…</Text> : null}
                    {approvals.rows.map((row) => (
                      <View key={row.kind} style={styles.col}>
                        <Text style={[styles.body, { fontWeight: '600' }]}>{row.label}</Text>
                        <Text style={styles.tiny}>{row.what}</Text>
                        <View style={styles.wrap}>
                          {APPROVAL_CHOICES.map((choice) => (
                            <Chip
                              key={choice.value}
                              label={choice.label}
                              selected={approvalChoiceFor(row) === choice.value}
                              onPress={() => void changeApproval(row, choice.value)}
                              theme={theme}
                              styles={styles}
                            />
                          ))}
                        </View>
                        {row.gets ? <Text style={styles.tiny}>Now: {row.gets}{row.chosen ? '' : ' (Default)'}</Text> : null}
                      </View>
                    ))}
                    <Text style={styles.tiny}>{APPROVAL_AUTO_NOTE}</Text>
                  </View>
                ) : null}
              </Card>

              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Manage</Text>
                {renameOpen ? (
                  <View style={styles.col}>
                    <Text style={styles.body}>Rename the project</Text>
                    <Field value={renameValue} onChangeText={setRenameValue} placeholder='Project name' theme={theme} styles={styles} />
                    <Text style={styles.tiny}>Only its name changes; its folder stays where it is.</Text>
                    <View style={styles.wrap}>
                      <Button
                        label='Rename'
                        primary
                        compact
                        disabled={!renameValue.trim()}
                        onPress={() => void runManage('rename', { name: renameValue })}
                        theme={theme}
                        styles={styles}
                      />
                      <Button label='Cancel' compact onPress={() => setRenameOpen(false)} theme={theme} styles={styles} />
                    </View>
                  </View>
                ) : (
                  <View style={styles.wrap}>
                    <Button label='Open folder' icon='FolderOpen' compact onPress={() => void runManage('open-folder')} theme={theme} styles={styles} />
                    <Button
                      label='Rename'
                      icon='Pencil'
                      compact
                      onPress={() => {
                        setRenameValue(summary.name);
                        setRenameOpen(true);
                      }}
                      theme={theme}
                      styles={styles}
                    />
                    <Button label='Duplicate' icon='Copy' compact onPress={() => void runManage('duplicate')} theme={theme} styles={styles} />
                    <Button
                      label='Delete'
                      icon='Trash2'
                      compact
                      danger
                      disabled={active}
                      onPress={() => setDeleteOpen(true)}
                      theme={theme}
                      styles={styles}
                    />
                  </View>
                )}
                {deleteOpen ? (
                  <View style={styles.col}>
                    <Text style={[styles.body, { fontWeight: '700', color: theme.colors.statusDanger }]}>Delete {summary.name}?</Text>
                    <Text style={styles.muted}>{deleteWording}</Text>
                    <Text style={styles.danger}>This cannot be undone.</Text>
                    <View style={styles.wrap}>
                      <Button label='Delete it' icon='Trash2' danger compact onPress={() => void runManage('delete', { confirm: true })} theme={theme} styles={styles} />
                      <Button label='Keep it' primary compact onPress={() => setDeleteOpen(false)} theme={theme} styles={styles} />
                    </View>
                  </View>
                ) : null}
                {active ? <Text style={styles.tiny}>Pause the build first to delete the project.</Text> : null}
              </Card>

              <PinsPanel workspaceId={workspaceId} projectKey={key} theme={theme} styles={styles} />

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

              {facts?.site || facts?.program ? (
                <Card styles={styles} selected>
                  <Text style={styles.sectionLabel}>Open what you made</Text>
                  <View style={styles.wrap}>
                    {facts.site ? (
                      <Button
                        label={previewBusy ? 'Serving…' : 'Preview website'}
                        icon='Globe'
                        primary
                        compact
                        disabled={previewBusy}
                        onPress={() => void openPreview()}
                        theme={theme}
                        styles={styles}
                      />
                    ) : null}
                    {facts.program ? (
                      <Button
                        label={playBusy ? 'Starting…' : 'Play'}
                        icon='Play'
                        primary
                        compact
                        disabled={playBusy}
                        onPress={() => void openPlay()}
                        theme={theme}
                        styles={styles}
                      />
                    ) : null}
                  </View>
                  <Text style={styles.tiny}>
                    {facts.site
                      ? 'Serves the built website on this computer only (loopback) and opens it.'
                      : 'Starts the finished game or app in its own window.'}
                  </Text>
                </Card>
              ) : null}

              {permissionWhat ? (
                <Card styles={styles} selected>
                  <View style={styles.row}>
                    <Icon name='ShieldAlert' size={19} color={theme.colors.statusWarning} />
                    <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>Waiting for your permission</Text>
                    <Badge label='Waiting' tone='warning' theme={theme} styles={styles} />
                  </View>
                  <Text style={styles.muted}>
                    The Craft Anything agent asked for permission to use {permissionWhat}. Answer the permission request in that agent chat in Amble; the build continues automatically once you do.
                  </Text>
                  <View style={styles.wrap}>
                    {currentRun?.agentId && onOpenAgent ? (
                      <Button label='Open agent chat' icon='MessageSquare' compact onPress={() => onOpenAgent(currentRun.agentId as string)} theme={theme} styles={styles} />
                    ) : null}
                    <Button label='Open Workbench' icon='Wrench' compact onPress={onOpenWorkbench} theme={theme} styles={styles} />
                  </View>
                </Card>
              ) : null}

              {approvalsPending.map((question) => (
                <ApprovalCard
                  key={question.id}
                  question={question}
                  theme={theme}
                  styles={styles}
                  busy={busyQuestion === question.id}
                  onAnswer={(action) => void sendAnswer(question, { allow: action.allow, always: action.always })}
                />
              ))}

              {plainQuestions.map((question) => (
                <QuestionCard
                  key={question.id}
                  question={question}
                  theme={theme}
                  styles={styles}
                  busy={busyQuestion === question.id}
                  typed={typing[question.id] || ''}
                  onTyped={(value) => setTyping((current) => ({ ...current, [question.id]: value }))}
                  onChoose={(choice) => void sendAnswer(question, { choice })}
                  onSendText={() => void sendAnswer(question, { text: typing[question.id] || '' })}
                />
              ))}

              {canContinue ? (
                <Card styles={styles} selected>
                  <View style={styles.row}>
                    <Icon name='History' size={19} color={theme.colors.accent} />
                    <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{interrupted ? 'This build stopped part-way' : 'Paused'}</Text>
                  </View>
                  <Text style={styles.muted}>
                    {interrupted
                      ? 'Craft Anything or the computer closed while it was working. Everything so far is kept; Continue picks up where it stopped.'
                      : 'Everything so far is kept. Continue picks up where it stopped.'}
                  </Text>
                  <View style={styles.wrap}>
                    <Button label={continueBusy ? 'Continuing…' : 'Continue'} icon='Play' primary disabled={continueBusy} onPress={() => void resumeProject()} theme={theme} styles={styles} />
                    {canFinish ? <Button label={DONE_LABEL} icon='Check' disabled={continueBusy} onPress={() => void runManage('finish')} theme={theme} styles={styles} /> : null}
                  </View>
                </Card>
              ) : null}

              {statusValue === 'ready' ? (
                <Card styles={styles}>
                  <View style={styles.row}>
                    <Icon name='CircleCheck' size={19} color={theme.colors.statusSuccess} />
                    <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>Ready</Text>
                  </View>
                  <Text style={styles.muted}>Try it out, then ask below for any changes.</Text>
                  <View style={styles.wrap}>
                    {facts?.site ? (
                      <Button label={previewBusy ? 'Serving…' : 'Preview website'} icon='Globe' primary compact disabled={previewBusy} onPress={() => void openPreview()} theme={theme} styles={styles} />
                    ) : null}
                    {facts?.program ? (
                      <Button label={playBusy ? 'Starting…' : 'Play'} icon='Play' primary compact disabled={playBusy} onPress={() => void openPlay()} theme={theme} styles={styles} />
                    ) : null}
                    <Button label='Open folder' icon='FolderOpen' compact onPress={() => void runManage('open-folder')} theme={theme} styles={styles} />
                  </View>
                </Card>
              ) : null}

              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Ask for a change</Text>
                {active ? (
                  <View style={styles.col}>
                    <Text style={styles.muted}>The build is working. Add a note and the builder gets it at its next step; Pause stops the current step so Continue can pick up where it stopped.</Text>
                    <Field
                      value={noteText}
                      onChangeText={setNoteText}
                      placeholder='Add a note while it works, e.g. make the header blue'
                      multiline
                      theme={theme}
                      styles={styles}
                    />
                    <PicturePicker
                      pictures={messagePictures}
                      onChange={setMessagePictures}
                      placeholder='Or attach a picture path'
                      theme={theme}
                      styles={styles}
                      disabled={noteBusy}
                    />
                    <View style={styles.wrap}>
                      <Button label='Pause build' icon='Pause' onPress={() => void stopCurrent()} theme={theme} styles={styles} />
                      <Button
                        label={noteBusy ? 'Sending note…' : 'Send note'}
                        icon='Send'
                        primary
                        compact
                        disabled={noteBusy || !noteText.trim()}
                        onPress={() => void sendNote()}
                        theme={theme}
                        styles={styles}
                      />
                    </View>
                  </View>
                ) : (
                  <View style={styles.col}>
                    <Field
                      value={prompt}
                      onChangeText={setPrompt}
                      placeholder={statusValue === 'ready' ? 'Ask for a change, e.g. make the header blue or add a contact form' : 'Say what you want next, e.g. make the header blue'}
                      multiline
                      theme={theme}
                      styles={styles}
                    />
                    <PicturePicker
                      pictures={messagePictures}
                      onChange={setMessagePictures}
                      placeholder='Or attach a picture path'
                      theme={theme}
                      styles={styles}
                      disabled={continueBusy}
                    />
                    <View style={styles.rowBetween}>
                      <Segmented
                        options={[
                          { value: 'clean-room', label: 'Clean room', icon: 'Shield' },
                          { value: 'deep', label: 'Deep', icon: 'ShieldAlert' },
                        ]}
                        value={promptMode}
                        onChange={setPromptMode}
                        theme={theme}
                        styles={styles}
                      />
                      <Button
                        label={continueBusy ? 'Sending…' : 'Send'}
                        icon='Send'
                        primary
                        disabled={continueBusy || !prompt.trim()}
                        onPress={() => void sendFollowUp()}
                        theme={theme}
                        styles={styles}
                      />
                    </View>
                    {promptMode === 'deep' ? <Text style={styles.tiny}>Deep mode reads the original; use it only for software you own or may examine.</Text> : null}
                  </View>
                )}
                <View style={styles.wrap}>
                  <Button label='Approvals' icon='Shield' compact selected={showApprovals} onPress={() => setShowApprovals((value) => !value)} theme={theme} styles={styles} />
                </View>
                <View style={styles.rowBetween}>
                  <View style={styles.row}>
                    <Text style={styles.muted}>Builder questions:</Text>
                    <Segmented
                      options={[
                        { value: 'ask', label: 'Ask me' },
                        { value: 'decide', label: 'Decide yourself' },
                      ]}
                      value={questionsMode}
                      onChange={(value) => {
                        if (!questionsBusy) void changeQuestions(value);
                      }}
                      theme={theme}
                      styles={styles}
                    />
                  </View>
                </View>
                {questionsError ? <ErrorNotice message={questionsError} theme={theme} styles={styles} /> : null}
                <Text style={styles.tiny}>
                  {questionsMode === 'ask'
                    ? 'Builder questions come to you as cards, and it waits for your answer.'
                    : 'The builder answers its own questions and says what it chose, so you can change it.'}
                </Text>
              </Card>

              <Card styles={styles}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionLabel}>Activity</Text>
                  <Text style={styles.tiny}>{visibleFeed.length} updates</Text>
                </View>
                {visibleFeed.length === 0 ? (
                  <EmptyState icon='MessageSquare' title='No activity yet' body='The builder shows its plan, work and checks here as it goes.' theme={theme} styles={styles} />
                ) : (
                  <View style={styles.gap12}>
                    {visibleFeed.map((entry, index) => (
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

function DetailRow({ label, value, styles }: { label: string; value: string; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <View style={styles.col}>
      <Text style={styles.tiny}>{label}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
  );
}

function ApprovalCard({
  question,
  theme,
  styles,
  busy,
  onAnswer,
}: {
  question: ProjectQuestion;
  theme: PluginTheme;
  styles: CraftStyles;
  busy: boolean;
  onAnswer: (action: ApprovalAction) => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const model = approvalCardModel(question);
  if (!model) return null;
  return (
    <Card styles={styles} selected>
      <View style={styles.row}>
        <Icon name='Shield' size={19} color={theme.colors.statusWarning} />
        <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{model.title}</Text>
        <Badge label='Approval' tone='warning' theme={theme} styles={styles} />
      </View>
      {model.detail ? (
        <View style={styles.col}>
          <Button label={detailsOpen ? 'Hide details' : 'Details'} compact ghost onPress={() => setDetailsOpen((value) => !value)} theme={theme} styles={styles} />
          {detailsOpen ? (
            <View style={styles.codeBlock}>
              <Text style={styles.mono}>{model.detail}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {busy ? <Text style={styles.muted}>Sending your answer…</Text> : null}
      <Text style={styles.tiny}>{model.note}</Text>
      <View style={styles.wrap}>
        {model.actions.map((action) => (
          <Button
            key={action.label}
            label={action.label}
            compact
            primary={action.allow && !action.always}
            disabled={busy}
            onPress={() => onAnswer(action)}
            theme={theme}
            styles={styles}
          />
        ))}
      </View>
    </Card>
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
}: {
  question: ProjectQuestion;
  theme: PluginTheme;
  styles: CraftStyles;
  busy: boolean;
  typed: string;
  onTyped: (value: string) => void;
  onChoose: (choice: string) => void;
  onSendText: () => void;
}) {
  const canType = question.allowText || question.choices.length === 0;
  return (
    <Card styles={styles} selected>
      <View style={styles.row}>
        <Icon name='CircleHelp' size={19} color={theme.colors.statusWarning} />
        <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>{question.title}</Text>
        <Badge label='Question' tone='warning' theme={theme} styles={styles} />
      </View>
      {question.detail ? <Text style={styles.muted}>{question.detail}</Text> : null}
      {busy ? <Text style={styles.muted}>Sending your answer…</Text> : null}
      {question.choices.length > 0 ? (
        <View style={styles.wrap}>
          {question.choices.map((choice) => (
            <Button key={choice} label={choice} compact disabled={busy} onPress={() => onChoose(choice)} theme={theme} styles={styles} />
          ))}
        </View>
      ) : null}
      {canType && question.allowText ? (
        <View style={styles.row}>
          <Field value={typed} onChangeText={onTyped} placeholder='Or type your answer…' theme={theme} styles={styles} style={{ flex: 1 }} />
          <Button label='Send' icon='Send' primary compact disabled={busy || !typed.trim()} onPress={onSendText} theme={theme} styles={styles} />
        </View>
      ) : null}
    </Card>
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
