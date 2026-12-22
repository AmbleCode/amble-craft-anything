import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import {
  usePaseo,
  useRpc,
  useSubscription,
  type PluginWorkspacePanelProps,
} from "@amble/plugin/client";
import type { PluginTheme } from "@amble/plugin";
import {
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
} from "@amble/plugin/client/ui";
import {
  craftAgentGet,
  craftAgentSet,
  craftInstall,
  craftPanelCommand,
  craftPanelEvents,
  craftRemove,
  craftStatus,
  type CraftStatus,
  type PanelEvent,
  type PanelInputEvent,
} from "../shared/actions";
import { agentChoices } from "../shared/agents";

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0, minWidth: 0 },
  stack: { gap: 8, paddingBottom: 24 },
  intro: { opacity: 0.7, lineHeight: 20, paddingHorizontal: 4 },
  notice: { padding: 16, gap: 6 },
  noticeTitle: { fontSize: 15, fontWeight: "600" },
  noticeBody: { fontSize: 13, lineHeight: 19, opacity: 0.75 },
  surface: { flex: 1, minHeight: 0, minWidth: 0, overflow: "hidden" },
  overlay: {
    position: "absolute",
    top: 10,
    left: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  overlayText: { fontSize: 12 },
  disclosure: { paddingVertical: 8, paddingHorizontal: 4 },
  disclosureText: { fontWeight: "600", fontSize: 13 },
});

interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface PointerLike {
  clientX: number;
  clientY: number;
  button: number;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  preventDefault(): void;
}
interface KeyLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  preventDefault(): void;
}
interface WheelLike extends PointerLike {
  deltaX: number;
  deltaY: number;
}
interface Canvas2D {
  drawImage(image: unknown, x: number, y: number): void;
}
interface CanvasLike {
  width: number;
  height: number;
  getBoundingClientRect(): RectLike;
  getContext(id: "2d"): Canvas2D | null;
  addEventListener(type: string, listener: (event: never) => void, options?: unknown): void;
  removeEventListener(type: string, listener: (event: never) => void, options?: unknown): void;
  focus(): void;
}
interface HostLike {
  getBoundingClientRect(): RectLike;
}
interface ResizeObserverLike {
  observe(target: unknown): void;
  disconnect(): void;
}
interface DomGlobals {
  atob?: (data: string) => string;
  Blob?: new (parts: unknown[], options?: { type?: string }) => unknown;
  URL?: { createObjectURL(blob: unknown): string; revokeObjectURL(url: string): void };
  createImageBitmap?: (blob: unknown) => Promise<{ close(): void }>;
  Image?: new () => {
    addEventListener(type: "load", listener: () => void): void;
    src: string;
  };
  ResizeObserver?: new (callback: () => void) => ResizeObserverLike;
  window?: { devicePixelRatio?: number };
  navigator?: { clipboard?: { writeText(text: string): Promise<void> } };
}

const domGlobals = globalThis as unknown as DomGlobals;
const createDom = createElement as unknown as (
  type: string,
  props: Record<string, unknown> | null,
) => ReactElement;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hostScale(): number {
  return Math.min(3, Math.max(0.5, domGlobals.window?.devicePixelRatio || 1));
}

/** A message card matching the host panel's look when the real interface cannot be shown here. */
function Notice({ theme, title, body }: { theme: PluginTheme; title: string; body: string }) {
  return (
    <View style={styles.notice}>
      <Text style={[styles.noticeTitle, { color: theme.colors.foreground }]}>{title}</Text>
      <Text style={[styles.noticeBody, { color: theme.colors.foregroundMuted }]}>{body}</Text>
    </View>
  );
}

function Install({
  status,
  onChange,
  theme: _theme,
}: {
  status: CraftStatus | null;
  onChange: (s: CraftStatus) => void;
  theme: PluginTheme;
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
      hint = "Amble's Craft Anything build has no package for this computer.";
    else if (status.installed)
      hint = `Version ${status.version ?? status.expectedVersion} (${status.source === "add-on" ? "installed by this add-on" : "found on your PATH"})`;
    else
      hint = `Not installed. Installs version ${status.expectedVersion} after verifying its checksum.`;
  }
  return (
    <SettingsCard>
      <SettingsAction
        label="Craft Anything panel"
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

/** Which Amble agent upstream's Start button builds with; the first ready one until changed. */
function Agent() {
  const paseo = usePaseo();
  const read = useRpc(craftAgentGet);
  const write = useRpc(craftAgentSet);
  const [options, setOptions] = useState<{ label: string; value: string }[] | null>(null);
  const [provider, setProvider] = useState("");
  const [error, setError] = useState<string | null>(null);
  const choose = useCallback(
    (value: string) => {
      setProvider(value);
      write({ provider: value }).catch((e) => setError(errorText(e)));
    },
    [write],
  );

  useEffect(() => {
    let live = true;
    Promise.all([paseo.providers.snapshot(), read({})])
      .then(([{ entries }, saved]) => {
        if (!live) return undefined;
        const usable = agentChoices(entries);
        setOptions(usable);
        if (saved.provider) setProvider(saved.provider);
        else if (usable[0]) choose(usable[0].value);
        return undefined;
      })
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [paseo, read, choose]);

  return (
    <SettingsCard>
      <SettingsSelect
        label="Agent"
        hint={options?.length === 0 ? "No ready agent supports MCP tools." : undefined}
        value={provider}
        options={options ?? []}
        onValueChange={choose}
      />
      {error ? <Text style={styles.noticeBody}>{error}</Text> : null}
    </SettingsCard>
  );
}

/** The real stripped Craft Anything egui workbench rendered by the native panel process. */
function Surface({
  workspaceId,
  theme,
  platform,
}: {
  workspaceId: string;
  theme: PluginTheme;
  platform: "ios" | "android" | "web";
}) {
  const canvas = useRef<CanvasLike | null>(null);
  const host = useRef<HostLike | null>(null);
  const command = useRpc(craftPanelCommand);
  const size = useRef({ width: 0, height: 0, scale: hostScale() });
  const [focused, setFocused] = useState(false);
  const [message, setMessage] = useState<string | null>("Starting Craft Anything…");
  const commandRef = useRef(command);
  commandRef.current = command;
  const send = useCallback(
    (event: PanelInputEvent) => {
      void commandRef.current({ workspaceId, event }).catch((error) => {
        setMessage(errorText(error));
      });
    },
    [workspaceId],
  );

  // Size the remote egui viewport to the panel's CSS size at device pixel ratio.
  useEffect(() => {
    const element = host.current;
    const Observer = domGlobals.ResizeObserver;
    if (!element || !Observer) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const scale = hostScale();
      size.current = { width: rect.width, height: rect.height, scale };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        send({
          kind: "resize",
          width: Math.round(rect.width * scale),
          height: Math.round(rect.height * scale),
          scale,
        });
      }, 60);
    };
    const observer = new Observer(resize);
    observer.observe(element);
    resize();
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [send]);

  // DOM pointer/keyboard/wheel events become egui events in the host-side panel process.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const position = (event: { clientX: number; clientY: number }) => {
      const rect = element.getBoundingClientRect();
      const { scale } = size.current;
      return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
    };
    const buttonName = (button: number) =>
      button === 2
        ? ("secondary" as const)
        : button === 1
          ? ("middle" as const)
          : ("primary" as const);
    const onPointerDown = (event: PointerLike) => {
      event.preventDefault();
      element.focus();
      const { x, y } = position(event);
      send({ kind: "pointerDown", x, y, button: buttonName(event.button) });
    };
    const onPointerUp = (event: PointerLike) => {
      event.preventDefault();
      const { x, y } = position(event);
      send({ kind: "pointerUp", x, y, button: buttonName(event.button) });
    };
    const onPointerMove = (event: PointerLike) => {
      const { x, y } = position(event);
      send({ kind: "pointerMove", x, y });
    };
    const onPointerLeave = () => send({ kind: "pointerLeave" });
    const onWheel = (event: WheelLike) => {
      event.preventDefault();
      const { x, y } = position(event);
      send({ kind: "wheel", x, y, dx: event.deltaX, dy: event.deltaY });
    };
    const onKey = (event: KeyLike, down: boolean) => {
      if (event.key === "Tab") event.preventDefault();
      const modifiers = {
        ctrl: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
      };
      if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (down) send({ kind: "text", text: event.key });
      } else {
        send({ kind: down ? "keyDown" : "keyUp", key: event.key, ...modifiers });
      }
    };
    const onKeyDown = (event: KeyLike) => {
      const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey;
      const key = event.key.toLowerCase();
      // The browser raises "paste" for Ctrl/Cmd+V; sending the key as well would do nothing.
      if (shortcut && key === "v") return;
      if (shortcut && (key === "c" || key === "x")) send({ kind: key === "c" ? "copy" : "cut" });
      else onKey(event, true);
    };
    const onPaste = (event: { clipboardData?: { getData(type: string): string } }) => {
      const text = event.clipboardData?.getData("text/plain");
      if (text) send({ kind: "paste", text });
    };
    const onKeyUp = (event: KeyLike) => onKey(event, false);
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    const onContextMenu = (event: PointerLike) => event.preventDefault();
    const add = (type: string, listener: (event: never) => void, options?: unknown) =>
      element.addEventListener(type, listener, options);
    const remove = (type: string, listener: (event: never) => void, options?: unknown) =>
      element.removeEventListener(type, listener, options);
    add("pointerdown", onPointerDown as (event: never) => void);
    add("pointerup", onPointerUp as (event: never) => void);
    add("pointermove", onPointerMove as (event: never) => void);
    add("pointerleave", onPointerLeave as (event: never) => void);
    add("wheel", onWheel as (event: never) => void, { passive: false });
    add("keydown", onKeyDown as (event: never) => void);
    add("keyup", onKeyUp as (event: never) => void);
    add("paste", onPaste as (event: never) => void);
    add("focus", onFocus as (event: never) => void);
    add("blur", onBlur as (event: never) => void);
    add("contextmenu", onContextMenu as (event: never) => void);
    return () => {
      remove("pointerdown", onPointerDown as (event: never) => void);
      remove("pointerup", onPointerUp as (event: never) => void);
      remove("pointermove", onPointerMove as (event: never) => void);
      remove("pointerleave", onPointerLeave as (event: never) => void);
      remove("wheel", onWheel as (event: never) => void);
      remove("keydown", onKeyDown as (event: never) => void);
      remove("keyup", onKeyUp as (event: never) => void);
      remove("paste", onPaste as (event: never) => void);
      remove("focus", onFocus as (event: never) => void);
      remove("blur", onBlur as (event: never) => void);
      remove("contextmenu", onContextMenu as (event: never) => void);
    };
  }, [send]);

  const drawFrame = useCallback((frame: { png: string; width: number; height: number }) => {
    void (async () => {
      const canvasElement = canvas.current;
      const decode = domGlobals.atob;
      const BlobType = domGlobals.Blob;
      if (!canvasElement || !decode || !BlobType) return;
      const binary = decode(frame.png);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1)
        bytes[index] = binary.charCodeAt(index);
      const blob = new BlobType([bytes], { type: "image/png" });
      const context = canvasElement.getContext("2d");
      if (!context) return;
      if (canvasElement.width !== frame.width) canvasElement.width = frame.width;
      if (canvasElement.height !== frame.height) canvasElement.height = frame.height;
      const createBitmap = domGlobals.createImageBitmap;
      const Url = domGlobals.URL;
      const ImageCtor = domGlobals.Image;
      if (createBitmap) {
        const bitmap = await createBitmap(blob);
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
      } else if (Url && ImageCtor) {
        const url = Url.createObjectURL(blob);
        const image = new ImageCtor();
        image.addEventListener("load", () => {
          context.drawImage(image, 0, 0);
          Url.revokeObjectURL(url);
        });
        image.src = url;
      }
      setMessage(null);
    })().catch((error) => setMessage(errorText(error)));
  }, []);

  const subscription = useSubscription(
    craftPanelEvents,
    useMemo(() => ({ workspaceId }), [workspaceId]),
    useCallback(
      (event: PanelEvent) => {
        if (event.type === "frame") drawFrame(event);
        else if (event.type === "openUrl") void Linking.openURL(event.url);
        else
          void domGlobals.navigator?.clipboard
            ?.writeText(event.text)
            .catch((error) => setMessage(errorText(error)));
      },
      [drawFrame],
    ),
  );

  useEffect(() => {
    if (subscription.status === "error") setMessage(errorText(subscription.error));
    else if (subscription.status === "closed") setMessage("The Craft Anything panel stopped.");
  }, [subscription]);

  if (platform !== "web" || Platform.OS !== "web") {
    return (
      <Notice
        theme={theme}
        title="Craft Anything runs in Amble desktop or a browser"
        body="The native workbench panel is not available in this mobile app yet. Use your workspace agent's Craft Anything tools or open this workspace on a computer."
      />
    );
  }

  return (
    <View style={styles.surface}>
      {createDom("div", { ref: host, style: { flex: 1, minHeight: 0, minWidth: 0 } })}
      {createDom("canvas", {
        ref: canvas,
        tabIndex: 0,
        "aria-label": "Amble Craft Anything workbench. Use Tab to focus and arrow keys to move.",
        style: {
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          display: "block",
          outline: "none",
          backgroundColor: theme.colors.surface0,
        },
      })}
      {message ? (
        <View
          pointerEvents="none"
          style={[styles.overlay, { backgroundColor: theme.colors.surface2 }]}
        >
          <Text style={[styles.overlayText, { color: theme.colors.foregroundMuted }]}>
            {message}
          </Text>
        </View>
      ) : null}
      {!focused && !message ? (
        <View
          pointerEvents="none"
          style={[styles.overlay, { backgroundColor: theme.colors.surface2 }]}
        >
          <Text style={[styles.overlayText, { color: theme.colors.foregroundMuted }]}>
            Click the workbench to type or use shortcuts.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function CraftPanel({ workspaceId, theme, layout }: PluginWorkspacePanelProps) {
  const read = useRpc(craftStatus);
  const [status, setStatus] = useState<CraftStatus | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setStatus(await read({}));
    } catch {
      // leave the checking state
    }
  }, [read]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const toggleSetup = useCallback(() => setShowSetup((value) => !value), []);
  const installed = Boolean(status?.installed);
  if (!installed) {
    return (
      <ScrollView>
        <View style={styles.stack}>
          <Text style={[styles.intro, { color: theme.colors.foregroundMuted }]}>
            Study how a website, app or game works with real inspection tools. Your Amble workspace
            agent drives the same project through its Craft Anything tools. Use it only on software
            you own or may examine.
          </Text>
          <SettingsSection title="Agent">
            <Agent />
          </SettingsSection>
          <SettingsSection title="Panel">
            <Install status={status} onChange={setStatus} theme={theme} />
          </SettingsSection>
        </View>
      </ScrollView>
    );
  }
  return (
    <View style={styles.fill}>
      <Surface workspaceId={workspaceId} theme={theme} platform={layout.platform} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={showSetup ? "Hide Craft Anything setup" : "Show Craft Anything setup"}
        aria-expanded={showSetup}
        onPress={toggleSetup}
        style={[styles.disclosure, { backgroundColor: theme.colors.surface1 }]}
      >
        <Text style={[styles.disclosureText, { color: theme.colors.foreground }]}>
          {showSetup ? "Hide panel setup" : "Panel setup"}
        </Text>
      </Pressable>
      {showSetup ? (
        <ScrollView style={{ maxHeight: 260 }}>
          <View style={styles.stack}>
            <SettingsSection title="Agent">
              <Agent />
            </SettingsSection>
            <SettingsSection title="Craft Anything panel">
              <Install status={status} onChange={setStatus} theme={theme} />
            </SettingsSection>
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}
