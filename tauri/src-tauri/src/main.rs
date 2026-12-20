#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod logger;
mod models;
mod program_info;
mod runner;

use config::ConfigStore;
use logger::LogService;
use models::*;
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
#[cfg(not(windows))]
use tauri::{LogicalPosition, LogicalSize};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

/* ------------------------------ geometry --------------------------------- */

// 68px ball + 36px transparent margin on each side for the largest theme shadow.
const BASE_COLLAPSED_SIZE: f64 = 140.0;
const BASE_EXPANDED_WIDTH: f64 = 460.0;
const BASE_EXPANDED_HEIGHT: f64 = 432.0;
const BASE_BALL_RADIUS: f64 = 34.0;
const BASE_EDGE_MARGIN: f64 = 56.0;

/// Window geometry derived from the configured dock size (visible ball px).
#[derive(Clone, Copy, Debug)]
struct DockMetrics {
    scale: f64,
    collapsed_size: f64,
    expanded_width: f64,
    expanded_height: f64,
    ball_radius: f64,
    edge_margin: f64,
}

impl DockMetrics {
    fn from_size(dock_size: f64) -> Self {
        let size = normalize_dock_size(dock_size);
        let scale = size / DEFAULT_DOCK_SIZE;
        DockMetrics {
            scale,
            collapsed_size: (BASE_COLLAPSED_SIZE * scale).round(),
            expanded_width: (BASE_EXPANDED_WIDTH * scale).round(),
            expanded_height: (BASE_EXPANDED_HEIGHT * scale).round(),
            ball_radius: BASE_BALL_RADIUS * scale,
            edge_margin: BASE_EDGE_MARGIN * scale,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct WorkArea {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Clone, Copy, Debug)]
struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn clamp_number(value: f64, min: f64, max: f64) -> f64 {
    if min > max {
        (min + max) / 2.0
    } else {
        value.max(min).min(max)
    }
}

fn monitor_to_area(monitor: &tauri::Monitor) -> WorkArea {
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    WorkArea {
        x: work.position.x as f64 / scale,
        y: work.position.y as f64 / scale,
        width: work.size.width as f64 / scale,
        height: work.size.height as f64 / scale,
    }
}

fn primary_work_area(app: &AppHandle) -> WorkArea {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        return monitor_to_area(&monitor);
    }
    if let Ok(monitors) = app.available_monitors() {
        if let Some(monitor) = monitors.first() {
            return monitor_to_area(monitor);
        }
    }
    WorkArea {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 1040.0,
    }
}

fn work_area_for_point(app: &AppHandle, x: f64, y: f64) -> WorkArea {
    let mut best: Option<(f64, WorkArea)> = None;
    if let Ok(monitors) = app.available_monitors() {
        for monitor in &monitors {
            let area = monitor_to_area(monitor);
            let nearest_x = clamp_number(x, area.x, area.x + area.width);
            let nearest_y = clamp_number(y, area.y, area.y + area.height);
            let distance = (nearest_x - x).powi(2) + (nearest_y - y).powi(2);
            if best.as_ref().map(|(current, _)| distance < *current).unwrap_or(true) {
                best = Some((distance, area));
            }
        }
    }
    best.map(|(_, area)| area).unwrap_or_else(|| primary_work_area(app))
}

fn clamp_collapsed(center: (f64, f64), area: WorkArea, metrics: &DockMetrics) -> (f64, f64) {
    let half = metrics.collapsed_size / 2.0;
    (
        clamp_number(center.0, area.x + half, area.x + area.width - half),
        clamp_number(center.1, area.y + half, area.y + area.height - half),
    )
}

fn default_ball_center(area: WorkArea, metrics: &DockMetrics) -> (f64, f64) {
    let inset = 60.0 * metrics.scale;
    clamp_collapsed(
        (area.x + area.width - inset, area.y + area.height - inset),
        area,
        metrics,
    )
}

fn corner_for(center: (f64, f64), area: WorkArea) -> Corner {
    Corner {
        horizontal: if center.0 < area.x + area.width / 2.0 {
            "left".to_string()
        } else {
            "right".to_string()
        },
        vertical: if center.1 < area.y + area.height / 2.0 {
            "top".to_string()
        } else {
            "bottom".to_string()
        },
    }
}

fn collapsed_layout(
    center: (f64, f64),
    area: WorkArea,
    metrics: &DockMetrics,
) -> (Bounds, OverlayLayout) {
    let size = metrics.collapsed_size;
    let x = (center.0 - size / 2.0).round();
    let y = (center.1 - size / 2.0).round();
    let local_x = center.0 - x;
    let local_y = center.1 - y;
    (
        Bounds {
            x,
            y,
            width: size,
            height: size,
        },
        OverlayLayout {
            width: size,
            height: size,
            ball_x: local_x,
            ball_y: local_y,
            corner: corner_for((x + local_x, y + local_y), area),
        },
    )
}

fn expanded_layout(
    center: (f64, f64),
    area: WorkArea,
    metrics: &DockMetrics,
) -> (Bounds, OverlayLayout) {
    let width = metrics
        .expanded_width
        .min(area.width.round().max(metrics.collapsed_size));
    let height = metrics
        .expanded_height
        .min(area.height.round().max(metrics.collapsed_size));
    let horizontal_left = center.0 < area.x + area.width / 2.0;
    let vertical_top = center.1 < area.y + area.height / 2.0;

    let slot_x = if horizontal_left {
        metrics.edge_margin + metrics.ball_radius
    } else {
        width - metrics.edge_margin - metrics.ball_radius
    };
    let slot_y = if vertical_top {
        metrics.edge_margin + metrics.ball_radius
    } else {
        height - metrics.edge_margin - metrics.ball_radius
    };

    let min_x = area.x;
    let max_x = area.x + area.width - width;
    let min_y = area.y;
    let max_y = area.y + area.height - height;
    let raw_x = center.0 - slot_x;
    let raw_y = center.1 - slot_y;
    let x = if max_x >= min_x {
        clamp_number(raw_x, min_x, max_x)
    } else {
        area.x + (area.width - width) / 2.0
    }
    .round();
    let y = if max_y >= min_y {
        clamp_number(raw_y, min_y, max_y)
    } else {
        area.y + (area.height - height) / 2.0
    }
    .round();

    let ball_x = clamp_number(center.0 - x, metrics.ball_radius, width - metrics.ball_radius);
    let ball_y = clamp_number(center.1 - y, metrics.ball_radius, height - metrics.ball_radius);

    (
        Bounds {
            x,
            y,
            width,
            height,
        },
        OverlayLayout {
            width,
            height,
            ball_x,
            ball_y,
            corner: Corner {
                horizontal: if horizontal_left { "left" } else { "right" }.to_string(),
                vertical: if vertical_top { "top" } else { "bottom" }.to_string(),
            },
        },
    )
}

/* --------------------------------- state --------------------------------- */

pub struct OverlayRuntime {
    pub center: (f64, f64),
    pub expanded: bool,
}

pub struct AppState {
    pub store: Mutex<ConfigStore>,
    pub logs: Arc<LogService>,
    pub running: Mutex<HashMap<String, u32>>,
    pub overlay: Mutex<OverlayRuntime>,
    pub data_dir: String,
}

fn test_mode() -> bool {
    env::var("FLOATDOCK_TEST").ok().as_deref() == Some("1")
}

fn apply_autostart(app: &AppHandle, enabled: bool) {
    // Never touch the real login registry during automated tests / isolated data dirs.
    if test_mode() || env::var_os("FLOATDOCK_DATA_DIR").is_some() {
        return;
    }
    let autolaunch = app.autolaunch();
    let _ = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
}

/* ------------------------------- windows --------------------------------- */

#[cfg(windows)]
fn style_overlay_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowLongPtrW, GWL_EXSTYLE, GWL_STYLE, WS_CAPTION, WS_CLIPSIBLINGS, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE,
    };
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    unsafe {
        // WS_POPUP allows the compact collapsed window (down to 82px at
        // dockSize 40) and WS_EX_TOOLWINDOW keeps it out of the taskbar.
        // Keep WS_CAPTION as well: a pure WS_POPUP window without WS_CAPTION
        // gets a translucent ghost title-bar strip from Windows once activated
        // by a real mouse click; tao's decorations(false) still removes the
        // actual caption/non-client area, so nothing visible is added.
        let style = (WS_POPUP.0 | WS_CAPTION.0 | WS_VISIBLE.0 | WS_CLIPSIBLINGS.0) as isize;
        SetWindowLongPtrW(hwnd, GWL_STYLE, style);
        // WS_EX_NOREDIRECTIONBITMAP (0x0020_0000) lets DWM/DirectComposition
        // present the transparent WebView2 surface without a GDI redirection
        // bitmap, avoiding stale copies of the old collapsed frame flashing at
        // the top-left of the window while it is being resized.
        let ex_style = (WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0 | 0x0020_0000) as isize;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);
    }
    Ok(())
}

#[cfg(windows)]
fn position_overlay_win32(
    window: &tauri::WebviewWindow,
    bounds: Bounds,
    show: bool,
) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOCOPYBITS,
        SWP_SHOWWINDOW,
    };
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    // SWP_NOCOPYBITS: without it Windows copies the saved client-area bitmap
    // of the old 140x140 collapsed window into the top-left of the enlarged
    // window while WebView2 resizes, flashing a stale copy of the ball there.
    let mut flags = SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_NOCOPYBITS;
    if show {
        flags |= SWP_SHOWWINDOW;
    }
    unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            bounds.x.round() as i32,
            bounds.y.round() as i32,
            bounds.width.round() as i32,
            bounds.height.round() as i32,
            flags,
        )
        .map_err(|error| error.to_string())
    }
}

fn apply_overlay_bounds(app: &AppHandle, bounds: Bounds) -> Result<(), String> {
    let window = app
        .get_webview_window("overlay")
        .ok_or_else(|| "overlay window is not available".to_string())?;
    #[cfg(windows)]
    {
        let _ = &window;
        position_overlay_win32(&window, bounds, false)
    }
    #[cfg(not(windows))]
    {
        window
            .set_size(LogicalSize::new(bounds.width, bounds.height))
            .map_err(|error| error.to_string())?;
        window
            .set_position(LogicalPosition::new(bounds.x, bounds.y))
            .map_err(|error| error.to_string())?;
        Ok(())
    }
}

fn open_folder_in_file_manager(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|error| error.to_string())?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(path)
            .spawn()
            .map_err(|error| error.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|error| error.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn toggle_overlay_from_tray(app: &AppHandle) {
    let Some(window) = app.get_webview_window("overlay") else {
        return;
    };
    let visible = window.is_visible().unwrap_or(false);
    if visible {
        let expanded = app
            .state::<AppState>()
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .expanded;
        if expanded {
            let _ = app.emit("evt:overlay-dismiss", ());
            let app_delayed = app.clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(230));
                if let Some(overlay) = app_delayed.get_webview_window("overlay") {
                    let _ = overlay.hide();
                }
                rebuild_tray_menu(&app_delayed);
            });
        } else {
            let _ = window.hide();
            rebuild_tray_menu(app);
        }
    } else {
        let _ = window.show();
        let _ = window.set_always_on_top(true);
        rebuild_tray_menu(app);
    }
}

fn open_settings(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .expanded
    {
        let _ = app.emit("evt:overlay-dismiss", ());
    }

    if let Some(window) = app.get_webview_window("settings") {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }

    let area = primary_work_area(app);
    let width = (area.width - 64.0).clamp(960.0, 1220.0).min(area.width);
    let height = (area.height - 56.0).clamp(640.0, 820.0).min(area.height);
    let mut init_script = String::from(include_str!("adapter.js"));
    init_script.push('\n');
    init_script.push_str(include_str!("settings_init.js"));

    match WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("浮坞 FloatDock · 设置")
        .inner_size(width, height)
        .min_inner_size(960.0_f64.min(width), 640.0_f64.min(height))
        .resizable(true)
        .center()
        .initialization_script(init_script)
        .build()
    {
        Ok(window) => {
            let _ = window.show();
            let _ = window.set_focus();
        }
        Err(error) => eprintln!("[floatdock] failed to open settings: {error}"),
    }
}

/* --------------------------------- tray ---------------------------------- */

fn build_tray_menu(app: &AppHandle, config: &DockConfig) -> tauri::Result<Menu<tauri::Wry>> {
    let visible = app
        .get_webview_window("overlay")
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(true);
    let toggle_label = if visible { "隐藏悬浮球" } else { "显示悬浮球" };
    let toggle = MenuItem::with_id(app, "toggle", toggle_label, true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "打开设置…", true, None::<&str>)?;
    let style = MenuItem::with_id(
        app,
        "style",
        format!("当前风格 · {}", config.theme.display_name()),
        false,
        None::<&str>,
    )?;
    let count = MenuItem::with_id(
        app,
        "count",
        format!("动作按钮 · {}", config.buttons.len()),
        false,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "退出浮坞", true, None::<&str>)?;
    let separator_one = PredefinedMenuItem::separator(app)?;
    let separator_two = PredefinedMenuItem::separator(app)?;
    Menu::with_items(
        app,
        &[
            &toggle,
            &settings,
            &separator_one,
            &style,
            &count,
            &separator_two,
            &quit,
        ],
    )
}

fn rebuild_tray_menu(app: &AppHandle) {
    let config = app
        .state::<AppState>()
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get();
    if let Ok(menu) = build_tray_menu(app, &config) {
        if let Some(tray) = app.tray_by_id("main") {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let config = app
        .state::<AppState>()
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get();
    let menu = build_tray_menu(app, &config)?;
    let icon = Image::from_bytes(include_bytes!("../../../resources/tray.png"))?;
    TrayIconBuilder::with_id("main")
        .icon(icon)
        .tooltip("浮坞 FloatDock")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => toggle_overlay_from_tray(app),
            "settings" => open_settings(app),
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_overlay_from_tray(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/* ------------------------------- helpers --------------------------------- */

fn persist_settings(app: &AppHandle, payload: SettingsPayload) -> Result<(), String> {
    let state = app.state::<AppState>();
    let previous = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get();
    let saved = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .save_from_settings(&payload)?;
    if previous.preferences.launch_at_login != saved.preferences.launch_at_login {
        apply_autostart(app, saved.preferences.launch_at_login);
    }
    rebuild_tray_menu(app);
    let size_changed = (previous.dock_size - saved.dock_size).abs() > f64::EPSILON;
    let dock_size = saved.dock_size;
    let _ = app.emit(
        "evt:config-changed",
        ConfigChangedEvent {
            config: saved,
            source: "settings".to_string(),
        },
    );
    if size_changed {
        if let Some(layout) = resize_overlay_for_size(app, dock_size) {
            let _ = app.emit("evt:overlay-ball-sync", layout);
        }
    }
    Ok(())
}

/// Resizes the collapsed overlay window around its current ball centre after
/// the configured dock size changes. Returns `None` while expanded (the next
/// collapse recomputes the bounds with the new size).
fn resize_overlay_for_size(app: &AppHandle, dock_size: f64) -> Option<OverlayLayout> {
    let state = app.state::<AppState>();
    let metrics = DockMetrics::from_size(dock_size);
    let center = {
        let runtime = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if runtime.expanded {
            return None;
        }
        runtime.center
    };
    let area = work_area_for_point(app, center.0, center.1);
    let clamped = clamp_collapsed(center, area, &metrics);
    let (bounds, layout) = collapsed_layout(clamped, area, &metrics);
    let actual = (bounds.x + layout.ball_x, bounds.y + layout.ball_y);
    {
        let mut runtime = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        runtime.center = actual;
    }
    state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .set_runtime_ball(actual);
    let _ = apply_overlay_bounds(app, bounds);
    Some(layout)
}

/// Moves the ball back to the bottom-right of the primary display. When the
/// dock is expanded the renderer collapses it around the new centre.
fn reset_overlay_center(app: &AppHandle, dock_size: f64) -> Result<OverlayLayout, String> {
    let state = app.state::<AppState>();
    let area = primary_work_area(app);
    let metrics = DockMetrics::from_size(dock_size);
    let target = clamp_collapsed(default_ball_center(area, &metrics), area, &metrics);
    let (bounds, layout) = collapsed_layout(target, area, &metrics);
    let actual = (bounds.x + layout.ball_x, bounds.y + layout.ball_y);
    let mut runtime = state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    runtime.center = actual;
    let was_expanded = runtime.expanded;
    drop(runtime);

    if was_expanded {
        let _ = app.emit("evt:overlay-dismiss", ());
    } else {
        apply_overlay_bounds(app, bounds)?;
    }
    Ok(layout)
}

/* ------------------------------- commands -------------------------------- */

#[tauri::command]
fn config_get(state: State<'_, AppState>) -> DockConfig {
    state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get()
}

#[tauri::command]
fn config_save(app: AppHandle, payload: SettingsPayload) -> Result<(), String> {
    persist_settings(&app, payload)
}

#[tauri::command]
fn config_reset(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let previous = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get();
    let layout = reset_overlay_center(&app, DEFAULT_DOCK_SIZE)?;
    let center = state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .center;
    let config = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .reset(Some(center))?;
    if previous.preferences.launch_at_login {
        apply_autostart(&app, false);
    }
    rebuild_tray_menu(&app);
    let _ = app.emit(
        "evt:config-changed",
        ConfigChangedEvent {
            config,
            source: "reset".to_string(),
        },
    );
    let _ = app.emit("evt:overlay-ball-sync", layout);
    Ok(())
}

#[tauri::command]
fn app_info(_app: AppHandle, state: State<'_, AppState>) -> AppInfo {
    let (config_file, workspace_dir) = {
        let store = state
            .store
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        (
            store.file_path().to_string_lossy().to_string(),
            store.workspace_dir().to_string(),
        )
    };
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: if cfg!(windows) {
            "win32".to_string()
        } else if cfg!(target_os = "macos") {
            "darwin".to_string()
        } else {
            "linux".to_string()
        },
        default_cwd: workspace_dir,
        config_dir: state.data_dir.clone(),
        config_file,
        log_max_bytes: LOG_MAX_BYTES,
        log_backups: LOG_BACKUPS,
        max_buttons: MAX_BUTTONS,
    }
}

#[tauri::command]
fn app_open_config_dir(state: State<'_, AppState>) -> Result<(), String> {
    open_folder_in_file_manager(Path::new(&state.data_dir))
}

#[tauri::command]
fn dialog_pick_program(state: State<'_, AppState>) -> Option<String> {
    let workspace = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .workspace_dir()
        .to_string();
    let mut dialog = rfd::FileDialog::new().set_title("选择要执行的程序");
    if Path::new(&workspace).exists() {
        dialog = dialog.set_directory(&workspace);
    }
    if cfg!(windows) {
        dialog = dialog
            .add_filter("程序与脚本", &["exe", "com", "bat", "cmd"])
            .add_filter("所有文件", &["*"]);
    }
    dialog.pick_file().map(|path| path.to_string_lossy().to_string())
}

#[tauri::command]
fn dialog_pick_directory(state: State<'_, AppState>, requested_path: Option<String>) -> Option<String> {
    let workspace = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .workspace_dir()
        .to_string();
    let start = requested_path
        .filter(|path| !path.trim().is_empty() && Path::new(path.trim()).exists())
        .unwrap_or(workspace);
    let mut dialog = rfd::FileDialog::new().set_title("选择文件夹");
    if Path::new(&start).exists() {
        dialog = dialog.set_directory(&start);
    }
    dialog.pick_folder().map(|path| path.to_string_lossy().to_string())
}

#[tauri::command]
fn runner_run(app: AppHandle, button_id: String) -> RunResult {
    runner::run_button(&app, &button_id)
}

#[tauri::command]
fn logs_read(state: State<'_, AppState>, button_id: String) -> Result<Option<LogReadResult>, String> {
    let button = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get_button(&button_id);
    match button {
        Some(button) => state.logs.read(&button).map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
fn logs_clear(state: State<'_, AppState>, button_id: String) -> Result<LogClearResult, String> {
    let button = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get_button(&button_id);
    match button {
        Some(button) => state.logs.clear(&button),
        None => Ok(LogClearResult {
            ok: false,
            removed: 0,
        }),
    }
}

#[tauri::command]
fn logs_open_folder(state: State<'_, AppState>, button_id: String) -> Result<(), String> {
    let workspace = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .workspace_dir()
        .to_string();
    let button = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get_button(&button_id);
    let target = button.map(|button| resolve_log_target(&button));
    let directory = target
        .map(|target| {
            if target.directory.is_empty() {
                workspace.clone()
            } else {
                target.directory
            }
        })
        .unwrap_or(workspace);
    open_folder_in_file_manager(Path::new(&directory))
}

#[tauri::command]
fn overlay_expand(app: AppHandle, state: State<'_, AppState>) -> Result<OverlayLayout, String> {
    let center = state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .center;
    let dock_size = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get()
        .dock_size;
    let metrics = DockMetrics::from_size(dock_size);
    let area = work_area_for_point(&app, center.0, center.1);
    let (bounds, layout) = expanded_layout(center, area, &metrics);
    apply_overlay_bounds(&app, bounds)?;
    let actual = (bounds.x + layout.ball_x, bounds.y + layout.ball_y);
    {
        let mut runtime = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        runtime.center = actual;
        runtime.expanded = true;
    }
    state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .set_runtime_ball(actual);
    Ok(layout)
}

#[tauri::command]
fn overlay_collapse(app: AppHandle, state: State<'_, AppState>) -> Result<OverlayLayout, String> {
    let center = state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .center;
    let dock_size = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get()
        .dock_size;
    let metrics = DockMetrics::from_size(dock_size);
    let area = work_area_for_point(&app, center.0, center.1);
    let clamped = clamp_collapsed(center, area, &metrics);
    let (bounds, layout) = collapsed_layout(clamped, area, &metrics);
    let actual = (bounds.x + layout.ball_x, bounds.y + layout.ball_y);
    apply_overlay_bounds(&app, bounds)?;
    {
        let mut runtime = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        runtime.center = actual;
        runtime.expanded = false;
    }
    state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .set_runtime_ball(actual);
    Ok(layout)
}

#[tauri::command]
fn overlay_move_ball(
    app: AppHandle,
    state: State<'_, AppState>,
    x: f64,
    y: f64,
) -> Result<OverlayBallResult, String> {
    if !x.is_finite() || !y.is_finite() {
        let center = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .center;
        return Ok(OverlayBallResult {
            x: center.0,
            y: center.1,
        });
    }
    {
        let runtime = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if runtime.expanded {
            return Ok(OverlayBallResult {
                x: runtime.center.0,
                y: runtime.center.1,
            });
        }
    }
    let dock_size = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get()
        .dock_size;
    let metrics = DockMetrics::from_size(dock_size);
    let area = work_area_for_point(&app, x, y);
    let clamped = clamp_collapsed((x, y), area, &metrics);
    let (bounds, layout) = collapsed_layout(clamped, area, &metrics);
    let actual = (bounds.x + layout.ball_x, bounds.y + layout.ball_y);
    apply_overlay_bounds(&app, bounds)?;
    {
        let mut runtime = state
            .overlay
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        runtime.center = actual;
    }
    state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .set_runtime_ball(actual);
    Ok(OverlayBallResult {
        x: actual.0,
        y: actual.1,
    })
}

#[tauri::command]
fn overlay_commit_ball(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let center = state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .center;
    let config = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .set_ball(center)?;
    rebuild_tray_menu(&app);
    let _ = app.emit(
        "evt:config-changed",
        ConfigChangedEvent {
            config,
            source: "ball".to_string(),
        },
    );
    Ok(())
}

#[tauri::command]
fn overlay_reset_position(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let dock_size = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get()
        .dock_size;
    let layout = reset_overlay_center(&app, dock_size)?;
    let center = state
        .overlay
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .center;
    let config = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .set_ball(center)?;
    rebuild_tray_menu(&app);
    let _ = app.emit(
        "evt:config-changed",
        ConfigChangedEvent {
            config,
            source: "ball".to_string(),
        },
    );
    let _ = app.emit("evt:overlay-ball-sync", layout);
    Ok(())
}

// `async` so the command runs off the main thread; creating and focusing a new
// WebView2 window from a synchronous command can deadlock the event loop.
#[tauri::command]
async fn overlay_open_settings(app: AppHandle) {
    open_settings(&app);
}

/* --------------------------------- setup --------------------------------- */

fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("overlay") {
                let _ = window.show();
            }
            open_settings(app);
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![
            config_get,
            config_save,
            config_reset,
            app_info,
            app_open_config_dir,
            dialog_pick_program,
            dialog_pick_directory,
            runner_run,
            logs_read,
            logs_clear,
            logs_open_folder,
            overlay_expand,
            overlay_collapse,
            overlay_move_ball,
            overlay_commit_ball,
            overlay_reset_position,
            overlay_open_settings
        ])
        .on_window_event(|window, event| {
            if window.label() == "overlay" {
                if let WindowEvent::Focused(false) = event {
                    let app = window.app_handle();
                    let state = app.state::<AppState>();
                    let expanded = state
                        .overlay
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner())
                        .expanded;
                    if expanded {
                        let auto_collapse = state
                            .store
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner())
                            .get()
                            .preferences
                            .auto_collapse;
                        if auto_collapse {
                            let _ = app.emit("evt:overlay-dismiss", ());
                        }
                    }
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();

            let data_dir = env::var_os("FLOATDOCK_DATA_DIR")
                .map(PathBuf::from)
                .or_else(|| app.path().app_config_dir().ok())
                .unwrap_or_else(|| home_dir().join(".floatdock-tauri"));
            let _ = fs::create_dir_all(&data_dir);
            let data_dir_string = data_dir.to_string_lossy().to_string();

            let workspace = env::var_os("FLOATDOCK_WORKSPACE")
                .map(PathBuf::from)
                .unwrap_or_else(|| home_dir().join("FloatDock"));
            let _ = fs::create_dir_all(&workspace);
            let workspace_string = workspace.to_string_lossy().to_string();

            let downloads = app
                .path()
                .download_dir()
                .unwrap_or_else(|_| fallback_downloads_dir());
            let downloads_string = downloads.to_string_lossy().to_string();

            let config_file = data_dir.join("config.json");
            let store = ConfigStore::load(config_file, workspace_string, downloads_string);
            let config = store.get();
            let metrics = DockMetrics::from_size(config.dock_size);

            let initial_center = match (config.ball.x, config.ball.y) {
                (Some(x), Some(y)) if x.is_finite() && y.is_finite() => {
                    let area = work_area_for_point(&handle, x, y);
                    clamp_collapsed((x, y), area, &metrics)
                }
                _ => default_ball_center(primary_work_area(&handle), &metrics),
            };
            let area = work_area_for_point(&handle, initial_center.0, initial_center.1);
            let (bounds, layout) = collapsed_layout(
                clamp_collapsed(initial_center, area, &metrics),
                area,
                &metrics,
            );
            let actual_center = (bounds.x + layout.ball_x, bounds.y + layout.ball_y);

            app.manage(AppState {
                store: Mutex::new(store),
                logs: Arc::new(LogService::new()),
                running: Mutex::new(HashMap::new()),
                overlay: Mutex::new(OverlayRuntime {
                    center: actual_center,
                    expanded: false,
                }),
                data_dir: data_dir_string,
            });

            let overlay = WebviewWindowBuilder::new(
                app,
                "overlay",
                WebviewUrl::App("overlay.html".into()),
            )
            // Empty title so Windows does not show a native title tooltip above the ball.
            .title("")
            .inner_size(metrics.collapsed_size, metrics.collapsed_size)
            .position(bounds.x, bounds.y)
            .transparent(true)
            .no_redirection_bitmap(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .focused(false)
            .visible(false)
            .initialization_script(include_str!("adapter.js"))
            .build()?;
            #[cfg(windows)]
            {
                style_overlay_window(&overlay)?;
                // SWP_NOACTIVATE shows the ball without stealing focus from the
                // user's current window (equivalent to Electron's showInactive).
                position_overlay_win32(&overlay, bounds, true)?;
            }
            #[cfg(not(windows))]
            {
                let _ = overlay.show();
            }

            create_tray(&handle)?;

            let initial_config = handle
                .state::<AppState>()
                .store
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .get();
            if initial_config.preferences.launch_at_login {
                apply_autostart(&handle, true);
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running FloatDock (Tauri)");
}

fn main() {
    // WebView2 inherits Chromium's background services and GPU process. This
    // app is a tiny local overlay, so default to software compositing (the GPU
    // process drops from ~19 MB to ~9 MB private working set and no longer
    // grows after opening settings) and switch off browser background work.
    // FLOATDOCK_HARDWARE_ACCELERATION=1 opts back into GPU compositing. Any
    // pre-existing WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS (used by tests for
    // remote debugging) is preserved.
    let mut webview_args = String::new();
    if env::var("FLOATDOCK_HARDWARE_ACCELERATION").ok().as_deref() != Some("1") {
        webview_args.push_str("--disable-gpu ");
    }
    webview_args.push_str(
        "--disable-background-networking --disable-component-update --disable-sync --no-first-run --disable-default-apps --disable-domain-reliability --metrics-recording-only ",
    );
    if let Ok(existing) = env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        if !existing.trim().is_empty() {
            webview_args.push_str(existing.trim());
            webview_args.push(' ');
        }
    }
    env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", webview_args.trim());

    run();
}
