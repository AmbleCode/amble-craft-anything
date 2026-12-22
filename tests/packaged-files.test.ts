// The release archive must hold only the runnable add-on.
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { packagedFiles } from "../scripts/packaged-files.mjs";

const EXPECTED = [
  "LICENSE",
  "README.md",
  "THIRD_PARTY_NOTICES.md",
  "assets/ICONS-LICENSE.txt",
  "assets/icon.png",
  "client/inspector.tsx",
  "client/panel.tsx",
  "client/parts.tsx",
  "index.client.tsx",
  "index.server.ts",
  "package.json",
  "paseo-plugin.json",
  "server/cli.ts",
  "server/inspect.ts",
  "server/install.ts",
  "server/mcp.ts",
  "server/paths.ts",
  "shared/actions.ts",
  "shared/agents.ts",
  "shared/prompt.ts",
  "shared/release.ts",
  "shared/settings.ts",
];

describe("release packaging", () => {
  it("ships exactly the runnable add-on and its licence and notice files", () => {
    expect(packagedFiles()).toEqual(EXPECTED);
  });
});
