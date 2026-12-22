// Amble replacement for upstream's crates/ai.
//
// Upstream couples its egui interface and entry points to an AI layer (providers, API keys,
// keychain, agent loop, coding-agent detection, rebuild workflow and chat). Amble's workspace
// agent is the only agent and drives Craft Anything through extension tools, so this crate keeps
// only the data types the remaining inspection UI names and contains no network, credential,
// provider, agent-loop or rebuild implementation. Every operation that would start an agent or
// store a key reports that the layer is unavailable.
#![allow(dead_code, unused_variables, unused_imports)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::unimplemented, clippy::todo, clippy::unreachable)]

use craft_anything_engine::{CancelToken, Engine, Settings, ToolSpec};
use craft_anything_evidence::{ErrorCode, ToolError};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn no_ai() -> ToolError {
    ToolError::invalid("Craft Anything's own AI layer is removed in Amble. Use your Amble workspace agent and its Craft Anything tools.")
        .with_remediation("Ask your Amble agent to inspect the target or run a Craft Anything tool.")
}

pub use cli_agents::models::{AgentModel, ModelContext};

pub mod config {
    pub use super::{
        role_key, AiConfig, BackendConfig, BackendEntry, BackendKind, BackendOptions, CliContext, CliReasoningEffort, Effort, Price, ToolList,
    };
}

// ---- settings/data types --------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackendKind {
    Anthropic,
    Openai,
    Openrouter,
    Gemini,
    OpenaiCompatible,
    AgentCli,
}

impl BackendKind {
    pub fn title(self) -> &'static str {
        match self {
            BackendKind::Anthropic => "Anthropic (Claude API)",
            BackendKind::Openai => "OpenAI",
            BackendKind::Openrouter => "OpenRouter",
            BackendKind::Gemini => "Gemini (Google AI Studio)",
            BackendKind::OpenaiCompatible => "Local / OpenAI-compatible server",
            BackendKind::AgentCli => "Agent app (command line)",
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            BackendKind::Anthropic => "Anthropic API",
            BackendKind::Openai => "OpenAI API",
            BackendKind::Openrouter => "OpenRouter API",
            BackendKind::Gemini => "Gemini API",
            BackendKind::OpenaiCompatible => "Custom endpoint",
            BackendKind::AgentCli => "Coding agent",
        }
    }
    pub fn suggested_models(self) -> &'static [&'static str] {
        &[]
    }
    pub fn is_harness(self) -> bool {
        matches!(self, BackendKind::AgentCli)
    }
    pub fn needs_key(self) -> bool {
        matches!(self, BackendKind::Anthropic | BackendKind::Openai | BackendKind::Openrouter | BackendKind::Gemini)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BackendConfig {
    pub name: String,
    pub kind: BackendKind,
    pub model: String,
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub ssh_host: Option<String>,
    #[serde(default = "yes")]
    pub enabled: bool,
}
fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Effort {
    None,
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}
impl Default for Effort {
    fn default() -> Self {
        Effort::Medium
    }
}
impl Effort {
    pub const ALL: [Effort; 5] = [Effort::Low, Effort::Medium, Effort::High, Effort::Xhigh, Effort::Max];
    pub const CLI_ALL: [Effort; 7] = [Effort::None, Effort::Minimal, Effort::Low, Effort::Medium, Effort::High, Effort::Xhigh, Effort::Max];
    pub fn as_str(self) -> &'static str {
        match self {
            Effort::None => "none",
            Effort::Minimal => "minimal",
            Effort::Low => "low",
            Effort::Medium => "medium",
            Effort::High => "high",
            Effort::Xhigh => "xhigh",
            Effort::Max => "max",
        }
    }
    pub fn parse(s: &str) -> Option<Effort> {
        let s = s.trim();
        Effort::CLI_ALL.into_iter().find(|e| e.as_str().eq_ignore_ascii_case(s))
    }
    pub fn title(self) -> &'static str {
        match self {
            Effort::None => "None",
            Effort::Minimal => "Minimal",
            Effort::Low => "Low",
            Effort::Medium => "Medium",
            Effort::High => "High",
            Effort::Xhigh => "Xhigh",
            Effort::Max => "Max",
        }
    }
    pub fn within(self, levels: &[Effort]) -> Effort {
        levels.iter().copied().filter(|l| *l <= self).max().or_else(|| levels.iter().copied().min()).unwrap_or(self)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
pub enum CliContext {
    #[serde(rename = "default")]
    Standard,
    #[serde(rename = "long_context")]
    Long,
}
impl CliContext {
    pub fn as_str(self) -> &'static str {
        match self {
            CliContext::Standard => "default",
            CliContext::Long => "long_context",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CliReasoningEffort {
    None,
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
}
impl CliReasoningEffort {
    pub fn as_str(self) -> &'static str {
        match self {
            CliReasoningEffort::None => "none",
            CliReasoningEffort::Minimal => "minimal",
            CliReasoningEffort::Low => "low",
            CliReasoningEffort::Medium => "medium",
            CliReasoningEffort::High => "high",
            CliReasoningEffort::Xhigh => "xhigh",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolList {
    #[default]
    Auto,
    Lean,
    Full,
}
impl ToolList {
    pub const ALL: [ToolList; 3] = [ToolList::Auto, ToolList::Lean, ToolList::Full];
    pub fn as_str(self) -> &'static str {
        match self {
            ToolList::Auto => "auto",
            ToolList::Lean => "lean",
            ToolList::Full => "full",
        }
    }
    pub fn parse(s: &str) -> Option<ToolList> {
        ToolList::ALL.into_iter().find(|t| t.as_str().eq_ignore_ascii_case(s.trim()))
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct BackendOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<Effort>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallbacks_enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub react_fallback: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_turns: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requests_per_minute: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tools: Option<ToolList>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cli_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cli_thinking: Option<Effort>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cli_context: Option<CliContext>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cli_reasoning_effort: Option<CliReasoningEffort>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout_secs: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acp: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config_dir: Option<String>,
}
impl BackendOptions {
    pub fn config_dir_text(&self) -> Option<&str> {
        self.config_dir.as_deref().map(str::trim).filter(|d| !d.is_empty())
    }
    pub fn config_dir_here(&self) -> Option<PathBuf> {
        self.config_dir_text().map(PathBuf::from)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BackendEntry {
    #[serde(flatten)]
    pub config: BackendConfig,
    #[serde(flatten)]
    pub options: BackendOptions,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Price {
    pub input_per_mtok: f64,
    pub output_per_mtok: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_read_per_mtok: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write_per_mtok: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AiConfig {
    pub backends: Vec<BackendEntry>,
    pub roles: BTreeMap<String, String>,
    pub fallback_chain: Vec<String>,
    pub prices: BTreeMap<String, Price>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub install_id: Option<String>,
}
impl AiConfig {
    pub fn from_table(t: &toml::Table) -> Result<AiConfig, ToolError> {
        Ok(AiConfig::default())
    }
    pub fn from_settings(_s: &Settings) -> AiConfig {
        AiConfig::default()
    }
    pub fn to_table(&self) -> Result<toml::Table, ToolError> {
        Ok(toml::Table::new())
    }
    pub fn get(&self, _name: &str) -> Option<&BackendEntry> {
        None
    }
    pub fn enabled(&self) -> impl Iterator<Item = &BackendEntry> {
        std::iter::empty()
    }
    pub fn upsert(&mut self, _e: BackendEntry) {}
    pub fn remove(&mut self, _name: &str) -> bool {
        false
    }
    pub fn backend_for(&self, _role: Role) -> Option<&BackendEntry> {
        None
    }
    pub fn chain_from(&self, first: &str) -> Vec<String> {
        vec![first.to_string()]
    }
}
pub fn role_key(r: Role) -> &'static str {
    match r {
        Role::Lead => "lead",
        Role::Worker => "worker",
        Role::Reviewer => "reviewer",
        Role::Builder => "builder",
        Role::Extractor => "extractor",
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Lead,
    Worker,
    Reviewer,
    Builder,
    Extractor,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Billing {
    Subscription,
    ApiKey,
    OwnServer,
    AgentSignIn,
}
impl Billing {
    pub fn label(self) -> &'static str {
        match self {
            Billing::Subscription => "Subscription sign-in",
            Billing::ApiKey => "API key",
            Billing::OwnServer => "Your own server",
            Billing::AgentSignIn => "The app's own sign-in",
        }
    }
    pub fn explanation(self) -> &'static str {
        match self {
            Billing::Subscription => "Uses your plan's limits; requests aren't billed to an API key.",
            Billing::ApiKey => "Each request is billed to the key's account.",
            Billing::OwnServer => "Runs on a server you control; no account is billed.",
            Billing::AgentSignIn => "Uses whatever the app is signed in with: a plan or a key. Check it to find out which.",
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, schemars::JsonSchema)]
pub struct SignIn {
    pub signed_in: bool,
    pub billing: Option<Billing>,
    pub account: Option<String>,
}
impl SignIn {
    pub fn bare(signed_in: bool) -> Self {
        Self { signed_in, billing: None, account: None }
    }
}
pub fn billing_of(_config: &BackendConfig) -> Billing {
    Billing::ApiKey
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Detected {
    pub suggestion: BackendConfig,
    pub reason: String,
    pub needs_key: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct TestReport {
    pub backend: String,
    pub model: String,
    pub latency_ms: u64,
    pub reply: String,
    #[serde(default)]
    pub version_only: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_program_replaced: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub billing: Option<Billing>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentEvent {
    TextDelta { text: String },
    Status { text: String },
    PlanUpdated { steps: Vec<craft_anything_engine::feed::PlanStep> },
    Output { text: String },
    ToolStarted { call_id: String, tool: String, input: serde_json::Value },
    ToolFinished { call_id: String, tool: String, ok: bool, summary: String, evidence_id: Option<String> },
    ConsentNeeded { call_id: String, tool: String, title: String, explanation: String },
    TurnDone {
        backend: String,
        input_tokens: u64,
        output_tokens: u64,
        #[serde(default)]
        tokens_unknown: bool,
        cost_usd: Option<f64>,
        #[serde(default)]
        cost_is_estimate: bool,
    },
    Error { message: String, remediation: Option<String>, log: Option<PathBuf> },
    Raw {
        kind: raw::RawKind,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
        text: String,
    },
}

pub trait Conversation: Send {
    fn send(&mut self, _text: &str) {}
    fn retry(&mut self, _text: &str) {}
    fn waiting_to_retry(&mut self, _wait: Duration, _refused: bool) -> Option<requests::Shown> {
        None
    }
    fn waited_to_retry(&mut self, _waited: Duration) {}
    fn last_failure(&self) -> Option<()> {
        None
    }
    fn session_id(&self) -> Option<String> {
        None
    }
    fn session_lost(&self) -> bool {
        false
    }
    fn last_turn_empty(&self) -> bool {
        false
    }
    fn poll(&mut self) -> Vec<AgentEvent> {
        Vec::new()
    }
    fn answer_consent(&mut self, _call_id: &str, _allow: bool) {}
    fn refuse_consent(&mut self, _call_id: &str, _why: &str) {}
    fn stop(&mut self) {}
    fn is_busy(&self) -> bool {
        false
    }
}
pub type Labeled = (String, Box<dyn Conversation>);

/// No key storage exists in Amble's build. Kept only so the remaining non-AI UI compiles.
#[derive(Clone, Default)]
pub struct KeyStore;
impl KeyStore {
    pub fn file_only(_path: PathBuf) -> Self {
        KeyStore
    }
    pub fn system() -> Self {
        KeyStore
    }
}

// ---- providers / model catalogue types (static placeholders, no requests) --------------------

pub mod anthropic {
    pub const CLAUDE_CODE_DEFAULT: &str = "default";
    pub const DEFAULT_MODEL: &str = "claude-sonnet-4-5";
    pub const MODELS: &[&str] = &[];
}

pub mod openai {
    use serde::{Deserialize, Serialize};
    pub const OPENAI_BASE: &str = "https://api.openai.com/v1";
    pub const OPENROUTER_BASE: &str = "https://openrouter.ai/api/v1";
    pub const GEMINI_BASE: &str = "https://generativelanguage.googleapis.com/v1beta/openai";
    pub const OPENAI_DEFAULT_MODEL: &str = "gpt-5";
    pub const OPENROUTER_DEFAULT_MODEL: &str = "anthropic/claude-opus-5-5";
    pub const OPENROUTER_MODELS: &[&str] = &[OPENROUTER_DEFAULT_MODEL];
    pub const GEMINI_DEFAULT_MODEL: &str = "gemini-3.8-flash";
    pub const GEMINI_MODELS: &[&str] = &[GEMINI_DEFAULT_MODEL];
    pub const APP_REFERER: &str = "https://github.com/AmbleCode/Amble";
    pub const APP_TITLE: &str = "Amble Craft Anything";
    pub const OPENCODE_GO_BASE: &str = "https://opencode.ai/inference/go/openai/v1";
    pub const OPENCODE_GO_SESSION_HEADER: &str = "x-opencode-session";
    pub const OPENCODE_GO_DEFAULT_MODEL: &str = "kimi-k3.1-pro";
    pub fn is_opencode_go(_base: &str) -> bool {
        false
    }
    #[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
    pub struct ListedModel {
        pub id: String,
        #[serde(default)]
        pub free: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub tools: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub context_length: Option<u64>,
    }
    impl ListedModel {
        pub fn plain(id: String) -> Self {
            Self { id, ..Self::default() }
        }
    }
}

pub mod providers {
    use super::BackendKind;
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct Provider {
        pub name: &'static str,
        pub kind: BackendKind,
        pub base_url: &'static str,
        pub key_env: &'static str,
        pub alt_key_env: Option<&'static str>,
        pub default_model: &'static str,
        pub catalog_id: &'static str,
    }
    pub const PROVIDERS: &[Provider] = &[];
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct Service {
        pub name: &'static str,
        pub kind: BackendKind,
        pub base_url: Option<&'static str>,
        pub default_model: &'static str,
        pub needs_address: bool,
        pub key_env: Option<&'static str>,
    }
    pub fn services() -> Vec<Service> {
        Vec::new()
    }
    pub fn of_base(_base: &str) -> Option<&'static Provider> {
        None
    }
    pub fn env_key(_base: &str) -> Option<String> {
        None
    }
}

pub mod model_options {
    use super::{BackendConfig, BackendKind, CliContext, CliReasoningEffort};
    use craft_anything_engine::ToolSpec;
    use serde::{Deserialize, Serialize};
    pub fn supported(_config: &BackendConfig) -> bool {
        false
    }
    #[derive(Debug, Clone, Serialize, Deserialize, schemars::JsonSchema)]
    #[serde(deny_unknown_fields)]
    pub struct SetModelOptions {
        pub backend: String,
        pub expected_cli_model: Option<String>,
        pub context: Option<CliContext>,
    }
    pub fn specs() -> Vec<ToolSpec> {
        Vec::new()
    }
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
    pub struct ModelOption<T> {
        pub value: T,
        pub label: String,
        pub description: Option<String>,
    }
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
    pub struct ModelTuning {
        pub model: String,
        pub context: Vec<ModelOption<CliContext>>,
        pub reasoning: Vec<ModelOption<CliReasoningEffort>>,
    }
    impl ModelTuning {
        pub fn empty(model: String) -> Self {
            Self { model, context: Vec::new(), reasoning: Vec::new() }
        }
    }
}

pub mod detect {
    use super::Detected;
    use serde::{Deserialize, Serialize};
    use std::path::PathBuf;
    #[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
    #[serde(tag = "kind", rename_all = "snake_case")]
    pub enum DetectHint {
        ClaudeDesktopWithoutCli { app: PathBuf },
    }
    impl DetectHint {
        pub fn message(&self) -> String {
            String::new()
        }
        pub fn remediation(&self) -> &'static str {
            ""
        }
    }
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Part {
        AgentSearch,
        OpenCodeSearch,
        LocalServer { label: String, base: String },
    }
    impl Part {
        pub fn finds_agents(&self) -> bool {
            matches!(self, Part::AgentSearch | Part::OpenCodeSearch)
        }
    }
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Why {
        TimedOut,
        Panicked,
        Ended,
        NotStarted,
    }
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct LeftOut {
        pub part: Part,
        pub why: Why,
    }
    impl LeftOut {
        pub fn message(&self) -> String {
            String::new()
        }
    }
    #[derive(Debug, Clone, Default)]
    pub struct Detection {
        pub found: Vec<Detected>,
        pub left_out: Vec<LeftOut>,
    }
    pub fn detect_report() -> Detection {
        Detection::default()
    }
    pub fn detect_all() -> Vec<Detected> {
        Vec::new()
    }
    pub fn first_chat_model(models: &[String]) -> Option<String> {
        models.first().cloned()
    }
    pub fn hints() -> Vec<DetectHint> {
        Vec::new()
    }
}

pub mod cli_agents {
    use super::Effort;
    use serde::{Deserialize, Serialize};
    pub mod models {
        use super::Effort;
        use serde::{Deserialize, Serialize};
        #[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
        pub struct AgentModel {
            pub id: String,
            pub name: String,
            pub thinking: Vec<Effort>,
        }
        #[derive(Debug, Clone, PartialEq)]
        pub struct ModelContext {
            pub backend: super::super::BackendEntry,
            pub directory: Option<std::path::PathBuf>,
        }
    }
    pub mod grants {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum ShellLimit {
            RunByUs,
            SetByUs(&'static [&'static str]),
            ByItself(&'static str),
            NotByUs,
        }
        impl ShellLimit {
            pub fn by_us(self) -> bool {
                matches!(self, ShellLimit::RunByUs | ShellLimit::SetByUs(_))
            }
        }
        pub fn shell_limit(_config: &crate::BackendConfig) -> ShellLimit {
            ShellLimit::RunByUs
        }
        pub fn has_tool_server(_config: &crate::BackendConfig) -> bool {
            false
        }
    }
    #[derive(Clone, Copy, Debug)]
    pub struct Adapter;
    impl Adapter {
        pub fn ids(&self) -> &'static [&'static str] {
            &[]
        }
        pub fn has_model_catalog(&self) -> bool {
            false
        }
        pub fn offers_own_default(&self) -> bool {
            false
        }
        pub fn supports_model_tuning(&self) -> bool {
            false
        }
        pub fn model_catalog_depends_on_selection(&self) -> bool {
            false
        }
    }
    pub fn adapter_for(_model: &str) -> Adapter {
        Adapter
    }
    pub fn display_for(agent: &str) -> String {
        agent.to_string()
    }
    pub fn program_for(agent: &str) -> String {
        agent.to_string()
    }
    pub fn sign_in_hint(_agent: &str) -> Option<String> {
        None
    }
    pub fn grants(_adapter: Option<Adapter>) -> grants::ShellLimit {
        grants::ShellLimit::NotByUs
    }
    pub fn shell_limit(_config: &super::BackendConfig) -> grants::ShellLimit {
        grants::ShellLimit::NotByUs
    }
    pub fn has_tool_server(_config: &super::BackendConfig) -> bool {
        false
    }
}

// ---- raw stream / request progress types ----------------------------------------------------

pub mod raw {
    use super::AgentEvent;
    use serde::{Deserialize, Serialize};
    use std::collections::BTreeMap;
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
    #[serde(rename_all = "snake_case")]
    pub enum RawKind {
        Sent,
        Received,
        ToolCall,
        ToolResult,
        Summary,
        Note,
        Error,
    }
    impl RawKind {
        pub fn filter(self) -> RawFilter {
            match self {
                RawKind::ToolCall => RawFilter::ToolCalls,
                RawKind::ToolResult => RawFilter::Results,
                _ => RawFilter::Messages,
            }
        }
        pub fn label(self) -> &'static str {
            match self {
                RawKind::Sent => "Sent",
                RawKind::Received => "Received",
                RawKind::ToolCall => "Tool call",
                RawKind::ToolResult => "Tool result",
                RawKind::Summary => "Summary",
                RawKind::Note => "Note",
                RawKind::Error => "Error",
            }
        }
    }
    #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
    #[serde(rename_all = "snake_case")]
    pub enum RawFilter {
        Messages,
        ToolCalls,
        Results,
    }
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
    pub struct RawEntry {
        pub seq: u64,
        pub at_ms: u64,
        pub kind: RawKind,
        pub tool: Option<String>,
        pub call_id: Option<String>,
        pub ok: Option<bool>,
        pub text: String,
        #[serde(default)]
        pub cut: bool,
    }
    #[derive(Debug, Default)]
    pub struct RawLog {
        entries: Vec<RawEntry>,
        open: Option<u64>,
        dropped: u64,
        bytes: usize,
    }
    impl RawLog {
        pub fn entries(&self) -> impl DoubleEndedIterator<Item = &RawEntry> + ExactSizeIterator {
            self.entries.iter()
        }
        pub fn dropped(&self) -> u64 {
            self.dropped
        }
        pub fn bytes(&self) -> usize {
            self.bytes
        }
        pub fn open(&self) -> Option<u64> {
            self.open
        }
        pub fn record_sent(&mut self, text: &str) {
            self.push(RawKind::Sent, None, text);
        }
        pub fn record(&mut self, _events: &[AgentEvent]) {}
        fn push(&mut self, kind: RawKind, tool: Option<String>, text: &str) {
            let seq = self.entries.len() as u64;
            self.bytes += text.len();
            self.entries.push(RawEntry { seq, at_ms: 0, kind, tool, call_id: None, ok: None, text: text.to_string(), cut: false });
        }
    }
    #[derive(Debug, Default)]
    pub struct RawStreams {
        logs: BTreeMap<String, RawLog>,
    }
    impl RawStreams {
        pub fn is_empty(&self) -> bool {
            self.logs.is_empty()
        }
        pub fn agents(&self) -> impl Iterator<Item = &str> {
            self.logs.keys().map(String::as_str)
        }
        pub fn get(&self, agent: &str) -> Option<&RawLog> {
            self.logs.get(agent)
        }
        pub fn record_sent(&mut self, agent: &str, text: &str) {
            self.logs.entry(agent.to_string()).or_default().record_sent(text);
        }
        pub fn record(&mut self, agent: &str, events: &[AgentEvent]) {
            self.logs.entry(agent.to_string()).or_default().record(events);
        }
    }
}

pub mod requests {
    use craft_anything_engine::ai_requests::AiRequest;
    use std::collections::BTreeMap;
    use std::time::Instant;
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Progress {
        Held,
        NoReply,
        Receiving,
        Retry { at: Instant, refused: bool },
    }
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct InProgress {
        pub backend: String,
        pub progress: Progress,
        pub since: Instant,
    }
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct Delay {
        pub backend: String,
        pub progress: Progress,
        pub seconds: u64,
    }
    #[derive(Debug)]
    pub struct Shown(u64);
    #[derive(Debug, Clone, PartialEq)]
    pub struct Live {
        pub newest: Option<String>,
        pub rates: BTreeMap<String, usize>,
        pub finished: Vec<AiRequest>,
        pub in_progress: Vec<InProgress>,
    }
    impl Live {
        pub fn delay(&self, _now: Instant) -> Option<Delay> {
            None
        }
    }
    pub fn live(_now: Instant) -> Live {
        Live { newest: None, rates: BTreeMap::new(), finished: Vec::new(), in_progress: Vec::new() }
    }
    pub fn agenda() -> Vec<String> {
        Vec::new()
    }
    pub struct Tag;
    pub struct Count<'a>(&'a str);
    pub struct Said;
    pub struct Reported;
    pub struct Call;
}

// ---- rebuild data surface (no runner; kept only for dormant project UI types) ----------------

pub mod rebuild {
    use super::{AgentEvent, AiHub, BackendEntry, Effort, Role};
    use craft_anything_engine::CancelToken;
    use craft_anything_evidence::ToolError;
    use craft_anything_engine::workspace::{CheckResult, TargetRef, Workspace};
    use serde::{Deserialize, Serialize};
    use serde_json::Value;
    use std::collections::{BTreeMap, VecDeque};
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    pub use craft_anything_engine::workspace::Step;
    pub use craft_anything_platform::serve::StaticServer;

    pub mod feed {
        pub use craft_anything_engine::feed::*;
        pub fn apply(_feed: &mut Vec<FeedItem>, _e: &super::RunEvent) {}
        pub fn plan_from(_input: &serde_json::Value) -> Option<Vec<PlanStep>> {
            None
        }
    }

    pub mod activity {
        use super::AgentEvent;
        use serde_json::Value;
        use std::path::PathBuf;
        use std::time::Duration;
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum LineKind {
            Stage,
            Started,
            Done,
            Failed,
            Said,
            Note,
            Output,
            Problem,
        }
        impl LineKind {
            pub fn tag(self) -> &'static str {
                ""
            }
        }
        #[derive(Debug, Clone, PartialEq)]
        pub struct ActivityLine {
            pub at: Duration,
            pub kind: LineKind,
            pub text: String,
        }
        #[derive(Debug, Clone, PartialEq)]
        pub struct Action {
            pub tool: String,
            pub verb: Option<&'static str>,
            pub object: Option<String>,
        }
        impl Action {
            pub fn words(&self) -> String {
                self.tool.clone()
            }
            pub fn words_with(&self, _title: impl Fn(&str) -> Option<String>) -> String {
                self.tool.clone()
            }
        }
        #[derive(Debug, Clone, PartialEq, Default)]
        pub struct ActivityNow {
            pub current: Option<(Action, Duration)>,
            pub others: usize,
            pub last: Option<Action>,
        }
        #[derive(Debug, Default)]
        pub struct Activity;
        impl Activity {
            pub fn new(_roots: Vec<PathBuf>) -> Self {
                Activity
            }
        }
        pub fn describe(_tool: &str, _input: &Value, _roots: &[PathBuf]) -> Action {
            Action { tool: _tool.to_string(), verb: None, object: None }
        }
        pub fn agent_line(_e: &AgentEvent) -> Option<(LineKind, String)> {
            None
        }
        pub fn logged(text: &str) -> String {
            text.to_string()
        }
    }

    pub mod kinds {
        pub mod website {
            pub const MAX_ROUTES: usize = 12;
        }
        pub use super::GameKind;
        use craft_anything_engine::workspace::{TargetRef, Workspace};
        use craft_anything_evidence::ToolError;
        use std::sync::Arc;
        #[derive(Clone)]
        pub struct KindRegistry {
            kinds: Vec<Arc<dyn TargetKind>>,
        }
        impl std::fmt::Debug for KindRegistry {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("KindRegistry(removed)")
            }
        }
        impl Default for KindRegistry {
            fn default() -> Self {
                KindRegistry::built_in()
            }
        }
        impl KindRegistry {
            pub fn built_in() -> KindRegistry {
                KindRegistry { kinds: Vec::new() }
            }
            pub fn register(&mut self, _kind: Arc<dyn TargetKind>) {}
            pub fn get(&self, _id: &str) -> Option<Arc<dyn TargetKind>> {
                None
            }
            pub fn ids(&self) -> Vec<&'static str> {
                Vec::new()
            }
            pub fn detect(&self, _request: &str, _target: &TargetRef, _stack: &str) -> Option<Arc<dyn TargetKind>> {
                None
            }
            pub fn choose(&self, _request: &str, _target: &TargetRef, _deep: bool) -> Option<(Arc<dyn TargetKind>, &'static str)> {
                None
            }
            pub fn named(&self, _request: &str, _target: &TargetRef) -> Option<&'static str> {
                None
            }
        }
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub struct KindWords {
            pub button: &'static str,
            pub icon: &'static str,
            pub ready: &'static str,
            pub change_hint: &'static str,
        }
        pub trait TargetKind: Send + Sync {
            fn id(&self) -> &'static str;
            fn words(&self) -> KindWords;
        }
    }
    pub use kinds::{KindRegistry, KindWords, TargetKind};

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum GameKind {
        Id,
    }
    impl GameKind {
        pub const ID: &'static str = "game";
    }
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub struct AppKind;
    impl AppKind {
        pub const ID: &'static str = "app";
        pub fn words(self) -> KindWords {
            KindWords { button: "Open", icon: "play", ready: "It's ready", change_hint: "Ask for changes" }
        }
    }

    pub mod stacks {
        #[derive(Debug, Clone)]
        pub struct Found {
            pub name: String,
        }
        pub fn found_in(_folder: &std::path::Path) -> Option<Found> {
            None
        }
        pub fn asked_for(_words: &str) -> Option<Found> {
            None
        }
    }

    pub mod project {
        pub use crate::rebuild::NewProjectFields;
        use craft_anything_engine::workspace::Workspace;
        pub fn has_project(_path: &std::path::Path) -> bool {
            false
        }
        pub fn attached_request(attached: bool, request: &str) -> Option<String> {
            attached.then(|| request.to_string())
        }
    }

    #[derive(Debug, Clone)]
    pub struct NewProjectFields<'a> {
        pub stack: Option<&'a str>,
        pub budget: f64,
        pub build_budget: Option<f64>,
        pub generate_assets: bool,
        pub builder: Option<&'a str>,
    }
    impl NewProjectFields<'_> {
        pub fn fill(&self, m: &mut craft_anything_engine::workspace::Manifest) {
            if let Some(name) = self.stack {
                m.stack = name.to_string();
            }
            m.asset_budget_usd = self.budget;
            m.build_budget_usd = self.build_budget;
            m.generate_assets = self.generate_assets;
            m.builder = self.builder.map(str::to_string);
            m.limits_to_tell = Some(craft_anything_engine::workspace::LimitsToTell::New);
        }
    }

    pub mod limits {
        pub const START_EVERY: &str = "every_new_project";
    }
    pub mod notes {
        use super::Note;
        #[derive(Debug, Clone, PartialEq, Default)]
        pub struct Carried {
            pub id: u64,
            pub note: Note,
        }
        impl From<&Note> for Carried {
            fn from(note: &Note) -> Self {
                Carried { id: note.id, note: note.clone() }
            }
        }
    }
    pub mod question {
        use crate::BackendConfig;
        #[derive(Debug, Clone)]
        pub struct CannotAnswer {
            pub name: String,
        }
        pub fn cannot_answer(_backends: &[BackendConfig], _manifest: Option<&str>, _chosen: Option<&str>) -> Option<CannotAnswer> {
            None
        }
    }
    pub mod self_check {
        use craft_anything_evidence::Unknown;
        pub fn open_questions(_ws: &craft_anything_engine::workspace::Workspace) -> Vec<Unknown> {
            Vec::new()
        }
    }

    #[derive(Debug, Clone)]
    pub struct RunOptions {
        pub backend: Option<String>,
        pub message: Option<String>,
        pub shown: Option<String>,
        pub shown_pictures: Vec<PathBuf>,
        pub carried_notes: Vec<notes::Carried>,
        pub continuing: bool,
        pub max_rounds: u32,
        pub good_enough: f64,
        pub beginner: bool,
        pub kinds: KindRegistry,
        pub wake: Wake,
        pub clean_room: Option<bool>,
        pub asked: std::time::SystemTime,
    }
    impl Default for RunOptions {
        fn default() -> Self {
            RunOptions {
                backend: None,
                message: None,
                shown: None,
                shown_pictures: Vec::new(),
                carried_notes: Vec::new(),
                continuing: false,
                max_rounds: 0,
                good_enough: 90.0,
                beginner: false,
                kinds: KindRegistry::built_in(),
                wake: Wake::default(),
                clean_room: None,
                asked: std::time::SystemTime::now(),
            }
        }
    }
    #[derive(Clone, Default)]
    pub struct Wake;
    impl std::fmt::Debug for Wake {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("Wake")
        }
    }
    impl Wake {
        pub fn new(_f: impl Fn() + Send + Sync + 'static) -> Wake {
            Wake
        }
    }
    #[derive(Debug, Clone, PartialEq, Default)]
    pub struct Note {
        pub id: u64,
        pub text: String,
        pub shown: String,
        pub pictures: Vec<PathBuf>,
    }
    #[derive(Debug, Clone, PartialEq)]
    pub enum RunEvent {
        Step { step: Step, text: String },
        Agent(AgentEvent),
        TurnUsage { attempt: Option<u64> },
        UsageSaved { attempt: Option<u64> },
        Note { shown: String, pictures: Vec<PathBuf> },
        Ask(craft_anything_engine::inbox::Request),
        Checked(CheckResult),
        Preview(String),
        Finished { ok: bool, message: String, paused: bool },
    }
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Started {
        Running,
        Queued { position: usize },
    }
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Stopped {
        Stopping,
        Unqueued,
        Nothing,
    }
    pub type Starter = Box<dyn FnMut(&AiHub, Workspace, RunOptions) -> Result<RebuildRun, ToolError> + Send>;

    pub struct RebuildRun {
        pub root: PathBuf,
        started: Instant,
        running: bool,
    }
    pub struct AnswerSender;
    impl AnswerSender {
        pub fn answer_as(&self, _id: &str, _answer: &craft_anything_engine::inbox::Answer, _shown: &str) -> Result<String, ToolError> {
            Ok(String::new())
        }
    }
    impl RebuildRun {
        fn idle(root: PathBuf) -> Self {
            Self { root, started: Instant::now(), running: false }
        }
        pub fn poll(&mut self) -> Vec<RunEvent> {
            Vec::new()
        }
        pub fn add_note(&self, text: String, shown: String, pictures: Vec<PathBuf>) -> u64 {
            0
        }
        pub fn waiting(&self) -> Vec<Note> {
            Vec::new()
        }
        pub fn take_notes(&self) -> Vec<Note> {
            Vec::new()
        }
        pub fn try_snapshot(&mut self) -> Option<(Vec<feed::FeedItem>, Vec<RunEvent>)> {
            None
        }
        pub fn answer_sender(&self) -> AnswerSender {
            AnswerSender
        }
        pub fn is_running(&self) -> bool {
            self.running
        }
        pub fn started(&self) -> Instant {
            self.started
        }
        pub fn quiet_for(&self) -> Duration {
            Instant::now().saturating_duration_since(self.started)
        }
        pub fn unsend(&self, _id: u64) -> Option<Note> {
            None
        }
        pub fn activity_now(&self) -> activity::ActivityNow {
            activity::ActivityNow::default()
        }
        pub fn activity_len(&self) -> usize {
            0
        }
        pub fn activity_lines(&self, _range: std::ops::Range<usize>) -> Vec<activity::ActivityLine> {
            Vec::new()
        }
        pub fn activity_log(&self) -> PathBuf {
            self.root.join("build-activity.log")
        }
        pub fn preview_url(&self) -> Option<String> {
            None
        }
        pub fn stop(&self) {}
        pub fn add_turn(&self) {}
        pub fn tokens(&self) -> u64 {
            0
        }
        pub fn tokens_incomplete(&self) -> bool {
            false
        }
        pub fn turns(&self) -> u32 {
            0
        }
        pub fn unpriced(&self) -> bool {
            false
        }
        pub fn as_project_usage(&self) -> craft_anything_engine::workspace::ProjectUsage {
            Default::default()
        }
    }
    pub struct RunSet {
        limit: usize,
        runs: BTreeMap<PathBuf, RebuildRun>,
        queue: VecDeque<(Workspace, RunOptions)>,
        starter: Starter,
    }
    impl RunSet {
        pub fn new(limit: usize) -> RunSet {
            RunSet {
                limit: limit.max(1),
                runs: BTreeMap::new(),
                queue: VecDeque::new(),
                starter: Box::new(|_, _, _| Err(super::no_ai())),
            }
        }
        pub fn with_starter(mut self, starter: Starter) -> RunSet {
            self.starter = starter;
            self
        }
        pub fn starter(&self) -> Starter {
            Box::new(|_, _, _| Err(super::no_ai()))
        }
        pub fn set_limit(&mut self, limit: usize) {
            self.limit = limit.max(1);
        }
        pub fn limit(&self) -> usize {
            self.limit
        }
        pub fn start(&mut self, _hub: &AiHub, _ws: Workspace, _opts: RunOptions) -> Result<Started, ToolError> {
            Err(super::no_ai())
        }
        pub fn poll(&mut self, _hub: &AiHub) -> Vec<(PathBuf, RunEvent)> {
            Vec::new()
        }
        pub fn get(&self, root: &Path) -> Option<&RebuildRun> {
            self.runs.get(root)
        }
        pub fn get_mut(&mut self, root: &Path) -> Option<&mut RebuildRun> {
            self.runs.get_mut(root)
        }
        pub fn is_running(&self, root: &Path) -> bool {
            false
        }
        pub fn is_busy(&self, root: &Path) -> bool {
            false
        }
        pub fn any_busy(&self) -> bool {
            false
        }
        pub fn position(&self, _root: &Path) -> Option<usize> {
            None
        }
        pub fn queued_user(&self, _root: &Path) -> Option<feed::UserItem> {
            None
        }
        pub fn waiting(&self) -> usize {
            0
        }
        pub fn active(&self) -> usize {
            0
        }
        pub fn busy(&self) -> Vec<PathBuf> {
            Vec::new()
        }
        pub fn stop(&mut self, _root: &Path) -> Stopped {
            Stopped::Nothing
        }
        pub fn stop_all(&mut self) {}
        pub fn send(&mut self) {}
        pub fn finish(&mut self, _root: &Path) {}
    }
    pub fn game_folder(_path: &Path) -> Option<PathBuf> {
        None
    }
    pub fn site_dir(_dir: &Path) -> Option<PathBuf> {
        None
    }
}

// ---- AiHub compatibility object (no AI implementation) --------------------------------------

pub struct AiHub {
    pub engine: Arc<Engine>,
    settings_path: Option<PathBuf>,
    keys: KeyStore,
}

impl AiHub {
    pub fn new(engine: Arc<Engine>) -> Self {
        AiHub { engine, settings_path: None, keys: KeyStore }
    }
    pub fn with_stores(engine: Arc<Engine>, settings_path: PathBuf, keys: KeyStore) -> Self {
        AiHub { engine, settings_path: Some(settings_path), keys }
    }
    pub fn config(&self) -> AiConfig {
        AiConfig::default()
    }
    pub fn backends(&self) -> Vec<BackendConfig> {
        Vec::new()
    }
    pub fn chosen(&self, _role: Role) -> Option<String> {
        None
    }
    pub fn set_role(&self, _role: Role, _name: Option<&str>) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn add_backend(&self, _cfg: BackendConfig, _key: Option<String>) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn add_backend_until(&self, _cfg: BackendConfig, _key: Option<String>, _cancel: &CancelToken) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn add_backend_with(&self, _entry: BackendEntry, _key: Option<String>) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn add_backend_with_until(&self, _entry: BackendEntry, _key: Option<String>, _cancel: &CancelToken) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn add_server(&self, _name: &str, _address: &str, _model: Option<&str>, _key: Option<String>) -> Result<String, ToolError> {
        Err(no_ai())
    }
    pub fn add_server_until(&self, _name: &str, _address: &str, _model: Option<&str>, _key: Option<String>, _cancel: &CancelToken) -> Result<String, ToolError> {
        Err(no_ai())
    }
    pub fn ensure_session_id(&self) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_enabled(&self, _name: &str, _on: bool) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_command(&self, _name: &str, _command: Option<&str>) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_config_dir(&self, _name: &str, _dir: Option<&str>) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn options(&self) -> BTreeMap<String, BackendOptions> {
        BTreeMap::new()
    }
    pub fn replaced_programs(&self) -> BTreeMap<String, String> {
        BTreeMap::new()
    }
    pub fn set_model(&self, _name: &str, _model: &str) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_effort(&self, _name: &str, _effort: Option<Effort>) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_requests_per_minute(&self, _name: &str, _rate: u32) -> Result<Option<u32>, ToolError> {
        Ok(None)
    }
    pub fn set_tool_list(&self, _name: &str, list: ToolList) -> Result<ToolList, ToolError> {
        Ok(list)
    }
    pub fn model_choices(&self, _name: &str) -> Result<Vec<String>, ToolError> {
        Ok(Vec::new())
    }
    pub fn model_context(&self, _name: &str) -> Result<ModelContext, ToolError> {
        Err(no_ai())
    }
    pub fn agent_models(&self, _context: &ModelContext) -> Result<Vec<AgentModel>, ToolError> {
        Ok(Vec::new())
    }
    pub fn set_agent_model(&self, _name: &str, _model: Option<&str>, _thinking: Option<Effort>) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_agent_selection(&self, _context: &ModelContext, _model: Option<&str>, _thinking: Option<Effort>) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn model_tuning(&self, _name: &str) -> Result<model_options::ModelTuning, ToolError> {
        Ok(model_options::ModelTuning::empty(String::new()))
    }
    pub fn set_model_options(&self, _params: &model_options::SetModelOptions) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn has_key(&self, _name: &str) -> bool {
        false
    }
    pub fn stored_backend_keys(&self) -> BTreeMap<String, bool> {
        BTreeMap::new()
    }
    pub fn saved_backend_key(&self, _name: &str) -> Result<bool, ToolError> {
        Ok(false)
    }
    pub fn set_backend_key(&self, _name: &str, _key: &str) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn remove_backend_key(&self, _name: &str) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn has_asset_key(&self, _providers: &craft_anything_engines::assets::AssetProviders, _provider: &str) -> bool {
        false
    }
    pub fn set_asset_key(&self, _provider: &str, _key: &str) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn remove_asset_key(&self, _provider: &str) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn refresh_loaded_asset_keys(&self) {}
    pub fn detect_report(&self) -> detect::Detection {
        detect::Detection::default()
    }
    pub fn detect_hints(&self) -> Vec<detect::DetectHint> {
        Vec::new()
    }
    pub fn test_backend(&self, _name: &str) -> Result<TestReport, ToolError> {
        Err(no_ai())
    }
    pub fn test_config(&self, _config: &BackendConfig, _key: Option<String>) -> Result<TestReport, ToolError> {
        Err(no_ai())
    }
    pub fn list_model_details_at(&self, _kind: BackendKind, _base_url: Option<&str>, _key: Option<String>) -> Result<Vec<openai::ListedModel>, ToolError> {
        Ok(Vec::new())
    }
    pub fn save_config(&self, _cfg: &AiConfig) -> Result<(), ToolError> {
        Err(no_ai())
    }
    pub fn start(&self, _backend: Option<&str>, _beginner: bool) -> Result<Box<dyn Conversation>, ToolError> {
        Err(no_ai())
    }
    pub fn start_detached(&self, _backend: Option<&str>, _beginner: bool) -> Result<Box<dyn Conversation>, ToolError> {
        Err(no_ai())
    }
    pub fn remove_backend(&self, _name: &str) -> Result<bool, ToolError> {
        Ok(false)
    }
}

// ---- free helpers the historical UI imports -------------------------------------------------

pub fn models_to_choose(_e: &ToolError) -> Vec<String> {
    Vec::new()
}
pub fn runs_here(_c: &BackendConfig) -> bool {
    false
}
pub const OPENAI_EFFORTS: [Effort; 6] = [Effort::None, Effort::Minimal, Effort::Low, Effort::Medium, Effort::High, Effort::Xhigh];
pub const GEMINI_EFFORTS: [Effort; 4] = [Effort::Minimal, Effort::Low, Effort::Medium, Effort::High];
pub fn effort_levels(_config: &BackendConfig) -> &'static [Effort] {
    &[]
}
pub fn effort_in_use(_config: &BackendConfig, _options: Option<&BackendOptions>) -> Option<Effort> {
    None
}
pub fn model_in_use(config: &BackendConfig, _options: Option<&BackendOptions>) -> Option<String> {
    (!config.model.trim().is_empty()).then(|| config.model.clone())
}
pub fn folder_var(_config: &BackendConfig) -> Option<&'static str> {
    None
}
pub fn default_builder<'a>(_backends: &'a [BackendConfig], _chosen: Option<&str>) -> Option<&'a BackendConfig> {
    None
}
pub fn is_on(_backends: &[BackendConfig], _name: &str) -> bool {
    false
}
pub fn first_chat_model(models: &[String]) -> Option<String> {
    models.first().cloned()
}
pub fn tools() -> Vec<ToolSpec> {
    Vec::new()
}
