//! Opt-in local observer. It has no channel for replying to permission prompts.
#[cfg(test)]
mod listener_tests;
mod sessions;
#[cfg(test)]
mod tests;

use self::sessions::{Event, Preferences, Sessions, Snapshot, Tool};
use std::{
    fs,
    io::{self, Write},
    net::{Ipv4Addr, SocketAddr, UdpSocket},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager, State, WebviewWindow};

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

enum FileKind {
    Preferences,
    Endpoint,
}

fn save(path: &Path, data: &[u8], kind: FileKind) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(dir)?;
    if matches!(kind, FileKind::Endpoint) && dir.symlink_metadata()?.file_type().is_symlink() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp)?;
    let result = file.write_all(data).and_then(|_| {
        drop(file);
        fs::rename(&tmp, path)
    });
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

fn is_shutdown(len: usize, from: SocketAddr, local: SocketAddr) -> bool {
    len == 0 && from == local
}

fn retry_receive(err: &io::Error) -> bool {
    // Winsock reports a truncated datagram as a receive error.
    const WSAEMSGSIZE: i32 = 10040;
    err.kind() == io::ErrorKind::Interrupted
        || (cfg!(windows) && err.raw_os_error() == Some(WSAEMSGSIZE))
}

struct Listener {
    socket: UdpSocket,
    token: String,
    path: PathBuf,
}

impl Listener {
    fn start(
        path: PathBuf,
        prefs: Preferences,
        handle: impl Fn(Option<Event>, &str) -> Option<Duration> + Send + 'static,
    ) -> io::Result<Self> {
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))?;
        let mut bytes = [0u8; 16];
        getrandom::fill(&mut bytes).map_err(|_| io::ErrorKind::Other)?;
        let token = format!("{:032x}", u128::from_le_bytes(bytes));
        let local = socket.local_addr()?;
        let reader = socket.try_clone()?;
        let key = token.clone();
        std::thread::Builder::new()
            .name("ai-hooks".into())
            .spawn(move || {
                // Block indefinitely while empty. The only deadline is session expiry.
                let mut buf = [0u8; 1025];
                loop {
                    let event = match reader.recv_from(&mut buf) {
                        Ok((len, from)) if is_shutdown(len, from, local) => break,
                        Ok((len, from)) if from.ip().is_loopback() && len < buf.len() => {
                            let Ok(event) = serde_json::from_slice::<Event>(&buf[..len]) else {
                                continue;
                            };
                            if event.token != key {
                                continue;
                            }
                            Some(event)
                        }
                        Ok(_) => continue,
                        Err(err)
                            if matches!(
                                err.kind(),
                                io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
                            ) =>
                        {
                            None
                        }
                        Err(err) if retry_receive(&err) => continue,
                        Err(_) => break,
                    };
                    let _ = reader.set_read_timeout(handle(event, &key));
                }
            })?;
        let listener = Self {
            socket,
            token,
            path,
        };
        listener.publish(prefs)?;
        Ok(listener)
    }

    fn publish(&self, prefs: Preferences) -> io::Result<()> {
        let channel = serde_json::json!({
            "port": self.socket.local_addr()?.port(), "token": self.token,
            "codex": prefs.codex, "claude": prefs.claude, "team": prefs.team,
        });
        save(
            &self.path,
            channel.to_string().as_bytes(),
            FileKind::Endpoint,
        )
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        // Don't remove another instance's descriptor during a restart.
        if fs::read_to_string(&self.path).is_ok_and(|s| s.contains(&self.token)) {
            let _ = fs::remove_file(&self.path);
        }
        if let Ok(addr) = self.socket.local_addr() {
            let _ = self.socket.send_to(&[], addr);
        }
    }
}

#[derive(Default)]
struct Inner {
    prefs: Preferences,
    sessions: Sessions,
    initialized: bool,
    listener: Option<Listener>,
}

#[derive(Default)]
pub struct Monitor(Mutex<Inner>);

impl Monitor {
    pub fn stop(&self) {
        if let Ok(mut state) = self.0.lock() {
            state.listener = None;
        }
    }
}

fn listen(window: &WebviewWindow, prefs: Preferences, state: &mut Inner) -> Result<(), String> {
    if !prefs.codex && !prefs.claude {
        state.listener = None;
    } else if let Some(listener) = &state.listener {
        listener
            .publish(prefs)
            .map_err(|_| "无法更新本机 AI 事件通道")?;
    } else {
        let app = window.app_handle().clone();
        let path = app
            .path()
            .home_dir()
            .map_err(|_| "找不到用户目录")?
            .join(".yierbubu/ai-v1.json");
        let listener = Listener::start(path, prefs, move |event, key| {
            let monitor = app.state::<Monitor>();
            let mut data = monitor.0.lock().ok()?;
            if data.listener.as_ref()?.token != key {
                return None;
            }
            let prefs = data.prefs;
            let at = now();
            let expired = data.sessions.expire(at);
            // 记录处理事件前的工作会话数量。
            let before = data.sessions.working_count();
            let notice = event.and_then(|e| data.sessions.apply(e, prefs, at));
            let timeout = data.sessions.next_timeout(at);
            // 去重后的工具结束事件仍可能改变工作状态。
            let changed = before != data.sessions.working_count();
            if changed && notice.is_none() {
                data.sessions.advance_revision();
            }
            if expired || changed || notice.is_some() {
                let snapshot = data.sessions.snapshot(prefs, notice);
                drop(data);
                let _ = app.emit_to("main", "pet-ai-status", &snapshot);
            }
            timeout
        })
        .map_err(|_| "无法创建本机 AI 事件通道")?;
        state.listener = Some(listener);
    }
    Ok(())
}

fn preference_path(window: &WebviewWindow) -> Result<PathBuf, String> {
    Ok(window
        .path()
        .app_config_dir()
        .map_err(|_| "无法获取配置目录")?
        .join("ai.json"))
}

#[tauri::command]
pub fn ai_status(window: WebviewWindow, state: State<'_, Monitor>) -> Result<Snapshot, String> {
    if !matches!(window.label(), "main" | "settings") {
        return Err("窗口无权读取 AI 状态".into());
    }
    let mut data = state.0.lock().map_err(|_| "无法读取 AI 状态")?;
    if !data.initialized {
        let prefs = fs::read(preference_path(&window)?)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        listen(&window, prefs, &mut data)?;
        data.prefs = prefs;
        data.initialized = true;
    }
    Ok(data.sessions.snapshot(data.prefs, None))
}

#[tauri::command]
pub fn set_ai_preferences(
    window: WebviewWindow,
    state: State<'_, Monitor>,
    preferences: Preferences,
) -> Result<Snapshot, String> {
    if window.label() != "settings" {
        return Err("请在设置中更改 AI 联动".into());
    }
    let path = preference_path(&window)?;
    let bytes = serde_json::to_vec(&preferences).map_err(|_| "无法编码 AI 设置")?;
    let mut data = state.0.lock().map_err(|_| "无法读取 AI 状态")?;
    let was_listening = data.listener.is_some();
    if preferences.codex || preferences.claude {
        listen(&window, preferences, &mut data)?;
    }
    if save(&path, &bytes, FileKind::Preferences).is_err() {
        if !was_listening {
            data.listener = None;
        } else if let Some(listener) = &data.listener {
            let _ = listener.publish(data.prefs);
        }
        return Err("无法保存 AI 设置".into());
    }
    if !preferences.codex && !preferences.claude {
        data.listener = None;
    }
    for tool in [Tool::Codex, Tool::Claude] {
        if !preferences.enabled(tool) {
            data.sessions.clear(Some(tool));
        }
    }
    data.initialized = true;
    data.prefs = preferences;
    let snapshot = data.sessions.settings_changed(preferences);
    drop(data);
    let _ = window.emit_to("main", "pet-ai-status", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
pub fn clear_ai_sessions(
    window: WebviewWindow,
    state: State<'_, Monitor>,
    tool: Option<Tool>,
) -> Result<Snapshot, String> {
    if window.label() != "settings" {
        return Err("请在设置中清除 AI 提醒".into());
    }
    let mut data = state.0.lock().map_err(|_| "无法读取 AI 状态")?;
    data.sessions.clear(tool);
    let snapshot = data.sessions.snapshot(data.prefs, None);
    drop(data);
    let _ = window.emit_to("main", "pet-ai-status", &snapshot);
    Ok(snapshot)
}
