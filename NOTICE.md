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

- Upstream's own AI layer (`crates/ai`: providers, API-key/keychain storage, coding-agent
  detection, agent loop, conversations, model tuning and the rebuild workflow) is removed and
  replaced with a type-only compatibility crate that performs no network requests, stores no keys
  and starts no agents. Workspace agents in Amble are the only agent layer and operate the same
  project through Amble extension tools.
- The interface opens on the inspection workbench; first-run AI setup, the AI and Builds settings
  tabs, chat/agent console tabs and the old desktop/builder entry points are hidden or removed.
- A small bridge binary (`craft-anything-panel`) runs the real upstream egui interface offscreen
  and exchanges input and PNG frames with the add-on's workspace panel.
- The title bar uses Amble wording and the Amble mark instead of the upstream app icon.

The ArtCraft name, wordmark and logos (upstream `docs/brand/` and `assets/app-icon/`) are
trademarks of the ArtCraft Team and are not covered by the MIT or Apache-2.0 licences. The add-on
does not display them in Amble; the plugin icon is Amble's own icon.

## Upstream third-party material

Craft Anything bundles third-party material under its own licences, listed per file in
`upstream/ATTRIBUTION.md` and `upstream/NOTICE`: fonts under the SIL Open Font License 1.1
(Figtree, DM Sans, JetBrains Mono, Geist Mono, Archivo, Inter and egui's default fonts), Lucide
icons under the ISC License, and the Rust crates recorded in `upstream/Cargo.lock`. Rust crates are
pulled under their own licences when the panel is built; their exact versions and licence metadata
come from that lock file and each crate. None of the upstream AI crates are built into the Amble
panel.

## Licensing

Amble's original add-on code (the panel bridge, host integration, agent tools and patches) is
Apache-2.0; see `LICENSE`.
