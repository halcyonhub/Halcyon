use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{mpsc, Arc, Mutex};

use crate::game_tracker::GameRuntimeSnapshot;
use crate::routines::{NodeStateEvent, PowerCountdownEvent, RoutineStateEvent};
use crate::runner::{RunnerLogEvent, RunnerStateEvent};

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
        }
    }
}

/// Thread-safe, zero-runtime pub/sub event bus.
///
/// Cloning `EventSink` shares the underlying subscriber list. Disconnected
/// receivers are pruned automatically on publish.
#[derive(Clone, Default)]
pub struct EventSink {
    subscribers: Arc<Mutex<Vec<mpsc::Sender<CoreEvent>>>>,
}

impl EventSink {
    pub fn new() -> Self {
        Self::default()
    }

    /// Register a new subscriber and receive all subsequent events.
    pub fn subscribe(&self) -> mpsc::Receiver<CoreEvent> {
        let (tx, rx) = mpsc::channel();
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.push(tx);
        }
        rx
    }

    /// Broadcast an event to all currently connected subscribers.
    pub fn emit(&self, event: CoreEvent) {
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.retain(|tx| tx.send(event.clone()).is_ok());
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
