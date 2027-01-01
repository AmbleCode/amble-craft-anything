import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { Icon, ScrollView } from '@amble/plugin/client/ui';
import { craftProjects, type CraftRun } from '../shared/actions';
import { projectsFrom, statusTone, targetLabel, type ProjectSummary, type Tone } from '../shared/workbench';
import { PinsPanel } from './pins';
import { Agent } from './upstream-panel';
import { Badge, Button, Card, EmptyState, ErrorNotice, IconButton, type CraftStyles } from './ui';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function HomeScreen({
  workspaceId,
  theme,
  styles,
  compact,
  onOpenMake,
  onOpenProject,
  onOpenWorkbench,
  onOpenGameFiles,
  onOpenSetup,
}: {
  workspaceId: string;
  theme: PluginTheme;
  styles: CraftStyles;
  compact: boolean;
  onOpenMake: (kind?: 'fresh' | 'project') => void;
  onOpenProject: (key: string) => void;
  onOpenWorkbench: () => void;
  onOpenGameFiles: () => void;
  onOpenSetup: () => void;
}) {
  const readProjects = useRpc(craftProjects);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [runs, setRuns] = useState<CraftRun[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await readProjects({ workspaceId });
      setProjects(projectsFrom(result.data));
      setRuns(result.runs);
      setError(null);
    } catch (failure) {
      setError(errorText(failure));
    }
  }, [readProjects, workspaceId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  const running = runs.filter((run) => run.status === 'running' || run.status === 'starting');

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <Text style={styles.headerTitle}>Craft Anything</Text>
          <Text style={styles.tiny}>Study, rebuild and inspect with your Amble agent</Text>
        </View>
        <View style={styles.headerActions}>
          <Button label='Setup' icon='Settings' compact ghost onPress={onOpenSetup} theme={theme} styles={styles} />
          <IconButton icon='RefreshCw' label='Refresh projects' onPress={() => void load()} theme={theme} styles={styles} />
        </View>
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
        <Card styles={styles}>
          <Text style={styles.title}>What do you want to make?</Text>
          <Text style={styles.subtitle}>
            Choose what to study, say what you want, then let your Amble agent build it in this workspace. Clean room is the default; Deep mode is always your choice.
          </Text>
          <View style={styles.wrap}>
            <Button label='Make my own version' icon='Sparkles' primary onPress={() => onOpenMake('fresh')} theme={theme} styles={styles} />
            <Button label='Work on my project' icon='FolderOpen' onPress={() => onOpenMake('project')} theme={theme} styles={styles} />
            <Button label='Just look inside' icon='Search' onPress={onOpenWorkbench} theme={theme} styles={styles} />
            <Button label='Game files' icon='Package' onPress={onOpenGameFiles} theme={theme} styles={styles} />
          </View>
          <Agent />
        </Card>

        {running.length > 0 ? (
          <Card styles={styles}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionLabel}>Working now</Text>
              <Badge label={String(running.length) + ' building'} tone='info' theme={theme} styles={styles} />
            </View>
            {running.map((run) => (
              <View key={run.id} style={styles.cardSoft}>
                <Text style={styles.body} numberOfLines={2}>{run.request}</Text>
                <Text style={styles.tiny}>{run.kind} · {run.mode === 'deep' ? 'Deep mode' : 'Clean room'}</Text>
                <Text style={styles.monoMuted} numberOfLines={2}>{run.log.length ? run.log[run.log.length - 1] : 'Starting…'}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        <View style={styles.col}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionLabel}>Your projects</Text>
            <Text style={styles.tiny}>{projects ? String(projects.length) : ''}</Text>
          </View>
          {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
          {!projects && !error ? <Text style={styles.muted}>Loading projects…</Text> : null}
          {projects && projects.length === 0 ? (
            <Card styles={styles}>
              <EmptyState icon='Hammer' title='Nothing made yet' body='Start with a website, an app, a game or a fresh idea. Projects live in craft-anything inside this workspace.' theme={theme} styles={styles} />
              <Button label='Make something' icon='Sparkles' primary onPress={() => onOpenMake('fresh')} theme={theme} styles={styles} />
            </Card>
          ) : null}
          {projects?.map((project) => (
            <Card key={project.key || project.name} styles={styles} onPress={() => onOpenProject(project.key || project.name)}>
              <View style={styles.rowBetween}>
                <Text style={[styles.body, { fontWeight: '700', flex: 1 }]} numberOfLines={1}>{project.name}</Text>
                <Badge label={project.statusLabel} tone={statusTone(project.status)} theme={theme} styles={styles} />
              </View>
              <Text style={styles.subtitle} numberOfLines={2}>{project.request}</Text>
              <View style={styles.wrap}>
                <Text style={styles.tiny}>{targetLabel(project.target)}</Text>
                {project.stack ? <Text style={styles.tiny}>· {project.stack}</Text> : null}
                {project.similarity !== null ? <Text style={styles.tiny}>· {Math.round(project.similarity)}% alike</Text> : null}
              </View>
              {project.waiting > 0 ? (
                <Badge label={String(project.waiting) + ' waiting for you'} tone='warning' theme={theme} styles={styles} />
              ) : null}
            </Card>
          ))}
        </View>
        <PinsPanel workspaceId={workspaceId} onOpenProject={onOpenProject} theme={theme} styles={styles} />
      </ScrollView>
    </View>
  );
}
