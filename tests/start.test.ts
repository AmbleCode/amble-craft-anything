import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { agentChoices } from "../shared/agents";

const host = vi.hoisted(() => ({
  entries: [] as unknown[],
  created: [] as { provider: string }[],
}));

vi.mock("react-native", () => ({
  Pressable: "Pressable",
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Text: "Text",
  View: "View",
}));
vi.mock("@getpaseo/plugin", () => ({
  defineRpc: (contract: unknown) => contract,
  defineSettings: (contract: unknown) => contract,
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  ScrollView: "ScrollView",
  SettingsAction: "SettingsAction",
  SettingsCard: "SettingsCard",
  SettingsInput: "SettingsInput",
  SettingsRow: "SettingsRow",
  SettingsSection: "SettingsSection",
  SettingsSelect: "SettingsSelect",
  SettingsSwitch: "SettingsSwitch",
}));
vi.mock("../client/inspector", () => ({ Inspector: () => null }));
vi.mock("../client/parts", () => ({
  EmptyState: () => null,
  Panel: ({ children }: { children?: ReactNode }) => children,
  Segmented: () => null,
  StatusPill: () => null,
}));
vi.mock("@getpaseo/plugin/client", () => {
  // Same check as parseProviderModel in the host SDK (app/packages/client/src/index.ts).
  const agents = {
    create: async ({ config }: { config: { provider: string } }) => {
      const separator = config.provider.indexOf("/");
      if (separator <= 0 || separator === config.provider.length - 1)
        throw new Error('Expected config.provider in "provider/model" format');
      host.created.push(config);
    },
  };
  const paseo = {
    providers: { snapshot: async () => ({ entries: host.entries }) },
    workspaces: { ref: () => ({ agents }) },
    agents: { list: async () => ({ entries: [] }) },
  };
  const status = async () => ({ installed: true, supported: true, version: "1", source: "path" });
  const settings = { status: "ready", values: { mode: "clean-room" }, revision: 1, saving: false };
  return { usePaseo: () => paseo, useRpc: () => status, useSettings: () => settings };
});

const claude = {
  provider: "claude",
  label: "Claude",
  enabled: true,
  status: "ready",
  models: [
    { id: "small", label: "Small" },
    { id: "vendor/large", label: "Large", isDefault: true },
  ],
};

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("Start crafting", () => {
  it("creates the agent with a provider and model", async () => {
    host.entries = [claude];
    const { CraftPanel } = await import("../client/panel");
    const theme = { colors: {} };
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(createElement(CraftPanel as never, { workspaceId: "w", theme }));
    });
    const request = view.root
      .findAll((node) => String(node.type) === "SettingsInput")
      .find((node) => node.props.label === "What should the new website do?");
    await act(async () => request?.props.onChangeText("A landing page"));
    const action = view.root
      .findAll((node) => String(node.type) === "SettingsAction")
      .find((node) => node.props.actionLabel === "Start crafting");
    await act(async () => action?.props.onPress());

    expect(action?.props.error).toBeNull();
    expect(action?.props.hint).toContain("Started.");
    expect(host.created).toEqual([{ provider: "claude/vendor/large" }]);
  });

  it("offers only ready agents that list a model and accept tools", () => {
    expect(
      agentChoices([
        claude,
        { ...claude, provider: "off", enabled: false },
        { ...claude, provider: "loading", status: "loading" },
        { ...claude, provider: "empty", models: [] },
        { ...claude, provider: "no-tools", supportsMcpServers: false },
        { provider: "plain", status: "ready", models: [{ id: "only", label: "Only" }] },
      ]),
    ).toEqual([
      { label: "Claude · Large", value: "claude/vendor/large" },
      { label: "plain · Only", value: "plain/only" },
    ]);
  });
});
