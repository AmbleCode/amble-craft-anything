import { useMemo, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { Icon, TextInput } from '@amble/plugin/client/ui';
import type { Tone } from '../shared/workbench';

function parseHex(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace('#', '');
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (cleaned.length === 6 || cleaned.length === 8) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

export function withAlpha(color: string, alpha: number): string {
  const rgb = parseHex(color);
  if (!rgb) return color;
  return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + alpha + ')';
}

export function toneColors(theme: PluginTheme, tone: Tone): { fg: string; bg: string; border: string } {
  const c = theme.colors;
  if (tone === 'success') return { fg: c.statusSuccess, bg: withAlpha(c.statusSuccess, 0.14), border: withAlpha(c.statusSuccess, 0.35) };
  if (tone === 'warning') return { fg: c.statusWarning, bg: withAlpha(c.statusWarning, 0.14), border: withAlpha(c.statusWarning, 0.35) };
  if (tone === 'danger') return { fg: c.statusDanger, bg: withAlpha(c.statusDanger, 0.14), border: withAlpha(c.statusDanger, 0.35) };
  if (tone === 'info') return { fg: c.accent, bg: withAlpha(c.accent, 0.14), border: withAlpha(c.accent, 0.35) };
  return { fg: c.foregroundMuted, bg: c.surface2, border: c.border };
}

export const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
});

export function useCraftStyles(theme: PluginTheme) {
  const c = theme.colors;
  return useMemo(
    () =>
      StyleSheet.create({
        fill: { flex: 1, minHeight: 0, minWidth: 0, backgroundColor: c.surface0 },
        scrollGrow: { flexGrow: 1, paddingBottom: 32 },
        page: { padding: 16, gap: 16, width: '100%', maxWidth: 1120, alignSelf: 'center' },
        compactPage: { padding: 12, gap: 12, paddingBottom: 32 },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          paddingHorizontal: 16,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface1,
        },
        headerMain: { flex: 1, minWidth: 180, gap: 2 },
        headerTitle: { color: c.foreground, fontSize: 18, lineHeight: 24, fontWeight: '700' },
        headerActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
        card: {
          backgroundColor: c.surface1,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 14,
          padding: 16,
          gap: 10,
        },
        cardSoft: {
          backgroundColor: c.surface2,
          borderRadius: 12,
          padding: 12,
          gap: 8,
        },
        cardSelectable: { borderColor: c.border },
        cardSelected: { borderColor: c.accent, backgroundColor: withAlpha(c.accent, 0.08) },
        row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
        rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
        wrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
        col: { flex: 1, minWidth: 0, gap: 6 },
        gap4: { gap: 4 },
        gap12: { gap: 12 },
        title: { color: c.foreground, fontSize: 18, lineHeight: 24, fontWeight: '700' },
        subtitle: { color: c.foregroundMuted, fontSize: 13, lineHeight: 20 },
        sectionLabel: {
          color: c.foregroundMuted,
          fontSize: 11,
          lineHeight: 16,
          fontWeight: '700',
          letterSpacing: 0.8,
          textTransform: 'uppercase',
        },
        body: { color: c.foreground, fontSize: 13, lineHeight: 20 },
        muted: { color: c.foregroundMuted, fontSize: 12, lineHeight: 18 },
        tiny: { color: c.foregroundMuted, fontSize: 11, lineHeight: 16 },
        mono: { color: c.foreground, fontSize: 12, lineHeight: 19, fontFamily: monoFont },
        monoMuted: { color: c.foregroundMuted, fontSize: 11, lineHeight: 17, fontFamily: monoFont },
        danger: { color: c.statusDanger, fontSize: 12, lineHeight: 18 },
        success: { color: c.statusSuccess, fontSize: 12, lineHeight: 18 },
        button: {
          minHeight: 40,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface2,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
        },
        buttonCompact: { minHeight: 34, paddingHorizontal: 10, paddingVertical: 6 },
        buttonPrimary: { backgroundColor: c.accent, borderColor: c.accent },
        buttonDanger: { backgroundColor: c.statusDanger, borderColor: c.statusDanger },
        buttonTextOnDanger: { color: c.accentForeground },
        buttonSelected: { borderColor: c.accent, backgroundColor: withAlpha(c.accent, 0.12) },
        buttonGhost: { backgroundColor: 'transparent' },
        buttonDisabled: { opacity: 0.45 },
        buttonText: { color: c.foreground, fontSize: 13, lineHeight: 18, fontWeight: '600' },
        buttonTextCompact: { fontSize: 12, lineHeight: 16 },
        buttonTextPrimary: { color: c.accentForeground },
        buttonTextSelected: { color: c.accent },
        chip: {
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
        },
        chipOn: { borderColor: c.accent, backgroundColor: withAlpha(c.accent, 0.14) },
        chipText: { color: c.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: '600' },
        chipTextOn: { color: c.accent },
        badge: {
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: 999,
          borderWidth: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        },
        badgeText: { fontSize: 11, lineHeight: 15, fontWeight: '700' },
        input: {
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 10,
          backgroundColor: c.surface0,
          color: c.foreground,
          paddingHorizontal: 12,
          paddingVertical: 9,
          minHeight: 42,
          fontSize: 14,
          lineHeight: 20,
        },
        inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
        noticeError: {
          borderWidth: 1,
          borderColor: withAlpha(c.statusDanger, 0.4),
          backgroundColor: withAlpha(c.statusDanger, 0.1),
          borderRadius: 10,
          padding: 10,
          gap: 4,
        },
        noticeInfo: {
          borderWidth: 1,
          borderColor: withAlpha(c.accent, 0.35),
          backgroundColor: withAlpha(c.accent, 0.08),
          borderRadius: 10,
          padding: 10,
          gap: 4,
        },
        divider: { height: 1, backgroundColor: c.border },
        railPill: {
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
        },
        railPillOn: { borderColor: c.accent, backgroundColor: withAlpha(c.accent, 0.1) },
        railText: { color: c.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: '600' },
        railTextOn: { color: c.accent },
        listItem: {
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: 'transparent',
          gap: 2,
        },
        listItemSelected: { backgroundColor: withAlpha(c.accent, 0.1), borderColor: withAlpha(c.accent, 0.3) },
        stageDot: {
          width: 26,
          height: 26,
          borderRadius: 13,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
        },
        stageDotDone: { backgroundColor: c.statusSuccess, borderColor: c.statusSuccess },
        stageDotActive: { backgroundColor: c.accent, borderColor: c.accent },
        stageDotPaused: { backgroundColor: c.statusWarning, borderColor: c.statusWarning },
        stageDotPending: { backgroundColor: c.surface1, borderColor: c.border },
        stageDotText: { color: c.foreground, fontSize: 11, fontWeight: '700' },
        stageDotTextOn: { color: c.accentForeground },
        stageDotTextPending: { color: c.foregroundMuted },
        codeBlock: {
          backgroundColor: c.surface2,
          borderRadius: 10,
          padding: 10,
          maxHeight: 420,
        },
        emptyBox: { paddingVertical: 32, paddingHorizontal: 16, alignItems: 'center', gap: 8 },
        tabBar: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface1,
        },
        pane: { flex: 1, minWidth: 0 },
        paneDivider: { width: 1, backgroundColor: c.border },
        feedScroll: { gap: 10, padding: 14 },
      }),
    [c],
  );
}

export type CraftStyles = ReturnType<typeof useCraftStyles>;

export function Button({
  label,
  onPress,
  theme,
  styles,
  primary = false,
  danger = false,
  selected = false,
  disabled = false,
  compact = false,
  ghost = false,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  theme: PluginTheme;
  styles: CraftStyles;
  primary?: boolean;
  danger?: boolean;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
  ghost?: boolean;
  icon?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const fg = primary || danger ? theme.colors.accentForeground : selected ? theme.colors.accent : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        primary && styles.buttonPrimary,
        danger && styles.buttonDanger,
        selected && styles.buttonSelected,
        ghost && styles.buttonGhost,
        (disabled || pressed) && styles.buttonDisabled,
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={compact ? 14 : 16} color={fg} /> : null}
      <Text style={[styles.buttonText, compact && styles.buttonTextCompact, primary && styles.buttonTextPrimary, danger && styles.buttonTextOnDanger, selected && styles.buttonTextSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  theme,
  styles,
  disabled = false,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  theme: PluginTheme;
  styles: CraftStyles;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles.buttonCompact,
        { paddingHorizontal: 8 },
        (disabled || pressed) && styles.buttonDisabled,
      ]}
    >
      <Icon name={icon} size={16} color={theme.colors.foreground} />
    </Pressable>
  );
}

export function Badge({
  label,
  tone = 'muted',
  theme,
  styles,
}: {
  label: string;
  tone?: Tone;
  theme: PluginTheme;
  styles: CraftStyles;
}) {
  const colors = toneColors(theme, tone);
  return (
    <View style={[styles.badge, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      <Text style={[styles.badgeText, { color: colors.fg }]}>{label}</Text>
    </View>
  );
}

export function Chip({
  label,
  onPress,
  selected = false,
  theme,
  styles,
  icon,
}: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  theme: PluginTheme;
  styles: CraftStyles;
  icon?: string;
}) {
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}
    >
      {icon ? <Icon name={icon} size={13} color={selected ? theme.colors.accent : theme.colors.foregroundMuted} /> : null}
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<Value extends string>({
  options,
  value,
  onChange,
  theme,
  styles,
}: {
  options: readonly { label: string; value: Value; icon?: string }[];
  value: Value;
  onChange: (value: Value) => void;
  theme: PluginTheme;
  styles: CraftStyles;
}) {
  return (
    <View style={styles.wrap}>
      {options.map((option) => (
        <Chip
          key={option.value}
          label={option.label}
          icon={option.icon}
          selected={option.value === value}
          onPress={() => onChange(option.value)}
          theme={theme}
          styles={styles}
        />
      ))}
    </View>
  );
}

export function Field({
  value,
  onChangeText,
  placeholder,
  theme,
  styles,
  multiline = false,
  style,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  theme: PluginTheme;
  styles: CraftStyles;
  multiline?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.foregroundMuted}
      multiline={multiline}
      style={[styles.input, multiline && styles.inputMultiline, style]}
    />
  );
}

export function Card({
  children,
  styles,
  selected = false,
  onPress,
  style,
}: {
  children: ReactNode;
  styles: CraftStyles;
  selected?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (onPress) {
    return (
      <Pressable
        accessibilityRole='button'
        onPress={onPress}
        style={({ pressed }) => [styles.card, selected && styles.cardSelected, pressed && { opacity: 0.85 }, style]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, selected && styles.cardSelected, style]}>{children}</View>;
}

export function EmptyState({ icon, title, body, theme, styles }: { icon: string; title: string; body?: string; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <View style={styles.emptyBox}>
      <Icon name={icon} size={24} color={theme.colors.foregroundMuted} />
      <Text style={[styles.body, { fontWeight: '600' }]}>{title}</Text>
      {body ? <Text style={[styles.muted, { textAlign: 'center' }]}>{body}</Text> : null}
    </View>
  );
}

export function ErrorNotice({ message, theme, styles }: { message: string; theme: PluginTheme; styles: CraftStyles }) {
  return (
    <View style={[styles.noticeError, { borderColor: withAlpha(theme.colors.statusDanger, 0.45) }]}>
      <Text style={styles.danger}>{message}</Text>
    </View>
  );
}

export function InfoNotice({ children, theme, styles }: { children: ReactNode; theme: PluginTheme; styles: CraftStyles }) {
  return <View style={[styles.noticeInfo, { borderColor: withAlpha(theme.colors.accent, 0.35) }]}>{children}</View>;
}
