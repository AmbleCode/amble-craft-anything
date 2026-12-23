import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const file = (root: string) => path.join(root, "config", "amble-agent.json");

/** The "provider/model" chosen in the panel's setup, used for every build on this computer. */
export async function readAgent(root: string): Promise<string | null> {
  try {
    const saved = JSON.parse(await readFile(file(root), "utf8")) as { provider?: unknown };
    return typeof saved.provider === "string" && saved.provider ? saved.provider : null;
  } catch {
    return null;
  }
}

export async function writeAgent(root: string, provider: string): Promise<void> {
  await mkdir(path.dirname(file(root)), { recursive: true });
  await writeFile(file(root), JSON.stringify({ provider }));
}
