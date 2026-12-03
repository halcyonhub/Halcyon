use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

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

    /// Raw bot log lines: the only unthrottled, high-volume stream, and one a lagging
    /// subscriber may lose without its UI ending up in a wrong state. Everything else is
    /// a control event that must reach every live subscriber — including progress frames,
    /// which are rate-limited at the source and carry state changes (paused, cancelled,
    /// done) that the next frame does not reliably repeat.
    pub fn is_sheddable(&self) -> bool {
        matches!(self, CoreEvent::RunnerLog(_))
    }
}

const DEFAULT_SUBSCRIBER_CAPACITY: usize = 256;
const DESKTOP_SUBSCRIBER_CAPACITY: usize = 2048;

/// Sheddable events may only fill this share of a subscriber queue; the rest is headroom
/// reserved for control events, so a stdout burst can never crowd out `running: false`.
fn sheddable_limit(capacity: usize) -> usize {
    (capacity * 3 / 4).max(1)
}

static NEXT_SUBSCRIBER_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Default)]
struct QueueState {
    events: VecDeque<CoreEvent>,
    /// Set when the sink prunes this subscriber; the receiver drains what is queued and
    /// then reports `Disconnected`, like an `mpsc` channel whose sender was dropped.
    closed: bool,
}

#[derive(Default)]
struct SubscriberQueue {
    state: Mutex<QueueState>,
    ready: Condvar,
}

impl SubscriberQueue {
    fn lock(&self) -> MutexGuard<'_, QueueState> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn close(&self) {
        self.lock().closed = true;
        self.ready.notify_all();
    }
}

enum Admission {
    Queued,
    Shed,
    Overflow,
}

struct SubscriberEntry {
    id: u64,
    queue: Arc<SubscriberQueue>,
    capacity: usize,
    drop_on_full: bool,
}

impl SubscriberEntry {
    fn offer(&self, event: &CoreEvent) -> Admission {
        let mut q = self.queue.lock();
        let len = q.events.len();
        if event.is_sheddable() {
            if len >= sheddable_limit(self.capacity) {
                return Admission::Shed;
            }
        } else if len >= self.capacity {
            // Make room by evicting the oldest sheddable frame; control events are only
            // refused when the queue is entirely control events (a wedged consumer).
            match q.events.iter().position(CoreEvent::is_sheddable) {
                Some(pos) => {
                    q.events.remove(pos);
                }
                None => return Admission::Overflow,
            }
        }
        q.events.push_back(event.clone());
        drop(q);
        self.queue.ready.notify_one();
        Admission::Queued
    }
}

/// RAII subscription handle over a bounded per-subscriber event queue.
///
/// Exposes the `recv` / `try_recv` / `recv_timeout` surface of `mpsc::Receiver`.
/// Dropping this handle immediately removes the subscriber from its `EventSink`.
pub struct EventSubscription {
    id: u64,
    queue: Arc<SubscriberQueue>,
    subscribers: Arc<Mutex<Vec<SubscriberEntry>>>,
}

impl EventSubscription {
    /// Block until an event arrives, or return `Err` once the sink pruned this subscriber
    /// and its queue is drained.
    pub fn recv(&self) -> Result<CoreEvent, mpsc::RecvError> {
        let mut q = self.queue.lock();
        loop {
            if let Some(ev) = q.events.pop_front() {
                return Ok(ev);
            }
            if q.closed {
                return Err(mpsc::RecvError);
            }
            q = self.queue.ready.wait(q).unwrap_or_else(|e| e.into_inner());
        }
    }

    pub fn try_recv(&self) -> Result<CoreEvent, mpsc::TryRecvError> {
        let mut q = self.queue.lock();
        match q.events.pop_front() {
            Some(ev) => Ok(ev),
            None if q.closed => Err(mpsc::TryRecvError::Disconnected),
            None => Err(mpsc::TryRecvError::Empty),
        }
    }

    pub fn recv_timeout(&self, timeout: Duration) -> Result<CoreEvent, mpsc::RecvTimeoutError> {
        let deadline = Instant::now() + timeout;
        let mut q = self.queue.lock();
        loop {
            if let Some(ev) = q.events.pop_front() {
                return Ok(ev);
            }
            if q.closed {
                return Err(mpsc::RecvTimeoutError::Disconnected);
            }
            let now = Instant::now();
            if now >= deadline {
                return Err(mpsc::RecvTimeoutError::Timeout);
            }
            q = self
                .queue
                .ready
                .wait_timeout(q, deadline - now)
                .map(|(guard, _)| guard)
                .unwrap_or_else(|e| e.into_inner().0);
        }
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
/// Cloning `EventSink` shares the underlying subscriber list. Each queue reserves its top
/// quarter for control events (see [`CoreEvent::is_sheddable`]); stalled subscribers that
/// still overflow are pruned (SSE) or refused the frame (desktop), and dropping an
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
        let queue = Arc::new(SubscriberQueue::default());
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.push(SubscriberEntry {
                id,
                queue: Arc::clone(&queue),
                capacity,
                drop_on_full,
            });
        }
        EventSubscription {
            id,
            queue,
            subscribers: Arc::clone(&self.subscribers),
        }
    }

    /// Register a new bounded subscriber (capacity 256). Stalled or disconnected
    /// subscribers are pruned cleanly on publish.
    pub fn subscribe(&self) -> EventSubscription {
        self.subscribe_inner(DEFAULT_SUBSCRIBER_CAPACITY, true)
    }

    /// Register a higher-capacity bounded subscriber for the in-process desktop UI
    /// forwarder. Never blocks publishers; sheds excess log/progress burst frames rather
    /// than permanently disconnecting the desktop UI.
    pub fn subscribe_desktop(&self) -> EventSubscription {
        self.subscribe_inner(DESKTOP_SUBSCRIBER_CAPACITY, false)
    }

    /// Broadcast an event to all currently connected subscribers without blocking.
    pub fn emit(&self, event: CoreEvent) {
        if let Ok(mut subs) = self.subscribers.lock() {
            subs.retain(|entry| match entry.offer(&event) {
                Admission::Queued | Admission::Shed => true,
                Admission::Overflow if entry.drop_on_full => {
                    entry.queue.close();
                    false
                }
                Admission::Overflow => true,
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

    fn log(i: usize) -> RunnerLogEvent {
        RunnerLogEvent {
            line: format!("line {i}"),
            stream: "stdout".to_string(),
            game: "GenshinImpact".to_string(),
        }
    }

    fn stopped() -> RunnerStateEvent {
        RunnerStateEvent {
            running: false,
            game: Some("All".to_string()),
            exit_code: Some(0),
            message: Some("All dailies completed".to_string()),
        }
    }

    fn drain(rx: &EventSubscription) -> Vec<CoreEvent> {
        let mut out = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            out.push(ev);
        }
        out
    }

    #[test]
    fn control_events_survive_a_3000_line_log_burst() {
        let sink = EventSink::new();
        let desktop = sink.subscribe_desktop();
        let sse = sink.subscribe();

        for i in 0..3000 {
            sink.emit_runner_log(log(i));
        }
        sink.emit_runner_state(stopped());
        sink.emit_power_countdown(PowerCountdownEvent {
            active: false,
            action: "shutdown".to_string(),
            seconds_total: 30,
            routine_name: "Nightly".to_string(),
        });

        // Both subscribers stay connected and receive both control events, in order, after
        // the log lines that fit under the sheddable share of their queue.
        assert_eq!(sink.subscriber_count(), 2);
        for (rx, capacity) in [
            (&desktop, DESKTOP_SUBSCRIBER_CAPACITY),
            (&sse, DEFAULT_SUBSCRIBER_CAPACITY),
        ] {
            let events = drain(rx);
            let logs = events.iter().filter(|e| e.is_sheddable()).count();
            assert_eq!(logs, sheddable_limit(capacity));
            let names: Vec<&str> = events[logs..].iter().map(|e| e.event_name()).collect();
            assert_eq!(names, ["runner:state", "routine:power_countdown"]);
            match &events[logs] {
                CoreEvent::RunnerState(ev) => assert!(!ev.running),
                other => panic!("unexpected event: {other:?}"),
            }
        }
    }

    #[test]
    fn full_queue_evicts_oldest_log_for_a_control_event() {
        let sink = EventSink::new();
        let rx = sink.subscribe();
        // Fill the reserved headroom with control events, leaving the queue exactly full.
        for i in 0..sheddable_limit(DEFAULT_SUBSCRIBER_CAPACITY) {
            sink.emit_runner_log(log(i));
        }
        for _ in sheddable_limit(DEFAULT_SUBSCRIBER_CAPACITY)..DEFAULT_SUBSCRIBER_CAPACITY {
            sink.emit_routine_node_state(NodeStateEvent {
                routine_id: "r".to_string(),
                node_id: "n".to_string(),
                status: "running".to_string(),
                detail: None,
            });
        }
        sink.emit_runner_state(stopped());

        assert_eq!(sink.subscriber_count(), 1);
        let events = drain(&rx);
        assert_eq!(events.len(), DEFAULT_SUBSCRIBER_CAPACITY);
        match &events[0] {
            CoreEvent::RunnerLog(l) => assert_eq!(l.line, "line 1", "oldest log was evicted"),
            other => panic!("unexpected event: {other:?}"),
        }
        assert_eq!(events.last().map(CoreEvent::event_name), Some("runner:state"));
    }

    #[test]
    fn wedged_sse_subscriber_is_pruned_but_desktop_is_kept() {
        let sink = EventSink::new();
        let sse = sink.subscribe();
        let desktop = sink.subscribe_desktop();
        for _ in 0..=DESKTOP_SUBSCRIBER_CAPACITY {
            sink.emit_runner_state(stopped());
        }
        assert_eq!(sink.subscriber_count(), 1, "only the desktop subscriber remains");
        assert_eq!(drain(&sse).len(), DEFAULT_SUBSCRIBER_CAPACITY);
        assert_eq!(
            sse.try_recv().err(),
            Some(mpsc::TryRecvError::Disconnected),
            "a pruned SSE stream reports disconnection so the client reconnects"
        );
        assert_eq!(drain(&desktop).len(), DESKTOP_SUBSCRIBER_CAPACITY);
    }

    #[test]
    fn only_log_lines_are_sheddable() {
        let mut progress = ActivityProgressEvent {
            key: "k".to_string(),
            title: "t".to_string(),
            stage: "downloading".to_string(),
            message: String::new(),
            percent: Some(10),
            downloaded_bytes: 0,
            total_bytes: None,
            speed_bps: 0,
        };
        // Progress frames carry state changes ("paused", "canceled", ...) under stage
        // names no fixed list can track, so none of them may be shed.
        assert!(!CoreEvent::ActivityProgress(progress.clone()).is_sheddable());
        progress.stage = "done".to_string();
        assert!(!CoreEvent::ActivityProgress(progress).is_sheddable());
        assert!(!CoreEvent::RunnerState(stopped()).is_sheddable());
        assert!(CoreEvent::RunnerLog(log(0)).is_sheddable());
    }

    #[test]
    fn recv_timeout_wakes_on_emit_from_another_thread() {
        let sink = EventSink::new();
        let rx = sink.subscribe();
        let publisher = sink.clone();
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(20));
            publisher.emit_runner_state(stopped());
        });
        let ev = rx.recv_timeout(Duration::from_secs(5)).expect("event delivered");
        assert_eq!(ev.event_name(), "runner:state");
        handle.join().expect("publisher thread");
        assert_eq!(
            rx.recv_timeout(Duration::from_millis(10)).err(),
            Some(mpsc::RecvTimeoutError::Timeout)
        );
    }
}
