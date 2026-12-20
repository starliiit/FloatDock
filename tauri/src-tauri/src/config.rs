use crate::models::*;
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;
use uuid::Uuid;

pub struct ConfigStore {
    file_path: PathBuf,
    config: DockConfig,
    workspace_dir: String,
    downloads_dir: String,
}

fn truncate_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

fn make_button(
    name: &str,
    icon: IconConfig,
    program: &str,
    args: &[&str],
    cwd: &str,
) -> ActionButton {
    ActionButton {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        icon,
        program: program.to_string(),
        args: args.iter().map(|arg| arg.to_string()).collect(),
        cwd: cwd.to_string(),
        log_dir: String::new(),
        window_mode: WindowMode::Auto,
        log_enabled: true,
        log_max_mb: DEFAULT_LOG_MAX_MB,
    }
}

pub fn create_default_config(workspace_dir: &str, downloads_dir: &str) -> DockConfig {
    let mut config = DockConfig {
        version: 1,
        theme: ThemeId::Neu,
        logo: LogoId::Orbit,
        ball_shape: BallShape::Circle,
        dock_size: DEFAULT_DOCK_SIZE,
        buttons: Vec::new(),
        ball: Ball::default(),
        preferences: Preferences::default(),
    };

    if cfg!(target_os = "windows") {
        let ps_command = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Write-Output 'FloatDock 系统信息'; Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version | Format-List; Write-Output ('记录时间: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))";
        config.buttons = vec![
            make_button(
                "系统信息",
                IconConfig::Letters {
                    letters: "SI".to_string(),
                    style: default_glyph_style("SI"),
                },
                "powershell.exe",
                &["-NoProfile", "-NonInteractive", "-Command", ps_command],
                workspace_dir,
            ),
            make_button(
                "记事本",
                IconConfig::Builtin { name: "note".to_string() },
                "notepad.exe",
                &[],
                workspace_dir,
            ),
            make_button(
                "文件",
                IconConfig::Builtin { name: "folder".to_string() },
                "explorer.exe",
                &[workspace_dir],
                workspace_dir,
            ),
            make_button(
                "下载",
                IconConfig::Builtin { name: "download".to_string() },
                "explorer.exe",
                &[downloads_dir],
                workspace_dir,
            ),
        ];
    } else {
        config.buttons = vec![
            make_button(
                "系统信息",
                IconConfig::Letters {
                    letters: "SI".to_string(),
                    style: default_glyph_style("SI"),
                },
                "/usr/bin/uname",
                &["-a"],
                workspace_dir,
            ),
            make_button(
                "文件",
                IconConfig::Builtin { name: "folder".to_string() },
                "/usr/bin/xdg-open",
                &[workspace_dir],
                workspace_dir,
            ),
        ];
    }
    config
}

fn normalize_icon(raw: Option<&Value>) -> IconConfig {
    let Some(value) = raw else {
        return IconConfig::default();
    };
    let kind = value.get("type").and_then(Value::as_str);
    match kind {
        Some("builtin") => {
            let name = value
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("rocket")
                .to_string();
            IconConfig::Builtin { name }
        }
        Some("letters") => {
            let letters = normalize_glyph_text(value.get("letters").and_then(Value::as_str).unwrap_or(""));
            let style = value
                .get("style")
                .and_then(Value::as_f64)
                .map(|style| style.trunc() as i64)
                .unwrap_or_else(|| default_glyph_style(&letters));
            IconConfig::Letters {
                letters,
                // 0–5 are the curated built-ins; any value >= 6 is a procedural style.
                style: style.max(0),
            }
        }
        _ => IconConfig::default(),
    }
}

fn parse_window_mode(raw: Option<&Value>) -> WindowMode {
    match raw.and_then(Value::as_str) {
        Some("hidden") => WindowMode::Hidden,
        Some("visible") => WindowMode::Visible,
        _ => WindowMode::Auto,
    }
}

fn normalize_button(value: &Value, seen_ids: &mut HashSet<String>) -> Option<ActionButton> {
    let object = value.as_object()?;
    let mut id = object
        .get("id")
        .and_then(Value::as_str)
        .map(|id| truncate_chars(id.trim(), 80))
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    if seen_ids.contains(&id) {
        id = Uuid::new_v4().to_string();
    }
    seen_ids.insert(id.clone());

    let name = object
        .get("name")
        .and_then(Value::as_str)
        .map(|name| truncate_chars(name, 60))
        .unwrap_or_else(|| "未命名按钮".to_string());
    let program = object
        .get("program")
        .and_then(Value::as_str)
        .map(|value| truncate_chars(value, 2048))
        .unwrap_or_default();
    let cwd = object
        .get("cwd")
        .and_then(Value::as_str)
        .map(|value| truncate_chars(value, 2048))
        .unwrap_or_default();
    let log_dir = object
        .get("logDir")
        .and_then(Value::as_str)
        .map(|value| truncate_chars(value, 2048))
        .unwrap_or_default();
    let args = object
        .get("args")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .take(64)
                .map(|item| match item {
                    Value::String(text) => text.clone(),
                    other => other.to_string(),
                })
                .collect()
        })
        .unwrap_or_default();

    let log_max_mb = object
        .get("logMaxMB")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
        .map(|value| value.max(LOG_MIN_MB).min(LOG_MAX_MB))
        .unwrap_or(DEFAULT_LOG_MAX_MB);

    Some(ActionButton {
        id,
        name,
        icon: normalize_icon(object.get("icon")),
        program,
        args,
        cwd,
        log_dir,
        window_mode: parse_window_mode(object.get("windowMode")),
        log_enabled: object
            .get("logEnabled")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        log_max_mb,
    })
}

fn normalize_config(raw: &Value, fallback: DockConfig) -> DockConfig {
    let Some(object) = raw.as_object() else {
        return fallback;
    };
    let theme = object
        .get("theme")
        .cloned()
        .and_then(|value| serde_json::from_value::<ThemeId>(value).ok())
        .unwrap_or(fallback.theme);
    let logo = object
        .get("logo")
        .cloned()
        .and_then(|value| serde_json::from_value::<LogoId>(value).ok())
        .unwrap_or(fallback.logo);
    let ball_shape = object
        .get("ballShape")
        .cloned()
        .and_then(|value| serde_json::from_value::<BallShape>(value).ok())
        .unwrap_or(fallback.ball_shape);
    let dock_size = object
        .get("dockSize")
        .and_then(Value::as_f64)
        .map(normalize_dock_size)
        .unwrap_or(fallback.dock_size);

    let buttons = match object.get("buttons").and_then(Value::as_array) {
        Some(items) => {
            let mut seen = HashSet::new();
            items
                .iter()
                .filter_map(|item| normalize_button(item, &mut seen))
                .take(MAX_BUTTONS)
                .collect()
        }
        None => fallback.buttons,
    };

    let ball = match object.get("ball").and_then(Value::as_object) {
        Some(ball) => {
            let read = |key: &str| {
                ball.get(key)
                    .and_then(Value::as_f64)
                    .filter(|value| value.is_finite())
            };
            Ball {
                x: read("x"),
                y: read("y"),
            }
        }
        None => fallback.ball,
    };

    let preferences = match object.get("preferences").and_then(Value::as_object) {
        Some(prefs) => Preferences {
            launch_at_login: prefs
                .get("launchAtLogin")
                .and_then(Value::as_bool)
                .unwrap_or(fallback.preferences.launch_at_login),
            auto_collapse: prefs
                .get("autoCollapse")
                .and_then(Value::as_bool)
                .unwrap_or(fallback.preferences.auto_collapse),
        },
        None => fallback.preferences,
    };

    DockConfig {
        version: 1,
        theme,
        logo,
        ball_shape,
        dock_size,
        buttons,
        ball,
        preferences,
    }
}

impl ConfigStore {
    pub fn load(file_path: PathBuf, workspace_dir: String, downloads_dir: String) -> Self {
        let fallback = create_default_config(&workspace_dir, &downloads_dir);
        let config = if file_path.exists() {
            match fs::read_to_string(&file_path) {
                Ok(text) => match serde_json::from_str::<Value>(&text) {
                    Ok(value) => normalize_config(&value, fallback.clone()),
                    Err(_) => {
                        // Keep a copy of a corrupted config for inspection.
                        let backup = file_path.with_extension(format!(
                            "json.corrupt-{}",
                            now_ms()
                        ));
                        let _ = fs::copy(&file_path, backup);
                        fallback
                    }
                },
                Err(_) => fallback,
            }
        } else {
            fallback
        };

        ConfigStore {
            file_path,
            config,
            workspace_dir,
            downloads_dir,
        }
    }

    pub fn file_path(&self) -> &Path {
        &self.file_path
    }

    pub fn workspace_dir(&self) -> &str {
        &self.workspace_dir
    }

    #[allow(dead_code)]
    pub fn downloads_dir(&self) -> &str {
        &self.downloads_dir
    }

    pub fn get(&self) -> DockConfig {
        self.config.clone()
    }

    pub fn get_button(&self, button_id: &str) -> Option<ActionButton> {
        self.config.buttons.iter().find(|button| button.id == button_id).cloned()
    }

    pub fn save_from_settings(&mut self, payload: &SettingsPayload) -> Result<DockConfig, String> {
        let mut value = serde_json::to_value(payload).map_err(|error| error.to_string())?;
        if let Some(object) = value.as_object_mut() {
            object.insert(
                "ball".to_string(),
                serde_json::to_value(&self.config.ball).unwrap_or(Value::Null),
            );
        }
        let normalized = normalize_config(&value, self.config.clone());
        let mut next = normalized;
        next.ball = self.config.ball.clone();
        self.config = next;
        self.persist()?;
        Ok(self.get())
    }

    pub fn set_ball(&mut self, center: (f64, f64)) -> Result<DockConfig, String> {
        self.config.ball = Ball {
            x: Some(center.0),
            y: Some(center.1),
        };
        self.persist()?;
        Ok(self.get())
    }

    pub fn reset(&mut self, ball: Option<(f64, f64)>) -> Result<DockConfig, String> {
        let mut next = create_default_config(&self.workspace_dir, &self.downloads_dir);
        if let Some((x, y)) = ball {
            next.ball = Ball {
                x: Some(x),
                y: Some(y),
            };
        }
        self.config = next;
        self.persist()?;
        Ok(self.get())
    }

    pub fn set_runtime_ball(&mut self, center: (f64, f64)) {
        self.config.ball = Ball {
            x: Some(center.0),
            y: Some(center.1),
        };
    }

    fn persist(&self) -> Result<(), String> {
        let snapshot = serde_json::to_string_pretty(&self.config).map_err(|error| error.to_string())?;
        if let Some(parent) = self.file_path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let mut temp = self.file_path.as_os_str().to_os_string();
        temp.push(".tmp");
        let temp = PathBuf::from(temp);
        fs::write(&temp, snapshot.as_bytes()).map_err(|error| error.to_string())?;

        let mut last_error = String::new();
        for attempt in 0..5u64 {
            match fs::rename(&temp, &self.file_path) {
                Ok(()) => return Ok(()),
                Err(error) => {
                    last_error = error.to_string();
                    let retriable = matches!(
                        error.kind(),
                        std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::Other
                    );
                    if !retriable {
                        break;
                    }
                    thread::sleep(Duration::from_millis(15 * (attempt + 1)));
                }
            }
        }

        // Fallback to an in-place write if the atomic rename was blocked.
        if fs::write(&self.file_path, snapshot.as_bytes()).is_err() {
            return Err(last_error);
        }
        let _ = fs::remove_file(&temp);
        Ok(())
    }
}
