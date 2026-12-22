# Amble Craft Anything

An optional add-on that embeds the actual [Craft Anything](https://github.com/storytold/craft-anything)
application (MIT OR Apache-2.0, pinned at `aa1e775e20ccd618ba176ff62dddbe74534615c4`) and removes
upstream's own agent/builder/chat/model-key layer. Your Amble workspace agent is the only agent and
operates the same workspace project through Craft Anything tools while the full inspection
workbench runs in the workspace panel.

## What it does

- **Real upstream interface**: the panel hosts the actual upstream `crates/ui-egui` workbench
  through a small native bridge binary (`craft-anything-panel`) built from the pinned source with
  the reviewed patches in `tools/panel/`. It opens on the inspection workbench (targets, functions,
  strings, imports, sections, classes, modules, resources, saved findings, evidence, unknowns,
  jobs and log).
- **Installed on demand**: press **Download and install** in the panel (or open it from workspace
  panels / Command Center). The add-on downloads the pinned Amble-built panel archive for this
  computer, verifies its SHA-256 and unpacks it into the plugin data folder. Nothing downloads
  until you ask. A `craft-anything-panel` already on `PATH` is used as a fallback.
- **Agent tools**: workspace agents discover `get_craft_anything_project`,
  `open_craft_anything_target` and `run_craft_anything_tool`. They act on the same
  `craft-anything.cany` project folder inside the workspace that the panel displays. Clean room is
  the default; Deep mode is explicit.
- **No upstream AI**: there is no provider picker, API-key field, model setting, chat composer,
  coding-agent detection or upstream builder. Upstream's `crates/ai` is replaced at build time by
  a type-only compatibility shim with no network, credentials, agent loop or rebuild code.

## Source, updates and checks

- `upstream/` is the unmodified upstream baseline. `UPSTREAM.json` pins the repository, commit,
  workspace version and tree digest; `UPSTREAM.md` records the baseline and Amble changes.
- `node scripts/sync-upstream.mjs --check` verifies the baseline; `node scripts/sync-upstream.mjs`
  fetches a newly pinned commit and updates the digest for review.
- `tools/panel/build.mjs` copies the baseline to a temporary worktree, applies the reviewed
  overrides and `tools/panel/patches.mjs` replacements, and builds `craft-anything-panel`.
- `.github/workflows/craft-anything-panel.yml` compiles/checks the stripped panel in GitHub
  Actions. The add-on release target is `0.2.7` (`craft-anything-v0.2.7`); it does not touch
  `0.2.6` releases.

## Safety defaults

- Clean room is the default for `open_craft_anything_target` and for the workbench. Deep mode is
  explicit and only for software you own or may examine.
- Tools that would run code or change a device keep upstream's consent behaviour and are refused
  unless the project/person allows them. The add-on is trusted, unsandboxed code; review the source
  first.
- Use it only on software you own or may examine.

## Verification

`tests/craft.test.ts` covers the release pins, checksum refusal, download host allow-list and install
layout; `tests/inspect.test.ts` covers the read-only project inspector without creating missing
projects. The stripped native bridge compiles in GitHub Actions (`Craft Anything panel build`), and
the release asset workflow builds the five platform archives and their SHA-256 sums.

Not yet exercised: starting the panel binary inside an installed Amble host, rendering its egui
frames in the panel canvas, and an end-to-end workspace agent call through
`get_craft_anything_project`, `open_craft_anything_target` and `run_craft_anything_tool`. The
release acceptance records under `release/extension-acceptance/craft-anything/` are therefore not
updated for 0.2.7 until those installed-host checks run. See `UPSTREAM.md` too.
