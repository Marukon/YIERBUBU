use super::*;
use sessions::Kind;
use std::{
    io::Write,
    process::{Command, Stdio},
    sync::mpsc,
};

fn prefs() -> Preferences {
    Preferences {
        codex: true,
        claude: true,
        team: true,
        ..Default::default()
    }
}

fn event(tool: Tool, kind: Kind, at: u64, request: Option<&str>) -> Event {
    Event {
        token: String::new(),
        completed: None,
        tool,
        session: "1".repeat(32),
        turn: None,
        request: request.map(|s| s.repeat(32)),
        kind,
        at,
    }
}

#[test]
fn dedicated_reactions_round_trip_without_overwriting_saved_choices() {
    let default = Preferences::default();
    assert!(!default.codex && !default.claude && !default.reactions);
    let expected = serde_json::json!({
        "start": "aiThink", "typing": "aiType", "command": "aiType", "testing": "aiType",
        "attention": "aiRaise", "end": "aiRaise", "passed": "aiCelebrate", "failed": "aiCrazy"
    });
    assert_eq!(serde_json::to_value(default.actions).unwrap(), expected);
    let restored: Preferences =
        serde_json::from_value(serde_json::json!({"actions": expected})).unwrap();
    assert_eq!(restored.actions, default.actions);

    let renamed: Preferences =
        serde_json::from_str(r#"{"actions":{"start":"aiFrustrated"}}"#).unwrap();
    assert_eq!(
        serde_json::to_value(renamed.actions).unwrap()["start"],
        "aiCrazy"
    );

    let saved = serde_json::json!({
        "start": "tea", "typing": "none", "command": "none", "testing": "none",
        "attention": "cheekRub", "end": "stretch", "passed": "none", "failed": "none"
    });
    let legacy: Preferences =
        serde_json::from_value(serde_json::json!({"actions": saved})).unwrap();
    assert_eq!(serde_json::to_value(legacy.actions).unwrap(), saved);

    // The built-in menu exposes both shared actions to the settings page.
    let snacks: Preferences =
        serde_json::from_str(r#"{"actions":{"start":"cola","passed":"cookie"}}"#).unwrap();
    let actions = serde_json::to_value(snacks.actions).unwrap();
    assert_eq!(actions["start"], "cola");
    assert_eq!(actions["passed"], "cookie");
}

#[test]
fn local_action_bindings_preserve_preferences_and_reject_unknown_actions() {
    use sessions::ReactionChoice;

    let old: Preferences = serde_json::from_str(r#"{"codex":true}"#).unwrap();
    assert!(old.codex && !old.reactions && !old.actions_only);
    assert_eq!(old.actions, Preferences::default().actions);

    let prefs: Preferences = serde_json::from_str(
        r#"{"reactions":true,"actionsOnly":true,"actions":{"start":"none","typing":"boba","attention":"headStack","failed":"whistle","testing":"tea","command":"noodle","passed":"stretch"}}"#,
    )
    .unwrap();
    assert_eq!(prefs.actions.start, ReactionChoice::None);
    assert_eq!(prefs.actions.typing, ReactionChoice::Boba);
    assert_eq!(prefs.actions.attention, ReactionChoice::None);
    assert_eq!(prefs.actions.end, ReactionChoice::AiRaise);
    assert_eq!(prefs.actions.failed, ReactionChoice::Whistle);
    let stored = serde_json::to_vec(&prefs).unwrap();
    let restored: Preferences = serde_json::from_slice(&stored).unwrap();
    assert_eq!(restored.actions, prefs.actions);
    assert!(restored.reactions && restored.actions_only && !restored.codex && !restored.claude);
    assert_eq!(restored.actions.testing, ReactionChoice::Tea);
    assert_eq!(restored.actions.command, ReactionChoice::Noodle);
    assert_eq!(restored.actions.passed, ReactionChoice::Stretch);

    let mut payload = serde_json::json!({
        "token":"unused", "tool":"codex", "session":"s", "kind":"start", "at":1
    });
    assert!(serde_json::from_value::<Event>(payload.clone()).is_ok());
    payload["actions"] = serde_json::json!({"start":"tea"});
    assert!(serde_json::from_value::<Event>(payload).is_err());
}

#[test]
fn separate_tools_parallel_requests_and_duplicate_delivery() {
    let mut s = Sessions::default();
    for tool in [Tool::Claude, Tool::Codex] {
        s.apply(event(tool, Kind::Start, 1, None), prefs(), 1)
            .unwrap();
    }
    for id in ["a", "b"] {
        s.apply(event(Tool::Codex, Kind::Attention, 2, Some(id)), prefs(), 2)
            .unwrap();
        assert!(s
            .apply(event(Tool::Codex, Kind::Attention, 3, Some(id)), prefs(), 3)
            .is_none());
    }
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 2);
    s.apply(event(Tool::Claude, Kind::End, 4, None), prefs(), 4)
        .unwrap();
    s.apply(event(Tool::Codex, Kind::Resume, 5, Some("a")), prefs(), 5)
        .unwrap();
    assert!(s
        .apply(
            event(Tool::Codex, Kind::Attention, 6, Some("a")),
            prefs(),
            6
        )
        .is_none());
    let snapshot = s.snapshot(prefs(), None);
    assert_eq!(snapshot.codex.pending, 1);
    assert_eq!(snapshot.claude.active, 0);
    s.clear(Some(Tool::Claude));
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 1);
    s.clear(None);
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 0);
}

#[test]
fn newest_pending_revision_tracks_the_surviving_request_without_exposing_ids() {
    let mut s = Sessions::default();
    let update = |s: &mut Sessions, session: &str, kind, id| {
        let mut e = event(Tool::Codex, kind, 1, Some(id));
        e.session = session.repeat(32);
        let notice = s.apply(e, prefs(), 1).unwrap();
        let snapshot = s.snapshot(prefs(), Some(notice));
        let json = serde_json::to_value(&snapshot).unwrap();
        assert!(!json.to_string().contains(&id.repeat(32)));
        assert!(!json.to_string().contains(&session.repeat(32)));
        (snapshot.revision, json["codex"]["pendingRevision"].as_u64())
    };
    // Identical timestamps, two sessions and out-of-order resolutions.
    let (first, _) = update(&mut s, "1", Kind::Attention, "a");
    let (second, _) = update(&mut s, "2", Kind::Attention, "b");
    let (third, latest) = update(&mut s, "1", Kind::Attention, "c");
    assert_eq!(latest, Some(third));
    assert_eq!(update(&mut s, "1", Kind::Resume, "c").1, Some(second));
    assert_eq!(update(&mut s, "2", Kind::Resume, "b").1, Some(first));
    let (last, _) = update(&mut s, "1", Kind::Attention, "d");
    assert_eq!(update(&mut s, "1", Kind::Resume, "a").1, Some(last));
    assert_eq!(update(&mut s, "1", Kind::Resume, "d").1, Some(0));
}

#[test]
fn unidentified_permission_prompts_are_transient_and_expire_silently() {
    let mut s = Sessions::default();
    let attention = |at| event(Tool::Claude, Kind::Attention, at, None);
    assert!(s.apply(attention(5), Preferences::default(), 5).is_none());
    assert!(s.apply(attention(5), prefs(), 5).is_some());
    assert!(s.apply(attention(6), prefs(), 6).is_none());
    assert_eq!(s.snapshot(prefs(), None).claude.pending, 0);
    assert!(s.expire(1_800_006));
    assert!(s.next_timeout(1_800_006).is_none());
    assert_eq!(s.snapshot(prefs(), None).claude.active, 0);
}

#[test]
fn terminal_events_dont_repeat_or_abort_a_newer_turn() {
    let mut s = Sessions::default();
    let turn = |id: &str, kind, at| Event {
        turn: Some(id.repeat(32)),
        ..event(Tool::Codex, kind, at, None)
    };
    s.apply(turn("a", Kind::Start, 1), prefs(), 1).unwrap();
    assert!(s.apply(turn("a", Kind::Start, 2), prefs(), 2).is_none());
    s.apply(turn("a", Kind::Cancel, 3), prefs(), 3).unwrap();
    assert!(s.apply(turn("a", Kind::End, 4), prefs(), 4).is_none());
    s.apply(turn("b", Kind::Start, 5), prefs(), 5).unwrap();
    assert!(s.apply(turn("a", Kind::Failed, 6), prefs(), 6).is_none());
    assert!(s.apply(turn("b", Kind::Typing, 4), prefs(), 6).is_none());
    s.apply(turn("b", Kind::Typing, 7), prefs(), 7).unwrap();
    assert!(s.apply(turn("b", Kind::Typing, 8), prefs(), 8).is_none());
    assert_eq!(s.snapshot(prefs(), None).codex.active, 1);
    s.apply(turn("b", Kind::End, 9), prefs(), 9).unwrap();
    assert!(s.apply(turn("b", Kind::End, 10), prefs(), 10).is_none());
    assert!(s
        .apply(turn("b", Kind::Attention, 10), prefs(), 10)
        .is_none());
}

#[test]
fn first_cancel_silently_blocks_late_codex_tool_calls() {
    let mut s = Sessions::default();
    let step = |kind, completed, at| Event {
        turn: Some("a".repeat(32)),
        completed,
        ..event(Tool::Codex, kind, at, Some("b"))
    };
    assert!(s.apply(step(Kind::Cancel, None, 2), prefs(), 2).is_none());
    for (kind, completed) in [
        (Kind::Testing, None),
        (Kind::Resume, Some(Kind::Testing)),
        (Kind::Start, None),
        (Kind::End, None),
    ] {
        assert_eq!(s.apply(step(kind, completed, 3), prefs(), 3), None);
    }
    let snap = s.snapshot(prefs(), None);
    assert_eq!((snap.codex.active, snap.revision), (0, 0));
}

#[test]
fn terminal_without_submission_closes_a_distinct_inactive_codex_turn() {
    let step = |turn: &str, kind, at| Event {
        turn: Some(turn.repeat(32)),
        completed: (kind == Kind::Resume).then_some(Kind::Testing),
        ..event(Tool::Codex, kind, at, Some("d"))
    };
    for previous in [Kind::End, Kind::Resume] {
        for terminal in [Kind::End, Kind::Failed, Kind::Cancel] {
            let mut s = Sessions::default();
            s.apply(step("a", previous, 1), prefs(), 1).unwrap();
            let notice = s.apply(step("b", terminal, 2), prefs(), 2);
            let revision = s.snapshot(prefs(), None).revision;
            for turn in ["b", "a"] {
                for kind in [Kind::Resume, Kind::Testing, Kind::Attention, terminal] {
                    assert_eq!(s.apply(step(turn, kind, 3), prefs(), 3), None);
                }
            }
            assert_eq!(
                notice.map(|n| n.kind),
                (terminal != Kind::Cancel).then_some(terminal)
            );
            let snap = s.snapshot(prefs(), None);
            assert_eq!((snap.codex.active, snap.revision), (0, revision));
            s.apply(step("c", Kind::Attention, 4), prefs(), 4).unwrap();
            assert!(s.apply(step("e", terminal, 5), prefs(), 5).is_none());
            let snap = s.snapshot(prefs(), None);
            assert_eq!((snap.codex.active, snap.codex.pending), (1, 1));
        }
    }
}

#[test]
fn claude_approval_after_stop_requires_a_fresh_request_without_a_submission() {
    let mut s = Sessions::default();
    let step = |kind, at, request| event(Tool::Claude, kind, at, request);
    let approval = |at, id| step(Kind::Attention, at, Some(id));
    s.apply(step(Kind::Start, 1, None), prefs(), 1).unwrap();
    s.apply(step(Kind::Command, 1, Some("2")), prefs(), 1)
        .unwrap();
    s.apply(approval(2, "a"), prefs(), 2).unwrap();
    s.apply(step(Kind::Resume, 3, Some("a")), prefs(), 3)
        .unwrap();
    s.apply(approval(4, "b"), prefs(), 4).unwrap();
    s.apply(step(Kind::End, 5, None), prefs(), 5).unwrap();
    let closed = s.snapshot(prefs(), None);
    assert_eq!((closed.claude.active, closed.claude.pending), (0, 0));
    for e in [
        approval(4, "c"),
        approval(5, "d"),
        approval(6, "a"),
        approval(7, "b"),
        approval(7, "2"),
        step(Kind::Attention, 8, None),
        step(Kind::Resume, 8, Some("1")),
        approval(9, "1"),
    ] {
        assert_eq!(s.apply(e, prefs(), 9), None);
    }
    let notice = s.apply(approval(9, "e"), prefs(), 9);
    assert_eq!(notice.map(|n| n.kind), Some(Kind::Attention));
    let snap = s.snapshot(prefs(), notice);
    assert_eq!((snap.claude.active, snap.claude.pending), (1, 1));
    assert_eq!(snap.claude.pending_revision, closed.revision + 1);
    assert!(!serde_json::to_string(&snap)
        .unwrap()
        .contains(&"e".repeat(32)));
    for e in [
        approval(5, "d"),
        approval(10, "a"),
        approval(10, "b"),
        approval(10, "e"),
    ] {
        assert_eq!(s.apply(e, prefs(), 10), None);
    }
    // A parallel request can arrive out of order within the new turn.
    s.apply(approval(8, "f"), prefs(), 10).unwrap();
    assert_eq!(s.snapshot(prefs(), None).claude.pending, 2);
    assert_eq!(
        s.apply(step(Kind::Resume, 11, Some("e")), prefs(), 11)
            .unwrap()
            .kind,
        Kind::Resume
    );
    assert_eq!(s.snapshot(prefs(), None).claude.pending, 1);
}

#[test]
fn a_full_claude_pending_list_does_not_evict_recent_completions_at_stop() {
    let mut s = Sessions::default();
    let request = |id: u8, kind, at| Event {
        request: Some(format!("{id:032x}")),
        ..event(Tool::Claude, kind, at, None)
    };
    s.apply(request(0, Kind::Attention, 1), prefs(), 1).unwrap();
    s.apply(request(0, Kind::Resume, 2), prefs(), 2).unwrap();
    for id in 1..=32 {
        s.apply(request(id, Kind::Attention, 3), prefs(), 3)
            .unwrap();
    }
    s.apply(event(Tool::Claude, Kind::End, 4, None), prefs(), 4)
        .unwrap();
    for id in 0..=32 {
        assert_eq!(s.apply(request(id, Kind::Attention, 5), prefs(), 5), None);
    }
}

#[test]
fn editing_retries_do_not_replay_an_action_after_the_cooldown() {
    let mut s = Sessions::default();
    let edit = |id, at| event(Tool::Codex, Kind::Typing, at, Some(id));
    s.apply(event(Tool::Codex, Kind::Start, 1, None), prefs(), 1)
        .unwrap();
    s.apply(edit("a", 2), prefs(), 2).unwrap();
    let revision = s.snapshot(prefs(), None).revision;
    assert!(s.apply(edit("a", 12_000), prefs(), 12_000).is_none());
    assert_eq!(s.snapshot(prefs(), None).revision, revision);
    assert_eq!(
        s.apply(edit("b", 12_001), prefs(), 12_001).unwrap().kind,
        Kind::Typing
    );
}

#[test]
fn editing_during_cooldown_clears_the_permission_without_another_action() {
    let mut s = Sessions::default();
    let step = |kind, id, at| event(Tool::Claude, kind, at, Some(id));
    s.apply(event(Tool::Claude, Kind::Start, 1, None), prefs(), 1)
        .unwrap();
    s.apply(step(Kind::Typing, "a", 2), prefs(), 2).unwrap();
    s.apply(step(Kind::Attention, "b", 3), prefs(), 3).unwrap();
    assert_eq!(s.snapshot(prefs(), None).claude.pending, 1);
    let update = s.apply(step(Kind::Typing, "b", 4), prefs(), 4).unwrap();
    assert_eq!(update.kind, Kind::Resume);
    assert_eq!(s.snapshot(prefs(), None).claude.pending, 0);
    assert!(s.apply(step(Kind::Attention, "b", 5), prefs(), 5).is_none());
    let next = s
        .apply(step(Kind::Typing, "c", 10_002), prefs(), 10_002)
        .unwrap();
    assert_eq!(next.kind, Kind::Typing);
}

#[test]
fn activities_are_distinct_bounded_and_do_not_create_phantom_sessions() {
    let mut s = Sessions::default();
    let step = |kind, id, at| event(Tool::Codex, kind, at, Some(id));
    for kind in [Kind::Command, Kind::Editing, Kind::Testing] {
        assert!(s.apply(step(kind, "a", 1), prefs(), 1).is_none());
    }
    s.apply(event(Tool::Codex, Kind::Start, 2, None), prefs(), 2)
        .unwrap();
    for (kind, expected, id, at) in [
        (Kind::Editing, Kind::Typing, "a", 3),
        (Kind::Command, Kind::Command, "b", 4),
        (Kind::Testing, Kind::Testing, "c", 5),
    ] {
        assert_eq!(
            s.apply(step(kind, id, at), prefs(), at).unwrap().kind,
            expected
        );
    }
    assert!(s.apply(step(Kind::Editing, "d", 6), prefs(), 6).is_none());
    assert!(s
        .apply(step(Kind::Testing, "c", 15_000), prefs(), 15_000)
        .is_none());
    s.apply(step(Kind::Attention, "a", 15_001), prefs(), 15_001)
        .unwrap();
    assert_eq!(
        s.apply(step(Kind::Typing, "a", 15_002), prefs(), 15_002)
            .unwrap()
            .kind,
        Kind::Resume
    );
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 0);
    assert!(s
        .apply(step(Kind::Resume, "e", 15_003), prefs(), 15_003)
        .is_none());
    assert!(s
        .apply(step(Kind::Command, "e", 15_004), prefs(), 15_004)
        .is_none());
}

#[test]
fn codex_desktop_can_start_with_a_correlated_tool_call() {
    let mut s = Sessions::default();
    let step = |turn: &str, kind, at| Event {
        turn: Some(turn.repeat(32)),
        ..event(
            Tool::Codex,
            kind,
            at,
            (!matches!(kind, Kind::Start | Kind::End)).then_some("d"),
        )
    };
    let active = |s: &Sessions| s.snapshot(prefs(), None).codex.active;
    // A desktop turn may omit UserPromptSubmit. Never synthesize an extra Start.
    for (id, kind, expected, at) in [
        ("a", Kind::Testing, Kind::Testing, 1),
        ("b", Kind::Command, Kind::Command, 10),
        ("c", Kind::Editing, Kind::Typing, 20),
    ] {
        let notice = s.apply(step(id, kind, at), prefs(), at).unwrap();
        assert_eq!((notice.kind, active(&s)), (expected, 1));
        // An unrelated pre-tool event cannot replace a currently active turn.
        assert!(s.apply(step("f", kind, at), prefs(), at).is_none());
        assert!(s
            .apply(step(id, Kind::Start, at + 1), prefs(), at + 1)
            .is_none());
        assert!(s.apply(step(id, kind, at + 2), prefs(), at + 2).is_none());
        // A parallel request can have been created before the first observed tool.
        s.apply(step(id, Kind::Attention, at - 1), prefs(), at + 3)
            .unwrap();
        s.apply(step(id, Kind::Resume, at + 4), prefs(), at + 4)
            .unwrap();
        assert_eq!(s.snapshot(prefs(), None).codex.pending, 0);
        s.apply(step(id, Kind::End, at + 5), prefs(), at + 5)
            .unwrap();
        assert_eq!(active(&s), 0);
        assert!(s.apply(step(id, kind, at + 6), prefs(), at + 6).is_none());
    }
    // A retry from a previous, already-closed turn must stay closed.
    assert!(s.apply(step("a", Kind::Testing, 27), prefs(), 27).is_none());
    assert_eq!(active(&s), 0);
}

#[test]
fn late_submissions_do_not_erase_pending_approvals_or_restart_a_finished_turn() {
    let mut s = Sessions::default();
    let step = |kind, at| Event {
        turn: Some("a".repeat(32)),
        ..event(
            Tool::Codex,
            kind,
            at,
            (kind == Kind::Attention).then_some("b"),
        )
    };
    s.apply(step(Kind::Attention, 1), prefs(), 1).unwrap();
    assert!(s.apply(step(Kind::Start, 2), prefs(), 2).is_none());
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 1);
    s.apply(step(Kind::End, 3), prefs(), 3).unwrap();
    assert!(s.apply(step(Kind::Start, 4), prefs(), 4).is_none());
    assert_eq!(s.snapshot(prefs(), None).codex.active, 0);
}

#[test]
fn anonymous_or_post_tool_events_cannot_reopen_a_turn() {
    let mut s = Sessions::default();
    for (tool, kind, request) in [
        (Tool::Codex, Kind::Editing, None),
        (Tool::Codex, Kind::Command, None),
        (Tool::Codex, Kind::Testing, None),
        (Tool::Claude, Kind::Testing, Some("a")),
        (Tool::Codex, Kind::Typing, Some("a")),
        (Tool::Codex, Kind::Resume, Some("a")),
    ] {
        let e = Event {
            turn: Some("a".repeat(32)),
            ..event(tool, kind, 1, request)
        };
        assert!(s.apply(e, prefs(), 1).is_none());
    }
    assert_eq!(s.snapshot(prefs(), None).revision, 0);
}

#[test]
fn codex_post_only_is_transient_deduplicated_and_yields_to_live_work() {
    let step = |kind, completed, request, at| Event {
        turn: Some("a".repeat(32)),
        completed,
        ..event(Tool::Codex, kind, at, Some(request))
    };
    for (work, expected) in [
        (Kind::Testing, Kind::Testing),
        (Kind::Command, Kind::Command),
        (Kind::Editing, Kind::Typing),
    ] {
        let mut s = Sessions::default();
        let post = |id, at| step(Kind::Resume, Some(work), id, at);
        assert_eq!(s.apply(post("b", 1), prefs(), 1).unwrap().kind, expected);
        assert!(s.apply(post("b", 2), prefs(), 2).is_none());
        assert!(s.apply(step(work, None, "b", 3), prefs(), 3).is_none());
        assert_eq!(s.snapshot(prefs(), None).codex.active, 0);
        // A separate pre-tool call promotes this turn without replaying the pose.
        let notice = s.apply(step(work, None, "c", 4), prefs(), 4).unwrap();
        assert_eq!(notice.kind, Kind::Resume);
        assert_eq!(s.snapshot(prefs(), None).codex.active, 1);
        assert!(s.apply(post("c", 5), prefs(), 5).is_none());
        s.apply(step(Kind::Attention, None, "d", 6), prefs(), 6)
            .unwrap();
        assert_eq!(s.snapshot(prefs(), None).codex.pending, 1);
        // Even beyond cooldown, a matched approval must be cleared quietly.
        assert_eq!(
            s.apply(post("d", 15000), prefs(), 15000).unwrap().kind,
            Kind::Resume
        );
        assert_eq!(s.snapshot(prefs(), None).codex.pending, 0);
        s.apply(step(Kind::End, None, "e", 15001), prefs(), 15001)
            .unwrap();
        assert!(s.apply(post("f", 15002), prefs(), 15002).is_none());
        assert_eq!(s.snapshot(prefs(), None).codex.active, 0);
    }
}

#[test]
fn post_activity_is_restricted_to_identified_codex_tool_completions() {
    let mut s = Sessions::default();
    for (tool, kind, activity, turn, request) in [
        (
            Tool::Claude,
            Kind::Resume,
            Kind::Command,
            Some("a"),
            Some("b"),
        ),
        (Tool::Codex, Kind::Resume, Kind::Testing, None, Some("b")),
        (Tool::Codex, Kind::Resume, Kind::Editing, Some("a"), None),
        (
            Tool::Codex,
            Kind::Start,
            Kind::Testing,
            Some("a"),
            Some("b"),
        ),
        (
            Tool::Codex,
            Kind::Resume,
            Kind::Passed,
            Some("a"),
            Some("b"),
        ),
    ] {
        let e = Event {
            completed: Some(activity),
            turn: turn.map(|id| id.repeat(32)),
            ..event(tool, kind, 1, request)
        };
        assert!(s.apply(e, prefs(), 1).is_none());
    }
    assert_eq!(s.snapshot(prefs(), None).revision, 0);
}

#[test]
fn an_identified_approval_can_lead_a_new_desktop_turn() {
    let mut s = Sessions::default();
    let step = |turn: &str, kind, at| Event {
        turn: Some(turn.repeat(32)),
        ..event(Tool::Codex, kind, at, Some("b"))
    };
    s.apply(step("a", Kind::End, 1), prefs(), 1).unwrap();
    s.apply(step("c", Kind::Attention, 2), prefs(), 2).unwrap();
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 1);
    assert!(s.apply(step("a", Kind::Attention, 3), prefs(), 3).is_none());
    assert_eq!(s.snapshot(prefs(), None).codex.pending, 1);
}

#[test]
fn verified_results_do_not_finish_active_turns_or_resolve_approvals() {
    let mut s = Sessions::default();
    s.apply(
        event(Tool::Codex, Kind::Attention, 1, Some("a")),
        prefs(),
        1,
    )
    .unwrap();
    for (idx, kind) in [Kind::Passed, Kind::CheckFailed, Kind::RunFailed]
        .into_iter()
        .enumerate()
    {
        let mut e = event(Tool::Codex, kind, 2, None);
        e.session = format!("{idx:032x}");
        assert_eq!(s.apply(e, prefs(), 2).unwrap().kind, kind);
    }
    assert!(s
        .apply(event(Tool::Codex, Kind::Passed, 3, Some("a")), prefs(), 3)
        .is_none());
    assert!(s
        .apply(event(Tool::Claude, Kind::RunFailed, 3, None), prefs(), 3)
        .is_some());
    let mut duplicate = event(Tool::Codex, Kind::Passed, 4, None);
    duplicate.session = "0".repeat(32);
    assert!(s.apply(duplicate, prefs(), 4).is_none());
    let snap = s.snapshot(prefs(), None);
    assert_eq!((snap.codex.active, snap.codex.pending), (1, 1));
    assert_eq!(snap.claude.active, 0);
    assert_eq!(
        s.apply(event(Tool::Codex, Kind::End, 5, None), prefs(), 5)
            .unwrap()
            .kind,
        Kind::End
    );
}

#[test]
fn subagents_do_not_finish_the_parent_or_create_phantom_sessions() {
    let mut s = Sessions::default();
    let child = |kind| event(Tool::Claude, kind, 2, Some("a"));
    assert!(s.apply(child(Kind::Join), prefs(), 2).is_none());
    s.apply(event(Tool::Claude, Kind::Start, 1, None), prefs(), 1)
        .unwrap();
    s.apply(child(Kind::Join), prefs(), 2).unwrap();
    assert!(s.apply(child(Kind::Join), prefs(), 2).is_none());
    assert_eq!(s.snapshot(prefs(), None).claude.workers, 1);
    s.apply(child(Kind::Leave), prefs(), 2).unwrap();
    assert_eq!(s.snapshot(prefs(), None).claude.active, 1);
    assert_eq!(s.snapshot(prefs(), None).claude.workers, 0);
    s.apply(child(Kind::Join), prefs(), 2).unwrap();
    let off = Preferences {
        team: false,
        ..prefs()
    };
    assert_eq!(s.settings_changed(off).claude.workers, 0);
    assert!(s.apply(child(Kind::Join), off, 2).is_none());
}

#[test]
fn malformed_or_stale_messages_never_reach_the_ui() {
    let mut s = Sessions::default();
    let mut e = event(Tool::Codex, Kind::Start, 1, None);
    e.session = "raw-session".into();
    assert!(s.apply(e, prefs(), 1).is_none());
    assert!(s
        .apply(event(Tool::Codex, Kind::Start, 1, None), prefs(), 30002)
        .is_none());
    let raw = serde_json::json!({"token":"", "tool":"claude", "session":"id", "kind":"start", "at":2, "prompt":"secret"});
    assert!(serde_json::from_value::<Event>(raw).is_err());
    assert_eq!(s.snapshot(prefs(), None).revision, 0);
}

#[test]
#[ignore = "requires Node.js to run the optional command hook"]
fn command_hook_round_trip() {
    let home = std::env::temp_dir().join(format!("yb-hooks-{}-{}", std::process::id(), now()));
    let path = home.join(".yierbubu/ai-v1.json");
    let (tx, rx) = mpsc::channel();
    let listener = Listener::start(path.clone(), prefs(), move |event, _| {
        tx.send(event.unwrap()).unwrap();
        None
    })
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o077, 0);
    }

    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/ai-hook.mjs");
    let invoke = |args: &[&str], input: &str| {
        let mut child = Command::new("node")
            .arg(&script)
            .args(args)
            .env("HOME", &home)
            .env("USERPROFILE", &home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success());
        assert!(output.stdout.is_empty() && output.stderr.is_empty());
    };
    let run = |tool: &str, input: &str| invoke(&[tool], input);
    for tool in ["codex", "claude"] {
        let config = Command::new("node")
            .arg(&script)
            .args(["--config", tool])
            .output()
            .unwrap();
        assert!(config.status.success() && config.stderr.is_empty());
        let config: serde_json::Value = serde_json::from_slice(&config.stdout).unwrap();
        let groups = config["hooks"].as_object().unwrap();
        assert!(groups.contains_key("PreToolUse") && groups.contains_key("UserPromptSubmit"));
        for group in groups.values() {
            let hook = &group[0]["hooks"][0];
            assert_eq!(
                hook["statusMessage"].as_str(),
                (tool == "codex").then_some("YIERBUBU · 同步桌宠状态")
            );
        }

        let mut sessions = Sessions::default();
        for (name, expected) in [
            ("UserPromptSubmit", Kind::Start),
            ("SubagentStart", Kind::Join),
            ("SubagentStop", Kind::Leave),
            ("PermissionRequest", Kind::Attention),
            ("PostToolUse", Kind::Typing),
            ("Stop", Kind::End),
        ] {
            let input = serde_json::json!({
                "session_id": "sensitive-session", "hook_event_name": name,
                "tool_use_id": "raw-tool-id", "tool_name":"Edit", "cwd":"/private",
                "agent_id": if name.starts_with("Subagent") { Some("sensitive-child") } else { None },
                "prompt":"sensitive", "tool_input":{"command":"secret"}
            });
            run(tool, &input.to_string());
            let e = rx.recv_timeout(Duration::from_secs(3)).unwrap();
            assert_eq!(e.kind, expected);
            assert_ne!(e.session, "sensitive-session");
            let notice = sessions.apply(e, prefs(), now()).unwrap();
            let snapshot =
                serde_json::to_string(&sessions.snapshot(prefs(), Some(notice))).unwrap();
            for word in [
                "sensitive",
                "secret",
                "private",
                "raw-tool-id",
                &listener.token,
            ] {
                assert!(!snapshot.contains(word));
            }
        }
    }
    // Only an explicit Codex null is deferred. Older payloads without the
    // field, ordinary submissions, and Claude continue to announce starts.
    for (tool, transcript) in [("codex", Some("private-path")), ("claude", None)] {
        let input = serde_json::json!({
            "session_id":"private","hook_event_name":"UserPromptSubmit",
            "turn_id":"one","transcript_path":transcript
        });
        run(tool, &input.to_string());
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(3)).unwrap().kind,
            Kind::Start
        );
    }
    run(
        "codex",
        r#"{"session_id":"private","turn_id":"one","hook_event_name":"UserPromptSubmit","transcript_path":null}"#,
    );
    run(
        "codex",
        r#"{"session_id":"private","turn_id":"one","tool_use_id":"tool","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"node --test demo.mjs"},"transcript_path":null}"#,
    );
    let first = rx.recv_timeout(Duration::from_secs(3)).unwrap();
    assert_eq!(first.kind, Kind::Testing);
    let mut desktop = Sessions::default();
    assert_eq!(
        desktop.apply(first, prefs(), now()).unwrap().kind,
        Kind::Testing
    );
    assert_eq!(desktop.snapshot(prefs(), None).codex.active, 1);
    run(
        "codex",
        r#"{"session_id":"private","turn_id":"one","hook_event_name":"Stop","transcript_path":null}"#,
    );
    let end = rx.recv_timeout(Duration::from_secs(3)).unwrap();
    assert_eq!(desktop.apply(end, prefs(), now()).unwrap().kind, Kind::End);
    assert_eq!(desktop.snapshot(prefs(), None).codex.active, 0);

    // 明确的非零退出状态只报告当次工具失败，同时保留正常的结束配对。
    run(
        "codex",
        r#"{"session_id":"private","turn_id":"one","tool_use_id":"failed-call","hook_event_name":"PostToolUse","tool_name":"Bash","tool_response":{"exit_code":1}}"#,
    );
    let mut received = [false; 2];
    for _ in 0..2 {
        // 两个独立 UDP 数据包的到达顺序不影响判定。
        match rx.recv_timeout(Duration::from_secs(3)).unwrap().kind {
            Kind::Resume => received[0] = true,
            Kind::ToolFailed => received[1] = true,
            kind => panic!("unexpected hook event: {kind:?}"),
        }
    }
    assert_eq!(received, [true, true]);

    for (tool, command, expected) in [
        ("Bash", "npm run test:ci", Kind::Testing),
        ("Bash", "node --test smoke.test.js", Kind::Testing),
        ("Bash", "python3 -m pytest -q", Kind::Testing),
        ("PowerShell", "cargo test --locked", Kind::Testing),
        ("Bash", "echo 'npm test'", Kind::Command),
        ("Bash", "npm test && do-other-things", Kind::Command),
        ("Bash", "npm run contest", Kind::Command),
        ("apply_patch", "private path", Kind::Editing),
        ("Write", "private path", Kind::Editing),
    ] {
        let input = serde_json::json!({
            "session_id":"private", "hook_event_name":"PreToolUse","tool_name":tool,
            "tool_input":{"command":command}, "tool_use_id":"private request"
        });
        run("claude", &input.to_string());
        let received = rx.recv_timeout(Duration::from_secs(3)).unwrap();
        assert_eq!(received.kind, expected);
        assert_eq!(received.request.unwrap().len(), 32);
    }
    // A local desktop command can arrive only as a PostToolUse. The
    // fallback must not invent an active turn or imply a passing test.
    for (tool_name, expected) in [
        ("Bash", Kind::Testing),
        ("apply_patch", Kind::Typing),
        ("Read", Kind::Resume),
    ] {
        let input = serde_json::json!({
            "session_id":"post-only", "turn_id":"one", "tool_use_id":"one",
            "hook_event_name":"PostToolUse", "tool_name":tool_name,
            "tool_input":{"command":"node --test demo.mjs"}
        });
        run("codex", &input.to_string());
        let e = rx.recv_timeout(Duration::from_secs(3)).unwrap();
        let mut s = Sessions::default();
        let result = s.apply(e, prefs(), now());
        if expected == Kind::Resume {
            assert!(result.is_none());
        } else {
            assert_eq!(result.unwrap().kind, expected);
        }
        assert_eq!(s.snapshot(prefs(), None).codex.active, 0);
    }
    let header =
        "{\"type\":\"thread.started\",\"thread_id\":\"temporary\"}\n{\"type\":\"turn.started\"}\n";
    invoke(
        &["--codex-json"],
        &format!("{header}{{\"type\":\"turn.completed\"}}\n"),
    );
    invoke(&["--codex-json"], "{\"type\":\"turn.failed\"}\n");
    invoke(&["--report", "codex", "unknown", "ci-job"], "");
    run(
        "codex",
        r#"{"session_id":"private","hook_event_name":"TaskCompleted"}"#,
    );
    run(
        "claude",
        r#"{"session_id":"private","hook_event_name":"PreToolUse","tool_name":"Read"}"#,
    );
    assert!(rx.recv_timeout(Duration::from_millis(150)).is_err());
    invoke(
        &["--codex-json"],
        &format!("{header}{{\"type\":\"turn.failed\",\"error\":\"private\"}}"),
    );
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(3)).unwrap().kind,
        Kind::RunFailed
    );
    let init = r#"{"type":"system","subtype":"init","session_id":"private"}"#;
    let failure = r#"{"type":"result","session_id":"private","is_error":true,"api_error_status":403,"result":"secret"}"#;
    invoke(&["--claude-json"], failure);
    for line in [
        r#"{"type":"result","session_id":"private","is_error":false,"api_error_status":403}"#,
        r#"{"type":"result","session_id":"private","is_error":true}"#,
        r#"{"type":"result","session_id":"other","is_error":true,"api_error_status":403}"#,
        r#"{"type":"assistant","session_id":"private","is_error":true,"api_error_status":403}"#,
    ] {
        invoke(&["--claude-json"], &format!("{init}\n{line}\n"));
    }
    assert!(rx.recv_timeout(Duration::from_millis(150)).is_err());
    invoke(&["--claude-json"], &format!("{init}\n{failure}"));
    let error = rx.recv_timeout(Duration::from_secs(3)).unwrap();
    assert_eq!(error.tool, Tool::Claude);
    assert_eq!(error.kind, Kind::RunFailed);
    assert_eq!(error.session.len(), 32);
    for (status, expected) in [("passed", Kind::Passed), ("failed", Kind::CheckFailed)] {
        invoke(&["--report", "claude", status, "ci-job"], "");
        let result = rx.recv_timeout(Duration::from_secs(3)).unwrap();
        assert_eq!(result.kind, expected);
        assert_ne!(result.session, "ci-job");
    }
    let child = |tool: &str, event: &str, id: Option<&str>| {
        let input = serde_json::json!({
            "hook_event_name": event, "session_id": "parent-session", "agent_id": "child-agent",
            "tool_name": "Edit", "tool_use_id": id,
        });
        run(tool, &input.to_string());
    };
    for team in [true, false] {
        let settings = Preferences { team, ..prefs() };
        listener.publish(settings).unwrap();
        let mut sessions = Sessions::default();
        child("claude", "PermissionRequest", None);
        let prompt = rx.recv_timeout(Duration::from_secs(3)).unwrap();
        assert_eq!((prompt.kind, &prompt.request), (Kind::Attention, &None));
        sessions.apply(prompt, settings, now()).unwrap();
        assert_eq!(sessions.snapshot(settings, None).claude.pending, 0);
        for end in ["PostToolUse", "PostToolUseFailure", "PermissionDenied"] {
            child("claude", "PermissionRequest", Some(end));
            let prompt = rx.recv_timeout(Duration::from_secs(3)).unwrap();
            assert_eq!(prompt.kind, Kind::Attention);
            let request = prompt.request.clone().unwrap();
            assert_ne!(request, end);
            sessions.apply(prompt, settings, now()).unwrap();
            assert_eq!(sessions.snapshot(settings, None).claude.pending, 1);
            child("claude", end, Some(end));
            let done = rx.recv_timeout(Duration::from_secs(3)).unwrap();
            assert_eq!(done.kind, Kind::Resume);
            assert_eq!(done.request.as_ref(), Some(&request));
            sessions.apply(done, settings, now()).unwrap();
            assert_eq!(sessions.snapshot(settings, None).claude.pending, 0);
        }
        child("claude", "PostToolUse", None);
        child("claude", "PreToolUse", Some("ignored"));
        child("claude", "Stop", None);
        child("codex", "PermissionRequest", Some("ignored"));
        if !team {
            child("claude", "SubagentStart", None);
        }
        assert!(rx.recv_timeout(Duration::from_millis(150)).is_err());
    }
    listener
        .publish(Preferences {
            claude: true,
            ..Default::default()
        })
        .unwrap();
    run(
        "codex",
        r#"{"hook_event_name":"UserPromptSubmit","session_id":"off"}"#,
    );
    run("codex", "not JSON");
    run(
        "claude",
        r#"{"hook_event_name":"Unknown","session_id":"123"}"#,
    );
    let invalid = br#"{"token":"wrong","tool":"codex","kind":"end","session":"bad","at":0}"#;
    listener
        .socket
        .send_to(invalid, listener.socket.local_addr().unwrap())
        .unwrap();
    assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());
    drop(listener);
    assert!(!path.exists());
    run("claude", "{}");
    fs::remove_dir_all(home).unwrap();
}

/** 两条并行命令只计一个工作会话，最后一条结束才回到思考。 */
#[test]
fn codex_work_survives_overlapping_calls() {
    let mut sessions = Sessions::default();
    // 第二条命令处于动作冷却内，仍需追踪它的结束事件。
    for (index, (kind, id, working)) in [
        (Kind::Start, None, 0),
        (Kind::Command, Some("a"), 1),
        (Kind::Command, Some("b"), 1),
        (Kind::Resume, Some("a"), 1),
        (Kind::Resume, Some("b"), 0),
        (Kind::End, None, 0),
    ].into_iter().enumerate() {
        let at = index as u64;
        let mut input = event(Tool::Codex, kind, at, id);
        input.turn = Some("c".repeat(32));
        sessions.apply(input, prefs(), at);
        assert_eq!(sessions.snapshot(prefs(), None).codex.working, working);
    }
    assert_eq!(sessions.snapshot(prefs(), None).codex.active, 0);
}
