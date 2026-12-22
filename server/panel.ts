import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import type { z } from "zod";
import { panelFrame, type PanelInputEvent } from "../shared/actions";
import { resolveCli } from "./cli";

type Frame = z.infer<typeof panelFrame>;

interface Session {
  process: ChildProcessWithoutNullStreams;
  listeners: Set<(frame: Frame) => void>;
  closed: boolean;
  lastFrame: Frame | null;
  closeWaiters: Set<() => void>;
}

export class PanelManager {
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly root: string) {}

  private async spawnSession(directory: string): Promise<Session> {
    const binary = await resolveCli(this.root);
    if (!binary) throw new Error("Install the Craft Anything panel first.");
    const project = path.join(directory, "craft-anything.cany");
    const child = spawn(
      binary.path,
      ["--project", project, "--width", "1280", "--height", "820", "--scale", "1"],
      {
        env: { ...process.env, CRAFT_ANYTHING_CONFIG_DIR: path.join(this.root, "config") },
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
      const parsed = panelFrame.safeParse(value);
      if (!parsed.success) return;
      session.lastFrame = parsed.data;
      for (const listener of session.listeners) listener(parsed.data);
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString("utf8")}`.slice(-4000);
    });
    const finish = () => {
      if (session.closed) return;
      session.closed = true;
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
    return session;
  }

  async ensure(workspaceId: string, directory: string): Promise<void> {
    const existing = this.sessions.get(workspaceId);
    if (existing && !existing.closed) return;
    this.sessions.delete(workspaceId);
    this.sessions.set(workspaceId, await this.spawnSession(directory));
  }

  private async live(workspaceId: string, directory: string): Promise<Session> {
    await this.ensure(workspaceId, directory);
    const session = this.sessions.get(workspaceId);
    if (!session) throw new Error("The Craft Anything panel did not start.");
    return session;
  }

  async command(workspaceId: string, directory: string, event: PanelInputEvent): Promise<void> {
    const session = await this.live(workspaceId, directory);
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
    send: (frame: Frame) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const session = await this.live(workspaceId, directory);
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
    }
    this.sessions.clear();
  }
}
