import { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { Icon } from '@amble/plugin/client/ui';
import {
  craftPinCreate,
  craftPinDelete,
  craftPinEstimate,
  craftPinOpen,
  craftPinRename,
  craftPinsList,
  craftPinStop,
} from '../shared/actions';
import { asRecord, formatBytes } from '../shared/workbench';
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, InfoNotice, Segmented, type CraftStyles } from './ui';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface PinItem {
  id: number;
  name: string;
  mode: string;
  round?: number;
  bytes?: number;
  site?: boolean;
}

interface PinRow {
  project?: string;
  projectName?: string;
  projectKey?: string;
  folder: string;
  pin: PinItem;
  running: boolean;
  url: string | null;
  pids: number[];
}

function parseRows(result: unknown): PinRow[] {
  const data = asRecord(result);
  const rows = data && Array.isArray(data.pins) ? data.pins : [];
  const out: PinRow[] = [];
  for (const value of rows) {
    const row = asRecord(value);
    const pin = asRecord(row?.pin);
    if (!row || !pin) continue;
    const id = typeof pin.id === 'number' ? pin.id : null;
    if (id === null) continue;
    out.push({
      project: typeof row.project === 'string' ? row.project : undefined,
      projectName: typeof row.project_name === 'string' ? row.project_name : undefined,
      projectKey: typeof row.projectKey === 'string' ? row.projectKey : undefined,
      folder: typeof row.folder === 'string' ? row.folder : '',
      pin: {
        id,
        name: typeof pin.name === 'string' ? pin.name : 'Pinned build',
        mode: typeof pin.mode === 'string' ? pin.mode : 'frozen',
        round: typeof pin.round === 'number' ? pin.round : undefined,
        bytes: typeof pin.bytes === 'number' ? pin.bytes : undefined,
        site: pin.site === true,
      },
      running: row.running === true,
      url: typeof row.url === 'string' ? row.url : null,
      pids: Array.isArray(row.pids) ? row.pids.filter((pid): pid is number => typeof pid === 'number') : [],
    });
  }
  return out;
}

/** Pinned builds of one project, or every project in the workspace. */
export function PinsPanel({
  workspaceId,
  projectKey,
  onOpenProject,
  theme,
  styles,
}: {
  workspaceId: string;
  projectKey?: string | null;
  onOpenProject?: (key: string) => void;
  theme: PluginTheme;
  styles: CraftStyles;
}) {
  const readPins = useRpc(craftPinsList);
  const estimatePin = useRpc(craftPinEstimate);
  const createPin = useRpc(craftPinCreate);
  const openPin = useRpc(craftPinOpen);
  const stopPin = useRpc(craftPinStop);
  const renamePin = useRpc(craftPinRename);
  const deletePin = useRpc(craftPinDelete);
  const [rows, setRows] = useState<PinRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [estimate, setEstimate] = useState<{ bytes: number; files: number; lightBytes: number } | null>(null);
  const [mode, setMode] = useState<'frozen' | 'light'>('frozen');
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleting, setDeleting] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await readPins(projectKey ? { workspaceId, project: projectKey } : { workspaceId });
      setRows(parseRows(result.result));
      setError(null);
    } catch (failure) {
      setError(errorText(failure));
    }
  }, [readPins, workspaceId, projectKey]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  const startEstimate = async () => {
    if (!projectKey) return;
    setCreating(true);
    setEstimate(null);
    setError(null);
    setNotice(null);
    setBusy('estimate');
    try {
      const result = await estimatePin({ workspaceId, project: projectKey });
      const data = asRecord(result.result);
      const est = asRecord(data?.estimate);
      setEstimate({
        bytes: typeof est?.bytes === 'number' ? est.bytes : 0,
        files: typeof est?.files === 'number' ? est.files : 0,
        lightBytes: typeof est?.light_bytes === 'number' ? est.light_bytes : 0,
      });
    } catch (failure) {
      setError(errorText(failure));
      setCreating(false);
    } finally {
      setBusy(null);
    }
  };

  const doCreate = async () => {
    if (!projectKey) return;
    setBusy('create');
    setError(null);
    try {
      const result = await createPin({ workspaceId, project: projectKey, mode, ...(name.trim() ? { name: name.trim() } : {}) });
      const data = asRecord(result.result);
      const pin = asRecord(data?.pin);
      setNotice('Pinned ' + (typeof pin?.name === 'string' ? pin.name : 'this build') + '.');
      setCreating(false);
      setEstimate(null);
      setName('');
      await load();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const projectRefFor = (row: PinRow): string => projectKey ?? row.projectKey ?? row.project ?? '';

  const doOpen = async (row: PinRow) => {
    const project = projectRefFor(row);
    setBusy('open-' + String(row.pin.id));
    setError(null);
    setNotice(null);
    try {
      const result = await openPin({ workspaceId, project, pin: row.pin.id });
      const data = asRecord(result.result);
      if (typeof data?.url === 'string' && data.url) {
        await Linking.openURL(data.url);
        setNotice((data.already_running === true ? 'Already serving: ' : 'Serving: ') + data.url);
      } else if (data?.already_running === true) {
        setNotice(row.pin.name + ' is already running.');
      } else if (typeof data?.started === 'string') {
        setNotice('Started ' + data.started);
      } else {
        setNotice('Opened ' + row.pin.name + '.');
      }
      await load();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const doStop = async (row: PinRow) => {
    const project = projectRefFor(row);
    setBusy('stop-' + String(row.pin.id));
    setError(null);
    try {
      await stopPin({ workspaceId, project, pin: row.pin.id });
      setNotice('Closed ' + row.pin.name + '.');
      await load();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const doRename = async (row: PinRow) => {
    const project = projectRefFor(row);
    if (!renameValue.trim()) return;
    setBusy('rename-' + String(row.pin.id));
    setError(null);
    try {
      await renamePin({ workspaceId, project, pin: row.pin.id, name: renameValue.trim() });
      setRenaming(null);
      await load();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async (row: PinRow) => {
    const project = projectRefFor(row);
    setBusy('delete-' + String(row.pin.id));
    setError(null);
    try {
      await deletePin({ workspaceId, project, pin: row.pin.id, confirm: true });
      setDeleting(null);
      setNotice('Removed ' + row.pin.name + '.');
      await load();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card styles={styles}>
      <View style={styles.rowBetween}>
        <View style={styles.row}>
          <Text style={styles.sectionLabel}>Pinned builds</Text>
          <Icon name='Pin' size={15} color={theme.colors.foregroundMuted} />
        </View>
        {projectKey ? (
          <Button
            label={creating ? 'Close' : 'Pin this build'}
            icon='Pin'
            compact
            onPress={() => {
              if (creating) {
                setCreating(false);
                setEstimate(null);
              } else void startEstimate();
            }}
            theme={theme}
            styles={styles}
          />
        ) : null}
      </View>
      <Text style={styles.tiny}>Keep this version to open any time, whatever the builder changes next.</Text>
      {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
      {notice ? (
        <InfoNotice theme={theme} styles={styles}>
          <Text style={styles.body}>{notice}</Text>
        </InfoNotice>
      ) : null}
      {creating ? (
        <View style={styles.cardSoft}>
          {busy === 'estimate' && !estimate ? <Text style={styles.muted}>Working out a copy's size…</Text> : null}
          {estimate ? (
            <View style={styles.col}>
              <Text style={styles.body}>Frozen copy: {formatBytes(estimate.bytes)} ({estimate.files} files). Light copy: {formatBytes(estimate.lightBytes)}, sharing dependencies and media with the project.</Text>
              <Segmented
                options={[
                  { value: 'frozen', label: 'Frozen copy' },
                  { value: 'light', label: 'Light copy' },
                ]}
                value={mode}
                onChange={setMode}
                theme={theme}
                styles={styles}
              />
              <Text style={styles.tiny}>
                {mode === 'frozen'
                  ? 'A frozen pin keeps its own copy, so rebuilds cannot change or break it.'
                  : 'A light pin shares dependencies and media with the project to save space; a file rewritten in place changes in both.'}
              </Text>
              <Field value={name} onChangeText={setName} placeholder='Name (optional)' theme={theme} styles={styles} />
              <View style={styles.wrap}>
                <Button label={busy === 'create' ? 'Pinning…' : 'Pin it'} icon='Pin' primary compact disabled={busy !== null} onPress={() => void doCreate()} theme={theme} styles={styles} />
                <Button label='Cancel' compact onPress={() => setCreating(false)} theme={theme} styles={styles} />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      {rows === null && !error ? <Text style={styles.muted}>Loading pinned builds…</Text> : null}
      {rows && rows.length === 0 ? (
        <EmptyState icon='Pin' title='No pinned builds' body={projectKey ? 'Pin a working build to keep it at hand.' : 'Pin a build from a project to keep it at hand.'} theme={theme} styles={styles} />
      ) : null}
      {rows?.map((row) => (
        <View key={row.folder + '-' + String(row.pin.id)} style={styles.cardSoft}>
          <View style={styles.rowBetween}>
            <View style={styles.col}>
              <Text style={[styles.body, { fontWeight: '700' }]}>{row.pin.name}</Text>
              <Text style={styles.tiny}>
                {row.pin.mode === 'light' ? 'Light copy' : 'Frozen copy'}
                {row.pin.round !== undefined ? ' · round ' + String(row.pin.round) : ''}
                {row.pin.bytes !== undefined ? ' · ' + formatBytes(row.pin.bytes) : ''}
                {row.projectName && !projectKey ? ' · ' + row.projectName : ''}
              </Text>
            </View>
            {row.running ? <Badge label={row.url ? 'Serving' : 'Running'} tone='success' theme={theme} styles={styles} /> : null}
          </View>
          {row.url ? <Text style={styles.monoMuted}>{row.url}</Text> : null}
          {renaming === row.pin.id ? (
            <View style={styles.col}>
              <Field value={renameValue} onChangeText={setRenameValue} placeholder='New name' theme={theme} styles={styles} />
              <View style={styles.wrap}>
                <Button label='Save name' primary compact disabled={!renameValue.trim() || busy !== null} onPress={() => void doRename(row)} theme={theme} styles={styles} />
                <Button label='Cancel' compact onPress={() => setRenaming(null)} theme={theme} styles={styles} />
              </View>
            </View>
          ) : deleting === row.pin.id ? (
            <View style={styles.col}>
              <Text style={[styles.body, { fontWeight: '700', color: theme.colors.statusDanger }]}>Remove {row.pin.name}?</Text>
              <Text style={styles.muted}>Its copy goes with it, including anything the program saved beside itself there. This cannot be undone.</Text>
              <View style={styles.wrap}>
                <Button label='Remove it' icon='Trash2' danger compact disabled={busy !== null} onPress={() => void doDelete(row)} theme={theme} styles={styles} />
                <Button label='Keep it' compact onPress={() => setDeleting(null)} theme={theme} styles={styles} />
              </View>
            </View>
          ) : (
            <View style={styles.wrap}>
              <Button
                label={row.running ? (row.pin.site ? 'Open again' : 'Open again') : row.pin.site ? 'Open preview' : 'Open'}
                icon='Play'
                compact
                disabled={busy !== null}
                onPress={() => void doOpen(row)}
                theme={theme}
                styles={styles}
              />
              {row.running ? <Button label='Stop' icon='Square' compact disabled={busy !== null} onPress={() => void doStop(row)} theme={theme} styles={styles} /> : null}
              <Button
                label='Rename'
                icon='Pencil'
                compact
                onPress={() => {
                  setRenameValue(row.pin.name);
                  setRenaming(row.pin.id);
                  setDeleting(null);
                }}
                theme={theme}
                styles={styles}
              />
              <Button
                label='Remove'
                icon='Trash2'
                compact
                disabled={row.running}
                onPress={() => {
                  setDeleting(row.pin.id);
                  setRenaming(null);
                }}
                theme={theme}
                styles={styles}
              />
              {!projectKey && row.projectKey && onOpenProject ? (
                <Button label='Open project' compact ghost onPress={() => onOpenProject(row.projectKey as string)} theme={theme} styles={styles} />
              ) : null}
            </View>
          )}
        </View>
      ))}
    </Card>
  );
}
