# Amble Craft Anything

An optional add-on that runs the actual [Craft Anything](https://github.com/storytold/craft-anything)
application (MIT OR Apache-2.0, pinned at `aa1e775e20ccd618ba176ff62dddbe74534615c4`) in a
workspace panel, with Amble's agents as its AI.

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
- **Upstream's flow, Amble's agent**: Home, Make, the project page (Study, Build, Check, Ready),
  questions, game files and the workbench are upstream's. **Start** builds with the Amble agent
  chosen under **Agent** in the panel's setup, under that agent's own permissions. Only ready
  agents that take MCP tools are offered. Builds go to `craft-anything/` in the workspace.
- **You answer every permission request**: what the agent asks for stays pending in its chat in
  Amble, and the panel says it is waiting. Craft Anything's own approval rules answer nothing.
- **Agent tools**: workspace agents discover `get_craft_anything_project`,
  `open_craft_anything_target` and `run_craft_anything_tool`. They act on the same
  `craft-anything.cany` project folder inside the workspace that the panel displays. Clean room is
  the default; Deep mode is explicit.
- **No separate keys**: upstream's AI settings tab and first-run AI setup are left out; providers
  and sign-ins are Amble's.

## Source, updates and checks

- `upstream/` is the unmodified upstream baseline. `UPSTREAM.json` pins the repository, commit,
  workspace version and tree digest; `UPSTREAM.md` records the baseline and Amble changes.
- `node scripts/sync-upstream.mjs --check` verifies the baseline; `node scripts/sync-upstream.mjs`
  fetches a newly pinned commit and updates the digest for review.
- `tools/panel/build.mjs` copies the baseline to a temporary worktree, applies the reviewed
  overrides and `tools/panel/patches.mjs` replacements, and builds `craft-anything-panel`.
## Releasing

The add-on installs one panel program, released from this repository. In order:

1. Dispatch **Panel binaries** on `main`.
2. Copy the SHA-256 values from its artifacts into `shared/release.ts` and merge that.
3. Dispatch **Panel release** with that run's ID. It publishes those same bytes as
   `panel-v<version>`, never marked latest.
4. Dispatch **Release** for the add-on. It refuses until every pinned archive is published.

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
projects. The panel compiles in GitHub Actions (`Panel binaries`), and
it builds the five platform archives and their SHA-256 sums.

Not yet exercised: starting the panel binary inside an installed Amble host, rendering its egui
frames in the panel canvas, and an end-to-end workspace agent call through
`get_craft_anything_project`, `open_craft_anything_target` and `run_craft_anything_tool`. The
release acceptance records under `release/extension-acceptance/craft-anything/` are therefore not
updated until those installed-host checks run. See `UPSTREAM.md` too.
