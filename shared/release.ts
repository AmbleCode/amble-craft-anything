/**
 * The one Amble Craft Anything panel release this add-on installs. Each platform archive is
 * built in GitHub Actions (.github/workflows/panel.yml) from the pinned upstream source with the
 * reviewed Amble patch series, released from this repository as `panel-v<version>`
 * (.github/workflows/panel-release.yml) and checked against the SHA-256 pinned here before use.
 *
 * An all-zero checksum means that archive is not published yet: nothing installs against it, the
 * panel release refuses to publish and so does the add-on release.
 */
export const CRAFT_ANYTHING_VERSION = "0.2.10";
export const CRAFT_ANYTHING_REPOSITORY = "AmbleCode/amble-craft-anything";
export const CRAFT_ANYTHING_TAG = `panel-v${CRAFT_ANYTHING_VERSION}`;
const UNPUBLISHED = "0".repeat(64);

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
    sha256: "5c9cd6b302968e93384f58cf9ce8ce6287652d33c0b1123643f190f45f18bcb0",
    kind: "zip",
  },
  "win32-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-windows-arm64.zip`,
    sha256: "ae9a627c09e27f24b2628e0d405b8653265fdc6ac754ef142634aebc21355037",
    kind: "zip",
  },
  "linux-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-linux-x64.tar.gz`,
    sha256: "bb168fc2ca0681c8502e8b9f033b22dcc7da3ef9ba01f1cc887f2a599cad0b68",
    kind: "tar.gz",
  },
  "linux-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-linux-arm64.tar.gz`,
    sha256: "ac1d9c50c0e96c25a434702bf251a85e2dcfa8b5c76c647c1778cdc097bd3e31",
    kind: "tar.gz",
  },
  "darwin-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-macos-universal.zip`,
    sha256: "26fb2ec0932c60acb3bb360d7a07c11d4ca7e700183fb046816927499c2d4c8b",
    kind: "zip",
  },
  "darwin-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-macos-universal.zip`,
    sha256: "26fb2ec0932c60acb3bb360d7a07c11d4ca7e700183fb046816927499c2d4c8b",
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

/** Every pinned archive once; macOS ships one universal archive for both architectures. */
export const pinnedArtifacts = (): ReleaseArtifact[] => [
  ...new Map(Object.values(ARTIFACTS).map((artifact) => [artifact.file, artifact])).values(),
];

export const cliFileName = (platform: string) =>
  platform === "win32" ? "craft-anything-panel.exe" : "craft-anything-panel";
