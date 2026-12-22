/** The parts of the host's provider snapshot the agent picker reads. */
export interface ProviderEntry {
  provider: string;
  label?: string;
  enabled?: boolean;
  status: string;
  /** Absent on hosts that do not report it. */
  supportsMcpServers?: boolean;
  models?: readonly { id: string; label: string; isDefault?: boolean }[];
}

/**
 * The agents that can build: ready, able to take Craft Anything's tools as an MCP server, and with
 * a model, because agents are created by "provider/model" only. Each provider's default is first.
 */
export function agentChoices(entries: readonly ProviderEntry[]) {
  return entries.flatMap((entry) => {
    if (entry.enabled === false || entry.status !== "ready") return [];
    if (entry.supportsMcpServers === false) return [];
    const models = [...(entry.models ?? [])].sort(
      (a, b) => Number(b.isDefault ?? false) - Number(a.isDefault ?? false),
    );
    return models.map((model) => ({
      label: `${entry.label ?? entry.provider} · ${model.label}`,
      value: `${entry.provider}/${model.id}`,
    }));
  });
}
