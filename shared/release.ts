/**
 * The one Craft Anything release this add-on installs. Every artifact is pinned by SHA-256 taken
 * from the release's own SHA256SUMS.txt, so a changed or tampered download is refused. Move to a
 * newer release by editing this file after checking its published sums.
 */
export const CRAFT_ANYTHING_VERSION = "0.6.1";
export const CRAFT_ANYTHING_REPOSITORY = "storytold/craft-anything";

export type ArtifactKind = "zip" | "tar.gz";
export interface ReleaseArtifact {
  file: string;
  sha256: string;
  kind: ArtifactKind;
}

const base = `https://github.com/${CRAFT_ANYTHING_REPOSITORY}/releases/download/v${CRAFT_ANYTHING_VERSION}/`;

// COMPAT(craftAnythingArtifacts): macOS and Linux layouts are located by searching the extracted
// tree for the CLI; only the Windows x64 archive has been opened and run during development.
const ARTIFACTS: Record<string, ReleaseArtifact> = {
  "win32-x64": {
    file: "craft-anything-0.6.1-windows-x64-portable.zip",
    sha256: "bd370fbaa2b44dbc13581db5ffd2bf66924ed40e433c7902212aa17ca781de54",
    kind: "zip",
  },
  "win32-arm64": {
    file: "craft-anything-0.6.1-windows-arm64-portable.zip",
    sha256: "f5901243e07767ac453d8c9c9bd16f77759f1dba4a83c15032e50294b210e700",
    kind: "zip",
  },
  "linux-x64": {
    file: "craft-anything-0.6.1-linux-x86_64.tar.gz",
    sha256: "83ec0730c9117f399122b315c63ed4c3a8d31ac55bddd74cb8b33cd2f76ef704",
    kind: "tar.gz",
  },
  "linux-arm64": {
    file: "craft-anything-0.6.1-linux-aarch64.tar.gz",
    sha256: "b4255ac806e2a598b9fc6dba4e8ed2190e49baafd2f68dd7e037f3294e472941",
    kind: "tar.gz",
  },
  "darwin-x64": {
    file: "craft-anything-cli-0.6.1-macos-universal.zip",
    sha256: "ddbae05f52a5526e149f656b0b44cf73a60ad9ec0a33d718f330bf231b988c2f",
    kind: "zip",
  },
  "darwin-arm64": {
    file: "craft-anything-cli-0.6.1-macos-universal.zip",
    sha256: "ddbae05f52a5526e149f656b0b44cf73a60ad9ec0a33d718f330bf231b988c2f",
    kind: "zip",
  },
};

export function artifactFor(
  platform: string,
  arch: string,
): (ReleaseArtifact & { url: string }) | null {
  const artifact = ARTIFACTS[`${platform}-${arch}`];
  return artifact ? { ...artifact, url: base + artifact.file } : null;
}

export const cliFileName = (platform: string) =>
  platform === "win32" ? "craft-anything-cli.exe" : "craft-anything-cli";
