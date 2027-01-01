/**
 * The one Amble Craft Anything panel release this add-on installs. Each platform archive is
 * built in GitHub Actions (.github/workflows/panel.yml) from the pinned upstream source with the
 * reviewed Amble patch series, released from this repository as `panel-v<version>`
 * (.github/workflows/panel-release.yml) and checked against the SHA-256 pinned here before use.
 *
 * An all-zero checksum means that archive is not published yet: nothing installs against it, the
 * panel release refuses to publish and so does the add-on release.
 */
/** The panel program's version; the add-on in package.json may be newer than it. */
export const CRAFT_ANYTHING_VERSION = "0.2.11";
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
    sha256: "5980d93f82ee84c5ab5f9aaeac6e5797503bc2839035e8cfae427e8d4505aac9",
    kind: "zip",
  },
  "win32-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-windows-arm64.zip`,
    sha256: "04ecac8c1b60ada2783ba1c3eed922b01bb5ae5411051ffde6341fa56bd5999e",
    kind: "zip",
  },
  "linux-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-linux-x64.tar.gz`,
    sha256: "40ff5ebae8804e1943cb7331c7ac0b6bfd90e1bc46b45ee1623c52236c7a8d09",
    kind: "tar.gz",
  },
  "linux-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-linux-arm64.tar.gz`,
    sha256: "a283174a470fdedfb6595f746c695185cf75ff58d9668786044533b2b5ac6972",
    kind: "tar.gz",
  },
  "darwin-x64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-macos-universal.zip`,
    sha256: "86221ef276bc3968e65cd0e9a9bcbf0845b723bd67af21d741406fac21489e85",
    kind: "zip",
  },
  "darwin-arm64": {
    file: `craft-anything-panel-${CRAFT_ANYTHING_VERSION}-macos-universal.zip`,
    sha256: "86221ef276bc3968e65cd0e9a9bcbf0845b723bd67af21d741406fac21489e85",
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
