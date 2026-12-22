# Test inheritance

This add-on builds Craft Anything's real Rust application, so it inherits that project's
`cargo test` suites and adds Amble-first tests of its own. This page records what runs, what does
not, and why.

## What the Amble build contains

`tools/panel/build.mjs` copies the pinned upstream tree (`upstream/`, see `UPSTREAM.md`), then:

1. replaces `crates/ai` with `tools/panel/overrides/ai` (type-only, no network, no agent loop),
2. adds `apps/craft-anything-panel` from `tools/panel/overrides/panel`,
3. applies the reviewed string replacements in `tools/panel/patches.mjs`,
4. builds `craft-anything-panel`.

`scripts/prepare-amble-tree.mjs` performs the same steps without running cargo, so the inherited
tests run against exactly that layout. `tests/build-layout.test.ts` fails if `build.mjs` and the
script drift apart. The upstream tree is not committed here: `node scripts/sync-upstream.mjs`
fetches the pinned commit, and `--check` verifies it.

## Running

```
node scripts/sync-upstream.mjs            # once; fetches and verifies upstream/
npm ci
npm test                                  # TypeScript tests (about 1 to 2 minutes)
npm run typecheck
npm run test:rust                         # inherited cargo tests (hours on a cold cache)
node scripts/test-rust.mjs --list         # what runs and what is excluded
node scripts/test-rust.mjs --crates craft-anything-engine --jobs 2   # one crate
```

`test-rust.mjs` runs one cargo process at a time with a bounded number of build jobs and test
threads (`--jobs`, `--test-threads`), because the builds are heavy. Pass `--target-dir` to keep
build output outside the work folder between runs. CI runs the same script
(`.github/workflows/tests.yml`).

## Inherited upstream crates

Counts are tests that ran on the last full local run (Windows 11, pinned commit
`aa1e775e20cc`, Amble layout). Upstream has about 5,200 `#[test]` attributes in these crates;
some are `#[cfg(...)]`-gated to other platforms, and some are marked `#[ignore]` upstream.

| Crate | In the panel build | Ran | Ignored upstream | Why it is included |
| --- | --- | --- | --- | --- |
| craft-anything-evidence | yes | 18 | 0 | Evidence records and the tool error type the bridge prints |
| craft-anything-platform | yes | 127 | 9 | Paths, config folder, operating-system seams |
| craft-anything-setup | yes | 70 | 0 | Tool setup and detection |
| craft-anything-testkit | no | 4 | 0 | Test helpers other crates depend on |
| craft-anything-disasm | yes | 200 | 0 | Disassembly |
| craft-anything-js | yes | 237 | 0 | JavaScript analysis |
| craft-anything-analysis | yes | 295 | 0 | Analysis passes |
| craft-anything-engines | yes | 246 | 3 | Engine adapters |
| craft-anything-mcp | no | 36 | 0 | The tool surface; not linked into the panel, but it defines the tool ids the bridge calls |
| craft-anything-formats | yes | 2,112 | 10 | File format readers (the largest suite) |
| craft-anything-engine | yes | 1,033 | 14 | Core engine: sessions, tools, approvals |
| craft-anything-ai (override) | yes | 4 | 0 | Upstream's own tests vanish with its code; only the Amble-first Rust tests in `tests/rust/ai` run |

### Failures on the last local run

These are upstream tests that depend on the machine they run on. They are not skipped or
changed here; CI runs on Linux where they do not apply.

| Test | Cause |
| --- | --- |
| `craft-anything-engines` `tests::windows_edgecore_msedge_is_located_at_newest_version` | Windows only. It expects no browser in the real `Program Files`, but a machine with Google Chrome installed finds that first. |
| `craft-anything-engine` `tools::interaction_tools::tests::auto_mode_reads_a_quoted_path_with_spaces_as_one_path` | Windows only. It hard-codes a `D:/` project path and needs a `D:` drive. |
| `craft-anything-engine` `tools::interaction_tools::tests::auto_mode_resolves_a_delete_after_a_leading_cd` | Same `D:` drive assumption. |

With a `D:` drive mapped (`subst D: <folder>`) the two `auto_mode_*` tests pass (verified).

## Excluded

| Crate | Why |
| --- | --- |
| craft-anything-ui-egui | The interface. Its unit tests (`src/project.rs`) and `examples/snapshot.rs` use `craft_anything_ai::rebuild::StandIns`, a test double the Amble `ai` override does not provide, so they do not compile in the Amble layout (E0433). Adding it means editing the override, which is a product change, not a test change. Its snapshot tests also need a graphics adapter. About 487 upstream tests are not inherited because of this |
| craft-anything-ai (upstream) | Replaced by the override; the agent, provider and key code and tests do not exist in Amble |
| craft-anything-panel | Amble's bridge binary. Needs a graphics adapter and has no Rust tests; the TypeScript tests cover its `--call-tool` contract from the caller's side |
| craft-anything | Upstream desktop application. Not built for Amble |
| craft-anything-cli | Upstream command-line application. Not built for Amble; links the removed agent layer |
| craft-anything-web | Upstream web/wasm front end. Not built for Amble |
| xtask | Upstream repository and release tooling |

`tests/rust-crates.test.ts` fails when an upstream workspace member is neither run nor listed here.

## Amble-first tests

| File | What it checks |
| --- | --- |
| `tests/tools.test.ts` | The three workspace-agent tools, `craft.inspect`, status, install and remove handlers; the exact `--call-tool` command line, mode, timeout and environment (child process mocked) |
| `tests/panel-manager.test.ts` | Panel process start-up arguments, command encoding, frame streaming, restart and shutdown |
| `tests/schemas.test.ts` | Shared schemas: tool-id pattern, modes, input bounds, frame shape, agent descriptions |
| `tests/install-cli.test.ts` | Release pin, checksum and host checks, extraction failures, size cap, CLI resolution, data folder |
| `tests/craft.test.ts`, `tests/inspect.test.ts` | Existing release table, install and inspect checks |
| `tests/patches.test.ts` | Every anchor in `tools/panel/patches.mjs` is found exactly once in the pinned upstream; the patched tree has the documented changes |
| `tests/ai-override.test.ts` | The `ai` override stays type-only: no network, process, file or credential code; every agent or key operation reports "removed in Amble" |
| `tests/rust/ai/no_ai.rs` | The same, as Rust tests copied into the test layout's `crates/ai/tests` |
| `tests/sync-upstream.test.ts` | `sync-upstream.mjs --check` on the real tree and on a sandbox (edit, add, remove, rename, missing, wrong commit) |
| `tests/paths.test.ts` | Data folder resolved like the host (`AMBLE_HOME`, then `LYRE_HOME`, then legacy `PASEO_HOME`, default `~/.amble`); one-time copy from `~/.paseo/plugin-data/craft-anything` that never overwrites, keeps the old copy, is idempotent and never fails the add-on |
| `tests/packaged-files.test.ts` | The release archive holds only the runnable add-on (the `files` list in `package.json` plus `package.json`); tests, docs, scripts, tooling, lockfiles and CI files stay out |
| `tests/build-layout.test.ts`, `tests/rust-crates.test.ts` | The test layout matches `build.mjs`; every crate is classified |

## Amble plugin SDK in the tests

The plugin SDK ships inside the Amble application and is not published to npm. The suite imports
the add-on as it is written (`@amble/plugin`) and maps that name to a small shim in
`tests/support/amble-plugin-sdk` for both Vitest and the type check. No host package is installed,
built or linked.
