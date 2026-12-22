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
 * One choice per ready agent, on its default model. The value is "provider/model", the only form
 * agents.create accepts, so an agent that lists no model cannot be offered. The tools reach the
 * agent as an MCP server, and the host refuses to start an agent that cannot take one.
 */
export function agentChoices(entries: readonly ProviderEntry[]) {
  return entries.flatMap((entry) => {
    if (entry.enabled === false || entry.status !== "ready") return [];
    if (entry.supportsMcpServers === false) return [];
    const model = entry.models?.find((item) => item.isDefault) ?? entry.models?.[0];
    if (!model) return [];
    return [
      {
        label: `${entry.label ?? entry.provider} · ${model.label}`,
        value: `${entry.provider}/${model.id}`,
      },
    ];
  });
}
