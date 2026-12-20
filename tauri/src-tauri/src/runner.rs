use crate::logger::{strip_ansi, StreamDecoder};
use crate::models::*;
use crate::program_info::{resolve_program_path, resolve_windows_hide, CREATE_NO_WINDOW};
use crate::AppState;
use std::env;
use std::fs;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

fn display_arg(arg: &str) -> String {
    if arg.is_empty() {
        "\"\"".to_string()
    } else if arg.chars().any(|ch| ch.is_whitespace() || ch == '"') {
        format!("{:?}", arg)
    } else {
        arg.to_string()
    }
}

fn format_command_for_log(program: &str, args: &[String]) -> String {
    let mut parts = vec![program.to_string()];
    parts.extend(args.iter().map(|arg| display_arg(arg)));
    parts.join(" ")
}

fn friendly_spawn_error(error: &std::io::Error, program: &str) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound => {
            format!("找不到程序「{}」，请检查程序路径或命令名称", program)
        }
        std::io::ErrorKind::PermissionDenied => format!("没有权限执行「{}」", program),
        _ => {
            if error.raw_os_error() == Some(193) {
                format!("无法直接执行「{}」，请确认它是可执行文件或脚本", program)
            } else {
                error.to_string()
            }
        }
    }
}

fn emit_error(app: &AppHandle, button_id: &str, run_id: &str, message: &str) {
    let _ = app.emit(
        "evt:run-event",
        RunEvent {
            event_type: "error".to_string(),
            button_id: button_id.to_string(),
            run_id: run_id.to_string(),
            pid: None,
            code: None,
            signal: None,
            message: Some(message.to_string()),
            at: now_ms(),
        },
    );
}

fn update_running(app: &AppHandle, button_id: &str, delta: i32) {
    let state = app.state::<AppState>();
    let next = {
        let mut map = state
            .running
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let current = *map.get(button_id).unwrap_or(&0) as i32;
        let next = (current + delta).max(0) as u32;
        if next == 0 {
            map.remove(button_id);
        } else {
            map.insert(button_id.to_string(), next);
        }
        next
    };
    let _ = app.emit(
        "evt:run-state",
        RunStateEvent {
            button_id: button_id.to_string(),
            running: next,
        },
    );
}

#[cfg(windows)]
fn quote_cmd_arg(arg: &str) -> String {
    if arg.is_empty() {
        "\"\"".to_string()
    } else if arg.chars().any(|ch| ch.is_whitespace() || ch == '"') {
        format!("\"{}\"", arg.replace('"', "\\\""))
    } else {
        arg.to_string()
    }
}

fn spawn_child(
    program: &str,
    args: &[String],
    cwd: &str,
    hide_window: bool,
) -> std::io::Result<Child> {
    let resolved = resolve_program_path(program, cwd);
    let extension = resolved
        .as_ref()
        .and_then(|path| path.extension())
        .map(|ext| ext.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let is_batch = matches!(extension.as_str(), "bat" | "cmd");

    let mut command: Command;
    if is_batch {
        #[cfg(windows)]
        {
            let script = resolved
                .clone()
                .unwrap_or_else(|| PathBuf::from(program));
            let comspec = env::var("ComSpec").unwrap_or_else(|_| "cmd.exe".to_string());
            let mut raw = format!("/d /s /c \"\"{}\"", script.display());
            for arg in args {
                raw.push(' ');
                raw.push_str(&quote_cmd_arg(arg));
            }
            raw.push('"');
            command = Command::new(comspec);
            command.raw_arg(&raw);
        }
        #[cfg(not(windows))]
        {
            command = Command::new(resolved.unwrap_or_else(|| PathBuf::from(program)));
            command.args(args);
        }
    } else {
        command = Command::new(resolved.unwrap_or_else(|| PathBuf::from(program)));
        command.args(args);
    }

    command.current_dir(cwd);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if env::var_os("PYTHONUTF8").is_none() {
        command.env("PYTHONUTF8", "1");
    }
    if env::var_os("PYTHONIOENCODING").is_none() {
        command.env("PYTHONIOENCODING", "utf-8");
    }
    #[cfg(windows)]
    if hide_window {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = hide_window;

    command.spawn()
}

fn spawn_reader<R: Read + Send + 'static>(
    app: AppHandle,
    mut reader: R,
    button: ActionButton,
    run_id: String,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let logs = app.state::<AppState>().logs.clone();
        let mut decoder = StreamDecoder::new();
        let mut buffer = [0u8; 8192];
        let write = |text: &str| {
            let cleaned = strip_ansi(text);
            if let Err(error) = logs.append(&app, &button, &cleaned) {
                emit_error(&app, &button.id, &run_id, &format!("日志写入失败：{}", error));
            }
        };
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(count) => {
                    for line in decoder.push(&buffer[..count]) {
                        write(&line);
                    }
                }
                Err(_) => break,
            }
        }
        for line in decoder.finish() {
            write(&line);
        }
    })
}

pub fn run_button(app: &AppHandle, button_id: &str) -> RunResult {
    let state = app.state::<AppState>();
    let config = state
        .store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get();
    let Some(found) = config.buttons.iter().find(|button| button.id == button_id).cloned() else {
        return RunResult::err("按钮不存在，可能已被删除");
    };
    let errors = validate_button(&found, &config.buttons);
    if let Some(first) = errors.first() {
        return RunResult::err(first.clone());
    }

    let mut snapshot = found;
    snapshot.program = snapshot.program.trim().to_string();
    snapshot.cwd = snapshot.cwd.trim().to_string();
    snapshot.log_dir = snapshot.log_dir.trim().to_string();
    snapshot.args = snapshot.args.into_iter().filter(|arg| !arg.is_empty()).collect();

    if let Err(error) = fs::create_dir_all(&snapshot.cwd) {
        return RunResult::err(format!("无法准备工作目录或日志目录：{}", error));
    }
    let target = resolve_log_target(&snapshot);
    if !snapshot.log_dir.is_empty() {
        if let Err(error) = fs::create_dir_all(&snapshot.log_dir) {
            return RunResult::err(format!("无法准备工作目录或日志目录：{}", error));
        }
    } else if !target.directory.is_empty() {
        if let Err(error) = fs::create_dir_all(&target.directory) {
            return RunResult::err(format!("无法准备工作目录或日志目录：{}", error));
        }
    }

    let run_id = uuid::Uuid::new_v4().to_string();
    let started = Instant::now();
    let hide_window = resolve_windows_hide(snapshot.window_mode, &snapshot.program, &snapshot.cwd);
    let mode_label = match snapshot.window_mode {
        WindowMode::Auto => "auto",
        WindowMode::Hidden => "hidden",
        WindowMode::Visible => "visible",
    };
    let header = format!(
        "[{}] [START] {}\n  command: {}\n  cwd:     {}\n  log:     {}\n  window:  {} (mode={})\n\n",
        timestamp_now(),
        snapshot.name.trim(),
        format_command_for_log(&snapshot.program, &snapshot.args),
        snapshot.cwd,
        target.display_path,
        if hide_window { "hidden" } else { "visible" },
        mode_label
    );

    // Write the header first so even an immediate spawn error has a complete trail.
    if let Err(error) = state.logs.append(app, &snapshot, &header) {
        let message = format!("无法写入日志文件：{}", error);
        emit_error(app, &snapshot.id, &run_id, &message);
        return RunResult::err(message);
    }

    let mut child = match spawn_child(&snapshot.program, &snapshot.args, &snapshot.cwd, hide_window) {
        Ok(child) => child,
        Err(error) => {
            let message = friendly_spawn_error(&error, &snapshot.program);
            let _ = state.logs.append(
                app,
                &snapshot,
                &format!("[{}] [ERROR] {}\n\n", timestamp_now(), message),
            );
            emit_error(app, &snapshot.id, &run_id, &message);
            return RunResult::err(message);
        }
    };

    let pid = child.id();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let stdout_thread = stdout.map(|reader| spawn_reader(app.clone(), reader, snapshot.clone(), run_id.clone()));
    let stderr_thread = stderr.map(|reader| spawn_reader(app.clone(), reader, snapshot.clone(), run_id.clone()));

    update_running(app, &snapshot.id, 1);
    let _ = app.emit(
        "evt:run-event",
        RunEvent {
            event_type: "started".to_string(),
            button_id: snapshot.id.clone(),
            run_id: run_id.clone(),
            pid: Some(pid),
            code: None,
            signal: None,
            message: None,
            at: now_ms(),
        },
    );

    let app_wait = app.clone();
    let snapshot_wait = snapshot.clone();
    let run_id_wait = run_id.clone();
    thread::spawn(move || {
        let status = child.wait();
        if let Some(handle) = stdout_thread {
            let _ = handle.join();
        }
        if let Some(handle) = stderr_thread {
            let _ = handle.join();
        }
        let duration = started.elapsed().as_secs_f64();
        let logs = app_wait.state::<AppState>().logs.clone();
        match status {
            Ok(exit) => {
                let code = exit.code();
                let footer = format!(
                    "[{}] [EXIT] code={} · 耗时 {:.2}s\n\n",
                    timestamp_now(),
                    code.map(|value| value.to_string()).unwrap_or_else(|| "null".to_string()),
                    duration
                );
                let _ = logs.append(&app_wait, &snapshot_wait, &footer);
                let _ = app_wait.emit(
                    "evt:run-event",
                    RunEvent {
                        event_type: "exited".to_string(),
                        button_id: snapshot_wait.id.clone(),
                        run_id: run_id_wait.clone(),
                        pid: Some(pid),
                        code,
                        signal: None,
                        message: None,
                        at: now_ms(),
                    },
                );
            }
            Err(error) => {
                let message = format!("等待进程失败：{}", error);
                let _ = logs.append(
                    &app_wait,
                    &snapshot_wait,
                    &format!("[{}] [ERROR] {}\n\n", timestamp_now(), message),
                );
                emit_error(&app_wait, &snapshot_wait.id, &run_id_wait, &message);
            }
        }
        update_running(&app_wait, &snapshot_wait.id, -1);
    });

    RunResult::ok()
}
