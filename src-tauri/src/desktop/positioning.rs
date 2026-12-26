use tauri::{AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, WebviewWindow};

use super::{lock_unpoisoned, schedule_settings_save, settings::Position, Desktop};

// The saved position refers to the original 600 × 500 stage, below the
// transparent space reserved for headphones and floating music notes.
pub(super) const SCENE_TOP: f64 = 50.0;
pub(super) const STAGE_HEIGHT: f64 = 500.0;

pub(super) fn top_pixels(height: i32) -> i32 {
    (f64::from(height) * SCENE_TOP / (STAGE_HEIGHT + SCENE_TOP)).round() as i32
}

#[cfg(target_os = "macos")]
pub(super) fn top_logical(height: f64) -> f64 {
    height * SCENE_TOP / (STAGE_HEIGHT + SCENE_TOP)
}

#[cfg(target_os = "macos")]
pub(super) fn visible_on_screen(
    saved: Position,
    size: LogicalSize<f64>,
    screen_scale: f64,
    origin: PhysicalPosition<i32>,
    area: tauri::PhysicalSize<u32>,
) -> Option<tauri::LogicalPosition<f64>> {
    // Older settings only have pixels. Interpret those on the candidate screen.
    let scale = saved
        .scale
        .filter(|s| s.is_finite() && *s > 0.0)
        .unwrap_or(screen_scale);
    let stage = PhysicalPosition::new(saved.x, saved.y).to_logical::<f64>(scale);
    let at = tauri::LogicalPosition::new(stage.x, stage.y - top_logical(size.height));
    let origin = origin.to_logical::<f64>(screen_scale);
    let area = area.to_logical::<f64>(screen_scale);
    let width = (at.x + size.width).min(origin.x + area.width) - at.x.max(origin.x);
    let height = (at.y + size.height).min(origin.y + area.height) - stage.y.max(origin.y);
    (width >= 50.0 && height >= 50.0).then_some(at)
}

#[cfg(target_os = "macos")]
pub(super) fn reachable_macos_position(
    window: &WebviewWindow,
    saved: Position,
    size: LogicalSize<f64>,
) -> tauri::Result<Option<tauri::LogicalPosition<f64>>> {
    Ok(window.available_monitors()?.iter().find_map(|monitor| {
        let area = monitor.work_area();
        visible_on_screen(
            saved,
            size,
            monitor.scale_factor(),
            area.position,
            area.size,
        )
    }))
}

#[cfg(target_os = "macos")]
pub(super) fn restore_macos_position(
    window: &WebviewWindow,
    saved: Option<Position>,
    size: LogicalSize<f64>,
) -> tauri::Result<()> {
    if let Some(position) = saved {
        if let Some(at) = reachable_macos_position(window, position, size)? {
            return window.set_position(at);
        }
    }
    reset_position(window, size)
}

#[cfg(target_os = "macos")]
pub fn screens_changed(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    // AppKit may have already moved the window. Only rescue an unreachable pet.
    let at = window.outer_position()?;
    let scale = window.scale_factor()?;
    let outer = window.outer_size()?;
    let size = outer.to_logical::<f64>(scale);
    let current = Position {
        x: at.x,
        y: at.y.saturating_add(top_pixels(outer.height as i32)),
        scale: Some(scale),
    };
    if reachable_macos_position(&window, current, size)?.is_none() {
        reset_position(&window, size)?;
    }
    remember_position(app, window.outer_position()?);
    Ok(())
}

#[cfg(not(target_os = "macos"))]
pub(super) fn reachable_position(
    window: &WebviewWindow,
    position: Position,
    size: LogicalSize<f64>,
) -> Option<PhysicalPosition<i32>> {
    window
        .available_monitors()
        .ok()?
        .iter()
        .find_map(|monitor| {
            let area = monitor.work_area();
            let size = size.to_physical::<i32>(monitor.scale_factor());
            let y = position.y.saturating_sub(top_pixels(size.height));
            let margin = (50.0 * monitor.scale_factor()).round() as i32;
            let visible_width = position
                .x
                .saturating_add(size.width)
                .min(area.position.x + area.size.width as i32)
                .saturating_sub(position.x.max(area.position.x));
            let visible_height = y
                .saturating_add(size.height)
                .min(area.position.y + area.size.height as i32)
                .saturating_sub(position.y.max(area.position.y));
            (visible_width >= margin && visible_height >= margin)
                .then_some(PhysicalPosition::new(position.x, y))
        })
}

pub(super) fn reset_position(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> {
    let monitor = window
        .primary_monitor()?
        .or_else(|| window.current_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        let target = bottom_right(&monitor, size);
        #[cfg(target_os = "macos")]
        let target = target.to_logical::<f64>(monitor.scale_factor());
        window.set_position(target)?;
    }
    Ok(())
}

pub(super) fn resize_window(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> {
    #[cfg(any(windows, target_os = "linux"))]
    let old_padding = top_pixels(window.inner_size()?.height as i32);
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::GtkWindowExt;

        let handle = window.clone();
        window.run_on_main_thread(move || match handle.gtk_window() {
            Ok(native) => {
                // GTK uses the default size as a floor for non-resizable windows.
                let width = size.width.round() as i32;
                let height = size.height.round() as i32;
                native.set_default_size(width, height);
                native.resize(width, height);
            }
            Err(error) => eprintln!("failed to resize the GTK pet window: {error}"),
        })?;
    }
    #[cfg(not(target_os = "linux"))]
    window.set_size(size)?;
    if let (Ok(Some(monitor)), Ok(position)) = (window.current_monitor(), window.outer_position()) {
        let area = monitor.work_area();
        let size = size.to_physical::<i32>(monitor.scale_factor());
        // AppKit's `-[NSWindow setContentSize:]` already anchors the bottom edge of
        // the window; Windows and GTK anchor the top-left corner and shift by padding.
        #[cfg(any(windows, target_os = "linux"))]
        let y = position
            .y
            .saturating_add(old_padding - top_pixels(size.height));
        #[cfg(not(any(windows, target_os = "linux")))]
        let y = position.y;
        let target = PhysicalPosition::new(
            position.x.clamp(
                area.position.x,
                area.position.x + (area.size.width as i32 - size.width).max(0),
            ),
            y.clamp(
                area.position.y,
                area.position.y + (area.size.height as i32 - size.height).max(0),
            ),
        );
        if target != position {
            if let Err(error) = window.set_position(target) {
                eprintln!("failed to keep resized pet on screen: {error}");
            }
        }
    }
    Ok(())
}

fn bottom_right(monitor: &Monitor, size: LogicalSize<f64>) -> PhysicalPosition<i32> {
    let area = monitor.work_area();
    let size = size.to_physical::<i32>(monitor.scale_factor());
    let margin = (16.0 * monitor.scale_factor()).round() as i32;
    PhysicalPosition::new(
        area.position.x + (area.size.width as i32 - size.width - margin).max(0),
        area.position.y + (area.size.height as i32 - size.height - margin).max(0),
    )
}

pub fn remember_position(app: &AppHandle, at: PhysicalPosition<i32>) {
    let Some(desktop) = app.try_state::<Desktop>() else {
        return;
    };
    let Some(size) = app
        .get_webview_window("main")
        .and_then(|w| w.inner_size().ok())
    else {
        return;
    };
    let position = Position {
        x: at.x,
        y: at.y.saturating_add(top_pixels(size.height as i32)),
        #[cfg(target_os = "macos")]
        scale: app
            .get_webview_window("main")
            .and_then(|window| window.scale_factor().ok()),
    };
    let mut file = lock_unpoisoned(&desktop.file);
    if file.saved.position == Some(position) {
        return;
    }
    file.saved.position = Some(position);
    schedule_settings_save(app, &mut file);
}
