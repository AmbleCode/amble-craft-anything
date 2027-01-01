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
    const providerName = entry.label ?? entry.provider;
    return models.map((model) => ({
      label: `${providerName} · ${model.label}`,
      model: model.label,
      providerName,
      value: `${entry.provider}/${model.id}`,
    }));
  });
}

/** The choices whose provider or model contains every word typed. */
export function matchingChoices<Choice extends { label: string }>(choices: readonly Choice[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return choices.filter((choice) => words.every((word) => choice.label.toLowerCase().includes(word)));
}
