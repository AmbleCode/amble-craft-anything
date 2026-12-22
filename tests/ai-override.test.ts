// The Amble replacement for upstream's crates/ai must stay type-only: no network, credentials,
// processes, files or agent loop. Its behaviour is also tested in Rust (tests/rust/ai/no_ai.rs).
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const overrides = path.resolve(__dirname, "..", "tools", "panel", "overrides");
const ai = path.join(overrides, "ai");
const read = (file: string) => readFile(path.join(ai, file), "utf8");

/** Strips line comments and doc comments so prose cannot hide or trigger a match. */
const code = (source: string) =>
  source
    .split("\n")
    .filter((line) => !/^\s*\/\//u.test(line))
    .join("\n");

describe("tools/panel/overrides/ai (craft-anything-ai)", () => {
  it("is a single source file with no build script, tests of its own or extra targets", async () => {
    expect((await readdir(ai)).sort()).toEqual(["Cargo.toml", "src"]);
    expect(await readdir(path.join(ai, "src"))).toEqual(["lib.rs"]);
  });

  it("keeps the upstream package name so downstream crates still resolve it", async () => {
    const manifest = await read("Cargo.toml");
    expect(manifest).toMatch(/^name = "craft-anything-ai"$/mu);
    expect(manifest).toMatch(/^publish = false$/mu);
  });

  it("depends only on workspace data crates, with no network, TLS, async or keychain crate", async () => {
    const manifest = await read("Cargo.toml");
    const deps = [...manifest.matchAll(/^([a-z0-9_-]+)\s*=/gmu)]
      .map((m) => m[1])
      .filter((name) => !["name", "version", "edition", "license", "publish", "workspace"].includes(name));
    expect(deps.sort()).toEqual(
      [
        "craft-anything-engine",
        "craft-anything-engines",
        "craft-anything-evidence",
        "craft-anything-platform",
        "schemars",
        "serde",
        "serde_json",
        "toml",
      ].sort(),
    );
    expect(manifest).not.toMatch(
      /reqwest|ureq|hyper|isahc|curl|attohttpc|tokio|async-std|futures|rustls|native-tls|openssl|keyring|secret-service|rpassword|tungstenite|websocket/iu,
    );
    expect(manifest).not.toMatch(/\[build-dependencies\]|\[features\]|\[\[bin\]\]|^build\s*=/mu);
  });

  it("contains no network, process, file, environment or thread code", async () => {
    const source = code(await read("src/lib.rs"));
    const forbidden = [
      /std::net/u,
      /\bTcpStream\b|\bTcpListener\b|\bUdpSocket\b/u,
      /reqwest|ureq|hyper::|curl::/u,
      /tokio|async_std|futures::/u,
      /\basync\s+fn\b|\.await\b/u,
      /std::process|\bCommand::new\b/u,
      /std::fs\b|\bFile::(open|create)\b|read_to_string|fs::write/u,
      /std::env\b|env::var/u,
      /thread::spawn|std::thread/u,
      /keyring|Entry::new|credential/iu,
      /\bunsafe\b/u,
      /extern\s+"C"|#\[link/u,
    ];
    for (const pattern of forbidden) expect(source, String(pattern)).not.toMatch(pattern);
  });

  it("holds provider addresses only as inert string constants", async () => {
    const source = code(await read("src/lib.rs"));
    const lines = source.split("\n").filter((line) => /https?:\/\//u.test(line));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.trim(), line).toMatch(/^pub const [A-Z_]+: &str = "https?:\/\/[^"]+";$/u);
  });

  it("answers every operation that would start an agent or store a key with the removal message", async () => {
    const source = await read("src/lib.rs");
    expect(source).toContain("removed in Amble");
    const fn = /fn no_ai\(\) -> ToolError \{\s*ToolError::invalid\("([^"]+)"\)/u.exec(source);
    expect(fn?.[1]).toContain("removed in Amble");
    // The operations that matter all return the no_ai() error.
    for (const name of [
      "start",
      "start_detached",
      "set_backend_key",
      "set_asset_key",
      "remove_backend_key",
      "add_backend",
      "add_server",
      "test_backend",
      "test_config",
      "save_config",
      "set_role",
    ]) {
      const body = new RegExp(`pub fn ${name}\\([^{]*\\{\\s*Err\\(no_ai\\(\\)\\)`, "u");
      expect(source, name).toMatch(body);
    }
  });

  it("offers no agent tools, detects nothing and has no key storage", async () => {
    const source = code(await read("src/lib.rs"));
    expect(source).toMatch(/pub fn tools\(\) -> Vec<ToolSpec> \{\s*Vec::new\(\)\s*\}/u);
    expect(source).toMatch(/pub fn detect_all\(\) -> Vec<Detected> \{\s*Vec::new\(\)\s*\}/u);
    expect(source).toMatch(/pub struct KeyStore;/u);
    expect(source).toMatch(/pub fn system\(\) -> Self \{\s*KeyStore\s*\}/u);
  });

  it("forbids panics so a removed feature cannot crash the panel", async () => {
    const source = await read("src/lib.rs");
    expect(source).toMatch(/#!\[deny\([^)]*clippy::unwrap_used[^)]*clippy::panic[^)]*\)\]/u);
    expect(code(source)).not.toMatch(/\.unwrap\(\)|\.expect\(|panic!\(|todo!\(|unimplemented!\(/u);
  });

  it("is the crate the build swaps in, and the panel bridge only reaches it through AiHub", async () => {
    const build = await readFile(path.resolve(__dirname, "..", "tools", "panel", "build.mjs"), "utf8");
    expect(build).toContain('rmSync(path.join(work, "crates", "ai")');
    expect(build).toContain('path.join(here, "overrides", "ai")');
    const main = await readFile(path.join(overrides, "panel", "src", "main.rs"), "utf8");
    expect(main).toContain("craft_anything_ai::AiHub");
    expect(main.match(/craft_anything_ai::/gu)).toHaveLength(1);
  });
});
