// Amble-first tests for the craft-anything-ai override. They are copied into crates/ai/tests/ of
// the prepared Amble layout by scripts/prepare-amble-tree.mjs (the override itself is never edited)
// and run with `cargo test -p craft-anything-ai`.
use craft_anything_ai::AiHub;
use craft_anything_engine::Engine;
use std::sync::Arc;

fn hub() -> AiHub {
    AiHub::new(Arc::new(Engine::new(craft_anything_engine::testing::session())))
}

fn assert_removed<T: std::fmt::Debug>(what: &str, result: Result<T, craft_anything_evidence::ToolError>) {
    let error = result.expect_err(what);
    assert!(
        error.message.contains("removed in Amble"),
        "{what}: expected the 'removed in Amble' message, got {:?}",
        error.message
    );
    assert!(error.remediation.is_some(), "{what}: the error should say what to do instead");
}

#[test]
fn starting_an_agent_reports_the_layer_is_removed() {
    let hub = hub();
    assert_removed("start", hub.start(None, false).map(|_| ()));
    assert_removed("start (beginner)", hub.start(Some("claude"), true).map(|_| ()));
    assert_removed("start_detached", hub.start_detached(None, false).map(|_| ()));
}

#[test]
fn storing_or_removing_a_key_is_refused() {
    let hub = hub();
    assert_removed("set_backend_key", hub.set_backend_key("openai", "sk-test-not-real"));
    assert_removed("set_asset_key", hub.set_asset_key("provider", "key"));
    assert_removed("remove_backend_key", hub.remove_backend_key("openai"));
    assert!(!hub.has_key("openai"), "no key can exist in the Amble build");
    assert!(hub.stored_backend_keys().is_empty());
}

#[test]
fn backends_cannot_be_added_tested_or_saved() {
    let hub = hub();
    assert_removed("add_server", hub.add_server("local", "http://localhost:1234/v1", None, None));
    assert_removed("test_backend", hub.test_backend("anything").map(|_| ()));
    assert_removed("save_config", hub.save_config(&hub.config()));
}

#[test]
fn the_configuration_stays_empty_and_nothing_is_detected() {
    let hub = hub();
    assert!(hub.config().backends.is_empty());
    assert!(hub.backends().is_empty());
    assert!(hub.detect_report().found.is_empty());
    let _ = hub.detect_hints(); // type-only: must not panic
    assert!(craft_anything_ai::tools().is_empty(), "no agent tools are offered");
}
