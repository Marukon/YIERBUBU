use super::{Desktop, TrayIconStyle};
use std::sync::atomic::Ordering;
use tauri::{image::Image, AppHandle, Manager};

const COLOR: Image<'static> = tauri::include_image!("icons/yier-tray.png");

fn icon(style: TrayIconStyle, dark: bool, macos: bool) -> (Image<'static>, bool) {
    if style == TrayIconStyle::Color {
        return (COLOR, false);
    }
    // Both variants are single-color masks. AppKit supplies its own tint.
    let ink = if macos {
        0
    } else if dark {
        255
    } else {
        56
    };
    // The brown strokes are RGB(72, 36, 28). Fur and blush both have red 255,
    // so using red drops the blush while keeping the original antialiasing.
    const RANGE: u32 = 255 - 72;
    let mut rgba = COLOR.rgba().to_vec();
    for pixel in rgba.as_chunks_mut::<4>().0 {
        let line = 255 - u32::from(pixel[0]).max(72);
        pixel[3] = ((u32::from(pixel[3]) * line + RANGE / 2) / RANGE) as u8;
        pixel[..3].fill(ink);
    }
    (Image::new_owned(rgba, COLOR.width(), COLOR.height()), macos)
}

pub(super) fn apply(app: &AppHandle, style: TrayIconStyle) -> Result<bool, String> {
    let tray = app.tray_by_id("pet-tray").ok_or("Missing pet tray")?;
    let dark = app.state::<Desktop>().dark_tray.load(Ordering::Acquire);
    let (image, template) = icon(style, dark, cfg!(target_os = "macos"));
    // On macOS setting both properties at once avoids flashing an untinted mask.
    tray.set_icon_with_as_template(Some(image), template)
        .map_err(|e| e.to_string())?;
    Ok(dark)
}

pub(super) fn setup(app: &AppHandle, window: &tauri::WebviewWindow, style: TrayIconStyle) {
    #[cfg(windows)]
    let dark = windows_theme::observe(app, window);
    #[cfg(target_os = "linux")]
    let dark = linux_theme::observe(app);
    #[cfg(not(windows))]
    let _ = window;
    // On macOS the same template follows the menu bar without a theme listener.
    #[cfg(any(windows, target_os = "linux"))]
    app.state::<Desktop>()
        .dark_tray
        .store(dark, Ordering::Release);

    // The configured tray already has the color icon. Keep it if replacement fails.
    if style == TrayIconStyle::Monochrome {
        if let Err(error) = apply(app, style) {
            eprintln!("failed to restore tray icon: {error}");
        }
    }
}

#[cfg(any(windows, target_os = "linux"))]
fn theme_changed(app: &AppHandle, dark: bool) {
    let desktop = app.state::<Desktop>();
    if desktop.dark_tray.swap(dark, Ordering::AcqRel) == dark {
        return;
    }
    let style = super::lock_unpoisoned(&desktop.file)
        .saved
        .preferences
        .tray_icon_style;
    if style == TrayIconStyle::Monochrome {
        if let Err(error) = apply(app, style) {
            eprintln!("failed to update tray theme: {error}");
        }
    }
}

#[cfg(windows)]
mod windows_theme {
    use std::sync::OnceLock;
    use tauri::{AppHandle, WebviewWindow};
    use windows::{
        core::{w, PCWSTR},
        Win32::{
            Foundation::{HWND, LPARAM, LRESULT, WPARAM},
            System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD},
            UI::{
                Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
                WindowsAndMessaging::{WM_NCDESTROY, WM_SETTINGCHANGE, WM_THEMECHANGED},
            },
        },
    };

    static APP: OnceLock<AppHandle> = OnceLock::new();

    // Windows lets the taskbar and app windows use different color modes.
    fn dark_taskbar() -> Option<bool> {
        let mut light = 0u32;
        let mut size = std::mem::size_of_val(&light) as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
                w!("SystemUsesLightTheme"),
                RRF_RT_REG_DWORD,
                None,
                Some((&mut light as *mut u32).cast()),
                Some(&mut size),
            )
        };
        status.is_ok().then_some(light == 0)
    }

    pub(super) fn is_theme_setting_change(lp: LPARAM) -> bool {
        if lp.0 == 0 {
            return true;
        }
        // SAFETY: For WM_SETTINGCHANGE on a Unicode window, a non-null LPARAM
        // points to a NUL-terminated UTF-16 area name during this message.
        unsafe { PCWSTR::from_raw(lp.0 as *const u16).to_string() }.is_ok_and(|area| {
            area.eq_ignore_ascii_case("ImmersiveColorSet")
                || area.eq_ignore_ascii_case("WindowsThemeElement")
        })
    }

    fn schedule_theme_sync(app: &AppHandle, fallback_dark: Option<bool>) {
        // run_on_main_thread executes inline when already on the main thread,
        // so hop via async_runtime to defer shell calls past the broadcast.
        let handle = app.clone();
        tauri::async_runtime::spawn(async move {
            let main_handle = handle.clone();
            let _ = handle.run_on_main_thread(move || {
                if let Some(dark) = dark_taskbar().or(fallback_dark) {
                    super::theme_changed(&main_handle, dark);
                }
            });
        });
    }

    pub(super) fn observe(app: &AppHandle, window: &WebviewWindow) -> bool {
        let _ = APP.set(app.clone());
        // Setup runs on the thread that owns the main HWND.
        let installed = window
            .hwnd()
            .is_ok_and(|hwnd| unsafe { SetWindowSubclass(hwnd, Some(on_message), 1, 0).as_bool() });
        if !installed {
            eprintln!("failed to observe Windows taskbar settings");
        }
        let handle = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::ThemeChanged(theme) = event {
                schedule_theme_sync(&handle, Some(*theme == tauri::Theme::Dark));
            }
        });
        dark_taskbar().unwrap_or_else(|| window.theme().ok() == Some(tauri::Theme::Dark))
    }

    unsafe extern "system" fn on_message(
        hwnd: HWND,
        msg: u32,
        wp: WPARAM,
        lp: LPARAM,
        id: usize,
        _: usize,
    ) -> LRESULT {
        match msg {
            WM_SETTINGCHANGE if is_theme_setting_change(lp) => {
                if let Some(app) = APP.get() {
                    schedule_theme_sync(app, None);
                }
            }
            WM_THEMECHANGED => {
                if let Some(app) = APP.get() {
                    schedule_theme_sync(app, None);
                }
            }
            WM_NCDESTROY => {
                let _ = unsafe { RemoveWindowSubclass(hwnd, Some(on_message), id) };
            }
            _ => {}
        }
        unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
    }
}

#[cfg(target_os = "linux")]
mod linux_theme {
    use gtk::{prelude::GtkSettingsExt, Settings};
    use tauri::AppHandle;

    fn dark_panel(settings: &Settings) -> bool {
        // Tao mirrors the XDG appearance portal into GTK's dark preference.
        // Desktops without the portal can switch GTK themes directly.
        settings.is_gtk_application_prefer_dark_theme()
            || settings.gtk_theme_name().is_some_and(|name| {
                let name = name.to_ascii_lowercase();
                name.contains("dark") || name == "highcontrastinverse"
            })
    }

    pub(super) fn observe(app: &AppHandle) -> bool {
        let Some(settings) = Settings::default() else {
            return false;
        };
        let handle = app.clone();
        settings.connect_gtk_application_prefer_dark_theme_notify(move |settings| {
            super::theme_changed(&handle, dark_panel(settings));
        });
        let handle = app.clone();
        settings.connect_gtk_theme_name_notify(move |settings| {
            super::theme_changed(&handle, dark_panel(settings));
        });
        dark_panel(&settings)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn light_and_dark_line_art_share_the_same_mask() {
        let (light, _) = icon(TrayIconStyle::Monochrome, false, false);
        let (dark, _) = icon(TrayIconStyle::Monochrome, true, false);
        for (light_pixel, dark_pixel) in light
            .rgba()
            .as_chunks::<4>()
            .0
            .iter()
            .zip(dark.rgba().as_chunks::<4>().0)
        {
            assert_eq!(*light_pixel, [56, 56, 56, dark_pixel[3]]);
            assert_eq!(dark_pixel[..3], [255; 3]);
        }
    }

    #[test]
    fn dark_line_art_keeps_white_ears_outline_and_features_without_blush() {
        assert_eq!((COLOR.width(), COLOR.height()), (64, 64));
        let (dark, _) = icon(TrayIconStyle::Monochrome, true, false);
        let pixel = |x: usize, y: usize| {
            let start = 4 * (y * 64 + x);
            &dark.rgba()[start..start + 4]
        };
        for (x, y) in [(0, 0), (32, 24), (13, 48), (50, 48)] {
            assert_eq!(pixel(x, y)[3], 0, "transparent at {x},{y}");
        }
        for (x, y) in [
            (10, 12),
            (53, 12),
            (3, 36),
            (32, 56),
            (21, 42),
            (41, 42),
            (31, 44),
        ] {
            assert_eq!(pixel(x, y), [255; 4], "white stroke at {x},{y}");
        }
    }

    #[test]
    fn only_macos_line_art_uses_a_template_in_both_themes() {
        for dark in [false, true] {
            for macos in [false, true] {
                let (color, template) = icon(TrayIconStyle::Color, dark, macos);
                assert!(!template);
                assert_eq!(color.rgba(), COLOR.rgba());
            }
            let (native, template) = icon(TrayIconStyle::Monochrome, dark, true);
            let (other, other_template) = icon(TrayIconStyle::Monochrome, dark, false);
            assert!(template);
            assert!(!other_template);
            for (mac, pixel) in native
                .rgba()
                .as_chunks::<4>()
                .0
                .iter()
                .zip(other.rgba().as_chunks::<4>().0)
            {
                assert_eq!(*mac, [0, 0, 0, pixel[3]]);
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn windows_setting_change_filter_matches_theme_broadcasts_only() {
        use windows::Win32::Foundation::LPARAM;

        assert!(windows_theme::is_theme_setting_change(LPARAM(0)));
        for (name, expected) in [
            ("ImmersiveColorSet", true),
            ("immersivecolorset", true),
            ("WindowsThemeElement", true),
            ("Environment", false),
            ("intl", false),
        ] {
            let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
            assert_eq!(
                windows_theme::is_theme_setting_change(LPARAM(wide.as_ptr() as isize)),
                expected,
                "{name}"
            );
        }
    }
}
