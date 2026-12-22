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

interface ProviderReader {
  snapshot(options: { cwd: string }): Promise<{ entries: readonly ProviderEntry[] }>;
  waitForReady(options: {
    cwd: string;
    timeoutMs: number;
  }): Promise<{ entries: readonly ProviderEntry[] }>;
}

/**
 * Whether an agent of this provider can be given the tools. Anything the host cannot confirm
 * counts as no: a missing tool is recoverable, an agent that fails to open is not.
 */
export async function takesTools(providers: ProviderReader, provider: string, cwd: string) {
  const find = (result: { entries: readonly ProviderEntry[] }) =>
    result.entries.find((entry) => entry.provider === provider);
  try {
    let entry = find(await providers.snapshot({ cwd }));
    // Right after a restart the host may still be reading what this agent supports. The wait
    // stays well inside the host's time limit for this hook.
    if (entry?.status === "loading" && entry.supportsMcpServers === undefined)
      entry = find(await providers.waitForReady({ cwd, timeoutMs: 10_000 }));
    // Older hosts report no capability on a ready agent; those were always offered the tools.
    return entry?.supportsMcpServers ?? entry?.status === "ready";
  } catch {
    return false;
  }
}
