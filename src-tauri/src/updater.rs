use std::{
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{
    async_runtime, AppHandle, Emitter, Manager, State, Url, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::desktop::{self, Desktop, UpdateMode};

fn lock_unpoisoned<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

pub const GITCODE_MANIFEST_URL: &str =
    "https://raw.gitcode.com/RedIce007/YIERBUBU/raw/main/updater/latest-gitcode.json";
pub const GITHUB_MANIFEST_URL: &str =
    "https://github.com/RedIce007/YIERBUBU/releases/latest/download/latest.json";

const CHECK_TIMEOUT: Duration = Duration::from_secs(10);
const AUTO_CHECK_DELAY: Duration = Duration::from_secs(3);
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(60);
const CHECK_FAILED_MESSAGE: &str = "检查更新失败，请检查网络后重试";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum UpdateSource {
    GitCode,
    GitHub,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdatePhase {
    Available,
    Downloading,
    Installing,
    Error,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePromptState {
    pub current_version: String,
    pub version: String,
    pub notes: String,
    pub allow_ignore_version: bool,
    pub phase: UpdatePhase,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ManualCheckResult {
    UpToDate,
    Available { version: String },
    Failed { message: String },
}

struct PendingUpdate {
    update: Update,
    source: UpdateSource,
    prompt: UpdatePromptState,
}

#[derive(Default)]
pub struct UpdaterManager {
    pending: Mutex<Option<PendingUpdate>>,
    window_lock: Mutex<()>,
    check_lock: tokio::sync::Mutex<()>,
}

impl UpdaterManager {
    fn prompt_snapshot(&self) -> Option<UpdatePromptState> {
        lock_unpoisoned(&self.pending)
            .as_ref()
            .map(|entry| entry.prompt.clone())
    }

    fn is_busy(&self) -> bool {
        lock_unpoisoned(&self.pending).as_ref().is_some_and(|entry| {
            matches!(
                entry.prompt.phase,
                UpdatePhase::Downloading | UpdatePhase::Installing
            )
        })
    }
}

pub fn normalize_version(version: &str) -> &str {
    let trimmed = version.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
}

fn should_skip_auto_update(target_version: &str, ignored_version: Option<&str>) -> bool {
    ignored_version.is_some_and(|ignored| {
        normalize_version(ignored).eq_ignore_ascii_case(normalize_version(target_version))
    })
}

fn build_endpoint_updater(
    app: &AppHandle,
    endpoint: &str,
) -> Result<tauri_plugin_updater::Updater, String> {
    let url = Url::parse(endpoint).map_err(|error| format!("invalid update URL: {error}"))?;
    let mut builder = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| error.to_string())?
        .timeout(CHECK_TIMEOUT);

    #[cfg(windows)]
    {
        let app_handle = app.clone();
        builder = builder.on_before_exit(move || {
            desktop::prepare_for_update_exit(&app_handle);
            app_handle.cleanup_before_exit();
        });
    }

    builder.build().map_err(|error| error.to_string())
}

async fn check_single_source(
    app: &AppHandle,
    source: UpdateSource,
    endpoint: &str,
) -> Result<Option<Update>, String> {
    let updater = build_endpoint_updater(app, endpoint)?;
    match tokio::time::timeout(CHECK_TIMEOUT, updater.check()).await {
        Ok(Ok(update)) => Ok(update),
        Ok(Err(error)) => Err(format!("{source:?} update check failed: {error}")),
        Err(_) => Err(format!("{source:?} update check timed out")),
    }
}

async fn check_with_fallback(app: &AppHandle) -> Result<Option<(UpdateSource, Update)>, String> {
    match check_single_source(app, UpdateSource::GitCode, GITCODE_MANIFEST_URL).await {
        Ok(Some(update)) => Ok(Some((UpdateSource::GitCode, update))),
        Ok(None) => Ok(None),
        Err(gitcode_error) => {
            eprintln!("{gitcode_error}; falling back to GitHub");
            match check_single_source(app, UpdateSource::GitHub, GITHUB_MANIFEST_URL).await {
                Ok(Some(update)) => Ok(Some((UpdateSource::GitHub, update))),
                Ok(None) => Ok(None),
                Err(github_error) => {
                    eprintln!("{github_error}");
                    Err(CHECK_FAILED_MESSAGE.into())
                }
            }
        }
    }
}

fn emit_update_state(app: &AppHandle, state: &UpdatePromptState) {
    if let Some(window) = app.get_webview_window("update") {
        let _ = window.emit("update-state", state);
    }
}

fn show_update_window(app: &AppHandle) -> tauri::Result<()> {
    let manager = app.state::<UpdaterManager>();
    let _opening = lock_unpoisoned(&manager.window_lock);
    if let Some(window) = app.get_webview_window("update") {
        #[cfg(target_os = "macos")]
        crate::dock_menu::set_overlay(&window, app.state::<Desktop>().macos_over_fullscreen())?;
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "update")
        .expect("desktop update window is configured");
    let window = WebviewWindowBuilder::from_config(app, config)?
        .title(app.state::<Desktop>().language().text(&config.title))
        .build()?;
    #[cfg(target_os = "macos")]
    crate::dock_menu::set_overlay(&window, app.state::<Desktop>().macos_over_fullscreen())?;
    window.show()?;
    window.set_focus()
}

fn close_update_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("update") {
        let _ = window.close();
    }
}

#[cfg(windows)]
const ELEVATED_WARNING: &str = "请退出管理员模式后再检查或安装更新。";

pub fn schedule_startup_check(app: &AppHandle) {
    #[cfg(windows)]
    if crate::game_mode::is_elevated() {
        return;
    }
    let Some(desktop) = app.try_state::<Desktop>() else {
        return;
    };
    if desktop.update_mode() != UpdateMode::Auto {
        return;
    }

    let app = app.clone();
    async_runtime::spawn(async move {
        tokio::time::sleep(AUTO_CHECK_DELAY).await;
        let Some(desktop) = app.try_state::<Desktop>() else {
            return;
        };
        if desktop.update_mode() != UpdateMode::Auto {
            return;
        }
        let manager = app.state::<UpdaterManager>();
        let Ok(_guard) = manager.check_lock.try_lock() else {
            return;
        };
        if manager.is_busy() {
            return;
        }
        let Ok(Some((source, update))) = check_with_fallback(&app).await else {
            return;
        };

        let ignored = desktop.ignored_update_version();
        if should_skip_auto_update(&update.version, ignored.as_deref()) {
            return;
        }

        let prompt = UpdatePromptState {
            current_version: update.current_version.clone(),
            version: update.version.clone(),
            notes: update.body.clone().unwrap_or_default(),
            allow_ignore_version: true,
            phase: UpdatePhase::Available,
            downloaded: 0,
            total: None,
            error: None,
        };
        {
            let mut pending = lock_unpoisoned(&manager.pending);
            *pending = Some(PendingUpdate {
                update,
                source,
                prompt: prompt.clone(),
            });
        }
        emit_update_state(&app, &prompt);
        let handle = app.clone();
        let _ = async_runtime::spawn_blocking(move || show_update_window(&handle)).await;
    });
}

#[tauri::command]
pub async fn check_for_updates(window: WebviewWindow, app: AppHandle) -> ManualCheckResult {
    #[cfg(windows)]
    if crate::game_mode::is_elevated() {
        return ManualCheckResult::Failed { message: ELEVATED_WARNING.into() };
    }
    if window.label() != "settings" {
        return ManualCheckResult::Failed {
            message: "请从桌宠设置检查更新".into(),
        };
    }
    let manager = app.state::<UpdaterManager>();
    let _guard = manager.check_lock.lock().await;

    if let Some(existing) = manager.prompt_snapshot() {
        if matches!(
            existing.phase,
            UpdatePhase::Downloading | UpdatePhase::Installing
        ) {
            let handle = app.clone();
            let _ = async_runtime::spawn_blocking(move || show_update_window(&handle)).await;
            return ManualCheckResult::Available {
                version: existing.version,
            };
        }
    }

    match check_with_fallback(&app).await {
        Ok(Some((source, update))) => {
            let version = update.version.clone();
            let prompt = UpdatePromptState {
                current_version: update.current_version.clone(),
                version: version.clone(),
                notes: update.body.clone().unwrap_or_default(),
                allow_ignore_version: false,
                phase: UpdatePhase::Available,
                downloaded: 0,
                total: None,
                error: None,
            };
            {
                let mut pending = lock_unpoisoned(&manager.pending);
                *pending = Some(PendingUpdate {
                    update,
                    source,
                    prompt: prompt.clone(),
                });
            }
            emit_update_state(&app, &prompt);
            let handle = app.clone();
            if let Err(error) = async_runtime::spawn_blocking(move || show_update_window(&handle))
                .await
                .map_err(|error| error.to_string())
                .and_then(|result| result.map_err(|error| error.to_string()))
            {
                eprintln!("failed to open update window: {error}");
            }
            ManualCheckResult::Available { version }
        }
        Ok(None) => ManualCheckResult::UpToDate,
        Err(message) => ManualCheckResult::Failed { message },
    }
}

#[derive(Serialize)]
pub struct UpdateSnapshot {
    language: desktop::Language,
    #[serde(flatten)]
    prompt: UpdatePromptState,
}

#[tauri::command]
pub fn get_update_state(
    window: WebviewWindow,
    manager: State<'_, UpdaterManager>,
) -> Result<Option<UpdateSnapshot>, String> {
    if window.label() != "update" {
        return Err("窗口无权读取更新状态".into());
    }
    Ok(manager.prompt_snapshot().map(|prompt| UpdateSnapshot {
        language: window.state::<Desktop>().language(),
        prompt,
    }))
}

#[tauri::command]
pub fn dismiss_update(
    window: WebviewWindow,
    app: AppHandle,
    manager: State<'_, UpdaterManager>,
) -> Result<(), String> {
    if window.label() != "update" {
        return Err("请从更新窗口操作".into());
    }
    if manager.is_busy() {
        return Err("正在安装更新，请稍候".into());
    }
    *lock_unpoisoned(&manager.pending) = None;
    close_update_window(&app);
    Ok(())
}

#[tauri::command]
pub fn ignore_current_update_version(
    window: WebviewWindow,
    app: AppHandle,
    desktop: State<'_, Desktop>,
    manager: State<'_, UpdaterManager>,
) -> Result<(), String> {
    if window.label() != "update" {
        return Err("请从更新窗口操作".into());
    }
    if manager.is_busy() {
        return Err("正在安装更新，请稍候".into());
    }
    let version = {
        let pending = lock_unpoisoned(&manager.pending);
        let Some(entry) = pending.as_ref() else {
            close_update_window(&app);
            return Ok(());
        };
        if !entry.prompt.allow_ignore_version {
            return Err("当前弹窗不支持忽略版本".into());
        }
        normalize_version(&entry.prompt.version).to_string()
    };
    desktop.set_ignored_update_version(Some(version))?;
    *lock_unpoisoned(&manager.pending) = None;
    close_update_window(&app);
    Ok(())
}

async fn download_update_bytes(app: &AppHandle, update: &Update) -> Result<Vec<u8>, String> {
    let app_handle = app.clone();
    let downloaded = Arc::new(Mutex::new(0u64));
    let last_emit = Arc::new(Mutex::new(Instant::now() - PROGRESS_EMIT_INTERVAL));
    let downloaded_for_chunk = Arc::clone(&downloaded);
    let last_emit_for_chunk = Arc::clone(&last_emit);

    update
        .download(
            move |chunk_len, content_length| {
                let total_downloaded = {
                    let mut guard = lock_unpoisoned(&downloaded_for_chunk);
                    *guard = guard.saturating_add(chunk_len as u64);
                    *guard
                };
                let should_emit = {
                    let mut last = lock_unpoisoned(&last_emit_for_chunk);
                    let finished = content_length.is_some_and(|total| total_downloaded >= total);
                    if finished || last.elapsed() >= PROGRESS_EMIT_INTERVAL {
                        *last = Instant::now();
                        true
                    } else {
                        false
                    }
                };
                if should_emit {
                    let manager = app_handle.state::<UpdaterManager>();
                    let snapshot = {
                        let mut pending = lock_unpoisoned(&manager.pending);
                        if let Some(entry) = pending.as_mut() {
                            entry.prompt.phase = UpdatePhase::Downloading;
                            entry.prompt.downloaded = total_downloaded;
                            entry.prompt.total = content_length;
                            entry.prompt.error = None;
                            Some(entry.prompt.clone())
                        } else {
                            None
                        }
                    };
                    if let Some(state) = snapshot {
                        emit_update_state(&app_handle, &state);
                    }
                }
            },
            || {},
        )
        .await
        .map_err(|error| error.to_string())
}

fn update_prompt_phase(
    app: &AppHandle,
    phase: UpdatePhase,
    downloaded: Option<u64>,
    total: Option<Option<u64>>,
    error: Option<String>,
) {
    let manager = app.state::<UpdaterManager>();
    let snapshot = {
        let mut pending = lock_unpoisoned(&manager.pending);
        if let Some(entry) = pending.as_mut() {
            entry.prompt.phase = phase;
            if let Some(value) = downloaded {
                entry.prompt.downloaded = value;
            }
            if let Some(value) = total {
                entry.prompt.total = value;
            }
            entry.prompt.error = error;
            Some(entry.prompt.clone())
        } else {
            None
        }
    };
    if let Some(state) = snapshot {
        emit_update_state(app, &state);
    }
}

async fn download_with_fallback(
    app: &AppHandle,
    mut update: Update,
    source: UpdateSource,
    target_version: &str,
) -> Result<(Update, Vec<u8>), String> {
    match download_update_bytes(app, &update).await {
        Ok(bytes) => Ok((update, bytes)),
        Err(primary_error) if source == UpdateSource::GitCode => {
            eprintln!("GitCode download failed ({primary_error}); falling back to GitHub");
            update_prompt_phase(app, UpdatePhase::Downloading, Some(0), Some(None), None);
            let Some(github_update) =
                check_single_source(app, UpdateSource::GitHub, GITHUB_MANIFEST_URL).await?
            else {
                return Err("GitHub fallback returned no update".into());
            };
            if !normalize_version(&github_update.version)
                .eq_ignore_ascii_case(normalize_version(target_version))
            {
                return Err(format!(
                    "GitHub fallback version {} does not match {}",
                    github_update.version, target_version
                ));
            }
            update = github_update;
            {
                let manager = app.state::<UpdaterManager>();
                let mut pending = lock_unpoisoned(&manager.pending);
                if let Some(entry) = pending.as_mut() {
                    entry.update = update.clone();
                    entry.source = UpdateSource::GitHub;
                }
            }
            let bytes = download_update_bytes(app, &update).await?;
            Ok((update, bytes))
        }
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub async fn install_pending_update(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    if crate::game_mode::is_elevated() {
        return Err(ELEVATED_WARNING.into());
    }
    if window.label() != "update" {
        return Err("请从更新窗口安装更新".into());
    }
    let (update, source, target_version) = {
        let manager = app.state::<UpdaterManager>();
        let mut pending = lock_unpoisoned(&manager.pending);
        let Some(entry) = pending.as_mut() else {
            return Err("没有可安装的更新".into());
        };
        if matches!(
            entry.prompt.phase,
            UpdatePhase::Downloading | UpdatePhase::Installing
        ) {
            return Ok(());
        }
        entry.prompt.phase = UpdatePhase::Downloading;
        entry.prompt.downloaded = 0;
        entry.prompt.total = None;
        entry.prompt.error = None;
        let state = entry.prompt.clone();
        emit_update_state(&app, &state);
        (
            entry.update.clone(),
            entry.source,
            entry.prompt.version.clone(),
        )
    };

    let (update, bytes) = match download_with_fallback(&app, update, source, &target_version).await {
        Ok(result) => result,
        Err(error) => {
            eprintln!("Update download failed: {error}");
            let message = "下载更新失败，请检查网络后重试。".to_string();
            update_prompt_phase(&app, UpdatePhase::Error, None, None, Some(message.clone()));
            return Err(message);
        }
    };

    update_prompt_phase(&app, UpdatePhase::Installing, None, None, None);
    desktop::flush_settings(&app);

    let install_result = async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|error| error.to_string())
        .and_then(|result| result.map_err(|error| error.to_string()));

    match install_result {
        Ok(()) => {
            desktop::prepare_for_update_exit(&app);
            app.restart();
        }
        Err(error) => {
            eprintln!("Update installation failed: {error}");
            update_prompt_phase(
                &app,
                UpdatePhase::Error,
                None,
                None,
                Some("安装更新失败，请重试。".into()),
            );
            Err("安装更新失败，请重试。".into())
        }
    }
}

pub fn is_busy(app: &AppHandle) -> bool {
    app.try_state::<UpdaterManager>()
        .is_some_and(|manager| manager.is_busy())
}

pub fn on_update_window_destroyed(app: &AppHandle) {
    if let Some(manager) = app.try_state::<UpdaterManager>() {
        if !manager.is_busy() {
            *lock_unpoisoned(&manager.pending) = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_version_prefix() {
        assert_eq!(normalize_version("v0.2.0"), "0.2.0");
        assert_eq!(normalize_version("V1.2.3"), "1.2.3");
        assert_eq!(normalize_version(" 0.2.0 "), "0.2.0");
    }

    #[test]
    fn skips_auto_update_only_for_exact_ignored_version() {
        assert!(should_skip_auto_update("0.2.0", Some("0.2.0")));
        assert!(should_skip_auto_update("v0.2.0", Some("0.2.0")));
        assert!(should_skip_auto_update("0.2.0", Some("v0.2.0")));
        assert!(!should_skip_auto_update("0.2.1", Some("0.2.0")));
        assert!(!should_skip_auto_update("0.2.0", None));
    }
}
