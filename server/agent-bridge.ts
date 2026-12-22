// An Agent Client Protocol (ACP) agent that is an Amble agent.
//
// Craft Anything drives coding agents over ACP and owns the Study, Build, Check and Ready flow.
// This serves that protocol on a loopback socket and runs each session as an ordinary Amble agent,
// so the host's providers, sign-ins and permission rules apply and no key passes through here.
//
// Protocol: the first line is the bridge token; every later line is one JSON-RPC message.
import { randomBytes, timingSafeEqual } from "node:crypto";
import net from "node:net";
import readline from "node:readline";

export interface AgentEvent {
  event: {
    type: string;
    item?: Record<string, unknown>;
    request?: Record<string, unknown>;
    error?: string;
  };
}

export interface BridgeAgent {
  readonly id: string;
  timeline: {
    subscribe(handler: (event: AgentEvent) => void): (() => void) & { ready?: Promise<unknown> };
  };
  send(text: string): Promise<void>;
  stop(): Promise<void>;
  respondToPermission(options: {
    requestId: string;
    response: { behavior: "allow" } | { behavior: "deny"; message?: string };
  }): Promise<void>;
}

export interface BridgeHost {
  create(options: {
    cwd: string;
    title: string;
    config: { provider: string; mcpServers: Record<string, unknown> };
  }): Promise<BridgeAgent>;
  ref(id: string): BridgeAgent;
}

export interface BridgeOptions {
  host: BridgeHost;
  /** The chosen "provider/model", or null when the person has not chosen an agent. */
  selection(): Promise<string | null>;
}

export interface AgentBridge {
  port: number;
  token: string;
  close(): Promise<void>;
}

export const NO_AGENT = "Choose an agent in Panel setup first.";

interface Rpc {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

type Send = (message: Record<string, unknown>) => void;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** ACP's stdio server list to the host's named server map. */
export function mcpServerMap(list: unknown): Record<string, unknown> {
  const servers: Record<string, unknown> = {};
  for (const entry of Array.isArray(list) ? list : []) {
    const { name, command, args, env } = entry as Record<string, unknown>;
    if (!text(name) || !text(command)) continue;
    const variables = (Array.isArray(env) ? env : []) as { name: string; value: string }[];
    servers[text(name)] = {
      type: "stdio",
      command,
      args: Array.isArray(args) ? args : [],
      env: Object.fromEntries(variables.map((item) => [item.name, item.value])),
    };
  }
  return servers;
}

/** The ACP tool kind and input Craft Anything's approval rules read. */
export function toolShape(detail: unknown, fallback: unknown) {
  const d = (detail ?? {}) as Record<string, unknown>;
  switch (d.type) {
    case "shell":
      return { kind: "execute", rawInput: { command: d.command } };
    case "read":
      return { kind: "read", rawInput: { file_path: d.filePath } };
    case "edit":
    case "write":
      return { kind: "edit", rawInput: { file_path: d.filePath } };
    case "search":
      return { kind: "search", rawInput: { query: d.query } };
    case "fetch":
      return { kind: "fetch", rawInput: { url: d.url } };
    default:
      return { kind: "other", rawInput: fallback ?? d.input ?? {} };
  }
}

function toolUpdate(item: Record<string, unknown>, seen: Set<string>) {
  const toolCallId = text(item.callId);
  const status =
    item.status === "completed" ? "completed" : item.status === "running" ? "in_progress" : "failed";
  const first = !seen.has(toolCallId);
  seen.add(toolCallId);
  return {
    sessionUpdate: first ? "tool_call" : "tool_call_update",
    toolCallId,
    title: text(item.name),
    status,
    ...toolShape(item.detail, undefined),
  };
}

/** One timeline item as an ACP session update, or null when ACP has nothing for it. */
export function sessionUpdate(item: Record<string, unknown>, seen: Set<string>) {
  switch (item.type) {
    case "assistant_message":
      return {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: text(item.text) },
      };
    case "reasoning":
      return {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: text(item.text) },
      };
    case "tool_call":
      return toolUpdate(item, seen);
    case "todo":
      return {
        sessionUpdate: "plan",
        entries: (Array.isArray(item.items) ? item.items : []).map(
          (todo: { text?: string; completed?: boolean }) => ({
            content: todo.text ?? "",
            priority: "medium",
            status: todo.completed ? "completed" : "pending",
          }),
        ),
      };
    default:
      return null;
  }
}

/** One ACP connection: at most one session and one running turn. */
export function createConnection(options: BridgeOptions, send: Send) {
  let agent: BridgeAgent | null = null;
  let running: ((stopReason: string, error?: string) => void) | null = null;
  let nextId = 0;
  const asks = new Map<number, string>();

  const reply = (id: Rpc["id"], result: unknown) => send({ jsonrpc: "2.0", id, result });
  const fail = (id: Rpc["id"], code: number, message: string) =>
    send({ jsonrpc: "2.0", id, error: { code, message } });
  const notify = (update: unknown) =>
    send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: agent?.id, update } });

  function ask(request: Record<string, unknown>) {
    const id = ++nextId;
    asks.set(id, text(request.id));
    send({
      jsonrpc: "2.0",
      id,
      method: "session/request_permission",
      params: {
        sessionId: agent?.id,
        toolCall: {
          toolCallId: text(request.id),
          title: text(request.title) || text(request.name),
          ...toolShape(request.detail, request.input),
        },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "reject", name: "Deny", kind: "reject_once" },
        ],
      },
    });
  }

  async function prompt(id: Rpc["id"], params: Record<string, unknown>) {
    const current = agent;
    if (!current) return fail(id, -32602, "No session is open.");
    if (running) return fail(id, -32600, "A message is already being answered.");
    const message = (Array.isArray(params.prompt) ? params.prompt : [])
      .map((block: { text?: string }) => block.text ?? "")
      .join("");
    const seen = new Set<string>();
    let finished = false;
    const done = new Promise<{ stopReason: string; error?: string }>((resolve) => {
      running = (stopReason, error) => {
        finished = true;
        resolve({ stopReason, error });
      };
    });
    const unsubscribe = current.timeline.subscribe(({ event }) => {
      if (finished) return;
      if (event.type === "timeline" && event.item) {
        const update = sessionUpdate(event.item, seen);
        if (update) notify(update);
      } else if (event.type === "permission_requested" && event.request) ask(event.request);
      else if (event.type === "turn_completed") running?.("end_turn");
      else if (event.type === "turn_canceled") running?.("cancelled");
      else if (event.type === "turn_failed" || event.type === "error")
        running?.("error", event.error ?? "The agent stopped with an error.");
    });
    try {
      await unsubscribe.ready;
      await current.send(message);
      const { stopReason, error } = await done;
      if (error) fail(id, -32603, error);
      else reply(id, { stopReason });
    } catch (error) {
      fail(id, -32603, error instanceof Error ? error.message : String(error));
    } finally {
      unsubscribe();
      running = null;
      asks.clear();
    }
  }

  async function request(message: Rpc) {
    const { id, method, params = {} } = message;
    switch (method) {
      case "initialize":
        return reply(id, {
          protocolVersion: 1,
          agentCapabilities: { loadSession: true },
          authMethods: [],
        });
      case "session/new": {
        const provider = await options.selection();
        if (!provider) return fail(id, -32602, NO_AGENT);
        agent = await options.host.create({
          cwd: text(params.cwd),
          title: "Craft Anything",
          config: { provider, mcpServers: mcpServerMap(params.mcpServers) },
        });
        return reply(id, { sessionId: agent.id });
      }
      case "session/load":
        agent = options.host.ref(text(params.sessionId));
        return reply(id, {});
      case "session/prompt":
        return prompt(id, params);
      case "session/cancel":
        await agent?.stop();
        running?.("cancelled");
        return;
      default:
        if (id !== undefined) fail(id, -32601, `${method} is not offered.`);
    }
  }

  async function response(message: Rpc) {
    const requestId = asks.get(message.id as number);
    if (!requestId || !agent) return;
    asks.delete(message.id as number);
    const outcome = (message.result as { outcome?: { optionId?: string } } | undefined)?.outcome;
    await agent.respondToPermission({
      requestId,
      response: outcome?.optionId === "allow" ? { behavior: "allow" } : { behavior: "deny" },
    });
  }

  return {
    async line(line: string) {
      let message: Rpc;
      try {
        message = JSON.parse(line) as Rpc;
      } catch {
        return;
      }
      try {
        await (message.method ? request(message) : response(message));
      } catch (error) {
        if (message.method && message.id !== undefined)
          fail(message.id, -32603, error instanceof Error ? error.message : String(error));
      }
    },
    /** The caller went away: a turn nobody reads is stopped. */
    async close() {
      if (!running) return;
      running("cancelled");
      await agent?.stop().catch(() => {});
    },
  };
}

export function startAgentBridge(options: BridgeOptions): Promise<AgentBridge> {
  const token = randomBytes(32).toString("hex");
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    const connection = createConnection(options, (message) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
    });
    let trusted = false;
    const lines = readline.createInterface({ input: socket });
    lines.on("line", (line) => {
      if (trusted) return void connection.line(line);
      const given = Buffer.from(line);
      const expected = Buffer.from(token);
      trusted = given.length === expected.length && timingSafeEqual(given, expected);
      if (!trusted) socket.destroy();
    });
    // readline re-emits the socket's error; unheard, a dropped caller would end the plugin server.
    lines.on("error", () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      sockets.delete(socket);
      void connection.close();
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({
        port: (server.address() as net.AddressInfo).port,
        token,
        close: () =>
          new Promise<void>((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}
