import { useMemo, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";

export type Tone = "success" | "warning" | "danger" | "muted";

function toneColor(theme: PluginTheme, tone: Tone): string {
  if (tone === "success") return theme.colors.statusSuccess;
  if (tone === "warning") return theme.colors.statusWarning;
  if (tone === "danger") return theme.colors.statusDanger;
  return theme.colors.foregroundMuted;
}

/** A short status word. The dot and the word carry the state, never colour alone. */
export function StatusPill({
  theme,
  tone,
  children,
}: {
  theme: PluginTheme;
  tone: Tone;
  children: string;
}) {
  const color = toneColor(theme, tone);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        pill: {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          alignSelf: "flex-start",
          paddingHorizontal: 10,
          paddingVertical: 3,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
        },
        dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color },
        text: { fontSize: 12, fontWeight: "600", color: theme.colors.foreground },
      }),
    [theme, color],
  );
  return (
    <View style={styles.pill}>
      <View style={styles.dot} />
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}

export interface SegmentOption<Value extends string> {
  label: string;
  value: Value;
}

/** One of a few choices, all visible at once. */
export function Segmented<Value extends string>({
  theme,
  options,
  value,
  onChange,
  disabled,
  label,
}: {
  theme: PluginTheme;
  options: readonly SegmentOption<Value>[];
  value: Value;
  onChange(value: Value): void;
  disabled?: boolean;
  label: string;
}) {
  const styles = useMemo(
    () =>
      StyleSheet.create({
        track: {
          flexDirection: "row",
          padding: 3,
          gap: 3,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface0,
          opacity: disabled ? 0.6 : 1,
        },
      }),
    [theme, disabled],
  );
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.track}>
      {options.map((option) => (
        <Segment
          key={option.value}
          theme={theme}
          value={option.value}
          selected={option.value === value}
          disabled={disabled}
          onSelect={onChange}
        >
          {option.label}
        </Segment>
      ))}
    </View>
  );
}

function Segment<Value extends string>({
  theme,
  value,
  selected,
  disabled,
  onSelect,
  children,
}: {
  theme: PluginTheme;
  value: Value;
  selected: boolean;
  disabled?: boolean;
  onSelect(value: Value): void;
  children: ReactNode;
}) {
  const styles = useMemo(
    () =>
      StyleSheet.create({
        segment: {
          flex: 1,
          minHeight: 36,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 6,
          paddingHorizontal: 10,
          backgroundColor: selected ? theme.colors.surface2 : "transparent",
          borderWidth: 1,
          borderColor: selected ? theme.colors.accent : "transparent",
        },
        text: {
          fontSize: 14,
          fontWeight: selected ? "600" : "400",
          color: selected ? theme.colors.foreground : theme.colors.foregroundMuted,
        },
      }),
    [theme, selected],
  );
  const press = () => onSelect(value);
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      disabled={disabled}
      onPress={press}
      style={styles.segment}
    >
      <Text style={styles.text}>{children}</Text>
    </Pressable>
  );
}

export function EmptyState({
  theme,
  title,
  body,
}: {
  theme: PluginTheme;
  title: string;
  body?: string;
}) {
  const styles = useMemo(
    () =>
      StyleSheet.create({
        box: { alignItems: "center", gap: 4, paddingVertical: 20, paddingHorizontal: 16 },
        title: { fontSize: 15, fontWeight: "600", color: theme.colors.foreground },
        body: {
          fontSize: 13,
          textAlign: "center",
          lineHeight: 19,
          color: theme.colors.foregroundMuted,
        },
      }),
    [theme],
  );
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{title}</Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
    </View>
  );
}

/** A bordered group, the quiet counterpart of the settings card. */
export function Panel({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  const styles = useMemo(
    () =>
      StyleSheet.create({
        panel: {
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          overflow: "hidden",
        },
      }),
    [theme],
  );
  return <View style={styles.panel}>{children}</View>;
}
