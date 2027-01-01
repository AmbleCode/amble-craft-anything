import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAgent, writeAgent } from "../server/agent-choice";
import { agentChoices, matchingChoices } from "../shared/agents";

const models = [
  { id: "small", label: "Small" },
  { id: "large", label: "Large", isDefault: true },
];

describe("build agent choice", () => {
  it("finds a model by provider and model words", () => {
    const choices = agentChoices([
      { provider: "claude", label: "Claude", status: "ready", models },
      { provider: "codex", label: "Codex", status: "ready", models },
    ]);
    expect(matchingChoices(choices, "codex lar").map((c) => c.value)).toEqual(["codex/large"]);
    expect(matchingChoices(choices, "")).toHaveLength(4);
  });

  it("offers only ready, MCP-capable agents, as provider/model with the default first", () => {
    const choices = agentChoices([
      { provider: "claude", label: "Claude", status: "ready", models },
      { provider: "a", status: "ready", supportsMcpServers: false, models },
      { provider: "b", status: "error", models },
      { provider: "c", status: "ready", enabled: false, models },
      { provider: "d", status: "ready" },
    ]);
    expect(choices.map((choice) => choice.value)).toEqual(["claude/large", "claude/small"]);
  });

  it("remembers the choice on this computer", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "craft-agent-"));
    expect(await readAgent(root)).toBeNull();
    await writeAgent(root, "claude/large");
    expect(await readAgent(root)).toBe("claude/large");
    await rm(root, { recursive: true, force: true });
  });
});
