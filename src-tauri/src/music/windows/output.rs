//! Fallback for players without a media-control session. Only inspect render
//! session state and process identity. All COM work stays on the monitor MTA.
use super::{player_id, Change, Subscription};
use std::{
    collections::HashMap,
    sync::mpsc::Sender,
    time::{Duration, Instant},
};
use windows::{
    core::{implement, Interface, Owned, Ref, Result, PCWSTR, PWSTR},
    Win32::{
        Foundation::{HANDLE, PROPERTYKEY, WAIT_TIMEOUT},
        Media::Audio::{
            eRender, AudioSessionStateActive, EDataFlow, ERole, IAudioSessionControl,
            IAudioSessionControl2, IAudioSessionManager2, IAudioSessionNotification,
            IAudioSessionNotification_Impl, IMMDeviceEnumerator, IMMNotificationClient,
            IMMNotificationClient_Impl, MMDeviceEnumerator, DEVICE_STATE, DEVICE_STATE_ACTIVE,
        },
        System::{
            Com::{CoCreateInstance, CLSCTX_ALL},
            Threading::{
                OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            },
        },
    },
};

const REFRESH_AFTER: Duration = Duration::from_secs(10);

// Callbacks may run on audio service threads. Never enumerate or unregister here.
#[implement(IMMNotificationClient, IAudioSessionNotification)]
struct Notifications(Sender<Change>);

impl Notifications {
    fn wake(&self, change: Change) -> Result<()> {
        let _ = self.0.send(change);
        Ok(())
    }
}

impl IMMNotificationClient_Impl for Notifications_Impl {
    fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> Result<()> {
        self.wake(Change::Devices)
    }

    fn OnDeviceAdded(&self, _: &PCWSTR) -> Result<()> {
        self.wake(Change::Devices)
    }

    fn OnDeviceRemoved(&self, _: &PCWSTR) -> Result<()> {
        self.wake(Change::Devices)
    }

    fn OnDefaultDeviceChanged(&self, flow: EDataFlow, _: ERole, _: &PCWSTR) -> Result<()> {
        if flow == eRender {
            return self.wake(Change::Devices);
        }
        Ok(())
    }

    fn OnPropertyValueChanged(&self, _: &PCWSTR, _: &PROPERTYKEY) -> Result<()> {
        Ok(())
    }
}

impl IAudioSessionNotification_Impl for Notifications_Impl {
    fn OnSessionCreated(&self, _: Ref<IAudioSessionControl>) -> Result<()> {
        self.wake(Change::NewSession)
    }
}

struct Endpoint {
    manager: IAudioSessionManager2,
    listener: Option<IAudioSessionNotification>,
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        if let Some(listener) = &self.listener {
            let _ = unsafe { self.manager.UnregisterSessionNotification(listener) };
        }
    }
}

// Cache both players and non-players. A signalled handle must never authorize
// reuse of an old process name after Windows has reassigned the PID.
type Processes = HashMap<u32, (Owned<HANDLE>, Option<&'static str>)>;

fn session_player(
    session: &IAudioSessionControl,
    cache: &mut Processes,
) -> Result<Option<&'static str>> {
    unsafe {
        if session.GetState()? != AudioSessionStateActive {
            return Ok(None);
        }
        let pid = session.cast::<IAudioSessionControl2>()?.GetProcessId()?;
        if pid == 0 {
            return Ok(None);
        }
        if let Some((process, player)) = cache.get(&pid) {
            if WaitForSingleObject(**process, 0) == WAIT_TIMEOUT {
                return Ok(*player);
            }
            cache.remove(&pid);
        }
        let (process, can_wait) = match OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            false,
            pid,
        ) {
            Ok(handle) => (Owned::new(handle), true),
            // Preserve detection on processes that only grant the original access.
            Err(_) => (
                Owned::new(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)?),
                false,
            ),
        };
        let mut path = [0u16; 1024];
        let mut length = path.len() as u32;
        QueryFullProcessImageNameW(
            *process,
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut length,
        )?;
        let player = player_id(&String::from_utf16_lossy(&path[..length as usize]));
        if can_wait && cache.len() < 32 {
            cache.insert(pid, (process, player));
        }
        Ok(player)
    }
}

pub(super) struct OutputMonitor {
    devices: IMMDeviceEnumerator,
    listener: Option<IMMNotificationClient>,
    sessions: IAudioSessionNotification,
    endpoints: Vec<Endpoint>,
    processes: Processes,
    refreshed: Option<Instant>,
}

impl OutputMonitor {
    pub(super) fn new(tx: &Sender<Change>) -> Result<Self> {
        let devices: IMMDeviceEnumerator =
            unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)? };
        let sessions: IAudioSessionNotification = Notifications(tx.clone()).into();
        let listener: IMMNotificationClient = sessions.cast()?;
        // Registration borrows the callback. Keep it alive until unregister.
        let registered = unsafe { devices.RegisterEndpointNotificationCallback(&listener) }.is_ok();
        Ok(Self {
            devices,
            listener: registered.then_some(listener),
            sessions,
            endpoints: Vec::new(),
            processes: HashMap::new(),
            refreshed: None,
        })
    }

    fn refresh(&mut self) -> Result<()> {
        self.endpoints.clear();
        self.processes.clear();
        self.refreshed = None;
        let mut complete = self.listener.is_some();
        unsafe {
            let outputs = self.devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            for i in 0..outputs.GetCount()? {
                let manager = outputs.Item(i).and_then(|device| {
                    device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)
                });
                let Ok(manager) = manager else {
                    complete = false;
                    continue;
                };
                let listener = manager
                    .RegisterSessionNotification(&self.sessions)
                    .ok()
                    .map(|_| self.sessions.clone());
                self.endpoints.push(Endpoint { manager, listener });
            }
        }
        if complete {
            self.refreshed = Some(Instant::now());
        }
        Ok(())
    }

    pub(super) fn active_output(
        &mut self,
        watched: &[Subscription],
    ) -> Result<Option<IAudioSessionControl>> {
        let cached = self.refreshed.is_some_and(|at| at.elapsed() < REFRESH_AFTER);
        if !cached {
            self.refresh()?;
        }
        let found = self.scan(watched);
        if found.is_none() && cached && self.refreshed.is_none() {
            // A stale manager failed. Retry immediately, without an extra poll.
            self.refresh()?;
            return Ok(self.scan(watched));
        }
        Ok(found)
    }

    fn scan(&mut self, watched: &[Subscription]) -> Option<IAudioSessionControl> {
        // GetCount arms new-session notifications. Always take fresh session
        // snapshots on the original 1 s / 150 ms deadlines, even if events fail.
        for endpoint in &self.endpoints {
            unsafe {
                let Ok(list) = endpoint.manager.GetSessionEnumerator() else {
                    self.refreshed = None;
                    continue;
                };
                let Ok(count) = list.GetCount() else {
                    self.refreshed = None;
                    continue;
                };
                for j in 0..count {
                    let Ok(session) = list.GetSession(j) else {
                        continue;
                    };
                    let Ok(Some(player)) = session_player(&session, &mut self.processes) else {
                        continue;
                    };
                    // Paused/video media sessions override only their own player.
                    if !watched.iter().any(|s| s.player == player) {
                        return Some(session);
                    }
                }
            }
        }
        None
    }
}

impl Drop for OutputMonitor {
    fn drop(&mut self) {
        if let Some(listener) = &self.listener {
            let _ = unsafe { self.devices.UnregisterEndpointNotificationCallback(listener) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

    #[test]
    fn callbacks_wake_the_monitor() {
        let (tx, rx) = mpsc::channel();
        let sessions: IAudioSessionNotification = Notifications(tx).into();
        let devices: IMMNotificationClient = sessions.cast().unwrap();
        unsafe {
            devices.OnDeviceAdded(PCWSTR::null()).unwrap();
            sessions.OnSessionCreated(None).unwrap();
        }
        assert!(matches!(rx.try_recv(), Ok(Change::Devices)));
        assert!(matches!(rx.try_recv(), Ok(Change::NewSession)));
    }

    #[test]
    #[ignore = "requires a Windows desktop with stable audio endpoints"]
    fn reuses_output_managers_and_refreshes_after_expiry() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED).unwrap() };
        let (tx, _rx) = mpsc::channel();
        let mut monitor = OutputMonitor::new(&tx).unwrap();
        monitor.active_output(&[]).unwrap();
        let first = monitor.refreshed.expect("device notifications unavailable");
        eprintln!("render endpoints: {}", monitor.endpoints.len());
        for _ in 1..10 {
            monitor.active_output(&[]).unwrap();
            assert_eq!(monitor.refreshed, Some(first));
        }
        monitor.refreshed = Some(first - REFRESH_AFTER);
        monitor.active_output(&[]).unwrap();
        assert!(monitor.refreshed.unwrap() > first);
        drop(monitor);
        unsafe { RoUninitialize() };
    }
}
