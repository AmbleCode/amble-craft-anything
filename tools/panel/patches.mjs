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

  // Amble: --picture carries pictures of the original for a new project and attachments for a
  // follow-up; notes in inbox/amble-notes are handed to the running build at its next step.
  replace(
    rebuildCmd,
    [
      '    #[arg(long)]',
      '    pub generate_assets: bool,',
      '}',
    ].join(nl),
    [
      '    #[arg(long)]',
      '    pub generate_assets: bool,',
      '    /// Amble: pictures of the original for a new project, or pictures attached to a follow-up.',
      '    #[arg(long = "picture")]',
      '    pub pictures: Vec<PathBuf>,',
      '}',
    ].join(nl),
  );
  replace(
    rebuildCmd,
    [
      '            (ws, rebuild::project::attached_request(attached, &a.request))',
      '        }',
      '    };',
      '    println!("Project: {}", ws.root.display());',
    ].join(nl),
    [
      '            (ws, rebuild::project::attached_request(attached, &a.request))',
      '        }',
      '    };',
      '    let (mut ws, mut message) = (ws, message);',
      '    if !a.pictures.is_empty() {',
      '        if a.continue_in.is_some() {',
      '            let files = ws.add_attachments(&a.pictures).map_err(|e| e)?;',
      '            if let Some(text) = message.as_mut() {',
      '                *text = craft_anything_engine::workspace::with_attachments(text, &files, &ws.root);',
      '            }',
      '        } else {',
      '            ws.add_references(&a.pictures).map_err(|e| e)?;',
      '        }',
      '    }',
      '    let amble_notes = ws.root.join("inbox").join("amble-notes");',
      '    println!("Project: {}", ws.root.display());',
    ].join(nl),
  );
  replace(
    rebuildCmd,
    [
      '        if INTERRUPTED.load(Ordering::SeqCst) {',
      '            run.stop();',
      '        }',
      '        for e in run.poll() {',
    ].join(nl),
    [
      '        if INTERRUPTED.load(Ordering::SeqCst) {',
      '            run.stop();',
      '        }',
      '        if std::env::var_os("AMBLE_CRAFT_INBOX_ONLY").is_some() {',
      '            let mut files: Vec<PathBuf> = std::fs::read_dir(&amble_notes)',
      '                .into_iter()',
      '                .flatten()',
      '                .flatten()',
      '                .map(|entry| entry.path())',
      '                .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))',
      '                .collect();',
      '            files.sort();',
      '            for path in files {',
      '                if let Ok(bytes) = std::fs::read(&path)',
      '                    && let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes)',
      '                {',
      '                    let body = value.get("text").and_then(|v| v.as_str()).unwrap_or_default().to_string();',
      '                    if !body.trim().is_empty() {',
      '                        let shown = value.get("shown").and_then(|v| v.as_str()).unwrap_or(body.as_str()).to_string();',
      '                        let pictures: Vec<PathBuf> = value',
      '                            .get("pictures")',
      '                            .and_then(|v| v.as_array())',
      '                            .into_iter()',
      '                            .flatten()',
      '                            .filter_map(|v| v.as_str())',
      '                            .map(PathBuf::from)',
      '                            .collect();',
      '                        run.add_note(body, shown, pictures);',
      '                    }',
      '                }',
      '                let _ = std::fs::remove_file(&path);',
      '            }',
      '        }',
      '        for e in run.poll() {',
    ].join(nl),
  );

}
