//! Linux MPRIS2 media playback monitor over the user D-Bus session bus.
//! Observes only playback status for allowlisted desktop music players without
//! capturing audio or reading track metadata.

use std::{collections::HashMap, future::Future, io::Read, path::Path, sync::Mutex, time::Duration};

use futures_lite::{future, StreamExt};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;
use zbus::{
    fdo::{DBusProxy, NameOwnerChanged, PropertiesChanged},
    names::BusName,
    zvariant::{OwnedValue, Value},
    Connection, MatchRule, MessageStream,
};

const MPRIS_PREFIX: &str = "org.mpris.MediaPlayer2.";
const MPRIS_PATH: &str = "/org/mpris/MediaPlayer2";
const MPRIS_ROOT_IFACE: &str = "org.mpris.MediaPlayer2";
const MPRIS_PLAYER_IFACE: &str = "org.mpris.MediaPlayer2.Player";
const DBUS_PROPS_IFACE: &str = "org.freedesktop.DBus.Properties";
const SIGNAL_QUEUE_CAPACITY: usize = 256;
const RPC_TIMEOUT: Duration = Duration::from_millis(600);
const RETRY_DELAY: Duration = Duration::from_secs(15);

fn effective_uid_from_proc_status(status: &str) -> Option<u32> {
    for line in status.lines() {
        if let Some(rest) = line.strip_prefix("Uid:") {
            // Format: Real, Effective, Saved, Filesystem UIDs separated by whitespace.
            return rest.split_whitespace().nth(1)?.parse().ok();
        }
    }
    None
}

pub fn supported() -> bool {
    if let Ok(address) = std::env::var("DBUS_SESSION_BUS_ADDRESS") {
        return !address.is_empty() && zbus::address::Address::session().is_ok();
    }
    if let Ok(runtime_dir) = std::env::var("XDG_RUNTIME_DIR") {
        if !runtime_dir.is_empty() {
            return Path::new(&runtime_dir).join("bus").exists();
        }
    }
    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        if let Some(euid) = effective_uid_from_proc_status(&status) {
            return Path::new(&format!("/run/user/{euid}/bus")).exists();
        }
    }
    false
}

/// Extract the normalized player segment from an MPRIS2 bus name, stripping any
/// `.instance...` suffix used by multi-instance players and Electron apps.
fn mpris_bus_suffix(bus_name: &str) -> Option<&str> {
    let rest = bus_name.strip_prefix(MPRIS_PREFIX)?;
    let base = match rest.find(".instance") {
        Some(index) => {
            let tail = &rest[index + ".instance".len()..];
            if tail.is_empty()
                || tail.starts_with(['_', '-'])
                || tail.as_bytes()[0].is_ascii_digit()
            {
                &rest[..index]
            } else {
                rest
            }
        }
        None => rest,
    };
    (!base.is_empty()).then_some(base)
}

/// Electron-based Linux music players commonly export MPRIS2 under Chromium's
/// `org.mpris.MediaPlayer2.chromium.instance<pid>` bus name. Inspect those
/// candidates further via `DesktopEntry`, `Identity`, or `/proc/<pid>`, while
/// keeping real Chromium/Chrome browsers excluded.
fn is_electron_mpris_candidate(bus_suffix: &str) -> bool {
    bus_suffix.eq_ignore_ascii_case("chromium")
}

fn normalized_basename(raw: &str) -> String {
    let trimmed = raw.trim();
    trimmed
        .strip_suffix(" (deleted)")
        .unwrap_or(trimmed)
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase()
}

/// Normalize an MPRIS2 bus suffix, `DesktopEntry`, `Identity`, or executable path
/// into a canonical supported music player ID. Returns `None` for browsers,
/// video players, and unrecognized applications.
fn player_id(raw: &str) -> Option<&'static str> {
    let base = normalized_basename(raw);
    let name = base
        .strip_suffix(".desktop")
        .or_else(|| base.strip_suffix(".appimage"))
        .unwrap_or(&base);
    match name {
        "cloudmusic"
        | "netease-cloud-music"
        | "netease.cloudmusic"
        | "netease cloud music"
        | "com.netease.cloudmusic"
        | "netease-cloud-music-gtk"
        | "netease-cloud-music-gtk4"
        | "com.gitee.gmg137.neteasecloudmusicgtk4"
        | "go-musicfox"
        | "musicfox"
        | "musicbox"
        | "qcm" => Some("cloudmusic"),
        "yesplaymusic" | "com.github.qier222.yesplaymusic" => Some("yesplaymusic"),
        "splayer" | "com.imsyy.splayer" => Some("splayer"),
        "qqmusic" | "qq music" | "tencent.qqmusic" | "com.qq.music" => Some("qqmusic"),
        "kugou" | "kugoumusic" => Some("kugou"),
        "kwmusic" | "kuwo" => Some("kuwo"),
        "sodamusic" | "com.luna.music" => Some("sodamusic"),
        "lx-music" | "lx-music-desktop" | "lxmusic" | "lx music" | "cn.toside.music.desktop" => {
            Some("lxmusic")
        }
        "feeluown" => Some("feeluown"),
        "spotify"
        | "com.spotify.client"
        | "spotify-player"
        | "spotify_player"
        | "spotifyd"
        | "ncspot"
        | "spot"
        | "dev.alextren.spot"
        | "spotube"
        | "oss.krtirtho.spotube" => Some("spotify"),
        "cider"
        | "sh.cider.genten"
        | "sh.cider.cider"
        | "com.cidercollective.cider"
        | "applemusic"
        | "apple-music"
        | "apple music" => Some("applemusic"),
        "tidal" | "tidal-hifi" | "com.tidal.desktop" => Some("tidal"),
        "gnome-music" | "gnomemusic" | "org.gnome.music" => Some("gnomemusic"),
        "decibels" | "org.gnome.decibels" => Some("decibels"),
        "rhythmbox" | "org.gnome.rhythmbox3" => Some("rhythmbox"),
        "amberol" | "io.bassi.amberol" => Some("amberol"),
        "lollypop" | "org.gnome.lollypop" => Some("lollypop"),
        "g4music" | "com.github.neithern.g4music" | "gapless" => Some("g4music"),
        "elisa" | "org.kde.elisa" => Some("elisa"),
        "audacious" => Some("audacious"),
        "strawberry" | "org.strawberrymusicplayer.strawberry" => Some("strawberry"),
        "clementine" => Some("clementine"),
        "amarok" | "org.kde.amarok" => Some("amarok"),
        "deadbeef" => Some("deadbeef"),
        "cmus" => Some("cmus"),
        "mpd" | "mpdris2" | "mpdris2-rs" | "cantata" => Some("mpd"),
        "fooyin" | "org.fooyin.fooyin" => Some("fooyin"),
        "tauon" | "tauonmb" | "com.github.taiko2k.tauonmb" => Some("tauon"),
        "quodlibet" | "io.github.quodlibet.quodlibet" => Some("quodlibet"),
        "feishin" | "org.jeffvli.feishin" => Some("feishin"),
        "supersonic" => Some("supersonic"),
        "harmonoid" => Some("harmonoid"),
        "museeks" => Some("museeks"),
        "nuclear" => Some("nuclear"),
        "qmmp" => Some("qmmp"),
        "exaile" => Some("exaile"),
        "sayonara" => Some("sayonara"),
        "pragha" => Some("pragha"),
        "gmusicbrowser" => Some("gmusicbrowser"),
        _ => None,
    }
}

/// Inspect NUL-separated `/proc/<pid>/cmdline` when a packaged Electron music app
/// runs under a shared `/usr/lib/electron*/electron /path/to/<player>/app.asar` runtime.
/// Ignores flags (`-*`) and URLs (`*://*`) so opening a music website in a browser
/// can never match.
fn electron_cmdline_player_id(cmdline: &[u8]) -> Option<&'static str> {
    let mut args = cmdline
        .split(|byte| *byte == 0)
        .filter(|arg| !arg.is_empty())
        .filter_map(|arg| std::str::from_utf8(arg).ok());
    let argv0 = args.next()?;
    if let Some(id) = player_id(argv0) {
        return Some(id);
    }
    if !normalized_basename(argv0).starts_with("electron") {
        return None;
    }
    for arg in args {
        let arg = arg.trim();
        if arg.is_empty() || arg.starts_with('-') {
            continue;
        }
        if arg.contains("://") {
            return None;
        }
        for segment in arg.split(['/', '\\']) {
            let stem = segment
                .strip_suffix(".asar")
                .or_else(|| segment.strip_suffix(".js"))
                .unwrap_or(segment);
            if let Some(id) = player_id(stem) {
                return Some(id);
            }
        }
        break;
    }
    None
}

fn is_playing_status(status: &str) -> bool {
    status == "Playing"
}

fn playback_status_from_value(value: &Value<'_>) -> Option<bool> {
    match value {
        Value::Str(status) => Some(is_playing_status(status.as_str())),
        _ => None,
    }
}

#[derive(Debug)]
struct TrackedPlayer {
    owner: String,
    playing: bool,
}

#[derive(Debug, Default)]
struct PlayerRegistry {
    players: HashMap<String, TrackedPlayer>,
}

impl PlayerRegistry {
    fn upsert(&mut self, bus_name: String, owner: String, playing: bool) {
        self.players
            .insert(bus_name, TrackedPlayer { owner, playing });
    }

    fn remove_if_owner(&mut self, bus_name: &str, expected_owner: Option<&str>) {
        let Some(expected) = expected_owner.filter(|owner| !owner.is_empty()) else {
            self.players.remove(bus_name);
            return;
        };
        if self
            .players
            .get(bus_name)
            .is_some_and(|player| player.owner == expected)
        {
            self.players.remove(bus_name);
        }
    }

    fn has_owner(&self, owner: &str) -> bool {
        self.players.values().any(|player| player.owner == owner)
    }

    fn update_owner_status(&mut self, owner: &str, playing: bool) {
        for player in self.players.values_mut() {
            if player.owner == owner {
                player.playing = playing;
            }
        }
    }

    fn any_playing(&self) -> bool {
        self.players.values().any(|player| player.playing)
    }
}

async fn with_rpc_timeout<T>(fut: impl Future<Output = Option<T>>) -> Option<T> {
    tokio::time::timeout(RPC_TIMEOUT, fut).await.ok().flatten()
}

async fn get_string_property(
    conn: &Connection,
    destination: &str,
    interface: &str,
    property: &str,
) -> Option<String> {
    with_rpc_timeout(async {
        let reply = conn
            .call_method(
                Some(destination),
                MPRIS_PATH,
                Some(DBUS_PROPS_IFACE),
                "Get",
                &(interface, property),
            )
            .await
            .ok()?;
        let value: OwnedValue = reply.body().deserialize().ok()?;
        String::try_from(value).ok()
    })
    .await
}

fn process_player_id(pid: u32) -> Option<&'static str> {
    if let Ok(exe) = std::fs::read_link(format!("/proc/{pid}/exe")) {
        if let Some(id) = exe.to_str().and_then(player_id) {
            return Some(id);
        }
    }
    if let Ok(comm) = std::fs::read_to_string(format!("/proc/{pid}/comm")) {
        if let Some(id) = player_id(&comm) {
            return Some(id);
        }
    }
    if let Ok(file) = std::fs::File::open(format!("/proc/{pid}/cmdline")) {
        let mut buf = Vec::with_capacity(512);
        if file.take(4096).read_to_end(&mut buf).is_ok() {
            if let Some(id) = electron_cmdline_player_id(&buf) {
                return Some(id);
            }
        }
    }
    None
}

async fn resolve_player(
    conn: &Connection,
    dbus: &DBusProxy<'_>,
    bus_name: &str,
    owner: &str,
) -> Option<&'static str> {
    let suffix = mpris_bus_suffix(bus_name)?;
    if let Some(id) = player_id(suffix) {
        return Some(id);
    }
    if !is_electron_mpris_candidate(suffix) {
        return None;
    }
    if let Some(entry) = get_string_property(conn, owner, MPRIS_ROOT_IFACE, "DesktopEntry").await {
        if let Some(id) = player_id(&entry) {
            return Some(id);
        }
    }
    if let Some(identity) = get_string_property(conn, owner, MPRIS_ROOT_IFACE, "Identity").await {
        if let Some(id) = player_id(&identity) {
            return Some(id);
        }
    }
    let owner_name = BusName::try_from(owner).ok()?;
    let pid = with_rpc_timeout(async { dbus.get_connection_unix_process_id(owner_name).await.ok() })
        .await?;
    process_player_id(pid)
}

async fn query_playing(conn: &Connection, owner: &str) -> bool {
    get_string_property(conn, owner, MPRIS_PLAYER_IFACE, "PlaybackStatus")
        .await
        .is_some_and(|status| is_playing_status(&status))
}

async fn track_bus_name(
    conn: &Connection,
    dbus: &DBusProxy<'_>,
    registry: &mut PlayerRegistry,
    bus_name: &str,
    old_owner: Option<&str>,
    new_owner: Option<&str>,
) {
    let Some(owner) = new_owner.filter(|value| !value.is_empty()) else {
        registry.remove_if_owner(bus_name, old_owner);
        return;
    };
    if resolve_player(conn, dbus, bus_name, owner).await.is_some() {
        let playing = query_playing(conn, owner).await;
        registry.upsert(bus_name.to_owned(), owner.to_owned(), playing);
    } else {
        registry.remove_if_owner(bus_name, None);
    }
}

enum SignalEvent {
    Owner(Option<zbus::Result<zbus::Message>>),
    Props(Option<zbus::Result<zbus::Message>>),
}

async fn monitor(mut notify: impl FnMut(bool)) -> zbus::Result<()> {
    let conn = Connection::session().await?;
    let dbus = DBusProxy::new(&conn).await?;

    let owner_rule = MatchRule::builder()
        .msg_type(zbus::message::Type::Signal)
        .sender("org.freedesktop.DBus")?
        .interface("org.freedesktop.DBus")?
        .member("NameOwnerChanged")?
        .arg0ns(MPRIS_ROOT_IFACE)?
        .build();
    let mut owner_stream =
        MessageStream::for_match_rule(owner_rule, &conn, Some(SIGNAL_QUEUE_CAPACITY)).await?;

    let props_rule = MatchRule::builder()
        .msg_type(zbus::message::Type::Signal)
        .path(MPRIS_PATH)?
        .interface(DBUS_PROPS_IFACE)?
        .member("PropertiesChanged")?
        .add_arg(MPRIS_PLAYER_IFACE)?
        .build();
    let mut props_stream =
        MessageStream::for_match_rule(props_rule, &conn, Some(SIGNAL_QUEUE_CAPACITY)).await?;

    let names = tokio::time::timeout(Duration::from_secs(2), dbus.list_names())
        .await
        .map_err(|_| zbus::Error::Failure("timed out listing D-Bus session names".into()))??;

    let mut registry = PlayerRegistry::default();
    for name in names {
        let bus_name = name.as_str();
        if mpris_bus_suffix(bus_name).is_none() {
            continue;
        }
        let owner = with_rpc_timeout(async { dbus.get_name_owner(name.as_ref()).await.ok() }).await;
        if let Some(owner) = owner {
            track_bus_name(
                &conn,
                &dbus,
                &mut registry,
                bus_name,
                None,
                Some(owner.as_str()),
            )
            .await;
        }
    }

    let mut last = registry.any_playing();
    notify(last);

    loop {
        let event = future::or(
            async { SignalEvent::Owner(owner_stream.next().await) },
            async { SignalEvent::Props(props_stream.next().await) },
        )
        .await;

        match event {
            SignalEvent::Owner(Some(Ok(msg))) => {
                if let Some(signal) = NameOwnerChanged::from_message(msg) {
                    if let Ok(args) = signal.args() {
                        let old_owner = args.old_owner().as_ref().map(|owner| owner.as_str());
                        let new_owner = args.new_owner().as_ref().map(|owner| owner.as_str());
                        track_bus_name(
                            &conn,
                            &dbus,
                            &mut registry,
                            args.name().as_str(),
                            old_owner,
                            new_owner,
                        )
                        .await;
                    }
                }
            }
            SignalEvent::Props(Some(Ok(msg))) => {
                let sender = msg
                    .header()
                    .sender()
                    .map(|name| name.as_str().to_owned());
                let Some(sender) = sender else {
                    continue;
                };
                if !registry.has_owner(&sender) {
                    continue;
                }
                if let Some(signal) = PropertiesChanged::from_message(msg) {
                    if let Ok(args) = signal.args() {
                        if let Some(playing) = args
                            .changed_properties()
                            .get("PlaybackStatus")
                            .and_then(playback_status_from_value)
                        {
                            registry.update_owner_status(&sender, playing);
                        } else if args
                            .invalidated_properties()
                            .iter()
                            .any(|prop| *prop == "PlaybackStatus")
                        {
                            let playing = query_playing(&conn, &sender).await;
                            registry.update_owner_status(&sender, playing);
                        }
                    }
                }
            }
            SignalEvent::Owner(Some(Err(error))) | SignalEvent::Props(Some(Err(error))) => {
                return Err(error);
            }
            SignalEvent::Owner(None) | SignalEvent::Props(None) => {
                return Err(zbus::Error::Failure(
                    "D-Bus session signal stream ended".into(),
                ));
            }
        }

        let active = registry.any_playing();
        if last != active {
            notify(active);
            last = active;
        }
    }
}

#[derive(Default)]
pub struct MusicMonitor(Mutex<Option<oneshot::Sender<()>>>);

impl MusicMonitor {
    pub fn stop(&self) {
        Self::stop_current(&mut self.0.lock().unwrap_or_else(|e| e.into_inner()));
    }

    pub fn set_enabled(&self, app: AppHandle, enabled: bool, generation: u32) -> Result<(), String> {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        Self::stop_current(&mut current);
        if !enabled {
            return Ok(());
        }
        let (stop_tx, stop_rx) = oneshot::channel();
        tauri::async_runtime::spawn(async move {
            let notify = |playing| {
                let _ = app.emit_to("main", "pet-music", (generation, playing));
            };
            // Racing the entire monitor loop against `stop_rx` cancels in-flight scans
            // and RPCs immediately; dropping the dedicated session Connection closes its
            // socket and releases all D-Bus match rules without extra round-trips.
            let _ = future::or(
                async {
                    let _ = stop_rx.await;
                },
                async {
                    while let Err(error) = monitor(notify).await {
                        notify(false);
                        eprintln!("无法监听系统播放状态: {error}");
                        tokio::time::sleep(RETRY_DELAY).await;
                    }
                },
            )
            .await;
        });
        *current = Some(stop_tx);
        Ok(())
    }

    fn stop_current(current: &mut Option<oneshot::Sender<()>>) {
        if let Some(old) = current.take() {
            let _ = old.send(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_mpris_bus_suffix_and_detects_electron_candidates() {
        assert_eq!(
            mpris_bus_suffix("org.mpris.MediaPlayer2.spotify"),
            Some("spotify")
        );
        assert_eq!(
            mpris_bus_suffix("org.mpris.MediaPlayer2.netease-cloud-music.instance12345"),
            Some("netease-cloud-music")
        );
        assert_eq!(
            mpris_bus_suffix("org.mpris.MediaPlayer2.firefox.instance_1_42"),
            Some("firefox")
        );
        assert_eq!(
            mpris_bus_suffix("org.mpris.MediaPlayer2.chromium.instance9876"),
            Some("chromium")
        );
        assert_eq!(
            mpris_bus_suffix("org.mpris.MediaPlayer2.org.gnome.Music"),
            Some("org.gnome.Music")
        );
        assert!(is_electron_mpris_candidate("chromium"));
        assert!(!is_electron_mpris_candidate("firefox"));
        assert_eq!(mpris_bus_suffix("org.mpris.MediaPlayer2."), None);
        assert_eq!(mpris_bus_suffix("org.freedesktop.DBus"), None);
    }

    #[test]
    fn recognizes_music_players_but_excludes_browsers_and_video_players() {
        assert_eq!(player_id("netease-cloud-music"), Some("cloudmusic"));
        assert_eq!(
            player_id("/opt/netease/netease-cloud-music/netease-cloud-music (deleted)"),
            Some("cloudmusic")
        );
        assert_eq!(
            player_id("com.github.qier222.yesplaymusic.desktop"),
            Some("yesplaymusic")
        );
        assert_eq!(player_id("org.gnome.Music"), Some("gnomemusic"));
        for id in [
            "spotify",
            "com.spotify.client",
            "spotube",
            "qqmusic",
            "QQ Music",
            "YesPlayMusic",
            "splayer",
            "lx-music-desktop",
            "cider",
            "gnome-music",
            "rhythmbox",
            "org.gnome.Rhythmbox3.desktop",
            "amberol",
            "lollypop",
            "elisa",
            "audacious",
            "strawberry",
            "clementine",
            "mpdris2",
            "feeluown",
            "musicfox",
            "fooyin",
            "tauon",
            "feishin",
            "supersonic",
        ] {
            assert!(player_id(id).is_some(), "{id}");
        }
        for id in [
            "",
            "chromium",
            "chrome",
            "google-chrome",
            "firefox",
            "msedge",
            "brave",
            "vivaldi",
            "vlc",
            "mpv",
            "totem",
            "celluloid",
            "plasma-browser-integration",
            "playerctld",
            "spotify-helper",
            "notqqmusic",
            "audacity",
        ] {
            assert!(player_id(id).is_none(), "{id}");
        }
    }

    #[test]
    fn identifies_shared_electron_music_apps_without_matching_browser_urls() {
        assert_eq!(
            electron_cmdline_player_id(
                b"/usr/lib/electron28/electron\0--no-sandbox\0/usr/lib/yesplaymusic/app.asar\0"
            ),
            Some("yesplaymusic")
        );
        assert_eq!(
            electron_cmdline_player_id(
                b"/usr/bin/electron\0/opt/lx-music-desktop/resources/app.asar\0"
            ),
            Some("lxmusic")
        );
        assert_eq!(
            electron_cmdline_player_id(
                b"/usr/lib/chromium/chromium\0https://open.spotify.com/track/123\0"
            ),
            None
        );
        assert_eq!(
            electron_cmdline_player_id(b"/usr/bin/electron\0https://music.163.com\0"),
            None
        );
    }

    #[test]
    fn parses_effective_uid_from_proc_status() {
        let sample =
            "Name:\tyierbubu\nUmask:\t0022\nState:\tS (sleeping)\nUid:\t1000\t1001\t1000\t1000\n";
        assert_eq!(effective_uid_from_proc_status(sample), Some(1001));
    }

    #[test]
    fn tracks_multiple_players_and_ignores_stale_owner_removals() {
        let mut registry = PlayerRegistry::default();
        assert!(!registry.any_playing());

        registry.upsert(
            "org.mpris.MediaPlayer2.spotify".into(),
            ":1.10".into(),
            false,
        );
        registry.upsert(
            "org.mpris.MediaPlayer2.rhythmbox".into(),
            ":1.20".into(),
            false,
        );
        assert!(registry.has_owner(":1.10"));
        assert!(!registry.has_owner(":1.99"));
        assert!(!registry.any_playing());

        registry.update_owner_status(":1.10", true);
        assert!(registry.any_playing());

        // Stale NameOwnerChanged removal for an old unique name must not evict `:1.10`.
        registry.remove_if_owner("org.mpris.MediaPlayer2.spotify", Some(":1.09"));
        assert!(registry.any_playing());

        registry.update_owner_status(":1.20", true);
        registry.update_owner_status(":1.10", false);
        assert!(registry.any_playing());

        registry.remove_if_owner("org.mpris.MediaPlayer2.rhythmbox", Some(":1.20"));
        assert!(!registry.any_playing());
    }

    #[test]
    fn parses_playback_status_values() {
        assert_eq!(playback_status_from_value(&Value::from("Playing")), Some(true));
        assert_eq!(playback_status_from_value(&Value::from("Paused")), Some(false));
        assert_eq!(playback_status_from_value(&Value::from("Stopped")), Some(false));
        assert_eq!(playback_status_from_value(&Value::from(1u32)), None);
    }
}
