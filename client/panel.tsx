import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc, type PluginWorkspacePanelProps } from '@amble/plugin/client';
import { ScrollView } from '@amble/plugin/client/ui';
import { craftStatus, type CraftRun, type CraftStatus } from '../shared/actions';
import type { MakeKind } from '../shared/workbench';
import { HomeScreen } from './home';
import { MakeScreen } from './make';
import { ProjectScreen } from './project';
import { Agent, Install, Surface } from './upstream-panel';
import { Button, Card, type CraftStyles, useCraftStyles } from './ui';
import { WorkbenchScreen } from './workbench';

type Screen = 'home' | 'make' | 'project' | 'workbench' | 'setup';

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
        <Card styles={styles}>
          <Text style={styles.sectionLabel}>Build agent</Text>
          <Agent />
          <Text style={styles.tiny}>Builds use the Amble agent chosen here, under its own permissions. Every permission request is answered by you in that agent chat in Amble.</Text>
        </Card>
        <Card styles={styles}>
          <Text style={styles.sectionLabel}>Craft Anything panel</Text>
          <Install status={status} onChange={setStatus} theme={theme} />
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
            <Text style={styles.tiny}>The upstream egui workbench is kept as an escape hatch for upstream-only tools such as game-file extraction, pins and attachments.</Text>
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
      <View style={styles.fill}>
        <View style={styles.header}>
          <View style={styles.headerMain}>
            <Text style={styles.headerTitle}>Setup</Text>
            <Text style={styles.tiny}>Agent, panel program and safety defaults</Text>
          </View>
          <View style={styles.headerActions}>
            <Button label='Home' icon='ChevronLeft' compact ghost onPress={() => setScreen('home')} theme={theme} styles={styles} />
          </View>
        </View>
        <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
          <Card styles={styles}>
            <Text style={styles.sectionLabel}>Build agent</Text>
            <Agent />
            <Text style={styles.tiny}>Builds use the Amble agent chosen here, under its own permissions. Every permission request is answered by you in that agent chat in Amble; Craft Anything never answers them itself.</Text>
          </Card>
          <Card styles={styles}>
            <Text style={styles.sectionLabel}>Panel program</Text>
            <Install status={status} onChange={setStatus} theme={theme} />
            <Text style={styles.tiny}>The add-on verifies the downloaded panel checksum before use. The full upstream egui panel stays available as an escape hatch for upstream-only tools.</Text>
          </Card>
          <Card styles={styles}>
            <Text style={styles.sectionLabel}>Safety</Text>
            <Text style={styles.body}>Clean room is the default: nothing inside the original is read. Deep mode is explicit and only for software you own or may examine.</Text>
            <Text style={styles.muted}>There are no separate AI providers, API keys or sign-in screens in this add-on. Providers and sign-ins stay in Amble.</Text>
            <Button label='Open full Craft Anything panel' icon='PanelRight' onPress={() => setShowFull(true)} theme={theme} styles={styles} />
          </Card>
        </ScrollView>
      </View>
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
      onOpenSetup={() => setScreen('setup')}
    />
  );
}
