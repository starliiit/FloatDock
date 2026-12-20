use crate::models::*;
use encoding_rs::GB18030;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

/* ----------------------------- stream decoder ---------------------------- */

pub struct StreamDecoder {
    pending: Vec<u8>,
    prefer_gb: bool,
}

impl StreamDecoder {
    pub fn new() -> Self {
        StreamDecoder {
            pending: Vec::new(),
            prefer_gb: false,
        }
    }

    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        if chunk.is_empty() {
            return Vec::new();
        }
        self.pending.extend_from_slice(chunk);
        let mut out = Vec::new();
        let mut start = 0usize;
        let mut index = 0usize;
        while index < self.pending.len() {
            match self.pending[index] {
                b'\n' => {
                    let line = self.pending[start..=index].to_vec();
                    out.push(self.decode_line(&line));
                    index += 1;
                    start = index;
                }
                b'\r' => {
                    if index + 1 == self.pending.len() {
                        break; // possibly the first half of CRLF
                    }
                    let end = if self.pending[index + 1] == b'\n' {
                        index + 2
                    } else {
                        index + 1
                    };
                    let line = self.pending[start..end].to_vec();
                    out.push(self.decode_line(&line));
                    index = end;
                    start = index;
                }
                _ => index += 1,
            }
        }
        if start > 0 {
            self.pending.drain(..start);
        }

        // Never let a line without a terminator grow without bound.
        while self.pending.len() > 64 * 1024 {
            let mut split = 64 * 1024;
            let mut back = 0;
            while split > 0 && back < 3 && (self.pending[split - 1] & 0xc0) == 0x80 {
                split -= 1;
                back += 1;
            }
            if split > 0 && (self.pending[split - 1] & 0xc0) == 0xc0 {
                split -= 1;
            }
            let split = split.max(1);
            let prefix = self.pending[..split].to_vec();
            out.push(self.decode_line(&prefix));
            self.pending.drain(..split);
        }
        out
    }

    pub fn finish(&mut self) -> Vec<String> {
        if self.pending.is_empty() {
            return Vec::new();
        }
        let remaining = std::mem::take(&mut self.pending);
        vec![self.decode_line(&remaining)]
    }

    fn decode_line(&mut self, bytes: &[u8]) -> String {
        if bytes.iter().all(|byte| *byte < 0x80) {
            return String::from_utf8_lossy(bytes).into_owned();
        }
        if self.prefer_gb {
            if let Some(text) = GB18030.decode_without_bom_handling_and_without_replacement(bytes) {
                return text.into_owned();
            }
            return String::from_utf8_lossy(bytes).into_owned();
        }
        if let Ok(text) = std::str::from_utf8(bytes) {
            return text.to_string();
        }
        if let Some(text) = GB18030.decode_without_bom_handling_and_without_replacement(bytes) {
            self.prefer_gb = true;
            return text.into_owned();
        }
        String::from_utf8_lossy(bytes).into_owned()
    }
}

fn decode_buffer_smart(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_string();
    }
    GB18030.decode_without_bom_handling(bytes).0.into_owned()
}

/// Removes ANSI CSI / OSC escape sequences (colors, progress titles, …).
pub fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '\u{1b}' {
            out.push(ch);
            continue;
        }
        match chars.peek().copied() {
            Some('[') => {
                chars.next();
                while let Some(next) = chars.next() {
                    if ('@'..='~').contains(&next) {
                        break;
                    }
                }
            }
            Some(']') => {
                chars.next();
                while let Some(next) = chars.next() {
                    if next == '\u{7}' {
                        break;
                    }
                    if next == '\u{1b}' && chars.peek() == Some(&'\\') {
                        chars.next();
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/* ------------------------------ rolling log ------------------------------ */

fn archive_path(active: &Path, index: usize) -> PathBuf {
    PathBuf::from(format!("{}.{}", active.to_string_lossy(), index))
}

fn rotate(active: &Path, backups: usize) -> io::Result<()> {
    if backups == 0 {
        let _ = fs::remove_file(active);
        return Ok(());
    }
    let _ = fs::remove_file(archive_path(active, backups));
    for index in (1..backups).rev() {
        let from = archive_path(active, index);
        if from.exists() {
            let to = archive_path(active, index + 1);
            let _ = fs::remove_file(&to);
            fs::rename(&from, &to)?;
        }
    }
    if active.exists() {
        let first = archive_path(active, 1);
        let _ = fs::remove_file(&first);
        fs::rename(active, first)?;
    }
    Ok(())
}

/// Synchronous rolling writer: the active file and each backup never exceed max_bytes.
pub fn write_rolling(active: &Path, data: &[u8], max_bytes: u64, backups: usize) -> io::Result<()> {
    if data.is_empty() {
        return Ok(());
    }
    if let Some(parent) = active.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let mut size = fs::metadata(active).map(|meta| meta.len()).unwrap_or(0);
    let max_bytes = max_bytes.max(1);
    let mut offset = 0usize;
    while offset < data.len() {
        if size >= max_bytes {
            rotate(active, backups)?;
            size = 0;
        }
        let room = (max_bytes - size) as usize;
        let end = data.len().min(offset + room);
        let mut file = OpenOptions::new().create(true).append(true).open(active)?;
        file.write_all(&data[offset..end])?;
        file.flush()?;
        size += (end - offset) as u64;
        offset = end;
        if size >= max_bytes && offset < data.len() {
            rotate(active, backups)?;
            size = 0;
        }
    }
    Ok(())
}

pub struct LogService {
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    backups: usize,
}

impl Default for LogService {
    fn default() -> Self {
        LogService::new()
    }
}

impl LogService {
    pub fn new() -> Self {
        LogService {
            locks: Mutex::new(HashMap::new()),
            backups: LOG_BACKUPS,
        }
    }

    fn lock_for(&self, key: &str) -> Arc<Mutex<()>> {
        let mut locks = self.locks.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        locks
            .entry(key.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    pub fn append(&self, app: &AppHandle, button: &ActionButton, text: &str) -> Result<(), String> {
        if !button.log_enabled || text.is_empty() {
            return Ok(());
        }
        let target = resolve_log_target(button);
        let limit = log_limit_bytes(button.log_max_mb);
        let lock = self.lock_for(&target.display_path);
        {
            let _guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            write_rolling(&target.path, text.as_bytes(), limit, self.backups)
                .map_err(|error| error.to_string())?;
        }
        let _ = app.emit(
            "evt:log-append",
            LogAppendEvent {
                button_id: button.id.clone(),
                path: target.display_path,
                text: text.to_string(),
                at: now_ms(),
            },
        );
        Ok(())
    }

    pub fn read(&self, button: &ActionButton) -> Result<LogReadResult, String> {
        let target = resolve_log_target(button);
        let active_path = target.path.clone();
        let lock = self.lock_for(&target.display_path);
        let _guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());

        let mut candidates = vec![active_path.clone()];
        candidates.extend(archive_paths(&active_path));
        let mut files: Vec<LogFileInfo> = Vec::new();
        for candidate in &candidates {
            if let Ok(meta) = fs::metadata(candidate) {
                if meta.is_file() {
                    let updated_at = meta
                        .modified()
                        .ok()
                        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|duration| duration.as_millis() as u64)
                        .unwrap_or(0);
                    files.push(LogFileInfo {
                        path: candidate.to_string_lossy().to_string(),
                        name: candidate
                            .file_name()
                            .map(|name| name.to_string_lossy().to_string())
                            .unwrap_or_default(),
                        size: meta.len(),
                        updated_at,
                    });
                }
            }
        }

        let mut content = String::new();
        let mut truncated = false;
        let active_size = files
            .iter()
            .find(|file| file.path == active_path.to_string_lossy())
            .map(|file| file.size)
            .unwrap_or(0);
        if files.iter().any(|file| file.path == active_path.to_string_lossy()) {
            let mut file = File::open(&active_path).map_err(|error| error.to_string())?;
            let file_size = file.metadata().map(|meta| meta.len()).unwrap_or(0);
            let start = file_size.saturating_sub(LOG_VIEW_BYTES);
            if start > 0 {
                truncated = true;
                file.seek(SeekFrom::Start(start)).map_err(|error| error.to_string())?;
            }
            let mut buffer = Vec::new();
            file.read_to_end(&mut buffer).map_err(|error| error.to_string())?;
            let slice: &[u8] = if start > 0 {
                match buffer.iter().position(|byte| *byte == b'\n') {
                    Some(index) if index + 1 < buffer.len() => &buffer[index + 1..],
                    _ => &[],
                }
            } else {
                &buffer
            };
            content = decode_buffer_smart(slice);
        }

        Ok(LogReadResult {
            button_id: button.id.clone(),
            name: button.name.clone(),
            directory: target.directory.clone(),
            file_name: target.file_name.clone(),
            path: target.display_path.clone(),
            exists: !files.is_empty(),
            content,
            truncated,
            files: files.clone(),
            active_size,
            total_size: files.iter().map(|file| file.size).sum(),
            max_bytes: log_limit_bytes(button.log_max_mb),
            backups: self.backups,
        })
    }

    pub fn clear(&self, button: &ActionButton) -> Result<LogClearResult, String> {
        let target = resolve_log_target(button);
        let lock = self.lock_for(&target.display_path);
        let _guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut paths = vec![target.path.clone()];
        paths.extend(archive_paths(&target.path));
        let mut removed = 0u32;
        for path in paths {
            if fs::metadata(&path).map(|meta| meta.is_file()).unwrap_or(false) {
                fs::remove_file(&path).map_err(|error| error.to_string())?;
                removed += 1;
            }
        }
        Ok(LogClearResult { ok: true, removed })
    }
}
