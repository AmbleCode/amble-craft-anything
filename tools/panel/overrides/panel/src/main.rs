//! The Amble panel bridge for the stripped Craft Anything egui interface.
//!
//! Commands arrive as JSON lines on stdin; frames leave as JSON lines on stdout with a base64 PNG.
//! The panel server proxy in the add-on owns this process and paints the frames into a canvas.

use craft_anything_ai::AiHub;
use craft_anything_engine::project::{Project, Purpose};
use craft_anything_engine::{Engine, Mode, Session, Settings};
use craft_anything_ui_egui::CraftApp;
use egui_kittest::Harness;
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Default)]
struct Size {
    width: f32,
    height: f32,
    scale: f32,
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let value = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    if args.iter().any(|a| a == "--version" || a == "-V") {
        println!("craft-anything-panel {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args.first().is_some_and(|a| a == "acp") {
        if let Err(error) = relay_agent() {
            eprintln!("craft-anything-panel acp: {error}");
            std::process::exit(1);
        }
        return;
    }
    if let Some(tool) = value("--call-tool") {
        let code = call_tool(
            &tool,
            value("--project").map(PathBuf::from),
            value("--params"),
            value("--mode"),
        );
        std::process::exit(code);
    }
    let project = value("--project").map(PathBuf::from);
    let width = value("--width").and_then(|v| v.parse::<f32>().ok()).unwrap_or(1280.0);
    let height = value("--height").and_then(|v| v.parse::<f32>().ok()).unwrap_or(820.0);
    let scale = value("--scale").and_then(|v| v.parse::<f32>().ok()).unwrap_or(1.0);
    let projects = value("--projects-dir").map(PathBuf::from);
    if let Err(error) = run_panel(project, projects, width, height, scale) {
        eprintln!("craft-anything-panel: {error}");
        std::process::exit(1);
    }
}

fn session(project: Option<PathBuf>, config_dir: PathBuf, mode: Option<&str>) -> Result<Session, String> {
    let mut settings = Settings::default();
    settings.mode = Mode::Experienced;
    settings.first_run_done = true;
    if let Some(mode) = mode {
        settings.deep_mode = mode == "deep";
    }
    let mut session = Session::new(settings);
    session.deep_for_run = mode.map(|m| m == "deep");
    session.cargo_env = Some(Default::default());
    if let Some(root) = project {
        let opened = if root.exists() { Project::open(&root) } else { Project::create(&root, "Craft Anything", Purpose::default()) };
        let project = opened.map_err(|e| e.message)?;
        session.open_project(project).map_err(|e| e.message)?;
    }
    let _ = config_dir;
    Ok(session)
}

fn call_tool(tool: &str, project: Option<PathBuf>, params: Option<String>, mode: Option<String>) -> i32 {
    let config_dir = std::env::var_os("CRAFT_ANYTHING_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let session = match session(project, config_dir, mode.as_deref()) {
        Ok(s) => s,
        Err(e) => {
            println!("{}", json!({"error": e}));
            return 1;
        }
    };
    let engine = Engine::shared(session, Vec::new());
    let input: Value = params.and_then(|p| serde_json::from_str(&p).ok()).unwrap_or_else(|| json!({}));
    let options = craft_anything_engine::CallOptions::new(craft_anything_engine::Caller::Agent);
    match engine.call(tool, input, options) {
        Ok(output) => {
            println!("{}", output.to_json());
            0
        }
        Err(error) => {
            println!("{}", json!({"error": error}));
            1
        }
    }
}

/// Upstream starts this as its "Amble agent": stdio is passed to the add-on, which answers the
/// Agent Client Protocol with an ordinary Amble agent.
fn relay_agent() -> Result<(), String> {
    let port: u16 = std::env::var("AMBLE_CRAFT_BRIDGE_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .ok_or("Open the Craft Anything panel in Amble to build.")?;
    let token = std::env::var("AMBLE_CRAFT_BRIDGE_TOKEN").map_err(|e| e.to_string())?;
    let mut socket = std::net::TcpStream::connect(("127.0.0.1", port)).map_err(|e| e.to_string())?;
    writeln!(socket, "{token}").map_err(|e| e.to_string())?;
    let mut upload = socket.try_clone().map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        let _ = std::io::copy(&mut std::io::stdin().lock(), &mut upload);
        let _ = upload.shutdown(std::net::Shutdown::Write);
    });
    let mut out = std::io::stdout();
    let mut reader = std::io::BufReader::new(socket);
    let mut line = String::new();
    while reader.read_line(&mut line).map_err(|e| e.to_string())? > 0 {
        out.write_all(line.as_bytes()).and_then(|()| out.flush()).map_err(|e| e.to_string())?;
        line.clear();
    }
    Ok(())
}

/// Saved settings with the one AI the panel has: an Amble agent, reached through `acp` above.
fn panel_session(project: Option<PathBuf>, projects: Option<PathBuf>, config_dir: &std::path::Path) -> Result<Session, String> {
    let mut settings = Settings::saved_in(config_dir).unwrap_or_default();
    settings.first_run_done = true;
    if settings.projects_dir.is_none() {
        settings.projects_dir = projects;
    }
    let program = std::env::current_exe().map_err(|e| e.to_string())?;
    let ai = format!(
        "[[backends]]\nname = \"Amble agent\"\nkind = \"agent_cli\"\nmodel = \"amble\"\ncommand = {}\nacp = true\n[roles]\nbuilder = \"Amble agent\"\nlead = \"Amble agent\"\n",
        serde_json::to_string(&program.to_string_lossy()).map_err(|e| e.to_string())?
    );
    settings.ai = toml::from_str(&ai).map_err(|e| e.to_string())?;
    // Upstream reads this file instead of the session while the session is busy. Unsaved, a first
    // run finds no AI there and takes whichever coding CLI is on this computer.
    if Settings::saved_in(config_dir).is_some() {
        settings.save_to(&config_dir.join("config.toml")).map_err(|e| e.message)?;
    }
    let mut session = Session::new(settings);
    if let Some(root) = project {
        let opened = if root.exists() { Project::open(&root) } else { Project::create(&root, "Craft Anything", Purpose::default()) };
        session.open_project(opened.map_err(|e| e.message)?).map_err(|e| e.message)?;
    }
    Ok(session)
}

fn run_panel(project: Option<PathBuf>, projects: Option<PathBuf>, width: f32, height: f32, scale: f32) -> Result<(), String> {
    let config_dir = std::env::var_os("CRAFT_ANYTHING_CONFIG_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("craft-anything-panel"));
    let session = panel_session(project, projects, &config_dir)?;
    let engine = Engine::shared(session, Vec::new());
    let hub = Arc::new(AiHub::new(engine.clone()));
    let mut size = Size { width, height, scale };
    let mut fonts_ready = false;
    let mut harness = Harness::builder()
        .with_size(egui::vec2(width / scale, height / scale))
        .with_pixels_per_point(scale)
        .with_max_steps(4)
        .with_accessibility_check(false)
        .with_render_cursor(false)
        .with_context_setup(CraftApp::setup_context)
        .wgpu()
        .build_eframe(move |_cc| {
            let mut app = CraftApp::new(engine, hub);
            app.persist = true;
            app.headless = false;
            // Advanced mode's title bar and chat start on the one AI there is.
            app.state.backend = Some("Amble agent".into());
            app
        });
    harness.set_pixels_per_point(scale);
    let mut out = std::io::stdout();
    let mut seq: u64 = 0;
    let mut last_frame = Instant::now() - Duration::from_secs(1);
    let mut dirty = true;
    let mut cursor = "default";
    // Files sent by the viewer land here until upstream has copied them into a project.
    let dropped_dir = config_dir.join("dropped");
    let _ = std::fs::remove_dir_all(&dropped_dir);
    let mut drops: u32 = 0;
    let mut last_poll = Instant::now();
    let stdin = std::io::stdin();
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in stdin.lock().lines().map_while(Result::ok) {
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    loop {
        // Commands are polled without blocking the render loop.
        let mut changed = false;
        while let Ok(line) = rx.try_recv() {
            let Ok(command) = serde_json::from_str::<Value>(&line) else { continue };
            match command.get("type").and_then(Value::as_str).unwrap_or_default() {
                "shutdown" => return Ok(()),
                "resize" => {
                    size.width = command.get("width").and_then(Value::as_f64).unwrap_or(size.width as f64) as f32;
                    size.height = command.get("height").and_then(Value::as_f64).unwrap_or(size.height as f64) as f32;
                    size.scale = command.get("scale").and_then(Value::as_f64).unwrap_or(size.scale as f64).clamp(0.5, 3.0) as f32;
                    harness.set_pixels_per_point(size.scale);
                    harness.set_size(egui::vec2(size.width / size.scale, size.height / size.scale));
                    changed = true;
                }
                "open" => {
                    if let Some(path) = command.get("path").and_then(Value::as_str) {
                        harness.state_mut().open_path(PathBuf::from(path));
                        changed = true;
                    }
                }
                "input" => {
                    if let Some(event) = command.get("event") {
                        if event.get("kind").and_then(Value::as_str) == Some("drop") {
                            drops += 1;
                            drop_files(&mut harness, event, &dropped_dir.join(drops.to_string()));
                        } else {
                            apply_input(&mut harness, event, size.scale);
                        }
                        changed = true;
                    }
                }
                _ => {}
            }
        }
        // Apply queued input/resize before the next frame is rendered.
        if changed {
            harness.step();
            forward_commands(&harness, &mut out, &mut cursor)?;
            dirty = true;
            last_poll = Instant::now();
        }
        // Background engine work finishes on threads; step at a small cadence while it may run.
        if last_poll.elapsed() >= Duration::from_millis(40) {
            last_poll = Instant::now();
            harness.step();
            forward_commands(&harness, &mut out, &mut cursor)?;
            // Repaint immediately only while the egui app asks for near-term frames or after an
            // input/resize. This keeps an idle workbench from streaming frames continuously.
            let delay = harness
                .output()
                .viewport_output
                .get(&egui::ViewportId::ROOT)
                .map(|viewport| viewport.repaint_delay)
                .unwrap_or(Duration::from_secs(3600));
            if delay <= Duration::from_millis(120) {
                dirty = true;
            }
        }
        if dirty && last_frame.elapsed() >= Duration::from_millis(55) {
            let image = harness.render().map_err(|e| e.to_string())?;
            let mut png = Vec::new();
            {
                let mut encoder = png::Encoder::new(&mut png, image.width(), image.height());
                encoder.set_color(png::ColorType::Rgba);
                encoder.set_depth(png::BitDepth::Eight);
                let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
                writer.write_image_data(image.as_raw()).map_err(|e| e.to_string())?;
            }
            seq += 1;
            let frame = json!({
                "type": "frame",
                "seq": seq,
                "width": image.width(),
                "height": image.height(),
                "png": base64(&png),
            });
            writeln!(out, "{frame}").map_err(|e| e.to_string())?;
            out.flush().map_err(|e| e.to_string())?;
            last_frame = Instant::now();
            dirty = false;
        }
        std::thread::sleep(Duration::from_millis(8));
    }
}

/// Copying text, opening a link, choosing files and the mouse cursor happen on the screen the
/// person is at, so the panel does them.
fn forward_commands(harness: &Harness<'static, CraftApp>, out: &mut std::io::Stdout, cursor: &mut &'static str) -> Result<(), String> {
    let output = &harness.output().platform_output;
    let mut lines = Vec::new();
    for command in &output.commands {
        match command {
            egui::OutputCommand::CopyText(text) => lines.push(json!({"type": "copy", "text": text})),
            egui::OutputCommand::OpenUrl(open) if open.url == "amble:pick-files" => lines.push(json!({"type": "pickFiles"})),
            egui::OutputCommand::OpenUrl(open) => lines.push(json!({"type": "openUrl", "url": open.url})),
            _ => {}
        }
    }
    let now = css_cursor(output.cursor_icon);
    if now != *cursor {
        *cursor = now;
        lines.push(json!({"type": "cursor", "cursor": now}));
    }
    for line in lines {
        writeln!(out, "{line}").and_then(|()| out.flush()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn css_cursor(icon: egui::CursorIcon) -> &'static str {
    use egui::CursorIcon as C;
    match icon {
        C::PointingHand => "pointer",
        C::Text => "text",
        C::Grab => "grab",
        C::Grabbing => "grabbing",
        C::ResizeHorizontal | C::ResizeEast | C::ResizeWest => "ew-resize",
        C::ResizeVertical | C::ResizeNorth | C::ResizeSouth => "ns-resize",
        C::ResizeNwSe => "nwse-resize",
        C::ResizeNeSw => "nesw-resize",
        C::ResizeColumn => "col-resize",
        C::ResizeRow => "row-resize",
        C::NotAllowed | C::NoDrop => "not-allowed",
        C::Wait => "wait",
        C::Progress => "progress",
        C::Move | C::AllScroll => "move",
        C::Crosshair => "crosshair",
        C::Help => "help",
        _ => "default",
    }
}

#[derive(Debug)]
struct ViewerFile(PathBuf);

impl egui::DroppedFile for ViewerFile {
    fn path(&self) -> &std::path::Path {
        &self.0
    }

    fn bytes(&self) -> Result<Vec<u8>, String> {
        std::fs::read(&self.0).map_err(|e| e.to_string())
    }
}

/// Writes the viewer's files under `dir` and drops them on the app, which attaches or opens them
/// as it does a file dragged onto its window.
fn drop_files(harness: &mut Harness<'static, CraftApp>, event: &Value, dir: &std::path::Path) {
    let files = event.get("files").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    for (index, file) in files.iter().enumerate() {
        let text = |key: &str| file.get(key).and_then(Value::as_str).unwrap_or_default();
        // The name is the viewer's: only its last part is used, in a folder of its own.
        let Some(name) = std::path::Path::new(text("name")).file_name() else { continue };
        let folder = dir.join(index.to_string());
        let Some(bytes) = unbase64(text("data")) else { continue };
        let path = folder.join(name);
        if std::fs::create_dir_all(&folder).and_then(|()| std::fs::write(&path, bytes)).is_ok() {
            harness.input_mut().dropped_files.push(Arc::new(ViewerFile(path)));
        }
    }
}

fn unbase64(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut bits, mut count) = (0u32, 0u32);
    for byte in text.bytes().take_while(|b| *b != b'=') {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        bits = (bits << 6) | u32::from(value);
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
            bits &= (1 << count) - 1;
        }
    }
    Some(out)
}

fn apply_input(harness: &mut Harness<'static, CraftApp>, event: &Value, scale: f32) {
    let kind = event.get("kind").and_then(Value::as_str).unwrap_or_default();
    let x = event.get("x").and_then(Value::as_f64).unwrap_or(0.0) as f32 / scale;
    let y = event.get("y").and_then(Value::as_f64).unwrap_or(0.0) as f32 / scale;
    let pos = egui::pos2(x, y);
    let mut modifiers = egui::Modifiers::default();
    let flag = |name: &str| event.get(name).and_then(Value::as_bool).unwrap_or(false);
    modifiers.ctrl = flag("ctrl");
    modifiers.alt = flag("alt");
    modifiers.shift = flag("shift");
    modifiers.mac_cmd = flag("meta");
    modifiers.command = modifiers.ctrl || modifiers.mac_cmd;
    let pointer = match kind {
        "pointerDown" | "pointerUp" => {
            let pressed = kind == "pointerDown";
            let button = match event.get("button").and_then(Value::as_str) {
                Some("secondary") => egui::PointerButton::Secondary,
                Some("middle") => egui::PointerButton::Middle,
                _ => egui::PointerButton::Primary,
            };
            harness.input_mut().events.push(egui::Event::PointerMoved(pos));
            harness.input_mut().events.push(egui::Event::PointerButton { pos, button, pressed, modifiers });
            true
        }
        "pointerMove" => {
            harness.input_mut().events.push(egui::Event::PointerMoved(pos));
            true
        }
        "wheel" => {
            let dx = event.get("dx").and_then(Value::as_f64).unwrap_or(0.0) as f32;
            let dy = event.get("dy").and_then(Value::as_f64).unwrap_or(0.0) as f32;
            harness.input_mut().events.push(egui::Event::PointerMoved(pos));
            harness.input_mut().events.push(egui::Event::MouseWheel {
                unit: egui::MouseWheelUnit::Point,
                // The browser counts scrolling down as positive, egui as negative.
                delta: egui::vec2(-dx, -dy),
                phase: egui::TouchPhase::Move,
                source: egui::MouseWheelSource::Unknown,
                modifiers,
            });
            true
        }
        "keyDown" | "keyUp" => {
            let pressed = kind == "keyDown";
            let key_name = event.get("key").and_then(Value::as_str).unwrap_or_default();
            if key_name.chars().count() == 1 && !modifiers.ctrl && !modifiers.alt && !modifiers.mac_cmd {
                if pressed {
                    harness.input_mut().events.push(egui::Event::Text(key_name.to_string()));
                }
            } else if let Some(key) = map_key(key_name) {
                harness.input_mut().events.push(egui::Event::Key {
                    key,
                    physical_key: None,
                    pressed,
                    repeat: false,
                    modifiers,
                });
            } else if pressed && key_name.chars().count() == 1 {
                harness.input_mut().events.push(egui::Event::Text(key_name.to_string()));
            }
            true
        }
        "text" => {
            if let Some(text) = event.get("text").and_then(Value::as_str) {
                harness.input_mut().events.push(egui::Event::Text(text.to_string()));
            }
            true
        }
        "paste" => {
            if let Some(text) = event.get("text").and_then(Value::as_str) {
                harness.input_mut().events.push(egui::Event::Paste(text.to_string()));
            }
            true
        }
        "copy" => {
            harness.input_mut().events.push(egui::Event::Copy);
            true
        }
        "cut" => {
            harness.input_mut().events.push(egui::Event::Cut);
            true
        }
        "pointerLeave" => {
            harness.input_mut().events.push(egui::Event::PointerGone);
            true
        }
        _ => false,
    };
    let _ = pointer;
}

fn map_key(key: &str) -> Option<egui::Key> {
    use egui::Key::*;
    Some(match key {
        "Enter" => Enter,
        "Escape" => Escape,
        "Tab" => Tab,
        "Backspace" => Backspace,
        "Delete" => Delete,
        "ArrowLeft" => ArrowLeft,
        "ArrowRight" => ArrowRight,
        "ArrowUp" => ArrowUp,
        "ArrowDown" => ArrowDown,
        "Home" => Home,
        "End" => End,
        "PageUp" => PageUp,
        "PageDown" => PageDown,
        " " => Space,
        "-" => Minus,
        "=" => Equals,
        "[" => OpenBracket,
        "]" => CloseBracket,
        ";" => Semicolon,
        "'" => Quote,
        "," => Comma,
        "." => Period,
        "/" => Slash,
        "\\" => Backslash,
        "`" => Backtick,
        "F1" => F1,
        "F2" => F2,
        "F3" => F3,
        "F4" => F4,
        "F5" => F5,
        "F6" => F6,
        "F7" => F7,
        "F8" => F8,
        "F9" => F9,
        "F10" => F10,
        "F11" => F11,
        "F12" => F12,
        other if other.chars().count() == 1 => {
            let c = other.chars().next()?.to_ascii_uppercase();
            match c {
                'A' => A, 'B' => B, 'C' => C, 'D' => D, 'E' => E, 'F' => F, 'G' => G, 'H' => H, 'I' => I, 'J' => J,
                'K' => K, 'L' => L, 'M' => M, 'N' => N, 'O' => O, 'P' => P, 'Q' => Q, 'R' => R, 'S' => S, 'T' => T,
                'U' => U, 'V' => V, 'W' => W, 'X' => X, 'Y' => Y, 'Z' => Z,
                '0' => Num0, '1' => Num1, '2' => Num2, '3' => Num3, '4' => Num4,
                '5' => Num5, '6' => Num6, '7' => Num7, '8' => Num8, '9' => Num9,
                _ => return None,
            }
        }
        _ => return None,
    })
}

fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}
