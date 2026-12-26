//! macOS 14.2+ CoreAudio Process Object playback monitor.
//! Observes `kAudioProcessPropertyIsRunningOutput` only for allowlisted music
//! player processes without creating an audio tap, reading audio samples,
//! reading song titles, or prompting for TCC permissions.

use std::{
    borrow::Cow,
    ffi::{c_char, CStr},
    sync::OnceLock,
};

use tauri::{AppHandle, Emitter};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn pet_music_supported() -> bool;
    fn pet_music_set(enabled: bool, generation: u32);
    fn pet_music_shutdown();
}

pub fn supported() -> bool {
    unsafe { pet_music_supported() }
}

/// Strip Chromium / Electron / CEF helper suffixes from a macOS bundle identifier
/// so audio utility child processes resolve to their parent application bundle ID.
fn normalize_bundle_id(bundle_id: &str) -> String {
    let lowered = bundle_id.trim().to_ascii_lowercase();
    for suffix in [
        ".helper.renderer",
        ".helper.plugin",
        ".helper.alerts",
        ".helper.gpu",
        ".helper.audio",
        ".helper",
    ] {
        if let Some(base) = lowered.strip_suffix(suffix) {
            return base.to_owned();
        }
    }
    lowered
}

fn is_supported_bundle(normalized_bundle: &str) -> bool {
    matches!(
        normalized_bundle,
        "com.apple.music"
            | "com.apple.itunes"
            | "com.spotify.client"
            | "oss.krtirtho.spotube"
            | "dev.alextren.spot"
            | "com.netease.163music"
            | "com.tencent.qqmusicmac"
            | "com.tencent.qqmusic"
            | "com.kugou.mac"
            | "com.kugou.kugoumusic"
            | "cn.kuwo.mac"
            | "com.kuwo.mac"
            | "com.luna.music"
            | "com.electron.yesplaymusic"
            | "com.github.qier222.yesplaymusic"
            | "com.imsyy.splayer"
            | "cn.toside.music.desktop"
            | "sh.cider.genten"
            | "sh.cider.cider"
            | "com.cidercollective.cider"
            | "com.tidal.desktop"
            | "com.foobar2000.mac"
            | "com.swinsian.swinsian"
            | "com.coppertino.vox"
            | "co.brushedtype.doppler-macos"
            | "org.cogx.cog"
            | "com.audirvana.audirvana-studio"
            | "com.audirvana.audirvana"
            | "com.roon.roon"
            | "org.jeffvli.feishin"
    )
}

fn is_excluded_bundle(normalized_bundle: &str) -> bool {
    // Apple Music and iTunes are already matched above; exclude Safari,
    // WebKit GPU/WebContent, Apple TV, QuickTime, Podcasts, FaceTime, etc.
    normalized_bundle.starts_with("com.apple.")
        || matches!(
            normalized_bundle,
            "com.google.chrome"
                | "com.google.chrome.canary"
                | "org.chromium.chromium"
                | "org.mozilla.firefox"
                | "org.mozilla.nightly"
                | "company.thebrowser.browser"
                | "company.thebrowser.dia"
                | "com.microsoft.edgemac"
                | "com.brave.browser"
                | "com.vivaldi.vivaldi"
                | "com.operasoftware.opera"
                | "app.zen-browser.zen"
                | "org.videolan.vlc"
                | "com.colliderli.iina"
                | "io.mpv"
                | "com.movist.movistpro"
        )
}

fn is_supported_app_bundle(app_stem: &str) -> bool {
    matches!(
        app_stem,
        "spotify"
            | "spotube"
            | "neteasemusic"
            | "netease cloud music"
            | "网易云音乐"
            | "qqmusic"
            | "qq音乐"
            | "kugoumusic"
            | "酷狗音乐"
            | "kuwomusic"
            | "酷我音乐"
            | "sodamusic"
            | "汽水音乐"
            | "yesplaymusic"
            | "splayer"
            | "lx music"
            | "lx-music-desktop"
            | "cider"
            | "tidal"
            | "foobar2000"
            | "swinsian"
            | "vox"
            | "doppler"
            | "cog"
            | "audirvana"
            | "audirvana studio"
            | "roon"
            | "feishin"
            | "supersonic"
    )
}

fn is_supported_cli_binary(bin_name: &str) -> bool {
    matches!(
        bin_name,
        "mpd" | "cmus" | "musicfox" | "go-musicfox" | "qcm" | "spotify_player" | "spotify-player"
            | "spotifyd" | "ncspot" | "feeluown"
    )
}

fn is_supported_path(exec_path: &str) -> bool {
    let trimmed = exec_path.trim();
    if trimmed.is_empty() {
        return false;
    }
    // Check the outermost `.app` bundle first so nested `Helper.app` frameworks
    // resolve to the top-level application bundle.
    for segment in trimmed.split('/') {
        let lower = segment.trim().to_ascii_lowercase();
        if let Some(stem) = lower.strip_suffix(".app") {
            return is_supported_app_bundle(stem);
        }
    }
    let Some(binary) = trimmed.rsplit('/').next() else {
        return false;
    };
    is_supported_cli_binary(&binary.trim().to_ascii_lowercase())
}

fn is_music_player(bundle_id: &str, exec_path: &str) -> bool {
    let normalized = normalize_bundle_id(bundle_id);
    if !normalized.is_empty() {
        if is_supported_bundle(&normalized) {
            return true;
        }
        if is_excluded_bundle(&normalized) {
            return false;
        }
    }
    is_supported_path(exec_path)
}

unsafe fn c_str_lossy<'a>(ptr: *const c_char) -> Cow<'a, str> {
    if ptr.is_null() {
        Cow::Borrowed("")
    } else {
        unsafe { CStr::from_ptr(ptr) }.to_string_lossy()
    }
}

#[no_mangle]
pub extern "C" fn pet_music_is_player(
    bundle_id: *const c_char,
    exec_path: *const c_char,
) -> bool {
    let bundle = unsafe { c_str_lossy(bundle_id) };
    let path = unsafe { c_str_lossy(exec_path) };
    is_music_player(&bundle, &path)
}

#[no_mangle]
pub extern "C" fn pet_music_changed(generation: u32, playing: bool) {
    if let Some(app) = APP.get() {
        let _ = app.emit_to("main", "pet-music", (generation, playing));
    }
}

#[derive(Default)]
pub struct MusicMonitor;

impl MusicMonitor {
    pub fn stop(&self) {
        unsafe { pet_music_shutdown() };
    }

    pub fn set_enabled(&self, app: AppHandle, enabled: bool, generation: u32) -> Result<(), String> {
        let _ = APP.set(app);
        unsafe { pet_music_set(enabled, generation) };
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_helper_bundle_ids() {
        assert_eq!(
            normalize_bundle_id("com.spotify.client.helper"),
            "com.spotify.client"
        );
        assert_eq!(
            normalize_bundle_id("com.netease.163music.helper.renderer"),
            "com.netease.163music"
        );
        assert_eq!(
            normalize_bundle_id("com.google.Chrome.helper.plugin"),
            "com.google.chrome"
        );
    }

    #[test]
    fn recognizes_macos_music_players_including_helpers_and_cli() {
        for (bundle, path) in [
            (
                "com.apple.Music",
                "/System/Applications/Music.app/Contents/MacOS/Music",
            ),
            (
                "com.apple.iTunes",
                "/Applications/iTunes.app/Contents/MacOS/iTunes",
            ),
            (
                "com.spotify.client.helper",
                "/Applications/Spotify.app/Contents/Frameworks/Spotify Helper.app/Contents/MacOS/Spotify Helper",
            ),
            (
                "com.netease.163music",
                "/Applications/NeteaseMusic.app/Contents/MacOS/NeteaseMusic",
            ),
            (
                "com.tencent.QQMusicMac",
                "/Applications/QQMusic.app/Contents/MacOS/QQMusic",
            ),
            (
                "com.kugou.mac",
                "/Applications/KuGouMusic.app/Contents/MacOS/KuGouMusic",
            ),
            (
                "com.luna.music",
                "/Applications/汽水音乐.app/Contents/MacOS/SodaMusic",
            ),
            (
                "com.electron.app",
                "/Applications/YesPlayMusic.app/Contents/Frameworks/YesPlayMusic Helper.app/Contents/MacOS/YesPlayMusic Helper",
            ),
            (
                "sh.cider.genten",
                "/Applications/Cider.app/Contents/MacOS/Cider",
            ),
            ("", "/opt/homebrew/bin/mpd"),
            ("", "/opt/homebrew/bin/musicfox"),
            ("", "/usr/local/bin/spotify_player"),
        ] {
            assert!(is_music_player(bundle, path), "bundle={bundle} path={path}");
        }
    }

    #[test]
    fn excludes_browsers_webkit_video_players_and_spoofed_paths() {
        for (bundle, path) in [
            ("", ""),
            (
                "com.apple.Safari",
                "/Applications/Safari.app/Contents/MacOS/Safari",
            ),
            (
                "com.apple.WebKit.GPU",
                "/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.GPU.xpc/Contents/MacOS/com.apple.WebKit.GPU",
            ),
            (
                "com.apple.WebKit.GPU",
                "/Applications/Spotify.app/Contents/MacOS/Spotify",
            ),
            ("com.apple.TV", "/System/Applications/TV.app/Contents/MacOS/TV"),
            (
                "com.apple.QuickTimePlayerX",
                "/System/Applications/QuickTime Player.app/Contents/MacOS/QuickTime Player",
            ),
            (
                "com.google.Chrome.helper",
                "/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper",
            ),
            (
                "org.mozilla.firefox",
                "/Applications/Firefox.app/Contents/MacOS/firefox",
            ),
            (
                "company.thebrowser.Browser",
                "/Applications/Arc.app/Contents/MacOS/Arc",
            ),
            (
                "com.colliderli.iina",
                "/Applications/IINA.app/Contents/MacOS/IINA",
            ),
            (
                "org.videolan.vlc",
                "/Applications/VLC.app/Contents/MacOS/VLC",
            ),
            ("io.mpv", "/opt/homebrew/bin/mpv"),
            ("", "/Applications/Music.app/Contents/MacOS/Music"),
            ("", "/usr/local/bin/spotify-helper"),
        ] {
            assert!(!is_music_player(bundle, path), "bundle={bundle} path={path}");
        }
    }
}
