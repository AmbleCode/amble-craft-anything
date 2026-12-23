// Reviewed source transformations applied to the temporary build copy of upstream.
//
// Each replacement asserts that the exact upstream text was found once, so pulling a newer
// upstream commit fails here until the change is reviewed and re-applied deliberately.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** @param {string} root */
export function applyPatches(root) {
  const replace = (file, from, to) => {
    const full = path.join(root, file);
    const before = readFileSync(full, "utf8");
    const after = before.includes(from) ? before.replace(from, to) : before;
    if (after === before)
      throw new Error(`${file}: patch anchor not found: ${String(from).slice(0, 80)}`);
    writeFileSync(full, after, "utf8");
  };
  const ui = (name) => path.join("crates", "ui-egui", "src", name);

  // Amble's agents are the AI, so upstream's first-run AI setup is skipped. Every screen stays
  // upstream's: Home, Make, the project page, questions, game files and the workbench.
  replace(
    ui("lib.rs"),
    `        i18n::set_language(&settings.language);`,
    `        // Amble: the agent is chosen in the panel's setup, not by upstream's first run.
        let settings = {
            let mut settings = settings;
            settings.first_run_done = true;
            settings
        };
        i18n::set_language(&settings.language);`,
  );

  // The only AI is the Amble agent: upstream's search for keys, local servers and coding CLIs on
  // this computer offers none. A CLI it found would build outside Amble and its permissions.
  replace(
    ui("lib.rs"),
    `        let hub = self.hub.clone();
        self.jobs.spawn("Look for AI on this computer", true, move |_| Ok(Done::Detected(hub.detect_report(), hub.detect_hints())));`,
    `        self.jobs.spawn("Look for AI on this computer", true, move |_| Ok(Done::Detected(Default::default(), Vec::new())));`,
  );

  // Provider accounts and API keys belong to Amble's own settings.
  replace(
    ui("settings_ui.rs"),
    `        (SettingsTab::Ai, "bot", "AI"),\n`,
    "",
  );

  // The panel is a tab in Amble, not a window: no window buttons that would do nothing, and no
  // room left for macOS's own.
  replace(
    ui("titlebar.rs"),
    `pub const NATIVE_FRAME: bool = cfg!(target_os = "macos");`,
    `pub const NATIVE_FRAME: bool = false;`,
  );
  replace(
    ui("titlebar.rs"),
    `            if !NATIVE_FRAME {
                if window_button(ui, "x", "Close", true).clicked() {`,
    `            if false {
                if window_button(ui, "x", "Close", true).clicked() {`,
  );

  // Attach asks the device in front of the person for files, not a dialog on the computer that
  // runs the panel. What comes back takes upstream's own dropped-files path.
  replace(
    ui("lib.rs"),
    `    pub fn pick(&mut self, pick: Pick) {
        if self.headless {
            return;
        }`,
    `    pub fn pick(&mut self, pick: Pick) {
        if self.headless {
            return;
        }
        if matches!(pick, Pick::Pictures | Pick::Attach) {
            self.open_url = Some("amble:pick-files".into());
            return;
        }`,
  );

  // "Amble agent" is one more agent upstream drives over the Agent Client Protocol.
  const ai = (name) => path.join("crates", "ai", "src", "cli_agents", name);
  replace(
    ai("acp.rs"),
    `pub const ACP_AGENTS: &[(&str, &[&str])] = &[\n`,
    `pub const ACP_AGENTS: &[(&str, &[&str])] = &[\n    ("amble", &["acp"]),\n`,
  );
  replace(
    ai("mod.rs"),
    `pub const KNOWN: &[(&str, &str, &str)] = &[\n`,
    `pub const KNOWN: &[(&str, &str, &str)] = &[\n    ("amble", "craft-anything-panel", "Amble agent"),\n`,
  );
  // Builds started from the native panel wait for questions in the project inbox instead of
  // prompting on stdin; the panel answers them through project_inbox_answer.
  const rebuildCmd = path.join('apps', 'craft-anything-cli', 'src', 'rebuild_cmd.rs');
  const nl = String.fromCharCode(10);
  replace(
    rebuildCmd,
    [
      '                RunEvent::Ask(r) => {',
      '                    end_line(&mut line_open);',
      '                    let answer = if a.unattended { auto_answer(&r) } else { prompt_answer(&r) };',
      '                    run.answer(&r.id, &answer)?;',
      '                }',
    ].join(nl),
    [
      '                RunEvent::Ask(r) => {',
      '                    // Amble: the panel UI answers questions through the project inbox instead of stdin.',
      '                    if std::env::var_os("AMBLE_CRAFT_INBOX_ONLY").is_none() {',
      '                        end_line(&mut line_open);',
      '                        let answer = if a.unattended { auto_answer(&r) } else { prompt_answer(&r) };',
      '                        run.answer(&r.id, &answer)?;',
      '                    }',
      '                }',
    ].join(nl),
  );
}
