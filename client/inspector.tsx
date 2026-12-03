import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { craftInspect, type InspectView } from "../shared/actions";
import { EmptyState, Panel, Segmented, StatusPill } from "./parts";

const VIEWS = [
  { label: "Overview", value: "overview" },
  { label: "Evidence", value: "evidence" },
  { label: "Questions", value: "unknowns" },
  { label: "Findings", value: "investigation" },
  { label: "Journal", value: "journal" },
] as const satisfies readonly { label: string; value: InspectView }[];

type Row = Record<string, unknown>;
const NAME_KEYS = ["title", "name", "summary", "claim", "question", "operation", "tool", "id"];
const MAX_ROWS = 60;

function isRow(value: unknown): value is Row {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function scalar(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function rowName(row: unknown): string {
  if (!isRow(row)) return scalar(row) ?? "—";
  for (const key of NAME_KEYS) {
    const text = scalar(row[key]);
    if (text) return text;
  }
  return JSON.stringify(row).slice(0, 80);
}

function rowDetail(row: unknown): string | null {
  if (!isRow(row)) return null;
  for (const key of ["status", "kind", "confidence", "detail", "reason", "time"]) {
    const text = scalar(row[key]);
    if (text) return `${key}: ${text}`;
  }
  return null;
}

/** Stable keys for rows that carry no id: the content, plus a count when it repeats. */
function keyed(items: readonly unknown[]): { key: string; item: unknown }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = JSON.stringify(item) ?? "";
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { key: `${base.slice(0, 80)}#${count}`, item };
  });
}

function listOf(data: unknown, keys: readonly string[]): unknown[] {
  if (Array.isArray(data)) return data;
  if (!isRow(data)) return [];
  for (const key of keys) {
    const value = data[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

function useStyles(theme: PluginTheme) {
  return useMemo(
    () =>
      StyleSheet.create({
        stack: { gap: 10 },
        toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
        actions: { flexDirection: "row" },
        action: { paddingVertical: 6, paddingHorizontal: 10 },
        actionText: { fontSize: 13, fontWeight: "600", color: theme.colors.accent },
        row: {
          paddingVertical: 10,
          paddingHorizontal: 12,
          gap: 2,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        },
        rowName: { fontSize: 14, color: theme.colors.foreground },
        rowDetail: { fontSize: 12, color: theme.colors.foregroundMuted, padding: 12 },
        rowDetailInline: { fontSize: 12, color: theme.colors.foregroundMuted },
        stat: {
          flexDirection: "row",
          justifyContent: "space-between",
          gap: 12,
          paddingVertical: 8,
          paddingHorizontal: 12,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        },
        statName: { fontSize: 13, color: theme.colors.foregroundMuted },
        statValue: { fontSize: 13, color: theme.colors.foreground, flexShrink: 1 },
        section: {
          fontSize: 12,
          fontWeight: "600",
          color: theme.colors.foregroundMuted,
          paddingHorizontal: 12,
          paddingTop: 10,
        },
        code: {
          fontFamily: "monospace",
          fontSize: 12,
          color: theme.colors.foreground,
          padding: 12,
        },
        note: { fontSize: 12, lineHeight: 18, color: theme.colors.foregroundMuted },
      }),
    [theme],
  );
}

type Styles = ReturnType<typeof useStyles>;

function Rows({ items, styles, empty }: { items: unknown[]; styles: Styles; empty: string }) {
  if (items.length === 0) return <Text style={styles.rowDetail}>{empty}</Text>;
  return (
    <>
      {keyed(items.slice(0, MAX_ROWS)).map(({ key, item }) => (
        <View key={key} style={styles.row}>
          <Text style={styles.rowName} numberOfLines={3}>
            {rowName(item)}
          </Text>
          {rowDetail(item) ? <Text style={styles.rowDetailInline}>{rowDetail(item)}</Text> : null}
        </View>
      ))}
      {items.length > MAX_ROWS ? (
        <Text style={styles.rowDetail}>
          Showing the first {MAX_ROWS} of {items.length}.
        </Text>
      ) : null}
    </>
  );
}

function Overview({ data, styles }: { data: unknown; styles: Styles }) {
  if (!isRow(data)) return <Text style={styles.rowDetail}>Nothing recorded yet.</Text>;
  const project = isRow(data.project) ? data.project : {};
  const stats: [string, string][] = [
    ["Mode", data.clean_room === true ? "Clean room" : "Deep"],
    ["Open targets", String(Array.isArray(data.targets) ? data.targets.length : 0)],
    ["Evidence records", String(data.evidence_records ?? 0)],
    ["Open questions", String(data.unknowns ?? 0)],
    ["Project", scalar(project.name) ?? "—"],
  ];
  return (
    <>
      {stats.map(([name, value]) => (
        <View key={name} style={styles.stat}>
          <Text style={styles.statName}>{name}</Text>
          <Text style={styles.statValue}>{value}</Text>
        </View>
      ))}
    </>
  );
}

function Investigation({ data, styles }: { data: unknown; styles: Styles }) {
  if (!isRow(data)) return <Text style={styles.rowDetail}>Nothing recorded yet.</Text>;
  const groups: [string, unknown[]][] = [
    ["Plan", listOf(data, ["plan"])],
    ["Hypotheses", listOf(data, ["hypotheses"])],
    ["Findings", listOf(data, ["findings"])],
  ];
  const brief = scalar(data.brief);
  return (
    <>
      {brief ? (
        <View style={styles.row}>
          <Text style={styles.rowName}>{brief}</Text>
        </View>
      ) : null}
      {groups.map(([name, items]) => (
        <View key={name}>
          <Text style={styles.section}>{`${name} (${items.length})`}</Text>
          <Rows items={items} styles={styles} empty={`No ${name.toLowerCase()} yet.`} />
        </View>
      ))}
    </>
  );
}

function Journal({ data, styles }: { data: unknown; styles: Styles }) {
  // Newest first: the last thing the agent did is the first thing worth seeing.
  const entries = listOf(data, ["entries"]).toReversed();
  if (entries.length === 0) return <Text style={styles.rowDetail}>No tool calls yet.</Text>;
  return (
    <>
      {keyed(entries.slice(0, MAX_ROWS)).map(({ key, item: entry }) => {
        const row = isRow(entry) ? entry : {};
        return (
          <View key={key} style={styles.row}>
            <Text style={styles.rowName}>{scalar(row.tool) ?? "tool call"}</Text>
            <Text style={styles.rowDetailInline}>
              {`${row.ok === false ? "failed" : "ok"} · ${scalar(row.caller) ?? "—"} · ${scalar(row.time) ?? ""}`}
            </Text>
          </View>
        );
      })}
    </>
  );
}

interface Loaded {
  exists: boolean;
  data: unknown;
}

/**
 * Read-only look at what the agents have recorded in this workspace's Craft Anything project.
 * Deliberately not an analysis workbench: functions, pseudo-code and hex need a target the CLI has
 * open, and clean room reads nothing inside one.
 */
export function Inspector({ theme, workspaceId }: { theme: PluginTheme; workspaceId: string }) {
  const inspect = useRpc(craftInspect);
  const styles = useStyles(theme);
  const [view, setView] = useState<InspectView>("overview");
  const [result, setResult] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [raw, setRaw] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((value) => value + 1), []);
  const toggleRaw = useCallback(() => setRaw((value) => !value), []);

  useEffect(() => {
    let live = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const next = await inspect({ workspaceId, view });
        if (live) setResult(next);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (live) setLoading(false);
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [inspect, workspaceId, view, tick]);

  let body;
  if (error) body = <EmptyState theme={theme} title="Couldn't read the project" body={error} />;
  else if (!result) body = <EmptyState theme={theme} title="Reading…" />;
  else if (!result.exists)
    body = (
      <EmptyState
        theme={theme}
        title="Nothing here yet"
        body="Start a project above. What the agent finds, asks and does will appear here."
      />
    );
  else if (raw)
    body = (
      <Text style={styles.code} selectable>
        {JSON.stringify(result.data, null, 2)}
      </Text>
    );
  else if (view === "overview") body = <Overview data={result.data} styles={styles} />;
  else if (view === "investigation") body = <Investigation data={result.data} styles={styles} />;
  else if (view === "journal") body = <Journal data={result.data} styles={styles} />;
  else
    body = (
      <Rows
        items={listOf(result.data, view === "evidence" ? ["records"] : ["items", "unknowns"])}
        styles={styles}
        empty={view === "evidence" ? "No evidence recorded yet." : "No open questions."}
      />
    );

  return (
    <View style={styles.stack}>
      <Segmented<InspectView>
        theme={theme}
        label="Project record"
        options={VIEWS}
        value={view}
        onChange={setView}
      />
      <View style={styles.toolbar}>
        <StatusPill theme={theme} tone={loading ? "warning" : "muted"}>
          {loading ? "Reading" : "Read only"}
        </StatusPill>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={toggleRaw} style={styles.action}>
            <Text style={styles.actionText}>{raw ? "Formatted" : "Raw JSON"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={refresh} style={styles.action}>
            <Text style={styles.actionText}>Refresh</Text>
          </Pressable>
        </View>
      </View>
      <Panel theme={theme}>{body}</Panel>
      <Text style={styles.note}>
        Functions, disassembly and hex need the Craft Anything desktop app: clean room reads nothing
        inside a target.
      </Text>
    </View>
  );
}
