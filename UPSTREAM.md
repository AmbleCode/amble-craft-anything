# Upstream baseline and Amble changes

This add-on embeds the actual [Craft Anything](https://github.com/storytold/craft-anything)
Rust application instead of downloading and wrapping its release binary.

## Baseline

- Repository: `storytold/craft-anything`
- Commit: `aa1e775e20ccd618ba176ff62dddbe74534615c4` (shallow clone, 2026-12-17 01:19:40 +0000,
  workspace version `0.7.0`)
- Location: `app/extensions/craft-anything/upstream/` (full tracked tree at that commit
  without `.git`; not shipped inside the runnable add-on ZIP)
- Licence: MIT OR Apache-2.0. `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE` and `ATTRIBUTION.md` are
  kept verbatim in `upstream/`; the two licence texts are also copied beside `NOTICE.md` as
  `LICENSE-craft-anything-MIT` and `LICENSE-craft-anything-APACHE`. Upstream's ArtCraft names,
  wordmarks and logos in `docs/brand/` and `assets/app-icon/` are trademarks and are not licensed;
  the Amble add-on uses Amble wording and does not display them.

## How upstream updates are pulled in

1. Edit `UPSTREAM.json` with the new upstream commit (and workspace version).
2. Run `node scripts/sync-upstream.mjs` in this add-on folder. It shallow-fetches that exact
   commit into a temporary folder, checks `HEAD`, replaces `upstream/` and writes the new
   `treeDigest` into `UPSTREAM.json`.
3. Run `node scripts/sync-upstream.mjs --check` to verify `upstream/` still matches the pin.
4. Review the upstream diff and update the overrides/replacements in `tools/panel/overrides/`
   and `tools/panel/patches.mjs` if any anchor no longer matches.
5. Run the add-on tests and the `Craft Anything panel build` workflow. Update this file's change
   record.

## Changes from upstream (applied at build time by `tools/panel/build.mjs`)

The baseline is never edited in place. `tools/panel/build.mjs` copies it to a temporary worktree,
adds `apps/craft-anything-panel` from `tools/panel/overrides/panel/`, replaces the app icon with
`tools/panel/overrides/app-icon.svg`, applies the string replacements in `tools/panel/patches.mjs`
(each asserts its exact anchor), and builds `craft-anything-panel` and `craft-anything-cli`.

| Change | What it does |
| --- | --- |
| `tools/panel/overrides/panel/` | The bridge binary: upstream's `CraftApp` in an offscreen harness, JSON input and PNG frames, `--call-tool <id>` for workspace agents, and `acp`, which relays upstream's agent protocol to the add-on. It configures one AI, "Amble agent". |
| `tools/panel/overrides/app-icon.svg` | Replaces the ArtCraft app icon, which is not open source. |
| `tools/panel/patches.mjs` | Skips first-run AI setup, hides the AI settings tab and registers the `amble` agent. |
| `tools/panel/patches.mjs` (CLI) | Adds AMBLE_CRAFT_INBOX_ONLY to `rebuild_cmd.rs` so the native panel can start builds that wait for project-inbox answers instead of terminal prompts; adds repeatable `--picture` to copy reference pictures or follow-up attachments and hand `inbox/amble-notes` notes to a running build at its next step. |

## Native panel

The add-on panel is a native Amble React Native UI (Home and pinned builds, Make with pictures and
existing-files choice, Game files, Project stages, references/attachments, mid-build notes,
questions and approvals, limits and generated assets, preview/play, pins, project management and
follow-ups, Settings for Auto mode/Deep mode/engines/Ghidra/builds/plugins/About, and the inspection
workbench) wired through add-on RPCs and the sibling headless CLI. Person-only actions such as
settings, engine installation, plugin management, approval answers, per-kind approval controls and
project delete run through the sibling CLI as the person, with explicit confirmation before
`--allow-run` actions. Game files are refused unless Deep mode is on and exports stay inside the
workspace; website previews use a native loopback static server. The upstream egui panel binary and
its ACP bridge remain available only as a debug/comparison escape hatch, so the upstream baseline
and reviewed patches stay in place.
