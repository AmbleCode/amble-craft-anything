# Notice

Amble Craft Anything is an optional add-on downloaded on demand from Settings > Plugins. It can
be disabled or removed, and Amble works normally without it.

## Craft Anything source and changes

The add-on embeds the actual Craft Anything application from
[storytold/craft-anything](https://github.com/storytold/craft-anything), pinned to commit
`aa1e775e20ccd618ba176ff62dddbe74534615c4` (workspace version 0.7.0). Craft Anything is Copyright
(c) 2026 ArtCraft Team and the Craft Anything contributors, licensed under the MIT License or the
Apache License, Version 2.0, at your option. The full upstream licence texts are in
`LICENSE-craft-anything-MIT` and `LICENSE-craft-anything-APACHE`; the upstream `LICENSE-MIT`,
`LICENSE-APACHE`, `NOTICE` and `ATTRIBUTION.md` remain in `upstream/` beside the pinned source.

Amble modifies Craft Anything at build time (`tools/panel/patches.mjs` and
`tools/panel/overrides/`), not in the `upstream/` baseline:

- Upstream's AI settings tab and first-run AI setup are hidden. The one AI configured is an
  "Amble agent", which upstream drives over the Agent Client Protocol.
- The ArtCraft app icon is replaced with a hammer (lucide-static, ISC) on Amble's mark colour.
- A small bridge binary (`craft-anything-panel`) runs the real upstream egui interface offscreen
  and exchanges input and PNG frames with the add-on's workspace panel.
- A native Amble React Native panel renders Home, Make, the project page and the inspection workbench
  through add-on RPCs over the shared project and the headless build CLI, including native approval
  cards, per-kind approval settings, follow-ups, resume and project management through the person-mode
  CLI. Upstream egui remains available as an installed escape hatch through the same bridge binary.
- When AMBLE_CRAFT_INBOX_ONLY is set, the headless rebuild command waits for project questions to be
  answered through the project inbox instead of prompting on stdin.

The ArtCraft name, wordmark and logos (upstream `docs/brand/` and `assets/app-icon/`) are
trademarks of the ArtCraft Team and are not covered by the MIT or Apache-2.0 licences. The add-on
does not display them in Amble; the plugin icon is Amble's own icon.

## Upstream third-party material

Craft Anything bundles third-party material under its own licences, listed per file in
`upstream/ATTRIBUTION.md` and `upstream/NOTICE`: fonts under the SIL Open Font License 1.1
(Figtree, DM Sans, JetBrains Mono, Geist Mono, Archivo, Inter and egui's default fonts), Lucide
icons under the ISC License, and the Rust crates recorded in `upstream/Cargo.lock`. Rust crates are
pulled under their own licences when the panel is built; their exact versions and licence metadata
come from that lock file and each crate.

## Licensing

Amble's original add-on code (the panel bridge, host integration, agent tools and patches) is
Apache-2.0; see `LICENSE`.

The released panel program also embeds the fonts of
[storytold/craft-fonts](https://github.com/storytold/craft-fonts), as upstream's releases do. Each
font's SIL Open Font License and the attribution list are in `font-licenses/` inside the panel
archive.
