use std::{
    env, io,
    error::Error,
    fmt::Display,
    fs::{self, OpenOptions},
    io::Write,
    os::windows::ffi::OsStrExt,
    path::PathBuf,
    sync::atomic::{AtomicBool, AtomicU8, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use tauri::{async_runtime, Manager, WebviewWindow};
use windows::{
    core::{w, Owned, HRESULT, PCWSTR},
    Win32::{
        Foundation::{E_FAIL, ERROR_CANCELLED, ERROR_INVALID_PARAMETER, HWND, WAIT_OBJECT_0, WAIT_TIMEOUT},
        Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY},
        System::{
            Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE},
            Threading::{
                GetCurrentProcess, OpenProcess, OpenProcessToken, WaitForSingleObject,
                PROCESS_SYNCHRONIZE,
            },
        },
        UI::{
            Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW},
            WindowsAndMessaging::SW_SHOWNORMAL,
        },
    },
};

const RESTART_ARG: &str = "--game-mode-restart-from";
const NO_SCHEDULED_ATTEMPT: u8 = u8::MAX;
static RESTARTING: AtomicBool = AtomicBool::new(false);
static SCHEDULED_ATTEMPT: AtomicU8 = AtomicU8::new(NO_SCHEDULED_ATTEMPT);

pub fn is_elevated() -> bool {
    let mut token = Owned::default();
    let mut elevation = TOKEN_ELEVATION::default();
    let mut returned = 0;
    unsafe {
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut *token).is_ok()
            && GetTokenInformation(
                *token,
                TokenElevation,
                Some(std::ptr::from_mut(&mut elevation).cast()),
                size_of::<TOKEN_ELEVATION>() as u32,
                &mut returned,
            )
            .is_ok()
            && elevation.TokenIsElevated != 0
    }
}

pub fn prepare_startup() -> io::Result<()> {
    crate::windows_autostart::handle_cli_if_present();
    let elevated = is_elevated();
    let mut args = env::args_os().skip(1);
    let first = args.next();
    let restart = first.as_deref().is_some_and(|arg| arg == RESTART_ARG);
    let scheduled = first
        .as_deref()
        .is_some_and(|arg| arg == crate::windows_autostart::TASK_LAUNCH_ARG);
    log_startup(
        "prepare game mode",
        format_args!("elevated={elevated} scheduled={scheduled} restart={restart}"),
    );
    if scheduled {
        if !elevated {
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, "elevation required"));
        }
        let attempt = match args.next() {
            None => 0,
            Some(arg) => arg.to_str().and_then(|value| value.parse::<u8>().ok())
                .filter(|attempt| (1..=crate::windows_autostart::MAX_STARTUP_RETRIES).contains(attempt))
                .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid startup retry attempt"))?,
        };
        match crate::windows_autostart::begin_scheduled_attempt(attempt) {
            Ok(false) => std::process::exit(0),
            Ok(true) => {}
            Err(error) if attempt > 0 => return Err(io::Error::other(error)),
            Err(error) => log_startup("prepare scheduled game-mode attempt", error),
        }
        log_startup("scheduled game-mode startup", format_args!("attempt={attempt}"));
        SCHEDULED_ATTEMPT.store(attempt, Ordering::Relaxed);
    }
    if restart {
        let predecessor = args
            .next()
            .and_then(|arg| arg.to_str()?.parse::<u32>().ok())
            .filter(|pid| *pid != 0 && *pid != std::process::id())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid restart PID"))?;
        if !elevated {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "elevation required",
            ));
        }
        // Wait for the old instance to finish saving and release Tauri's single-instance lock.
        match unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, predecessor) } {
            Ok(process) => {
                let process = unsafe { Owned::new(process) };
                match unsafe { WaitForSingleObject(*process, 15_000) } {
                    WAIT_OBJECT_0 => {}
                    WAIT_TIMEOUT => {
                        return Err(io::Error::new(
                            io::ErrorKind::TimedOut,
                            "previous instance is still running",
                        ));
                    }
                    _ => return Err(io::Error::last_os_error()),
                }
            }
            Err(error) if error.code() == ERROR_INVALID_PARAMETER.to_hresult() => {}
            Err(error) => return Err(io::Error::other(error)),
        }
    }
    if elevated {
        if let Err(error) = crate::windows_autostart::sync_elevated_task_path_if_needed() {
            log_startup("game-mode autostart migration", error);
        }
        if env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            if let Some(dir) = local_data_dir() {
                // WebView2 processes at different integrity levels need separate browser profiles.
                env::set_var("WEBVIEW2_USER_DATA_FOLDER", dir.join("WebView2-Admin"));
            }
        }
    }
    Ok(())
}

const WINDOWS_APP_IDENTIFIER: &str = env!("WINDOWS_APP_IDENTIFIER");
const MAX_STARTUP_LOG_BYTES: u64 = 256 * 1024;

fn local_data_dir() -> Option<PathBuf> {
    env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join(WINDOWS_APP_IDENTIFIER))
}

pub fn log_startup(stage: &str, detail: impl Display) {
    if let Some(dir) = local_data_dir() {
        let elapsed = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
        let line = format!(
            "unix_ms={} pid={} {stage}: {detail}\n",
            elapsed.as_millis(),
            std::process::id(),
        );
        if fs::create_dir_all(&dir).is_ok() {
            let log_path = dir.join("startup.log");
            if fs::metadata(&log_path)
                .map(|meta| meta.len() >= MAX_STARTUP_LOG_BYTES)
                .unwrap_or(false)
            {
                let prev_path = dir.join("startup.prev.log");
                let _ = fs::remove_file(&prev_path);
                let _ = fs::rename(&log_path, &prev_path);
            }
            let _ = OpenOptions::new()
                .create(true)
                .append(true)
                .open(log_path)
                .and_then(|mut file| file.write_all(line.as_bytes()));
        }
    }
}

pub fn fail_startup(stage: &str, error: &(dyn Error + 'static)) -> ! {
    let code = startup_hresult(error).filter(|code| code.is_err()).unwrap_or(E_FAIL);
    log_startup(stage, format_args!("HRESULT=0x{:08X} {error}", code.0 as u32));
    request_startup_retry();
    eprintln!("{stage}: {error}");
    std::process::exit(code.0);
}

pub fn finish_startup() {
    SCHEDULED_ATTEMPT.store(NO_SCHEDULED_ATTEMPT, Ordering::Relaxed);
}

pub fn request_startup_retry() {
    let attempt = SCHEDULED_ATTEMPT.swap(NO_SCHEDULED_ATTEMPT, Ordering::Relaxed);
    if attempt < crate::windows_autostart::MAX_STARTUP_RETRIES {
        // RestartOnFailure covers starting the scheduler action, not a WebView failure
        // in a process that Windows successfully launched.
        if let Err(error) = crate::windows_autostart::schedule_startup_retry(attempt + 1) {
            log_startup("game-mode autostart retry registration", error);
        }
    }
}

fn startup_hresult(error: &(dyn Error + 'static)) -> Option<HRESULT> {
    if let Some(tauri::Error::Runtime(tauri_runtime::Error::CreateWebview(webview))) =
        error.downcast_ref::<tauri::Error>()
    {
        if let Some(wry::Error::WebView2Error(webview2_com::Error::WindowsError(error))) =
            webview.downcast_ref::<wry::Error>()
        {
            return Some(error.code());
        }
    }
    error.downcast_ref::<io::Error>()?.raw_os_error().map(|code| HRESULT::from_win32(code as u32))
}

#[tauri::command]
pub async fn restart_in_game_mode(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "settings" {
        return Err("请从桌宠设置开启游戏模式。".into());
    }
    if is_elevated() {
        return Err("游戏模式已开启。".into());
    }
    if RESTARTING.swap(true, Ordering::Relaxed) {
        return Err("YIERBUBU 正在重启。".into());
    }

    let app = window.app_handle().clone();
    let launched = async_runtime::spawn_blocking(move || {
        launch_elevated(window.hwnd().unwrap_or_default())
    })
    .await
    .map_err(|error| format!("无法重启 YIERBUBU：{error}"))
    .and_then(|result| result);
    if launched.is_ok() {
        app.exit(0);
    } else {
        RESTARTING.store(false, Ordering::Relaxed);
    }
    launched
}

fn launch_elevated(owner: HWND) -> Result<(), String> {
    let exe = env::current_exe().map_err(|error| format!("无法找到 YIERBUBU 程序：{error}"))?;
    let file: Vec<_> = exe.as_os_str().encode_wide().chain([0]).collect();
    let args: Vec<_> = format!("{RESTART_ARG} {}", std::process::id())
        .encode_utf16()
        .chain([0])
        .collect();
    let mut launch = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        hwnd: owner,
        lpVerb: w!("runas"),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(args.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    let result = unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE)
            .ok()
            .map_err(|error| format!("无法请求 Windows 管理员权限：{error}"))?;
        let result = ShellExecuteExW(&mut launch);
        CoUninitialize();
        result
    };
    result.map_err(|error| {
        if error.code() == ERROR_CANCELLED.to_hresult() {
            "已取消管理员授权。".into()
        } else {
            format!("无法以管理员身份重启 YIERBUBU：{error}")
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Foundation::ERROR_NOT_FOUND;

    #[test]
    fn preserves_webview_hresult_in_startup_diagnostics() {
        let code = ERROR_NOT_FOUND.to_hresult();
        let error = tauri::Error::from(tauri_runtime::Error::CreateWebview(Box::new(
            wry::Error::WebView2Error(webview2_com::Error::from(code)),
        )));
        assert_eq!(startup_hresult(&error), Some(code));
    }
}
