import { describe, expect, it, vi } from "vitest";
import contribute from "../index.server";

const host = vi.hoisted(() => ({
  values: { mode: "clean-room", allowRun: false, allTools: false, allAgents: true },
}));

vi.mock("@getpaseo/plugin", () => ({
  defineRpc: (contract: unknown) => contract,
  defineSettings: (contract: unknown) => contract,
}));
vi.mock("../server/cli", () => ({
  readStatus: async () => ({}),
  resolveCli: async () => ({ path: "craft-anything-cli" }),
}));

type Entry = { provider: string; status: string; supportsMcpServers?: boolean };
type Hook = (
  payload: unknown,
  context: unknown,
) => Promise<{ mcpServers: Record<string, unknown> } | undefined>;

async function open(
  provider: string,
  snapshot: () => Entry[],
  { labels = {}, ready = [] as Entry[] } = {},
) {
  let hook!: Hook;
  contribute({
    registerSettings: () => ({ read: async () => ({ status: "ready", values: host.values }) }),
    handle: () => undefined,
    addHook: (_name: string, handler: Hook) => {
      hook = handler;
      return () => undefined;
    },
  } as never);
  const providers = {
    snapshot: async () => ({ entries: snapshot() }),
    waitForReady: async () => ({ entries: ready }),
  };
  const request = { purpose: "interactive", provider, cwd: "/w", labels, mcpServers: {} };
  const result = await hook({ request }, { paseo: { providers } });
  return Object.keys(result?.mcpServers ?? {});
}

const ready = (provider: string, supportsMcpServers?: boolean): Entry => ({
  provider,
  status: "ready",
  supportsMcpServers,
});
const loading: Entry = { provider: "claude", status: "loading" };

describe("Offer to every agent", () => {
  it("attaches the tools to an agent that takes MCP servers", async () => {
    expect(await open("claude", () => [ready("claude", true)])).toEqual(["craft_anything"]);
    expect(await open("old", () => [ready("old")])).toEqual(["craft_anything"]);
  });

  it("leaves an agent that cannot take them alone, so it still opens", async () => {
    expect(await open("pi", () => [ready("pi", false)])).toEqual([]);
    expect(await open("gone", () => [ready("claude", true)])).toEqual([]);
    expect(
      await open("claude", () => {
        throw new Error("unavailable");
      }),
    ).toEqual([]);
  });

  it("waits while the host is still reading what the agent supports", async () => {
    const after = { ready: [ready("claude", true)] };
    expect(await open("claude", () => [loading], after)).toEqual(["craft_anything"]);
  });

  it("does not ask for agents started from the panel", async () => {
    const labels = { "craft-anything/enabled": "true" };
    expect(await open("claude", () => [], { labels })).toEqual(["craft_anything"]);
  });
});
