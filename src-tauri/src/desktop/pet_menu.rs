#[cfg(any(windows, target_os = "macos"))]
use std::sync::atomic::Ordering;

#[cfg(any(windows, target_os = "macos"))]
use serde::Serialize;
#[cfg(not(target_os = "linux"))]
use tauri::AppHandle;
#[cfg(windows)]
use tauri::PhysicalPosition;
use tauri::{async_runtime, Manager, WebviewWindow};
#[cfg(any(windows, target_os = "macos"))]
use tauri::{Emitter, LogicalSize, State, WebviewWindowBuilder};

#[cfg(any(windows, target_os = "macos"))]
use crate::character_packs::{CharacterSelection, MenuActionSummary};

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
use super::show_settings;
use super::Desktop;
#[cfg(windows)]
use super::{clear_window_border, windows_topmost};
#[cfg(any(windows, target_os = "macos"))]
use super::{
    lock_unpoisoned, resolve_active_menu_metadata, run_menu_action, Character, MenuAction,
};

#[cfg(any(windows, target_os = "macos"))]
pub(super) const PET_MENU_ROOT_WIDTH: f64 = 180.0;

#[cfg(any(windows, target_os = "macos"))]
#[derive(Clone, Copy)]
pub(super) struct PetMenuAnchor {
    pub(super) anchor_x: f64,
    pub(super) anchor_y: f64,
    pub(super) area: Option<(f64, f64, f64, f64)>,
    #[cfg(windows)]
    pub(super) min_ratio: f64,
}

#[cfg(any(windows, target_os = "macos"))]
impl PetMenuAnchor {
    pub(super) fn place(
        self,
        width: f64,
        height: f64,
        root_width: f64,
        fallback_expand: bool,
    ) -> (f64, f64, bool) {
        if let Some((start_x, start_y, span_w, span_h)) = self.area {
            let (left, expand_left) =
                place_menu_horizontal(self.anchor_x, width, root_width, start_x, span_w);
            let top = fit_menu_axis(self.anchor_y, height, start_y, span_h);
            (left, top, expand_left)
        } else {
            (self.anchor_x, self.anchor_y, fallback_expand)
        }
    }
}

#[cfg(windows)]
fn windows_text_scale() -> f64 {
    use windows::{
        core::w,
        Win32::System::Registry::{
            RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE,
            REG_DWORD, REG_VALUE_TYPE,
        },
    };

    let mut key = HKEY::default();
    let opened = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Accessibility"),
            Some(0),
            KEY_QUERY_VALUE,
            &mut key,
        )
    };
    if opened.is_err() {
        return 1.0;
    }
    let mut value = 100u32;
    let mut kind = REG_VALUE_TYPE::default();
    let mut size = std::mem::size_of::<u32>() as u32;
    let queried = unsafe {
        RegQueryValueExW(
            key,
            w!("TextScaleFactor"),
            None,
            Some(&mut kind),
            Some(std::ptr::from_mut(&mut value).cast()),
            Some(&mut size),
        )
    };
    unsafe {
        let _ = RegCloseKey(key);
    }
    if queried.is_ok() && kind == REG_DWORD && size == std::mem::size_of::<u32>() as u32 {
        (f64::from(value) / 100.0).clamp(1.0, 2.25)
    } else {
        1.0
    }
}

#[cfg(any(windows, target_os = "macos"))]
pub(super) fn compute_pet_menu_size(
    required_css: (f64, f64),
    viewport_css: (f64, f64),
    current_native: (f64, f64),
    root_css_width: f64,
    min_ratio: f64,
    max_native: Option<(f64, f64)>,
) -> Option<(f64, f64, f64)> {
    let (req_w, req_h) = required_css;
    let (vp_w, vp_h) = viewport_css;
    let (cur_w, cur_h) = current_native;
    if ![req_w, req_h, vp_w, vp_h, cur_w, cur_h, root_css_width]
        .into_iter()
        .all(|value| value.is_finite() && value > 0.0)
    {
        return None;
    }
    let floor = if min_ratio.is_finite() && min_ratio > 0.0 {
        min_ratio
    } else {
        1.0
    };
    let ratio_x = (cur_w / vp_w).clamp(floor, 6.0);
    let ratio_y = (cur_h / vp_h).clamp(floor, 6.0);
    let mut width = (req_w * ratio_x).ceil();
    let mut height = (req_h * ratio_y).ceil();
    if let Some((max_w, max_h)) = max_native {
        if max_w > 0.0 {
            width = width.min(max_w.floor().max(1.0));
        }
        if max_h > 0.0 {
            height = height.min(max_h.floor().max(1.0));
        }
    }
    let root_width = (root_css_width * ratio_x).ceil().min(width);
    Some((width, height, root_width))
}

#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
pub async fn open_pet_menu(
    window: WebviewWindow,
    x: f64,
    y: f64,
    viewport_width: Option<f64>,
    viewport_height: Option<f64>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从桌宠打开菜单".into());
    }
    async_runtime::spawn_blocking(move || {
        show_pet_menu(&window, x, y, viewport_width, viewport_height)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[cfg(any(windows, target_os = "macos"))]
fn show_pet_menu(
    window: &WebviewWindow,
    x: f64,
    y: f64,
    viewport_width: Option<f64>,
    viewport_height: Option<f64>,
) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    use tauri::LogicalPosition;
    #[cfg(windows)]
    use tauri::PhysicalSize;

    let app = window.app_handle();
    let desktop = app.state::<Desktop>();
    let _guard = lock_unpoisoned(&desktop.pet_menu_window);

    let scale = window.scale_factor()?;
    // Windows locates monitors in physical pixels; CoreGraphics uses screen points.
    #[cfg(windows)]
    let point = {
        let inner_pos = window.inner_position()?;
        let inner_size = window.inner_size()?;
        let scale_x = viewport_width
            .filter(|v| v.is_finite() && *v > 0.0)
            .map(|v| f64::from(inner_size.width) / v)
            .unwrap_or(scale);
        let scale_y = viewport_height
            .filter(|v| v.is_finite() && *v > 0.0)
            .map(|v| f64::from(inner_size.height) / v)
            .unwrap_or(scale);
        PhysicalPosition::new(
            f64::from(inner_pos.x) + x * scale_x,
            f64::from(inner_pos.y) + y * scale_y,
        )
    };
    #[cfg(target_os = "macos")]
    let point = {
        let _ = (viewport_width, viewport_height);
        let origin = window.inner_position()?.to_logical::<f64>(scale);
        LogicalPosition::new(origin.x + x, origin.y + y)
    };

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "pet-menu")
        .expect("pet menu config");

    #[cfg(windows)]
    let text_scale = windows_text_scale();

    let mut anchor = PetMenuAnchor {
        anchor_x: point.x,
        anchor_y: point.y,
        area: None,
        #[cfg(windows)]
        min_ratio: scale,
    };
    #[cfg(windows)]
    let mut target_size: Option<PhysicalSize<u32>> = None;
    let existing = app.get_webview_window("pet-menu");

    let (left, top, expand_left) = if let Some(monitor) = window
        .monitor_from_point(point.x, point.y)?
        .or(window.current_monitor()?)
    {
        let area = monitor.work_area();
        let dpi = monitor.scale_factor();
        #[cfg(windows)]
        let (start, span, width, height, root_width) = {
            anchor.min_ratio = dpi;
            let start = area.position.cast::<f64>();
            let span = area.size.cast::<f64>();
            let raw = LogicalSize::new(config.width * text_scale, config.height * text_scale)
                .to_physical::<f64>(dpi);
            let width = raw.width.ceil().min(span.width.floor().max(1.0));
            let height = raw.height.ceil().min(span.height.floor().max(1.0));
            target_size = Some(PhysicalSize::new(width as u32, height as u32));
            (
                start,
                span,
                width,
                height,
                (PET_MENU_ROOT_WIDTH * text_scale * dpi).ceil().min(width),
            )
        };
        #[cfg(target_os = "macos")]
        let (start, span, width, height, root_width) = {
            let (width, height) = existing
                .as_ref()
                .and_then(|menu| {
                    let menu_scale = menu.scale_factor().ok()?;
                    let size = menu.inner_size().ok()?.to_logical::<f64>(menu_scale);
                    (size.width > 0.0 && size.height > 0.0).then_some((size.width, size.height))
                })
                .unwrap_or((config.width, config.height));
            (
                area.position.to_logical::<f64>(dpi),
                area.size.to_logical::<f64>(dpi),
                width,
                height,
                PET_MENU_ROOT_WIDTH.min(width),
            )
        };
        anchor.area = Some((start.x, start.y, span.width, span.height));
        anchor.place(width, height, root_width, false)
    } else {
        (point.x, point.y, false)
    };

    *lock_unpoisoned(&desktop.pet_menu_anchor) = Some(anchor);
    desktop.pet_menu_layout_seq.fetch_add(1, Ordering::Relaxed);
    desktop
        .pet_menu_expand_left
        .store(expand_left, Ordering::Relaxed);

    let menu = if let Some(existing) = existing {
        let _ = existing.emit("pet-menu-layout", expand_left);
        existing
    } else {
        desktop.pet_menu_focused.store(false, Ordering::Relaxed);
        let builder = WebviewWindowBuilder::from_config(app, config)?
            .title(desktop.language().text(&config.title));
        #[cfg(windows)]
        let builder = builder.owner(window)?;
        #[cfg(target_os = "macos")]
        let builder = builder.visible_on_all_workspaces(true);
        let created = builder.build()?;
        #[cfg(windows)]
        clear_window_border(&created);
        #[cfg(target_os = "macos")]
        if lock_unpoisoned(&desktop.file).saved.macos_over_fullscreen {
            crate::dock_menu::set_overlay(&created, true)?;
        }
        created
    };

    #[cfg(windows)]
    {
        let target_pos = PhysicalPosition::new(left.round() as i32, top.round() as i32);
        menu.set_position(target_pos)?;
        if let Some(size) = target_size {
            menu.set_size(size)?;
            menu.set_position(target_pos)?;
        }
    }
    #[cfg(target_os = "macos")]
    menu.set_position(LogicalPosition::new(left, top))?;
    menu.show()?;
    menu.set_focus()
}

#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
pub async fn fit_pet_menu(
    window: WebviewWindow,
    width: f64,
    height: f64,
    root_width: f64,
    viewport_width: f64,
    viewport_height: f64,
    layout_seq: u64,
) -> Result<bool, String> {
    if window.label() != "pet-menu" {
        return Err("请从桌宠菜单调整尺寸".into());
    }
    async_runtime::spawn_blocking(move || {
        apply_pet_menu_fit(
            &window,
            width,
            height,
            root_width,
            viewport_width,
            viewport_height,
            layout_seq,
        )
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[cfg(any(windows, target_os = "macos"))]
fn apply_pet_menu_fit(
    menu: &WebviewWindow,
    width: f64,
    height: f64,
    root_width: f64,
    viewport_width: f64,
    viewport_height: f64,
    layout_seq: u64,
) -> tauri::Result<bool> {
    #[cfg(target_os = "macos")]
    use tauri::LogicalPosition;
    #[cfg(windows)]
    use tauri::PhysicalSize;

    let app = menu.app_handle();
    let desktop = app.state::<Desktop>();
    let _guard = lock_unpoisoned(&desktop.pet_menu_window);

    let fallback_expand = desktop.pet_menu_expand_left.load(Ordering::Relaxed);
    if desktop.pet_menu_layout_seq.load(Ordering::Relaxed) != layout_seq {
        return Ok(fallback_expand);
    }

    let anchor = *lock_unpoisoned(&desktop.pet_menu_anchor);
    let max_native = anchor.and_then(|a| a.area.map(|(_, _, w, h)| (w, h)));
    #[cfg(windows)]
    let min_ratio = anchor.map(|a| a.min_ratio).unwrap_or(1.0);
    #[cfg(target_os = "macos")]
    let min_ratio = 1.0;

    #[cfg(windows)]
    let current_native = {
        let inner = menu.inner_size()?;
        (f64::from(inner.width), f64::from(inner.height))
    };
    #[cfg(target_os = "macos")]
    let current_native = {
        let scale = menu.scale_factor()?;
        let inner = menu.inner_size()?.to_logical::<f64>(scale);
        (inner.width, inner.height)
    };

    let Some((target_w, target_h, target_root_w)) = compute_pet_menu_size(
        (width, height),
        (viewport_width, viewport_height),
        current_native,
        root_width,
        min_ratio,
        max_native,
    ) else {
        return Ok(fallback_expand);
    };

    let (target_pos, expand_left) = if let Some(anchor) = anchor {
        let (left, top, expand_left) =
            anchor.place(target_w, target_h, target_root_w, fallback_expand);
        (Some((left, top)), expand_left)
    } else {
        (None, fallback_expand)
    };

    desktop.pet_menu_layout_seq.fetch_add(1, Ordering::Relaxed);
    desktop
        .pet_menu_expand_left
        .store(expand_left, Ordering::Relaxed);

    #[cfg(windows)]
    {
        menu.set_size(PhysicalSize::new(target_w as u32, target_h as u32))?;
        if let Some((left, top)) = target_pos {
            menu.set_position(PhysicalPosition::new(
                left.round() as i32,
                top.round() as i32,
            ))?;
        }
    }
    #[cfg(target_os = "macos")]
    {
        menu.set_size(LogicalSize::new(target_w, target_h))?;
        if let Some((left, top)) = target_pos {
            menu.set_position(LogicalPosition::new(left, top))?;
        }
    }

    Ok(expand_left)
}

#[cfg(any(windows, target_os = "macos"))]
pub fn note_pet_menu_focus(app: &AppHandle) {
    if let Some(desktop) = app.try_state::<Desktop>() {
        desktop.pet_menu_focused.store(true, Ordering::Relaxed);
    }
}

#[cfg(any(windows, target_os = "macos"))]
pub fn should_destroy_pet_menu_on_blur(app: &AppHandle) -> bool {
    app.try_state::<Desktop>()
        .is_some_and(|desktop| desktop.pet_menu_focused.swap(false, Ordering::Relaxed))
}

#[cfg(any(windows, target_os = "macos"))]
pub fn destroy_pet_menu(app: &AppHandle) {
    let Some(desktop) = app.try_state::<Desktop>() else {
        return;
    };
    let _guard = lock_unpoisoned(&desktop.pet_menu_window);
    *lock_unpoisoned(&desktop.pet_menu_anchor) = None;
    desktop.pet_menu_layout_seq.fetch_add(1, Ordering::Relaxed);
    desktop.pet_menu_focused.store(false, Ordering::Relaxed);
    if let Some(menu) = app.get_webview_window("pet-menu") {
        let _ = menu.hide();
        #[cfg(not(target_os = "macos"))]
        let _ = menu.destroy();
    }
    #[cfg(windows)]
    windows_topmost::reassert_if_topmost_lost(app);
}

#[cfg(any(windows, target_os = "macos"))]
pub(super) fn place_menu_horizontal(
    anchor: f64,
    total_width: f64,
    root_width: f64,
    start: f64,
    span: f64,
) -> (f64, bool) {
    let end = start + span;
    if anchor + total_width <= end {
        let left = anchor.clamp(start, (end - total_width).max(start));
        return (left, false);
    }
    let preferred = if anchor + root_width <= end {
        anchor + root_width - total_width
    } else {
        anchor - total_width
    };
    let left = preferred.clamp(start, (end - total_width).max(start));
    (left, true)
}

#[cfg(any(windows, target_os = "macos"))]
pub(super) fn fit_menu_axis(anchor: f64, size: f64, start: f64, span: f64) -> f64 {
    let end = start + span;
    let origin = if anchor + size > end {
        anchor - size
    } else {
        anchor
    };
    origin.clamp(start, (end - size).max(start))
}

#[cfg(any(windows, target_os = "macos"))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetMenuState {
    language: super::Language,
    paused: bool,
    team_active: bool,
    partner_present: bool,
    character: Character,
    selection: CharacterSelection,
    selection_version: u64,
    is_builtin: bool,
    theme: &'static str,
    switch_label: String,
    menu_actions: Vec<MenuActionSummary>,
    expand_left: bool,
    layout_seq: u64,
}

#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
pub fn pet_menu_state(
    window: WebviewWindow,
    desktop: State<'_, Desktop>,
) -> Result<PetMenuState, String> {
    if window.label() != "pet-menu" {
        return Err("窗口无权读取快捷菜单状态".into());
    }
    let meta = resolve_active_menu_metadata(&desktop);
    Ok(PetMenuState {
        language: meta.language,
        paused: desktop.paused.load(Ordering::Relaxed),
        team_active: desktop.team_active.load(Ordering::Relaxed),
        partner_present: desktop.partner_present.load(Ordering::Relaxed),
        character: Character::from_selection(&meta.selection)
            .unwrap_or_else(|| lock_unpoisoned(&desktop.file).saved.preferences.character),
        selection: meta.selection,
        selection_version: meta.selection_version,
        is_builtin: meta.is_builtin,
        theme: meta.theme,
        switch_label: meta.switch_label,
        menu_actions: meta.menu_actions,
        expand_left: desktop.pet_menu_expand_left.load(Ordering::Relaxed),
        layout_seq: desktop.pet_menu_layout_seq.load(Ordering::Relaxed),
    })
}

#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
pub fn close_pet_menu(window: WebviewWindow, action: Option<MenuAction>) -> Result<(), String> {
    if window.label() != "pet-menu" {
        return Err("请从桌宠菜单操作".into());
    }
    let app = window.app_handle().clone();
    if let Some(desktop) = app.try_state::<Desktop>() {
        desktop.pet_menu_focused.store(false, Ordering::Relaxed);
    }
    let _ = window.hide();
    let result = if let Some(action) = action {
        run_menu_action(&app, action)
    } else {
        Ok(())
    };
    async_runtime::spawn_blocking(move || destroy_pet_menu(&app));
    result
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
#[tauri::command]
pub async fn open_pet_menu(app: AppHandle) -> Result<(), String> {
    async_runtime::spawn_blocking(move || show_settings(&app))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "linux")]
#[tauri::command]
pub async fn open_pet_menu(
    window: WebviewWindow,
    x: f64,
    y: f64,
    _viewport_width: Option<f64>,
    _viewport_height: Option<f64>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从桌宠打开菜单".into());
    }
    let menu = super::lock_unpoisoned(&window.state::<Desktop>().context_menu)
        .as_ref()
        .ok_or("找不到桌宠菜单")?
        .menu
        .clone();
    async_runtime::spawn_blocking(move || {
        window.popup_menu_at(&menu, tauri::LogicalPosition::new(x, y))
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}
