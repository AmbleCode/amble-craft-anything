/**
 * The one Amble Craft Anything panel release this add-on installs. Each platform archive is
 * built in GitHub Actions from the pinned upstream source in ./upstream with the reviewed Amble
 * patch series, and every artifact is checked against this pinned SHA-256 before use.
 *
 * Version 0.2.7 is prepared for the 0.2.7 host release and does not touch 0.2.6 releases.
 * The checksums below are for the archives built by the Craft Anything panel release assets
 * workflow; the owner still attaches them to the craft-anything-v0.2.7 release when approving.
 */
export const CRAFT_ANYTHING_VERSION = "0.2.7";
export const CRAFT_ANYTHING_REPOSITORY = "AmbleCode/amble-releases";
export const CRAFT_ANYTHING_TAG = `craft-anything-v${CRAFT_ANYTHING_VERSION}`;

export type ArtifactKind = "zip" | "tar.gz";
export interface ReleaseArtifact {
  file: string;
  sha256: string;
  kind: ArtifactKind;
}

const base = `https://github.com/${CRAFT_ANYTHING_REPOSITORY}/releases/download/${CRAFT_ANYTHING_TAG}/`;

const ARTIFACTS: Record<string, ReleaseArtifact> = {
  "win32-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-windows-x64.zip`,
    sha256: "cd5d88cbd5c6dc8957d68f7b1b4126b1aaea2d12e6691da8aa453c7e4cb6e9ef",
    kind: "zip",
  },
  "win32-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-windows-arm64.zip`,
    sha256: "ee2bdbfd694578e72d3c19123ec8176da64f8b1119de3325625bf5209a4624b6",
    kind: "zip",
  },
  "linux-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-linux-x64.tar.gz`,
    sha256: "4ba2ebc6b2738ceb21d5ff2fd325559c653447caaa68e833667b1e48c6be9645",
    kind: "tar.gz",
  },
  "linux-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-linux-arm64.tar.gz`,
    sha256: "8e8f2c03430f5c36e5d1b917828feb1b9ccfdeff1448a98e0449c33d2f3343f6",
    kind: "tar.gz",
  },
  "darwin-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-macos-universal.zip`,
    sha256: "3d7c496b4910b573140807d6cc297b5a61a6ed3b6dc8630803faad68ddf9dd05",
    kind: "zip",
  },
  "darwin-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-macos-universal.zip`,
    sha256: "3d7c496b4910b573140807d6cc297b5a61a6ed3b6dc8630803faad68ddf9dd05",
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
  platform === "win32" ? "craft-anything-panel.exe" : "craft-anything-panel";
