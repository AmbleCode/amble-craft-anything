# Amble Craft Anything

An optional add-on that wraps [Craft Anything](https://github.com/storytold/craft-anything)
(MIT OR Apache-2.0): real inspection tools for websites, apps and games, offered to the agents you
already connected in Amble. The agent you pick is the builder; Craft Anything's own builder and
desktop app are not used.

## What it does

- **Install**: the panel downloads the pinned Craft Anything release for this computer, checks its
  SHA-256 against `shared/release.ts`, and unpacks it into
  `$PASEO_HOME/plugin-data/craft-anything`. A `craft-anything-cli` already on your PATH is used
  when nothing is installed. Nothing is downloaded until you press the button.
- **Tools for agents**: on every agent open, `index.server.ts` adds a `craft_anything` stdio MCP
  server (`craft-anything-cli mcp --clean-room --project <workspace>/craft-anything.cany`). It is
  attached only to agents started from the panel (label `craft-anything/enabled`), or to every
  agent that supports MCP servers when you turn on **Offer to every agent**.
- **Start a project**: pick a connected agent, a kind, a target and a request. The panel creates an
  agent in the current workspace with a Study, Build, Check, Ready prompt. Questions and approvals
  happen in that agent's conversation, under its provider's permission flow.

## Safety defaults

- Clean room is the default and is passed explicitly, so a desktop setting cannot widen it. Deep
  mode is a setting on this panel.
- Tools that run code or change a device stay off unless **Allow tools to run code** is on.
- Clean room limits what Craft Anything's tools offer. It is not an operating-system sandbox: the
  connected agent still acts with its own permissions.
- Use it only on software you own or may examine.

## Verification

`tests/craft.test.ts` covers the release pins, checksum refusal, host allow-list, MCP arguments and
prompt quoting. The Windows x64 archive was opened and its CLI answered an MCP `initialize` in
clean-room mode; the macOS universal archive was opened on macOS 26.6.2 (arm64) and its CLI
answered the same handshake. The Linux archive's layout and all pinned hashes were verified, but
its CLI is glibc-linked and was not run on the musl-only Linux runtime available here. The
end-to-end agent flow in a running Amble host has not been exercised.
