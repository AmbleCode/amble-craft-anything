import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc, type PluginWorkspacePanelProps } from '@amble/plugin/client';
import { ScrollView } from '@amble/plugin/client/ui';
import { craftStatus, type CraftRun, type CraftStatus } from '../shared/actions';
import type { MakeKind } from '../shared/workbench';
import { GameFilesScreen } from './game-files';
import { HomeScreen } from './home';
import { MakeScreen } from './make';
import { ProjectScreen } from './project';
import { SettingsScreen } from './settings';
import { Agent, Setup, Surface } from './upstream-panel';
import { Button, Card, type CraftStyles, useCraftStyles } from './ui';
import { WorkbenchScreen } from './workbench';

type Screen = 'home' | 'make' | 'project' | 'workbench' | 'setup' | 'game-files';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function CraftPanel({ workspaceId, theme, layout, navigation }: PluginWorkspacePanelProps) {
  const styles = useCraftStyles(theme);
  const readStatus = useRpc(craftStatus);
  const [status, setStatus] = useState<CraftStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [pendingRun, setPendingRun] = useState<CraftRun | null>(null);
  const [makeKind, setMakeKind] = useState<MakeKind>('fresh');
  const [showFull, setShowFull] = useState(false);
  const compact = layout.compact;
  // Removing the program in Setup must not download it again straight away.
  const wasInstalled = useRef(false);
  if (status?.installed) wasInstalled.current = true;

  const refresh = useCallback(async () => {
    try {
      setStatus(await readStatus({}));
      setStatusError(null);
    } catch (failure) {
      setStatusError(errorText(failure));
    }
  }, [readStatus]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!status) {
    return (
      <ScrollView style={styles.fill} contentContainerStyle={styles.compactPage}>
        <Text style={styles.muted}>{statusError ? statusError : 'Checking this computer…'}</Text>
      </ScrollView>
    );
  }

  if (!status.installed) {
    return (
      <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
        <Card styles={styles}>
          <Text style={styles.title}>Craft Anything</Text>
          <Text style={styles.subtitle}>
            Study how a website, app or game works with real inspection tools. Your Amble workspace agent drives the same project through its Craft Anything tools. Use it only on software you own or may examine.
          </Text>
        </Card>
        <Setup status={status} onChange={setStatus} automatic={!wasInstalled.current} />
        <Card styles={styles}>
          <Text style={styles.sectionLabel}>Build with</Text>
          <Agent />
          <Text style={styles.tiny}>Builds run under this model's own permissions. You answer every permission request in that agent's chat in Amble.</Text>
        </Card>
      </ScrollView>
    );
  }

  if (showFull) {
    return (
      <View style={styles.fill}>
        <View style={styles.header}>
          <View style={styles.headerMain}>
            <Text style={styles.headerTitle}>Full Craft Anything panel</Text>
            <Text style={styles.tiny}>Debug escape hatch: the native interface covers study, build, checks, game files, pins, pictures, previews and engines.</Text>
          </View>
          <View style={styles.headerActions}>
            <Button label='Native view' icon='ChevronLeft' compact onPress={() => setShowFull(false)} theme={theme} styles={styles} />
          </View>
        </View>
        <Surface workspaceId={workspaceId} theme={theme} platform={layout.platform} />
      </View>
    );
  }

  if (screen === 'setup') {
    return (
      <SettingsScreen
        status={status}
        onStatusChange={setStatus}
        theme={theme}
        styles={styles}
        compact={compact}
        onBack={() => setScreen('home')}
        onOpenFull={() => setShowFull(true)}
      />
    );
  }

  if (screen === 'game-files') {
    return (
      <GameFilesScreen
        workspaceId={workspaceId}
        theme={theme}
        styles={styles}
        compact={compact}
        onBack={() => setScreen('home')}
      />
    );
  }

  if (screen === 'make') {
    return (
      <MakeScreen
        workspaceId={workspaceId}
        theme={theme}
        styles={styles}
        compact={compact}
        initialKind={makeKind}
        onBack={() => setScreen('home')}
        onStarted={(run) => {
          setPendingRun(run);
          setProjectKey(null);
          setScreen('project');
        }}
      />
    );
  }

  if (screen === 'project') {
    return (
      <ProjectScreen
        workspaceId={workspaceId}
        projectKey={projectKey}
        pendingRun={pendingRun}
        theme={theme}
        styles={styles}
        compact={compact}
        platform={layout.platform}
        onBack={() => {
          setPendingRun(null);
          setProjectKey(null);
          setScreen('home');
        }}
        onOpenMake={() => {
          setMakeKind('fresh');
          setScreen('make');
        }}
        onOpenWorkbench={() => setScreen('workbench')}
        onOpenAgent={(agentId) => navigation?.openAgent({ agentId })}
      />
    );
  }

  if (screen === 'workbench') {
    return (
      <WorkbenchScreen
        workspaceId={workspaceId}
        theme={theme}
        styles={styles}
        compact={compact}
        platform={layout.platform}
        onBack={() => setScreen('home')}
      />
    );
  }

  return (
    <HomeScreen
      workspaceId={workspaceId}
      theme={theme}
      styles={styles}
      compact={compact}
      onOpenMake={(kind) => {
        setMakeKind(kind ?? 'fresh');
        setScreen('make');
      }}
      onOpenProject={(key) => {
        setPendingRun(null);
        setProjectKey(key);
        setScreen('project');
      }}
      onOpenWorkbench={() => setScreen('workbench')}
      onOpenGameFiles={() => setScreen('game-files')}
      onOpenSetup={() => setScreen('setup')}
    />
  );
}
