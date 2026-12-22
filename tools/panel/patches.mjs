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

  // The Amble panel is the inspection workbench (Amble's workspace agent is the only builder).
  // Force experienced mode, no first-run AI setup, open workbench, and keep agent/chat/model tabs out.
  replace(
    ui("lib.rs"),
    `        let (settings, cargo_env) = {
            let session = engine.session();
            (session.settings.clone(), session.cargo())
        };
        i18n::set_language(&settings.language);`,
    `        let (mut settings, cargo_env) = {
            let session = engine.session();
            (session.settings.clone(), session.cargo())
        };
        // Amble: no first-run AI setup and the inspection workbench is the panel's interface.
        settings.first_run_done = true;
        settings.mode = craft_anything_engine::Mode::Experienced;
        i18n::set_language(&settings.language);`,
  );
  replace(
    ui("lib.rs"),
    `        if self.beginner() || self.state.screen != Screen::Workbench {`,
    `        if false {`,
  );
  replace(
    ui("state.rs"),
    `            screen: Screen::Home,`,
    `            screen: Screen::Workbench,`,
  );
  replace(
    ui("state.rs"),
    `            bottom: BottomTab::Agent,`,
    `            bottom: BottomTab::Jobs,`,
  );

  // Settings: hide AI and Builds (provider/model/key and builder settings are not part of this build).
  replace(
    ui("settings_ui.rs"),
    `        (SettingsTab::Ai, "bot", "AI"),\n        (SettingsTab::Builds, "hammer", "Builds"),\n`,
    "",
  );

  // Workbench console: jobs and log only; agent chat and raw model streams are not shown.
  replace(
    ui("workbench.rs"),
    `        // The Raw tab shows only when Settings turns it on (#547).
        if !app.state.show_raw && app.state.bottom == BottomTab::Raw {
            app.state.bottom = BottomTab::Agent;
        }
        let mut tabs = vec![("bot", "Agent"), ("activity", jobs_title.as_str()), ("terminal", "Log")];
        let mut kinds = vec![BottomTab::Agent, BottomTab::Jobs, BottomTab::Log];
        if app.state.show_raw {
            tabs.push(("braces", "Raw"));
            kinds.push(BottomTab::Raw);
        }`,
    `        let tabs = vec![("activity", jobs_title.as_str()), ("terminal", "Log")];
        let kinds = vec![BottomTab::Jobs, BottomTab::Log];`,
  );

  // Amble wording and the Amble mark instead of the ArtCraft trademark/app icon in the title bar.
  replace(
    ui("titlebar.rs"),
    `        let home = ui.add(crate::app_icon(22.0 * s).sense(egui::Sense::click()));`,
    `        let (home_rect, home) = ui.allocate_exact_size(Vec2::splat(22.0 * s), egui::Sense::click());
        icons::paint(ui, home_rect, "hammer", 22.0 * s, t.accent);`,
  );
  replace(
    ui("titlebar.rs"),
    `ui.label(theme::label_text("Craft Anything", theme::LABEL * s).color(t.text).strong());`,
    `ui.label(theme::label_text("Amble Craft Anything", theme::LABEL * s).color(t.text).strong());`,
  );
  replace(
    ui("titlebar.rs"),
    `crate::usage::explain(u, "Since Craft Anything opened.")`,
    `crate::usage::explain(u, "Since Amble Craft Anything opened.")`,
  );
}
