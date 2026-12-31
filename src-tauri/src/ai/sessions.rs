use serde::{Deserialize, Serialize};
use std::{collections::VecDeque, time::Duration};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Tool {
    Codex,
    Claude,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Preferences {
    pub codex: bool,
    pub claude: bool,
    pub reactions: bool,
    pub actions_only: bool,
    pub team: bool,
    pub actions: ActionBindings,
}

// These choices belong to local settings only. A hook can report a state,
// never an action ID. Unknown choices degrade to a silent state.
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ReactionChoice {
    AiThink,
    AiType,
    AiRaise,
    AiCelebrate,
    #[serde(alias = "aiFrustrated")]
    AiCrazy,
    Tea,
    Boba,
    Cola,
    Noodle,
    Drumstick,
    Cookie,
    CheekRub,
    Stretch,
    Whistle,
    #[serde(other)]
    None,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default)]
pub struct ActionBindings {
    pub start: ReactionChoice,
    pub typing: ReactionChoice,
    pub command: ReactionChoice,
    pub testing: ReactionChoice,
    pub passed: ReactionChoice,
    pub attention: ReactionChoice,
    pub end: ReactionChoice,
    pub failed: ReactionChoice,
}

impl Default for ActionBindings {
    fn default() -> Self {
        Self {
            start: ReactionChoice::AiThink,
            typing: ReactionChoice::AiType,
            command: ReactionChoice::AiType,
            testing: ReactionChoice::AiType,
            passed: ReactionChoice::AiCelebrate,
            attention: ReactionChoice::AiRaise,
            end: ReactionChoice::AiRaise,
            failed: ReactionChoice::AiCrazy,
        }
    }
}

impl Preferences {
    pub fn enabled(&self, tool: Tool) -> bool {
        match tool {
            Tool::Codex => self.codex,
            Tool::Claude => self.claude,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Start,
    Join,
    Leave,
    Attention,
    Resume,
    Editing,
    Typing,
    Command,
    Testing,
    Passed,
    CheckFailed,
    RunFailed,
    ToolFailed,
    End,
    Failed,
    Cancel,
}

// Only opaque per-launch identifiers cross the loopback socket. In particular,
// the WebView never receives these identifiers, tool arguments or raw events.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Event {
    pub token: String,
    pub tool: Tool,
    pub session: String,
    pub turn: Option<String>,
    pub request: Option<String>,
    pub completed: Option<Kind>,
    pub kind: Kind,
    pub at: u64,
}

#[derive(Clone, Copy, Serialize, Debug, PartialEq, Eq)]
pub struct Notice {
    pub tool: Tool,
    pub kind: Kind,
}

#[derive(Default, Serialize)]
pub struct Counts {
    pub active: usize,
    /** 当前仍有未完成工具调用的会话数，不向前端传递调用 ID。 */
    pub working: usize,
    pub pending: usize,
    /// Revision when the newest still-pending approval arrived. No request ID leaves Rust.
    #[serde(rename = "pendingRevision")]
    pub pending_revision: u64,
    pub workers: usize,
}

#[derive(Serialize)]
pub struct Snapshot {
    pub revision: u64,
    pub preferences: Preferences,
    pub codex: Counts,
    pub claude: Counts,
    pub notice: Option<Notice>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Active,
    // A matched post without a start can show one action. Keep deduplication
    // state but do not count a running turn or start a group performance.
    PostOnly,
    Closed,
}

struct Session {
    tool: Tool,
    id: String,
    turn: Option<String>,
    previous_turns: VecDeque<String>,
    last: u64,
    started: Option<u64>,
    phase: Phase,
    pending: Vec<(String, u64)>,
    workers: Vec<String>,
    resolved: VecDeque<String>,
    last_alert: Option<u64>,
    announced: VecDeque<String>,
    last_activity: [Option<u64>; 3],
}

impl Session {
    fn remember_resolved(&mut self, id: String) {
        if self.resolved.contains(&id) {
            return;
        }
        // A turn without an ID can retire a full set of pending and announced
        // calls at Stop without displacing the most recent completions.
        let limit = if self.tool == Tool::Claude && self.turn.is_none() {
            3 * MAX_REQUESTS
        } else {
            MAX_REQUESTS
        };
        if self.resolved.len() >= limit {
            self.resolved.pop_front();
        }
        self.resolved.push_back(id);
    }

    fn announce_activity(&mut self, kind: Kind, at: u64) -> bool {
        let index = match kind {
            Kind::Typing => 0,
            Kind::Command => 1,
            Kind::Testing => 2,
            _ => return false,
        };
        if self.last_activity[index].is_some_and(|last| at.saturating_sub(last) < 10_000) {
            return false;
        }
        self.last_activity[index] = Some(at);
        true
    }
}

// Expire silently if a tool dies. Keep a short-lived record of stopped sessions
// so a duplicate Stop or late PostToolUse cannot resurrect a finished turn.
const TTL: u64 = 30 * 60 * 1000;
const MAX_SESSIONS: usize = 64;
const MAX_REQUESTS: usize = 32;
const MAX_PREVIOUS_TURNS: usize = 32;

#[derive(Default)]
pub struct Sessions {
    entries: Vec<Session>,
    reports: VecDeque<(Tool, String)>,
    revision: u64,
}

impl Sessions {
    /** 动作冷却期间也同步工作状态，避免快速连续命令结束后仍在打字。 */
    pub fn working_count(&self) -> usize {
        self.entries
            .iter()
            .filter(|s| s.tool == Tool::Codex && s.phase == Phase::Active && !s.announced.is_empty())
            .count()
    }

    /** 无需重复通知时，单独更新状态版本。 */
    pub fn advance_revision(&mut self) {
        self.revision += 1;
    }

    pub fn snapshot(&self, preferences: Preferences, notice: Option<Notice>) -> Snapshot {
        let mut result = Snapshot {
            revision: self.revision,
            preferences,
            codex: Counts::default(),
            claude: Counts::default(),
            notice,
        };
        for session in self.entries.iter().filter(|s| s.phase == Phase::Active) {
            let counts = match session.tool {
                Tool::Codex => &mut result.codex,
                Tool::Claude => &mut result.claude,
            };
            counts.active += 1;
            counts.working += usize::from(!session.announced.is_empty());
            counts.pending += session.pending.len();
            if let Some((_, revision)) = session.pending.last() {
                counts.pending_revision = counts.pending_revision.max(*revision);
            }
            counts.workers += session.workers.len();
        }
        result
    }

    pub fn settings_changed(&mut self, prefs: Preferences) -> Snapshot {
        if !prefs.team {
            for session in &mut self.entries {
                session.workers.clear();
            }
        }
        self.revision += 1;
        self.snapshot(prefs, None)
    }

    pub fn clear(&mut self, tool: Option<Tool>) {
        self.entries.retain(|s| tool.is_some_and(|t| s.tool != t));
        self.revision += 1;
    }

    pub fn next_timeout(&self, now: u64) -> Option<Duration> {
        self.entries
            .iter()
            .map(|s| s.last)
            .min()
            .map(|last| Duration::from_millis((last + TTL).saturating_sub(now).max(1)))
    }

    pub fn expire(&mut self, now: u64) -> bool {
        let mut changed = false;
        self.entries.retain(|s| {
            let stale = now.saturating_sub(s.last) >= TTL;
            changed |= stale && s.phase == Phase::Active;
            !stale
        });
        if changed {
            self.revision += 1;
        }
        changed
    }

    pub fn apply(&mut self, e: Event, prefs: Preferences, now: u64) -> Option<Notice> {
        let valid = |s: &str| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit());
        if !prefs.enabled(e.tool)
            || now.abs_diff(e.at) > 30_000
            || !valid(&e.session)
            || e.request.as_deref().is_some_and(|id| !valid(id))
            || e.turn.as_deref().is_some_and(|id| !valid(id))
        {
            return None;
        }
        // A desktop turn may omit its submission or even the pre-tool event.
        // Only a known activity correlated to both the turn and call qualifies.
        let identified = e.tool == Tool::Codex && e.turn.is_some() && e.request.is_some();
        let activity = matches!(
            e.completed.unwrap_or(e.kind),
            Kind::Editing | Kind::Command | Kind::Testing
        );
        let tool_start = identified && (activity || e.kind == Kind::Attention);
        if e.completed.is_some() && (!identified || !activity || e.kind != Kind::Resume) {
            return None;
        }
        let phase = if e.completed.is_some() {
            Phase::PostOnly
        } else {
            Phase::Active
        };
        // Out-of-band results never resolve approvals, end active sessions
        // or create new ones. The CLI may already have sent SessionEnd.
        if matches!(e.kind, Kind::Passed | Kind::CheckFailed | Kind::RunFailed | Kind::ToolFailed) {
            let key = (e.tool, e.session);
            if e.turn.is_some() || e.request.is_some() || self.reports.contains(&key) {
                return None;
            }
            if self.reports.len() == MAX_SESSIONS {
                self.reports.pop_front();
            }
            self.reports.push_back(key);
            self.revision += 1;
            return Some(Notice {
                tool: e.tool,
                kind: e.kind,
            });
        }
        let terminal = matches!(e.kind, Kind::End | Kind::Failed | Kind::Cancel);
        let existing = self
            .entries
            .iter()
            .position(|s| s.tool == e.tool && s.id == e.session);
        let i = match existing {
            Some(i) => i,
            None => {
                if !tool_start && !terminal && !matches!(e.kind, Kind::Start | Kind::Attention) {
                    return None;
                }
                if self.entries.len() >= MAX_SESSIONS {
                    let index = self.entries.iter().position(|s| s.phase != Phase::Active)?;
                    self.entries.swap_remove(index);
                }
                self.entries.push(Session {
                    tool: e.tool,
                    id: e.session,
                    turn: None,
                    previous_turns: VecDeque::new(),
                    last: e.at,
                    started: None,
                    phase,
                    pending: vec![],
                    workers: vec![],
                    resolved: VecDeque::new(),
                    last_alert: None,
                    announced: VecDeque::new(),
                    last_activity: [None; 3],
                });
                self.entries.len() - 1
            }
        };
        let s = &mut self.entries[i];
        let was_active = existing.is_some() && s.phase == Phase::Active;
        // Parallel commands can deliver in reverse order. A newer request must
        // not suppress a distinct pending request from the same turn.
        if e.at < s.started.unwrap_or(0)
            || e.turn
                .as_ref()
                .is_some_and(|turn| s.previous_turns.contains(turn))
        {
            return None;
        }
        if s.phase != Phase::Closed && s.turn.is_none() && e.kind != Kind::Start {
            s.turn = e.turn.clone();
        }
        let new_turn = e.turn.is_some() && e.turn != s.turn;
        let unnumbered = e.tool == Tool::Claude && s.turn.is_none() && e.turn.is_none();
        let recover = unnumbered
            && s.phase == Phase::Closed
            && e.kind == Kind::Attention
            && e.at > s.last
            && e.request
                .as_ref()
                .is_some_and(|id| !s.resolved.contains(id));
        if e.kind == Kind::Start
            || recover
            || ((tool_start || terminal) && s.phase != Phase::Active && new_turn)
        {
            let duplicate = match e.turn {
                Some(_) => !new_turn,
                None => {
                    s.phase == Phase::Active && s.started.is_some_and(|last| e.at - last < 1000)
                }
            };
            if e.at < s.last || duplicate {
                return None;
            }
            if let Some(previous) = s.turn.take() {
                if s.previous_turns.len() == MAX_PREVIOUS_TURNS {
                    s.previous_turns.pop_front();
                }
                s.previous_turns.push_back(previous);
            }
            // A recovered Claude turn must start after Stop. Parallel approvals
            // may still predate the first request that reached us.
            s.started = if recover {
                Some(s.last + 1)
            } else {
                (e.kind == Kind::Start).then_some(e.at)
            };
            s.turn = e.turn;
            s.pending.clear();
            if !unnumbered {
                s.resolved.clear();
            }
            s.workers.clear();
            s.announced.clear();
            s.last_activity = [None; 3];
            s.last_alert = None;
            s.phase = phase;
        } else if new_turn || s.phase == Phase::Closed {
            // A completion can arrive before its approval while still closed.
            if unnumbered && matches!(e.kind, Kind::Resume | Kind::Typing) {
                s.remember_resolved(e.request?);
            }
            return None;
        }
        s.last = s.last.max(e.at);
        let mut notice_kind = e.kind;
        match e.kind {
            Kind::Join | Kind::Leave => {
                if !prefs.team || s.phase != Phase::Active {
                    return None;
                }
                let id = e.request?;
                if e.kind == Kind::Join {
                    if s.workers.contains(&id) || s.workers.len() >= MAX_REQUESTS {
                        return None;
                    }
                    s.workers.push(id);
                } else {
                    let index = s.workers.iter().position(|agent| *agent == id)?;
                    s.workers.swap_remove(index);
                }
            }
            Kind::Attention => {
                if let Some(id) = e.request {
                    if s.pending.iter().any(|(key, _)| key == &id) || s.resolved.contains(&id) {
                        return None;
                    }
                    if s.pending.len() < MAX_REQUESTS {
                        s.pending.push((id, self.revision + 1));
                    }
                } else if s
                    .last_alert
                    .is_some_and(|last| e.at.saturating_sub(last) < 5000)
                {
                    return None;
                }
                s.last_alert = Some(e.at);
                s.phase = Phase::Active;
            }
            Kind::Editing | Kind::Command | Kind::Testing => {
                if let Some(id) = e.request {
                    if s.resolved.contains(&id) || s.announced.contains(&id) {
                        return None;
                    }
                    if s.announced.len() == MAX_REQUESTS {
                        s.announced.pop_front();
                    }
                    s.announced.push_back(id);
                }
                if e.kind == Kind::Editing {
                    notice_kind = Kind::Typing;
                }
                if !s.announce_activity(notice_kind, e.at) {
                    if s.phase == Phase::Active {
                        return None;
                    }
                    // A different call started during the action cooldown.
                    notice_kind = Kind::Resume;
                }
                s.phase = Phase::Active;
            }
            Kind::Resume | Kind::Typing => {
                let mut cleared = false;
                let mut announced = false;
                if let Some(id) = e.request {
                    announced = s.announced.contains(&id);
                    if s.resolved.contains(&id) {
                        return None;
                    }
                    if let Some(index) = s.pending.iter().position(|(key, _)| key == &id) {
                        // Keep arrival order so the last entry is always the newest pending one.
                        s.pending.remove(index);
                        cleared = true;
                    }
                    // 保留 resolved 去重记录，其他并行调用仍可继续驱动工作动作。
                    if announced && s.tool == Tool::Codex {
                        s.announced.retain(|key| key != &id);
                    }
                    s.remember_resolved(id);
                }
                notice_kind = match e.completed.unwrap_or(e.kind) {
                    Kind::Editing => Kind::Typing,
                    kind => kind,
                };
                // Never replay an announced call. A resolved approval still
                // needs a snapshot even when the action is suppressed.
                if announced
                    || (cleared && e.completed.is_some())
                    || !s.announce_activity(notice_kind, e.at)
                {
                    if !cleared {
                        return None;
                    }
                    notice_kind = Kind::Resume;
                }
            }
            Kind::End | Kind::Failed | Kind::Cancel => {
                s.phase = Phase::Closed;
                if unnumbered {
                    for id in std::mem::take(&mut s.announced) {
                        s.remember_resolved(id);
                    }
                    for (id, _) in std::mem::take(&mut s.pending) {
                        s.remember_resolved(id);
                    }
                } else {
                    s.pending.clear();
                }
                if e.kind == Kind::Cancel && !was_active {
                    return None;
                }
            }
            Kind::Start => {}
            Kind::Passed | Kind::CheckFailed | Kind::RunFailed | Kind::ToolFailed => {
                unreachable!("handled before session lookup")
            }
        }
        self.revision += 1;
        Some(Notice {
            tool: e.tool,
            kind: notice_kind,
        })
    }
}
