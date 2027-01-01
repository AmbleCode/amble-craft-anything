// The release archive must hold only the runnable add-on.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { packagedFiles, selectPackaged } from "../scripts/packaged-files.mjs";

const root = path.resolve(__dirname, "..");

const EXPECTED = [
  "LICENSE",
  "LICENSE-craft-anything-APACHE",
  "LICENSE-craft-anything-MIT",
  "NOTICE.md",
  "README.md",
  "THIRD_PARTY_NOTICES.md",
  "amble-plugin.json",
  "assets/ICONS-LICENSE.txt",
  "assets/icon.png",
  "client/game-files.tsx",
  "client/home.tsx",
  "client/make.tsx",
  "client/panel.tsx",
  "client/pictures.tsx",
  "client/pins.tsx",
  "client/project.tsx",
  "client/settings.tsx",
  "client/ui.tsx",
  "client/upstream-panel.tsx",
  "client/workbench.tsx",
  "index.client.tsx",
  "index.server.ts",
  "package.json",
  "server/agent-bridge.ts",
  "server/agent-choice.ts",
  "server/bundled.ts",
  "server/cli.ts",
  "server/game.ts",
  "server/inspect.ts",
  "server/install.ts",
  "server/panel.ts",
  "server/paths.ts",
  "server/pictures.ts",
  "server/pins.ts",
  "server/preview.ts",
  "server/rebuild-config.ts",
  "server/rebuild.ts",
  "server/settings.ts",
  "shared/actions.ts",
  "shared/agents.ts",
  "shared/release.ts",
  "shared/workbench.ts",
];

describe("release packaging", () => {
  it("ships exactly the runnable add-on and its licence and notice files", () => {
    expect(packagedFiles()).toEqual(EXPECTED);
  });

  it("leaves out tests, docs, scripts, build tooling, upstream, lockfiles and CI files", () => {
    const shipped = packagedFiles() as string[];
    for (const name of shipped)
      expect(name, name).not.toMatch(
        /^(tests|docs|scripts|tools|upstream|\.github|node_modules|\.cargo-test-work)\/|^(package-lock\.json|\.npmrc|\.gitignore|tsconfig(\.tests)?\.json|vitest\.config\.ts|UPSTREAM\.(md|json)|CONTRIBUTING\.md|SECURITY\.md)$/u,
      );
  });

  it("matches the files list of package.json and names only tracked files", async () => {
    const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
    const tracked = execFileSync("git", ["-C", root, "ls-files"], { encoding: "utf8" }).split("\n");
    for (const entry of pkg.files as string[])
      expect(
        tracked.some((name) => name === entry || name.startsWith(`${entry}/`)),
        `${entry} is in "files" but not tracked`,
      ).toBe(true);
  });

  it("selects by exact name or folder, never by prefix of a longer name", () => {
    expect(selectPackaged(["server/a.ts", "serverless/b.ts", "package.json", "tests/x.ts"], ["server"])).toEqual([
      "package.json",
      "server/a.ts",
    ]);
  });

  it("is what the release workflow packages", async () => {
    const workflow = await readFile(path.join(root, ".github", "workflows", "release.yml"), "utf8");
    expect(workflow).toContain('["node", "scripts/packaged-files.mjs", "-z"]');
    expect(workflow).not.toMatch(/"git", "ls-files"/u);
  });
});
