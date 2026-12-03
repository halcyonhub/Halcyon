use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::ops::Deref;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};

use crate::game_tracker::GameRuntimeSnapshot;
use crate::game_updater::{GameUpdaterJobState, VerifyReport};
use crate::routines::{NodeStateEvent, PowerCountdownEvent, RoutineStateEvent};
use crate::runner::{RunnerLogEvent, RunnerStateEvent};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActivityProgressEvent {
    pub key: String,
    pub title: String,
    pub stage: String,
    pub message: String,
    pub percent: Option<u8>,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub speed_bps: u64,
}

/// Typed events emitted by `halcyon-core` services.
///
/// Consumed concurrently by:
/// - `web_bridge` SSE streams (port 1422)
/// - `src-tauri` forwarding bridge (`AppHandle::emit`)
/// - Future GPUI views (`apps/gpui`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum CoreEvent {
    RunnerLog(RunnerLogEvent),
    RunnerState(RunnerStateEvent),
    RoutineNodeState(NodeStateEvent),
    RoutineState(RoutineStateEvent),
    PowerCountdown(PowerCountdownEvent),
    GameRuntime(GameRuntimeSnapshot),
    ActivityProgress(ActivityProgressEvent),
    GameUpdaterProgress(GameUpdaterJobState),
    GameVerifyDone(VerifyReport),
}

impl CoreEvent {
    /// Wire event name used by both Tauri frontend listeners and SSE frames.
    pub fn event_name(&self) -> &'static str {
        match self {
            CoreEvent::RunnerLog(_) => "runner:log",
            CoreEvent::RunnerState(_) => "runner:state",
            CoreEvent::RoutineNodeState(_) => "routine:node_state",
            CoreEvent::RoutineState(_) => "routine:state",
            CoreEvent::PowerCountdown(_) => "routine:power_countdown",
            CoreEvent::GameRuntime(_) => "game:runtime",
            CoreEvent::ActivityProgress(_) => "activity:progress",
            CoreEvent::GameUpdaterProgress(_) => "game_updater:progress",
            CoreEvent::GameVerifyDone(_) => "game_updater:verify_done",
        }
    }

    /// Serialize the inner event payload as compact JSON.
    pub fn payload_json(&self) -> Result<String, serde_json::Error> {
        match self {
            CoreEvent::RunnerLog(ev) => serde_json::to_string(ev),
            CoreEvent::RunnerState(ev) => serde_json::to_string(ev),
            CoreEvent::RoutineNodeState(ev) => serde_json::to_string(ev),
            CoreEvent::RoutineState(ev) => serde_json::to_string(ev),
            CoreEvent::PowerCountdown(ev) => serde_json::to_string(ev),
            CoreEvent::GameRuntime(ev) => serde_json::to_string(ev),
            CoreEvent::ActivityProgress(ev) => serde_json::to_string(ev),
            CoreEvent::GameUpdaterProgress(ev) => serde_json::to_string(ev),
            CoreEvent::GameVerifyDone(ev) => serde_json::to_string(ev),
        }
    }

    /// Serialize the inner event payload as a `serde_json::Value`.
    pub fn payload_value(&self) -> Result<Value, serde_json::Error> {
        match self {
            CoreEvent::RunnerLog(ev) => serde_json::to_value(ev),
            CoreEvent::RunnerState(ev) => serde_json::to_value(ev),
            CoreEvent::RoutineNodeState(ev) => serde_json::to_value(ev),
            CoreEvent::RoutineState(ev) => serde_json::to_value(ev),
            CoreEvent::PowerCountdown(ev) => serde_json::to_value(ev),
            CoreEvent::GameRuntime(ev) => serde_json::to_value(ev),
            CoreEvent::ActivityProgress(ev) => serde_json::to_value(ev),
            CoreEvent::GameUpdaterProgress(ev) => serde_json::to_value(ev),
            CoreEvent::GameVerifyDone(ev) => serde_json::to_value(ev),
        }
    }
}

const DEFAULT_SUBSCRIBER_CAPACITY: usize = 256;
const DESKTOP_SUBSCRIBER_CAPACITY: usize = 2048;

static NEXT_SUBSCRIBER_ID: AtomicU64 = AtomicU64::new(1);

struct SubscriberEntry {
    id: u64,
    tx: mpsc::SyncSender<CoreEvent>,
    drop_on_full: bool,
}

/// RAII subscription handle wrapping a bounded `mpsc::Receiver<CoreEvent>`.
///
/// Dropping this handle immediately removes the subscriber from its `EventSink`.
pub struct EventSubscription {
    id: u64,
    rx: mpsc::Receiver<CoreEvent>,
    subscribers: Arc<Mutex<Vec<SubscriberEntry>>>,
}

impl Deref for EventSubscription {
    type Target = mpsc::Receiver<CoreEvent>;

    fn deref(&self) -> &Self::Target {
        &self.rx
    }
}

impl Drop for EventSubscription {
    fn drop(&mut self) {
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.retain(|s| s.id != self.id);
        }
    }
}

/// Thread-safe, zero-runtime pub/sub event bus with bounded per-subscriber queues.
///
/// Cloning `EventSink` shares the underlying subscriber list. Disconnected or
/// stalled subscribers are pruned automatically on publish, and dropping an
/// `EventSubscription` unsubscribes immediately via RAII.
#[derive(Clone, Default)]
pub struct EventSink {
    subscribers: Arc<Mutex<Vec<SubscriberEntry>>>,
}

impl EventSink {
    pub fn new() -> Self {
        Self::default()
    }

    fn subscribe_inner(&self, capacity: usize, drop_on_full: bool) -> EventSubscription {
        let id = NEXT_SUBSCRIBER_ID.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::sync_channel(capacity);
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.push(SubscriberEntry {
                id,
                tx,
                drop_on_full,
            });
        }
        EventSubscription {
            id,
            rx,
            subscribers: Arc::clone(&self.subscribers),
        }
    }

    /// Register a new bounded subscriber (capacity 256). Stalled or disconnected
    /// subscribers are pruned cleanly on publish.
    pub fn subscribe(&self) -> EventSubscription {
        self.subscribe_inner(DEFAULT_SUBSCRIBER_CAPACITY, true)
    }

    /// Register a higher-capacity bounded subscriber for the in-process desktop UI
    /// forwarder. Never blocks publishers; drops excess burst frames rather than
    /// permanently disconnecting the desktop UI.
    pub fn subscribe_desktop(&self) -> EventSubscription {
        self.subscribe_inner(DESKTOP_SUBSCRIBER_CAPACITY, false)
    }

    /// Broadcast an event to all currently connected subscribers without blocking.
    pub fn emit(&self, event: CoreEvent) {
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.retain(|entry| match entry.tx.try_send(event.clone()) {
                Ok(()) => true,
                Err(mpsc::TrySendError::Disconnected(_)) => false,
                Err(mpsc::TrySendError::Full(_)) => !entry.drop_on_full,
            });
        }
    }

    pub fn emit_runner_log(&self, ev: RunnerLogEvent) {
        self.emit(CoreEvent::RunnerLog(ev));
    }

    pub fn emit_runner_state(&self, ev: RunnerStateEvent) {
        self.emit(CoreEvent::RunnerState(ev));
    }

    pub fn emit_routine_node_state(&self, ev: NodeStateEvent) {
        self.emit(CoreEvent::RoutineNodeState(ev));
    }

    pub fn emit_routine_state(&self, ev: RoutineStateEvent) {
        self.emit(CoreEvent::RoutineState(ev));
    }

    pub fn emit_power_countdown(&self, ev: PowerCountdownEvent) {
        self.emit(CoreEvent::PowerCountdown(ev));
    }

    pub fn emit_game_runtime(&self, ev: GameRuntimeSnapshot) {
        self.emit(CoreEvent::GameRuntime(ev));
    }

    pub fn emit_activity_progress(&self, ev: ActivityProgressEvent) {
        self.emit(CoreEvent::ActivityProgress(ev));
    }

    pub fn emit_game_updater_progress(&self, ev: GameUpdaterJobState) {
        self.emit(CoreEvent::GameUpdaterProgress(ev));
    }

    pub fn emit_game_verify_done(&self, ev: VerifyReport) {
        self.emit(CoreEvent::GameVerifyDone(ev));
    }

    /// Number of registered subscribers (including any not yet pruned).
    pub fn subscriber_count(&self) -> usize {
        self.subscribers.lock().map(|s| s.len()).unwrap_or(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fanout_to_multiple_subscribers_and_prune_dropped() {
        let sink = EventSink::new();
        let rx1 = sink.subscribe();
        let rx2 = sink.subscribe();
        let rx3 = sink.subscribe();
        assert_eq!(sink.subscriber_count(), 3);

        sink.emit_runner_log(RunnerLogEvent {
            line: "hello".to_string(),
            stream: "stdout".to_string(),
            game: "GenshinImpact".to_string(),
        });

        for rx in [&rx1, &rx2, &rx3] {
            let ev = rx.try_recv().expect("subscriber received runner:log");
            assert_eq!(ev.event_name(), "runner:log");
            match ev {
                CoreEvent::RunnerLog(log) => {
                    assert_eq!(log.line, "hello");
                    assert_eq!(log.game, "GenshinImpact");
                }
                other => panic!("unexpected event: {other:?}"),
            }
        }

        // Drop rx2 and verify subsequent publish prunes it while delivering to rx1 & rx3.
        drop(rx2);
        sink.emit_power_countdown(PowerCountdownEvent {
            active: true,
            action: "sleep".to_string(),
            seconds_total: 30,
            routine_name: "Nightly".to_string(),
        });

        assert_eq!(sink.subscriber_count(), 2);
        for rx in [&rx1, &rx3] {
            let ev = rx.try_recv().expect("live subscriber received countdown");
            assert_eq!(ev.event_name(), "routine:power_countdown");
            let json = ev.payload_json().expect("serializes payload");
            assert!(json.contains("\"secondsTotal\":30"));
            assert!(json.contains("\"routineName\":\"Nightly\""));
        }
    }
}
