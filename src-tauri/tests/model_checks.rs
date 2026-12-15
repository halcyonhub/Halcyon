//! Exhaustive state-machine checks (Stateright) for Halcyon's concurrency protocols, plus
//! `#[cfg(kani)]` bounded proofs for arithmetic helpers.
//!
//! The Stateright models are abstractions of the code, written to mirror it step by step:
//! * `AutomationSlotModel` — `runner::AutomationSlot` / `ActiveSlotGuard` (acquire, stop,
//!   guard release by `run_id`, poison-recovering lock). A model-based conformance test
//!   replays random action sequences against the real `AutomationSlot` to keep the two aligned.
//! * `PowerCountdownModel` — `ActiveSlotGuard::await_power_countdown`, `power_cancelled` and
//!   `routines::execute_power_action_with_countdown`.
//! * `UiStateBackoffModel` — the `UiStateStore` writer's retry backoff, driven by the real
//!   `ui_state::flush_retry_delay`.
//!
//! Every model is also checked in a deliberately broken variant, to prove each property can
//! fail (a property that cannot fail proves nothing).

// `cfg(kani)` is set only by `cargo kani`; it is not a cfg Cargo knows about.
#![allow(unexpected_cfgs)]

use std::collections::HashMap;
use std::time::Duration;

use proptest::prelude::*;
use proptest::test_runner::{RngSeed, TestRunner};
use stateright::{Checker, Model, Property};

use halcyon_lib::events::EventSink;
use halcyon_lib::routines::ActiveRoutineRun;
use halcyon_lib::runner::{ActiveRun, ActiveSlotGuard, RunnerState, SlotOutcome};
use halcyon_lib::ui_state::flush_retry_delay;

/* =====================================================================
   1. AUTOMATION SLOT
===================================================================== */

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum Kind {
    Direct,
    Routine,
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum SlotAction {
    StartDirect,
    StartRoutine,
    StopDirect,
    StopRoutine,
    WorkerFinish(u8),
    /// The worker panics while holding the slot lock (poisoning it); its guard still runs
    /// `Drop` during unwinding.
    WorkerPanic(u8),
}

/// The reservation held in `AutomationSlot::entry`.
#[derive(Clone, Debug, Hash, PartialEq, Eq)]
struct Entry {
    run_id: u8,
    kind: Kind,
    stop_requested: bool,
    power_cancel: bool,
}

/// A live `ActiveSlotGuard`. `cancel` is its `Arc<AtomicBool>`, shared with the entry.
#[derive(Clone, Debug, Hash, PartialEq, Eq)]
struct Worker {
    run_id: u8,
    kind: Kind,
    cancel: bool,
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
struct SlotState {
    slot: Option<Entry>,
    workers: Vec<Worker>,
    /// Runs started so far (run ids are `1..=max_runs`), which keeps the graph acyclic.
    started: u8,
    poisoned: bool,
    /// Ghost: a guard released a reservation that belonged to a different run.
    clobbered: bool,
    /// Ghost: a stop reached a live run but left its cancel flag clear.
    stop_ignored: bool,
}

#[derive(Clone, Copy, Debug)]
struct SlotConfig {
    max_runs: u8,
    /// Mutation (historical bug): a stop released the slot immediately.
    stop_clears_slot: bool,
    /// Production: a guard releases the slot only while it still holds its own `run_id`.
    release_checks_run_id: bool,
    /// Production: `request_stop` signals whichever run holds the slot, routine or direct.
    stop_signals_any_kind: bool,
    /// Production: `AutomationSlot::lock` recovers a poisoned mutex.
    lock_recovers_poison: bool,
}

const PRODUCTION_SLOT: SlotConfig = SlotConfig {
    max_runs: 3,
    stop_clears_slot: false,
    release_checks_run_id: true,
    stop_signals_any_kind: true,
    lock_recovers_poison: true,
};

struct AutomationSlotModel(SlotConfig);

impl Model for AutomationSlotModel {
    type State = SlotState;
    type Action = SlotAction;

    fn init_states(&self) -> Vec<SlotState> {
        vec![SlotState {
            slot: None,
            workers: Vec::new(),
            started: 0,
            poisoned: false,
            clobbered: false,
            stop_ignored: false,
        }]
    }

    fn actions(&self, s: &SlotState, actions: &mut Vec<SlotAction>) {
        actions.extend([SlotAction::StartDirect, SlotAction::StartRoutine, SlotAction::StopDirect, SlotAction::StopRoutine]);
        for w in &s.workers {
            actions.push(SlotAction::WorkerFinish(w.run_id));
            actions.push(SlotAction::WorkerPanic(w.run_id));
        }
    }

    fn next_state(&self, s: &SlotState, action: SlotAction) -> Option<SlotState> {
        let cfg = self.0;
        let mut n = s.clone();
        // A poisoned lock either recovers (production) or makes every slot operation fail.
        let lock_ok = !s.poisoned || cfg.lock_recovers_poison;
        match action {
            SlotAction::StartDirect | SlotAction::StartRoutine => {
                if !lock_ok || s.slot.is_some() || s.started >= cfg.max_runs {
                    return None; // refused: "already running" (or out of model budget)
                }
                let kind = if action == SlotAction::StartDirect { Kind::Direct } else { Kind::Routine };
                n.started += 1;
                n.slot = Some(Entry { run_id: n.started, kind, stop_requested: false, power_cancel: false });
                n.workers.push(Worker { run_id: n.started, kind, cancel: false });
            }
            SlotAction::StopDirect | SlotAction::StopRoutine => {
                let entry = n.slot.as_mut()?;
                if !lock_ok {
                    return None;
                }
                let targets_kind = if action == SlotAction::StopDirect { Kind::Direct } else { Kind::Routine };
                if cfg.stop_signals_any_kind || entry.kind == targets_kind {
                    entry.stop_requested = true;
                    entry.power_cancel = true;
                    let run_id = entry.run_id;
                    for w in n.workers.iter_mut().filter(|w| w.run_id == run_id) {
                        w.cancel = true;
                    }
                    if cfg.stop_clears_slot {
                        n.slot = None;
                    }
                }
                if s.workers.iter().any(|w| w.run_id == s.slot.as_ref().unwrap().run_id)
                    && !n.workers.iter().any(|w| w.cancel)
                {
                    n.stop_ignored = true;
                }
            }
            SlotAction::WorkerFinish(id) | SlotAction::WorkerPanic(id) => {
                let idx = n.workers.iter().position(|w| w.run_id == id)?;
                n.workers.remove(idx);
                if matches!(action, SlotAction::WorkerPanic(_)) {
                    n.poisoned = true;
                }
                // `ActiveSlotGuard::drop` takes the entry under `AutomationSlot::lock`.
                if !n.poisoned || cfg.lock_recovers_poison {
                    match &n.slot {
                        Some(e) if e.run_id == id => n.slot = None,
                        Some(_) if !cfg.release_checks_run_id => {
                            n.slot = None;
                            n.clobbered = true;
                        }
                        _ => {}
                    }
                }
            }
        }
        (n != *s).then_some(n)
    }

    fn properties(&self) -> Vec<Property<Self>> {
        vec![
            Property::always("mutual_exclusion", |_, s: &SlotState| {
                // At most one live worker, and a live worker always owns the reservation.
                s.workers.len() <= 1
                    && s.workers.iter().all(|w| s.slot.as_ref().is_some_and(|e| e.run_id == w.run_id))
            }),
            Property::always("no_clobber", |_, s: &SlotState| !s.clobbered),
            Property::always("stop_cancels_routine", |_, s: &SlotState| {
                !s.stop_ignored
                    && s.slot.as_ref().is_none_or(|e| {
                        !e.stop_requested
                            || (e.power_cancel && s.workers.iter().filter(|w| w.run_id == e.run_id).all(|w| w.cancel))
                    })
            }),
            // Invariant backing the liveness check: no reservation outlives its worker.
            Property::always("released_when_owner_gone", |_, s: &SlotState| {
                !s.workers.is_empty() || s.slot.is_none()
            }),
            // The graph is acyclic (run ids only grow), so `eventually` is sound here: every
            // maximal path ends with the whole run budget accepted and the slot idle again.
            Property::eventually("never_wedged", |m: &AutomationSlotModel, s: &SlotState| {
                s.started == m.0.max_runs && s.slot.is_none() && s.workers.is_empty()
            }),
            Property::sometimes("stop_reaches_a_routine", |_, s: &SlotState| {
                s.slot.as_ref().is_some_and(|e| e.kind == Kind::Routine && e.stop_requested)
            }),
            Property::sometimes("run_after_panic", |_, s: &SlotState| s.poisoned && s.slot.is_some()),
        ]
    }
}

fn check<M>(model: M) -> impl Checker<M>
where
    M: Model + Send + Sync + 'static,
    M::State: std::fmt::Debug + std::hash::Hash + Clone + PartialEq + Send + Sync + 'static,
    M::Action: std::fmt::Debug + Clone + PartialEq + Send + Sync + 'static,
{
    model.checker().spawn_bfs().join()
}

#[test]
fn automation_slot_protocol_holds_exhaustively() {
    let checker = check(AutomationSlotModel(PRODUCTION_SLOT));
    checker.assert_properties();
    assert!(checker.is_done());
    assert!(checker.unique_state_count() > 20, "model explored too little: {}", checker.unique_state_count());
}

#[test]
fn automation_slot_properties_can_fail() {
    // Historical bug: stop released the slot and the stale worker's exit cleared the next run.
    let stop_clears = check(AutomationSlotModel(SlotConfig {
        stop_clears_slot: true,
        release_checks_run_id: false,
        ..PRODUCTION_SLOT
    }));
    assert!(stop_clears.discovery("mutual_exclusion").is_some());
    assert!(stop_clears.discovery("no_clobber").is_some());

    // Stop handlers that only cancel their own kind leave the other kind's run going (a
    // direct stop against a routine, or a routine stop against a direct run).
    let kind_only = check(AutomationSlotModel(SlotConfig { stop_signals_any_kind: false, ..PRODUCTION_SLOT }));
    let actions = kind_only.discovery("stop_cancels_routine").expect("counterexample").into_actions();
    let crossed = (actions.contains(&SlotAction::StartRoutine) && actions.contains(&SlotAction::StopDirect))
        || (actions.contains(&SlotAction::StartDirect) && actions.contains(&SlotAction::StopRoutine));
    assert!(crossed, "unexpected counterexample: {actions:?}");

    // A lock that does not recover from poisoning wedges the slot after a worker panic.
    let no_recover = check(AutomationSlotModel(SlotConfig { lock_recovers_poison: false, ..PRODUCTION_SLOT }));
    assert!(no_recover.discovery("released_when_owner_gone").is_some());
    let wedged = no_recover.discovery("never_wedged").expect("counterexample");
    assert!(wedged.into_actions().iter().any(|a| matches!(a, SlotAction::WorkerPanic(_))));
}

/* ---------- conformance: the model against the real AutomationSlot ---------- */

#[derive(Clone, Copy, Debug)]
enum Op {
    StartDirect,
    StartRoutine,
    StopDirect,
    StopRoutine,
    Finish,
    Drop,
    CancelPower,
}

fn op() -> impl Strategy<Value = Op> {
    prop::sample::select(&[Op::StartDirect, Op::StartRoutine, Op::StopDirect, Op::StopRoutine, Op::Finish, Op::Drop, Op::CancelPower][..])
}

#[test]
fn model_matches_real_automation_slot() {
    let config = ProptestConfig {
        cases: 256,
        failure_persistence: None,
        rng_seed: RngSeed::Fixed(0x534C_4F54),
        ..ProptestConfig::default()
    };
    let model = AutomationSlotModel(SlotConfig { max_runs: u8::MAX, ..PRODUCTION_SLOT });
    let mut runner = TestRunner::new(config);
    runner
        .run(&prop::collection::vec(op(), 1..40), |ops| {
            let state = RunnerState::default();
            let mut m = model.init_states().remove(0);
            let mut live: Option<(u8, ActiveSlotGuard)> = None;
            let mut power_cancel_requested = false;
            for o in ops {
                match o {
                    Op::StartDirect | Op::StartRoutine => {
                        let routine = matches!(o, Op::StartRoutine).then(|| ActiveRoutineRun {
                            routine_id: "r".into(),
                            routine_name: "Nightly".into(),
                            started_at: String::new(),
                            node_states: HashMap::new(),
                        });
                        let run = ActiveRun { pid: 0, game: "All".into(), started_at: String::new() };
                        let real = state.slot.acquire(run, routine, EventSink::new());
                        let action = if matches!(o, Op::StartDirect) { SlotAction::StartDirect } else { SlotAction::StartRoutine };
                        match model.next_state(&m, action) {
                            Some(next) => {
                                let guard = real.map_err(|e| TestCaseError::fail(format!("real slot refused: {e}")))?;
                                m = next;
                                live = Some((m.started, guard));
                                power_cancel_requested = false;
                            }
                            None => prop_assert!(real.is_err(), "real slot accepted a second run"),
                        }
                    }
                    Op::StopDirect | Op::StopRoutine => {
                        let stopped = state.slot.request_stop();
                        prop_assert_eq!(stopped, m.slot.is_some());
                        let action = if matches!(o, Op::StopDirect) { SlotAction::StopDirect } else { SlotAction::StopRoutine };
                        if let Some(next) = model.next_state(&m, action) {
                            m = next;
                        }
                    }
                    Op::Finish | Op::Drop => {
                        if let Some((id, guard)) = live.take() {
                            if matches!(o, Op::Finish) {
                                guard.finish(SlotOutcome { exit_code: Some(0), message: "ok".into(), had_failure: false });
                            } else {
                                drop(guard); // same release path as an unwinding panic
                            }
                            m = model.next_state(&m, SlotAction::WorkerFinish(id)).expect("live worker");
                        }
                    }
                    Op::CancelPower => {
                        prop_assert_eq!(state.slot.cancel_power_action(), m.slot.is_some());
                        power_cancel_requested |= m.slot.is_some();
                    }
                }
                // Observable state must agree after every step.
                prop_assert_eq!(state.slot.active_run().is_some(), m.slot.is_some());
                prop_assert_eq!(
                    state.slot.active_routine().is_some(),
                    m.slot.as_ref().is_some_and(|e| e.kind == Kind::Routine)
                );
                if let Some((id, guard)) = &live {
                    let w = m.workers.iter().find(|w| w.run_id == *id).expect("model worker");
                    prop_assert_eq!(guard.is_cancelled(), w.cancel);
                    let e = m.slot.as_ref().expect("live run owns the slot");
                    prop_assert_eq!(guard.power_cancelled(), e.power_cancel || e.stop_requested || power_cancel_requested);
                }
            }
            Ok(())
        })
        .unwrap();
}

/* =====================================================================
   2. POWER COUNTDOWN (sleep / shutdown at the end of a routine)
===================================================================== */

const COUNTDOWN_TICKS: u8 = 2;

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum Decision {
    Proceed,
    Cancelled,
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum Phase {
    Idle,
    /// Inside `await_power_countdown`, waiting on the condvar.
    Counting { ticks_left: u8 },
    /// `await_power_countdown` returned; lock released, final re-check not yet done.
    AwaitReturned(Decision),
    /// After the `power_cancelled()` re-check.
    Decided(Decision),
    Executed,
    Skipped,
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum PowerAction {
    StartPowerStep,
    CancelRoutine,
    CancelPower,
    RunNow,
    LockPoison,
    CountdownTick,
    FinalRecheck,
    ExecutePower,
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
struct PowerState {
    phase: Phase,
    // Slot-entry flags as the code keeps them.
    stop_requested: bool,
    run_cancel: bool,
    power_cancel: bool,
    run_now: bool,
    countdown_active: bool,
    poisoned: bool,
    // Ghosts: what the user asked for, and what was true when the decision was made.
    user_cancelled: bool,
    cancelled_at_decision: bool,
    poisoned_at_decision: bool,
    /// Ghost: the countdown ended through "run now" before its deadline.
    early: bool,
}

#[derive(Clone, Copy, Debug)]
struct PowerConfig {
    /// Whether a panic can poison the slot lock. Only an unwinding panic poisons a mutex
    /// (the guard is dropped during unwinding). The shipped exe is built with
    /// `[profile.release] panic = "abort"` (checked by `release_profile_aborts_on_panic`), so a
    /// panic there ends the process instead; dev and test builds unwind.
    poison_reachable: bool,
    /// Hardening: `power_cancelled()` treats a poisoned lock as cancelled. The code recovers
    /// the lock (`AutomationSlot::lock`) and reads the flags instead.
    final_recheck_fails_closed_on_poison: bool,
    /// Mutation: starting the countdown clears an earlier power cancel.
    start_clears_power_cancel: bool,
}

/// The code as written, in the shipped release build (panics abort; no lock poisoning).
const RELEASE_POWER: PowerConfig = PowerConfig {
    poison_reachable: false,
    final_recheck_fails_closed_on_poison: false,
    start_clears_power_cancel: false,
};

/// The code as written, in an unwinding (dev / test) build.
const UNWIND_POWER: PowerConfig = PowerConfig { poison_reachable: true, ..RELEASE_POWER };

struct PowerCountdownModel(PowerConfig);

impl PowerState {
    fn any_cancel(&self) -> bool {
        self.stop_requested || self.power_cancel || self.run_cancel
    }
}

impl Model for PowerCountdownModel {
    type State = PowerState;
    type Action = PowerAction;

    fn init_states(&self) -> Vec<PowerState> {
        vec![PowerState {
            phase: Phase::Idle,
            stop_requested: false,
            run_cancel: false,
            power_cancel: false,
            run_now: false,
            countdown_active: false,
            poisoned: false,
            user_cancelled: false,
            cancelled_at_decision: false,
            poisoned_at_decision: false,
            early: false,
        }]
    }

    fn actions(&self, s: &PowerState, actions: &mut Vec<PowerAction>) {
        use PowerAction::*;
        if !matches!(s.phase, Phase::Executed | Phase::Skipped) {
            actions.extend([CancelRoutine, CancelPower, RunNow]);
            if self.0.poison_reachable {
                actions.push(LockPoison);
            }
        }
        match s.phase {
            Phase::Idle => actions.push(StartPowerStep),
            Phase::Counting { .. } => actions.push(CountdownTick),
            Phase::AwaitReturned(_) => actions.push(FinalRecheck),
            Phase::Decided(_) => actions.push(ExecutePower),
            Phase::Executed | Phase::Skipped => {}
        }
    }

    fn next_state(&self, s: &PowerState, action: PowerAction) -> Option<PowerState> {
        let cfg = self.0;
        let mut n = s.clone();
        match action {
            // External requests go through `AutomationSlot::lock`, which recovers poison.
            PowerAction::CancelRoutine => {
                n.stop_requested = true;
                n.run_cancel = true;
                n.power_cancel = true;
                n.user_cancelled = true;
            }
            PowerAction::CancelPower => {
                n.power_cancel = true;
                n.user_cancelled = true;
            }
            PowerAction::RunNow => {
                if s.countdown_active {
                    n.run_now = true;
                }
            }
            PowerAction::LockPoison => n.poisoned = true,
            PowerAction::StartPowerStep => {
                // `self.slot.entry.lock()` — a poisoned lock fails closed.
                if s.poisoned {
                    n.phase = Phase::AwaitReturned(Decision::Cancelled);
                } else {
                    n.countdown_active = true;
                    n.run_now = false;
                    if cfg.start_clears_power_cancel {
                        n.power_cancel = false;
                    }
                    n.phase = Phase::Counting { ticks_left: COUNTDOWN_TICKS };
                }
            }
            PowerAction::CountdownTick => {
                let Phase::Counting { ticks_left } = s.phase else { return None };
                // Woken from `wait_timeout`: a poisoned lock returns `Cancelled` immediately.
                let decision = if s.poisoned || s.any_cancel() {
                    Some(Decision::Cancelled)
                } else if s.run_now || ticks_left == 0 {
                    Some(Decision::Proceed)
                } else {
                    None
                };
                match decision {
                    Some(d) => {
                        n.early = d == Decision::Proceed && ticks_left > 0;
                        if !s.poisoned {
                            n.countdown_active = false;
                            n.run_now = false;
                        }
                        n.phase = Phase::AwaitReturned(d);
                    }
                    None => n.phase = Phase::Counting { ticks_left: ticks_left - 1 },
                }
            }
            PowerAction::FinalRecheck => {
                let Phase::AwaitReturned(d) = s.phase else { return None };
                let recheck_cancelled =
                    s.any_cancel() || (s.poisoned && cfg.final_recheck_fails_closed_on_poison);
                let decided = if d == Decision::Proceed && !recheck_cancelled { Decision::Proceed } else { Decision::Cancelled };
                n.cancelled_at_decision = s.user_cancelled;
                n.poisoned_at_decision = s.poisoned;
                n.phase = Phase::Decided(decided);
            }
            PowerAction::ExecutePower => {
                n.phase = match s.phase {
                    Phase::Decided(Decision::Proceed) => Phase::Executed,
                    Phase::Decided(Decision::Cancelled) => Phase::Skipped,
                    _ => return None,
                };
            }
        }
        (n != *s).then_some(n)
    }

    fn properties(&self) -> Vec<Property<Self>> {
        vec![
            Property::always("fail_closed_on_cancel_or_stop", |_, s: &PowerState| {
                s.phase != Phase::Executed || !s.cancelled_at_decision
            }),
            Property::always("fail_closed_power", |_, s: &PowerState| {
                s.phase != Phase::Executed || !(s.cancelled_at_decision || s.poisoned_at_decision)
            }),
            Property::sometimes("power_can_execute", |_, s: &PowerState| s.phase == Phase::Executed),
            Property::sometimes("run_now_can_execute_early", |_, s: &PowerState| {
                s.early && s.phase == Phase::Executed
            }),
            Property::sometimes("power_can_be_cancelled", |_, s: &PowerState| s.phase == Phase::Skipped),
        ]
    }
}

/// The release-build model is only release-faithful while the release profile aborts on panic.
#[test]
fn release_profile_aborts_on_panic() {
    let manifest = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml")).unwrap();
    let release = manifest
        .split("[profile.release]")
        .nth(1)
        .expect("[profile.release] section")
        .split("\n[")
        .next()
        .unwrap();
    assert!(
        release.lines().any(|l| l.split('#').next().unwrap().replace(' ', "") == "panic=\"abort\""),
        "RELEASE_POWER assumes `panic = \"abort\"`; with unwinding, the poison window below ships"
    );
}

/// The shipped build: power never runs after a cancel or stop, and every property holds,
/// including `fail_closed_power`.
#[test]
fn power_countdown_fails_closed_in_release_builds() {
    let checker = check(PowerCountdownModel(RELEASE_POWER));
    assert!(checker.is_done());
    checker.assert_properties();
}

#[test]
fn power_countdown_never_executes_after_cancel_or_stop() {
    for cfg in [RELEASE_POWER, UNWIND_POWER] {
        let checker = check(PowerCountdownModel(cfg));
        assert!(checker.is_done());
        assert!(checker.discovery("fail_closed_on_cancel_or_stop").is_none(), "cancel/stop must always win: {cfg:?}");
        for example in ["power_can_execute", "run_now_can_execute_early", "power_can_be_cancelled"] {
            assert!(checker.discovery(example).is_some(), "model is vacuous: no example for {example}: {cfg:?}");
        }
    }
}

/// KNOWN GAP (Wave 1, unwinding builds only): `await_power_countdown` fails closed on a
/// poisoned lock, but the final `power_cancelled()` re-check goes through
/// `AutomationSlot::lock`, which recovers poison and reads the flags. A lock poisoned after the
/// deadline but before the re-check lets the power action run. The release build aborts on
/// panic, so the window is unreachable there (`power_countdown_fails_closed_in_release_builds`).
/// The hardened variant (the re-check treats poison as cancelled) closes it in every build.
#[test]
fn power_countdown_poison_gap_in_unwinding_builds_and_hardened_variant() {
    let faithful = check(PowerCountdownModel(UNWIND_POWER));
    let path = faithful.discovery("fail_closed_power").expect("unwinding model exposes the poison window");
    let actions = path.into_actions();
    let poison_at = actions.iter().position(|a| *a == PowerAction::LockPoison).unwrap();
    let recheck_at = actions.iter().position(|a| *a == PowerAction::FinalRecheck).unwrap();
    assert!(poison_at < recheck_at, "poison lands between the countdown and the final re-check: {actions:?}");

    let hardened = check(PowerCountdownModel(PowerConfig {
        final_recheck_fails_closed_on_poison: true,
        ..UNWIND_POWER
    }));
    hardened.assert_properties();
}

#[test]
fn power_countdown_latched_cancel_is_load_bearing() {
    let mutated = check(PowerCountdownModel(PowerConfig { start_clears_power_cancel: true, ..RELEASE_POWER }));
    let path = mutated.discovery("fail_closed_on_cancel_or_stop").expect("counterexample");
    let actions = path.into_actions();
    assert!(
        actions.iter().position(|a| *a == PowerAction::CancelPower) < actions.iter().position(|a| *a == PowerAction::StartPowerStep),
        "the lost cancel was sent before the countdown started: {actions:?}"
    );
}

/* =====================================================================
   3. UI STATE WRITER BACKOFF
===================================================================== */

const FAILURE_BOUND: u32 = 20;
const RETRY_CAP_MS: u64 = 30_000;

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
enum WriterAction {
    Mutate,
    FlushOk,
    FlushErr,
    TimerFire,
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
struct WriterState {
    dirty: bool,
    failures: u32,
    /// Pending `retry_at`, as the delay it was scheduled with.
    retry_ms: Option<u64>,
    /// Ghosts: the delays of the last two consecutive failures and the last action.
    prev_err_ms: Option<u64>,
    last_err_ms: Option<u64>,
    last: Option<WriterAction>,
}

struct UiStateBackoffModel {
    delay: fn(u32) -> Duration,
}

impl Model for UiStateBackoffModel {
    type State = WriterState;
    type Action = WriterAction;

    fn init_states(&self) -> Vec<WriterState> {
        vec![WriterState { dirty: false, failures: 0, retry_ms: None, prev_err_ms: None, last_err_ms: None, last: None }]
    }

    fn actions(&self, s: &WriterState, actions: &mut Vec<WriterAction>) {
        actions.push(WriterAction::Mutate);
        // The writer only attempts a write while dirty and outside a pending backoff.
        if s.dirty && s.retry_ms.is_none() {
            actions.extend([WriterAction::FlushOk, WriterAction::FlushErr]);
        }
        if s.retry_ms.is_some() {
            actions.push(WriterAction::TimerFire);
        }
    }

    fn next_state(&self, s: &WriterState, action: WriterAction) -> Option<WriterState> {
        let mut n = s.clone();
        n.last = Some(action);
        match action {
            // `SharedStoreState::mark_mutated`
            WriterAction::Mutate => {
                n.dirty = true;
                n.failures = 0;
                n.retry_ms = None;
                n.prev_err_ms = None;
                n.last_err_ms = None;
            }
            // `persist_locked` success
            WriterAction::FlushOk => {
                n.dirty = false;
                n.failures = 0;
                n.retry_ms = None;
                n.prev_err_ms = None;
                n.last_err_ms = None;
            }
            // `persist_locked` failure (bounded so the state space is finite; the real delay is
            // constant beyond 16 doublings anyway)
            WriterAction::FlushErr => {
                n.failures = (s.failures + 1).min(FAILURE_BOUND);
                let ms = (self.delay)(n.failures).as_millis() as u64;
                n.retry_ms = Some(ms);
                n.prev_err_ms = s.last_err_ms;
                n.last_err_ms = Some(ms);
            }
            WriterAction::TimerFire => n.retry_ms = None,
        }
        Some(n)
    }

    fn properties(&self) -> Vec<Property<Self>> {
        vec![
            Property::always("bounded_backoff_no_spin", |_, s: &WriterState| {
                let scheduled_ok = s.retry_ms.is_none_or(|ms| (500..=RETRY_CAP_MS).contains(&ms));
                let grows = match (s.prev_err_ms, s.last_err_ms) {
                    (Some(prev), Some(cur)) => cur > prev || (cur == prev && cur == RETRY_CAP_MS),
                    _ => true,
                };
                let reset = !matches!(s.last, Some(WriterAction::FlushOk | WriterAction::Mutate))
                    || (s.failures == 0 && s.retry_ms.is_none());
                scheduled_ok && grows && reset
            }),
            Property::sometimes("backoff_reaches_cap", |_, s: &WriterState| s.retry_ms == Some(RETRY_CAP_MS)),
        ]
    }
}

#[test]
fn ui_state_backoff_is_bounded_and_never_spins() {
    let checker = check(UiStateBackoffModel { delay: flush_retry_delay });
    checker.assert_properties();
    assert!(checker.is_done());
    // Direct checks on the real delay function.
    assert_eq!(flush_retry_delay(1), Duration::from_millis(500));
    assert_eq!(flush_retry_delay(u32::MAX), Duration::from_millis(RETRY_CAP_MS));
    for f in 1..200u32 {
        let (a, b) = (flush_retry_delay(f), flush_retry_delay(f + 1));
        assert!(b > a || b == Duration::from_millis(RETRY_CAP_MS), "{f}: {a:?} -> {b:?}");
    }
}

#[test]
fn ui_state_backoff_property_can_fail() {
    fn no_backoff(_: u32) -> Duration {
        Duration::ZERO
    }
    fn uncapped(f: u32) -> Duration {
        Duration::from_millis(500u64 << f.min(20))
    }
    fn flat(_: u32) -> Duration {
        Duration::from_millis(500)
    }
    for (name, delay) in [("zero", no_backoff as fn(u32) -> Duration), ("uncapped", uncapped), ("flat", flat)] {
        let checker = check(UiStateBackoffModel { delay });
        assert!(checker.discovery("bounded_backoff_no_spin").is_some(), "{name} backoff not caught");
    }
}

/* =====================================================================
   4. KANI BOUNDED PROOFS (`cargo kani --tests`; compiled out otherwise)
===================================================================== */

#[cfg(kani)]
mod kani_proofs {
    use halcyon_lib::game_updater::kuro::chunk_len_checked;
    use halcyon_lib::game_updater::validate_rel_path;
    use halcyon_lib::runner::scale_phase_ratio;

    /// Band-clamping and monotonicity over bounded 4-bit `done`/`total` (so CBMC's SAT solver
    /// verifies two symbolic divisions in <1s; full `u8` band + `u64::MAX` overflow-freedom is
    /// covered by `scale_phase_ratio_u64_boundaries_no_overflow`).
    #[kani::proof]
    fn scale_phase_ratio_stays_in_band() {
        let done: u8 = kani::any();
        let total: u8 = kani::any();
        let start: u8 = kani::any();
        let end: u8 = kani::any();
        kani::assume(done <= 15 && total <= 15);
        kani::assume(start <= 105 && end <= 105);
        let r = scale_phase_ratio(u64::from(done), u64::from(total), start, end);
        assert!(r <= 100);
        if total > 0 && end > start {
            assert!(r >= start.min(100) && r <= end.min(100));
            let done2: u8 = kani::any();
            kani::assume(done2 <= 15 && done2 >= done);
            assert!(scale_phase_ratio(u64::from(done2), u64::from(total), start, end) >= r);
        }
    }

    /// Overflow-freedom and band bounds at extreme `u64` boundaries for all `(start, end)`.
    #[kani::proof]
    fn scale_phase_ratio_u64_boundaries_no_overflow() {
        fn check_pair(done: u64, total: u64, start: u8, end: u8) {
            let r = scale_phase_ratio(done, total, start, end);
            assert!(r <= 100);
            if total > 0 && end > start {
                assert!(r >= start.min(100) && r <= end.min(100));
            }
        }

        let start: u8 = kani::any();
        let end: u8 = kani::any();
        check_pair(0, 0, start, end);
        check_pair(u64::MAX, 0, start, end);
        check_pair(0, u64::MAX, start, end);
        check_pair(u64::MAX - 1, u64::MAX, start, end);
        check_pair(u64::MAX, u64::MAX, start, end);
        check_pair(u64::MAX, u64::MAX - 1, start, end);
    }

    #[kani::proof]
    #[kani::unwind(6)]
    fn safe_join_stays_under_root() {
        let bytes: [u8; 4] = kani::any();
        kani::assume(bytes.iter().all(|b| b.is_ascii()));
        let raw = std::str::from_utf8(&bytes).unwrap();
        let mut emitted = 0usize;
        if let Ok(depth) = validate_rel_path(raw, |seg| {
            let b = seg.as_bytes();
            assert!(!b.is_empty() && b != b"." && b != b"..");
            assert!(!b.iter().any(|&c| {
                c < 0x20 || matches!(c, b'/' | b'\\' | b':' | b'<' | b'>' | b'"' | b'|' | b'?' | b'*')
            }));
            assert!(!seg.ends_with('.') && !seg.ends_with(' '));
            let mut stem_end = 0;
            while stem_end < b.len() && b[stem_end] != b'.' {
                stem_end += 1;
            }
            while stem_end > 0 && (b[stem_end - 1] == b' ' || b[stem_end - 1] == b'.') {
                stem_end -= 1;
            }
            let stem = &b[..stem_end];
            if stem.len() == 3 {
                let u = [
                    stem[0].to_ascii_uppercase(),
                    stem[1].to_ascii_uppercase(),
                    stem[2].to_ascii_uppercase(),
                ];
                assert!(!matches!(&u, b"CON" | b"PRN" | b"AUX" | b"NUL"));
            }
            emitted += 1;
        }) {
            assert!(depth >= 1 && depth == emitted);
            let trimmed = raw.trim_ascii();
            assert!(!trimmed.starts_with('/') && !trimmed.starts_with('\\'));
        }
    }

    /// Full 64-bit proof over `chunk_len_checked` (the allocation-free core of `chunk_len`,
    /// avoiding `format!` / `u64::fmt` loops on the `Err` path that hang CBMC).
    #[kani::proof]
    fn chunk_len_has_no_overflow() {
        let start: u64 = kani::any();
        let end: u64 = kani::any();
        let size: u64 = kani::any();
        match chunk_len_checked(start, end, size) {
            Ok(len) => {
                assert!(len >= 1);
                assert!(start <= end);
                assert!(end < size);
                assert!(start.checked_add(len).is_some_and(|e| e <= size));
            }
            Err(_) => {
                assert!(start > end || end >= size);
            }
        }
    }
}
