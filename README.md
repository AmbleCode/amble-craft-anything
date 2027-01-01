# Amble Craft Anything

An optional add-on that embeds the actual [Craft Anything](https://github.com/storytold/craft-anything)
application (MIT OR Apache-2.0, pinned at aa1e775e20ccd618ba176ff62dddbe74534615c4) and removes
upstream's own agent/builder/chat/provider layer. Your Amble workspace agent is the only agent and
operates the same workspace project through Craft Anything tools while the add-on's native panel
shows the study, build and inspection experience.

## What it does

- **Native Amble interface**: the workspace panel is a responsive React Native UI styled with
  Amble's theme: Home with your projects and pinned builds, Game files, Make (website, app, game,
  project or fresh start; target, request, pictures of the original, existing-files edit or
  build-beside choice, Amble agent and Clean room/Deep mode), the Project page (Study, Build,
  Check, Ready stages, activity feed, picture references and message attachments, mid-build
  notes, questions and approval cards, build limits and generated assets, preview/play, pinned
  builds, rename/duplicate/delete/open folder), Settings (General, Safety, Engines and Ghidra,
  Builds, Plugins, About) and the inspection workbench (targets, functions, strings, imports,
  sections, classes, modules, resources, saved findings, evidence, unknowns, jobs and log).
- **Wired to real data and actions**: panel RPCs call the installed engine with fixed views or the
  person-mode sibling CLI for settings, engines, plugins, approvals, questions, project
  management, limits, pins, game files and previews/play. Make starts the sibling headless rebuild
  CLI with a loopback ACP bridge to the Amble agent chosen in setup; projects are stored under
  craft-anything/ in the workspace or edited in place inside it. Pictures of the original and
  follow-up attachments are copied into the project; mid-build notes are delivered to the running
  build at its next step; website previews use a native loopback static server; Play and pinned
  program builds are launched only after an explicit button press; engine installs, Ghidra setup,
  game-file reads and plugin refreshes keep explicit confirmation and consent flags. Questions and
  approval cards are answered natively in the project page. The workbench reads the shared
  craft-anything.cany project and supports explicit Deep-mode inspection.
- **Upstream panel as a debug escape hatch**: the real upstream crates/ui-egui interface is still
  built as craft-anything-panel through the reviewed patches in tools/panel/ (and remains
  installable on demand with checksum verification). Every ordinary study, build, check, workbench,
  game-file, pin, picture/note, preview/play, engine and settings flow is native; Full panel is only
  a debug/comparison escape hatch and no ordinary flow requires it.
- **Approvals and project controls**: project approval cards (Allow once, Always for this project,
  Do not allow) are answered natively, with per-kind Default/Allow/Ask/Refuse controls, builder
  questions Ask me/Decide yourself, follow-up messages, Pause/Continue/resume, It is done,
  rename/duplicate/delete and open folder. Study or edit a project folder inside the workspace in
  place from Work on my project, or build beside its files. Build spending limits, command time
  limits and generated-asset switches/budgets are editable on the project page.
- **Pins, previews, game files and engines**: pinned builds can be sized, created frozen or
  light, opened (websites served on loopback, programs launched explicitly), stopped, renamed and
  removed natively. Finished websites preview on loopback and finished games/apps play with
  project_play after an explicit click. Game files (Unreal pak/IoStore, Unity assets/bundles,
  Godot paks) require Deep mode, ask for permission once per game folder, save pictures and pak
  files only inside the workspace, and explain IoStore's picture limitation. Settings covers Auto
  mode and its effective approval/question behaviour, Deep mode, runtime study, build tuning,
  Ghidra status and memory plus installation, game engine setup, external engine installation,
  and MCP plugin list/add/remove/refresh.
- **Complete at install**: Amble downloads this computer's pinned panel archive (about 70 to
  140 MB) as part of installing the add-on (`installFiles` in amble-plugin.json), and the add-on
  unpacks it on start after checking its SHA-256. An older Amble that does not do this downloads the
  same archive when Craft Anything is first opened. A craft-anything-panel already on PATH is used
  when the add-on has no copy of its own.
- **Model picker**: Start builds with the model chosen on the home screen or in Setup, under that
  agent's own permissions. Only ready models whose agent takes MCP tools are offered.
- **You answer every agent permission request**: what the Amble agent asks for stays pending in
  its chat in Amble; the project page shows a Waiting for your permission card with a link to that
  agent chat and resumes when you answer. Craft Anything's own approval rules answer nothing.
- **Agent tools**: workspace agents discover get_craft_anything_project,
  open_craft_anything_target and run_craft_anything_tool. They act on the same
  craft-anything.cany project folder inside the workspace that the panel displays. Clean room is
  the default; Deep mode is explicit.
- **No separate keys**: upstream's AI settings tab and first-run AI setup are left out; providers
  and sign-ins are Amble's. There are no per-plugin provider, API-key or sign-in screens.

## Source, updates and checks

- upstream/ is the unmodified upstream baseline. UPSTREAM.json pins the repository, commit,
  workspace version and tree digest; UPSTREAM.md records the baseline and Amble changes.
- node scripts/sync-upstream.mjs --check verifies the baseline; node scripts/sync-upstream.mjs
  fetches a newly pinned commit and updates the digest for review.
- tools/panel/build.mjs copies the baseline to a temporary worktree, applies the reviewed
  overrides and tools/panel/patches.mjs replacements, and builds craft-anything-panel and
  craft-anything-cli.

## Releasing

The add-on installs one panel program, released from this repository. In order:

1. Dispatch Panel binaries on main.
2. Copy the SHA-256 values from its artifacts into shared/release.ts and merge that.
3. Dispatch Panel release with that run's ID. It publishes those same bytes as panel-v<version>,
   never marked latest.
4. Dispatch Release for the add-on. It refuses until every pinned archive is published.

## Safety defaults

- Clean room is the default for Make, craft.open and workbench inspection. Deep mode is explicit,
  for software you own or may examine, and never silently enabled. Game files are refused by the
  server unless Deep mode is on, require an explicit permission confirmation before any export or
  extraction, and keep saved output inside the workspace. Engine installation, plugin refresh,
  Play and pinned program launches use the person CLI's --allow-run only after native UI
  confirmation.
- The workbench's local-target open and Deep-only views are refused in Clean room, by the server
  as well as the UI.
- Tools that would run code or change a device keep upstream's consent behaviour and are refused
  unless the project/person allows them. The add-on is trusted, unsandboxed code; review the
  source first.
- Use it only on software you own or may examine.

## Verification

tests/craft.test.ts covers the release pins, checksum refusal, download host allow-list and install
layout; tests/inspect.test.ts covers the read-only project inspector without creating missing
projects; tests/workbench-model.test.ts covers the native row/stage/question/feed logic;
tests/rebuild.test.ts and tests/rebuild-config.test.ts cover starting the headless build CLI as an
Amble agent; tests/workbench-tools.test.ts covers the new panel RPCs, Clean-room refusals, project keys,
approval cards/answers, approval settings, project management, settings, engines, plugins, limits,
assets, pins, website preview/facts, reference pictures, mid-build notes, play and Deep-gated game
files; tests/rebuild.test.ts covers picture flags and the edit/build-beside choice; tests/patches.test.ts
covers the CLI picture and note hooks. The panel compiles in GitHub Actions (Panel binaries), and builds the five platform
archives and their SHA-256 sums.

Not yet exercised: starting the panel binary inside an installed Amble host, rendering its egui
frames in the panel canvas, and an end-to-end workspace agent call through
get_craft_anything_project, open_craft_anything_target and run_craft_anything_tool. The release
acceptance records under release/extension-acceptance/craft-anything/ are therefore not updated
until those installed-host checks run. See UPSTREAM.md too.
