import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import { panelEvent, type PanelEvent, type PanelInputEvent } from "../shared/actions";
import { startAgentBridge, type AgentBridge, type BridgeHost } from "./agent-bridge";
import { readAgent } from "./agent-choice";
import { resolveCli } from "./cli";

type Frame = Extract<PanelEvent, { type: "frame" }>;

interface Session {
  process: ChildProcessWithoutNullStreams;
  listeners: Set<(event: PanelEvent) => void>;
  closed: boolean;
  lastFrame: Frame | null;
  closeWaiters: Set<() => void>;
  bridge?: AgentBridge | null;
}

export class PanelManager {
  private readonly sessions = new Map<string, Session>();
  private readonly starting = new Map<string, Promise<void>>();

  constructor(private readonly root: string) {}

  private async spawnSession(directory: string, host?: BridgeHost): Promise<Session> {
    const binary = await resolveCli(this.root);
    if (!binary) throw new Error("Install the Craft Anything panel first.");
    const project = path.join(directory, "craft-anything.cany");
    const bridge: AgentBridge | null = host
      ? await startAgentBridge({ host, selection: () => readAgent(this.root) })
      : null;
    const child = spawn(
      binary.path,
      [
        "--project",
        project,
        // What gets built stays inside the workspace, unless the person picked another folder.
        "--projects-dir",
        path.join(directory, "craft-anything"),
        "--width",
        "1280",
        "--height",
        "820",
        "--scale",
        "1",
      ],
      {
        env: {
          ...process.env,
          CRAFT_ANYTHING_CONFIG_DIR: path.join(this.root, "config"),
          ...(bridge
            ? {
                AMBLE_CRAFT_BRIDGE_PORT: String(bridge.port),
                AMBLE_CRAFT_BRIDGE_TOKEN: bridge.token,
              }
            : {}),
        },
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    const session: Session = {
      process: child,
      listeners: new Set(),
      closed: false,
      lastFrame: null,
      closeWaiters: new Set(),
    };
    const lines = readline.createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      if (!line.startsWith("{")) return;
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        return;
      }
      const parsed = panelEvent.safeParse(value);
      if (!parsed.success) return;
      // Only frames are replayed to a new viewer; a copy or a link happens once.
      if (parsed.data.type === "frame") session.lastFrame = parsed.data;
      for (const listener of session.listeners) listener(parsed.data);
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString("utf8")}`.slice(-4000);
    });
    const finish = () => {
      if (session.closed) return;
      session.closed = true;
      void bridge?.close();
      if (stderr.trim()) console.warn(`[craft-anything-panel] ${stderr.trim()}`);
      for (const waiter of session.closeWaiters) waiter();
      session.closeWaiters.clear();
      session.listeners.clear();
    };
    child.on("exit", finish);
    child.on("error", (error) => {
      stderr = `${stderr}\n${error.message}`;
      finish();
    });
    session.bridge = bridge;
    return session;
  }

  async ensure(workspaceId: string, directory: string, host?: BridgeHost): Promise<void> {
    const existing = this.sessions.get(workspaceId);
    if (existing && !existing.closed) return;
    // The stream and the first resize arrive together; they must share one process.
    let starting = this.starting.get(workspaceId);
    if (!starting) {
      this.sessions.delete(workspaceId);
      starting = this.spawnSession(directory, host)
        .then((session) => void this.sessions.set(workspaceId, session))
        .finally(() => this.starting.delete(workspaceId));
      this.starting.set(workspaceId, starting);
    }
    await starting;
  }

  private async live(workspaceId: string, directory: string, host?: BridgeHost): Promise<Session> {
    await this.ensure(workspaceId, directory, host);
    const session = this.sessions.get(workspaceId);
    if (!session) throw new Error("The Craft Anything panel did not start.");
    return session;
  }

  async command(
    workspaceId: string,
    directory: string,
    event: PanelInputEvent,
    host?: BridgeHost,
  ): Promise<void> {
    const session = await this.live(workspaceId, directory, host);
    if (session.closed) throw new Error("The Craft Anything panel stopped. Reopen the panel.");
    const line =
      event.kind === "resize"
        ? { type: "resize", width: event.width, height: event.height, scale: event.scale }
        : event.kind === "open"
          ? { type: "open", path: event.path }
          : { type: "input", event };
    session.process.stdin.write(`${JSON.stringify(line)}\n`);
  }

  async stream(
    workspaceId: string,
    directory: string,
    send: (event: PanelEvent) => void,
    signal: AbortSignal,
    host?: BridgeHost,
  ): Promise<void> {
    const session = await this.live(workspaceId, directory, host);
    if (session.lastFrame) send(session.lastFrame);
    await new Promise<void>((resolve) => {
      const done = () => {
        session.listeners.delete(send);
        signal.removeEventListener("abort", done);
        resolve();
      };
      session.listeners.add(send);
      signal.addEventListener("abort", done, { once: true });
      if (session.closed) done();
      else session.closeWaiters.add(done);
      if (signal.aborted) done();
    });
  }

  dispose(): void {
    for (const session of this.sessions.values()) {
      session.closed = true;
      try {
        session.process.stdin.write(`${JSON.stringify({ type: "shutdown" })}\n`);
      } catch {
        // already gone
      }
      session.process.kill();
      void session.bridge?.close();
    }
    this.sessions.clear();
  }
}
