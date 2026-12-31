use std::sync::{mpsc, OnceLock};
use tauri::{AppHandle, Emitter, EventTarget, Manager};

use crate::desktop::{run_menu_action, MenuAction};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn set_pet_overlay(window: *mut std::ffi::c_void, enabled: bool, is_settings: bool);
    fn begin_pet_drag();
    fn install_pet_dock_menu() -> bool;
    fn set_pet_dock_titles(titles: *const *const std::ffi::c_char);
    fn observe_pet_exposure(window: *mut std::ffi::c_void);
    fn pet_low_power_mode() -> bool;
    fn pet_cursor_in_window(
        window: *mut std::ffi::c_void,
        out_x: *mut f64,
        out_y: *mut f64,
    ) -> bool;
}

pub fn low_power_mode() -> bool {
    // The AppKit bridge checks availability on pre-Monterey systems.
    unsafe { pet_low_power_mode() }
}

#[no_mangle]
extern "C" fn pet_screens_changed() {
    if let Some(app) = APP.get() {
        if let Err(error) = crate::desktop::screens_changed(app) {
            eprintln!("无法检查桌宠所在屏幕: {error}");
        }
    }
}

#[no_mangle]
extern "C" fn pet_power_changed(enabled: bool) {
    if let Some(app) = APP.get() {
        let _ = app.emit_to(EventTarget::window("main"), "pet-low-power", enabled);
    }
}

pub fn set_overlay(window: &tauri::WebviewWindow, enabled: bool) -> tauri::Result<()> {
    let (tx, rx) = mpsc::channel();
    let target = window.clone();
    window.run_on_main_thread(move || {
        let result = target.ns_window().map(|native| {
            // SAFETY: `run_on_main_thread` executes on the AppKit main thread while `target` retains the live window.
            unsafe {
                set_pet_overlay(
                    native,
                    enabled,
                    matches!(target.label(), "settings" | "update"),
                )
            };
        });
        let _ = tx.send(result);
    })?;
    rx.recv()
        .map_err(|_| tauri::Error::FailedToReceiveMessage)?
}

#[no_mangle]
extern "C" fn pet_exposure_changed(exposed: bool) {
    if let Some(app) = APP.get() {
        let _ = app.emit_to(EventTarget::window("main"), "pet-exposed", exposed);
    }
}

pub fn set_language(language: crate::desktop::Language) {
    let titles = ["设置…", "显示桌宠", "关闭鼠标穿透", "重置位置"]
        .map(|key| std::ffi::CString::new(language.text(key)).expect("invalid Dock title"));
    // AppKit copies the strings before returning.
    unsafe { set_pet_dock_titles(titles.each_ref().map(|s| s.as_ptr()).as_ptr()) };
}

pub fn install(app: &AppHandle, window: &tauri::WebviewWindow) {
    set_language(app.state::<crate::desktop::Desktop>().language());
    let _ = APP.set(app.clone());
    // Setup runs on the AppKit main thread, after Tao installs its delegate.
    if let Ok(native) = window.ns_window() {
        // SAFETY: setup retains the pet window on the AppKit main thread.
        unsafe { observe_pet_exposure(native) };
    }
    if !unsafe { install_pet_dock_menu() } {
        eprintln!("无法注册桌宠 Dock 菜单");
    }
}

#[no_mangle]
extern "C" fn pet_session_active(active: bool) {
    if let Some(app) = APP.get() {
        crate::pet_input::macos::set_session_active(app, active);
    }
}

#[no_mangle]
extern "C" fn pet_resume_input(after_wake: bool) -> bool {
    APP.get()
        .is_some_and(|app| crate::pet_input::macos::resume(app, after_wake))
}

fn apply(action: MenuAction) {
    if let Some(app) = APP.get() {
        if let Err(error) = run_menu_action(app, action) {
            eprintln!("Dock 菜单操作失败: {error}");
        }
    }
}

#[no_mangle]
extern "C" fn pet_dock_settings() {
    apply(MenuAction::Settings);
}

#[no_mangle]
extern "C" fn pet_dock_show() {
    apply(MenuAction::Show);
}

#[no_mangle]
extern "C" fn pet_dock_disable_pass_through() {
    apply(MenuAction::DisablePassThrough);
}

#[no_mangle]
extern "C" fn pet_dock_reset() {
    apply(MenuAction::Reset);
}

/** 在 AppKit 主线程启用当前手势的窗口移动。 */
pub fn start_drag(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    // 原生端只接受尚未松开的左键手势。
    window.run_on_main_thread(|| unsafe { begin_pet_drag() })
}

/** 在 AppKit 统一屏幕点坐标系下归一化计算鼠标相对窗口内容区的坐标，消除混合 DPI 双屏换算偏差。 */
pub fn cursor_in_window(window: &tauri::WebviewWindow) -> Option<(f64, f64)> {
    let (tx, rx) = mpsc::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let pos = target.ns_window().ok().and_then(|native| {
                let (mut x, mut y) = (0.0f64, 0.0f64);
                // SAFETY: executed on the AppKit main thread while `target` retains the NSWindow.
                let inside = unsafe { pet_cursor_in_window(native, &mut x, &mut y) };
                inside.then_some((x, y))
            });
            let _ = tx.send(pos);
        })
        .ok()?;
    rx.recv().ok().flatten()
}

/** 复用菜单的异步入口，避免在 AppKit 事件回调里同步创建窗口。 */
#[no_mangle]
extern "C" fn pet_context_menu(x: f64, y: f64) {
    if let Some(window) = APP.get().and_then(|app| app.get_webview_window("main")) {
        tauri::async_runtime::spawn(async move {
            if let Err(error) = crate::desktop::open_pet_menu(window, x, y, None, None).await {
                eprintln!("打开桌宠菜单失败: {error}");
            }
        });
    }
}
