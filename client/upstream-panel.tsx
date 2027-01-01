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
  Combobox,
  Loading,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsRow,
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
import { agentChoices, matchingChoices } from "../shared/agents";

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
  isComposing?: boolean;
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
  style: { cursor: string };
  parentNode: { appendChild(node: unknown): void } | null;
  addEventListener(type: string, listener: (event: never) => void, options?: unknown): void;
  removeEventListener(type: string, listener: (event: never) => void, options?: unknown): void;
  focus(): void;
}
interface ImeLike {
  value: string;
  style: Record<string, string>;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: (event: never) => void): void;
  focus(options?: { preventScroll: boolean }): void;
  remove(): void;
}
interface FileLike {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}
interface PickerLike {
  type: string;
  multiple: boolean;
  accept: string;
  files: ArrayLike<FileLike> | null;
  onchange: (() => void) | null;
  click(): void;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 8;

async function toBase64(file: FileLike): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return domGlobals.btoa!(binary);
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
  document?: { createElement(tag: "textarea" | "input"): unknown };
  btoa?: (binary: string) => string;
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

export function Install({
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

/** Which Amble model builds; the first ready one until changed. */
export function Agent() {
  const paseo = usePaseo();
  const read = useRpc(craftAgentGet);
  const write = useRpc(craftAgentSet);
  const [options, setOptions] = useState<ReturnType<typeof agentChoices> | null>(null);
  const [provider, setProvider] = useState("");
  const [error, setError] = useState<string | null>(null);
  const choose = useCallback(
    (value: string) => {
      setProvider(value);
      setError(null);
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

  const chosen = options?.find((option) => option.value === provider);
  const value = useMemo(
    () => (provider ? { id: provider, label: chosen?.label ?? provider } : null),
    [provider, chosen?.label],
  );
  const search = useCallback(
    async ({ query }: { query: string }) =>
      matchingChoices(options ?? [], query).map((option) => ({
        id: option.value,
        label: option.model,
        description: option.providerName,
      })),
    [options],
  );
  const select = useCallback(({ item }: { item: { id: string } }) => choose(item.id), [choose]);
  const hint = options?.length === 0 ? "No ready model can use Craft Anything's tools." : undefined;

  return (
    <SettingsCard>
      {Combobox ? (
        <SettingsRow label="Model" hint={hint}>
          <Combobox
            title="Model"
            icon="Sparkles"
            value={value}
            search={search}
            onSelect={select}
            disabled={!options?.length}
          />
        </SettingsRow>
      ) : (
        <SettingsSelect
          label="Model"
          hint={hint}
          value={provider}
          options={options ?? []}
          onValueChange={choose}
        />
      )}
      {error ? <Text style={styles.noticeBody}>{error}</Text> : null}
    </SettingsCard>
  );
}

/**
 * The panel program, fetched the first time Craft Anything is opened: it is too large to ship
 * inside the add-on. `automatic` is off after the person removed it, so it does not come back.
 */
export function Setup({
  status,
  onChange,
  automatic,
}: {
  status: CraftStatus;
  onChange: (status: CraftStatus) => void;
  automatic: boolean;
}) {
  const install = useRpc(craftInstall);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const start = useCallback(() => {
    setBusy(true);
    setError(null);
    install({})
      .then(onChange)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  }, [install, onChange]);

  useEffect(() => {
    if (!automatic || !status.supported || started.current) return;
    started.current = true;
    start();
  }, [automatic, status.supported, start]);

  if (!status.supported)
    return (
      <Text style={styles.noticeBody}>Amble's Craft Anything build has no package for this computer.</Text>
    );
  if (busy)
    return (
      <View style={styles.notice}>
        <Loading />
        <Text style={styles.noticeBody}>
          Setting up Craft Anything. It downloads once (about 70 to 140 MB) and is checked before use.
        </Text>
      </View>
    );
  return (
    <SettingsCard>
      <SettingsAction
        label={error ? "Setup did not finish" : "Craft Anything was removed from this computer"}
        error={error}
        actionLabel={error ? "Try again" : "Set up again"}
        onPress={start}
      />
    </SettingsCard>
  );
}

/** The real stripped Craft Anything egui workbench rendered by the native panel process. */
export function Surface({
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

  /** Sends files from this device to the workbench, which attaches or opens them. */
  const sendFiles = useCallback(
    async (list: ArrayLike<FileLike>) => {
      const files = Array.from(list);
      const total = files.reduce((sum, file) => sum + file.size, 0);
      if (!files.length) return;
      if (files.length > MAX_FILES || total > MAX_FILE_BYTES) {
        setMessage(`Add up to ${MAX_FILES} files, 10 MB together, at a time.`);
        return;
      }
      send({
        kind: "drop",
        files: await Promise.all(
          files.map(async (file) => ({ name: file.name, data: await toBase64(file) })),
        ),
      });
    },
    [send],
  );

  const pickFiles = useCallback(() => {
    const input = domGlobals.document?.createElement("input") as unknown as PickerLike | undefined;
    if (!input) return;
    input.type = "file";
    input.multiple = true;
    input.accept = "image/*,video/mp4,video/webm,video/quicktime";
    input.onchange = () => {
      if (input.files) void sendFiles(input.files);
    };
    input.click();
  }, [sendFiles]);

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
      ime.focus({ preventScroll: true });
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
      // An input method is composing: its finished text arrives with "compositionend".
      if (event.isComposing || event.key === "Process") return;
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
    // Keys go to a hidden text field so that input methods (CJK and others) can compose in it.
    const ime = domGlobals.document!.createElement("textarea") as unknown as ImeLike;
    ime.setAttribute("aria-label", "Craft Anything text input");
    ime.setAttribute("autocomplete", "off");
    Object.assign(ime.style, {
      position: "absolute",
      left: "0",
      bottom: "0",
      width: "1px",
      height: "1px",
      opacity: "0",
      pointerEvents: "none",
    });
    element.parentNode!.appendChild(ime);
    const onCompositionEnd = (event: { data?: string }) => {
      if (event.data) send({ kind: "text", text: event.data });
      ime.value = "";
    };
    const onInput = (event: { isComposing?: boolean }) => {
      if (!event.isComposing) ime.value = "";
    };
    const onCanvasFocus = () => ime.focus({ preventScroll: true });
    const onDragOver = (event: { preventDefault(): void }) => event.preventDefault();
    const onDrop = (event: {
      preventDefault(): void;
      stopPropagation(): void;
      dataTransfer?: { files: ArrayLike<FileLike> };
    }) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) void sendFiles(event.dataTransfer.files);
    };
    const listen = (
      target: { addEventListener: CanvasLike["addEventListener"] },
      type: string,
      listener: unknown,
      options?: unknown,
    ) => target.addEventListener(type, listener as (event: never) => void, options);
    const canvasListeners: [string, unknown, unknown?][] = [
      ["pointerdown", onPointerDown],
      ["pointerup", onPointerUp],
      ["pointermove", onPointerMove],
      ["pointerleave", onPointerLeave],
      ["wheel", onWheel, { passive: false }],
      ["focus", onCanvasFocus],
      ["contextmenu", onContextMenu],
      ["dragover", onDragOver],
      ["drop", onDrop],
    ];
    for (const [type, listener, options] of canvasListeners)
      listen(element, type, listener, options);
    listen(ime, "keydown", onKeyDown);
    listen(ime, "keyup", onKeyUp);
    listen(ime, "paste", onPaste);
    listen(ime, "focus", onFocus);
    listen(ime, "blur", onBlur);
    listen(ime, "input", onInput);
    listen(ime, "compositionend", onCompositionEnd);
    return () => {
      for (const [type, listener] of canvasListeners)
        element.removeEventListener(type, listener as (event: never) => void);
      ime.remove();
    };
  }, [send, sendFiles]);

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
        else if (event.type === "pickFiles") pickFiles();
        else if (event.type === "cursor") {
          if (canvas.current) canvas.current.style.cursor = event.cursor;
        }
        else
          void domGlobals.navigator?.clipboard
            ?.writeText(event.text)
            .catch((error) => setMessage(errorText(error)));
      },
      [drawFrame, pickFiles],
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

export function UpstreamPanel({ workspaceId, theme, layout }: PluginWorkspacePanelProps) {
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
