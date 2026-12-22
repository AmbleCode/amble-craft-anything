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
    note: "Amble override crate; upstream's own tests are gone with its code, so only the Amble-first tests in tests/rust/ai run",
  },
];

export const EXCLUDED = [
  {
    crate: "craft-anything-ui-egui",
    reason:
      "Its unit tests and example use craft_anything_ai::rebuild::StandIns, a test double the Amble ai override does not provide, so they do not compile in the Amble layout (E0433 in src/project.rs). Its snapshot tests also need a graphics adapter. Found by running it; see docs/test-inheritance.md.",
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
      "Upstream command-line application. Not built for Amble; it links the agent layer that the override removes.",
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
