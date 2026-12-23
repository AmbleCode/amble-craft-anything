// Which upstream workspace members run `cargo test` against the Amble build layout, and why the
// others do not. docs/test-inheritance.md explains the same table; tests/rust-crates.test.ts fails
// when a workspace member is neither included nor excluded here.

/** Run in this order, one cargo job at a time (smallest and cheapest first). */
export const INCLUDED = [
  { crate: "craft-anything-evidence", panel: true, note: "evidence records" },
  { crate: "craft-anything-platform", panel: true, note: "paths, config dir, OS seams" },
  { crate: "craft-anything-setup", panel: true, note: "tool setup and detection" },
  { crate: "craft-anything-testkit", panel: false, note: "shared test helpers (dev-dependency of others)" },
  { crate: "craft-anything-disasm", panel: true, note: "disassembly" },
  { crate: "craft-anything-js", panel: true, note: "JavaScript analysis" },
  { crate: "craft-anything-analysis", panel: true, note: "analysis passes" },
  { crate: "craft-anything-engines", panel: true, note: "engine adapters" },
  { crate: "craft-anything-mcp", panel: false, note: "MCP tool surface; not linked into the panel but the tool ids the bridge calls come from it" },
  { crate: "craft-anything-formats", panel: true, note: "file format readers (largest suite)" },
  { crate: "craft-anything-engine", panel: true, note: "core engine, sessions, tools" },
  {
    crate: "craft-anything-ai",
    panel: true,
    note: "agents and the build flow; upstream's own crate, patched to add the Amble agent",
  },
];

export const EXCLUDED = [
  {
    crate: "craft-anything-ui-egui",
    reason:
      "Its snapshot tests need a graphics adapter, which the test runners do not have; see docs/test-inheritance.md.",
  },
  {
    crate: "craft-anything-panel",
    reason:
      "Amble's bridge binary (egui_kittest offscreen harness). It needs a GPU adapter and has no Rust tests; the TypeScript tests cover its --call-tool contract from the caller side.",
  },
  {
    crate: "craft-anything",
    reason: "Upstream desktop application. Not built for Amble and needs a window system.",
  },
  {
    crate: "craft-anything-cli",
    reason:
      "Upstream command-line application. Shipped beside the panel as the tool server; its tests are not run yet.",
  },
  {
    crate: "craft-anything-web",
    reason: "Upstream web/wasm front end. Not built for Amble and needs a browser.",
  },
  {
    crate: "xtask",
    reason: "Upstream release and repository tooling (packaging, licences). Not part of the panel.",
  },
];

export const ALL_MEMBERS = [...INCLUDED, ...EXCLUDED].map((entry) => entry.crate);
