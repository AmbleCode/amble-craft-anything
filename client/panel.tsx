import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  useRpc,
  useSettings,
  usePaseo,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  type SettingsInputHandle,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import {
  CRAFT_LABEL,
  craftInstall,
  craftRemove,
  craftStatus,
  type CraftStatus,
} from "../shared/actions";
import { agentChoices } from "../shared/agents";
import { buildCraftPrompt, type CraftKind } from "../shared/prompt";
import { craftSettings } from "../shared/settings";
import { Inspector } from "./inspector";
import { EmptyState, Panel, Segmented, StatusPill, type Tone } from "./parts";

const KINDS = [
  { label: "Website", value: "website" },
  { label: "App", value: "app" },
  { label: "Game", value: "game" },
] as const;
const MODES = [
  { label: "Clean room", value: "clean-room" },
  { label: "Deep", value: "deep" },
] as const;
const MODE_HINT = {
  "clean-room": "Nothing inside the original is read. Works from what a visitor can see.",
  deep: "May read the original's code, files and page source.",
} as const;

const KIND_COPY: Record<CraftKind, { targetHint: string; placeholder: string; request: string }> = {
  website: {
    targetHint:
      "The website address, for example https://example.com. Leave empty to start from your request alone.",
    placeholder: "Recreate this website with my own branding",
    request: "What should the new website do?",
  },
  app: {
    targetHint: "The path to the app. Leave empty to start from your request alone.",
    placeholder: "Recreate this app's main workflow",
    request: "What should the new app do?",
  },
  game: {
    targetHint: "The path to the game. Leave empty to start from your request alone.",
    placeholder: "Recreate this game's core mechanics",
    request: "What should the new game do?",
  },
};

const styles = StyleSheet.create({
  intro: { opacity: 0.7, lineHeight: 20, paddingHorizontal: 4 },
  disclosure: { paddingVertical: 8, paddingHorizontal: 4 },
  disclosureText: { fontWeight: "600" },
  stack: { gap: 8, paddingBottom: 24 },
});

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toolsStatus(status: CraftStatus | null): { tone: Tone; text: string } {
  if (!status) return { tone: "muted", text: "Checking" };
  if (status.installed)
    return { tone: "success", text: `Installed ${status.version ?? ""}`.trim() };
  if (!status.supported) return { tone: "danger", text: "Not available here" };
  return { tone: "warning", text: "Not installed" };
}

function Install({
  status,
  onChange,
}: {
  status: CraftStatus | null;
  onChange(s: CraftStatus): void;
}) {
  const install = useRpc(craftInstall);
  const remove = useRpc(craftRemove);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = useCallback(
    async (call: () => Promise<CraftStatus>) => {
      setBusy(true);
      setError(null);
      try {
        onChange(await call());
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [onChange],
  );
  const doInstall = useCallback(() => void act(() => install({})), [act, install]);
  const doRemove = useCallback(() => void act(() => remove({})), [act, remove]);
  let hint = "Checking this computer…";
  if (status) {
    if (!status.supported && !status.installed)
      hint = "Craft Anything publishes no build for this computer.";
    else if (status.installed)
      hint = `Version ${status.version} (${status.source === "add-on" ? "installed by this add-on" : "found on your PATH"})`;
    else
      hint = `Not installed. Installs version ${status.expectedVersion} after verifying its checksum.`;
  }
  return (
    <SettingsCard>
      <SettingsAction
        label="Craft Anything tools"
        hint={busy ? "Working…" : hint}
        error={error}
        actionLabel={status?.installed ? "Reinstall" : "Download and install"}
        disabled={busy || !status || !status.supported}
        onPress={doInstall}
      />
      {status?.source === "add-on" ? (
        <SettingsAction
          label="Remove downloaded copy"
          actionLabel="Remove"
          disabled={busy}
          onPress={doRemove}
        />
      ) : null}
    </SettingsCard>
  );
}

function Options() {
  const settings = useSettings(craftSettings);
  if (settings.status !== "ready") return null;
  const { values, revision } = settings;
  const save = (patch: Partial<typeof values>) =>
    void settings.save({ ...values, ...patch }, revision);
  return (
    <SettingsCard>
      <SettingsSwitch
        label="Allow tools to run code"
        hint="Lets tools run code or change a device without asking. Off by default."
        value={values.allowRun}
        disabled={settings.saving}
        onValueChange={(allowRun) => save({ allowRun })}
      />
      <SettingsSwitch
        label="Offer every tool"
        hint="Lists all of the roughly 320 tools instead of the essentials."
        value={values.allTools}
        disabled={settings.saving}
        onValueChange={(allTools) => save({ allTools })}
      />
      <SettingsSwitch
        label="Offer to every agent on this computer"
        hint="Otherwise only agents started from this panel get the tools."
        value={values.allAgents}
        disabled={settings.saving}
        onValueChange={(allAgents) => save({ allAgents })}
      />
    </SettingsCard>
  );
}

function Start({
  workspaceId,
  ready,
  theme,
}: {
  workspaceId: string;
  ready: boolean;
  theme: PluginTheme;
}) {
  const paseo = usePaseo();
  const settings = useSettings(craftSettings);
  const [providers, setProviders] = useState<{ label: string; value: string }[]>([]);
  const [provider, setProvider] = useState("");
  const [kind, setKind] = useState<CraftKind>("website");
  const [target, setTarget] = useState("");
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const requestRef = useRef<SettingsInputHandle>(null);
  const copy = KIND_COPY[kind];

  useEffect(() => {
    let live = true;
    paseo.providers
      .snapshot()
      .then(({ entries }) => {
        if (!live) return undefined;
        const usable = agentChoices(entries);
        setProviders(usable);
        setProvider((current) => current || usable[0]?.value || "");
        return undefined;
      })
      .catch((e) => live && setFailure(errorText(e)));
    return () => {
      live = false;
    };
  }, [paseo]);

  const start = useCallback(async () => {
    if (settings.status !== "ready" || !provider || !request.trim()) return;
    setBusy(true);
    setMessage(null);
    setFailure(null);
    try {
      await paseo.workspaces.ref(workspaceId).agents.create({
        config: { provider },
        prompt: buildCraftPrompt({ kind, target, request, mode: settings.values.mode }),
        labels: { [CRAFT_LABEL]: "true" },
      });
      requestRef.current?.replaceText("");
      setRequest("");
      setMessage("Started. Open the new agent to follow along and answer its questions.");
    } catch (e) {
      setFailure(`Couldn't start the project: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  }, [paseo, workspaceId, settings, provider, kind, target, request]);

  const changeMode = useCallback(
    (mode: "clean-room" | "deep") => {
      if (settings.status === "ready")
        void settings.save({ ...settings.values, mode }, settings.revision);
    },
    [settings],
  );
  let actionHint: string | undefined = message ?? undefined;
  if (!ready) actionHint = "Install the tools below first.";
  else if (!message && !request.trim()) actionHint = "Describe what you want to build.";
  const disabled = busy || !ready || !provider || !request.trim();
  return (
    <SettingsCard>
      <SettingsSelect<CraftKind>
        label="What to recreate"
        value={kind}
        options={KINDS}
        onValueChange={setKind}
      />
      <SettingsInput label="Target" hint={copy.targetHint} onChangeText={setTarget} />
      {settings.status === "ready" ? (
        <SettingsRow label="Mode" hint={MODE_HINT[settings.values.mode]}>
          <Segmented
            theme={theme}
            label="Mode"
            options={MODES}
            value={settings.values.mode}
            disabled={settings.saving}
            onChange={changeMode}
          />
        </SettingsRow>
      ) : null}
      <SettingsInput
        ref={requestRef}
        label={copy.request}
        placeholder={copy.placeholder}
        onChangeText={setRequest}
      />
      <SettingsSelect
        label="Agent"
        hint={
          providers.length
            ? undefined
            : "No ready agent can use these tools (it needs a model and MCP support). Check Settings."
        }
        value={provider}
        options={providers}
        onValueChange={setProvider}
      />
      <SettingsAction
        label="Ready to build?"
        hint={actionHint}
        error={failure}
        actionLabel={busy ? "Starting…" : "Start crafting"}
        disabled={disabled}
        onPress={() => void start()}
      />
    </SettingsCard>
  );
}

interface CraftRun {
  id: string;
  title: string;
  status: string;
}

function runTone(status: string): Tone {
  if (status === "running" || status === "initializing") return "warning";
  if (status === "error") return "danger";
  if (status === "idle") return "success";
  return "muted";
}

/** Agents started from this panel. Open one from the agent list to answer its questions. */
function Runs({ theme }: { theme: PluginTheme }) {
  const paseo = usePaseo();
  const [runs, setRuns] = useState<CraftRun[] | null>(null);
  useEffect(() => {
    let live = true;
    paseo.agents
      .list({ filter: { labels: { [CRAFT_LABEL]: "true" } }, page: { limit: 8 } })
      .then(({ entries }) => {
        if (live)
          setRuns(
            entries.map(({ agent }) => ({
              id: agent.id,
              title: agent.title ?? "Untitled project",
              status: String(agent.status),
            })),
          );
        return undefined;
      })
      .catch(() => {
        if (live) setRuns([]);
        return undefined;
      });
    return () => {
      live = false;
    };
  }, [paseo]);
  const rowStyles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          paddingVertical: 10,
          paddingHorizontal: 12,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        },
        title: { flex: 1, fontSize: 14, color: theme.colors.foreground },
      }),
    [theme],
  );
  if (runs === null) return null;
  return (
    <SettingsSection title="Your projects">
      <Panel theme={theme}>
        {runs.length === 0 ? (
          <EmptyState
            theme={theme}
            title="No projects yet"
            body="Projects you start here show up with their status."
          />
        ) : (
          runs.map((run) => (
            <View key={run.id} style={rowStyles.row}>
              <Text style={rowStyles.title} numberOfLines={1}>
                {run.title}
              </Text>
              <StatusPill theme={theme} tone={runTone(run.status)}>
                {run.status === "idle" ? "Waiting for you" : run.status}
              </StatusPill>
            </View>
          ))
        )}
      </Panel>
    </SettingsSection>
  );
}

export function CraftPanel({ workspaceId, theme }: PluginWorkspacePanelProps) {
  const read = useRpc(craftStatus);
  const [status, setStatus] = useState<CraftStatus | null>(null);
  useEffect(() => {
    let live = true;
    read({})
      .then((s) => live && setStatus(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [read]);
  const tools = toolsStatus(status);
  const toolsPill = useMemo(
    () => (
      <StatusPill theme={theme} tone={tools.tone}>
        {tools.text}
      </StatusPill>
    ),
    [theme, tools.tone, tools.text],
  );
  const [showOptions, setShowOptions] = useState(false);
  const toggleOptions = useCallback(() => setShowOptions((v) => !v), []);
  return (
    <ScrollView>
      <View style={styles.stack}>
        <Text style={[styles.intro, { color: theme.colors.foregroundMuted }]}>
          Study how a website, app or game works, then have your connected agent build your own
          version. Use it only on software you own or may examine.
        </Text>
        <SettingsSection title="Start a project">
          <Start workspaceId={workspaceId} ready={Boolean(status?.installed)} theme={theme} />
        </SettingsSection>
        <Runs theme={theme} />
        <SettingsSection title="Tools" trailing={toolsPill}>
          <Install status={status} onChange={setStatus} />
        </SettingsSection>
        <Pressable
          accessibilityRole="button"
          aria-expanded={showOptions}
          onPress={toggleOptions}
          style={styles.disclosure}
        >
          <Text style={[styles.disclosureText, { color: theme.colors.foreground }]}>
            {showOptions ? "Hide advanced" : "Show advanced"}
          </Text>
        </Pressable>
        {showOptions ? (
          <>
            <SettingsSection title="Project record">
              <Inspector theme={theme} workspaceId={workspaceId} />
            </SettingsSection>
            <SettingsSection title="Options">
              <Options />
            </SettingsSection>
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}
