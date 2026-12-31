use serde::{Deserialize, Serialize};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
#[cfg(target_os = "linux")]
use tauri::menu::SubmenuBuilder;
use tauri::{
    async_runtime,
    menu::{MenuBuilder, MenuItem},
    tray::TrayIcon,
    App, AppHandle, Emitter, Manager,
};

#[cfg(any(windows, target_os = "macos"))]
use super::destroy_pet_menu;
#[cfg(windows)]
use super::windows_topmost;
use super::{
    flush_settings, lock_unpoisoned,
    positioning::reset_position,
    selection::{
        current_active_selection, dispatch_character_activation, exit_animation_timeout_ms,
        resolve_active_menu_metadata,
    },
    show_settings,
    visibility::{set_visible, sync_pass_through_hover},
    Character, Desktop,
};

#[cfg(target_os = "linux")]
pub(super) fn exclusive_interact_label(character: Character) -> &'static str {
    match character {
        Character::一二 => "补妆",
        Character::布布 => "抠鼻屎",
    }
}

#[cfg(any(target_os = "linux", test))]
pub(super) fn partner_help_label(character: Character, team_active: bool) -> &'static str {
    match (character, team_active) {
        (Character::一二, false) => "让布布帮忙",
        (Character::一二, true) => "让布布先撤",
        (Character::布布, false) => "让一二帮忙",
        (Character::布布, true) => "让一二先撤",
    }
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(super) fn visibility_label(visible: bool) -> &'static str {
    if visible {
        "隐藏桌宠"
    } else {
        "显示桌宠"
    }
}

fn pause_label(paused: bool) -> &'static str {
    if paused {
        "恢复键鼠响应"
    } else {
        "暂停键鼠响应"
    }
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(super) fn click_through_label(enabled: bool) -> &'static str {
    if enabled {
        "关闭鼠标穿透"
    } else {
        "开启鼠标穿透"
    }
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(super) struct TrayItems {
    settings: MenuItem<tauri::Wry>,
    reset: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
    pub(super) visibility: MenuItem<tauri::Wry>,
    pause: MenuItem<tauri::Wry>,
    pub(super) click_through: MenuItem<tauri::Wry>,
}

#[cfg(target_os = "linux")]
pub(super) struct ContextMenu {
    pub(super) menu: tauri::menu::Menu<tauri::Wry>,
    pub(super) pause: MenuItem<tauri::Wry>,
    pub(super) click_through: MenuItem<tauri::Wry>,
}

#[cfg(target_os = "linux")]
pub(super) fn rebuild_linux_context_menu(app: &AppHandle, desktop: &Desktop) -> tauri::Result<()> {
    let meta = resolve_active_menu_metadata(desktop);
    let lang = meta.language;
    let paused = desktop.paused.load(Ordering::Relaxed);
    let click_through_enabled = desktop.click_through.load(Ordering::Relaxed);
    let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
    let switch_character = item("switch-character", &meta.switch_label)?;
    let pause = item("pause-input", lang.text(pause_label(paused)))?;
    let click_through = item(
        "click-through",
        lang.text(click_through_label(click_through_enabled)),
    )?;

    let mut builder = MenuBuilder::new(app)
        .text("settings", lang.text("设置…"))
        .separator()
        .items(&[&switch_character]);

    if meta.is_builtin {
        let character = Character::from_selection(&meta.selection).unwrap_or_default();
        let team_active = desktop.team_active.load(Ordering::Relaxed);
        let partner_present = desktop.partner_present.load(Ordering::Relaxed);
        let partner_help = item(
            if team_active {
                "partner-leave"
            } else {
                "partner-help"
            },
            lang.text(partner_help_label(character, team_active)),
        )?;
        let exclusive_interact = item(
            "interact-exclusive",
            lang.text(exclusive_interact_label(character)),
        )?;
        let eat_menu = SubmenuBuilder::new(app, lang.text("吃点啥"))
            .text("interact-noodle", lang.text("吃泡面"))
            .text("interact-drumstick", lang.text("吃鸡腿"))
            .text("interact-cookie", lang.text("吃饼干"))
            .build()?;
        let drink_menu = SubmenuBuilder::new(app, lang.text("喝点啥"))
            .text("interact-tea", lang.text("喝热茶"))
            .text("interact-boba", lang.text("喝珍珠奶茶"))
            .text("interact-cola", lang.text("喝可乐"))
            .build()?;
        let head_stack = MenuItem::with_id(
            app,
            "interact-head-stack",
            lang.text("叠叠乐"),
            !partner_present,
            None::<&str>,
        )?;
        let partner_action = match character {
            Character::布布 => MenuItem::with_id(
                app,
                "interact-nuzzle",
                lang.text("贴贴"),
                !partner_present,
                None::<&str>,
            )?,
            Character::一二 => MenuItem::with_id(
                app,
                "interact-cheek-kiss",
                lang.text("亲亲"),
                !partner_present,
                None::<&str>,
            )?,
        };
        let do_menu = SubmenuBuilder::new(app, lang.text("做点啥"))
            .items(&[&head_stack, &partner_action])
            .text("interact-cheek-rub", lang.text("揉脸"))
            .text("interact-stretch", lang.text("伸懒腰"))
            .text("interact-whistle", lang.text("吹口哨"))
            .items(&[&exclusive_interact])
            .build()?;
        let work_menu = SubmenuBuilder::new(app, lang.text("工作态"))
            .text("interact-ai-think", lang.text("托腮思考"))
            .text("interact-ai-type", lang.text("专注敲键"))
            .text("interact-ai-raise", lang.text("举爪提醒"))
            .text("interact-ai-celebrate", lang.text("开心庆祝"))
            .text("interact-ai-crazy", lang.text("懊恼抓狂"))
            .build()?;
        let interact_menu = SubmenuBuilder::new(app, lang.text("互动"))
            .items(&[&eat_menu, &drink_menu, &do_menu, &work_menu])
            .build()?;
        builder = builder.items(&[&partner_help, &interact_menu]);
    } else if !meta.menu_actions.is_empty() {
        let mut sub = SubmenuBuilder::new(app, lang.text("互动"));
        for action in &meta.menu_actions {
            let item_id = format!("act:{}:{}", meta.selection_version, action.id);
            sub = sub.text(item_id, &action.label);
        }
        let interact_menu = sub.build()?;
        builder = builder.items(&[&interact_menu]);
    }

    let context_menu = builder
        .text("visibility", lang.text("隐藏桌宠"))
        .items(&[&pause, &click_through])
        .separator()
        .text("quit", lang.text("退出"))
        .build()?;
    *lock_unpoisoned(&desktop.context_menu) = Some(ContextMenu {
        menu: context_menu,
        pause,
        click_through,
    });
    Ok(())
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(super) fn setup_tray(app: &App, tray: &TrayIcon) -> tauri::Result<()> {
    let desktop = app.state::<Desktop>();
    let lang = desktop.language();
    let item =
        |id: &str, label: &str| MenuItem::with_id(app, id, lang.text(label), true, None::<&str>);
    let items = TrayItems {
        settings: item("settings", "设置…")?,
        visibility: item(
            "visibility",
            visibility_label(desktop.visible.load(Ordering::Relaxed)),
        )?,
        pause: item(
            "pause-input",
            pause_label(desktop.paused.load(Ordering::Relaxed)),
        )?,
        click_through: item(
            "click-through",
            click_through_label(desktop.click_through.load(Ordering::Relaxed)),
        )?,
        reset: item("reset-position", "重置位置")?,
        quit: item("quit", "退出")?,
    };
    let menu = MenuBuilder::new(app)
        .items(&[&items.settings])
        .separator()
        .items(&[
            &items.visibility,
            &items.pause,
            &items.click_through,
            &items.reset,
        ])
        .separator()
        .items(&[&items.quit])
        .build()?;
    tray.set_menu(Some(menu))?;
    let _ = tray.set_tooltip(Some(lang.text("一二和布布")));
    let _ = desktop.tray_items.set(items);
    Ok(())
}

// Update the existing tray items in place. The pet may be hidden or paused.
pub(super) fn refresh_language(app: &AppHandle, desktop: &Desktop) {
    let lang = desktop.language();
    if let Some(items) = desktop.tray_items.get() {
        let visible = desktop.visible.load(Ordering::Relaxed);
        let paused = desktop.paused.load(Ordering::Relaxed);
        let through = desktop.click_through.load(Ordering::Relaxed);
        for (item, label) in [
            (&items.settings, "设置…"),
            (&items.visibility, visibility_label(visible)),
            (&items.pause, pause_label(paused)),
            (&items.click_through, click_through_label(through)),
            (&items.reset, "重置位置"),
            (&items.quit, "退出"),
        ] {
            if let Err(error) = item.set_text(lang.text(label)) {
                eprintln!("failed to translate tray item: {error}");
            }
        }
    }
    if let Some(tray) = app.tray_by_id("pet-tray") {
        let _ = tray.set_tooltip(Some(lang.text("一二和布布")));
    }
    for config in &app.config().app.windows {
        if let Some(window) = app.get_webview_window(&config.label) {
            let _ = window.set_title(lang.text(&config.title));
        }
    }
    #[cfg(target_os = "linux")]
    if let Err(error) = rebuild_linux_context_menu(app, desktop) {
        eprintln!("failed to translate context menu: {error}");
    }
    #[cfg(target_os = "macos")]
    crate::dock_menu::set_language(lang);
}

#[cfg(target_os = "linux")]
pub(super) fn setup_context_menu(app: &App) -> tauri::Result<()> {
    let desktop = app.state::<Desktop>();
    rebuild_linux_context_menu(app.handle(), &desktop)
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
fn parse_dynamic_menu_action_id(id: &str) -> Option<(u64, String)> {
    let rest = id.strip_prefix("act:")?;
    let (ver_str, action_id) = rest.split_once(':')?;
    let version = ver_str.parse::<u64>().ok()?;
    if action_id.is_empty() {
        return None;
    }
    Some((version, action_id.to_string()))
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(super) fn menu_action_for_id(
    id: &str,
    visible: bool,
    paused: bool,
    click_through: bool,
    character: Character,
) -> Option<MenuAction> {
    if let Some((selection_version, action_id)) = parse_dynamic_menu_action_id(id) {
        return Some(MenuAction::InteractAction {
            action_id,
            selection_version,
        });
    }
    Some(match id {
        "settings" => MenuAction::Settings,
        "switch-character" => MenuAction::SwitchCharacter,
        "partner-help" => MenuAction::PartnerHelp,
        "partner-leave" => MenuAction::PartnerLeave,
        "interact-noodle" => MenuAction::Interact(PetInteraction::Noodle),
        "interact-drumstick" => MenuAction::Interact(PetInteraction::Drumstick),
        "interact-cookie" => MenuAction::Interact(PetInteraction::Cookie),
        "interact-tea" => MenuAction::Interact(PetInteraction::Tea),
        "interact-boba" => MenuAction::Interact(PetInteraction::Boba),
        "interact-cola" => MenuAction::Interact(PetInteraction::Cola),
        "interact-cheek-rub" => MenuAction::Interact(PetInteraction::CheekRub),
        "interact-stretch" => MenuAction::Interact(PetInteraction::Stretch),
        "interact-whistle" => MenuAction::Interact(PetInteraction::Whistle),
        "interact-ai-think" => MenuAction::Interact(PetInteraction::AiThink),
        "interact-ai-type" => MenuAction::Interact(PetInteraction::AiType),
        "interact-ai-raise" => MenuAction::Interact(PetInteraction::AiRaise),
        "interact-ai-celebrate" => MenuAction::Interact(PetInteraction::AiCelebrate),
        "interact-ai-crazy" => MenuAction::Interact(PetInteraction::AiCrazy),
        "interact-head-stack" => MenuAction::Interact(PetInteraction::HeadStack),
        "interact-cheek-kiss" if character == Character::一二 => {
            MenuAction::Interact(PetInteraction::CheekKiss)
        }
        "interact-nuzzle" if character == Character::布布 => {
            MenuAction::Interact(PetInteraction::Nuzzle)
        }
        "interact-exclusive" => match character {
            Character::一二 => MenuAction::Interact(PetInteraction::Makeup),
            Character::布布 => MenuAction::Interact(PetInteraction::NosePick),
        },
        "visibility" if visible => MenuAction::Hide,
        "visibility" => MenuAction::Show,
        "pause-input" if paused => MenuAction::Resume,
        "pause-input" => MenuAction::Pause,
        "click-through" if click_through => MenuAction::DisablePassThrough,
        "click-through" => MenuAction::EnablePassThrough,
        "reset-position" => MenuAction::Reset,
        "quit" => MenuAction::Quit,
        _ => return None,
    })
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(super) fn handle_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let desktop = app.state::<Desktop>();
    let id = event.id().as_ref();
    let character = if matches!(
        id,
        "interact-exclusive" | "interact-nuzzle" | "interact-cheek-kiss"
    ) {
        lock_unpoisoned(&desktop.file).saved.preferences.character
    } else {
        Character::default()
    };
    let Some(action) = menu_action_for_id(
        id,
        desktop.visible.load(Ordering::Relaxed),
        desktop.paused.load(Ordering::Relaxed),
        desktop.click_through.load(Ordering::Relaxed),
        character,
    ) else {
        return;
    };
    if let Err(error) = run_menu_action(app, action) {
        eprintln!("failed to apply menu action: {error}");
    }
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PetInteraction {
    Noodle,
    Drumstick,
    Cookie,
    Tea,
    Boba,
    Cola,
    CheekRub,
    Stretch,
    Whistle,
    AiThink,
    AiType,
    AiRaise,
    AiCelebrate,
    AiCrazy,
    HeadStack,
    Nuzzle,
    CheekKiss,
    Makeup,
    NosePick,
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MenuAction {
    Settings,
    SwitchCharacter,
    PartnerHelp,
    PartnerLeave,
    Interact(PetInteraction),
    InteractAction {
        #[serde(rename = "actionId")]
        action_id: String,
        #[serde(rename = "selectionVersion")]
        selection_version: u64,
    },
    Hide,
    Show,
    Pause,
    Resume,
    EnablePassThrough,
    DisablePassThrough,
    Reset,
    Quit,
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetInteractPayload {
    action_id: String,
    version: u64,
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub fn run_menu_action(app: &AppHandle, action: MenuAction) -> Result<(), String> {
    let desktop = app.state::<Desktop>();
    if matches!(action, MenuAction::Quit) {
        static EXITING: AtomicBool = AtomicBool::new(false);
        if !EXITING.swap(true, Ordering::Relaxed) {
            desktop.request_seq.fetch_add(1, Ordering::Relaxed);
            *lock_unpoisoned(&desktop.pending_selection) = None;
            *lock_unpoisoned(&desktop.activating_selection) = None;
            #[cfg(any(windows, target_os = "macos"))]
            {
                let menu_app = app.clone();
                async_runtime::spawn_blocking(move || destroy_pet_menu(&menu_app));
            }
            let active_selection = current_active_selection(&desktop);
            let Some(exit_timeout_ms) =
                exit_animation_timeout_ms(&active_selection, &desktop.pack_store)
            else {
                if desktop.visible.load(Ordering::Relaxed) {
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.emit("pet-exit", ());
                    }
                }
                flush_settings(app);
                app.exit(0);
                return Ok(());
            };
            if let Some(window) = app.get_webview_window("main") {
                if !desktop.visible.load(Ordering::Relaxed) {
                    let _ = set_visible(&window, &desktop, true);
                } else {
                    let _ = window.show();
                }
                let _ = window.emit("pet-exit", ());
            }
            let handle = app.clone();
            let notify = desktop.exit_notify.clone();
            async_runtime::spawn(async move {
                let _ =
                    tokio::time::timeout(Duration::from_millis(exit_timeout_ms), notify.notified())
                        .await;
                flush_settings(&handle);
                handle.exit(0);
            });
        }
        return Ok(());
    }
    if matches!(action, MenuAction::SwitchCharacter) {
        let meta = resolve_active_menu_metadata(&desktop);
        dispatch_character_activation(app, &desktop, meta.partner_selection)
            .map_err(|err| err.message)?;
        return Ok(());
    }
    let window = app.get_webview_window("main").ok_or("找不到桌宠窗口")?;
    let apply = || -> tauri::Result<()> {
        match action {
            MenuAction::Settings => {
                let app = app.clone();
                async_runtime::spawn(async move {
                    let opened = async_runtime::spawn_blocking(move || show_settings(&app))
                        .await
                        .map_err(|error| error.to_string())
                        .and_then(|res| res.map_err(|error| error.to_string()));
                    if let Err(error) = opened {
                        eprintln!("打开设置失败: {error}");
                    }
                });
            }
            MenuAction::SwitchCharacter => unreachable!(),
            MenuAction::PartnerHelp => {
                window.emit("pet-partner-help", true)?;
            }
            MenuAction::PartnerLeave => {
                window.emit("pet-partner-help", false)?;
            }
            MenuAction::Interact(interaction) => {
                if desktop.partner_present.load(Ordering::Relaxed)
                    && matches!(
                        interaction,
                        PetInteraction::HeadStack
                            | PetInteraction::CheekKiss
                            | PetInteraction::Nuzzle
                    )
                {
                    return Ok(());
                }
                window.emit("pet-interact", interaction)?;
            }
            MenuAction::InteractAction {
                action_id,
                selection_version,
            } => {
                let current_version = desktop.selection_version.load(Ordering::Relaxed);
                if selection_version == current_version {
                    window.emit(
                        "pet-interact",
                        PetInteractPayload {
                            action_id,
                            version: current_version,
                        },
                    )?;
                }
            }
            MenuAction::Hide | MenuAction::Show => {
                set_visible(&window, &desktop, matches!(action, MenuAction::Show))?;
            }
            MenuAction::Pause | MenuAction::Resume => {
                let paused = matches!(action, MenuAction::Pause);
                let label = desktop.language().text(pause_label(paused));
                desktop.paused.store(paused, Ordering::Relaxed);
                let _ = window.emit("pet-input-enabled", desktop.input_enabled());
                if let Some(items) = desktop.tray_items.get() {
                    items.pause.set_text(label)?;
                }
                #[cfg(target_os = "linux")]
                if let Some(context_menu) = lock_unpoisoned(&desktop.context_menu).as_ref() {
                    context_menu.pause.set_text(label)?;
                }
            }
            MenuAction::EnablePassThrough | MenuAction::DisablePassThrough => {
                let enabled = matches!(action, MenuAction::EnablePassThrough);
                window.set_ignore_cursor_events(enabled)?;
                #[cfg(windows)]
                {
                    windows_topmost::ensure_tool_window_style(&window);
                    if desktop.always_on_top.load(Ordering::Relaxed)
                        && desktop.visible.load(Ordering::Relaxed)
                    {
                        windows_topmost::reassert_topmost(&window);
                    }
                }
                desktop.click_through.store(enabled, Ordering::Relaxed);
                let label = desktop.language().text(click_through_label(enabled));
                if let Some(items) = desktop.tray_items.get() {
                    items.click_through.set_text(label)?;
                }
                #[cfg(target_os = "linux")]
                if let Some(context_menu) = lock_unpoisoned(&desktop.context_menu).as_ref() {
                    context_menu.click_through.set_text(label)?;
                }
                sync_pass_through_hover(app);
                let mut file = lock_unpoisoned(&desktop.file);
                let previous = file.saved.click_through;
                if previous != enabled {
                    file.saved.click_through = enabled;
                    if let Err(error) = file.save() {
                        file.saved.click_through = previous;
                        return Err(error.into());
                    }
                    if let Some(task) = file.pending_save.take() {
                        task.abort();
                    }
                }
            }
            MenuAction::Reset => {
                let scale = lock_unpoisoned(&desktop.file).saved.preferences.scale;
                reset_position(&window, desktop.size(scale))?;
                set_visible(&window, &desktop, true)?;
            }
            MenuAction::Quit => unreachable!(),
        }
        Ok(())
    };
    apply().map_err(|e| e.to_string())
}
