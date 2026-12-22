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
replaces `crates/ai` with `tools/panel/overrides/ai/`, adds `apps/craft-anything-panel` from
`tools/panel/overrides/panel/`, applies the reviewed string replacements in
`tools/panel/patches.mjs` (each asserts its exact anchor), and builds `craft-anything-panel`.

| Change                         | What it does                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools/panel/overrides/ai/`    | Replaces upstream's `crates/ai` agent/builder/chat/model-key layer with a type-only `craft-anything-ai` compatibility crate: no network, API keys, keychain, provider detection, agent loop, conversations or rebuild runner. Starting an agent or storing a key returns "AI layer removed in Amble". |
| `tools/panel/overrides/panel/` | Adds the `craft-anything-panel` bridge binary: runs the real upstream `CraftApp` in an offscreen `egui_kittest` harness, accepts JSON input/resize/open commands and emits PNG frames, and exposes `--call-tool <id>` for the workspace agent tools.                                                  |
| `tools/panel/patches.mjs`      | Forces experienced mode with no first-run AI setup, opens the inspection workbench, hides the AI and Builds settings tabs and the agent/raw console tabs, keeps Jobs/Log, uses "Amble Craft Anything" wording and the Amble mark instead of the upstream app icon.                                    |

The exact override files and replacement strings are the source of truth for changes; update this
table when adding, removing or reordering them.
