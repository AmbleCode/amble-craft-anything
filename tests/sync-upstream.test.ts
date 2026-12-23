import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const addon = path.resolve(__dirname, "..");

/** Independent implementation of the documented digest: sha256 over sorted paths and bytes. */
async function digestOf(directory: string): Promise<string> {
  const hash = createHash("sha256");
  const walk = async (dir: string, prefix: string) => {
    for (const name of (await readdir(dir)).sort()) {
      if (name === ".git") continue;
      const full = path.join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      if ((await stat(full)).isDirectory()) await walk(full, rel);
      else {
        hash.update(rel);
        hash.update("\0");
        hash.update(await readFile(full));
        hash.update("\0");
      }
    }
  };
  await walk(directory, "");
  return hash.digest("hex");
}

const runSync = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [path.join(cwd, "scripts", "sync-upstream.mjs"), ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

describe("the pin and the real upstream/ tree", () => {
  it("UPSTREAM.json names a full commit, the Craft Anything repository and a digest", async () => {
    const pin = JSON.parse(await readFile(path.join(addon, "UPSTREAM.json"), "utf8"));
    expect(pin.repository).toBe("storytold/craft-anything");
    expect(pin.commit).toMatch(/^[0-9a-f]{40}$/u);
    expect(pin.treeDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(pin.workspaceVersion).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(await readFile(path.join(addon, "UPSTREAM.md"), "utf8")).toContain(pin.commit);
  });

  it("upstream/ matches the pinned digest (sync-upstream --check, run for real)", async () => {
    const pin = JSON.parse(await readFile(path.join(addon, "UPSTREAM.json"), "utf8"));
    const result = runSync(addon, ["--check"]);
    expect(result.stderr + result.stdout).toContain("clean");
    expect(result.status).toBe(0);
    expect(await digestOf(path.join(addon, "upstream"))).toBe(pin.treeDigest);
  }, 120_000);

  it("keeps upstream's licences verbatim beside the baseline", async () => {
    for (const file of ["LICENSE-MIT", "LICENSE-APACHE", "NOTICE"])
      expect((await stat(path.join(addon, "upstream", file))).isFile()).toBe(true);
    const readText = async (file: string) =>
      (await readFile(file, "utf8"))
        .split(String.fromCharCode(13) + String.fromCharCode(10))
        .join(String.fromCharCode(10));
    expect(await readText(path.join(addon, "LICENSE-craft-anything-MIT"))).toBe(
      await readText(path.join(addon, "upstream", "LICENSE-MIT")),
    );
    expect(await readText(path.join(addon, "LICENSE-craft-anything-APACHE"))).toBe(
      await readText(path.join(addon, "upstream", "LICENSE-APACHE")),
    );
  });
});

describe("sync-upstream.mjs on a small sandbox add-on", () => {
  let sandbox: string;
  beforeEach(async () => {
    sandbox = await mkdtemp(path.join(tmpdir(), "craft-sync-"));
    await mkdir(path.join(sandbox, "scripts"));
    await cp(path.join(addon, "scripts", "sync-upstream.mjs"), path.join(sandbox, "scripts", "sync-upstream.mjs"));
    await mkdir(path.join(sandbox, "upstream", "crates", "x"), { recursive: true });
    await writeFile(path.join(sandbox, "upstream", "Cargo.toml"), "[workspace]\n");
    await writeFile(path.join(sandbox, "upstream", "crates", "x", "lib.rs"), "fn main() {}\n");
    await writeFile(
      path.join(sandbox, "UPSTREAM.json"),
      JSON.stringify({
        repository: "example/none",
        commit: "0".repeat(40),
        treeDigest: await digestOf(path.join(sandbox, "upstream")),
      }),
    );
  });
  afterEach(() => rm(sandbox, { recursive: true, force: true }));

  it("--check passes on an untouched tree", () => {
    const result = runSync(sandbox, ["--check"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("clean");
  });

  it.each([
    ["an edited file", async (d: string) => writeFile(path.join(d, "crates", "x", "lib.rs"), "fn main() { }\n")],
    ["an added file", async (d: string) => writeFile(path.join(d, "extra.rs"), "")],
    ["a removed file", async (d: string) => rm(path.join(d, "Cargo.toml"))],
    ["a renamed file (same bytes)", async (d: string) => cp(path.join(d, "Cargo.toml"), path.join(d, "Cargo2.toml")).then(() => rm(path.join(d, "Cargo.toml")))],
  ])("--check fails for %s", async (_name, change) => {
    await change(path.join(sandbox, "upstream"));
    const result = runSync(sandbox, ["--check"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("upstream/ differs from the pinned baseline");
  });

  it("--check ignores a .git folder, as the digest does", async () => {
    await mkdir(path.join(sandbox, "upstream", ".git"));
    await writeFile(path.join(sandbox, "upstream", ".git", "HEAD"), "ref");
    expect(runSync(sandbox, ["--check"]).status).toBe(0);
  });

  it("--check fails when upstream/ is missing", async () => {
    await rm(path.join(sandbox, "upstream"), { recursive: true });
    const result = runSync(sandbox, ["--check"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("upstream/ is missing");
  });

  it("sync from UPSTREAM_SOURCE copies the pinned commit without .git and records the digest", async () => {
    const source = path.join(sandbox, "src");
    await mkdir(path.join(source, "crates"), { recursive: true });
    await writeFile(path.join(source, "Cargo.toml"), "[workspace]\nmembers=[]\n");
    await writeFile(path.join(source, "crates", "a.rs"), "// a\n");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", source, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "x");
    const commit = git("rev-parse", "HEAD");
    const pinFile = path.join(sandbox, "UPSTREAM.json");
    await writeFile(pinFile, JSON.stringify({ repository: "example/none", commit, treeDigest: "stale" }));
    const result = runSync(sandbox, [], { UPSTREAM_SOURCE: source });
    expect(result.status, result.stderr).toBe(0);
    const names = await readdir(path.join(sandbox, "upstream"));
    expect(names.sort()).toEqual(["Cargo.toml", "crates"]);
    const record = JSON.parse(await readFile(pinFile, "utf8"));
    expect(record.treeDigest).toBe(await digestOf(path.join(sandbox, "upstream")));
    expect(record.commit).toBe(commit);
    expect(runSync(sandbox, ["--check"]).status).toBe(0);
  });

  it("sync refuses a source that is not the pinned commit and leaves upstream/ alone", async () => {
    const source = path.join(sandbox, "src2");
    await mkdir(source);
    await writeFile(path.join(source, "f"), "x");
    execFileSync("git", ["-C", source, "init", "-q"]);
    execFileSync("git", ["-C", source, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A"]);
    execFileSync("git", ["-C", source, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "x"]);
    const before = await digestOf(path.join(sandbox, "upstream"));
    const result = runSync(sandbox, [], { UPSTREAM_SOURCE: source });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("source checkout is not the pinned commit");
    expect(await digestOf(path.join(sandbox, "upstream"))).toBe(before);
  });
});
