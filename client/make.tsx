import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { ScrollView } from '@amble/plugin/client/ui';
import { craftStartMake, type CraftMode, type CraftRun } from '../shared/actions';
import { findUrl, normalizeUrl, urlProblem, type MakeKind } from '../shared/workbench';
import { PicturePicker, type PictureDraft } from './pictures';
import { Agent } from './upstream-panel';
import { Button, Card, Chip, ErrorNotice, Field, Segmented, type CraftStyles } from './ui';

const KINDS: ReadonlyArray<{ value: MakeKind; label: string; blurb: string; icon: string }> = [
  { value: 'website', label: 'A website', blurb: 'Open a site as a visitor and rebuild it.', icon: 'Globe' },
  { value: 'app', label: 'An app', blurb: 'Study an app from outside or inside.', icon: 'AppWindow' },
  { value: 'game', label: 'A game', blurb: 'Rebuild a game or make one like it.', icon: 'Puzzle' },
  { value: 'project', label: 'My project', blurb: 'Work on files you already have, edited in place.', icon: 'FolderOpen' },
  { value: 'fresh', label: 'Start fresh', blurb: 'Make something new from your idea.', icon: 'Sparkles' },
];

const SUGGESTIONS: Record<MakeKind, string[]> = {
  website: ['Recreate this website', 'Recreate it with darker colours'],
  app: ['Make my own version of this app', 'Recreate just its main feature'],
  game: ['Make a game that plays like this', 'Make a simpler version of this game'],
  project: ['Add a dark mode', 'Change the colours and layout'],
  fresh: ['A website for my bakery', 'A simple snake game'],
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function MakeScreen({
  workspaceId,
  theme,
  styles,
  compact,
  initialKind = 'fresh',
  onBack,
  onStarted,
}: {
  workspaceId: string;
  theme: PluginTheme;
  styles: CraftStyles;
  compact: boolean;
  initialKind?: MakeKind;
  onBack: () => void;
  onStarted: (run: CraftRun) => void;
}) {
  const start = useRpc(craftStartMake);
  const [kind, setKind] = useState<MakeKind>(initialKind);
  const [target, setTarget] = useState('');
  const [request, setRequest] = useState('');
  const [mode, setMode] = useState<CraftMode>('clean-room');
  const [existing, setExisting] = useState<'edit' | 'start-from'>('edit');
  const [pictures, setPictures] = useState<PictureDraft[]>([]);
  const [generateAssets, setGenerateAssets] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const websiteTarget = kind === 'website' ? normalizeUrl(target || findUrl(request) || '') : '';
  const targetProblem = kind === 'website' ? urlProblem(target) : null;
  const fromRequest = kind === 'website' && !target.trim() && Boolean(findUrl(request));
  const hasTarget = kind === 'fresh' ? true : kind === 'website' ? Boolean(websiteTarget) && !targetProblem : Boolean(target.trim());
  const ready = request.trim().length > 0 && hasTarget && !targetProblem && !busy;

  const placeholder = useMemo(() => {
    if (kind === 'website') return 'For example: recreate this website';
    if (kind === 'app') return 'For example: the same app, but simpler';
    if (kind === 'project') return 'For example: add a dark mode or change the colours';
    if (kind === 'game') return 'For example: the same game, with a high-score table';
    return 'For example: a website for my bakery';
  }, [kind]);

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const picturePayload = pictures.map((picture) =>
        picture.path ? { name: picture.name, path: picture.path } : { name: picture.name, data: picture.data ?? '' },
      );
      const result = await start({
        workspaceId,
        kind,
        target: kind === 'fresh' ? undefined : target.trim() || undefined,
        request: request.trim(),
        mode,
        ...(kind !== 'website' && picturePayload.length > 0 ? { pictures: picturePayload } : {}),
        ...(kind === 'project' ? { existing } : {}),
        ...(kind === 'game' && generateAssets ? { generateAssets: true } : {}),
      });
      setBusy(false);
      onStarted(result.run);
    } catch (failure) {
      setBusy(false);
      setError(errorText(failure));
    }
  };

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <Text style={styles.headerTitle}>Make your own version</Text>
          <Text style={styles.tiny}>Choose what to recreate, say what you want, then start.</Text>
        </View>
        <View style={styles.headerActions}>
          <Button label='Home' icon='ChevronLeft' compact ghost onPress={onBack} theme={theme} styles={styles} />
        </View>
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
        <Card styles={styles}>
          <Text style={styles.sectionLabel}>1 · What do you want to recreate?</Text>
          <View style={styles.wrap}>
            {KINDS.map((item) => (
              <Card key={item.value} styles={styles} selected={kind === item.value} onPress={() => setKind(item.value)} style={{ flexGrow: 1, minWidth: compact ? 140 : 190, padding: 12 }}>
                <Text style={[styles.body, { fontWeight: '700', color: kind === item.value ? theme.colors.accent : theme.colors.foreground }]}>{item.label}</Text>
                <Text style={styles.tiny}>{item.blurb}</Text>
              </Card>
            ))}
          </View>

          {kind === 'website' ? (
            <View style={styles.col}>
              <Text style={styles.body}>Type the website address:</Text>
              <Field value={target} onChangeText={setTarget} placeholder='example.com' theme={theme} styles={styles} />
              {fromRequest ? <Text style={styles.tiny}>From your request: {String(findUrl(request))}</Text> : null}
              {targetProblem ? <Text style={styles.danger}>{targetProblem}</Text> : null}
            </View>
          ) : null}

          {kind === 'app' || kind === 'game' || kind === 'project' ? (
            <View style={styles.col}>
              <Text style={styles.body}>
                {kind === 'game'
                  ? 'Game file or folder on this computer:'
                  : kind === 'project'
                    ? 'Your project folder inside this workspace:'
                    : 'App file or folder on this computer:'}
              </Text>
              <Field value={target} onChangeText={setTarget} placeholder={compact ? 'Full path' : 'For example: C:/Projects/MyApp or /Users/me/Projects/MyApp'} theme={theme} styles={styles} />
              <Text style={styles.tiny}>
                {kind === 'project'
                  ? 'Pick a project folder inside this workspace. Your files stay yours; your Amble agent works in that folder.'
                  : 'Clean room studies it from outside (for example pictures of its window). Deep mode lets the agent read its files; use Deep only for software you own or may examine.'}
              </Text>
              {kind === 'project' ? (
                <View style={styles.col}>
                  <Text style={styles.body}>Files already in this folder</Text>
                  <Segmented
                    options={[
                      { value: 'edit', label: 'Edit them in place' },
                      { value: 'start-from', label: 'Build beside them' },
                    ]}
                    value={existing}
                    onChange={setExisting}
                    theme={theme}
                    styles={styles}
                  />
                  <Text style={styles.tiny}>
                    {existing === 'edit'
                      ? 'These files are the app: the builder edits them in place.'
                      : 'They are material to start from: the builder reads them and builds the app in an app folder beside them.'}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {kind !== 'project' ? (
            <>
              <View style={styles.divider} />
              <Text style={styles.sectionLabel}>How closely may the original be looked at?</Text>
              <Segmented
                options={[
                  { value: 'clean-room', label: 'Clean room', icon: 'Shield' },
                  { value: 'deep', label: 'Deep mode', icon: 'ShieldAlert' },
                ]}
                value={mode}
                onChange={setMode}
                theme={theme}
                styles={styles}
              />
              <Text style={styles.tiny}>
                {mode === 'deep'
                  ? 'Deep mode reads the original code, files and page source. Use it only for software you own or may examine.'
                  : 'Clean room never reads inside the original. Websites open as a visitor; apps and games are observed from outside.'}
              </Text>
            </>
          ) : (
            <Text style={styles.tiny}>There is no original to choose Clean room or Deep for: your own files in the folder are edited in place.</Text>
          )}

          {kind === 'game' ? (
            <View style={styles.col}>
              <Chip
                label={generateAssets ? 'Generated pictures and models: on' : 'Generate custom pictures and models (optional)'}
                selected={generateAssets}
                onPress={() => setGenerateAssets((value) => !value)}
                theme={theme}
                styles={styles}
              />
              <Text style={styles.tiny}>Off unless you turn it on. It is paid per asset within the project budget, using the configured asset provider; no API key is entered here. You can change it later on the project page.</Text>
            </View>
          ) : null}

          <View style={styles.divider} />
          <Text style={styles.sectionLabel}>2 · Say what you want</Text>
          <Field value={request} onChangeText={setRequest} placeholder={placeholder} multiline theme={theme} styles={styles} />
          {!request.trim() ? (
            <View style={styles.wrap}>
              {SUGGESTIONS[kind].map((suggestion) => (
                <Chip key={suggestion} label={suggestion} onPress={() => setRequest(suggestion)} theme={theme} styles={styles} />
              ))}
            </View>
          ) : null}

          {kind !== 'website' ? (
            <>
              <View style={styles.divider} />
              <Text style={styles.sectionLabel}>{kind === 'project' ? 'Pictures (optional)' : 'Pictures of the original (optional)'}</Text>
              <PicturePicker pictures={pictures} onChange={setPictures} placeholder={compact ? 'Picture path' : 'Or a picture path on this computer'} theme={theme} styles={styles} />
            </>
          ) : null}

          <View style={styles.divider} />
          <Text style={styles.sectionLabel}>Built by</Text>
          <Agent />
          <Text style={styles.tiny}>Builds use this Amble agent under its own permissions. Every agent permission request stays in its chat in Amble for you to answer.</Text>

          {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
          <View style={styles.rowBetween}>
            <Text style={styles.tiny}>
              {!request.trim() ? 'Say what you want first.' : !hasTarget ? (kind === 'website' ? 'Enter a website address first.' : 'Choose the app or game first.') : 'Saved under craft-anything in this workspace.'}
            </Text>
            <Button label={busy ? 'Starting…' : 'Start'} icon='Sparkles' primary disabled={!ready} onPress={() => void submit()} theme={theme} styles={styles} />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}
