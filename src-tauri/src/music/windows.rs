//! Windows media sessions. Keep WinRT calls and event unregistration off the UI thread.
mod output;

use self::output::OutputMonitor;
use std::sync::{mpsc, Mutex};
use tauri::{AppHandle, Emitter};
use windows::{
    core::{Result as WinResult, HSTRING},
    Foundation::{Metadata::ApiInformation, TypedEventHandler},
    Media::{
        Control::{
            GlobalSystemMediaTransportControlsSession as Session,
            GlobalSystemMediaTransportControlsSessionManager as Sessions,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
        },
        MediaPlaybackType,
    },
    Win32::{
        Media::Audio::{AudioSessionStateActive, IAudioSessionControl},
        System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    },
};

pub fn supported() -> bool {
    ApiInformation::IsTypePresent(&HSTRING::from(
        "Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager",
    ))
    .unwrap_or(false)
}

// Desktop players can use either an executable path or an explicit app ID.
// Packaged apps have a package family followed by ! and an application ID.
fn player_id(id: &str) -> Option<&'static str> {
    let id = id
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let name = id.strip_suffix(".exe").unwrap_or(&id);
    match name.split_once('!').map_or(name, |(family, _)| family) {
        "cloudmusic" | "netease.cloudmusic" | "1f8b0f94.122165ae053f_j2p0p5q0044a6" => {
            Some("cloudmusic")
        }
        "qqmusic" | "tencent.qqmusic" => Some("qqmusic"),
        "kugou" | "kugoumusic" => Some("kugou"),
        "kwmusic" | "kuwo" => Some("kuwo"),
        "spotify" | "spotifyab.spotifymusic_zpdnekdrzrea0" => Some("spotify"),
        "applemusic" | "appleinc.applemusic_nzyj5cx40ttqa" => Some("applemusic"),
        "itunes" => Some("itunes"),
        // Soda Music currently reports the localized desktop AUMID "汽水音乐".
        // Keep the executable and common ASCII variants for builds that expose
        // the process name instead of the localized AUMID.
        "汽水音乐" | "sodamusic" | "sodamusic.exe" | "soda.music" => Some("sodamusic"),
        _ => None,
    }
}

fn playing(session: &Session) -> WinResult<bool> {
    let info = session.GetPlaybackInfo()?;
    let kind = info.PlaybackType().and_then(|value| value.Value()).ok();
    Ok(info.PlaybackStatus()? == Status::Playing
        && !matches!(
            kind,
            Some(MediaPlaybackType::Video | MediaPlaybackType::Image)
        ))
}

enum Change {
    Sessions,
    Playback,
    Devices,
    NewSession,
    Stop,
}

struct Subscription {
    player: &'static str,
    session: Session,
    token: i64,
}

impl Drop for Subscription {
    fn drop(&mut self) {
        let _ = self.session.RemovePlaybackInfoChanged(self.token);
    }
}

fn subscribe(manager: &Sessions, tx: &mpsc::Sender<Change>) -> WinResult<Vec<Subscription>> {
    let sessions = manager.GetSessions()?;
    let mut watched = Vec::new();
    for i in 0..sessions.Size()? {
        let Ok(session) = sessions.GetAt(i) else {
            continue;
        };
        let Ok(id) = session.SourceAppUserModelId() else {
            continue;
        };
        let Some(player) = player_id(&id.to_string_lossy()) else {
            continue;
        };
        let send = tx.clone();
        if let Ok(token) = session.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
            let _ = send.send(Change::Playback);
            Ok(())
        })) {
            watched.push(Subscription {
                player,
                session,
                token,
            });
        }
    }
    Ok(watched)
}

fn monitor(
    tx: &mpsc::Sender<Change>,
    rx: &mpsc::Receiver<Change>,
    mut notify: impl FnMut(bool),
) -> WinResult<()> {
    let manager = Sessions::RequestAsync()?.join()?;
    let send = tx.clone();
    let token = manager.SessionsChanged(&TypedEventHandler::new(move |_, _| {
        let _ = send.send(Change::Sessions);
        Ok(())
    }))?;
    let mut devices: Option<OutputMonitor> = None;
    let mut output: Option<IAudioSessionControl> = None;
    let mut watched = Vec::new();
    let mut last = None;
    let mut change = Change::Sessions;
    let result = loop {
        match change {
            Change::Stop => break Ok(()),
            Change::Devices => devices = None,
            Change::Sessions => {
                output = None;
                watched = match subscribe(&manager, tx) {
                    Ok(watched) => watched,
                    Err(error) => break Err(error),
                };
            }
            Change::Playback | Change::NewSession => {}
        }
        let reported = watched.iter().any(|s| playing(&s.session).unwrap_or(false));
        // Recheck just the known stream while it plays. If it stops or the
        // device disappears, look for another player before announcing a pause.
        if reported {
            output = None;
        } else if output.as_ref().and_then(|s| unsafe { s.GetState() }.ok())
            != Some(AudioSessionStateActive)
        {
            if devices.is_none() {
                devices = OutputMonitor::new(tx).ok();
            }
            output = match devices.as_mut().map(|d| d.active_output(&watched)) {
                Some(Ok(session)) => session,
                _ => {
                    devices = None;
                    None
                }
            };
        }
        let active = reported || output.is_some();
        if active {
            // Only the selected stream needs polling while a player is active.
            devices = None;
        }
        let just_paused = last == Some(true) && !active;
        if last != Some(active) {
            notify(active);
            last = Some(active);
        }
        // A creation notification may arrive just before the stream goes active.
        change = if reported {
            rx.recv().unwrap_or(Change::Stop)
        } else {
            let quick = active || just_paused || matches!(change, Change::NewSession | Change::Devices);
            let interval_ms = if quick { 150 } else { 1000 };
            match rx.recv_timeout(std::time::Duration::from_millis(interval_ms)) {
                Ok(event) => event,
                Err(mpsc::RecvTimeoutError::Timeout) => Change::Playback,
                Err(mpsc::RecvTimeoutError::Disconnected) => Change::Stop,
            }
        };
    };
    let _ = manager.RemoveSessionsChanged(token);
    result
}

#[derive(Default)]
pub struct MusicMonitor(Mutex<Option<mpsc::Sender<Change>>>);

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
        let (tx, rx) = mpsc::channel();
        let send = tx.clone();
        std::thread::Builder::new()
            .name("music-sessions".into())
            .spawn(move || {
                // A dedicated MTA owns the manager, sessions and event tokens.
                if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
                    return;
                }
                let notify = |playing| {
                    let _ = app.emit_to("main", "pet-music", (generation, playing));
                };
                // A session manager may be temporarily unavailable at login or after resume.
                // Back off only on errors. A stop request interrupts the wait immediately.
                while let Err(error) = monitor(&send, &rx, notify) {
                    notify(false);
                    eprintln!("无法监听系统播放状态: {error}");
                    if matches!(
                        rx.recv_timeout(std::time::Duration::from_secs(15)),
                        Ok(Change::Stop) | Err(mpsc::RecvTimeoutError::Disconnected)
                    ) {
                        break;
                    }
                }
                unsafe { RoUninitialize() };
            })
            .map_err(|e| e.to_string())?;
        *current = Some(tx);
        Ok(())
    }

    fn stop_current(current: &mut Option<mpsc::Sender<Change>>) {
        if let Some(old) = current.take() {
            let _ = old.send(Change::Stop);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_players_but_not_browsers_or_substrings() {
        assert_eq!(
            player_id("1F8B0F94.122165AE053F_j2p0p5q0044a6!CLOUDMUSIC"),
            player_id("cloudmusic.exe")
        );
        for id in [
            r"C:\Music\CloudMusic.exe",
            "1F8B0F94.122165AE053F_j2p0p5q0044a6!CLOUDMUSIC",
            "QQMusic.exe",
            "KuGou.exe",
            "KwMusic.exe",
            "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
            "AppleInc.AppleMusic_nzyj5cx40ttqa!App",
        ] {
            assert!(player_id(id).is_some(), "{id}");
        }
        for id in [
            "",
            "chrome.exe",
            "msedge.exe",
            "spotify-helper.exe",
            "notQQMusic.exe",
            "chrome!Spotify",
        ] {
            assert!(player_id(id).is_none(), "{id}");
        }
        assert_eq!(player_id("汽水音乐"), Some("sodamusic"));
        assert_eq!(player_id(r"D:\Soda Music\SodaMusic.exe"), Some("sodamusic"));
    }

    #[test]
    #[ignore = "requires a Windows desktop session with GSMTC"]
    fn observes_initial_state_and_unregisters() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED).unwrap() };
        assert!(supported());
        let (tx, rx) = mpsc::channel();
        let mut observed = 0;
        monitor(&tx, &rx, |_| {
            observed += 1;
            tx.send(Change::Stop).unwrap();
        })
        .unwrap();
        assert_eq!(observed, 1);
        unsafe { RoUninitialize() };
    }
}
