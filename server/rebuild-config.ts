// The one AI the add-on's build CLI can use: the Amble agent reached through the panel binary.
// config.toml is the add-on's own plugin-data copy, shared by the panel and the CLI beside it.

const NL = String.fromCharCode(10);

function isAiHeader(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return false;
  const inner = trimmed.startsWith('[[') ? trimmed.slice(2, -2) : trimmed.slice(1, -1);
  return inner === 'ai' || inner.startsWith('ai.');
}

/** Drop every [ai] / [[ai.backends]] / [ai.roles] table, leaving other settings untouched. */
export function stripAiTables(existing: string): string {
  const out: string[] = [];
  let keep = true;
  for (const line of existing.split(NL)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) keep = !isAiHeader(line);
    if (keep) out.push(line);
  }
  return out.join(NL).trimEnd();
}

/** The [ai] table assigning builder and lead to the add-on's single "Amble agent" backend. */
export function ambleAiSection(panelPath: string): string {
  return [
    '[ai]',
    '[[ai.backends]]',
    'name = ' + JSON.stringify('Amble agent'),
    'kind = ' + JSON.stringify('agent_cli'),
    'model = ' + JSON.stringify('amble'),
    'command = ' + JSON.stringify(panelPath),
    'acp = true',
    '[ai.roles]',
    'builder = ' + JSON.stringify('Amble agent'),
    'lead = ' + JSON.stringify('Amble agent'),
  ].join(NL);
}

/** Merge the Amble agent table into a config.toml body, preserving unrelated settings. */
export function withAmbleAgentConfig(
  existing: string | null,
  panelPath: string,
  projectsDir: string,
): string {
  const section = ambleAiSection(panelPath);
  if (!existing || !existing.trim()) {
    return [
      'first_run_done = true',
      'mode = ' + JSON.stringify('experienced'),
      'projects_dir = ' + JSON.stringify(projectsDir),
      '',
      section,
      '',
    ].join(NL);
  }
  const kept = stripAiTables(existing);
  return kept ? kept + NL + NL + section + NL : section + NL;
}
