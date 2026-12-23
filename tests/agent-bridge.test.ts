import net from "node:net";
import readline from "node:readline";
import { afterEach, describe, expect, it } from "vitest";
import {
  NO_AGENT,
  mcpServerMap,
  startAgentBridge,
  toolShape,
  type AgentBridge,
  type AgentEvent,
  type BridgeHost,
} from "../server/agent-bridge";

function fakeHost() {
  const log: unknown[] = [];
  let listener: ((event: AgentEvent) => void) | null = null;
  const agent = {
    id: "agent-1",
    timeline: {
      subscribe(handler: (event: AgentEvent) => void) {
        listener = handler;
        return Object.assign(() => void (listener = null), { ready: Promise.resolve() });
      },
    },
    send: async (message: string) => void log.push({ send: message }),
    stop: async () => void log.push("stop"),
    respondToPermission: async (answer: unknown) => void log.push({ answer }),
  };
  const host: BridgeHost = {
    create: async (options) => {
      log.push({ create: options });
      return agent;
    },
    ref: () => agent,
  };
  return { host, log, emit: (event: AgentEvent["event"]) => listener?.({ event }) };
}

let bridge: AgentBridge | null = null;
afterEach(async () => {
  await bridge?.close();
  bridge = null;
});

async function connect(host: BridgeHost, selection: string | null, token?: string) {
  bridge = await startAgentBridge({ host, selection: async () => selection });
  const socket = net.connect(bridge.port, "127.0.0.1");
  socket.on("error", () => {});
  const queue: Record<string, any>[] = [];
  const waiting: ((value: Record<string, any>) => void)[] = [];
  const lines = readline.createInterface({ input: socket });
  lines.on("error", () => {});
  lines.on("line", (line) => {
    const value = JSON.parse(line);
    const next = waiting.shift();
    if (next) next(value);
    else queue.push(value);
  });
  socket.write(`${token ?? bridge.token}\n`);
  return {
    socket,
    write: (message: object) => socket.write(`${JSON.stringify(message)}\n`),
    read: () =>
      new Promise<Record<string, any>>((resolve) => {
        const value = queue.shift();
        if (value) resolve(value);
        else waiting.push(resolve);
      }),
  };
}

const session = {
  jsonrpc: "2.0",
  id: 2,
  method: "session/new",
  params: {
    cwd: "/work/project",
    mcpServers: [{ name: "craft_anything", command: "cli", args: ["mcp"], env: [] }],
  },
};
const promptMessage = {
  jsonrpc: "2.0",
  id: 3,
  method: "session/prompt",
  params: { sessionId: "agent-1", prompt: [{ type: "text", text: "Build it" }] },
};

describe("agent bridge", () => {
  it("runs a session as an Amble agent with Craft Anything's tools", async () => {
    const fake = fakeHost();
    const client = await connect(fake.host, "claude/sonnet");
    client.write(session);
    expect((await client.read()).result).toEqual({ sessionId: "agent-1" });
    expect(fake.log[0]).toEqual({
      create: {
        cwd: "/work/project",
        title: "Craft Anything",
        config: {
          provider: "claude/sonnet",
          mcpServers: {
            craft_anything: { type: "stdio", command: "cli", args: ["mcp"], env: {} },
          },
        },
      },
    });
    client.write(promptMessage);
    await expect.poll(() => fake.log).toContainEqual({ send: "Build it" });
    fake.emit({ type: "timeline", item: { type: "assistant_message", text: "Studying" } });
    expect((await client.read()).params.update).toEqual({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Studying" },
    });
    fake.emit({
      type: "permission_requested",
      request: { id: "p1", name: "Bash", detail: { type: "shell", command: "npm install" } },
    });
    // Never ACP's session/request_permission: Craft Anything's rules would answer that itself.
    const notice = await client.read();
    expect(notice.method).toBe("session/update");
    expect(notice.params.update.content.text).toContain("Waiting for your permission: Bash.");
    client.write({
      jsonrpc: "2.0",
      id: 1,
      result: { outcome: { outcome: "selected", optionId: "allow" } },
    });
    fake.emit({ type: "turn_completed" });
    expect((await client.read()).result).toEqual({ stopReason: "end_turn" });
    expect(fake.log.filter((entry) => (entry as any).answer)).toEqual([]);
  });

  it("reports a failed turn and stops one whose caller left", async () => {
    const fake = fakeHost();
    const client = await connect(fake.host, "codex/gpt");
    client.write(session);
    await client.read();
    client.write(promptMessage);
    await expect.poll(() => fake.log).toContainEqual({ send: "Build it" });
    fake.emit({ type: "turn_failed", error: "Signed out" });
    expect((await client.read()).error.message).toBe("Signed out");
    client.write({ ...promptMessage, id: 4 });
    await expect.poll(() => fake.log.filter((entry) => (entry as any).send).length).toBe(2);
    client.socket.destroy();
    await expect.poll(() => fake.log).toContain("stop");
  });

  it("survives a caller whose connection is reset", async () => {
    const fake = fakeHost();
    const client = await connect(fake.host, "codex/gpt");
    client.write(session);
    await client.read();
    client.write(promptMessage);
    await expect.poll(() => fake.log).toContainEqual({ send: "Build it" });
    client.socket.resetAndDestroy();
    await expect.poll(() => fake.log).toContain("stop");
  });

  it("starts nothing without a chosen agent", async () => {
    const fake = fakeHost();
    const client = await connect(fake.host, null);
    client.write(session);
    expect((await client.read()).error.message).toBe(NO_AGENT);
    expect(fake.log).toEqual([]);
  });

  it("drops a caller without the token", async () => {
    const fake = fakeHost();
    const client = await connect(fake.host, "claude/sonnet", "wrong");
    await new Promise((resolve) => client.socket.once("close", resolve));
    expect(fake.log).toEqual([]);
  });

  it("maps tools and servers", () => {
    expect(toolShape({ type: "write", filePath: "a.ts" }, undefined)).toEqual({
      kind: "edit",
      rawInput: { file_path: "a.ts" },
    });
    expect(mcpServerMap([{ name: "", command: "x" }, {}])).toEqual({});
  });
});
