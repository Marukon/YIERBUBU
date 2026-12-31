//! Platform media playback monitoring for headphone sway animations.
use tauri::{Manager, State, WebviewWindow};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(windows)]
mod windows;

#[cfg(target_os = "linux")]
pub use self::linux::{supported, MusicMonitor};
#[cfg(target_os = "macos")]
pub use self::macos::{supported, MusicMonitor};
#[cfg(windows)]
pub use self::windows::{supported, MusicMonitor};

#[tauri::command]
pub fn set_music_monitor(
    window: WebviewWindow,
    state: State<'_, MusicMonitor>,
    enabled: bool,
    generation: u32,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只有桌宠主窗口可以切换音乐检测".into());
    }
    state.set_enabled(window.app_handle().clone(), enabled, generation)
}
