use crate::models::WindowMode;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PeSubsystem {
    Gui,
    Console,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgramKind {
    Gui,
    Console,
    Unknown,
}

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn is_file(path: &Path) -> bool {
    path.is_file()
}

fn path_extensions() -> Vec<String> {
    let raw = std::env::var("PATHEXT")
        .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC".to_string());
    raw.split(';')
        .map(|entry| entry.trim().to_ascii_lowercase())
        .filter(|entry| !entry.is_empty())
        .collect()
}

fn with_extensions(base: &Path) -> Option<PathBuf> {
    if is_file(base) {
        return Some(base.to_path_buf());
    }
    if base.extension().is_none() {
        for extension in path_extensions() {
            let mut candidate = base.as_os_str().to_os_string();
            candidate.push(&extension);
            let candidate = PathBuf::from(candidate);
            if is_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

/// Resolves a program similarly to Windows CreateProcess / cross-spawn.
pub fn resolve_program_path(program: &str, cwd: &str) -> Option<PathBuf> {
    let name = program.trim();
    if name.is_empty() {
        return None;
    }
    let has_directory = name.contains('\\')
        || name.contains('/')
        || (name.len() >= 2 && name.as_bytes()[1] == b':');
    if has_directory {
        let base = Path::new(name);
        let base = if base.is_absolute() {
            base.to_path_buf()
        } else {
            Path::new(cwd).join(base)
        };
        return with_extensions(&base);
    }

    // Bare name: ask where.exe first (honours cwd, PATH, App Paths).
    #[cfg(windows)]
    {
        let mut command = std::process::Command::new("where.exe");
        command.arg(name).creation_flags(CREATE_NO_WINDOW);
        if let Ok(output) = command.output() {
            if output.status.success() {
                if let Ok(text) = String::from_utf8(output.stdout) {
                    if let Some(first) = text
                        .trim_start_matches('\u{feff}')
                        .lines()
                        .map(|line| line.trim())
                        .find(|line| !line.is_empty())
                    {
                        let candidate = PathBuf::from(first);
                        if is_file(&candidate) {
                            return Some(candidate);
                        }
                    }
                }
            }
        }
    }

    // Manual fallback: System32, Windows, PATH and cwd with PATHEXT.
    let mut directories: Vec<PathBuf> = Vec::new();
    if let Ok(system_root) = std::env::var("SystemRoot") {
        directories.push(Path::new(&system_root).join("System32"));
        directories.push(PathBuf::from(&system_root));
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for entry in path_var.split(';') {
            let cleaned = entry.trim().trim_matches('"');
            if !cleaned.is_empty() {
                directories.push(PathBuf::from(cleaned));
            }
        }
    }
    directories.push(PathBuf::from(cwd));

    let mut seen = std::collections::HashSet::new();
    for directory in directories {
        let key = directory.to_string_lossy().to_lowercase();
        if !seen.insert(key) {
            continue;
        }
        if let Some(found) = with_extensions(&directory.join(name)) {
            return Some(found);
        }
    }
    None
}

/// Reads the PE optional-header Subsystem: 2 = GUI, 3 = console.
pub fn read_pe_subsystem(file_path: &Path) -> Option<PeSubsystem> {
    let mut file = File::open(file_path).ok()?;
    let mut dos = [0u8; 64];
    file.read_exact(&mut dos).ok()?;
    if dos[0] != b'M' || dos[1] != b'Z' {
        return None;
    }
    let pe_offset = u32::from_le_bytes([dos[0x3c], dos[0x3d], dos[0x3e], dos[0x3f]]) as u64;
    if !(64..=0x2000_0000).contains(&pe_offset) {
        return None;
    }
    file.seek(SeekFrom::Start(pe_offset)).ok()?;
    let mut signature = [0u8; 4];
    file.read_exact(&mut signature).ok()?;
    if &signature != b"PE\0\0" {
        return None;
    }
    // Optional header starts after the 4-byte signature + 20-byte COFF header.
    // Subsystem is at offset 68 in both PE32 and PE32+ headers.
    file.seek(SeekFrom::Current(20)).ok()?;
    let mut optional = [0u8; 70];
    file.read_exact(&mut optional).ok()?;
    let magic = u16::from_le_bytes([optional[0], optional[1]]);
    if magic != 0x10b && magic != 0x20b {
        return None;
    }
    let subsystem = u16::from_le_bytes([optional[68], optional[69]]);
    match subsystem {
        2 => Some(PeSubsystem::Gui),
        3 => Some(PeSubsystem::Console),
        _ => Some(PeSubsystem::Other),
    }
}

pub fn detect_program_kind(program: &str, cwd: &str) -> ProgramKind {
    let Some(resolved) = resolve_program_path(program, cwd) else {
        return ProgramKind::Unknown;
    };
    let extension = resolved
        .extension()
        .map(|ext| format!(".{}", ext.to_string_lossy().to_ascii_lowercase()))
        .unwrap_or_default();
    if matches!(extension.as_str(), ".exe" | ".com" | ".scr") {
        return match read_pe_subsystem(&resolved) {
            Some(PeSubsystem::Console) => ProgramKind::Console,
            Some(PeSubsystem::Gui) => ProgramKind::Gui,
            // Store-app execution aliases and unknown subsystems are treated as GUI so
            // a real window is never silently hidden.
            _ => ProgramKind::Gui,
        };
    }
    // .bat, .cmd, .ps1, extensionless scripts, etc. run through a console host.
    ProgramKind::Console
}

pub fn should_hide_window(mode: WindowMode, kind: ProgramKind) -> bool {
    match mode {
        WindowMode::Hidden => true,
        WindowMode::Visible => false,
        WindowMode::Auto => kind != ProgramKind::Gui,
    }
}

pub fn resolve_windows_hide(mode: WindowMode, program: &str, cwd: &str) -> bool {
    if !cfg!(windows) {
        return false;
    }
    match mode {
        WindowMode::Hidden => true,
        WindowMode::Visible => false,
        WindowMode::Auto => should_hide_window(WindowMode::Auto, detect_program_kind(program, cwd)),
    }
}
