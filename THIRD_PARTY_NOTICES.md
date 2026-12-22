# Third-party notices

## Craft Anything

Amble Craft Anything contains the actual Craft Anything application source (pinned at
`storytold/craft-anything` commit `aa1e775e20ccd618ba176ff62dddbe74534615c4`, workspace version
0.7.0) under `upstream/`, modified by the reviewed build-time patches in `tools/panel/`. Craft
Anything is Copyright (c) 2026 ArtCraft Team and the Craft Anything contributors, licensed under
the MIT License or the Apache License, Version 2.0, at your option. Full texts:
`LICENSE-craft-anything-MIT` and `LICENSE-craft-anything-APACHE`.

The ArtCraft name, wordmark and logos are trademarks of the ArtCraft Team and are not covered by
those licences; this add-on does not display them in Amble. Upstream's own third-party notices,
licences and per-file attribution list stay with the source in `upstream/NOTICE`,
`upstream/ATTRIBUTION.md`, `upstream/assets/` and `upstream/docs/licences.md`.

Upstream's `crates/ai` agent layer is not built: it is replaced by Amble's type-only compatibility
shim. The Rust dependencies of the remaining engine, interface and panel bridge are fetched from
crates.io and git under their own licences at build time; exact versions are pinned by
`upstream/Cargo.lock` and each crate ships its own licence text.
