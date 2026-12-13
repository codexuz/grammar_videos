//! Native side of LessonBoard.
//!
//! Recordings are streamed to disk chunk by chunk while recording (`file_write` receives raw
//! bytes, not JSON), so memory stays flat during long lessons and a crash keeps everything
//! recorded up to the last second.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request};
use tauri::State;

#[derive(Default)]
struct OpenFiles {
    next: AtomicU32,
    files: Mutex<HashMap<u32, File>>,
}

impl OpenFiles {
    fn insert(&self, file: File) -> u32 {
        let id = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        self.files.lock().unwrap().insert(id, file);
        id
    }
}

fn recordings_dir_default() -> PathBuf {
    dirs::video_dir()
        .or_else(dirs::document_dir)
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("LessonBoard")
}

/// Keep a file name to a single safe path component.
fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() { "recording.webm".into() } else { trimmed }
}

/// Pick `name`, or `name (2)`, `name (3)`… so an existing recording is never overwritten.
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) => (&name[..i], &name[i..]),
        None => (name, ""),
    };
    (2..10_000)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .unwrap_or(candidate)
}

#[tauri::command]
fn default_recordings_dir() -> String {
    recordings_dir_default().to_string_lossy().into_owned()
}

/// Open (create) a file chosen by the user in a save dialog.
#[tauri::command]
fn file_open(state: State<'_, OpenFiles>, path: String, append: bool) -> Result<u32, String> {
    let file = OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(&path)
        .map_err(|e| e.to_string())?;
    Ok(state.insert(file))
}

/// Create a new recording file in the recordings folder (default: Videos/LessonBoard).
#[tauri::command]
fn rec_open(state: State<'_, OpenFiles>, dir: Option<String>, name: String) -> Result<(u32, String), String> {
    let dir = dir.filter(|d| !d.trim().is_empty()).map(PathBuf::from).unwrap_or_else(recordings_dir_default);
    fs::create_dir_all(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let path = unique_path(&dir, &safe_name(&name));
    let file = File::create(&path).map_err(|e| e.to_string())?;
    Ok((state.insert(file), path.to_string_lossy().into_owned()))
}

/// Append raw bytes. The body is the binary chunk; the file id travels in a header.
#[tauri::command]
fn file_write(state: State<'_, OpenFiles>, request: Request<'_>) -> Result<(), String> {
    let id: u32 = request
        .headers()
        .get("x-file-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("missing x-file-id header")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let mut files = state.files.lock().unwrap();
    let file = files.get_mut(&id).ok_or("file is not open")?;
    file.write_all(bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn file_close(state: State<'_, OpenFiles>, id: u32) -> Result<(), String> {
    if let Some(mut file) = state.files.lock().unwrap().remove(&id) {
        file.flush().map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Show a file selected in Explorer / Finder / the file manager.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    #[cfg(target_os = "windows")]
    {
        let arg = if p.is_dir() { path.clone() } else { format!("/select,{}", path) };
        std::process::Command::new("explorer").arg(arg).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg("-R").arg(&p).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if p.is_dir() { p.clone() } else { p.parent().map(Path::to_path_buf).unwrap_or(p.clone()) };
        std::process::Command::new("xdg-open").arg(dir).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Open a file or folder with its default app.
#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if p.is_dir() {
        let _ = fs::create_dir_all(&p);
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer").arg(&p).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(&p).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(&p).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(OpenFiles::default())
        .invoke_handler(tauri::generate_handler![
            default_recordings_dir,
            file_open,
            rec_open,
            file_write,
            file_close,
            reveal_path,
            open_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running LessonBoard");
}
