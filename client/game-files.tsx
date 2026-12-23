import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { Icon, ScrollView } from '@amble/plugin/client/ui';
import {
  craftGameExport,
  craftGameExtract,
  craftGameList,
  craftGameScan,
  craftSettingsGet,
  craftSettingsSet,
  type GameArchiveKind,
} from '../shared/actions';
import { asRecord, formatBytes } from '../shared/workbench';
import { Badge, Button, Card, Chip, EmptyState, ErrorNotice, Field, InfoNotice, type CraftStyles } from './ui';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function kindLabel(kind: string): { label: string; saves: boolean } {
  if (kind === 'unreal_pak') return { label: 'Unreal pak', saves: true };
  if (kind === 'unreal_iostore') return { label: 'Unreal IoStore', saves: false };
  if (kind === 'unity_assets') return { label: 'Unity assets', saves: true };
  if (kind === 'unity_bundle') return { label: 'Unity bundle', saves: true };
  return { label: 'Archive', saves: false };
}

function rowName(item: unknown): string {
  const record = asRecord(item);
  if (!record) return '';
  if (typeof record.path === 'string') return record.path;
  if (typeof record.name === 'string') return record.name;
  if (record.path_id !== undefined) return '#' + String(record.path_id);
  return '';
}

function rowDetail(item: unknown): string {
  const record = asRecord(item);
  if (!record) return '';
  const parts: string[] = [];
  const label = typeof record.class === 'string' ? record.class : typeof record.compression === 'string' && record.compression !== 'none' ? record.compression : null;
  if (label) parts.push(label);
  if (typeof record.size === 'number') parts.push(formatBytes(record.size));
  return parts.join(' · ');
}

interface PendingPermission {
  action: 'picture' | 'extract';
  archive: string;
  kind: GameArchiveKind;
  item?: Record<string, unknown>;
  file?: string;
}

export function GameFilesScreen({
  workspaceId,
  theme,
  styles,
  compact,
  onBack,
}: {
  workspaceId: string;
  theme: PluginTheme;
  styles: CraftStyles;
  compact: boolean;
  onBack: () => void;
}) {
  const readSettings = useRpc(craftSettingsGet);
  const writeSetting = useRpc(craftSettingsSet);
  const scanGame = useRpc(craftGameScan);
  const listArchive = useRpc(craftGameList);
  const exportPicture = useRpc(craftGameExport);
  const extractFile = useRpc(craftGameExtract);
  const [deepMode, setDeepMode] = useState<boolean | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [enablingDeep, setEnablingDeep] = useState(false);
  const [folder, setFolder] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scannedFolder, setScannedFolder] = useState<string | null>(null);
  const [archives, setArchives] = useState<Record<string, unknown>[]>([]);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [openKind, setOpenKind] = useState<GameArchiveKind | null>(null);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [listNote, setListNote] = useState('');
  const [listLoading, setListLoading] = useState(false);
  const [filter, setFilter] = useState('');
  const [outputFolder, setOutputFolder] = useState('');
  const [extractFolderPath, setExtractFolderPath] = useState('');
  const [permittedFolder, setPermittedFolder] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPermission | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const result = await readSettings({});
      const settings = asRecord(result.settings);
      setDeepMode(settings?.deep_mode === true);
      setSettingsError(null);
    } catch (failure) {
      setSettingsError(errorText(failure));
    }
  }, [readSettings]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const turnOnDeep = async () => {
    setEnablingDeep(true);
    setSettingsError(null);
    try {
      await writeSetting({ key: 'deep_mode', value: true });
      setDeepMode(true);
    } catch (failure) {
      setSettingsError(errorText(failure));
    } finally {
      setEnablingDeep(false);
    }
  };

  const scan = async () => {
    if (!folder.trim() || scanning) return;
    setScanning(true);
    setError(null);
    setNotice(null);
    setArchives([]);
    setProfile(null);
    setOpenPath(null);
    setOpenKind(null);
    setRows(null);
    try {
      const result = await scanGame({ workspaceId, folder: folder.trim() });
      const data = asRecord(result.result);
      const list = data && Array.isArray(data.archives) ? data.archives : [];
      setArchives(list.filter((item): item is Record<string, unknown> => Boolean(asRecord(item))).map((item) => asRecord(item) as Record<string, unknown>));
      setProfile(asRecord(data?.profile));
      setScannedFolder(typeof data?.folder === 'string' ? data.folder : folder.trim());
    } catch (failure) {
      setError(errorText(failure));
      setScannedFolder(null);
    } finally {
      setScanning(false);
    }
  };

  const openArchive = async (archive: Record<string, unknown>) => {
    const path = typeof archive.path === 'string' ? archive.path : '';
    const kind = typeof archive.kind === 'string' ? (archive.kind as GameArchiveKind) : null;
    if (!path || !kind) return;
    setOpenPath(path);
    setOpenKind(kind);
    setRows(null);
    setListNote('');
    setFilter('');
    setError(null);
    setNotice(null);
    setPending(null);
    setListLoading(true);
    try {
      const result = await listArchive({ workspaceId, archive: path, kind });
      const raw = asRecord(result.result) ?? {};
      const items = Array.isArray(raw.files) ? raw.files : Array.isArray(raw.objects) ? raw.objects : [];
      setRows(items.filter((item): item is Record<string, unknown> => Boolean(asRecord(item))).map((item) => asRecord(item) as Record<string, unknown>));
      const facts: string[] = [];
      if (typeof raw.matching === 'number') facts.push(String(raw.matching) + ' matching');
      if (typeof raw.file_count === 'number') facts.push(String(raw.file_count) + ' files');
      if (typeof raw.object_count === 'number') facts.push(String(raw.object_count) + ' objects');
      if (typeof raw.unity_version === 'string') facts.push('Unity ' + raw.unity_version);
      if (typeof raw.version === 'number') facts.push('version ' + String(raw.version));
      setListNote(facts.join(' · '));
    } catch (failure) {
      setError(errorText(failure));
      setRows([]);
    } finally {
      setListLoading(false);
    }
  };

  const runExport = async (archive: string, kind: GameArchiveKind, item: Record<string, unknown>) => {
    setBusyAction('export');
    setError(null);
    setNotice(null);
    try {
      const result = await exportPicture({
        workspaceId,
        archive,
        kind,
        item,
        permission: true,
        ...(outputFolder.trim() ? { outputFolder: outputFolder.trim() } : {}),
      });
      const data = asRecord(result.result);
      const output = typeof data?.output === 'string' ? data.output : typeof data?.saved_as === 'string' ? data.saved_as : 'the picture';
      setNotice('Saved ' + output);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyAction(null);
    }
  };

  const runExtract = async (archive: string, file: string) => {
    setBusyAction('extract');
    setError(null);
    setNotice(null);
    try {
      const result = await extractFile({
        workspaceId,
        archive,
        file,
        permission: true,
        ...(outputFolder.trim() ? { outputFolder: outputFolder.trim() } : {}),
      });
      const data = asRecord(result.result) ?? {};
      if (typeof data.output === 'string') {
        const extra = typeof data.taken === 'number' ? ' (' + String(data.taken) + ' files' + (typeof data.left === 'number' && data.left > 0 ? ', ' + String(data.left) + ' left for the next run' : '') + ')' : '';
        setNotice('Took files out into ' + data.output + extra);
      } else {
        setNotice('Extracted ' + file + '.');
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyAction(null);
    }
  };

  const askPermission = (request: PendingPermission) => {
    setError(null);
    setNotice(null);
    if (scannedFolder && permittedFolder === scannedFolder) {
      if (request.action === 'picture' && request.item) void runExport(request.archive, request.kind, request.item);
      else if (request.action === 'extract' && request.file) void runExtract(request.archive, request.file);
      return;
    }
    setPending(request);
  };

  const confirmPermission = () => {
    if (!pending) return;
    setPermittedFolder(scannedFolder);
    const action = pending;
    setPending(null);
    if (action.action === 'picture' && action.item) void runExport(action.archive, action.kind, action.item);
    else if (action.action === 'extract' && action.file) void runExtract(action.archive, action.file);
  };

  const visibleRows = useMemo(() => {
    if (!rows) return [];
    const needle = filter.trim().toLowerCase();
    return rows.filter((row) => !needle || rowName(row).toLowerCase().includes(needle)).slice(0, 400);
  }, [rows, filter]);

  const gameInfo = asRecord(profile?.game);
  const gameStack = gameInfo && Array.isArray(gameInfo.stack) ? gameInfo.stack : [];
  const gameNote = asRecord(gameInfo?.found)?.note;

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <Text style={styles.headerTitle}>Game files</Text>
          <Text style={styles.tiny}>See what a game packs and save its pictures or files. Only for games you made, or whose owner lets you.</Text>
        </View>
        <View style={styles.headerActions}>
          <Button label='Home' icon='ChevronLeft' compact ghost onPress={onBack} theme={theme} styles={styles} />
        </View>
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
        {settingsError ? <ErrorNotice message={settingsError} theme={theme} styles={styles} /> : null}
        {deepMode === null && !settingsError ? <Text style={styles.muted}>Checking settings…</Text> : null}
        {deepMode === false ? (
          <Card styles={styles}>
            <View style={styles.row}>
              <Icon name='ShieldAlert' size={22} color={theme.colors.statusWarning} />
              <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>Looking inside needs Deep mode</Text>
            </View>
            <Text style={styles.muted}>Clean room never reads the original's code or files. Deep mode reads them; use it only for software you own or may examine.</Text>
            <Button label={enablingDeep ? 'Turning on…' : 'Turn on Deep mode'} icon='Microscope' primary disabled={enablingDeep} onPress={() => void turnOnDeep()} theme={theme} styles={styles} />
          </Card>
        ) : null}
        {deepMode === true ? (
          <>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Game folder</Text>
              <View style={styles.row}>
                <Field value={folder} onChangeText={setFolder} placeholder='Full path to the game folder, e.g. C:/Games/MyGame' theme={theme} styles={styles} style={{ flex: 1 }} />
                <Button label={scanning ? 'Looking…' : 'Look at folder'} icon='FolderOpen' primary disabled={scanning || !folder.trim()} onPress={() => void scan()} theme={theme} styles={styles} />
              </View>
              <Text style={styles.tiny}>Craft Anything looks for Unreal paks and IoStore containers, Unity assets and bundles, and Godot packs. It looks at most 8 folders deep.</Text>
            </Card>
            {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
            {notice ? (
              <InfoNotice theme={theme} styles={styles}>
                <Text style={styles.body}>{notice}</Text>
              </InfoNotice>
            ) : null}
            {pending ? (
              <Card styles={styles} selected>
                <View style={styles.row}>
                  <Icon name='ShieldCheck' size={20} color={theme.colors.accent} />
                  <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>Do you have permission?</Text>
                </View>
                <Text style={styles.muted}>Only take pictures or files out of games you made, or whose owner allows it. A game's art is usually protected by copyright and by the game's licence.</Text>
                <View style={styles.wrap}>
                  <Button label='I have permission' icon='ShieldCheck' primary compact disabled={busyAction !== null} onPress={confirmPermission} theme={theme} styles={styles} />
                  <Button label='Cancel' compact onPress={() => setPending(null)} theme={theme} styles={styles} />
                </View>
              </Card>
            ) : null}
            {scannedFolder ? (
              <Card styles={styles}>
                <Text style={styles.sectionLabel}>Save location</Text>
                <Field value={outputFolder} onChangeText={setOutputFolder} placeholder='Optional folder inside this workspace (default: game-files-exports)' theme={theme} styles={styles} />
                <Text style={styles.tiny}>Saved inside this workspace so game files stay with your work. The default folder is created for you.</Text>
              </Card>
            ) : null}
            {gameInfo ? (
              <Card styles={styles}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.body, { fontWeight: '700' }]}>{typeof gameInfo.engine === 'string' ? gameInfo.engine : 'Game'}</Text>
                  {typeof gameInfo.bytes === 'number' ? <Badge label={formatBytes(gameInfo.bytes)} theme={theme} styles={styles} /> : null}
                </View>
                {typeof gameNote === 'string' && gameNote ? <Text style={styles.muted}>{gameNote}</Text> : null}
                {gameStack.length > 0 ? (
                  <View style={styles.wrap}>
                    {gameStack.map((item, index) => {
                      const record = asRecord(item);
                      return <Chip key={String(index)} label={typeof record?.name === 'string' ? record.name : String(item)} onPress={() => undefined} theme={theme} styles={styles} />;
                    })}
                  </View>
                ) : null}
                <Text style={styles.tiny}>
                  {typeof gameInfo.files === 'number' ? String(gameInfo.files) + ' files' : ''}
                  {typeof gameInfo.scenes === 'number' && gameInfo.scenes > 0 ? ' · ' + String(gameInfo.scenes) + (gameInfo.scenes === 1 ? ' scene' : ' scenes') : ''}
                </Text>
              </Card>
            ) : null}
            {scannedFolder ? (
              <Card styles={styles}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionLabel}>Archives</Text>
                  <Text style={styles.tiny}>{String(archives.length)}</Text>
                </View>
                {archives.length === 0 ? (
                  <EmptyState icon='Package' title='No game files here' body='No Unreal or Unity archives were found. Pick the folder the game is installed in.' theme={theme} styles={styles} />
                ) : null}
                {archives.map((archive, index) => {
                  const path = typeof archive.path === 'string' ? archive.path : '';
                  const kind = typeof archive.kind === 'string' ? archive.kind : '';
                  const label = kindLabel(kind);
                  const selected = openPath === path;
                  return (
                    <Card
                      key={path || String(index)}
                      styles={styles}
                      selected={selected}
                      onPress={() => void openArchive(archive)}
                      style={{ padding: 12 }}
                    >
                      <View style={styles.rowBetween}>
                        <View style={styles.col}>
                          <Text style={[styles.body, { fontWeight: '700' }]}>{typeof archive.name === 'string' ? archive.name : path}</Text>
                          <Text style={styles.tiny}>{label.label}{typeof archive.size === 'number' ? ' · ' + formatBytes(archive.size) : ''}</Text>
                        </View>
                        {selected ? <Badge label='Open' tone='info' theme={theme} styles={styles} /> : null}
                      </View>
                    </Card>
                  );
                })}
              </Card>
            ) : null}
            {openPath && openKind ? (
              <Card styles={styles}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.body, { fontWeight: '700', flex: 1 }]}>Inside {openPath.split(String.fromCharCode(92)).join('/').split('/').pop()}</Text>
                  {listNote ? <Text style={styles.tiny}>{listNote}</Text> : null}
                </View>
                {openKind === 'unreal_iostore' ? (
                  <Text style={styles.tiny}>Pictures cannot be saved from IoStore containers yet; you can see what is inside.</Text>
                ) : null}
                {openKind === 'unreal_pak' ? (
                  <View style={styles.col}>
                    <Text style={styles.tiny}>Take out a file from the list, or every file under a folder of the pak:</Text>
                    <View style={styles.row}>
                      <Field value={extractFolderPath} onChangeText={setExtractFolderPath} placeholder='Folder inside the pak, ending with /' theme={theme} styles={styles} style={{ flex: 1 }} />
                      <Button
                        label='Extract folder'
                        compact
                        disabled={!extractFolderPath.trim() || busyAction !== null}
                        onPress={() => askPermission({ action: 'extract', archive: openPath, kind: openKind, file: extractFolderPath.trim().endsWith('/') ? extractFolderPath.trim() : extractFolderPath.trim() + '/' })}
                        theme={theme}
                        styles={styles}
                      />
                    </View>
                  </View>
                ) : null}
                <Field value={filter} onChangeText={setFilter} placeholder='Filter by name' theme={theme} styles={styles} />
                {listLoading ? <Text style={styles.muted}>Reading what is inside…</Text> : null}
                {!listLoading && rows && rows.length === 0 ? (
                  <EmptyState icon='Search' title='Nothing to show' body={openKind === 'unreal_iostore' ? '' : 'No matching entries were read.'} theme={theme} styles={styles} />
                ) : null}
                {!listLoading && rows && rows.length > 0 && visibleRows.length === 0 ? <Text style={styles.muted}>Nothing matches the filter.</Text> : null}
                {visibleRows.map((item, index) => {
                  const label = kindLabel(openKind);
                  const name = rowName(item);
                  const detail = rowDetail(item);
                  return (
                    <View key={String(item.path ?? item.path_id ?? index)} style={styles.listItem}>
                      <View style={styles.rowBetween}>
                        <View style={styles.col}>
                          <Text style={styles.mono} numberOfLines={2}>{name}</Text>
                          {detail ? <Text style={styles.tiny}>{detail}</Text> : null}
                        </View>
                        <View style={styles.wrap}>
                          {label.saves ? (
                            <Button
                              label='Save picture'
                              icon='Download'
                              compact
                              disabled={busyAction !== null}
                              onPress={() => askPermission({ action: 'picture', archive: openPath, kind: openKind, item })}
                              theme={theme}
                              styles={styles}
                            />
                          ) : null}
                          {openKind === 'unreal_pak' ? (
                            <Button
                              label='Extract'
                              icon='FileOutput'
                              compact
                              disabled={busyAction !== null}
                              onPress={() => askPermission({ action: 'extract', archive: openPath, kind: openKind, file: typeof item.path === 'string' ? item.path : name })}
                              theme={theme}
                              styles={styles}
                            />
                          ) : null}
                        </View>
                      </View>
                    </View>
                  );
                })}
                {rows && rows.length > visibleRows.length ? <Text style={styles.tiny}>Showing {String(visibleRows.length)} of {String(rows.length)}. Use the filter to find the rest.</Text> : null}
              </Card>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
