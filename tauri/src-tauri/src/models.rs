use chrono::Local;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;
pub const DEFAULT_LOG_MAX_MB: f64 = 5.0;
pub const LOG_MIN_MB: f64 = 1.0;
pub const LOG_MAX_MB: f64 = 100.0;
pub const LOG_BACKUPS: usize = 3;
pub const LOG_VIEW_BYTES: u64 = 128 * 1024;
pub const MAX_BUTTONS: usize = 8;
pub const DEFAULT_DOCK_SIZE: f64 = 68.0;
pub const DOCK_SIZE_MIN: f64 = 40.0;
pub const DOCK_SIZE_MAX: f64 = 140.0;

pub fn default_dock_size() -> f64 {
    DEFAULT_DOCK_SIZE
}

pub fn normalize_dock_size(value: f64) -> f64 {
    if !value.is_finite() {
        return DEFAULT_DOCK_SIZE;
    }
    value.max(DOCK_SIZE_MIN).min(DOCK_SIZE_MAX).round()
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeId {
    Neu,
    Swiss,
    Brutal,
}

impl Default for ThemeId {
    fn default() -> Self {
        ThemeId::Neu
    }
}

impl ThemeId {
    pub fn display_name(self) -> &'static str {
        match self {
            ThemeId::Neu => "新拟态",
            ThemeId::Swiss => "瑞士极简",
            ThemeId::Brutal => "粗野主义",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LogoId {
    Orbit,
    Squircle,
}

impl Default for LogoId {
    fn default() -> Self {
        LogoId::Orbit
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BallShape {
    Circle,
    Rounded,
}

impl Default for BallShape {
    fn default() -> Self {
        BallShape::Circle
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WindowMode {
    Auto,
    Hidden,
    Visible,
}

impl Default for WindowMode {
    fn default() -> Self {
        WindowMode::Auto
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum IconConfig {
    Builtin { name: String },
    Letters { letters: String, style: i64 },
}

impl Default for IconConfig {
    fn default() -> Self {
        IconConfig::Builtin {
            name: "rocket".to_string(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ActionButton {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub icon: IconConfig,
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub cwd: String,
    #[serde(default)]
    pub log_dir: String,
    #[serde(default)]
    pub window_mode: WindowMode,
    #[serde(default = "default_true", rename = "logEnabled")]
    pub log_enabled: bool,
    #[serde(default = "default_log_max_mb", rename = "logMaxMB")]
    pub log_max_mb: f64,
}

fn default_true() -> bool {
    true
}

fn default_log_max_mb() -> f64 {
    DEFAULT_LOG_MAX_MB
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    pub launch_at_login: bool,
    pub auto_collapse: bool,
}

impl Default for Preferences {
    fn default() -> Self {
        Preferences {
            launch_at_login: false,
            auto_collapse: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Ball {
    pub x: Option<f64>,
    pub y: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DockConfig {
    pub version: u32,
    pub theme: ThemeId,
    #[serde(default)]
    pub logo: LogoId,
    #[serde(default)]
    pub ball_shape: BallShape,
    #[serde(default = "default_dock_size")]
    pub dock_size: f64,
    pub buttons: Vec<ActionButton>,
    pub ball: Ball,
    pub preferences: Preferences,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPayload {
    pub theme: ThemeId,
    #[serde(default)]
    pub logo: LogoId,
    #[serde(default)]
    pub ball_shape: BallShape,
    #[serde(default = "default_dock_size")]
    pub dock_size: f64,
    #[serde(default)]
    pub buttons: Vec<ActionButton>,
    #[serde(default)]
    pub preferences: Preferences,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub platform: String,
    pub default_cwd: String,
    pub config_dir: String,
    pub config_file: String,
    pub log_max_bytes: u64,
    pub log_backups: usize,
    pub max_buttons: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Corner {
    pub horizontal: String,
    pub vertical: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OverlayLayout {
    pub width: f64,
    pub height: f64,
    pub ball_x: f64,
    pub ball_y: f64,
    pub corner: Corner,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct OverlayBallResult {
    pub x: f64,
    pub y: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ConfigChangedEvent {
    pub config: DockConfig,
    pub source: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl RunResult {
    pub fn ok() -> Self {
        RunResult {
            ok: true,
            error: None,
        }
    }

    pub fn err(message: impl Into<String>) -> Self {
        RunResult {
            ok: false,
            error: Some(message.into()),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunEvent {
    #[serde(rename = "type")]
    pub event_type: String,
    pub button_id: String,
    pub run_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signal: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    pub at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunStateEvent {
    pub button_id: String,
    pub running: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LogFileInfo {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub updated_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LogReadResult {
    pub button_id: String,
    pub name: String,
    pub directory: String,
    pub file_name: String,
    pub path: String,
    pub exists: bool,
    pub content: String,
    pub truncated: bool,
    pub files: Vec<LogFileInfo>,
    pub active_size: u64,
    pub total_size: u64,
    pub max_bytes: u64,
    pub backups: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LogAppendEvent {
    pub button_id: String,
    pub path: String,
    pub text: String,
    pub at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LogClearResult {
    pub ok: bool,
    pub removed: u32,
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

pub fn timestamp_now() -> String {
    Local::now().format("%Y-%m-%d %H:%M:%S%.3f").to_string()
}

pub fn is_han_character(ch: char) -> bool {
    let code = ch as u32;
    (0x4e00..=0x9fff).contains(&code)
        || (0x3400..=0x4dbf).contains(&code)
        || (0xf900..=0xfaff).contains(&code)
}

pub fn normalize_glyph_text(raw: &str) -> String {
    let chars: Vec<char> = raw.chars().collect();
    let han: String = chars
        .iter()
        .copied()
        .filter(|ch| is_han_character(*ch))
        .take(2)
        .collect();
    if !han.is_empty() {
        return han;
    }
    chars
        .iter()
        .copied()
        .filter(|ch| ch.is_ascii_alphabetic())
        .take(4)
        .map(|ch| ch.to_ascii_uppercase())
        .collect()
}

pub fn is_valid_glyph_text(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if (1..=4).contains(&chars.len()) && chars.iter().all(|ch| ch.is_ascii_uppercase()) {
        return true;
    }
    (1..=2).contains(&chars.len()) && chars.iter().all(|ch| is_han_character(*ch))
}

pub fn hash_glyph_text(text: &str) -> i32 {
    let normalized = normalize_glyph_text(text);
    let bytes = normalized.as_bytes();
    if bytes.len() == 2 && bytes.iter().all(|byte| byte.is_ascii_uppercase()) {
        // Preserve the legacy two-letter hash so existing emblems keep their style.
        let a = bytes[0] as i32;
        let b = bytes[1] as i32;
        return (a - 65) * 26 + (b - 65) + a * 7 + b * 13;
    }
    let mut hash: u32 = 0x811c_9dc5;
    for ch in normalized.chars() {
        hash ^= ch as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash as i32
}

pub fn default_glyph_style(text: &str) -> i64 {
    if normalize_glyph_text(text).is_empty() {
        return 0;
    }
    (hash_glyph_text(text).unsigned_abs() % 6) as i64
}

pub fn log_limit_bytes(max_mb: f64) -> u64 {
    let value = if max_mb.is_finite() {
        max_mb
    } else {
        DEFAULT_LOG_MAX_MB
    };
    (value.max(LOG_MIN_MB).min(LOG_MAX_MB) * 1024.0 * 1024.0).round() as u64
}

pub fn is_absolute_path_like(value: &str) -> bool {
    let trimmed = value.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        return true;
    }
    trimmed.starts_with("\\\\") || trimmed.starts_with("//") || trimmed.starts_with('/')
}

pub fn validate_button(button: &ActionButton, all: &[ActionButton]) -> Vec<String> {
    let mut errors = Vec::new();
    let name = button.name.trim();
    if name.is_empty() {
        errors.push("请填写按钮名称".to_string());
    } else if all.iter().any(|other| {
        other.id != button.id && other.name.trim().to_lowercase() == name.to_lowercase()
    }) {
        errors.push("按钮名称不能与其他按钮重复，名称也决定日志文件名".to_string());
    }
    if button.program.trim().is_empty() {
        errors.push("请填写要执行的程序或命令".to_string());
    }
    if button.cwd.trim().is_empty() {
        errors.push("请填写工作目录".to_string());
    } else if !is_absolute_path_like(&button.cwd) {
        errors.push("工作目录需要填写完整路径，例如 C:\\Tools\\my-app".to_string());
    }
    if !button.log_dir.trim().is_empty() && !is_absolute_path_like(&button.log_dir) {
        errors.push("自定义日志目录需要填写完整路径，或留空以使用工作目录".to_string());
    }
    if let IconConfig::Letters { letters, .. } = &button.icon {
        if !is_valid_glyph_text(letters) {
            errors.push("文字图案需要输入 1–4 个英文字母，或 1–2 个中文字".to_string());
        }
    }
    if button.log_enabled
        && (!button.log_max_mb.is_finite()
            || button.log_max_mb < LOG_MIN_MB
            || button.log_max_mb > LOG_MAX_MB)
    {
        errors.push(format!(
            "日志文件大小上限需要在 {}–{} MB 之间",
            LOG_MIN_MB as i64, LOG_MAX_MB as i64
        ));
    }
    errors
}

/* ------------------------------ log paths ------------------------------- */

pub fn sanitize_log_base(name: &str) -> String {
    let mut result: String = name
        .trim()
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control())
        .collect();
    // Collapse whitespace runs into a single dash.
    let mut collapsed = String::new();
    let mut in_space = false;
    for ch in result.chars() {
        if ch.is_whitespace() {
            if !in_space {
                collapsed.push('-');
                in_space = true;
            }
        } else {
            collapsed.push(ch);
            in_space = false;
        }
    }
    result = collapsed
        .trim_matches(|c: char| c == '.' || c == '-' || c.is_whitespace())
        .to_string();
    if result.is_empty() {
        result = "button".to_string();
    }
    let upper = result.to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"];
    if reserved.contains(&upper.as_str()) {
        result = format!("log-{}", result);
    }
    if result.chars().count() > 48 {
        result = result.chars().take(48).collect::<String>();
        result = result.trim_end_matches(|c: char| c == '.' || c == '-' || c.is_whitespace()).to_string();
        if result.is_empty() {
            result = "button".to_string();
        }
    }
    result
}

#[derive(Clone, Debug)]
pub struct LogTarget {
    pub directory: String,
    pub file_name: String,
    pub path: PathBuf,
    pub display_path: String,
}

pub fn resolve_log_target(button: &ActionButton) -> LogTarget {
    let directory = if !button.log_dir.trim().is_empty() {
        button.log_dir.trim().to_string()
    } else {
        button.cwd.trim().to_string()
    };
    let file_name = format!("{}.log", sanitize_log_base(&button.name));
    let path = if directory.is_empty() {
        PathBuf::from(&file_name)
    } else {
        PathBuf::from(&directory).join(&file_name)
    };
    let display_path = path.to_string_lossy().to_string();
    LogTarget {
        directory,
        file_name,
        path,
        display_path,
    }
}

pub fn archive_paths(active: &Path) -> Vec<PathBuf> {
    (1..=LOG_BACKUPS)
        .map(|index| PathBuf::from(format!("{}.{}", active.to_string_lossy(), index)))
        .collect()
}

pub fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn fallback_downloads_dir() -> PathBuf {
    home_dir().join("Downloads")
}
