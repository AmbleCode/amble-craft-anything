import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { useRpc } from '@amble/plugin/client';
import { ScrollView } from '@amble/plugin/client/ui';
import {
  craftEnginesInstall,
  craftEnginesList,
  craftEnginesOpenApp,
  craftPluginsAdd,
  craftPluginsList,
  craftPluginsRefresh,
  craftPluginsRemove,
  craftSettingsGet,
  craftSettingsSet,
  type CraftStatus,
} from '../shared/actions';
import { asRecord } from '../shared/workbench';
import { Agent, Install } from './upstream-panel';
import { Badge, Button, Card, Chip, ErrorNotice, Field, InfoNotice, Segmented, type CraftStyles } from './ui';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const TABS = [
  { value: 'general', label: 'General' },
  { value: 'safety', label: 'Safety' },
  { value: 'engines', label: 'Engines' },
  { value: 'builds', label: 'Builds' },
  { value: 'plugins', label: 'Plugins' },
  { value: 'about', label: 'About' },
] as const;
type Tab = (typeof TABS)[number]['value'];

interface ConfirmState {
  title: string;
  body: string;
  label: string;
  run: () => Promise<void>;
}

function Row({ title, hint, children, styles }: { title: string; hint?: string; children: ReactNode; styles: CraftStyles }) {
  return (
    <View style={styles.col}>
      <Text style={[styles.body, { fontWeight: '600' }]}>{title}</Text>
      {hint ? <Text style={styles.tiny}>{hint}</Text> : null}
      {children}
    </View>
  );
}

function OnOff({ value, onChange, disabled, labelOn, labelOff, theme, styles }: { value: boolean; onChange: (next: boolean) => void; disabled?: boolean; labelOn?: string; labelOff?: string; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <Segmented
      options={[
        { value: 'on', label: labelOn ?? 'On' },
        { value: 'off', label: labelOff ?? 'Off' },
      ]}
      value={value ? 'on' : 'off'}
      onChange={(next) => {
        if (!disabled) onChange(next === 'on');
      }}
      theme={theme}
      styles={styles}
    />
  );
}

function NumberSetting({
  label,
  hint,
  value,
  min,
  max,
  suffix,
  onSave,
  disabled,
  theme,
  styles,
}: {
  label: string;
  hint?: string;
  value: number | null;
  min: number;
  max: number;
  suffix?: string;
  onSave: (value: number) => Promise<void>;
  disabled?: boolean;
  theme: PluginTheme;
  styles: CraftStyles;
}) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  useEffect(() => {
    setDraft(value === null ? '' : String(value));
  }, [value]);
  const parsed = Number(draft.trim());
  const valid = draft.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max;
  return (
    <Row title={label} hint={hint} styles={styles}>
      <View style={styles.row}>
        <Field value={draft} onChangeText={setDraft} placeholder={suffix ? 'Number ' + suffix : 'Number'} theme={theme} styles={styles} style={{ minWidth: 100, flexGrow: 0 }} />
        <Button label='Save' compact disabled={!valid || disabled || parsed === value} onPress={() => void onSave(parsed)} theme={theme} styles={styles} />
      </View>
    </Row>
  );
}

export function SettingsScreen({
  status,
  onStatusChange,
  theme,
  styles,
  compact,
  onBack,
  onOpenFull,
}: {
  status: CraftStatus;
  onStatusChange: (status: CraftStatus) => void;
  theme: PluginTheme;
  styles: CraftStyles;
  compact: boolean;
  onBack: () => void;
  onOpenFull: () => void;
}) {
  const settingsGet = useRpc(craftSettingsGet);
  const settingsSet = useRpc(craftSettingsSet);
  const enginesList = useRpc(craftEnginesList);
  const enginesInstall = useRpc(craftEnginesInstall);
  const enginesOpenApp = useRpc(craftEnginesOpenApp);
  const pluginsList = useRpc(craftPluginsList);
  const pluginsAdd = useRpc(craftPluginsAdd);
  const pluginsRemove = useRpc(craftPluginsRemove);
  const pluginsRefresh = useRpc(craftPluginsRefresh);
  const [tab, setTab] = useState<Tab>('general');
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [settingsPath, setSettingsPath] = useState('');
  const [engines, setEngines] = useState<Record<string, unknown> | null>(null);
  const [plugins, setPlugins] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [pluginId, setPluginId] = useState('');
  const [pluginName, setPluginName] = useState('');
  const [pluginMode, setPluginMode] = useState<'command' | 'url'>('command');
  const [pluginCommand, setPluginCommand] = useState('');
  const [pluginArgs, setPluginArgs] = useState('');
  const [pluginUrl, setPluginUrl] = useState('');

  const loadSettings = useCallback(async () => {
    try {
      const result = await settingsGet({});
      setSettings(asRecord(result.settings));
      setSettingsPath(result.path);
      setError(null);
    } catch (failure) {
      setError(errorText(failure));
    }
  }, [settingsGet]);

  const loadEngines = useCallback(async () => {
    setBusy('engines-load');
    try {
      const result = await enginesList({});
      setEngines(asRecord(result.result));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  }, [enginesList]);

  const loadPlugins = useCallback(async () => {
    try {
      const result = await pluginsList({});
      const data = asRecord(result.result);
      const list = data && Array.isArray(data.plugins) ? data.plugins : [];
      setPlugins(list.filter((item): item is Record<string, unknown> => Boolean(asRecord(item))).map((item) => asRecord(item) as Record<string, unknown>));
    } catch (failure) {
      setError(errorText(failure));
    }
  }, [pluginsList]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (tab === 'engines' && !engines) void loadEngines();
    if (tab === 'plugins') void loadPlugins();
  }, [tab, engines, loadEngines, loadPlugins]);

  const change = async (key: string, value: unknown) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await settingsSet({ key, value: value as never });
      await loadSettings();
      if (key.startsWith('deep_mode') || key.startsWith('engines.')) await loadEngines();
      setNotice('Saved.');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const runConfirmed = async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    setBusy('confirm');
    setError(null);
    setNotice(null);
    try {
      await action.run();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const askInstall = (engine: string, name: string, special?: string) => {
    setConfirm({
      title: 'Install ' + name + '?',
      body:
        special ??
        'Craft Anything downloads ' + name + ' into its own engine folder and checks it against its published SHA-256 when one is available. This uses the network and disk space. Nothing else on this computer changes.',
      label: 'Download and install',
      run: async () => {
        await enginesInstall({ engine, confirm: true });
        setNotice(name + ' is ready.');
        await loadEngines();
      },
    });
  };

  const askRefreshPlugins = (id?: string) => {
    setConfirm({
      title: 'Refresh plugin tools?',
      body: "Craft Anything starts the plugin's program (or reaches its server) and reads its tool list. This runs code from the plugin.",
      label: 'Refresh tools',
      run: async () => {
        await pluginsRefresh({ ...(id ? { id } : {}), confirm: true });
        setNotice('Plugin tools refreshed. New tools are offered from the next start.');
        await loadPlugins();
      },
    });
  };

  const submitPlugin = async () => {
    setBusy('plugin-add');
    setError(null);
    setNotice(null);
    try {
      const args = pluginMode === 'command' ? pluginArgs.split(String.fromCharCode(10)).map((line) => line.trim()).filter(Boolean) : undefined;
      await pluginsAdd({
        id: pluginId.trim(),
        ...(pluginName.trim() ? { name: pluginName.trim() } : {}),
        ...(pluginMode === 'command' ? { command: pluginCommand.trim(), args: args ?? [] } : { url: pluginUrl.trim() }),
      });
      setNotice('Plugin added. It asks before each call.');
      setPluginId('');
      setPluginName('');
      setPluginCommand('');
      setPluginArgs('');
      setPluginUrl('');
      await loadPlugins();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const s = settings ?? {};
  const build = asRecord(s.build) ?? {};
  const enginesSettings = asRecord(s.engines) ?? {};
  const ghidraSettings = asRecord(enginesSettings.ghidra) ?? {};
  const assetSettings = asRecord(s.assets) ?? {};
  const autoMode = s.auto_mode === true;
  const questionsSetting = typeof s.questions === 'string' ? s.questions : null;
  const effectiveQuestions = questionsSetting ?? (autoMode ? 'decide' : 'ask');
  const deepMode = s.deep_mode === true;
  const ghidraMemory = typeof ghidraSettings.memory_gb === 'number' ? ghidraSettings.memory_gb : null;
  const engineRows = engines && Array.isArray(engines.engines) ? engines.engines : [];
  const gameEngineRows = engines && Array.isArray(engines.game_engines) ? engines.game_engines : [];
  const ghidra = engineRows.map(asRecord).find((row) => row?.id === 'ghidra');
  const ghidraState = typeof ghidra?.state === 'string' ? ghidra.state : 'not_found';

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <Text style={styles.headerTitle}>Settings</Text>
          <Text style={styles.tiny}>General, safety, engines, builds, plugins and about</Text>
        </View>
        <View style={styles.headerActions}>
          <Button label='Home' icon='ChevronLeft' compact ghost onPress={onBack} theme={theme} styles={styles} />
        </View>
      </View>
      <View style={styles.tabBar}>
        {TABS.map((item) => (
          <Chip key={item.value} label={item.label} selected={tab === item.value} onPress={() => setTab(item.value)} theme={theme} styles={styles} />
        ))}
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={compact ? styles.compactPage : styles.page}>
        {error ? <ErrorNotice message={error} theme={theme} styles={styles} /> : null}
        {notice ? (
          <InfoNotice theme={theme} styles={styles}>
            <Text style={styles.body}>{notice}</Text>
          </InfoNotice>
        ) : null}
        {confirm ? (
          <Card styles={styles} selected>
            <Text style={[styles.body, { fontWeight: '700' }]}>{confirm.title}</Text>
            <Text style={styles.muted}>{confirm.body}</Text>
            <View style={styles.wrap}>
              <Button label={confirm.label} primary compact disabled={busy !== null} onPress={() => void runConfirmed()} theme={theme} styles={styles} />
              <Button label='Cancel' compact onPress={() => setConfirm(null)} theme={theme} styles={styles} />
            </View>
          </Card>
        ) : null}
        {tab === 'general' ? (
          <>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Build agent</Text>
              <Agent />
              <Text style={styles.tiny}>Builds use the Amble agent chosen here, under its own permissions. Every permission request is answered by you in that agent chat in Amble; Craft Anything never answers them itself.</Text>
            </Card>
            {settings ? (
              <Card styles={styles}>
                <Text style={styles.sectionLabel}>General</Text>
                <Row title='Mode' hint='Simple: say what you want and it is handled. Advanced: every tool, the evidence and the logs.' styles={styles}>
                  <Segmented
                    options={[
                      { value: 'beginner', label: 'Simple' },
                      { value: 'experienced', label: 'Advanced' },
                    ]}
                    value={s.mode === 'beginner' ? 'beginner' : 'experienced'}
                    onChange={(next) => void change('mode', next)}
                    theme={theme}
                    styles={styles}
                  />
                </Row>
                <Row title='Check for a new version' hint='When the app opens, check quietly for a newer Craft Anything. The request carries no personal information, but its server sees connection metadata such as your public IP address.' styles={styles}>
                  <OnOff value={s.check_for_updates === true} disabled={busy !== null} onChange={(next) => void change('check_for_updates', next)} theme={theme} styles={styles} />
                </Row>
                <Text style={styles.tiny}>Settings file: {settingsPath || 'config.toml in the add-on data folder'}</Text>
              </Card>
            ) : (
              <Text style={styles.muted}>Loading settings…</Text>
            )}
          </>
        ) : null}
        {tab === 'safety' && settings ? (
          <>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Safety</Text>
              <Row title='Ask before running anything' hint='Tools that run code from a target or change a phone always ask first, unless you allowed them for a project.' styles={styles}>
                <OnOff value={s.ask_before_running !== false} labelOn='Ask first' labelOff='Run without asking' disabled={busy !== null} onChange={(next) => void change('ask_before_running', next)} theme={theme} styles={styles} />
              </Row>
              {s.ask_before_running === false ? <Text style={styles.danger}>Tools may now run code from what you open without asking. Turn this back on unless you are sure.</Text> : null}
              <View style={styles.divider} />
              <Row
                title='Auto mode'
                hint='Builds keep going without stopping to ask you before an action. The builder still never deletes outside its project, changes system settings or publishes anything, and stays within each project asset budget.'
                styles={styles}
              >
                <OnOff value={autoMode} labelOn='Keep going without asking' labelOff='Ask before actions' disabled={busy !== null} onChange={(next) => void change('auto_mode', next)} theme={theme} styles={styles} />
              </Row>
              <Text style={styles.tiny}>
                {autoMode
                  ? 'Auto mode is on: approvals left on Default allow what can be undone and refuse what cannot; builder questions left on Default decide themselves and say what they chose.'
                  : 'Auto mode is off: approvals left on Default ask you before actions, and builder questions left on Default wait for your answer.'}
              </Text>
              <View style={styles.divider} />
              <Row title="The builder's questions" hint='When the builder needs a choice made: show it to you and wait, or let it decide and say what it chose. Each project can choose for itself under its prompt box.' styles={styles}>
                <Segmented
                  options={[
                    { value: 'ask', label: 'Ask me' },
                    { value: 'decide', label: 'Decide yourself' },
                  ]}
                  value={effectiveQuestions === 'decide' ? 'decide' : 'ask'}
                  onChange={(next) => void change('questions', next)}
                  theme={theme}
                  styles={styles}
                />
                <Text style={styles.tiny}>{questionsSetting ? 'Set for all projects that do not choose their own.' : 'Following Auto mode until you choose.'}</Text>
              </Row>
              <View style={styles.divider} />
              <Row title='Study apps by running them' hint='When you rebuild an app or game, start it once to picture its window and compare the rebuild with it. It runs that program.' styles={styles}>
                <OnOff value={s.runtime_study === true} labelOn='Run to study' disabled={busy !== null} onChange={(next) => void change('runtime_study', next)} theme={theme} styles={styles} />
              </Row>
            </Card>
          </>
        ) : null}
        {tab === 'engines' ? (
          <>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Look inside</Text>
              <Row title='Clean room / Deep' hint='Clean room never reads the original code, files or page source: it works from what you can see. Deep reads them with every tool, and with Ghidra when installed. Every finding records which was used.' styles={styles}>
                <Segmented
                  options={[
                    { value: 'clean-room', label: 'Clean room' },
                    { value: 'deep', label: 'Deep' },
                  ]}
                  value={deepMode ? 'deep' : 'clean-room'}
                  onChange={(next) => void change('deep_mode', next === 'deep')}
                  theme={theme}
                  styles={styles}
                />
              </Row>
            </Card>
            <Card styles={styles}>
              <View style={styles.rowBetween}>
                <Text style={styles.sectionLabel}>Ghidra</Text>
                <Button label='Refresh' icon='RefreshCw' compact disabled={busy === 'engines-load'} onPress={() => void loadEngines()} theme={theme} styles={styles} />
              </View>
              <Text style={styles.tiny}>Adds its decompiler to Deep mode. Craft Anything can download and set it up for you.</Text>
              {ghidra ? (
                <View style={styles.col}>
                  <View style={styles.wrap}>
                    <Badge
                      label={ghidraState === 'ready' || ghidraState === 'legacy' ? 'Installed' : ghidraState === 'java_too_old' ? 'Needs newer Java' : ghidraState === 'incomplete' ? 'Install incomplete' : ghidraState === 'unsupported_version' ? 'Unsupported version' : 'Not installed'}
                      tone={ghidraState === 'ready' || ghidraState === 'legacy' ? 'success' : 'warning'}
                      theme={theme}
                      styles={styles}
                    />
                    {typeof ghidra.version === 'string' ? <Text style={styles.tiny}>Version {ghidra.version}</Text> : null}
                  </View>
                  {typeof ghidra.found === 'string' && ghidra.found ? <Text style={styles.monoMuted}>{ghidra.found}</Text> : null}
                  {ghidraState === 'ready' ? <Text style={styles.muted}>Deep mode now decompiles with Ghidra. The first look at a large program can take several minutes.</Text> : null}
                  {ghidraState === 'legacy' ? <Button label='Get Ghidra upgrade' icon='Download' compact onPress={() => askInstall('ghidra', 'Ghidra', 'An older Ghidra is installed and still works. Craft Anything can bring the newer Ghidra and the Java runtime it needs in beside it, in its own folder. Nothing else on your computer changes.')} theme={theme} styles={styles} /> : null}
                  {ghidraState !== 'ready' && ghidraState !== 'legacy' ? (
                    <View style={styles.wrap}>
                      <Button label='Get Ghidra' icon='Download' compact disabled={ghidra.installable_here === false} onPress={() => askInstall('ghidra', 'Ghidra', 'Craft Anything can download Ghidra and the Java runtime it needs, check both against their publisher checksums, and set them up in its own folder. Nothing else on your computer changes.')} theme={theme} styles={styles} />
                      {ghidra.installable_here === false ? <Text style={styles.tiny}>Install Ghidra from its release page, then choose its folder in the full panel.</Text> : null}
                    </View>
                  ) : null}
                  <Text style={styles.tiny}>Without it, Deep mode uses Craft Anything own decompiler, which is rougher.</Text>
                </View>
              ) : <Text style={styles.muted}>{busy === 'engines-load' ? 'Looking at this computer…' : 'Open this tab again to look for Ghidra.'}</Text>}
              <View style={styles.divider} />
              <Row title='Memory for Ghidra' hint='More memory makes Ghidra first look at a big program faster; leave some for the rest of the computer. Used from the next time Ghidra starts.' styles={styles}>
                <Segmented
                  options={[
                    { value: 'auto', label: 'Automatic' },
                    { value: 'custom', label: 'Custom' },
                  ]}
                  value={ghidraMemory === null ? 'auto' : 'custom'}
                  onChange={(next) => void change('engines.ghidra.memory_gb', next === 'custom' ? 4 : null)}
                  theme={theme}
                  styles={styles}
                />
               <View>
                {ghidraMemory === null ? <Text style={styles.tiny}>Half of this computer memory, up to 31 GB.</Text> : (
                  <NumberSetting label='Ghidra memory (GB)' value={ghidraMemory} min={1} max={31} suffix='GB' disabled={busy !== null} onSave={(value) => change('engines.ghidra.memory_gb', value)} theme={theme} styles={styles} />
                )}
                </View>
              </Row>
            </Card>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Game engines</Text>
              <Text style={styles.tiny}>Unity and Unreal need their vendors installers and accounts; on Windows Craft Anything can download and open the installer for you. Godot can be installed into Craft Anything own folder.</Text>
              {gameEngineRows.map((value) => {
                const row = asRecord(value);
                if (!row) return null;
                const id = typeof row.id === 'string' ? row.id : '';
                const name = typeof row.name === 'string' ? row.name : id;
                const ready = row.ready === true;
                const found = asRecord(row.found);
                return (
                  <View key={id} style={styles.cardSoft}>
                    <View style={styles.rowBetween}>
                      <View style={styles.col}>
                        <Text style={[styles.body, { fontWeight: '700' }]}>{name}</Text>
                        <Text style={styles.tiny}>{typeof found?.version === 'string' && found.version ? 'Version ' + found.version : typeof row.needs === 'string' ? row.needs : ''}</Text>
                      </View>
                      {ready ? <Badge label='Ready' tone='success' theme={theme} styles={styles} /> : <Badge label='Not ready' tone='warning' theme={theme} styles={styles} />}
                    </View>
                    {!ready && id !== 'rust' ? (
                      <View style={styles.wrap}>
                        <Button
                          label={id === 'unity' ? 'Get Unity Hub' : id === 'unreal' ? 'Get Epic Games Launcher' : 'Get ' + name}
                          icon='Download'
                          compact
                          disabled={busy !== null}
                          onPress={() => askInstall(id, name === 'Godot' ? 'Godot' : name, id === 'unity' ? 'Craft Anything downloads the Unity Hub installer from Unity, checks its publisher and opens it for you to sign in and install the Unity Editor.' : id === 'unreal' ? 'Craft Anything downloads the Epic Games Launcher installer from Epic, checks its publisher and opens it for you to sign in and install Unreal Engine.' : undefined)}
                          theme={theme}
                          styles={styles}
                        />
                        {id === 'unity' || id === 'unreal' ? (
                          <Button
                            label={id === 'unity' ? 'Open Unity Hub' : 'Open Epic Games Launcher'}
                            compact
                            disabled={busy !== null}
                            onPress={() => {
                              void (async () => {
                                try {
                                  await enginesOpenApp({ app: id === 'unity' ? 'unity_hub' : 'epic_launcher' });
                                  setNotice(name + ' opened.');
                                } catch (failure) {
                                  setError(errorText(failure));
                                }
                              })();
                            }}
                            theme={theme}
                            styles={styles}
                          />
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </Card>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Other engines</Text>
              {engineRows.map((value) => {
                const row = asRecord(value);
                if (!row || row.id === 'ghidra') return null;
                const id = typeof row.id === 'string' ? row.id : '';
                const name = typeof row.name === 'string' ? row.name : id;
                const found = typeof row.found === 'string' ? row.found : '';
                return (
                  <View key={id} style={styles.listItem}>
                    <View style={styles.rowBetween}>
                      <View style={styles.col}>
                        <Text style={styles.body}>{name}</Text>
                        <Text style={styles.tiny}>{typeof row.needed_for === 'string' ? row.needed_for : ''}</Text>
                        {found ? <Text style={styles.monoMuted} numberOfLines={1}>{found}</Text> : null}
                      </View>
                      {found ? <Badge label='Installed' tone='success' theme={theme} styles={styles} /> : <Badge label='Not found' theme={theme} styles={styles} />}
                    </View>
                    {!found && row.installable_here === true ? (
                      <Button label={'Install ' + name} icon='Download' compact disabled={busy !== null} onPress={() => askInstall(id, name)} theme={theme} styles={styles} />
                    ) : null}
                  </View>
                );
              })}
            </Card>
          </>
        ) : null}
        {tab === 'builds' && settings ? (
          <Card styles={styles}>
            <Text style={styles.sectionLabel}>Builds</Text>
            <NumberSetting label='Good enough' hint='How alike a rebuild must look to the original before refining stops.' value={typeof build.good_enough === 'number' ? build.good_enough : null} min={50} max={100} suffix='%' disabled={busy !== null} onSave={(value) => change('build.good_enough', value)} theme={theme} styles={styles} />
            <NumberSetting label='Refining rounds' hint='At most this many rounds of fixes after the first build.' value={typeof build.max_rounds === 'number' ? build.max_rounds : null} min={0} max={20} disabled={busy !== null} onSave={(value) => change('build.max_rounds', value)} theme={theme} styles={styles} />
            <NumberSetting label='Website pages' hint='Other pages of a website studied and compared besides the one you gave.' value={typeof build.max_pages === 'number' ? build.max_pages : null} min={0} max={100} disabled={busy !== null} onSave={(value) => change('build.max_pages', value)} theme={theme} styles={styles} />
            <NumberSetting label='Builds at once' hint='How many projects may build at the same time. More wait their turn.' value={typeof build.parallel === 'number' ? build.parallel : null} min={1} max={8} disabled={busy !== null} onSave={(value) => change('build.parallel', value)} theme={theme} styles={styles} />
            <Row title='Accessibility floor' hint='Websites: every page must give its controls a name, its pictures an alt attribute and say its language, even where the original does not.' styles={styles}>
              <OnOff value={build.a11y_floor === true} labelOn='Hold to the floor' disabled={busy !== null} onChange={(next) => void change('build.a11y_floor', next)} theme={theme} styles={styles} />
            </Row>
            <NumberSetting label='Command time limit' hint='A builder command that names no limit stops after 20 minutes, or this limit if lower; it may ask for up to this, at most 8 hours (480 minutes). New and existing projects use it unless the project sets its own.' value={typeof build.command_limit_minutes === 'number' ? build.command_limit_minutes : null} min={1} max={480} suffix='min' disabled={busy !== null} onSave={(value) => change('build.command_limit_minutes', value)} theme={theme} styles={styles} />
            <Row title='Spending limit for new projects' hint='A build stops and asks once API keys were billed this much for it. Only builds billed to an API key count. Each project keeps its own once created.' styles={styles}>
              <OnOff value={typeof build.spending_limit_usd === 'number'} labelOn='Stop at a limit' labelOff='No limit' disabled={busy !== null} onChange={(next) => void change('build.spending_limit_usd', next ? 5 : null)} theme={theme} styles={styles} />
              {typeof build.spending_limit_usd === 'number' ? (
                <NumberSetting label='Limit (USD)' value={build.spending_limit_usd} min={0} max={10000} suffix='$' disabled={busy !== null} onSave={(value) => change('build.spending_limit_usd', value)} theme={theme} styles={styles} />
              ) : null}
            </Row>
            <Row title='Show the limits before a new project first build' hint='A card names the limits a new project will use, and its build starts when you pick Start. Off, the build feed names them instead.' styles={styles}>
              <OnOff value={build.limits_before_first_build === true} labelOn='Show the card' disabled={busy !== null} onChange={(next) => void change('build.limits_before_first_build', next)} theme={theme} styles={styles} />
            </Row>
            <Text style={styles.sectionLabel}>Generated art (games)</Text>
            <Text style={styles.tiny}>Pictures and 3D models are made with the configured asset provider; Craft Anything has no separate AI provider or API key screen here.</Text>
            <NumberSetting label='Budget for a new project' hint='What a new game may spend on generated pictures and 3D models before you are asked. Each project keeps its own.' value={typeof assetSettings.budget_usd === 'number' ? assetSettings.budget_usd : null} min={0} max={10000} suffix='$' disabled={busy !== null} onSave={(value) => change('assets.budget_usd', value)} theme={theme} styles={styles} />
          </Card>
        ) : null}
        {tab === 'plugins' ? (
          <>
            <Card styles={styles}>
              <View style={styles.rowBetween}>
                <Text style={styles.sectionLabel}>Plugins</Text>
                <Button label='Refresh plugins' icon='RefreshCw' compact disabled={busy !== null} onPress={() => askRefreshPlugins()} theme={theme} styles={styles} />
              </View>
              <Text style={styles.tiny}>External MCP servers offered as Craft Anything tools. Plugins added here always ask before each call.</Text>
              {plugins.length === 0 ? <Text style={styles.muted}>No plugins yet.</Text> : null}
              {plugins.map((plugin) => {
                const id = typeof plugin.id === 'string' ? plugin.id : '';
                const tools = Array.isArray(plugin.cached_tools) ? plugin.cached_tools : [];
                return (
                  <View key={id} style={styles.cardSoft}>
                    <View style={styles.rowBetween}>
                      <View style={styles.col}>
                        <Text style={[styles.body, { fontWeight: '700' }]}>{typeof plugin.name === 'string' ? plugin.name : id}</Text>
                        <Text style={styles.tiny}>{id} · {typeof plugin.kind === 'string' ? plugin.kind : 'mcp'}{plugin.remote === true ? ' · remote' : ''} · {String(tools.length)} cached tools</Text>
                        {typeof plugin.runs === 'string' ? <Text style={styles.monoMuted} numberOfLines={1}>{plugin.runs}</Text> : null}
                        {typeof plugin.problem === 'string' && plugin.problem ? <Text style={styles.danger}>{plugin.problem}</Text> : null}
                      </View>
                      {plugin.enabled === false ? <Badge label='Off' theme={theme} styles={styles} /> : <Badge label='On' tone='success' theme={theme} styles={styles} />}
                    </View>
                    <View style={styles.wrap}>
                      <Button label='Refresh tools' icon='RefreshCw' compact disabled={busy !== null} onPress={() => askRefreshPlugins(id)} theme={theme} styles={styles} />
                      <Button
                        label='Remove'
                        icon='Trash2'
                        compact
                        disabled={busy !== null}
                        onPress={() => {
                          void (async () => {
                            setBusy('plugin-remove');
                            setError(null);
                            try {
                              await pluginsRemove({ id });
                              setNotice('Removed ' + id + '.');
                              await loadPlugins();
                            } catch (failure) {
                              setError(errorText(failure));
                            } finally {
                              setBusy(null);
                            }
                          })();
                        }}
                        theme={theme}
                        styles={styles}
                      />
                    </View>
                  </View>
                );
              })}
            </Card>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Add a plugin</Text>
              <Field value={pluginId} onChangeText={setPluginId} placeholder='Id, lower-case letters, digits and _' theme={theme} styles={styles} />
              <Field value={pluginName} onChangeText={setPluginName} placeholder='Name (optional)' theme={theme} styles={styles} />
              <Segmented options={[{ value: 'command', label: 'Local command' }, { value: 'url', label: 'Remote URL' }]} value={pluginMode} onChange={setPluginMode} theme={theme} styles={styles} />
              {pluginMode === 'command' ? (
                <>
                  <Field value={pluginCommand} onChangeText={setPluginCommand} placeholder='Command (on PATH, or a full path)' theme={theme} styles={styles} />
                  <Field value={pluginArgs} onChangeText={setPluginArgs} placeholder='Arguments, one per line (optional)' multiline theme={theme} styles={styles} />
                </>
              ) : (
                <Field value={pluginUrl} onChangeText={setPluginUrl} placeholder='https://server/mcp' theme={theme} styles={styles} />
              )}
              <Button
                label={busy === 'plugin-add' ? 'Adding…' : 'Add plugin'}
                icon='Plus'
                primary
                compact
                disabled={busy !== null || !pluginId.trim() || (pluginMode === 'command' ? !pluginCommand.trim() : !pluginUrl.trim())}
                onPress={() => void submitPlugin()}
                theme={theme}
                styles={styles}
              />
              <Text style={styles.tiny}>A command program must be on this computer; a remote server should be https (or http on this computer). Added plugins always ask before each call.</Text>
            </Card>
          </>
        ) : null}
        {tab === 'about' ? (
          <>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>About Craft Anything</Text>
              <Text style={styles.body}>Version {status.version ?? status.expectedVersion}</Text>
              <Text style={styles.tiny}>Panel program: {status.path ?? 'not installed'}{status.source ? ' (' + status.source + ')' : ''}</Text>
              <Text style={styles.muted}>Providers and sign-ins are Amble own; this add-on has no separate AI provider, API key or sign-in screens.</Text>
            </Card>
            <Card styles={styles}>
              <Text style={styles.sectionLabel}>Panel program</Text>
              <Install status={status} onChange={onStatusChange} theme={theme} />
              <Text style={styles.tiny}>The add-on verifies the downloaded panel archive checksum before use. The native interface covers study, build, check, workbench, game files, pins, pictures, previews, engines and settings; the full upstream panel stays available as a debug escape hatch.</Text>
              <Button label='Open full Craft Anything panel' icon='PanelRight' onPress={onOpenFull} theme={theme} styles={styles} />
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
