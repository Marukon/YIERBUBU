use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock,
    },
    time::{Duration, Instant},
};

use tauri::{async_runtime, AppHandle, Manager, WebviewWindow};
use windows::Win32::{
    Foundation::{GetLastError, SetLastError, ERROR_SUCCESS, HWND, RECT},
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        WindowsAndMessaging::{
            GetClassNameW, GetForegroundWindow, GetTopWindow, GetWindow, GetWindowRect,
            GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetWindowPos,
            EVENT_SYSTEM_FOREGROUND, GWL_EXSTYLE, GW_HWNDNEXT, HWND_TOPMOST, SWP_FRAMECHANGED,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WINEVENT_OUTOFCONTEXT,
            WINEVENT_SKIPOWNPROCESS, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
        },
    },
};

use super::Desktop;

pub(super) const MAX_REASSERT_ATTEMPTS: u8 = 2;
pub(super) const REASSERT_COOLDOWN: Duration = Duration::from_millis(120);
const FOREGROUND_RECHECK_DELAY: Duration = Duration::from_millis(180);
const MAX_Z_ORDER_WALK: usize = 4096;

static ACTIVE: AtomicBool = AtomicBool::new(false);
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static FOREGROUND_HOOK: Mutex<Option<isize>> = Mutex::new(None);
static RETRY_GUARD: Mutex<TopmostRetryGuard> = Mutex::new(TopmostRetryGuard::new());

#[derive(Debug)]
pub(super) struct TopmostRetryGuard {
    last_fg: isize,
    attempts: u8,
    last_attempt: Option<Instant>,
}

impl TopmostRetryGuard {
    pub(super) const fn new() -> Self {
        Self {
            last_fg: 0,
            attempts: 0,
            last_attempt: None,
        }
    }

    pub(super) fn reset(&mut self) {
        self.last_fg = 0;
        self.attempts = 0;
        self.last_attempt = None;
    }

    pub(super) fn should_reassert(
        &mut self,
        fg_hwnd: isize,
        lost_topmost: bool,
        now: Instant,
    ) -> bool {
        if self.last_fg != fg_hwnd {
            self.last_fg = fg_hwnd;
            self.attempts = 0;
            self.last_attempt = None;
        }
        if self.attempts >= MAX_REASSERT_ATTEMPTS {
            return false;
        }
        if !lost_topmost
            && self
                .last_attempt
                .is_some_and(|last| now.saturating_duration_since(last) < REASSERT_COOLDOWN)
        {
            return false;
        }
        self.attempts = self.attempts.saturating_add(1);
        self.last_attempt = Some(now);
        true
    }
}

pub(super) fn is_system_shell_window(class_name: &str) -> bool {
    matches!(
        class_name,
        "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "Progman"
            | "WorkerW"
            | "Windows.UI.Core.CoreWindow"
            | "XamlExplorerHostIslandWindow"
            | "ControlCenterWindow"
            | "TopLevelWindowForOverflowXamlIsland"
            | "NotifyIconOverflowWindow"
            | "MultitaskingViewFrame"
            | "TaskListThumbnailWnd"
            | "PopupHost"
    )
}

#[cfg(target_pointer_width = "64")]
unsafe fn get_ex_style(hwnd: HWND) -> isize {
    windows::Win32::UI::WindowsAndMessaging::GetWindowLongPtrW(hwnd, GWL_EXSTYLE)
}

#[cfg(target_pointer_width = "32")]
unsafe fn get_ex_style(hwnd: HWND) -> isize {
    windows::Win32::UI::WindowsAndMessaging::GetWindowLongW(hwnd, GWL_EXSTYLE) as isize
}

#[cfg(target_pointer_width = "64")]
unsafe fn set_ex_style(hwnd: HWND, value: isize) -> isize {
    windows::Win32::UI::WindowsAndMessaging::SetWindowLongPtrW(hwnd, GWL_EXSTYLE, value)
}

#[cfg(target_pointer_width = "32")]
unsafe fn set_ex_style(hwnd: HWND, value: isize) -> isize {
    windows::Win32::UI::WindowsAndMessaging::SetWindowLongW(hwnd, GWL_EXSTYLE, value as i32)
        as isize
}

fn apply_tool_window_style(hwnd: HWND) {
    unsafe {
        SetLastError(ERROR_SUCCESS);
        let ex = get_ex_style(hwnd);
        if ex == 0 {
            if let Err(error) = GetLastError().ok() {
                eprintln!("failed to read pet window extended style: {error}");
                return;
            }
        }
        let desired = (ex | (WS_EX_TOOLWINDOW.0 as isize)) & !(WS_EX_APPWINDOW.0 as isize);
        if desired == ex {
            return;
        }

        SetLastError(ERROR_SUCCESS);
        if set_ex_style(hwnd, desired) == 0 {
            if let Err(error) = GetLastError().ok() {
                eprintln!("failed to set pet window extended style: {error}");
                return;
            }
        }
        if let Err(error) = SetWindowPos(
            hwnd,
            None,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        ) {
            eprintln!("failed to refresh pet window frame: {error}");
        }
    }
}

fn apply_topmost_no_activate(hwnd: HWND) {
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

fn has_topmost_style(hwnd: HWND) -> bool {
    unsafe { (get_ex_style(hwnd) & (WS_EX_TOPMOST.0 as isize)) != 0 }
}

fn window_pid(hwnd: HWND) -> u32 {
    let mut pid = 0u32;
    unsafe {
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
    }
    pid
}

fn window_class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 96];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn rects_overlap(a: HWND, b: HWND) -> bool {
    let mut ra = RECT::default();
    let mut rb = RECT::default();
    unsafe {
        if GetWindowRect(a, &mut ra).is_err() || GetWindowRect(b, &mut rb).is_err() {
            return false;
        }
    }
    ra.left < rb.right && ra.right > rb.left && ra.top < rb.bottom && ra.bottom > rb.top
}

fn is_window_above(candidate: HWND, target: HWND) -> bool {
    if candidate.0.is_null() || target.0.is_null() || candidate == target {
        return false;
    }
    let Ok(mut current) = (unsafe { GetTopWindow(None) }) else {
        return false;
    };
    for _ in 0..MAX_Z_ORDER_WALK {
        if current.0.is_null() {
            break;
        }
        if current == candidate {
            return true;
        }
        if current == target {
            return false;
        }
        match unsafe { GetWindow(current, GW_HWNDNEXT) } {
            Ok(next) => current = next,
            Err(_) => break,
        }
    }
    false
}

fn run_on_window_thread(window: &WebviewWindow, action: impl FnOnce(HWND) + Send + 'static) {
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(hwnd) = target.hwnd() {
            action(hwnd);
        }
    });
}

pub fn ensure_tool_window_style(window: &WebviewWindow) {
    run_on_window_thread(window, apply_tool_window_style);
}

pub fn reassert_topmost(window: &WebviewWindow) {
    run_on_window_thread(window, |hwnd| unsafe {
        if IsWindowVisible(hwnd).as_bool() && !IsIconic(hwnd).as_bool() {
            apply_topmost_no_activate(hwnd);
        }
    });
}

fn is_topmost_active(app: &AppHandle) -> bool {
    ACTIVE.load(Ordering::Acquire)
        && app.try_state::<Desktop>().is_some_and(|desktop| {
            desktop.always_on_top.load(Ordering::Relaxed) && desktop.visible.load(Ordering::Relaxed)
        })
}

fn try_reassert_with_guard(main_hwnd: HWND, fg: HWND, lost_topmost: bool) {
    let allowed = RETRY_GUARD
        .try_lock()
        .map(|mut guard| guard.should_reassert(fg.0 as isize, lost_topmost, Instant::now()))
        .unwrap_or(false);
    if allowed {
        apply_topmost_no_activate(main_hwnd);
    }
}

pub fn reassert_if_topmost_lost(app: &AppHandle) {
    if !is_topmost_active(app) {
        return;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if !is_topmost_active(&handle) {
            return;
        }
        let Some(window) = handle.get_webview_window("main") else {
            return;
        };
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        unsafe {
            if IsWindowVisible(hwnd).as_bool()
                && !IsIconic(hwnd).as_bool()
                && !has_topmost_style(hwnd)
            {
                apply_topmost_no_activate(hwnd);
            }
        }
    });
}

pub fn reset_retry_state() {
    if let Ok(mut guard) = RETRY_GUARD.try_lock() {
        guard.reset();
    }
}

pub fn cancel_pending_recheck(desktop: &Desktop) {
    if let Some(task) = super::lock_unpoisoned(&desktop.pending_topmost_recheck).take() {
        task.abort();
    }
}

pub fn install(app: AppHandle) {
    let _ = APP_HANDLE.set(app);
    ACTIVE.store(true, Ordering::Release);
    let mut slot = super::lock_unpoisoned(&FOREGROUND_HOOK);
    if slot.is_some() {
        return;
    }
    let hook = unsafe {
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(foreground_event_proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        )
    };
    if !hook.is_invalid() {
        *slot = Some(hook.0 as isize);
    }
}

pub fn uninstall(app: &AppHandle) {
    ACTIVE.store(false, Ordering::Release);
    if let Some(desktop) = app.try_state::<Desktop>() {
        cancel_pending_recheck(&desktop);
    }
    let hook = super::lock_unpoisoned(&FOREGROUND_HOOK).take();
    if let Some(raw) = hook {
        let _ = app.run_on_main_thread(move || {
            let _ = unsafe { UnhookWinEvent(HWINEVENTHOOK(raw as *mut _)) };
        });
    }
}

fn schedule_recheck(app: &AppHandle, desktop: &Desktop) {
    let Ok(mut slot) = desktop.pending_topmost_recheck.try_lock() else {
        return;
    };
    if let Some(previous) = slot.take() {
        previous.abort();
    }
    let handle = app.clone();
    *slot = Some(async_runtime::spawn(async move {
        tokio::time::sleep(FOREGROUND_RECHECK_DELAY).await;
        if !ACTIVE.load(Ordering::Acquire) {
            return;
        }
        let app_for_main = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            evaluate_and_reassert(&app_for_main, None, false);
        });
    }));
}

fn evaluate_and_reassert(app: &AppHandle, hinted_fg: Option<HWND>, allow_schedule_recheck: bool) {
    if !is_topmost_active(app) {
        return;
    }
    let Some(desktop) = app.try_state::<Desktop>() else {
        return;
    };
    if let Some(menu) = app.get_webview_window("pet-menu") {
        if menu.is_visible().unwrap_or(true) {
            return;
        }
    }
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(main_hwnd) = window.hwnd() else {
        return;
    };
    if unsafe { !IsWindowVisible(main_hwnd).as_bool() || IsIconic(main_hwnd).as_bool() } {
        return;
    }

    let live_fg = unsafe { GetForegroundWindow() };
    let fg = if !live_fg.0.is_null() {
        live_fg
    } else if let Some(hint) = hinted_fg.filter(|h| !h.0.is_null()) {
        hint
    } else {
        return;
    };
    if fg == main_hwnd || window_pid(fg) == std::process::id() {
        return;
    }

    let fg_class = window_class_name(fg);
    if is_system_shell_window(&fg_class) {
        return;
    }

    let fg_visible = unsafe { IsWindowVisible(fg).as_bool() && !IsIconic(fg).as_bool() };
    let lost_topmost = !has_topmost_style(main_hwnd);
    if has_topmost_style(fg) {
        if lost_topmost && (!fg_visible || !rects_overlap(fg, main_hwnd)) {
            try_reassert_with_guard(main_hwnd, fg, true);
        }
        return;
    }

    let occluded = fg_visible && rects_overlap(fg, main_hwnd) && is_window_above(fg, main_hwnd);
    if lost_topmost || occluded {
        try_reassert_with_guard(main_hwnd, fg, lost_topmost);
    }
    if allow_schedule_recheck && fg_visible {
        schedule_recheck(app, &desktop);
    }
}

unsafe extern "system" fn foreground_event_proc(
    _hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _event_thread: u32,
    _event_time: u32,
) {
    if event != EVENT_SYSTEM_FOREGROUND || !ACTIVE.load(Ordering::Acquire) {
        return;
    }
    let Some(app) = APP_HANDLE.get() else {
        return;
    };
    evaluate_and_reassert(app, Some(hwnd), true);
}
