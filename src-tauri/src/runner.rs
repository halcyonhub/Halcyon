use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use crate::events::{ActivityProgressEvent, EventSink};
use crate::routines::{ActiveRoutineRun, RoutineStateEvent};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const TASK_NAME: &str = "HalcyonGachaDailies";
const LEGACY_TASK_NAME: &str = "HermesGachaDailies";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ActiveRun {
    pub pid: u32,
    pub game: String,
    pub started_at: String,
}

/// Shared automation controller: the single [`AutomationSlot`] that both daily runs and
/// routines must hold, so the two can never overlap.
#[derive(Clone, Default)]
pub struct RunnerState {
    pub slot: Arc<AutomationSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GameProbe {
    #[cfg_attr(test, ts(type = "GameId"))]
    pub id: String,
    pub display_name: String,
    pub bot_name: String,
    pub game_exe: String,
    pub game_detected: bool,
    pub bot_exe: String,
    pub bot_detected: bool,
    pub latest_screenshot: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct EnvironmentScan {
    pub automation_root: String,
    pub runner_script_found: bool,
    pub games: Vec<GameProbe>,
}

fn deserialize_cleaned_procs<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<serde_json::Value>::deserialize(deserializer)?;
    let Some(val) = opt else {
        return Ok(None);
    };
    match val {
        serde_json::Value::Null => Ok(None),
        serde_json::Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        serde_json::Value::Array(items) => {
            let parts: Vec<String> = items
                .into_iter()
                .filter_map(|item| match item {
                    serde_json::Value::String(s) => {
                        let trimmed = s.trim();
                        if trimmed.is_empty() {
                            None
                        } else {
                            Some(trimmed.to_string())
                        }
                    }
                    serde_json::Value::Null => None,
                    other => {
                        let s = other.to_string();
                        if s.is_empty() { None } else { Some(s) }
                    }
                })
                .collect();
            if parts.is_empty() {
                Ok(None)
            } else {
                Ok(Some(parts.join(", ")))
            }
        }
        serde_json::Value::Object(map) => {
            if map.is_empty() {
                return Ok(None);
            }
            if let Some(arr) = map.get("value").and_then(|v| v.as_array()) {
                let parts: Vec<String> = arr
                    .iter()
                    .filter_map(|v| {
                        v.as_str()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                    })
                    .collect();
                return Ok(if parts.is_empty() {
                    None
                } else {
                    Some(parts.join(", "))
                });
            }
            Ok(None)
        }
        other => Ok(Some(other.to_string())),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GameRunResult {
    pub game: String,
    pub display_name: Option<String>,
    pub status: String,
    pub exit_code: Option<i32>,
    pub duration_sec: Option<f64>,
    pub screenshot_path: Option<String>,
    #[serde(default, deserialize_with = "deserialize_cleaned_procs")]
    pub cleaned_procs: Option<String>,
    pub error: Option<String>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional = nullable))]
    pub done_capture: Option<String>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional = nullable))]
    pub done_capture_mode: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RunRecord {
    pub mode: Option<String>,
    pub timestamp: Option<String>,
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub results: Vec<GameRunResult>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional = nullable))]
    pub log_file: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RunHistoryResponse {
    pub latest: Option<RunRecord>,
    pub runs: Vec<RunRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RunnerLogEvent {
    pub line: String,
    #[cfg_attr(test, ts(type = "\"stdout\" | \"stderr\""))]
    pub stream: String,
    pub game: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RunnerStateEvent {
    pub running: bool,
    pub game: Option<String>,
    pub exit_code: Option<i32>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScheduleInfo {
    pub exists: bool,
    #[cfg_attr(test, ts(type = "\"daily\" | \"logon\" | \"manual\""))]
    pub mode: String,
    pub time: String,
    pub state: String,
    pub next_run: Option<String>,
    #[cfg_attr(test, ts(type = "\"sequence\" | \"routine\""))]
    pub target_kind: String,
    pub routine_id: Option<String>,
}

pub fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/* ===========================
   POWERSHELL LITERAL QUOTING
=========================== */

/// PowerShell's tokenizer ends a single-quoted string at any of these, not only ASCII `'`:
/// U+2018 ‘, U+2019 ’, U+201A ‚ and U+201B ‛ are all single-quote delimiters.
fn is_ps_single_quote(c: char) -> bool {
    matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}')
}

/// Escape `s` for the body of a PowerShell single-quoted string literal.
///
/// Mirrors PowerShell's own `CodeGeneration.EscapeSingleQuotedStringContent`: every
/// single-quote-class character is doubled (a doubled quote of any of the five kinds is a
/// literal quote). Control characters are dropped: no path, name or argument needs them,
/// and a NUL or line break has no business inside an interpolated literal.
pub fn escape_ps_single_quoted(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    for c in s.chars() {
        if c.is_control() {
            continue;
        }
        if is_ps_single_quote(c) {
            out.push(c);
        }
        out.push(c);
    }
    out
}

/// `s` as a complete PowerShell single-quoted literal (`'…'`), safe to splice into a script.
pub fn ps_single_quoted(s: &str) -> String {
    format!("'{}'", escape_ps_single_quoted(s))
}

/// Parse a 24-hour `HH:MM` time (`00:00`–`23:59`). Rejects `24:00`, `99:99`, `4:00`, etc.
pub fn parse_hhmm(time: &str) -> Option<String> {
    let (h, m) = time.trim().split_once(':')?;
    let two_digits = |s: &str| s.len() == 2 && s.bytes().all(|b| b.is_ascii_digit());
    if !two_digits(h) || !two_digits(m) {
        return None;
    }
    let (hh, mm): (u8, u8) = (h.parse().ok()?, m.parse().ok()?);
    (hh <= 23 && mm <= 59).then(|| format!("{hh:02}:{mm:02}"))
}

/// Forcefully end `pid` and its whole process tree (bot launchers spawn children).
pub(crate) fn kill_process_tree(pid: u32) {
    #[cfg(windows)]
    if pid > 0 {
        let _ = hidden_cmd("taskkill.exe")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
    }
    #[cfg(not(windows))]
    let _ = pid;
}

/* ===========================
   UNIFIED AUTOMATION SLOT
=========================== */

/// Terminal state reported when a run's slot is released.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlotOutcome {
    pub exit_code: Option<i32>,
    pub message: String,
    pub had_failure: bool,
}

/// Result of a routine's sleep/shutdown countdown. Anything but a clean deadline or an
/// explicit "run now" is [`PowerDecision::Cancelled`] (fail closed).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerDecision {
    Proceed,
    Cancelled,
}

#[derive(Debug, Default)]
struct PowerControl {
    countdown_active: bool,
    countdown_action: Option<String>,
    countdown_routine_name: Option<String>,
    countdown_deadline: Option<Instant>,
    /// Latched for the rest of the run, so a cancel sent just before the countdown starts
    /// still wins.
    cancel: bool,
    run_now: bool,
}

#[derive(Debug)]
struct SlotEntry {
    run_id: u64,
    /// Label shown while no bot process is attached ("All", "Routine: Nightly", …).
    label: String,
    run: ActiveRun,
    routine: Option<ActiveRoutineRun>,
    cancel: Arc<AtomicBool>,
    stop_requested: bool,
    power: PowerControl,
}

/// The one active-automation slot shared by daily runs and routines.
///
/// A worker reserves it with [`AutomationSlot::acquire`] and owns the returned
/// [`ActiveSlotGuard`] until its teardown is done. Stops only *signal* the owner (cancel
/// flag, power cancel, process-tree kill); the slot is released exclusively by the
/// owning guard, and only while it still holds the same `run_id`.
pub struct AutomationSlot {
    entry: Mutex<Option<SlotEntry>>,
    /// Wakes power countdowns on stop / cancel / run-now.
    signal: Condvar,
    next_run_id: AtomicU64,
    kill: fn(u32),
}

impl Default for AutomationSlot {
    fn default() -> Self {
        Self::with_killer(kill_process_tree)
    }
}

impl AutomationSlot {
    fn with_killer(kill: fn(u32)) -> Self {
        Self {
            entry: Mutex::new(None),
            signal: Condvar::new(),
            next_run_id: AtomicU64::new(0),
            kill,
        }
    }

    /// Lock for bookkeeping. A poisoned lock is recovered: the guard must still be able to
    /// release the slot, or every future run would be refused.
    fn lock(&self) -> MutexGuard<'_, Option<SlotEntry>> {
        self.entry.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Reserve the slot for a new run. Fails while any daily run or routine holds it.
    pub fn acquire(
        self: &Arc<Self>,
        run: ActiveRun,
        routine: Option<ActiveRoutineRun>,
        events: EventSink,
    ) -> Result<ActiveSlotGuard, String> {
        let mut slot = self.lock();
        if let Some(cur) = slot.as_ref() {
            return Err(match cur.routine.as_ref() {
                Some(r) => format!("Routine '{}' is already running", r.routine_name),
                None => format!("A run is already active ({})", cur.run.game),
            });
        }
        let run_id = self.next_run_id.fetch_add(1, Ordering::Relaxed) + 1;
        let cancel = Arc::new(AtomicBool::new(false));
        let terminal = match routine.as_ref() {
            Some(r) => SlotTerminal::Routine {
                routine_id: r.routine_id.clone(),
                routine_name: r.routine_name.clone(),
                runner_label: run.game.clone(),
            },
            None => SlotTerminal::Dailies {
                game: run.game.clone(),
            },
        };
        *slot = Some(SlotEntry {
            run_id,
            label: run.game.clone(),
            run,
            routine,
            cancel: Arc::clone(&cancel),
            stop_requested: false,
            power: PowerControl::default(),
        });
        Ok(ActiveSlotGuard {
            slot: Arc::clone(self),
            run_id,
            cancel,
            events,
            terminal,
            announced: false,
            outcome: None,
            fallback: None,
        })
    }

    pub fn active_run(&self) -> Option<ActiveRun> {
        self.lock().as_ref().map(|e| e.run.clone())
    }

    pub fn active_routine(&self) -> Option<ActiveRoutineRun> {
        self.lock().as_ref().and_then(|e| e.routine.clone())
    }

    /// Snapshot of any currently active Sleep/Shutdown countdown with live remaining seconds
    /// so a WebView recreated on demand from the tray hydrates the modal with zero race.
    pub fn active_power_countdown(&self) -> Option<crate::routines::PowerCountdownEvent> {
        let slot = self.lock();
        let entry = slot.as_ref()?;
        if !entry.power.countdown_active {
            return None;
        }
        let remaining_secs = entry
            .power
            .countdown_deadline
            .map(|d| d.saturating_duration_since(Instant::now()).as_secs_f64().ceil() as u32)
            .unwrap_or(0)
            .max(1);
        Some(crate::routines::PowerCountdownEvent {
            active: true,
            action: entry
                .power
                .countdown_action
                .clone()
                .unwrap_or_else(|| "sleep".to_string()),
            seconds_total: remaining_secs,
            routine_name: entry
                .power
                .countdown_routine_name
                .clone()
                .unwrap_or_else(|| entry.label.clone()),
        })
    }

    /// Ask whatever run holds the slot (daily run *or* routine) to stop: latch its cancel
    /// flag and power cancel, wake any countdown, and kill the attached bot process tree.
    /// The slot itself stays reserved until the worker's guard finishes teardown.
    /// Returns `false` when nothing was running.
    pub fn request_stop(&self) -> bool {
        let pid = {
            let mut slot = self.lock();
            let Some(entry) = slot.as_mut() else {
                return false;
            };
            entry.stop_requested = true;
            entry.cancel.store(true, Ordering::SeqCst);
            entry.power.cancel = true;
            entry.run.pid
        };
        self.signal.notify_all();
        if pid > 0 {
            (self.kill)(pid);
        }
        true
    }

    /// Cancel the active run's sleep/shutdown action, including one whose countdown has
    /// not started yet. Returns `false` when no run holds the slot.
    pub fn cancel_power_action(&self) -> bool {
        let found = match self.lock().as_mut() {
            Some(entry) => {
                entry.power.cancel = true;
                true
            }
            None => false,
        };
        self.signal.notify_all();
        found
    }

    /// Skip the remaining countdown. Only honoured while a countdown is on screen, so a
    /// stale request can never shorten a later countdown.
    pub fn run_power_action_now(&self) -> bool {
        let honoured = match self.lock().as_mut() {
            Some(entry) if entry.power.countdown_active => {
                entry.power.run_now = true;
                true
            }
            _ => false,
        };
        self.signal.notify_all();
        honoured
    }
}

/// Terminal events a guard emits when it releases the slot.
#[derive(Debug, Clone)]
enum SlotTerminal {
    Dailies {
        game: String,
    },
    Routine {
        routine_id: String,
        routine_name: String,
        runner_label: String,
    },
}

impl SlotTerminal {
    fn stopped(&self) -> SlotOutcome {
        match self {
            SlotTerminal::Dailies { .. } => SlotOutcome {
                exit_code: None,
                message: "Run stopped by user".to_string(),
                had_failure: false,
            },
            SlotTerminal::Routine { routine_name, .. } => SlotOutcome {
                exit_code: Some(130),
                message: format!("Stopped routine: {routine_name}"),
                had_failure: false,
            },
        }
    }

    fn crashed(&self) -> SlotOutcome {
        match self {
            SlotTerminal::Dailies { game } => SlotOutcome {
                exit_code: None,
                message: format!("{game} dailies stopped unexpectedly"),
                had_failure: true,
            },
            SlotTerminal::Routine { routine_name, .. } => SlotOutcome {
                exit_code: Some(1),
                message: format!("Routine '{routine_name}' stopped unexpectedly"),
                had_failure: true,
            },
        }
    }
}

/// Worker-owned RAII reservation of the [`AutomationSlot`].
///
/// Move it into the thread that does the work. When it is finished or dropped — normal
/// completion, an early `return`, a failed spawn or an unwinding panic — it releases the
/// slot only if the slot still holds this `run_id`, then (once `running: true` has been
/// announced) emits exactly one `running: false`.
pub struct ActiveSlotGuard {
    slot: Arc<AutomationSlot>,
    run_id: u64,
    cancel: Arc<AtomicBool>,
    events: EventSink,
    terminal: SlotTerminal,
    announced: bool,
    outcome: Option<SlotOutcome>,
    fallback: Option<SlotOutcome>,
}

impl ActiveSlotGuard {
    pub fn run_id(&self) -> u64 {
        self.run_id
    }

    pub fn cancel_flag(&self) -> &Arc<AtomicBool> {
        &self.cancel
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    fn with_entry<R>(&self, f: impl FnOnce(&mut SlotEntry) -> R) -> Option<R> {
        let mut slot = self.slot.lock();
        slot.as_mut().filter(|e| e.run_id == self.run_id).map(f)
    }

    /// Record that `running: true` has been emitted, so release must emit `running: false`.
    pub fn announce(&mut self) {
        self.announced = true;
    }

    /// Outcome to report if the guard is dropped without [`finish`](Self::finish) — e.g.
    /// when the worker thread that owns it fails to spawn.
    pub fn set_fallback(&mut self, outcome: SlotOutcome) {
        self.fallback = Some(outcome);
    }

    /// Publish the bot process this run is waiting on. Returns `false` when a stop was
    /// requested before the pid became visible: the caller must kill its own child,
    /// because the stop request had no pid to kill.
    pub fn attach_process(&self, pid: u32, display: Option<&str>) -> bool {
        self.with_entry(|e| {
            if e.stop_requested || e.cancel.load(Ordering::SeqCst) {
                return false;
            }
            e.run.pid = pid;
            if let Some(name) = display {
                e.run.game = name.to_string();
            }
            true
        })
        .unwrap_or(false)
    }

    /// Forget `pid` once it has exited, so a later stop can never kill a recycled pid.
    pub fn detach_process(&self, pid: u32) {
        self.with_entry(|e| {
            if e.run.pid == pid {
                e.run.pid = 0;
                e.run.game = e.label.clone();
            }
        });
    }

    pub fn set_node_state(&self, node_id: &str, status: &str) {
        self.with_entry(|e| {
            if let Some(r) = e.routine.as_mut() {
                r.node_states.insert(node_id.to_string(), status.to_string());
            }
        });
    }

    pub fn routine_snapshot(&self) -> Option<ActiveRoutineRun> {
        self.with_entry(|e| e.routine.clone()).flatten()
    }

    /// Record an active sleep/shutdown countdown *before* emitting the UI wake event so a
    /// freshly recreated WebView calling `bootstrap_app_state` immediately sees the countdown.
    pub fn begin_power_countdown(
        &self,
        total: Duration,
        action: &str,
        routine_name: &str,
    ) -> Instant {
        let deadline = Instant::now() + total;
        if let Ok(mut slot) = self.slot.entry.lock() {
            if let Some(e) = slot.as_mut().filter(|e| e.run_id == self.run_id) {
                e.power.countdown_active = true;
                e.power.countdown_action = Some(action.to_string());
                e.power.countdown_routine_name = Some(routine_name.to_string());
                e.power.countdown_deadline = Some(deadline);
                e.power.run_now = false;
            }
        }
        deadline
    }

    /// Hold a sleep/shutdown countdown of `total` for this run.
    ///
    /// Fail closed: a stop, a power cancel (even one sent before the countdown began), a
    /// vanished slot entry or a poisoned lock all yield [`PowerDecision::Cancelled`].
    pub fn await_power_countdown(&self, total: Duration) -> PowerDecision {
        let deadline = Instant::now() + total;
        self.await_power_countdown_until(deadline)
    }

    /// Wait until a countdown previously armed by [`Self::begin_power_countdown`] reaches
    /// `deadline`, is cancelled, or is skipped via run-now.
    pub fn await_power_countdown_until(&self, deadline: Instant) -> PowerDecision {
        let Ok(mut slot) = self.slot.entry.lock() else {
            return PowerDecision::Cancelled;
        };
        match slot.as_mut().filter(|e| e.run_id == self.run_id) {
            Some(e) => {
                if !e.power.countdown_active {
                    e.power.countdown_active = true;
                    e.power.countdown_deadline = Some(deadline);
                    e.power.run_now = false;
                }
            }
            None => return PowerDecision::Cancelled,
        }
        let decision = loop {
            let Some(e) = slot.as_ref().filter(|e| e.run_id == self.run_id) else {
                break PowerDecision::Cancelled;
            };
            if e.stop_requested || e.power.cancel || e.cancel.load(Ordering::SeqCst) {
                break PowerDecision::Cancelled;
            }
            if e.power.run_now {
                break PowerDecision::Proceed;
            }
            let now = Instant::now();
            if now >= deadline {
                break PowerDecision::Proceed;
            }
            slot = match self.slot.signal.wait_timeout(slot, deadline - now) {
                Ok((guard, _)) => guard,
                Err(poisoned) => {
                    let mut guard = poisoned.into_inner().0;
                    if let Some(e) = guard.as_mut().filter(|e| e.run_id == self.run_id) {
                        e.power.countdown_active = false;
                        e.power.countdown_action = None;
                        e.power.countdown_routine_name = None;
                        e.power.countdown_deadline = None;
                        e.power.run_now = false;
                    }
                    return PowerDecision::Cancelled;
                }
            };
        };
        if let Some(e) = slot.as_mut().filter(|e| e.run_id == self.run_id) {
            e.power.countdown_active = false;
            e.power.countdown_action = None;
            e.power.countdown_routine_name = None;
            e.power.countdown_deadline = None;
            e.power.run_now = false;
        }
        decision
    }

    /// Final re-check right before a power action is executed.
    /// Fails closed on a poisoned lock, matching [`Self::await_power_countdown`].
    pub fn power_cancelled(&self) -> bool {
        let Ok(slot) = self.slot.entry.lock() else {
            return true;
        };
        slot.as_ref()
            .filter(|e| e.run_id == self.run_id)
            .map(|e| e.stop_requested || e.power.cancel || e.cancel.load(Ordering::SeqCst))
            .unwrap_or(true)
    }

    /// Release the slot and report `outcome` (a requested stop still reports as stopped
    /// only if the worker did not set its own outcome).
    pub fn finish(mut self, outcome: SlotOutcome) {
        self.outcome = Some(outcome);
    }
}

impl Drop for ActiveSlotGuard {
    fn drop(&mut self) {
        let released = {
            let mut slot = self.slot.lock();
            if slot.as_ref().is_some_and(|e| e.run_id == self.run_id) {
                slot.take()
            } else {
                None
            }
        };
        self.slot.signal.notify_all();
        let Some(entry) = released else {
            return;
        };
        if !self.announced {
            return;
        }
        let outcome = self
            .outcome
            .take()
            .or_else(|| thread::panicking().then(|| self.terminal.crashed()))
            .or_else(|| entry.stop_requested.then(|| self.terminal.stopped()))
            .or_else(|| self.fallback.take())
            .unwrap_or_else(|| self.terminal.crashed());
        match &self.terminal {
            SlotTerminal::Dailies { game } => {
                self.events.emit_runner_state(RunnerStateEvent {
                    running: false,
                    game: Some(game.clone()),
                    exit_code: outcome.exit_code,
                    message: Some(outcome.message),
                });
            }
            SlotTerminal::Routine {
                routine_id,
                routine_name,
                runner_label,
            } => {
                self.events.emit_routine_state(RoutineStateEvent {
                    running: false,
                    routine_id: Some(routine_id.clone()),
                    routine_name: Some(routine_name.clone()),
                    had_failure: outcome.had_failure,
                    message: Some(outcome.message.clone()),
                });
                self.events.emit_runner_state(RunnerStateEvent {
                    running: false,
                    game: Some(runner_label.clone()),
                    exit_code: outcome.exit_code,
                    message: Some(outcome.message),
                });
            }
        }
    }
}

/// Non-interactive, anonymous `git` subprocess for public repositories.
/// Disables terminal prompts and overrides Windows Git Credential Manager so
/// updating public bots never pops up a GitHub sign-in dialog.
fn hidden_git_cmd() -> Command {
    let mut cmd = hidden_cmd("git");
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_ASKPASS", "")
        .args(["-c", "credential.helper="]);
    cmd
}

static RESOLVED_PWSH: OnceLock<String> = OnceLock::new();
static TEMP_PATH_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempPathGuard {
    path: PathBuf,
    is_dir: bool,
}

impl TempPathGuard {
    fn new_file(prefix: &str, ext: &str) -> Self {
        let seq = TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "{prefix}_{}_{seq}.{ext}",
            std::process::id()
        ));
        Self {
            path,
            is_dir: false,
        }
    }

    fn new_dir(prefix: &str) -> Result<Self, String> {
        let seq = TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "{prefix}_{}_{seq}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path)
            .map_err(|e| format!("Failed to create temp update folder: {e}"))?;
        Ok(Self { path, is_dir: true })
    }

    fn new_dir_in(parent: &Path, prefix: &str) -> Result<Self, String> {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to prepare staging parent {}: {e}", parent.display()))?;
        let seq = TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = parent.join(format!(".{prefix}_{}_{seq}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path)
            .map_err(|e| format!("Failed to create staging folder {}: {e}", path.display()))?;
        Ok(Self { path, is_dir: true })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempPathGuard {
    fn drop(&mut self) {
        if !self.path.exists() {
            return;
        }
        for attempt in 0..4 {
            let res = if self.is_dir {
                fs::remove_dir_all(&self.path)
            } else {
                fs::remove_file(&self.path)
            };
            match res {
                Ok(()) => return,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
                Err(_) => {
                    if attempt < 3 {
                        std::thread::sleep(Duration::from_millis(40 * (attempt + 1)));
                    }
                }
            }
        }
    }
}

#[cfg(windows)]
mod win_ffi {
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;

    pub const NORMAL_PRIORITY_CLASS: u32 = 0x0000_0020;
    pub const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
    pub const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
    pub const PROCESS_SET_INFORMATION: u32 = 0x0200;

    const TIME_ZONE_ID_STANDARD: u32 = 1;
    const TIME_ZONE_ID_DAYLIGHT: u32 = 2;
    const TIME_ZONE_ID_INVALID: u32 = 0xFFFF_FFFF;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct SystemTimeWin {
        pub w_year: u16,
        pub w_month: u16,
        pub w_day_of_week: u16,
        pub w_day: u16,
        pub w_hour: u16,
        pub w_minute: u16,
        pub w_second: u16,
        pub w_milliseconds: u16,
    }

    impl SystemTimeWin {
        pub const fn zeroed() -> Self {
            Self {
                w_year: 0,
                w_month: 0,
                w_day_of_week: 0,
                w_day: 0,
                w_hour: 0,
                w_minute: 0,
                w_second: 0,
                w_milliseconds: 0,
            }
        }
    }

    #[repr(C)]
    struct TimeZoneInformation {
        bias: i32,
        standard_name: [u16; 32],
        standard_date: SystemTimeWin,
        standard_bias: i32,
        daylight_name: [u16; 32],
        daylight_date: SystemTimeWin,
        daylight_bias: i32,
    }

    #[repr(C)]
    struct VsFixedFileInfo {
        dw_signature: u32,
        dw_struc_version: u32,
        dw_file_version_ms: u32,
        dw_file_version_ls: u32,
        dw_product_version_ms: u32,
        dw_product_version_ls: u32,
        dw_file_flags_mask: u32,
        dw_file_flags: u32,
        dw_file_os: u32,
        dw_file_type: u32,
        dw_file_subtype: u32,
        dw_file_date_ms: u32,
        dw_file_date_ls: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
        fn GetTimeZoneInformation(lp_time_zone_information: *mut TimeZoneInformation) -> u32;
        fn GetCurrentProcess() -> *mut c_void;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
        fn SetPriorityClass(h_process: *mut c_void, dw_priority_class: u32) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    #[link(name = "version")]
    unsafe extern "system" {
        fn GetFileVersionInfoSizeW(lptstr_filename: *const u16, lpdw_handle: *mut u32) -> u32;
        fn GetFileVersionInfoW(
            lptstr_filename: *const u16,
            dw_handle: u32,
            dw_len: u32,
            lp_data: *mut c_void,
        ) -> i32;
        fn VerQueryValueW(
            p_block: *const c_void,
            lp_sub_block: *const u16,
            lplp_buffer: *mut *mut c_void,
            pu_len: *mut u32,
        ) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub fn local_iso_timestamp() -> String {
        let mut st = SystemTimeWin::zeroed();
        let mut tzi = TimeZoneInformation {
            bias: 0,
            standard_name: [0u16; 32],
            standard_date: SystemTimeWin::zeroed(),
            standard_bias: 0,
            daylight_name: [0u16; 32],
            daylight_date: SystemTimeWin::zeroed(),
            daylight_bias: 0,
        };
        let tz_id = unsafe {
            GetLocalTime(&mut st);
            GetTimeZoneInformation(&mut tzi)
        };
        // Win32 Bias convention: UTC = local + bias => local offset from UTC is -effective_bias.
        let effective_bias = match tz_id {
            TIME_ZONE_ID_STANDARD => tzi.bias.saturating_add(tzi.standard_bias),
            TIME_ZONE_ID_DAYLIGHT => tzi.bias.saturating_add(tzi.daylight_bias),
            TIME_ZONE_ID_INVALID => 0,
            _ => tzi.bias,
        };
        let offset_mins = -effective_bias;
        let sign = if offset_mins >= 0 { '+' } else { '-' };
        let abs_mins = offset_mins.unsigned_abs();
        let off_h = abs_mins / 60;
        let off_m = abs_mins % 60;
        format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}{}{:02}:{:02}",
            st.w_year,
            st.w_month,
            st.w_day,
            st.w_hour,
            st.w_minute,
            st.w_second,
            st.w_milliseconds,
            sign,
            off_h,
            off_m
        )
    }

    pub fn local_weekday() -> u8 {
        let mut st = SystemTimeWin::zeroed();
        unsafe {
            GetLocalTime(&mut st);
        }
        (st.w_day_of_week % 7) as u8
    }

    pub fn set_current_process_priority(priority_class: u32) {
        unsafe {
            let h = GetCurrentProcess();
            let _ = SetPriorityClass(h, priority_class);
        }
    }

    pub fn set_pid_priority(pid: u32, priority_class: u32) {
        unsafe {
            let h = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
            if !h.is_null() {
                let _ = SetPriorityClass(h, priority_class);
                CloseHandle(h);
            }
        }
    }

    pub fn query_exe_product_version(path: &str) -> Option<String> {
        let wide_path = to_wide(path);
        let mut handle: u32 = 0;
        let size = unsafe { GetFileVersionInfoSizeW(wide_path.as_ptr(), &mut handle) };
        if size == 0 {
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        let ok = unsafe {
            GetFileVersionInfoW(
                wide_path.as_ptr(),
                0,
                size,
                buf.as_mut_ptr() as *mut c_void,
            )
        };
        if ok == 0 {
            return None;
        }

        // Collect (lang, codepage) pairs from \VarFileInfo\Translation plus common defaults
        let mut pairs: Vec<(u16, u16)> = Vec::new();
        let trans_query = to_wide(r"\VarFileInfo\Translation");
        let mut trans_ptr: *mut c_void = std::ptr::null_mut();
        let mut trans_len: u32 = 0;
        if unsafe {
            VerQueryValueW(
                buf.as_ptr() as *const c_void,
                trans_query.as_ptr(),
                &mut trans_ptr,
                &mut trans_len,
            )
        } != 0
            && !trans_ptr.is_null()
            && trans_len >= 4
        {
            let count = (trans_len as usize) / 4;
            let raw = unsafe { std::slice::from_raw_parts(trans_ptr as *const u16, count * 2) };
            for chunk in raw.chunks_exact(2) {
                let pair = (chunk[0], chunk[1]);
                if !pairs.contains(&pair) {
                    pairs.push(pair);
                }
            }
        }
        for fallback in [(0x0409u16, 0x04B0u16), (0x0000u16, 0x04B0u16), (0x0409u16, 0x04E4u16)] {
            if !pairs.contains(&fallback) {
                pairs.push(fallback);
            }
        }

        for (lang, cp) in pairs {
            let sub_block = to_wide(&format!(
                r"\StringFileInfo\{lang:04x}{cp:04x}\ProductVersion"
            ));
            let mut val_ptr: *mut c_void = std::ptr::null_mut();
            let mut val_len: u32 = 0;
            let found = unsafe {
                VerQueryValueW(
                    buf.as_ptr() as *const c_void,
                    sub_block.as_ptr(),
                    &mut val_ptr,
                    &mut val_len,
                )
            };
            if found != 0 && !val_ptr.is_null() && val_len > 0 {
                let wide_val =
                    unsafe { std::slice::from_raw_parts(val_ptr as *const u16, val_len as usize) };
                let end = wide_val
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(wide_val.len());
                let s = String::from_utf16_lossy(&wide_val[..end]);
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.split('+').next().unwrap_or(trimmed).to_string());
                }
            }
        }

        // Fallback to VS_FIXEDFILEINFO ProductVersion
        let root_query = to_wide(r"\");
        let mut ffi_ptr: *mut c_void = std::ptr::null_mut();
        let mut ffi_len: u32 = 0;
        if unsafe {
            VerQueryValueW(
                buf.as_ptr() as *const c_void,
                root_query.as_ptr(),
                &mut ffi_ptr,
                &mut ffi_len,
            )
        } != 0
            && !ffi_ptr.is_null()
            && (ffi_len as usize) >= std::mem::size_of::<VsFixedFileInfo>()
        {
            let info = unsafe { &*(ffi_ptr as *const VsFixedFileInfo) };
            if info.dw_signature == 0xFEEF_04BD {
                let major = info.dw_product_version_ms >> 16;
                let minor = info.dw_product_version_ms & 0xFFFF;
                let patch = info.dw_product_version_ls >> 16;
                let build = info.dw_product_version_ls & 0xFFFF;
                if build > 0 {
                    return Some(format!("{major}.{minor}.{patch}.{build}"));
                }
                return Some(format!("{major}.{minor}.{patch}"));
            }
        }

        None
    }
}

/// Keeps the event-driven bot window hider alive; dropping it stops the hider thread
/// (WM_QUIT + bounded join, after `UnhookWinEvent`).
pub(crate) struct BotWindowHiderGuard {
    #[cfg(windows)]
    _hider: Option<crate::win32_native::BotWindowHider>,
}

#[cfg(windows)]
fn bot_exes_for_game(game: &str) -> &'static [&'static str] {
    crate::game_meta::bot_exes_for_game(game)
}

/// Hide the bot's windows while a run is active: a `SetWinEventHook(EVENT_OBJECT_SHOW)`
/// thread hides each new bot window as it appears, with a 450 ms fallback sweep for
/// windows that were already visible or whose event was missed (replaces the old
/// 60 ms / 16.7 Hz allocating poll loop).
pub(crate) fn spawn_bot_window_hider(root_pid: u32, game: &str) -> BotWindowHiderGuard {
    #[cfg(windows)]
    {
        BotWindowHiderGuard {
            _hider: crate::win32_native::spawn_bot_window_hider(
                root_pid,
                bot_exes_for_game(game),
                crate::game_meta::focus_handoff_exes_for_game(game),
            ),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (root_pid, game);
        BotWindowHiderGuard {}
    }
}

/// Switches the on-disk `run_gacha_dailies.ps1` advertises (older or customised scripts may
/// lack them), derived from one read of the file.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct RunnerScriptCaps {
    pub hide_bot_windows: bool,
    pub skip_cleanup: bool,
}

impl RunnerScriptCaps {
    fn scan(script: &str) -> Self {
        let lower = script.to_ascii_lowercase();
        Self {
            hide_bot_windows: lower.contains("hidebotwindows"),
            skip_cleanup: lower.contains("skipcleanup"),
        }
    }
}

struct CachedScriptCaps {
    path: PathBuf,
    len: u64,
    modified: SystemTime,
    caps: RunnerScriptCaps,
}

static RUNNER_SCRIPT_CAPS: Mutex<Option<CachedScriptCaps>> = Mutex::new(None);

/// Caps of the script at `path`, re-read only when its (path, length, mtime) changed.
/// Returns `(caps, cache_hit)`. A missing / unreadable / non-UTF-8 script has no caps
/// (as before) and is never cached.
fn runner_script_caps_cached(
    path: &Path,
    cache: &Mutex<Option<CachedScriptCaps>>,
) -> (RunnerScriptCaps, bool) {
    let Ok(meta) = fs::metadata(path) else {
        return (RunnerScriptCaps::default(), false);
    };
    let len = meta.len();
    let modified = meta.modified().ok();
    if let Some(modified) = modified {
        let guard = cache.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(c) = guard.as_ref() {
            if c.path == path && c.len == len && c.modified == modified {
                return (c.caps, true);
            }
        }
    }
    let Ok(text) = fs::read_to_string(path) else {
        return (RunnerScriptCaps::default(), false);
    };
    let caps = RunnerScriptCaps::scan(&text);
    if let Some(modified) = modified {
        *cache.lock().unwrap_or_else(|e| e.into_inner()) = Some(CachedScriptCaps {
            path: path.to_path_buf(),
            len,
            modified,
            caps,
        });
    }
    (caps, false)
}

pub(crate) fn runner_script_caps() -> RunnerScriptCaps {
    runner_script_caps_cached(&crate::setup_manager::runner_script_path(), &RUNNER_SCRIPT_CAPS).0
}

pub(crate) fn runner_supports_hide_bot_windows() -> bool {
    runner_script_caps().hide_bot_windows
}

pub(crate) fn runner_supports_skip_cleanup() -> bool {
    runner_script_caps().skip_cleanup
}

fn find_pwsh_exe() -> Option<String> {
    // Check standard PowerShell 7 installation locations first (0 process spawns)
    for candidate in [
        r"C:\Program Files\PowerShell\7\pwsh.exe",
        r"C:\Program Files (x86)\PowerShell\7\pwsh.exe",
    ] {
        if Path::new(candidate).is_file() {
            return Some(candidate.to_string());
        }
    }
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        let user_pwsh = PathBuf::from(local_app)
            .join("Microsoft")
            .join("PowerShell")
            .join("7")
            .join("pwsh.exe");
        if user_pwsh.is_file() {
            return Some(user_pwsh.to_string_lossy().to_string());
        }
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let cand = dir.join("pwsh.exe");
            if cand.is_file() {
                return Some(cand.to_string_lossy().to_string());
            }
        }
    }
    None
}

pub fn resolve_pwsh() -> &'static str {
    if let Some(cached) = RESOLVED_PWSH.get() {
        return cached.as_str();
    }
    // Only cache once PowerShell 7 is actually present so a mid-session install
    // (e.g. during onboarding) is picked up immediately without restarting Halcyon.
    if let Some(found) = find_pwsh_exe() {
        return RESOLVED_PWSH.get_or_init(|| found).as_str();
    }
    "powershell.exe"
}

pub(crate) fn now_iso_like() -> String {
    #[cfg(windows)]
    {
        win_ffi::local_iso_timestamp()
    }
    #[cfg(not(windows))]
    {
        let secs = now_unix_secs_runner();
        format!("{secs}")
    }
}

pub(crate) fn current_local_weekday_win() -> u8 {
    #[cfg(windows)]
    {
        win_ffi::local_weekday()
    }
    #[cfg(not(windows))]
    {
        let days = (now_unix_secs_runner() / 86400) as i64;
        // 1970-01-01 was Thursday (4)
        ((days + 4).rem_euclid(7)) as u8
    }
}

const ENV_SCAN_CACHE_TTL: Duration = Duration::from_secs(15);

struct CachedEnvScan {
    generation: u64,
    captured_at: Instant,
    scan: EnvironmentScan,
}

static ENV_SCAN_CACHE: OnceLock<Mutex<Option<CachedEnvScan>>> = OnceLock::new();

/// Drop the cached environment scan so the next `scan_environment_sync()` re-probes disk.
pub fn invalidate_environment_scan_cache() {
    if let Some(cache) = ENV_SCAN_CACHE.get() {
        if let Ok(mut guard) = cache.lock() {
            *guard = None;
        }
    }
}

pub fn scan_environment_sync() -> EnvironmentScan {
    let cur_gen = crate::setup_manager::paths_config_generation();
    let cache = ENV_SCAN_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(ref entry) = *guard {
            if entry.generation == cur_gen && entry.captured_at.elapsed() < ENV_SCAN_CACHE_TTL {
                return entry.scan.clone();
            }
        }
    }

    let scan = scan_environment_uncached();
    if let Ok(mut guard) = cache.lock() {
        *guard = Some(CachedEnvScan {
            generation: cur_gen,
            captured_at: Instant::now(),
            scan: scan.clone(),
        });
    }
    scan
}

fn probe_silver_palace_with(
    configured_game_exe: Option<&Path>,
    appdata: Option<&Path>,
    drives: &[String],
) -> (String, bool, String, bool) {
    let install = crate::silver_palace_install::resolve_install_with(
        configured_game_exe,
        appdata,
        drives,
    );
    let game_exe = install
        .game_exe
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let game_detected = install.game_exe.is_some();
    let launcher_exe = install
        .launcher_exe
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let launcher_detected = install.launcher_exe.is_some();
    (game_exe, game_detected, launcher_exe, launcher_detected)
}

fn scan_environment_uncached() -> EnvironmentScan {
    let custom_paths = crate::setup_manager::load_paths_config_sync();
    let root_path = PathBuf::from(&custom_paths.automation_root);
    let shots_dir = root_path.join("screenshots");

    let games = crate::game_meta::GAMES
        .iter()
        .map(|g| {
            let id = g.id;
            let display_name = g.display_name;
            let bot_name = g.bot_name.unwrap_or("Launcher");
            let default_game_exe = g.default_game_exe;
            let (default_bot_exe, latest_shot) = if g.bot_name.is_some() {
                (
                    crate::setup_manager::default_bot_exe_for_root(&root_path, id),
                    shots_dir
                        .join(format!("latest_{id}.png"))
                        .to_string_lossy()
                        .to_string(),
                )
            } else {
                (String::new(), String::new())
            };
            let override_entry = custom_paths.games.get(id);
            let (game_exe, game_detected, resolved_bot_exe, bot_detected) =
                if id == "SilverPalace" {
                    let configured = override_entry
                        .map(|o| o.game_exe.trim())
                        .filter(|s| !s.is_empty())
                        .map(Path::new);
                    let appdata = crate::silver_palace_install::appdata_dir();
                    let drives = crate::game_detect::mounted_drives();
                    probe_silver_palace_with(configured, appdata.as_deref(), &drives)
                } else {
                    let mut game_exe = override_entry
                        .map(|o| o.game_exe.trim())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(default_game_exe)
                        .to_string();
                    let mut game_detected = !game_exe.is_empty() && Path::new(&game_exe).is_file();
                    if !game_detected {
                        if let Some(found) = crate::setup_manager::resolve_existing_game_exe_sync(id)
                        {
                            game_exe = found;
                            game_detected = true;
                        }
                    }
                    let custom_bot = override_entry
                        .map(|o| o.bot_exe.trim())
                        .filter(|s| !s.is_empty());
                    let (resolved_bot_exe, bot_detected) = if let Some(cb) = custom_bot {
                        if Path::new(cb).exists() {
                            (cb.to_string(), true)
                        } else {
                            match find_fallback_bot_exe(id) {
                                Some(p) => (p.to_string_lossy().to_string(), true),
                                None => (cb.to_string(), false),
                            }
                        }
                    } else {
                        match find_fallback_bot_exe(id) {
                            Some(p) => (p.to_string_lossy().to_string(), true),
                            None => {
                                let exists = !default_bot_exe.is_empty()
                                    && Path::new(&default_bot_exe).exists();
                                (default_bot_exe, exists)
                            }
                        }
                    };
                    (game_exe, game_detected, resolved_bot_exe, bot_detected)
                };
            GameProbe {
                id: id.to_string(),
                display_name: display_name.to_string(),
                bot_name: bot_name.to_string(),
                game_detected,
                game_exe,
                bot_detected,
                bot_exe: resolved_bot_exe,
                latest_screenshot: if !latest_shot.is_empty() && Path::new(&latest_shot).exists() {
                    Some(latest_shot)
                } else {
                    None
                },
            }
        })
        .collect();

    EnvironmentScan {
        automation_root: custom_paths.automation_root,
        runner_script_found: Path::new(&custom_paths.runner_script).exists(),
        games,
    }
}

fn parse_run_file(path: &Path) -> Option<RunRecord> {
    let raw = fs::read_to_string(path).ok()?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    let mut rec = serde_json::from_str::<RunRecord>(trimmed).ok()?;
    rec.log_file = Some(path.to_string_lossy().to_string());
    Some(rec)
}

pub fn get_run_history_sync() -> RunHistoryResponse {
    let logs = crate::setup_manager::logs_dir();
    let latest_path = logs.join("latest.json");
    let latest = parse_run_file(&latest_path);

    let mut run_files: Vec<PathBuf> = fs::read_dir(&logs)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let p = entry.ok()?.path();
            let name = p.file_name()?.to_str()?;
            if name.starts_with("run_") && name.ends_with(".json") {
                Some(p)
            } else {
                None
            }
        })
        .collect();

    // Sort newest first by filename (run_YYYYMMDD_HHMMSS.json)
    run_files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));

    let runs = run_files
        .into_iter()
        .take(15)
        .filter_map(|p| parse_run_file(&p))
        .collect();

    RunHistoryResponse { latest, runs }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LogFileContent {
    pub path: String,
    pub content: String,
}

const TAIL_INITIAL_CHUNK: u64 = 256 * 1024; // 256 KiB
const LOG_MAX_READ_BYTES: u64 = 2 * 1024 * 1024; // 2 MiB
const MAX_SCREENSHOT_BYTES: u64 = 16 * 1024 * 1024; // 16 MiB

fn read_tail_lines(path: &Path, max_lines: usize) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| format!("Failed to read log file: {e}"))?;
    let file_len = file
        .metadata()
        .map_err(|e| format!("Failed to inspect log file: {e}"))?
        .len();
    if file_len == 0 || max_lines == 0 {
        return Ok(String::new());
    }

    let max_window = LOG_MAX_READ_BYTES.min(file_len);
    let mut window = TAIL_INITIAL_CHUNK.min(max_window);
    let mut buf = Vec::new();
    let mut truncated_start;

    loop {
        buf.clear();
        truncated_start = window < file_len;
        if truncated_start {
            file.seek(SeekFrom::End(-(window as i64)))
                .map_err(|e| format!("Failed to seek log file: {e}"))?;
        } else {
            file.seek(SeekFrom::Start(0))
                .map_err(|e| format!("Failed to seek log file: {e}"))?;
        }
        file.by_ref()
            .take(window)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log file: {e}"))?;

        let newline_count = buf.iter().filter(|&&b| b == b'\n').count();
        if newline_count > max_lines || window >= max_window {
            break;
        }
        window = (window * 2).min(max_window);
    }

    let slice = if truncated_start {
        if let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            &buf[pos + 1..]
        } else {
            &buf[..]
        }
    } else {
        &buf[..]
    };

    let text = String::from_utf8_lossy(slice);
    let text = text.trim_start_matches('\u{feff}');
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    Ok(lines[start..].join("\n"))
}

pub fn read_run_log_sync(path: String) -> Result<LogFileContent, String> {
    read_run_log_in(&crate::setup_manager::logs_dir(), path)
}

/// Read a run log confined to `logs_root` (canonical containment: `..`, sibling-prefix
/// folders and links that escape the folder are refused). Returns the caller's `path`.
fn read_run_log_in(logs_root: &Path, path: String) -> Result<LogFileContent, String> {
    let target = crate::security::canonical_child_of(logs_root, Path::new(&path))?;
    if !target.is_file() {
        return Err("Log file not found".to_string());
    }
    let mut file = fs::File::open(&target).map_err(|e| format!("Failed to read log: {e}"))?;
    let file_len = file
        .metadata()
        .map_err(|e| format!("Failed to inspect log: {e}"))?
        .len();
    let content = if file_len <= LOG_MAX_READ_BYTES {
        let mut buf = Vec::with_capacity(file_len as usize);
        file.read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log: {e}"))?;
        String::from_utf8_lossy(&buf)
            .trim_start_matches('\u{feff}')
            .to_string()
    } else {
        file.seek(SeekFrom::End(-(LOG_MAX_READ_BYTES as i64)))
            .map_err(|e| format!("Failed to seek log: {e}"))?;
        let mut buf = Vec::with_capacity(LOG_MAX_READ_BYTES as usize);
        file.take(LOG_MAX_READ_BYTES)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log: {e}"))?;
        let slice = if let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            &buf[pos + 1..]
        } else {
            &buf[..]
        };
        String::from_utf8_lossy(slice)
            .trim_start_matches('\u{feff}')
            .to_string()
    };
    Ok(LogFileContent { path, content })
}

pub fn read_bot_log_sync(game: String) -> Result<LogFileContent, String> {
    let bots = crate::setup_manager::bots_dir();
    let target: PathBuf = match game.as_str() {
        "GenshinImpact" => {
            let dir = crate::bot_config::resolve_bettergi_root_dir()
                .unwrap_or_else(|| bots.join("BetterGI").join("BetterGI"))
                .join("log");
            let mut files: Vec<PathBuf> = fs::read_dir(&dir)
                .map_err(|_| "BetterGI log folder not found".to_string())?
                .filter_map(|e| {
                    let p = e.ok()?.path();
                    if p.extension().and_then(|s| s.to_str()) == Some("log") {
                        Some(p)
                    } else {
                        None
                    }
                })
                .collect();
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
            files
                .into_iter()
                .next()
                .ok_or_else(|| "No BetterGI log files found".to_string())?
        }
        "StarRail" => {
            let root = crate::bot_config::resolve_march7th_root_dir().unwrap_or_else(|| {
                bots.join("March7thAssistant")
                    .join("March7thAssistant_full")
            });
            let log_dirs = [root.join("userdata").join("logs"), root.join("logs")];
            let mut any_dir = false;
            let mut files: Vec<PathBuf> = Vec::new();
            for dir in &log_dirs {
                if let Ok(entries) = fs::read_dir(dir) {
                    any_dir = true;
                    for e in entries.flatten() {
                        let p = e.path();
                        if p.file_name()
                            .and_then(|s| s.to_str())
                            .is_some_and(is_m7a_daily_log_name)
                        {
                            files.push(p);
                        }
                    }
                }
            }
            if !any_dir {
                return Err("March7thAssistant logs folder not found".to_string());
            }
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
            files
                .into_iter()
                .next()
                .ok_or_else(|| "No March7thAssistant log files found".to_string())?
        }
        "ZenlessZoneZero" => {
            let root = crate::bot_config::resolve_onedragon_root_dir()
                .or_else(find_onedragon_dir)
                .unwrap_or_else(|| {
                    bots.join("OneDragon-Env")
                        .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
                });
            let primary = root.join(".log").join("log.txt");
            if primary.exists() {
                primary
            } else {
                let fallback = root.join("log").join("log.txt");
                if fallback.exists() {
                    fallback
                } else {
                    primary
                }
            }
        }
        "Endfield" => {
            let base = crate::bot_config::resolve_maaend_root_opt()
                .unwrap_or_else(|| bots.join("MaaEnd"));
            let candidates = [
                base.join("debug").join("maa.log"),
                base.join("logs").join("maa.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| base.join("debug").join("maa.log"))
        }
        "Arknights" => {
            let base =
                crate::bot_config::resolve_maa_root_opt().unwrap_or_else(|| bots.join("MAA"));
            let candidates = [
                base.join("debug").join("gui.log"),
                base.join("debug").join("asst.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| base.join("debug").join("gui.log"))
        }
        "Nikke" => {
            let dir = crate::bot_config::resolve_nkas_root_opt()
                .or_else(find_nkas_root)
                .map(|r| r.join("log"))
                .unwrap_or_else(|| bots.join("NKAS").join("log"));
            let mut files: Vec<PathBuf> = fs::read_dir(&dir)
                .ok()
                .into_iter()
                .flatten()
                .filter_map(|e| {
                    let p = e.ok()?.path();
                    if p.extension().and_then(|s| s.to_str()) == Some("txt")
                        || p.extension().and_then(|s| s.to_str()) == Some("log")
                    {
                        Some(p)
                    } else {
                        None
                    }
                })
                .collect();
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
            files
                .into_iter()
                .next()
                .unwrap_or_else(|| dir.join("nkas.log"))
        }
        "FateGrandOrder" => {
            let base = crate::bot_config::resolve_maafgo_root_opt()
                .unwrap_or_else(|| bots.join("MaaFgo"));
            let candidates = [
                base.join("debug").join("maa.log"),
                base.join("logs").join("maa.log"),
                base.join("debug").join("gui.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| base.join("debug").join("maa.log"))
        }
        _ => return Err(format!("Unknown game: {game}")),
    };

    if !target.exists() {
        return Err(format!("Bot log not found at {}", target.display()));
    }

    let content = read_tail_lines(&target, 300)?;
    Ok(LogFileContent {
        path: target.to_string_lossy().to_string(),
        content,
    })
}

const MAX_LOG_SESSIONS: usize = 30;
const MAX_RUN_RECORDS_FOR_SESSIONS: usize = 40;
const MAX_BOT_LOG_FILES_PER_GAME: usize = 5;
const SESSION_MAX_CONTENT_BYTES: usize = 256 * 1024;
const SESSION_CORRELATION_MARGIN_SECS: i64 = 45;

const AUTOMATED_LOG_GAMES: &[&str] = &[
    "GenshinImpact",
    "StarRail",
    "ZenlessZoneZero",
    "Endfield",
    "Arknights",
    "Nikke",
    "FateGrandOrder",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LogSession {
    pub id: String,
    pub game: String,
    pub source_path: String,
    pub run_record: Option<RunRecord>,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_sec: Option<f64>,
    pub status: String,
    pub exit_code: Option<i32>,
    pub error_summary: Option<String>,
    #[cfg_attr(test, ts(type = "number"))]
    pub error_count: usize,
    #[cfg_attr(test, ts(type = "number"))]
    pub warning_count: usize,
    #[cfg_attr(test, ts(type = "number"))]
    pub line_count: usize,
    pub content: String,
    pub stale_bot_log_notice: Option<String>,
}

/// Returns true iff `name` matches March7thAssistant's daily log naming `YYYY-MM-DD.log`
/// (case-insensitive extension), excluding `crash.log`, `config_diag.log`, etc.
fn is_m7a_daily_log_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    if bytes.len() != 14 {
        return false;
    }
    bytes[0..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit)
        && name[10..].eq_ignore_ascii_case(".log")
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = y + if m <= 2 { 1 } else { 0 };
    (y, m as u32, d as u32)
}

fn parse_ascii_int(bytes: &[u8]) -> Option<i64> {
    if bytes.is_empty() || !bytes.iter().all(u8::is_ascii_digit) {
        return None;
    }
    std::str::from_utf8(bytes).ok()?.parse::<i64>().ok()
}

fn parse_ymd_hms_epoch(y: i64, mo: i64, d: i64, h: i64, mi: i64, s: i64) -> Option<i64> {
    if !(1970..=2100).contains(&y)
        || !(1..=12).contains(&mo)
        || !(1..=31).contains(&d)
        || !(0..=23).contains(&h)
        || !(0..=59).contains(&mi)
        || !(0..=60).contains(&s)
    {
        return None;
    }
    let days = crate::api_common::days_from_civil(y, mo, d);
    Some(days * 86_400 + h * 3_600 + mi * 60 + s.min(59))
}

fn format_epoch_iso_local(epoch: i64) -> String {
    let days = epoch.div_euclid(86_400);
    let tod = epoch.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let h = tod / 3_600;
    let mi = (tod % 3_600) / 60;
    let s = tod % 60;
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{mi:02}:{s:02}")
}

fn next_calendar_date(date: (i64, i64, i64)) -> (i64, i64, i64) {
    let days = crate::api_common::days_from_civil(date.0, date.1, date.2) + 1;
    let (y, m, d) = civil_from_days(days);
    (y, m as i64, d as i64)
}

fn parse_iso_local_epoch(raw: &str) -> Option<i64> {
    let s = raw.trim();
    let b = s.as_bytes();
    if b.len() < 19 {
        return None;
    }
    if !matches!(b[4], b'-' | b'/')
        || !matches!(b[7], b'-' | b'/')
        || !matches!(b[10], b'T' | b't' | b' ')
        || b[13] != b':'
        || b[16] != b':'
    {
        return None;
    }
    let y = parse_ascii_int(&b[0..4])?;
    let mo = parse_ascii_int(&b[5..7])?;
    let d = parse_ascii_int(&b[8..10])?;
    let h = parse_ascii_int(&b[11..13])?;
    let mi = parse_ascii_int(&b[14..16])?;
    let sec = parse_ascii_int(&b[17..19])?;
    parse_ymd_hms_epoch(y, mo, d, h, mi, sec)
}

fn extract_date_from_filename(path: &Path) -> Option<(i64, i64, i64)> {
    let name = path.file_name()?.to_str()?;
    let b = name.as_bytes();
    // 1. YYYY-MM-DD
    if b.len() >= 10 {
        for i in 0..=b.len() - 10 {
            if b[i + 4] == b'-' && b[i + 7] == b'-' {
                if let (Some(y), Some(mo), Some(d)) = (
                    parse_ascii_int(&b[i..i + 4]),
                    parse_ascii_int(&b[i + 5..i + 7]),
                    parse_ascii_int(&b[i + 8..i + 10]),
                ) {
                    if (2020..=2100).contains(&y)
                        && (1..=12).contains(&mo)
                        && (1..=31).contains(&d)
                    {
                        return Some((y, mo, d));
                    }
                }
            }
        }
    }
    // 2. YYYYMMDD (e.g. better-genshin-impact20260412.log)
    if b.len() >= 8 {
        for i in 0..=b.len() - 8 {
            let prev_ok = i == 0 || !b[i - 1].is_ascii_digit();
            let next_ok = i + 8 == b.len() || !b[i + 8].is_ascii_digit();
            if !prev_ok || !next_ok {
                continue;
            }
            if let (Some(y), Some(mo), Some(d)) = (
                parse_ascii_int(&b[i..i + 4]),
                parse_ascii_int(&b[i + 4..i + 6]),
                parse_ascii_int(&b[i + 6..i + 8]),
            ) {
                if (2020..=2100).contains(&y)
                    && (1..=12).contains(&mo)
                    && (1..=31).contains(&d)
                {
                    return Some((y, mo, d));
                }
            }
        }
    }
    None
}

fn extract_run_filename_epoch(path_str: &str) -> Option<i64> {
    let name = Path::new(path_str).file_name()?.to_str()?;
    let rest = name.strip_prefix("run_")?;
    let b = rest.as_bytes();
    if b.len() < 15 || b[8] != b'_' {
        return None;
    }
    let y = parse_ascii_int(&b[0..4])?;
    let mo = parse_ascii_int(&b[4..6])?;
    let d = parse_ascii_int(&b[6..8])?;
    let h = parse_ascii_int(&b[9..11])?;
    let mi = parse_ascii_int(&b[11..13])?;
    let sec = parse_ascii_int(&b[13..15])?;
    parse_ymd_hms_epoch(y, mo, d, h, mi, sec)
}

#[derive(Debug, Clone)]
struct LineTimestamp {
    epoch: i64,
    date: (i64, i64, i64),
    explicit_date: bool,
    iso: String,
}

fn extract_line_timestamp(
    line: &str,
    current_date: Option<(i64, i64, i64)>,
) -> Option<LineTimestamp> {
    let b = line.as_bytes();
    if b.is_empty() || b[0] == b' ' || b[0] == b'\t' {
        return None;
    }
    let scan_end = b.len().min(48);

    // 1. Full YYYY-MM-DD[T ]HH:MM:SS or YYYY/MM/DD[T ]HH:MM:SS near start of line
    if scan_end >= 19 {
        let limit = (scan_end - 19).min(24);
        for i in 0..=limit {
            if matches!(b[i + 4], b'-' | b'/')
                && matches!(b[i + 7], b'-' | b'/')
                && matches!(b[i + 10], b'T' | b't' | b' ')
                && b[i + 13] == b':'
                && b[i + 16] == b':'
            {
                if let (Some(y), Some(mo), Some(d), Some(h), Some(mi), Some(sec)) = (
                    parse_ascii_int(&b[i..i + 4]),
                    parse_ascii_int(&b[i + 5..i + 7]),
                    parse_ascii_int(&b[i + 8..i + 10]),
                    parse_ascii_int(&b[i + 11..i + 13]),
                    parse_ascii_int(&b[i + 14..i + 16]),
                    parse_ascii_int(&b[i + 17..i + 19]),
                ) {
                    if let Some(epoch) = parse_ymd_hms_epoch(y, mo, d, h, mi, sec) {
                        return Some(LineTimestamp {
                            epoch,
                            date: (y, mo, d),
                            explicit_date: true,
                            iso: format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{sec:02}"),
                        });
                    }
                }
            }
        }
    }

    // 2. Time-only HH:MM:SS at offset 0..=4 (e.g. "[04:01:23.456]" or "04:01:23.456 |")
    let (y, mo, d) = current_date?;
    if b.len() >= 8 {
        let limit = (b.len() - 8).min(4);
        for i in 0..=limit {
            if b[i + 2] == b':' && b[i + 5] == b':' {
                let after_ok = i + 8 == b.len()
                    || matches!(b[i + 8], b'.' | b',' | b']' | b' ' | b'|' | b'\t');
                if !after_ok {
                    continue;
                }
                if let (Some(h), Some(mi), Some(sec)) = (
                    parse_ascii_int(&b[i..i + 2]),
                    parse_ascii_int(&b[i + 3..i + 5]),
                    parse_ascii_int(&b[i + 6..i + 8]),
                ) {
                    if let Some(epoch) = parse_ymd_hms_epoch(y, mo, d, h, mi, sec) {
                        return Some(LineTimestamp {
                            epoch,
                            date: (y, mo, d),
                            explicit_date: false,
                            iso: format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{sec:02}"),
                        });
                    }
                }
            }
        }
    }
    None
}

fn extract_bettergi_pid_tick(line: &str) -> Option<&str> {
    let b = line.as_bytes();
    let mut i = 0;
    while i + 4 < b.len() {
        if b[i] == b'P' && (i == 0 || !b[i - 1].is_ascii_alphanumeric()) {
            let mut j = i + 1;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            if j > i + 1 && j + 2 < b.len() && b[j] == b':' && b[j + 1] == b'T' {
                let mut k = j + 2;
                while k < b.len() && b[k].is_ascii_digit() {
                    k += 1;
                }
                if k > j + 2 && (k == b.len() || !b[k].is_ascii_alphanumeric()) {
                    return Some(&line[i..k]);
                }
            }
        }
        i += 1;
    }
    None
}

fn classify_log_line(line: &str) -> (bool, bool) {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return (false, false);
    }
    let upper = trimmed.to_ascii_uppercase();
    let is_error = upper.contains("[ERR]")
        || upper.contains("[ERROR]")
        || upper.contains("[FTL]")
        || upper.contains("[FATAL]")
        || upper.contains("[CRITICAL]")
        || upper.contains("| ERROR")
        || upper.contains("| CRITICAL")
        || upper.contains(" - ERROR -")
        || upper.contains(" - CRITICAL -")
        || upper.contains("ERROR |")
        || trimmed.starts_with("Traceback (most recent call last):")
        || trimmed.starts_with("Error:")
        || trimmed.starts_with("Exception:")
        || trimmed.starts_with("RuntimeError:")
        || trimmed.starts_with("ValueError:")
        || trimmed.starts_with("FileNotFoundError:")
        || trimmed.starts_with("OSError:")
        || upper.contains("UNHANDLED EXCEPTION");

    if is_error {
        return (true, false);
    }

    let is_warning = upper.contains("[WRN]")
        || upper.contains("[WARN]")
        || upper.contains("[WARNING]")
        || upper.contains("| WARNING")
        || upper.contains("| WARN")
        || upper.contains(" - WARNING -")
        || upper.contains("WARNING |");

    (false, is_warning)
}

fn cap_session_content(content: &str, max_bytes: usize) -> String {
    if content.len() <= max_bytes {
        return content.to_string();
    }
    let head_budget = (max_bytes / 8).min(32 * 1024);
    let marker_reserve = 128;
    let tail_budget = max_bytes.saturating_sub(head_budget + marker_reserve);

    let mut head_end = head_budget.min(content.len());
    while head_end > 0 && !content.is_char_boundary(head_end) {
        head_end -= 1;
    }
    if let Some(nl) = content[..head_end].rfind('\n') {
        head_end = nl;
    }

    let mut tail_start = content.len().saturating_sub(tail_budget);
    while tail_start < content.len() && !content.is_char_boundary(tail_start) {
        tail_start += 1;
    }
    if let Some(nl) = content[tail_start..].find('\n') {
        tail_start += nl + 1;
    }

    if tail_start <= head_end {
        return content[..head_end].to_string();
    }
    let omitted = tail_start - head_end;
    format!(
        "{}\n... [truncated {} bytes to fit 256 KiB session limit] ...\n{}",
        &content[..head_end],
        omitted,
        &content[tail_start..]
    )
}

fn read_log_file_bounded(path: &Path, max_bytes: u64) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| format!("Failed to open log file: {e}"))?;
    let file_len = file
        .metadata()
        .map_err(|e| format!("Failed to inspect log file: {e}"))?
        .len();
    if file_len == 0 {
        return Ok(String::new());
    }
    let mut buf = Vec::new();
    let truncated = file_len > max_bytes;
    if truncated {
        file.seek(SeekFrom::End(-(max_bytes as i64)))
            .map_err(|e| format!("Failed to seek log file: {e}"))?;
        file.take(max_bytes)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log file: {e}"))?;
    } else {
        buf.reserve(file_len as usize);
        file.read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log file: {e}"))?;
    }
    let slice = if truncated {
        if let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            &buf[pos + 1..]
        } else {
            &buf[..]
        }
    } else {
        &buf[..]
    };
    Ok(String::from_utf8_lossy(slice)
        .trim_start_matches('\u{feff}')
        .to_string())
}

#[derive(Debug, Clone)]
struct RawLogSegment {
    game: String,
    source_path: String,
    lines: Vec<String>,
    start_epoch: Option<i64>,
    end_epoch: Option<i64>,
    started_at: Option<String>,
    ended_at: Option<String>,
}

impl RawLogSegment {
    fn new(game: &str, source_path: &str) -> Self {
        Self {
            game: game.to_string(),
            source_path: source_path.to_string(),
            lines: Vec::new(),
            start_epoch: None,
            end_epoch: None,
            started_at: None,
            ended_at: None,
        }
    }

    fn push_line(&mut self, line: &str, ts: Option<&LineTimestamp>) {
        self.lines.push(line.to_string());
        if let Some(t) = ts {
            if self.start_epoch.is_none() {
                self.start_epoch = Some(t.epoch);
                self.started_at = Some(t.iso.clone());
            }
            self.end_epoch = Some(t.epoch);
            self.ended_at = Some(t.iso.clone());
        }
    }

    fn merge_from(&mut self, mut other: RawLogSegment) {
        self.lines.append(&mut other.lines);
        if self.start_epoch.is_none() {
            self.start_epoch = other.start_epoch;
            self.started_at = other.started_at;
        }
        if other.end_epoch.is_some() {
            self.end_epoch = other.end_epoch;
            self.ended_at = other.ended_at;
        }
    }
}

fn segment_bot_log_text(
    game: &str,
    source_path: &str,
    text: &str,
    fallback_date: Option<(i64, i64, i64)>,
) -> Vec<RawLogSegment> {
    let mut segments: Vec<RawLogSegment> = Vec::new();
    let mut current = RawLogSegment::new(game, source_path);
    let mut current_date = fallback_date;
    let mut prev_ts: Option<LineTimestamp> = None;
    let mut cur_bgi_pid_tick: Option<String> = None;
    let mut cur_startup_epoch: Option<i64> = None;

    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        let mut ts = extract_line_timestamp(line, current_date);

        // Handle midnight rollover for time-only logs (non-OneDragon; OneDragon uses backward jump as split)
        if let (Some(t), Some(prev)) = (&mut ts, &prev_ts) {
            if !t.explicit_date && game != "ZenlessZoneZero" {
                let prev_tod = prev.epoch.rem_euclid(86_400);
                let cur_tod = t.epoch.rem_euclid(86_400);
                if prev_tod >= 22 * 3_600 && cur_tod <= 2 * 3_600 {
                    let next_d = next_calendar_date(t.date);
                    current_date = Some(next_d);
                    if let Some(new_epoch) = parse_ymd_hms_epoch(
                        next_d.0,
                        next_d.1,
                        next_d.2,
                        cur_tod / 3_600,
                        (cur_tod % 3_600) / 60,
                        cur_tod % 60,
                    ) {
                        t.date = next_d;
                        t.epoch = new_epoch;
                        t.iso = format_epoch_iso_local(new_epoch);
                    }
                }
            } else if t.explicit_date {
                current_date = Some(t.date);
            }
        } else if let Some(ref t) = ts {
            if t.explicit_date {
                current_date = Some(t.date);
            }
        }

        let should_split = if current.lines.is_empty() {
            false
        } else {
            match game {
                "GenshinImpact" => {
                    let pid_tick = extract_bettergi_pid_tick(line);
                    let pid_changed = match (pid_tick, cur_bgi_pid_tick.as_deref()) {
                        (Some(new_pt), Some(old_pt)) => new_pt != old_pt,
                        _ => false,
                    };
                    let is_boot_marker =
                        line.contains("主窗体实例化") || line.contains("InstanceService");
                    let boot_split = if is_boot_marker {
                        match (pid_tick, cur_bgi_pid_tick.as_deref()) {
                            (Some(new_pt), Some(old_pt)) if new_pt == old_pt => {
                                // Same process: avoid splitting two boot lines within 5s of session start
                                match (ts.as_ref().map(|t| t.epoch), cur_startup_epoch) {
                                    (Some(now), Some(start)) => (now - start).abs() > 5,
                                    _ => false,
                                }
                            }
                            _ => match (ts.as_ref().map(|t| t.epoch), cur_startup_epoch) {
                                (Some(now), Some(start)) => (now - start).abs() > 5,
                                _ => true,
                            },
                        }
                    } else {
                        false
                    };
                    pid_changed || boot_split
                }
                "StarRail" => line.contains("开始运行"),
                "ZenlessZoneZero" => {
                    let is_boot_marker = line.contains("application_factory_manager")
                        || line.contains("onnx_ocr_matcher");
                    let boot_split = if is_boot_marker {
                        match (ts.as_ref().map(|t| t.epoch), cur_startup_epoch) {
                            (Some(now), Some(start)) => (now - start).abs() > 15,
                            _ => true,
                        }
                    } else {
                        false
                    };
                    let ts_split = match (ts.as_ref(), prev_ts.as_ref()) {
                        (Some(cur), Some(prev)) => {
                            cur.epoch < prev.epoch - 5 || cur.epoch - prev.epoch > 300
                        }
                        _ => false,
                    };
                    boot_split || ts_split
                }
                _ => match (ts.as_ref(), prev_ts.as_ref()) {
                    (Some(cur), Some(prev)) => {
                        let date_rollover = cur.explicit_date && prev.explicit_date && cur.date != prev.date;
                        cur.epoch - prev.epoch > 180 || cur.epoch < prev.epoch - 5 || date_rollover
                    }
                    _ => false,
                },
            }
        };

        if should_split {
            segments.push(current);
            current = RawLogSegment::new(game, source_path);
            cur_bgi_pid_tick = None;
            cur_startup_epoch = None;
        }

        if game == "GenshinImpact" {
            if let Some(pt) = extract_bettergi_pid_tick(line) {
                if cur_bgi_pid_tick.is_none() {
                    cur_bgi_pid_tick = Some(pt.to_string());
                }
            }
            if cur_startup_epoch.is_none()
                && (line.contains("主窗体实例化") || line.contains("InstanceService"))
            {
                cur_startup_epoch = ts.as_ref().map(|t| t.epoch);
            }
        } else if game == "ZenlessZoneZero"
            && cur_startup_epoch.is_none()
            && (line.contains("application_factory_manager") || line.contains("onnx_ocr_matcher"))
        {
            cur_startup_epoch = ts.as_ref().map(|t| t.epoch);
        }

        if let Some(ref t) = ts {
            prev_ts = Some(t.clone());
        }
        current.push_line(line, ts.as_ref());
    }

    if !current.lines.is_empty() {
        segments.push(current);
    }

    // For March7thAssistant, merge consecutive sub-runs within 20s into one session.
    if game == "StarRail" && segments.len() > 1 {
        let mut merged: Vec<RawLogSegment> = Vec::with_capacity(segments.len());
        for seg in segments {
            let should_merge = if let Some(prev) = merged.last() {
                match (prev.end_epoch, seg.start_epoch) {
                    (Some(prev_end), Some(next_start)) => {
                        let gap = next_start - prev_end;
                        (-5..=20).contains(&gap)
                    }
                    _ => false,
                }
            } else {
                false
            };
            if should_merge {
                if let Some(prev) = merged.last_mut() {
                    prev.merge_from(seg);
                }
            } else {
                merged.push(seg);
            }
        }
        return merged;
    }

    segments
}

#[derive(Debug, Clone)]
struct IndexedGameRunWindow {
    run_idx: usize,
    result_idx: usize,
    game: String,
    start_epoch: i64,
    end_epoch: i64,
}

fn compute_run_windows(runs: &[RunRecord]) -> Vec<IndexedGameRunWindow> {
    let mut windows = Vec::new();
    for (run_idx, rec) in runs.iter().enumerate() {
        let total_dur: f64 = rec
            .results
            .iter()
            .filter_map(|r| r.duration_sec)
            .filter(|d| *d >= 0.0)
            .sum();
        let end_from_ts = rec.timestamp.as_deref().and_then(parse_iso_local_epoch);
        let start_from_name = rec
            .log_file
            .as_deref()
            .and_then(extract_run_filename_epoch);

        let (rec_start, rec_end) = match (start_from_name, end_from_ts) {
            (Some(s), Some(e)) => (s.min(e), e.max(s)),
            (Some(s), None) => (s, s + total_dur.round() as i64),
            (None, Some(e)) => (e - total_dur.round() as i64, e),
            (None, None) => continue,
        };

        let mut cursor = rec_start;
        for (result_idx, res) in rec.results.iter().enumerate() {
            let dur = res.duration_sec.unwrap_or(0.0).max(0.0).round() as i64;
            let g_start = cursor.min(rec_end);
            let g_end = if result_idx + 1 == rec.results.len() && dur == 0 {
                rec_end
            } else {
                (g_start + dur).min(rec_end.max(g_start + dur))
            };
            cursor = g_end;
            windows.push(IndexedGameRunWindow {
                run_idx,
                result_idx,
                game: res.game.clone(),
                start_epoch: g_start,
                end_epoch: g_end,
            });
        }
    }
    windows
}

fn build_session_from_segment(
    seg: &RawLogSegment,
    seg_ordinal: usize,
    matched: Option<(&RunRecord, &GameRunResult)>,
    fallback_epoch: i64,
) -> (i64, LogSession) {
    let mut error_count = 0usize;
    let mut warning_count = 0usize;
    let mut last_error_line: Option<String> = None;

    for line in &seg.lines {
        let (is_err, is_warn) = classify_log_line(line);
        if is_err {
            error_count += 1;
            last_error_line = Some(line.trim().chars().take(220).collect());
        } else if is_warn {
            warning_count += 1;
        }
    }

    let line_count = seg.lines.len();
    let raw_content = seg.lines.join("\n");
    let content = cap_session_content(&raw_content, SESSION_MAX_CONTENT_BYTES);

    let start_epoch = seg.start_epoch.unwrap_or(fallback_epoch);
    let started_at = seg
        .started_at
        .clone()
        .or_else(|| matched.and_then(|(rec, _)| rec.timestamp.clone()))
        .unwrap_or_else(|| format_epoch_iso_local(start_epoch));
    let ended_at = seg
        .ended_at
        .clone()
        .or_else(|| matched.and_then(|(rec, _)| rec.timestamp.clone()));

    let duration_sec = matched
        .and_then(|(_, res)| res.duration_sec)
        .or_else(|| match (seg.start_epoch, seg.end_epoch) {
            (Some(s), Some(e)) if e >= s => Some((e - s) as f64),
            _ => None,
        });

    let status = if let Some((_, res)) = matched {
        res.status.clone()
    } else if error_count > 0 {
        "error".to_string()
    } else {
        "success".to_string()
    };

    let exit_code = matched.and_then(|(rec, res)| res.exit_code.or(rec.exit_code));
    let error_summary = matched
        .and_then(|(_, res)| res.error.clone())
        .or(last_error_line);

    let file_stem = Path::new(&seg.source_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("log");
    let id = format!("seg-{}-{}-{}-{}", seg.game, file_stem, start_epoch, seg_ordinal);

    let sort_epoch = seg.end_epoch.unwrap_or(start_epoch);
    (
        sort_epoch,
        LogSession {
            id,
            game: seg.game.clone(),
            source_path: seg.source_path.clone(),
            run_record: matched.map(|(rec, _)| rec.clone()),
            started_at,
            ended_at,
            duration_sec,
            status,
            exit_code,
            error_summary,
            error_count,
            warning_count,
            line_count,
            content,
            stale_bot_log_notice: None,
        },
    )
}

fn correlate_and_build_sessions(
    raw_segments: Vec<RawLogSegment>,
    runs: &[RunRecord],
    game_filter: Option<&str>,
    restrict_to_run_idx: Option<usize>,
) -> Vec<LogSession> {
    let windows = compute_run_windows(runs);

    // First pass: assign each raw segment to its best matching (run_idx, result_idx) within ±45s
    let mut seg_matches: Vec<(RawLogSegment, Option<(usize, usize)>)> = raw_segments
        .into_iter()
        .map(|seg| {
            let best = if let (Some(s_start), Some(s_end)) = (seg.start_epoch, seg.end_epoch) {
                windows
                    .iter()
                    .filter(|w| w.game.eq_ignore_ascii_case(&seg.game))
                    .filter(|w| {
                        s_start <= w.end_epoch + SESSION_CORRELATION_MARGIN_SECS
                            && s_end >= w.start_epoch - SESSION_CORRELATION_MARGIN_SECS
                    })
                    .min_by_key(|w| {
                        (s_start - w.start_epoch).abs() + (s_end - w.end_epoch).abs()
                    })
                    .map(|w| (w.run_idx, w.result_idx))
            } else {
                None
            };
            (seg, best)
        })
        .collect();

    // Merge consecutive March7thAssistant segments from the same file that matched the same run window
    let mut merged_matches: Vec<(RawLogSegment, Option<(usize, usize)>)> =
        Vec::with_capacity(seg_matches.len());
    for (seg, matched_key) in seg_matches.drain(..) {
        let should_merge = if seg.game == "StarRail" && matched_key.is_some() {
            merged_matches.last().is_some_and(|(prev_seg, prev_key)| {
                prev_seg.game == "StarRail"
                    && prev_seg.source_path == seg.source_path
                    && *prev_key == matched_key
            })
        } else {
            false
        };
        if should_merge {
            if let Some((prev_seg, _)) = merged_matches.last_mut() {
                prev_seg.merge_from(seg);
            }
        } else {
            merged_matches.push((seg, matched_key));
        }
    }

    let mut matched_run_results: std::collections::HashSet<(usize, usize)> =
        std::collections::HashSet::new();
    let mut built: Vec<(i64, LogSession)> = Vec::new();

    for (idx, (seg, matched_key)) in merged_matches.iter().enumerate() {
        if let Some(target_run) = restrict_to_run_idx {
            if matched_key.map(|(r, _)| r) != Some(target_run) {
                continue;
            }
        }
        if let Some(key) = matched_key {
            matched_run_results.insert(*key);
        }
        let matched = matched_key.and_then(|(ri, res_i)| {
            let rec = runs.get(ri)?;
            let res = rec.results.get(res_i)?;
            Some((rec, res))
        });
        let fallback_epoch = matched_key
            .and_then(|(ri, res_i)| {
                windows
                    .iter()
                    .find(|w| w.run_idx == ri && w.result_idx == res_i)
                    .map(|w| w.start_epoch)
            })
            .unwrap_or(0);
        built.push(build_session_from_segment(seg, idx, matched, fallback_epoch));
    }

    // Emit synthetic sessions for any run_*.json GameRunResult that has no matching bot log lines
    // (e.g., ZZZ exit 103 or missing executable before the bot wrote anything).
    for (run_idx, rec) in runs.iter().enumerate() {
        if let Some(target_run) = restrict_to_run_idx {
            if run_idx != target_run {
                continue;
            }
        }
        let rec_tag = rec
            .log_file
            .as_deref()
            .and_then(|p| Path::new(p).file_stem().and_then(|s| s.to_str()))
            .unwrap_or("run");

        if rec.results.is_empty() {
            let game_matches = game_filter.is_none()
                || game_filter.is_some_and(|g| g.eq_ignore_ascii_case("All"));
            if game_matches && (rec.exit_code.unwrap_or(0) != 0 || restrict_to_run_idx.is_some()) {
                let ts_epoch = rec
                    .timestamp
                    .as_deref()
                    .and_then(parse_iso_local_epoch)
                    .or_else(|| rec.log_file.as_deref().and_then(extract_run_filename_epoch))
                    .unwrap_or(0);
                let started_at = rec
                    .timestamp
                    .clone()
                    .unwrap_or_else(|| format_epoch_iso_local(ts_epoch));
                let status = if rec.exit_code == Some(0) {
                    "success".to_string()
                } else {
                    "error".to_string()
                };
                let notice = format!(
                    "Runner exited with code {} before launching any bot.",
                    rec.exit_code.unwrap_or(-1)
                );
                built.push((
                    ts_epoch,
                    LogSession {
                        id: format!("run-{rec_tag}-all"),
                        game: "All".to_string(),
                        source_path: rec.log_file.clone().unwrap_or_default(),
                        run_record: Some(rec.clone()),
                        started_at: started_at.clone(),
                        ended_at: Some(started_at),
                        duration_sec: Some(0.0),
                        status,
                        exit_code: rec.exit_code,
                        error_summary: Some(notice.clone()),
                        error_count: if rec.exit_code == Some(0) { 0 } else { 1 },
                        warning_count: 0,
                        line_count: 1,
                        content: notice.clone(),
                        stale_bot_log_notice: Some(notice),
                    },
                ));
            }
            continue;
        }

        for (result_idx, res) in rec.results.iter().enumerate() {
            if matched_run_results.contains(&(run_idx, result_idx)) {
                continue;
            }
            if let Some(gf) = game_filter {
                if !gf.eq_ignore_ascii_case("All") && !res.game.eq_ignore_ascii_case(gf) {
                    continue;
                }
            }
            let win = windows
                .iter()
                .find(|w| w.run_idx == run_idx && w.result_idx == result_idx);
            let start_epoch = win.map(|w| w.start_epoch).unwrap_or_else(|| {
                rec.timestamp
                    .as_deref()
                    .and_then(parse_iso_local_epoch)
                    .unwrap_or(0)
            });
            let end_epoch = win.map(|w| w.end_epoch).unwrap_or(start_epoch);
            let started_at = format_epoch_iso_local(start_epoch);
            let ended_at = Some(
                rec.timestamp
                    .clone()
                    .unwrap_or_else(|| format_epoch_iso_local(end_epoch)),
            );

            let bot_name = crate::game_meta::bot_display_name(&res.game);
            let notice = match res.exit_code {
                Some(code) if code != 0 => format!(
                    "{bot_name} exited with code {code} before writing to its log file. Any bot log currently on disk is from an earlier run."
                ),
                _ => format!(
                    "{bot_name} did not write matching log entries during this run window. Any bot log currently on disk may be from an earlier run."
                ),
            };
            let mut summary_lines = vec![format!(
                "[Halcyon] {} ({}) — status: {}, exit code: {}",
                res.display_name.as_deref().unwrap_or(&res.game),
                bot_name,
                res.status,
                res.exit_code
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| "unknown".to_string())
            )];
            if let Some(ref err) = res.error {
                summary_lines.push(format!("[Halcyon] Error: {err}"));
            }
            summary_lines.push(format!("[Halcyon] {notice}"));
            let content = summary_lines.join("\n");
            let is_err = res.status != "success" || res.exit_code.unwrap_or(0) != 0;

            built.push((
                end_epoch,
                LogSession {
                    id: format!("run-{rec_tag}-{}-{result_idx}", res.game),
                    game: res.game.clone(),
                    source_path: rec.log_file.clone().unwrap_or_default(),
                    run_record: Some(rec.clone()),
                    started_at,
                    ended_at,
                    duration_sec: res.duration_sec,
                    status: res.status.clone(),
                    exit_code: res.exit_code.or(rec.exit_code),
                    error_summary: res.error.clone().or_else(|| {
                        if is_err { Some(notice.clone()) } else { None }
                    }),
                    error_count: if is_err { 1 } else { 0 },
                    warning_count: 0,
                    line_count: summary_lines.len(),
                    content,
                    stale_bot_log_notice: Some(notice),
                },
            ));
        }
    }

    // Sort newest-first
    built.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.started_at.cmp(&a.1.started_at))
            .then_with(|| b.1.id.cmp(&a.1.id))
    });
    built.truncate(MAX_LOG_SESSIONS);
    built.into_iter().map(|(_, s)| s).collect()
}

fn collect_recent_bot_log_files(game: &str, max_files: usize) -> Vec<PathBuf> {
    let bots = crate::setup_manager::bots_dir();
    let mut files: Vec<PathBuf> = Vec::new();
    match game {
        "GenshinImpact" => {
            let dir = crate::bot_config::resolve_bettergi_root_dir()
                .unwrap_or_else(|| bots.join("BetterGI").join("BetterGI"))
                .join("log");
            if let Ok(entries) = fs::read_dir(&dir) {
                for e in entries.flatten() {
                    let p = e.path();
                    if p.is_file()
                        && p.extension()
                            .and_then(|s| s.to_str())
                            .is_some_and(|ext| ext.eq_ignore_ascii_case("log"))
                    {
                        files.push(p);
                    }
                }
            }
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        }
        "StarRail" => {
            let root = crate::bot_config::resolve_march7th_root_dir().unwrap_or_else(|| {
                bots.join("March7thAssistant")
                    .join("March7thAssistant_full")
            });
            let mut seen = std::collections::HashSet::new();
            for dir in [root.join("userdata").join("logs"), root.join("logs")] {
                if let Ok(entries) = fs::read_dir(&dir) {
                    for e in entries.flatten() {
                        let p = e.path();
                        if !p.is_file() {
                            continue;
                        }
                        if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                            if is_m7a_daily_log_name(name) && seen.insert(name.to_ascii_lowercase())
                            {
                                files.push(p);
                            }
                        }
                    }
                }
            }
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        }
        "ZenlessZoneZero" => {
            let root = crate::bot_config::resolve_onedragon_root_dir()
                .or_else(find_onedragon_dir)
                .unwrap_or_else(|| {
                    bots.join("OneDragon-Env")
                        .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
                });
            let mut seen = std::collections::HashSet::new();
            for dir in [root.join(".log"), root.join("log")] {
                if let Ok(entries) = fs::read_dir(&dir) {
                    for e in entries.flatten() {
                        let p = e.path();
                        if !p.is_file() {
                            continue;
                        }
                        let name = p
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        if (name.starts_with("log.txt")
                            || name.ends_with(".log")
                            || name.ends_with(".txt"))
                            && seen.insert(p.to_string_lossy().to_ascii_lowercase())
                        {
                            files.push(p);
                        }
                    }
                }
            }
            files.sort_by(|a, b| {
                let ma = crate::api_common::file_modified_unix_secs(a).unwrap_or(0);
                let mb = crate::api_common::file_modified_unix_secs(b).unwrap_or(0);
                mb.cmp(&ma).then_with(|| b.file_name().cmp(&a.file_name()))
            });
        }
        "Endfield" => {
            let base = crate::bot_config::resolve_maaend_root_opt()
                .unwrap_or_else(|| bots.join("MaaEnd"));
            for dir in [base.join("debug"), base.join("logs")] {
                if let Ok(entries) = fs::read_dir(&dir) {
                    for e in entries.flatten() {
                        let p = e.path();
                        let name = p
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        if p.is_file()
                            && name.ends_with(".log")
                            && !name.starts_with("recognition-")
                        {
                            files.push(p);
                        }
                    }
                }
            }
            files.sort_by(|a, b| {
                let ma = crate::api_common::file_modified_unix_secs(a).unwrap_or(0);
                let mb = crate::api_common::file_modified_unix_secs(b).unwrap_or(0);
                mb.cmp(&ma).then_with(|| b.file_name().cmp(&a.file_name()))
            });
        }
        "Arknights" => {
            let base =
                crate::bot_config::resolve_maa_root_opt().unwrap_or_else(|| bots.join("MAA"));
            for cand in [
                base.join("debug").join("gui.log"),
                base.join("debug").join("asst.log"),
            ] {
                if cand.is_file() {
                    files.push(cand);
                }
            }
        }
        "Nikke" => {
            let dir = crate::bot_config::resolve_nkas_root_opt()
                .or_else(find_nkas_root)
                .map(|r| r.join("log"))
                .unwrap_or_else(|| bots.join("NKAS").join("log"));
            if let Ok(entries) = fs::read_dir(&dir) {
                for e in entries.flatten() {
                    let p = e.path();
                    let name = p
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if p.is_file()
                        && (name.ends_with(".txt") || name.ends_with(".log"))
                        && !name.ends_with("_installer.txt")
                        && !name.ends_with("_webui.txt")
                    {
                        files.push(p);
                    }
                }
            }
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        }
        "FateGrandOrder" => {
            let base = crate::bot_config::resolve_maafgo_root_opt()
                .unwrap_or_else(|| bots.join("MaaFgo"));
            for dir in [base.join("debug"), base.join("logs")] {
                if let Ok(entries) = fs::read_dir(&dir) {
                    for e in entries.flatten() {
                        let p = e.path();
                        let name = p
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        if p.is_file()
                            && name.ends_with(".log")
                            && !name.starts_with("recognition-")
                        {
                            files.push(p);
                        }
                    }
                }
            }
            files.sort_by(|a, b| {
                let ma = crate::api_common::file_modified_unix_secs(a).unwrap_or(0);
                let mb = crate::api_common::file_modified_unix_secs(b).unwrap_or(0);
                mb.cmp(&ma).then_with(|| b.file_name().cmp(&a.file_name()))
            });
        }
        _ => {}
    }
    files.truncate(max_files);
    files
}

fn file_fallback_date(path: &Path) -> Option<(i64, i64, i64)> {
    extract_date_from_filename(path).or_else(|| {
        let secs = crate::api_common::file_modified_unix_secs(path)?;
        let (y, m, d) = civil_from_days(secs.div_euclid(86_400));
        Some((y, m as i64, d as i64))
    })
}

pub fn get_log_sessions_sync(
    game: Option<&str>,
    run_file: Option<&str>,
) -> Result<Vec<LogSession>, String> {
    let logs_root = crate::setup_manager::logs_dir();
    let game_clean = game
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("All"));

    let mut runs: Vec<RunRecord> = Vec::new();
    let mut restrict_to_run_idx: Option<usize> = None;

    if let Some(rf) = run_file.map(str::trim).filter(|s| !s.is_empty()) {
        let candidate = if Path::new(rf).is_absolute() {
            PathBuf::from(rf)
        } else {
            logs_root.join(rf)
        };
        let target = crate::security::canonical_child_of(&logs_root, &candidate)?;
        let rec = parse_run_file(&target)
            .ok_or_else(|| format!("Could not parse run record at {}", target.display()))?;
        runs.push(rec);
        restrict_to_run_idx = Some(0);
    } else {
        let mut run_files: Vec<PathBuf> = fs::read_dir(&logs_root)
            .ok()
            .into_iter()
            .flatten()
            .filter_map(|entry| {
                let p = entry.ok()?.path();
                let name = p.file_name()?.to_str()?;
                if name.starts_with("run_") && name.ends_with(".json") {
                    Some(p)
                } else {
                    None
                }
            })
            .collect();
        run_files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        for p in run_files.into_iter().take(MAX_RUN_RECORDS_FOR_SESSIONS) {
            if let Some(rec) = parse_run_file(&p) {
                runs.push(rec);
            }
        }
    }

    let target_games: Vec<String> = if let Some(g) = game_clean {
        vec![g.to_string()]
    } else if let Some(rec) = restrict_to_run_idx.and_then(|i| runs.get(i)) {
        let mut set = Vec::new();
        for res in &rec.results {
            if !set.iter().any(|existing: &String| existing.eq_ignore_ascii_case(&res.game)) {
                set.push(res.game.clone());
            }
        }
        if set.is_empty() {
            AUTOMATED_LOG_GAMES.iter().map(|s| (*s).to_string()).collect()
        } else {
            set
        }
    } else {
        AUTOMATED_LOG_GAMES.iter().map(|s| (*s).to_string()).collect()
    };

    let mut raw_segments: Vec<RawLogSegment> = Vec::new();
    for g in &target_games {
        for log_path in collect_recent_bot_log_files(g, MAX_BOT_LOG_FILES_PER_GAME) {
            let Ok(text) = read_log_file_bounded(&log_path, LOG_MAX_READ_BYTES) else {
                continue;
            };
            if text.trim().is_empty() {
                continue;
            }
            let fallback_date = file_fallback_date(&log_path);
            let source_str = log_path.to_string_lossy().to_string();
            let mut segs = segment_bot_log_text(g, &source_str, &text, fallback_date);
            raw_segments.append(&mut segs);
        }
    }

    Ok(correlate_and_build_sessions(
        raw_segments,
        &runs,
        game_clean,
        restrict_to_run_idx,
    ))
}

pub fn export_log_text_to_file_sync(
    default_filename: &str,
    content: &str,
) -> Result<Option<String>, String> {
    let chosen = crate::setup_manager::pick_save_file_with_filter(
        default_filename,
        "Log files (*.log)",
        "*.log",
        "log",
    )?;
    let Some(dest) = chosen else {
        return Ok(None);
    };
    crate::http_client::atomic_write(Path::new(&dest), content.as_bytes())
        .map_err(|e| format!("Failed to write log file to {dest}: {e}"))?;
    Ok(Some(dest))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScreenshotEntry {
    pub path: String,
    pub filename: String,
    pub game: String,
    pub timestamp_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BotUpdateInfo {
    pub id: String,
    pub game_name: String,
    pub bot_name: String,
    pub repo: String,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_url: String,
    pub published_at: Option<String>,
    pub notes: Option<String>,
    pub notes_en: Option<String>,
    pub error: Option<String>,
}

pub fn open_automation_folder_sync() -> Result<(), String> {
    let root = crate::setup_manager::automation_root_dir();
    if !root.exists() {
        return Err(format!("Folder not found: {}", root.display()));
    }
    Command::new("explorer.exe")
        .arg(&root)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;
    Ok(())
}

fn find_seven_zip() -> Option<String> {
    let dynamic_m7a = crate::setup_manager::bots_dir()
        .join("March7thAssistant")
        .join("March7thAssistant_full")
        .join("assets")
        .join("binary")
        .join("7za.exe");
    if dynamic_m7a.exists() {
        return Some(dynamic_m7a.to_string_lossy().to_string());
    }
    let legacy_m7a = Path::new(crate::setup_manager::LEGACY_WORKSPACE_ROOT)
        .join("bots")
        .join("March7thAssistant")
        .join("March7thAssistant_full")
        .join("assets")
        .join("binary")
        .join("7za.exe");
    let candidates = [
        PathBuf::from(r"C:\Program Files\7-Zip\7z.exe"),
        PathBuf::from(r"C:\Program Files (x86)\7-Zip\7z.exe"),
        legacy_m7a,
    ];
    for c in candidates {
        if c.exists() {
            return Some(c.to_string_lossy().to_string());
        }
    }
    None
}

fn find_windows_tar() -> Option<String> {
    let sys_tar = r"C:\Windows\System32\tar.exe";
    if Path::new(sys_tar).exists() {
        return Some(sys_tar.to_string());
    }
    if hidden_cmd("tar.exe")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some("tar.exe".to_string());
    }
    None
}

enum ArchiveExtractor {
    SevenZip(String),
    WindowsTar(String),
}

fn find_archive_extractor() -> Option<ArchiveExtractor> {
    if let Some(sz) = find_seven_zip() {
        return Some(ArchiveExtractor::SevenZip(sz));
    }
    if let Some(tar) = find_windows_tar() {
        return Some(ArchiveExtractor::WindowsTar(tar));
    }
    None
}

fn find_bettergi_exe_in(bots: &Path) -> Option<PathBuf> {
    let candidates = [
        bots.join("BetterGI").join("BetterGI").join("BetterGI.exe"),
        bots.join("BetterGI").join("BetterGI.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

fn find_bettergi_exe() -> Option<PathBuf> {
    find_bettergi_exe_in(&crate::setup_manager::bots_dir())
}

fn find_march7th_exe_in(bots: &Path) -> Option<PathBuf> {
    let candidates = [
        bots.join("run_hsr_dailies.cmd"),
        bots.join("March7thAssistant")
            .join("March7thAssistant_full")
            .join("March7th Assistant.exe"),
        bots.join("March7thAssistant")
            .join("March7thAssistant_full")
            .join("m7a.exe"),
        bots.join("March7thAssistant")
            .join("March7th Assistant.exe"),
        bots.join("March7thAssistant").join("m7a.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

fn find_march7th_exe() -> Option<PathBuf> {
    find_march7th_exe_in(&crate::setup_manager::bots_dir())
}

fn find_onedragon_exe_in(bots: &Path) -> Option<PathBuf> {
    let wrapper = bots.join("run_zzz_onedragon.cmd");
    if wrapper.is_file() {
        return Some(wrapper);
    }
    if let Some(od_dir) = find_onedragon_dir_in(bots) {
        for exe in ["OneDragon-RuntimeLauncher.exe", "OneDragon-Launcher.exe"] {
            let cand = od_dir.join(exe);
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

fn find_onedragon_exe() -> Option<PathBuf> {
    find_onedragon_exe_in(&crate::setup_manager::bots_dir())
}

fn find_maa_exe_in(bots: &Path) -> Option<PathBuf> {
    let candidates = [
        bots.join("run_arknights_dailies.cmd"),
        bots.join("MAA").join("MAA.exe"),
        bots.join("MAA").join("MAA").join("MAA.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

fn find_maa_exe() -> Option<PathBuf> {
    find_maa_exe_in(&crate::setup_manager::bots_dir())
}

fn find_fallback_bot_exe(game_id: &str) -> Option<PathBuf> {
    match game_id {
        "GenshinImpact" => find_bettergi_exe(),
        "StarRail" => find_march7th_exe(),
        "ZenlessZoneZero" => find_onedragon_exe(),
        "Endfield" => find_maaend_exe(),
        "Arknights" => find_maa_exe(),
        "Nikke" => find_nkas_exe(),
        "FateGrandOrder" => find_maafgo_exe(),
        _ => None,
    }
}

fn find_maaend_exe() -> Option<PathBuf> {
    let bots = crate::setup_manager::bots_dir();
    let candidates = [
        bots.join("run_endfield_dailies.cmd"),
        bots.join("MaaEnd").join("MaaEnd.exe"),
        bots.join("MaaEnd").join("MFAAvalonia.exe"),
        bots.join("MaaEnd").join("MaaPiCli.exe"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn find_maafgo_exe() -> Option<PathBuf> {
    let bots = crate::setup_manager::bots_dir();
    let candidates = [
        bots.join("run_fgo_dailies.cmd"),
        bots.join("MaaFgo").join("MaaFgo.exe"),
        bots.join("MaaFgo").join("mxu.exe"),
        bots.join("MaaFgo").join("MFAAvalonia.exe"),
        bots.join("MaaFgo").join("MaaPiCli.exe"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn find_nkas_root() -> Option<PathBuf> {
    let base = crate::setup_manager::bots_dir().join("NKAS");
    if !base.exists() {
        return None;
    }
    // Check if extracted directly or inside a single top-level NKAS_* folder
    for marker in ["nkas.exe", "gui.py", "nkas.py", "NKAS.exe", "launcher.bat", "nkas.bat"] {
        if base.join(marker).exists() {
            return Some(base);
        }
    }
    if let Ok(entries) = fs::read_dir(&base) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                for marker in ["nkas.exe", "gui.py", "nkas.py", "NKAS.exe", "launcher.bat", "nkas.bat"] {
                    if p.join(marker).exists() {
                        return Some(p);
                    }
                }
            }
        }
    }
    Some(base)
}

fn find_nkas_exe() -> Option<PathBuf> {
    let root = find_nkas_root()?;
    let candidates = [
        crate::setup_manager::bots_dir().join("run_nikke_dailies.cmd"),
        root.join("nkas.exe"),
        root.join("NKAS.exe"),
        root.join("nkas-win-x64.exe"),
        root.join("launcher.bat"),
        root.join("nkas.bat"),
        root.join("gui.py"),
        root.join("nkas.py"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn find_onedragon_dir_in(bots: &Path) -> Option<PathBuf> {
    let root = bots.join("OneDragon-Env");
    if let Ok(entries) = fs::read_dir(&root) {
        let mut subdirs: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .collect();
        subdirs.sort();
        let mut non_git_candidate: Option<PathBuf> = None;
        for p in subdirs {
            if p.join(".git").exists() {
                return Some(p);
            }
            if non_git_candidate.is_none()
                && (p.join("OneDragon-Launcher.exe").exists()
                    || p.join("OneDragon-RuntimeLauncher.exe").exists())
            {
                non_git_candidate = Some(p);
            }
        }
        if non_git_candidate.is_some() {
            return non_git_candidate;
        }
    }
    for candidate in [
        root.join("ZenlessZoneZero-OneDragon"),
        root.join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment"),
        bots.join("OneDragon"),
    ] {
        if candidate.exists() {
            return Some(candidate);
        }
    }
    if root.join("OneDragon-RuntimeLauncher.exe").exists()
        || root.join("OneDragon-Launcher.exe").exists()
    {
        return Some(root);
    }
    None
}

fn find_onedragon_dir() -> Option<PathBuf> {
    find_onedragon_dir_in(&crate::setup_manager::bots_dir())
}

fn fetch_release_json_via_expanded_assets(repo: &str) -> Option<serde_json::Value> {
    let tag = resolve_stable_latest_tag_via_redirect(repo)?;
    let url = format!("https://github.com/{repo}/releases/expanded_assets/{tag}");
    let resp = crate::http_client::get(&url, &[("User-Agent", "Halcyon-App")], 15).ok()?;
    if !(200..300).contains(&resp.status) {
        return None;
    }

    let html = resp.text_lossy();
    let prefix = format!("/{repo}/releases/download/");
    let prefix_lower = prefix.to_ascii_lowercase();
    let html_lower = html.to_ascii_lowercase();

    let mut assets: Vec<serde_json::Value> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut pos = 0;

    while let Some(rel_idx) = html_lower[pos..].find(&prefix_lower) {
        let start = pos + rel_idx;
        let rest = &html[start..];
        let Some(end_q) = rest.find(['"', '\'', '>', ' ']) else {
            break;
        };
        let href = &rest[..end_q];
        pos = start + end_q;

        if let Some(raw_name) = href.rsplit('/').next() {
            let decoded_name = raw_name
                .split(['?', '#'])
                .next()
                .unwrap_or(raw_name)
                .replace("%2B", "+")
                .replace("%20", " ");
            if !decoded_name.is_empty() && seen.insert(decoded_name.clone()) {
                assets.push(serde_json::json!({
                    "name": decoded_name,
                    "browser_download_url": format!("https://github.com{href}"),
                }));
            }
        }
    }

    if assets.is_empty() {
        return None;
    }

    Some(serde_json::json!({
        "tag_name": tag,
        "assets": assets,
    }))
}

fn fetch_latest_release_json(repo: &str) -> Result<serde_json::Value, String> {
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = crate::http_client::get(
        &url,
        &[
            ("User-Agent", "Halcyon-App"),
            ("Accept", "application/vnd.github+json"),
        ],
        15,
    );

    let last_err = match resp {
        Ok(r) if (200..300).contains(&r.status) => {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&r.body) {
                return Ok(val);
            }
            "Invalid GitHub release response.".to_string()
        }
        Ok(r) => friendly_github_error(&format!("HTTP {}", r.status)),
        Err(e) => friendly_github_error(&e),
    };

    // Zero-rate-limit fallback when api.github.com returns 403/429
    if let Some(fallback) = fetch_release_json_via_expanded_assets(repo) {
        return Ok(fallback);
    }

    Err(if last_err.is_empty() {
        "Could not fetch latest release from GitHub — try again shortly.".to_string()
    } else {
        last_err
    })
}

const PHASE_RESOLVE_START: u8 = 2;
const PHASE_DOWNLOAD_START: u8 = 6;
const PHASE_DOWNLOAD_END: u8 = 62;
const PHASE_EXTRACT_START: u8 = 62;
const PHASE_EXTRACT_TAR_START: u8 = 64;
const PHASE_EXTRACT_END: u8 = 88;
const PHASE_INSTALL_START: u8 = 88;
const PHASE_INSTALL_END: u8 = 98;
const PHASE_DONE: u8 = 100;

static PROGRESS_WATERMARKS: OnceLock<Mutex<HashMap<String, u8>>> = OnceLock::new();

fn progress_watermarks() -> &'static Mutex<HashMap<String, u8>> {
    PROGRESS_WATERMARKS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn reset_progress_watermark(key: &str) {
    let mut map = match progress_watermarks().lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    map.remove(key);
}

struct ProgressRunGuard {
    key: String,
}

impl ProgressRunGuard {
    fn new(key: impl Into<String>) -> Self {
        let key = key.into();
        reset_progress_watermark(&key);
        Self { key }
    }
}

impl Drop for ProgressRunGuard {
    fn drop(&mut self) {
        reset_progress_watermark(&self.key);
    }
}

pub fn scale_phase_ratio(done: u64, total: u64, start: u8, end: u8) -> u8 {
    if total == 0 || end <= start {
        return start.min(100);
    }
    let span = end - start;
    let clamped = done.min(total);
    let offset = if total <= u64::from(u8::MAX) {
        // clamped <= total <= 255 and span <= 255, so product <= 65_025 <= u16::MAX
        // and quotient <= span <= 255; avoids 128-bit division for small totals and CBMC.
        ((clamped as u16 * u16::from(span)) / (total as u16)) as u8
    } else {
        let span128 = u128::from(span);
        ((u128::from(clamped) * span128) / u128::from(total)).min(span128) as u8
    };
    start.saturating_add(offset.min(span)).min(end).min(100)
}

fn scale_phase_percent(pct: u8, start: u8, end: u8) -> u8 {
    scale_phase_ratio(u64::from(pct.min(100)), 100, start, end)
}

fn normalize_monotonic_progress(key: &str, stage: &str, percent: Option<u8>) -> Option<u8> {
    let mut map = match progress_watermarks().lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };

    if stage == "cancelled" || stage == "error" {
        map.remove(key);
        return percent.map(|p| p.min(100));
    }

    if stage == "done" {
        let prev = map.remove(key).unwrap_or(0);
        return Some(percent.map_or(PHASE_DONE, |p| p.min(100).max(prev)));
    }

    let prev = map.get(key).copied();
    match percent {
        Some(p) => {
            let clamped = p.min(100);
            let mono = prev.map_or(clamped, |last| clamped.max(last));
            map.insert(key.to_string(), mono);
            Some(mono)
        }
        None => prev,
    }
}

fn emit_progress(
    events: Option<&EventSink>,
    key: &str,
    title: &str,
    stage: &str,
    message: impl Into<String>,
    percent: Option<u8>,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    speed_bps: u64,
) {
    let monotonic_percent = normalize_monotonic_progress(key, stage, percent);
    if let Some(sink) = events {
        sink.emit_activity_progress(ActivityProgressEvent {
            key: key.to_string(),
            title: title.to_string(),
            stage: stage.to_string(),
            message: message.into(),
            percent: monotonic_percent,
            downloaded_bytes,
            total_bytes,
            speed_bps,
        });
    }
}

fn should_skip_rel(rel_lower: &str, skip_rel_prefixes: &[&str]) -> bool {
    skip_rel_prefixes.iter().any(|p| {
        let pl = p.to_lowercase();
        rel_lower == pl || rel_lower.starts_with(&format!("{pl}/"))
    })
}

fn is_parent_of_skip(rel_lower: &str, skip_rel_prefixes: &[&str]) -> bool {
    skip_rel_prefixes.iter().any(|p| {
        let pl = p.to_lowercase();
        pl.starts_with(&format!("{rel_lower}/"))
    })
}

fn is_dir_empty(dir: &Path) -> bool {
    if !dir.exists() {
        return true;
    }
    match fs::read_dir(dir) {
        Ok(mut it) => it.next().is_none(),
        Err(_) => false,
    }
}

fn count_move_units(src: &Path, skip_rel_prefixes: &[&str], root: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(src) else {
        return 0;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase();
        if should_skip_rel(&rel, skip_rel_prefixes) {
            continue;
        }
        if path.is_dir() && is_parent_of_skip(&rel, skip_rel_prefixes) {
            total += count_move_units(&path, skip_rel_prefixes, root);
        } else {
            total += 1;
        }
    }
    total
}

fn copy_dir_overlay_fallback(
    src: &Path,
    dst: &Path,
    skip_rel_prefixes: &[&str],
    root: &Path,
) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?;
    for entry in fs::read_dir(src).map_err(|e| format!("Failed to read {}: {e}", src.display()))? {
        let entry = entry.map_err(|e| format!("Failed to read entry: {e}"))?;
        let path = entry.path();
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase();
        if should_skip_rel(&rel, skip_rel_prefixes) {
            continue;
        }
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_overlay_fallback(&path, &target, skip_rel_prefixes, root)?;
        } else {
            copy_file_over(&path, &target)?;
        }
    }
    Ok(())
}

/// Windows refuses to rename or copy onto a read-only file, and bots ship some. Clearing
/// the attribute on the file being replaced is what the old delete-first code relied on
/// the delete to do; a failure here surfaces through the rename/copy that follows.
fn make_target_writable(target: &Path) {
    if let Ok(meta) = fs::symlink_metadata(target) {
        let mut perms = meta.permissions();
        if meta.is_file() && perms.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            perms.set_readonly(false);
            let _ = fs::set_permissions(target, perms);
        }
    }
}

/// Copy `src` over `dst`, reporting a locked target or full disk instead of skipping it.
fn copy_file_over(src: &Path, dst: &Path) -> Result<(), String> {
    make_target_writable(dst);
    fs::copy(src, dst)
        .map(|_| ())
        .map_err(|e| format!("Failed to install {}: {e}", dst.display()))
}

/// Move one staged file onto `target`. `fs::rename` replaces an existing file in one step,
/// so the old file is never deleted up front: if both the rename and the copy fallback
/// fail (locked file, full disk), the installed file is left intact and the error returned.
fn replace_file_from_staging(path: &Path, target: &Path) -> Result<(), String> {
    if target.is_dir() {
        fs::remove_dir_all(target)
            .map_err(|e| format!("Failed to replace folder {}: {e}", target.display()))?;
    }
    make_target_writable(target);
    if fs::rename(path, target).is_ok() {
        return Ok(());
    }
    copy_file_over(path, target)
}

fn move_dir_overlay_progress<F>(
    src: &Path,
    dst: &Path,
    skip_rel_prefixes: &[&str],
    root: &Path,
    moved: &mut u64,
    total: u64,
    last_emit: &mut Instant,
    on_move: &mut F,
) -> Result<(), String>
where
    F: FnMut(u64, u64),
{
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?;
    for entry in fs::read_dir(src).map_err(|e| format!("Failed to read {}: {e}", src.display()))? {
        let entry = entry.map_err(|e| format!("Failed to read entry: {e}"))?;
        let path = entry.path();
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let rel_lower = rel.to_lowercase();
        if should_skip_rel(&rel_lower, skip_rel_prefixes) {
            continue;
        }
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            if is_parent_of_skip(&rel_lower, skip_rel_prefixes) {
                move_dir_overlay_progress(
                    &path,
                    &target,
                    skip_rel_prefixes,
                    root,
                    moved,
                    total,
                    last_emit,
                    on_move,
                )?;
            } else {
                if target.exists() {
                    if target.is_dir() {
                        let _ = fs::remove_dir_all(&target);
                    } else {
                        let _ = fs::remove_file(&target);
                    }
                }
                if fs::rename(&path, &target).is_err() {
                    copy_dir_overlay_fallback(&path, &target, skip_rel_prefixes, root)?;
                }
                *moved += 1;
                if *moved >= total || last_emit.elapsed() >= Duration::from_millis(160) {
                    *last_emit = Instant::now();
                    on_move(*moved, total);
                }
            }
        } else {
            replace_file_from_staging(&path, &target)?;
            *moved += 1;
            if *moved >= total || last_emit.elapsed() >= Duration::from_millis(160) {
                *last_emit = Instant::now();
                on_move(*moved, total);
            }
        }
    }
    Ok(())
}

fn parse_seven_zip_percent(chunk: &str) -> Option<u8> {
    let bytes = chunk.as_bytes();
    let mut best: Option<u8> = None;
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'%' && idx > 0 {
            let mut start = idx;
            while start > 0 && bytes[start - 1].is_ascii_digit() {
                start -= 1;
            }
            if start < idx {
                if let Ok(num) = chunk[start..idx].parse::<u16>() {
                    if num <= 100 {
                        best = Some(num as u8);
                    }
                }
            }
        }
    }
    best
}

fn extract_archive_with_progress(
    extractor: &ArchiveExtractor,
    archive_path: &Path,
    stage_dir: &Path,
    asset_name: &str,
    events: Option<&EventSink>,
    activity_key: &str,
    bot_name: &str,
    control: Option<&crate::http_client::DownloadControl>,
) -> Result<(), String> {
    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }
    match extractor {
        ArchiveExtractor::SevenZip(seven_zip) => {
            let mut child = hidden_cmd(seven_zip)
                .args([
                    "x",
                    "-y",
                    "-mmt=on",
                    "-bsp1",
                    &format!("-o{}", stage_dir.to_string_lossy()),
                    &archive_path.to_string_lossy(),
                ])
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|e| format!("Failed to extract {asset_name}: {e}"))?;

            let stdout = child.stdout.take();
            let mut cancelled = false;
            let status_res = std::thread::scope(|scope| {
                if let Some(mut out_pipe) = stdout {
                    scope.spawn(move || {
                        let mut buf = [0u8; 512];
                        let mut last_pct: Option<u8> = None;
                        let mut last_emit = Instant::now() - Duration::from_secs(1);
                        while let Ok(n) = out_pipe.read(&mut buf) {
                            if n == 0 {
                                break;
                            }
                            if control.is_some_and(|c| c.is_cancelled()) {
                                break;
                            }
                            let text = String::from_utf8_lossy(&buf[..n]);
                            if let Some(pct) = parse_seven_zip_percent(&text) {
                                let scaled_pct = scale_phase_percent(
                                    pct,
                                    PHASE_EXTRACT_START,
                                    PHASE_EXTRACT_END,
                                );
                                if last_pct != Some(scaled_pct)
                                    && (pct == 100
                                        || last_emit.elapsed() >= Duration::from_millis(180))
                                {
                                    last_pct = Some(scaled_pct);
                                    last_emit = Instant::now();
                                    emit_progress(
                                        events,
                                        activity_key,
                                        bot_name,
                                        "extracting",
                                        format!("Extracting {asset_name}…"),
                                        Some(scaled_pct),
                                        0,
                                        None,
                                        0,
                                    );
                                }
                            }
                        }
                    });
                }

                loop {
                    if control.is_some_and(|c| c.is_cancelled()) {
                        cancelled = true;
                        let _ = child.kill();
                        let _ = child.wait();
                        return Ok(None);
                    }
                    match child.try_wait() {
                        Ok(Some(st)) => return Ok(Some(st)),
                        Ok(None) => std::thread::sleep(Duration::from_millis(60)),
                        Err(e) => {
                            let _ = child.kill();
                            let _ = child.wait();
                            return Err(format!("Failed waiting for 7-Zip on {asset_name}: {e}"));
                        }
                    }
                }
            });

            if cancelled {
                return Err(crate::http_client::DOWNLOAD_CANCELLED.to_string());
            }
            let status = status_res?
                .ok_or_else(|| crate::http_client::DOWNLOAD_CANCELLED.to_string())?;
            if !status.success() {
                return Err(format!("Failed to extract {asset_name}."));
            }
            emit_progress(
                events,
                activity_key,
                bot_name,
                "extracting",
                format!("Extracted {asset_name}"),
                Some(PHASE_EXTRACT_END),
                0,
                None,
                0,
            );
            Ok(())
        }
        ArchiveExtractor::WindowsTar(tar_exe) => {
            fs::create_dir_all(stage_dir)
                .map_err(|e| format!("Failed to create staging folder: {e}"))?;
            let mut tar_pct = PHASE_EXTRACT_TAR_START;
            let mut last_tar_tick = Instant::now();
            emit_progress(
                events,
                activity_key,
                bot_name,
                "extracting",
                format!("Extracting {asset_name}…"),
                Some(tar_pct),
                0,
                None,
                0,
            );
            let mut child = hidden_cmd(tar_exe)
                .args([
                    "-xf",
                    &archive_path.to_string_lossy(),
                    "-C",
                    &stage_dir.to_string_lossy(),
                ])
                .stdout(Stdio::null())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| format!("Failed to extract {asset_name} with Windows tar: {e}"))?;

            let stderr_reader = child.stderr.take().map(|mut pipe| {
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let _ = pipe.read_to_end(&mut buf);
                    buf
                })
            });
            let status = loop {
                if control.is_some_and(|c| c.is_cancelled()) {
                    let _ = child.kill();
                    let _ = child.wait();
                    if let Some(handle) = stderr_reader {
                        let _ = handle.join();
                    }
                    return Err(crate::http_client::DOWNLOAD_CANCELLED.to_string());
                }
                match child.try_wait() {
                    Ok(Some(st)) => break st,
                    Ok(None) => {
                        if tar_pct < PHASE_EXTRACT_END - 2
                            && last_tar_tick.elapsed() >= Duration::from_millis(1200)
                        {
                            tar_pct = (tar_pct + 2).min(PHASE_EXTRACT_END - 2);
                            last_tar_tick = Instant::now();
                            emit_progress(
                                events,
                                activity_key,
                                bot_name,
                                "extracting",
                                format!("Extracting {asset_name}…"),
                                Some(tar_pct),
                                0,
                                None,
                                0,
                            );
                        }
                        std::thread::sleep(Duration::from_millis(60));
                    }
                    Err(e) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        if let Some(handle) = stderr_reader {
                            let _ = handle.join();
                        }
                        return Err(format!("Failed waiting for Windows tar on {asset_name}: {e}"));
                    }
                }
            };
            let err_buf = stderr_reader
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            if !status.success() {
                let err = String::from_utf8_lossy(&err_buf).trim().to_string();
                return Err(if err.is_empty() {
                    format!("Failed to extract {asset_name} with Windows tar.")
                } else {
                    format!("Failed to extract {asset_name} with Windows tar: {err}")
                });
            }
            emit_progress(
                events,
                activity_key,
                bot_name,
                "extracting",
                format!("Extracted {asset_name}"),
                Some(PHASE_EXTRACT_END),
                0,
                None,
                0,
            );
            Ok(())
        }
    }
}

fn apply_mirror_url(url: &str, mirror: Option<&str>) -> String {
    let Some(m) = mirror.map(|s| s.trim()).filter(|s| !s.is_empty() && *s != "github") else {
        return url.to_string();
    };
    if m == "ghproxy" {
        return format!("https://gh-proxy.com/{url}");
    }
    let prefix = m.trim_end_matches('/');
    format!("{prefix}/{url}")
}

fn update_from_7z_release(
    activity_key: &str,
    bot_name: &str,
    repo: &str,
    target_dir: &Path,
    process_name: &str,
    asset_matcher: impl Fn(&str) -> bool,
    skip_rel_prefixes: &[&str],
    mirror: Option<&str>,
    events: Option<&EventSink>,
    control: Option<&crate::http_client::DownloadControl>,
) -> Result<String, String> {
    update_from_7z_release_ranked(
        activity_key,
        bot_name,
        repo,
        target_dir,
        process_name,
        |name| if asset_matcher(name) { Some(0) } else { None },
        skip_rel_prefixes,
        mirror,
        events,
        control,
    )
}

const HALCYON_VERSION_MARKER: &str = ".halcyon_version";

fn write_halcyon_version_marker(dir: &Path, tag: &str) {
    let trimmed = tag.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("latest") {
        return;
    }
    let _ = fs::write(dir.join(HALCYON_VERSION_MARKER), trimmed);
}

fn read_halcyon_version_marker(dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(dir.join(HALCYON_VERSION_MARKER)).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn parse_version_numbers(ver: &str) -> Vec<u64> {
    let clean = ver.trim().trim_start_matches(['v', 'V']);
    clean
        .split(['.', '-', '_', '+'])
        .map_while(|part| {
            let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
            if digits.is_empty() {
                None
            } else {
                digits.parse::<u64>().ok()
            }
        })
        .collect()
}

fn pick_newer_version(a: Option<String>, b: Option<String>) -> Option<String> {
    match (a, b) {
        (Some(va), Some(vb)) => {
            let pa = parse_version_numbers(&va);
            let pb = parse_version_numbers(&vb);
            if pb > pa {
                Some(vb)
            } else {
                Some(va)
            }
        }
        (Some(va), None) => Some(va),
        (None, Some(vb)) => Some(vb),
        (None, None) => None,
    }
}

fn rank_onedragon_release_asset(name: &str) -> Option<u8> {
    let lower = name.to_ascii_lowercase();
    if !lower.ends_with(".zip") {
        return None;
    }
    // Prefer the official complete Integrated Launcher package (`WithRuntime-Full.zip`,
    // which includes runtime, code, and recognition models) over the streamlined package
    // (`WithRuntime.zip`, which omits models) and legacy/launcher-only archives.
    if lower.ends_with("withruntime-full.zip") {
        Some(0)
    } else if lower.contains("withruntime") && lower.contains("full") {
        Some(1)
    } else if lower.ends_with("withruntime.zip") {
        Some(2)
    } else if lower.ends_with("full.zip") {
        Some(3)
    } else if lower.contains("runtimelauncher") {
        None
    } else {
        Some(4)
    }
}

fn update_from_7z_release_ranked(
    activity_key: &str,
    bot_name: &str,
    repo: &str,
    target_dir: &Path,
    process_name: &str,
    asset_ranker: impl Fn(&str) -> Option<u8>,
    skip_rel_prefixes: &[&str],
    mirror: Option<&str>,
    events: Option<&EventSink>,
    control: Option<&crate::http_client::DownloadControl>,
) -> Result<String, String> {
    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }
    let extractor = find_archive_extractor().ok_or_else(|| {
        "No archive extractor found (neither 7-Zip nor Windows tar.exe is available).".to_string()
    })?;

    emit_progress(
        events,
        activity_key,
        bot_name,
        "checking",
        format!("Fetching latest {bot_name} release from GitHub…"),
        Some(PHASE_RESOLVE_START),
        0,
        None,
        0,
    );

    let rel = fetch_latest_release_json(repo)?;
    let tag = rel
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("latest")
        .to_string();

    let assets = rel
        .get("assets")
        .and_then(|v| v.as_array())
        .ok_or_else(|| format!("No downloadable release assets found for {bot_name}."))?;

    let asset = assets
        .iter()
        .filter_map(|a| {
            let name = a.get("name").and_then(|n| n.as_str())?;
            let rank = asset_ranker(name)?;
            Some((rank, a))
        })
        .min_by_key(|(rank, _)| *rank)
        .map(|(_, a)| a)
        .ok_or_else(|| format!("No compatible archive found in {bot_name} {tag} release."))?;

    let asset_name = asset
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("update.7z");
    let asset_size_hint = asset
        .get("size")
        .and_then(|v| v.as_u64())
        .filter(|&n| n > 0);
    let raw_download_url = asset
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| format!("Missing download URL for {asset_name}."))?;
    let download_url = apply_mirror_url(raw_download_url, mirror);

    let bot_slug: String = bot_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
        .collect();
    let stage_prefix = format!("halcyon_stage_{bot_slug}");
    let tmp_guard = target_dir
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .and_then(|parent| TempPathGuard::new_dir_in(parent, &stage_prefix).ok())
        .map(Ok)
        .unwrap_or_else(|| TempPathGuard::new_dir(&stage_prefix))?;
    let archive_path = tmp_guard.path().join(asset_name);
    let stage_dir = tmp_guard.path().join("stage");

    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }

    emit_progress(
        events,
        activity_key,
        bot_name,
        "downloading",
        format!("Downloading {asset_name}"),
        Some(PHASE_DOWNLOAD_START),
        0,
        asset_size_hint,
        0,
    );

    crate::http_client::download_to_file_with_progress_hinted(
        &download_url,
        &[("User-Agent", "Halcyon-App")],
        &archive_path,
        600,
        control,
        asset_size_hint,
        |downloaded, content_len, speed_bps| {
            let total = content_len.or(asset_size_hint);
            let pct = match total.filter(|&t| t > 0) {
                Some(t) => Some(scale_phase_ratio(
                    downloaded,
                    t,
                    PHASE_DOWNLOAD_START,
                    PHASE_DOWNLOAD_END,
                )),
                None => Some(PHASE_DOWNLOAD_START),
            };
            let is_paused = control.is_some_and(|c| c.is_paused());
            emit_progress(
                events,
                activity_key,
                bot_name,
                if is_paused { "paused" } else { "downloading" },
                if is_paused {
                    format!("Paused — {asset_name}")
                } else {
                    format!("Downloading {asset_name}")
                },
                pct,
                downloaded,
                total,
                if is_paused { 0 } else { speed_bps },
            );
        },
    )
    .map_err(|e| {
        if crate::http_client::is_cancelled_err(&e) {
            crate::http_client::DOWNLOAD_CANCELLED.to_string()
        } else {
            format!("Failed to download {asset_name} from release mirror: {e}")
        }
    })?;

    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }

    // Ensure the bot executable isn't locking files
    let _ = hidden_cmd("taskkill.exe")
        .args(["/IM", process_name, "/F"])
        .output();

    emit_progress(
        events,
        activity_key,
        bot_name,
        "extracting",
        format!("Extracting {asset_name}…"),
        Some(match extractor {
            ArchiveExtractor::SevenZip(_) => PHASE_EXTRACT_START,
            ArchiveExtractor::WindowsTar(_) => PHASE_EXTRACT_TAR_START,
        }),
        0,
        None,
        0,
    );

    extract_archive_with_progress(
        &extractor,
        &archive_path,
        &stage_dir,
        asset_name,
        events,
        activity_key,
        bot_name,
        control,
    )?;

    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }

    // Unwrap single top-level folder if archive contains one (e.g. BetterGI/ or March7thAssistant_full/)
    let mut copy_root = stage_dir.clone();
    if let Ok(mut entries) = fs::read_dir(&stage_dir) {
        if let Some(Ok(first)) = entries.next() {
            if entries.next().is_none() && first.path().is_dir() {
                copy_root = first.path();
            }
        }
    }

    // Fast path: fresh install (target_dir missing or empty) -> instant O(1) NTFS directory swap!
    let mut installed_fast = false;
    if is_dir_empty(target_dir) {
        emit_progress(
            events,
            activity_key,
            bot_name,
            "installing",
            "Installing files…",
            Some(PHASE_INSTALL_START),
            0,
            None,
            0,
        );
        if target_dir.exists() {
            let _ = fs::remove_dir(target_dir);
        }
        if let Some(parent) = target_dir.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if fs::rename(&copy_root, target_dir).is_ok() {
            installed_fast = true;
            emit_progress(
                events,
                activity_key,
                bot_name,
                "installing",
                "Finalizing installation…",
                Some(PHASE_INSTALL_END),
                0,
                None,
                0,
            );
        }
    }

    if !installed_fast {
        let total_units = count_move_units(&copy_root, skip_rel_prefixes, &copy_root);
        emit_progress(
            events,
            activity_key,
            bot_name,
            "installing",
            if total_units > 0 {
                format!("Installing files (0 / {total_units})…")
            } else {
                "Installing files…".to_string()
            },
            Some(PHASE_INSTALL_START),
            0,
            None,
            0,
        );

        let mut moved = 0u64;
        let mut last_move_emit = Instant::now();
        move_dir_overlay_progress(
            &copy_root,
            target_dir,
            skip_rel_prefixes,
            &copy_root,
            &mut moved,
            total_units,
            &mut last_move_emit,
            &mut |done, tot| {
                let pct = if tot > 0 {
                    scale_phase_ratio(done, tot, PHASE_INSTALL_START, PHASE_INSTALL_END)
                } else {
                    PHASE_INSTALL_END
                };
                emit_progress(
                    events,
                    activity_key,
                    bot_name,
                    "installing",
                    format!("Installing files ({done} / {tot})…"),
                    Some(pct),
                    0,
                    None,
                    0,
                );
            },
        )?;
    }

    // Record the installed release tag so bots without an embedded exe/file version
    // (e.g. OneDragon zip installs or git installs that fell back to a release archive)
    // report the updated version accurately instead of a stale folder name or git tag.
    write_halcyon_version_marker(target_dir, &tag);

    emit_progress(
        events,
        activity_key,
        bot_name,
        "done",
        format!("{bot_name} {tag} ready"),
        Some(PHASE_DONE),
        0,
        None,
        0,
    );

    Ok(format!("Updated {bot_name} silently to {tag}"))
}

fn bot_display_name_for_game(game: &str) -> &'static str {
    crate::game_meta::bot_display_name(game)
}

fn format_friendly_updater_error(bot_name: &str, raw_err: &str) -> String {
    let trimmed = raw_err.trim();
    let lower = trimmed.to_ascii_lowercase();

    if lower.contains("user cancelled dialog")
        || lower.contains("/dev/tty")
        || lower.contains("could not read username")
        || lower.contains("could not read password")
        || lower.contains("terminal prompts disabled")
        || lower.contains("failed to execute prompt script")
        || lower.contains("authentication failed")
        || lower.contains("invalid username or token")
    {
        return format!(
            "{bot_name} update couldn't reach GitHub anonymously — check your connection or try again."
        );
    }

    if lower.contains("403") || lower.contains("429") || lower.contains("rate limit") {
        return format!(
            "GitHub rate limit reached while checking {bot_name} updates — try again in a few minutes."
        );
    }

    if lower.contains("timed out") || lower.contains("timeout") || lower.contains("(28)") {
        return format!(
            "{bot_name} update timed out — check your internet connection and try again."
        );
    }

    if lower.contains("could not resolve")
        || lower.contains("dns")
        || lower.contains("no such host")
        || lower.contains("failed to connect")
        || lower.contains("connection reset")
        || lower.contains("connection refused")
        || lower.contains("connection closed")
        || lower.contains("network is unreachable")
        || lower.contains("ssl")
        || lower.contains("tls")
        || lower.contains("certificate")
        || lower.contains("(6)")
        || lower.contains("(7)")
    {
        return format!(
            "{bot_name} update couldn't connect to GitHub — check your internet connection or try a mirror."
        );
    }

    if lower.contains("access is denied")
        || lower.contains("permission denied")
        || lower.contains("os error 5")
        || lower.contains("os error 32")
        || lower.contains("being used by another process")
        || lower.contains("sharing violation")
    {
        return format!(
            "{bot_name} files are in use or protected — close {bot_name} and try updating again."
        );
    }

    if lower.contains("no space left")
        || lower.contains("disk full")
        || lower.contains("not enough space")
        || lower.contains("os error 112")
    {
        return format!(
            "Not enough free disk space to update {bot_name} — free up space and try again."
        );
    }

    if lower.contains("extract")
        || lower.contains("7-zip")
        || lower.contains("windows tar")
        || lower.contains("headers error")
        || lower.contains("unexpected eof")
        || lower.contains("corrupt")
    {
        return format!(
            "Failed to extract the {bot_name} update archive — the download may be incomplete; try again."
        );
    }

    if lower.contains("http 404") || lower.contains("repository not found") {
        return format!(
            "Could not find the latest {bot_name} release on GitHub — try again later."
        );
    }

    let looks_noisy = trimmed.is_empty()
        || trimmed.contains('\n')
        || lower.contains("fatal:")
        || lower.contains("bash:")
        || lower.contains("exit code")
        || lower.contains("stderr")
        || lower.contains("os error")
        || lower.contains("git fetch failed")
        || lower.contains("git checkout failed")
        || trimmed.len() > 180;

    if looks_noisy {
        format!("{bot_name} update failed — check your connection or try again shortly.")
    } else {
        trimmed.to_string()
    }
}

fn is_public_onedragon_https_remote(url: &str) -> bool {
    let trimmed = url.trim().trim_end_matches('/').to_ascii_lowercase();
    let trimmed = trimmed.strip_suffix(".git").unwrap_or(&trimmed);
    trimmed == "https://github.com/onedragon-anything/zenlesszonezero-onedragon"
}

fn try_update_onedragon_via_git(
    dir: &Path,
    mirror_ref: Option<&str>,
    key: &str,
    events: Option<&EventSink>,
    control: Option<&crate::http_client::DownloadControl>,
) -> Result<String, String> {
    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }
    let dir_str = dir.to_string_lossy().to_string();

    let mut git_pct = PHASE_DOWNLOAD_START;
    let mut last_git_tick = Instant::now();
    emit_progress(
        events,
        key,
        "OneDragon",
        "downloading",
        "Fetching latest OneDragon commits via git…",
        Some(git_pct),
        0,
        None,
        0,
    );

    let canonical_url = "https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon.git";
    let remote_url = apply_mirror_url(canonical_url, mirror_ref);
    let use_mirror = mirror_ref.is_some() && mirror_ref != Some("github");

    let origin_is_public_github = !use_mirror
        && hidden_git_cmd()
            .args(["-C", &dir_str, "remote", "get-url", "origin"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| is_public_onedragon_https_remote(&String::from_utf8_lossy(&o.stdout)))
            .unwrap_or(false);

    let fetch_target = if origin_is_public_github {
        "origin"
    } else {
        &remote_url
    };

    let mut fetch_child = hidden_git_cmd()
        .args([
            "-C",
            &dir_str,
            "fetch",
            "--depth",
            "1",
            "--tags",
            "--force",
            fetch_target,
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to run git fetch for OneDragon: {e}"))?;
    let stderr_reader = fetch_child.stderr.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = pipe.read_to_end(&mut buf);
            buf
        })
    });
    let fetch_status = loop {
        if control.is_some_and(|c| c.is_cancelled()) {
            let _ = fetch_child.kill();
            let _ = fetch_child.wait();
            if let Some(handle) = stderr_reader {
                let _ = handle.join();
            }
            return Err(crate::http_client::DOWNLOAD_CANCELLED.to_string());
        }
        match fetch_child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if git_pct < PHASE_DOWNLOAD_END - 4
                    && last_git_tick.elapsed() >= Duration::from_millis(1200)
                {
                    git_pct = (git_pct + 2).min(PHASE_DOWNLOAD_END - 4);
                    last_git_tick = Instant::now();
                    emit_progress(
                        events,
                        key,
                        "OneDragon",
                        "downloading",
                        "Fetching latest OneDragon commits via git…",
                        Some(git_pct),
                        0,
                        None,
                        0,
                    );
                }
                std::thread::sleep(Duration::from_millis(60));
            }
            Err(e) => {
                let _ = fetch_child.kill();
                let _ = fetch_child.wait();
                if let Some(handle) = stderr_reader {
                    let _ = handle.join();
                }
                return Err(format!("Failed waiting for git fetch for OneDragon: {e}"));
            }
        }
    };
    let err_buf = stderr_reader
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    if !fetch_status.success() {
        let err = String::from_utf8_lossy(&err_buf).trim().to_string();
        return Err(format_friendly_updater_error("OneDragon", &err));
    }

    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }

    emit_progress(
        events,
        key,
        "OneDragon",
        "checking",
        "Resolving latest OneDragon release tag…",
        Some(72),
        0,
        None,
        0,
    );

    // Get latest release tag from GitHub (or fall back to latest git tag)
    let target_tag =
        fetch_latest_release_json("OneDragon-Anything/ZenlessZoneZero-OneDragon")
            .ok()
            .and_then(|v| {
                v.get("tag_name")
                    .and_then(|t| t.as_str())
                    .map(|s| s.to_string())
            })
            .or_else(|| {
                let describe_ref = if origin_is_public_github {
                    "origin/main"
                } else {
                    "FETCH_HEAD"
                };
                let out = hidden_git_cmd()
                    .args([
                        "-C",
                        &dir_str,
                        "describe",
                        "--tags",
                        "--abbrev=0",
                        describe_ref,
                    ])
                    .output()
                    .ok()?;
                if out.status.success() {
                    let t = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if !t.is_empty() {
                        return Some(t);
                    }
                }
                None
            })
            .unwrap_or_else(|| {
                if origin_is_public_github {
                    "origin/main".to_string()
                } else {
                    "FETCH_HEAD".to_string()
                }
            });

    emit_progress(
        events,
        key,
        "OneDragon",
        "installing",
        format!("Checking out {target_tag}…"),
        Some(PHASE_INSTALL_START),
        0,
        None,
        0,
    );

    let checkout = hidden_git_cmd()
        .args(["-C", &dir_str, "checkout", "-f", &target_tag])
        .output()
        .map_err(|e| format!("Failed to checkout {target_tag}: {e}"))?;
    if !checkout.status.success() {
        let err = String::from_utf8_lossy(&checkout.stderr).trim().to_string();
        return Err(format_friendly_updater_error("OneDragon", &err));
    }

    write_halcyon_version_marker(dir, &target_tag);

    emit_progress(
        events,
        key,
        "OneDragon",
        "done",
        format!("OneDragon {target_tag} ready"),
        Some(PHASE_DONE),
        0,
        None,
        0,
    );

    Ok(format!("Updated OneDragon silently via git to {target_tag}"))
}

pub(crate) fn update_bot_silent_pub(
    game: String,
    mirror: Option<String>,
    activity_key: Option<&str>,
    events: Option<&EventSink>,
) -> Result<String, String> {
    update_bot_silent_sync(game, mirror, activity_key, events)
}

fn update_bot_silent_sync(
    game: String,
    mirror: Option<String>,
    activity_key: Option<&str>,
    events: Option<&EventSink>,
) -> Result<String, String> {
    let key = activity_key.unwrap_or(game.as_str());
    let _progress_guard = ProgressRunGuard::new(key);
    let mirror_ref = mirror.as_deref();
    let bot_name = bot_display_name_for_game(&game);

    let alias_bot_key = format!("bot_update:{key}");
    let alias_bot_game = format!("bot_update:{game}");
    let alias_dep_key = format!("install_dep:{key}");
    let dl_guard = crate::http_client::register_download_control_with_aliases(
        key,
        &[
            alias_bot_key.as_str(),
            alias_bot_game.as_str(),
            alias_dep_key.as_str(),
            game.as_str(),
        ],
    );
    let control = Some(dl_guard.control().as_ref());

    let outcome = (|| -> Result<String, String> {
        match game.as_str() {
            "ZenlessZoneZero" => {
                let dir = crate::bot_config::resolve_onedragon_root_dir()
                    .or_else(find_onedragon_dir)
                    .unwrap_or_else(|| {
                        crate::setup_manager::bots_dir()
                            .join("OneDragon-Env")
                            .join("ZenlessZoneZero-OneDragon")
                    });
                let has_git_repo = dir.join(".git").exists();
                let has_git_exe = hidden_git_cmd()
                    .arg("--version")
                    .output()
                    .map(|o| o.status.success())
                    .unwrap_or(false);

                if has_git_repo && has_git_exe {
                    match try_update_onedragon_via_git(&dir, mirror_ref, key, events, control) {
                        Ok(msg) => return Ok(msg),
                        Err(e) if crate::http_client::is_cancelled_err(&e) => return Err(e),
                        Err(_) => {}
                    }
                    emit_progress(
                        events,
                        key,
                        "OneDragon",
                        "checking",
                        "Git update unavailable — falling back to GitHub release archive…",
                        Some(PHASE_RESOLVE_START),
                        0,
                        None,
                        0,
                    );
                }

                // Release archive install/update path (no Git required)
                if !dir.exists() {
                    fs::create_dir_all(&dir)
                        .map_err(|e| format!("Failed to create OneDragon folder: {e}"))?;
                }
                // Stop legacy launcher if running too (RuntimeLauncher is stopped by update_from_7z_release_ranked)
                let _ = hidden_cmd("taskkill.exe")
                    .args(["/IM", "OneDragon-Launcher.exe", "/F"])
                    .output();
                let res = update_from_7z_release_ranked(
                    key,
                    "OneDragon",
                    "OneDragon-Anything/ZenlessZoneZero-OneDragon",
                    &dir,
                    "OneDragon-RuntimeLauncher.exe",
                    rank_onedragon_release_asset,
                    &["config", "log", ".env"],
                    mirror_ref,
                    events,
                    control,
                )?;

                // Ensure run_zzz_onedragon.cmd exists (and repair legacy GUI-only wrappers) so
                // OneDragon launches in unattended one-dragon mode (-o --close-game).
                let _ = crate::bot_config::ensure_onedragon_wrapper_at(
                    &crate::setup_manager::bots_dir(),
                    &dir,
                );

                Ok(res)
            }
            "StarRail" => {
                let target = crate::bot_config::resolve_march7th_root_dir().unwrap_or_else(|| {
                    crate::setup_manager::bots_dir()
                        .join("March7thAssistant")
                        .join("March7thAssistant_full")
                });
                if !target.exists() {
                    return Err("March7thAssistant folder not found.".to_string());
                }
                let res = update_from_7z_release(
                    key,
                    "March7thAssistant",
                    "moesnow/March7thAssistant",
                    &target,
                    "March7th Assistant.exe",
                    |name| name.eq_ignore_ascii_case("update.7z"),
                    &["config.yaml", "logs", "userdata"],
                    mirror_ref,
                    events,
                    control,
                )?;
                let _ = crate::bot_config::ensure_march7th_wrapper_at(
                    &crate::setup_manager::bots_dir(),
                    &target,
                );
                Ok(res)
            }
            "GenshinImpact" => {
                let target = crate::bot_config::resolve_bettergi_root_dir().unwrap_or_else(|| {
                    crate::setup_manager::bots_dir()
                        .join("BetterGI")
                        .join("BetterGI")
                });
                if !target.exists() {
                    return Err("BetterGI folder not found.".to_string());
                }
                update_from_7z_release(
                    key,
                    "BetterGI",
                    "babalae/better-genshin-impact",
                    &target,
                    "BetterGI.exe",
                    |name| name.to_lowercase().ends_with(".7z"),
                    &["User", "log"],
                    mirror_ref,
                    events,
                    control,
                )
            }
            "Endfield" => {
                let target = crate::bot_config::resolve_maaend_root_opt()
                    .unwrap_or_else(|| crate::setup_manager::bots_dir().join("MaaEnd"));
                if !target.exists() {
                    fs::create_dir_all(&target)
                        .map_err(|e| format!("Failed to create MaaEnd folder: {e}"))?;
                }
                update_from_7z_release(
                    key,
                    "MaaEnd",
                    "MaaEnd/MaaEnd",
                    &target,
                    "MaaEnd.exe",
                    |name| {
                        let lower = name.to_lowercase();
                        lower.contains("win-x86_64") && (lower.ends_with(".zip") || lower.ends_with(".7z"))
                    },
                    &["config", "debug", "logs"],
                    mirror_ref,
                    events,
                    control,
                )
            }
            "Arknights" => {
                let target = crate::bot_config::resolve_maa_root_opt()
                    .unwrap_or_else(|| crate::setup_manager::bots_dir().join("MAA"));
                if !target.exists() {
                    fs::create_dir_all(&target)
                        .map_err(|e| format!("Failed to create MAA folder: {e}"))?;
                }
                update_from_7z_release(
                    key,
                    "MAA",
                    "MaaAssistantArknights/MaaAssistantArknights",
                    &target,
                    "MAA.exe",
                    |name| {
                        let lower = name.to_lowercase();
                        lower.starts_with("maa-") && lower.contains("win-x64") && lower.ends_with(".zip")
                    },
                    &["config", "debug", "cache"],
                    mirror_ref,
                    events,
                    control,
                )
            }
            "Nikke" => {
                let target = crate::bot_config::resolve_nkas_root_opt()
                    .or_else(find_nkas_root)
                    .unwrap_or_else(|| crate::setup_manager::bots_dir().join("NKAS"));
                if !target.exists() {
                    fs::create_dir_all(&target)
                        .map_err(|e| format!("Failed to create NKAS folder: {e}"))?;
                }
                update_from_7z_release(
                    key,
                    "NIKKEAutoScript",
                    "megumiss/NIKKEAutoScript",
                    &target,
                    "nkas.exe",
                    |name| {
                        let lower = name.to_lowercase();
                        lower.contains("full") && lower.ends_with(".7z")
                    },
                    &["config", "log"],
                    mirror_ref,
                    events,
                    control,
                )
            }
            "FateGrandOrder" => {
                let target = crate::bot_config::resolve_maafgo_root_opt()
                    .unwrap_or_else(|| crate::setup_manager::bots_dir().join("MaaFgo"));
                if !target.exists() {
                    fs::create_dir_all(&target)
                        .map_err(|e| format!("Failed to create MaaFgo folder: {e}"))?;
                }
                update_from_7z_release(
                    key,
                    "MaaFgo",
                    "xlxyvergil/MaaFgo",
                    &target,
                    "MaaFgo.exe",
                    |name| {
                        let lower = name.to_lowercase();
                        lower.contains("win-x86_64") && (lower.ends_with(".zip") || lower.ends_with(".7z"))
                    },
                    &["config", "debug", "logs"],
                    mirror_ref,
                    events,
                    control,
                )
            }
            _ => Err(format!("Unknown game: {game}")),
        }
    })();

    match outcome {
        Ok(msg) => {
            let _ = crate::bot_config::ensure_bot_runtime_config_ready(&game);
            Ok(msg)
        }
        Err(err) if crate::http_client::is_cancelled_err(&err) => {
            emit_progress(
                events,
                key,
                bot_name,
                "cancelled",
                "Update cancelled.",
                None,
                0,
                None,
                0,
            );
            Ok("Update cancelled.".to_string())
        }
        Err(err) => Err(format_friendly_updater_error(bot_name, &err)),
    }
}

fn launch_bot_updater_gui_sync(game: String) -> Result<String, String> {
    let bots = crate::setup_manager::bots_dir();
    let od_dir = crate::bot_config::resolve_onedragon_root_dir()
        .or_else(find_onedragon_dir)
        .unwrap_or_else(|| {
            bots.join("OneDragon-Env")
                .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
        });
    let nkas_dir = crate::bot_config::resolve_nkas_root_opt()
        .or_else(find_nkas_root)
        .unwrap_or_else(|| bots.join("NKAS"));
    let (exe, workdir, label): (PathBuf, PathBuf, &str) = match game.as_str() {
        "GenshinImpact" => {
            let d = crate::bot_config::resolve_bettergi_root_dir()
                .unwrap_or_else(|| bots.join("BetterGI").join("BetterGI"));
            (d.join("BetterGI.update.exe"), d, "BetterGI Updater")
        }
        "StarRail" => {
            let d = crate::bot_config::resolve_march7th_root_dir().unwrap_or_else(|| {
                bots.join("March7thAssistant")
                    .join("March7thAssistant_full")
            });
            (d.join("March7th Updater.exe"), d, "March7th Updater")
        }
        "ZenlessZoneZero" => {
            let runtime_launcher = od_dir.join("OneDragon-RuntimeLauncher.exe");
            let exe = if runtime_launcher.exists() {
                runtime_launcher
            } else {
                od_dir.join("OneDragon-Launcher.exe")
            };
            (exe, od_dir, "OneDragon Launcher")
        }
        "Endfield" => {
            let d = crate::bot_config::resolve_maaend_root_opt()
                .unwrap_or_else(|| bots.join("MaaEnd"));
            (d.join("MaaEnd.exe"), d, "MaaEnd")
        }
        "Arknights" => {
            let d =
                crate::bot_config::resolve_maa_root_opt().unwrap_or_else(|| bots.join("MAA"));
            (d.join("MAA.Updater.exe"), d, "MAA Updater")
        }
        "Nikke" => (nkas_dir.join("nkas.exe"), nkas_dir, "NIKKEAutoScript"),
        "FateGrandOrder" => {
            let d = crate::bot_config::resolve_maafgo_root_opt()
                .unwrap_or_else(|| bots.join("MaaFgo"));
            (d.join("MaaFgo.exe"), d, "MaaFgo")
        }
        _ => return Err(format!("Unknown game: {game}")),
    };

    if !exe.exists() {
        return Err(format!("{label} not found at {}", exe.display()));
    }

    // Native UAC launch (ShellExecuteExW "runas") on a detached thread. It blocks until the
    // prompt is answered, so wait only briefly: an immediate failure (or an instant
    // cancel) is reported, otherwise this returns while the prompt is still up — as the
    // old fire-and-forget launch did — so a remote-bridge caller is never held hostage
    // by a prompt nobody at the PC answers.
    let (tx, rx) = std::sync::mpsc::channel();
    let spawned = thread::Builder::new()
        .name("halcyon-runas-updater".to_string())
        .spawn(move || {
            let _ = tx.send(crate::win32_native::shell_execute_runas(&exe, None, Some(&workdir), false));
        });
    if let Err(e) = spawned {
        return Err(format!("Failed to launch {label}: {e}"));
    }
    match rx.recv_timeout(Duration::from_millis(400)) {
        Ok(Ok(_)) | Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Ok(format!("Launched {label}")),
        Ok(Err(crate::win32_native::RunAsError::Cancelled)) => Err(format!(
            "{label} requires administrator permission — launch cancelled."
        )),
        Ok(Err(e)) => Err(format!("Failed to launch {label}: {e}")),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            Err(format!("Failed to launch {label}"))
        }
    }
}

pub fn launch_bot_updater_sync(
    game: String,
    method: Option<String>,
    mirror: Option<String>,
    events: Option<EventSink>,
) -> Result<String, String> {
    let use_launcher = method.as_deref() == Some("launcher");
    if use_launcher {
        launch_bot_updater_gui_sync(game)
    } else {
        let key = game.clone();
        update_bot_silent_sync(game, mirror, Some(&key), events.as_ref())
    }
}

pub fn set_process_low_priority_sync(low: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        let prio = if low {
            win_ffi::BELOW_NORMAL_PRIORITY_CLASS
        } else {
            win_ffi::NORMAL_PRIORITY_CLASS
        };
        win_ffi::set_current_process_priority(prio);
    }
    #[cfg(not(windows))]
    {
        let _ = low;
    }
    Ok(())
}

fn format_shot_stamp(stem: &str, prefix: &str) -> String {
    let rest = stem.trim_start_matches(prefix);
    // Expected: YYYYMMDD_HHMMSS
    if rest.len() >= 15 && &rest[8..9] == "_" {
        let y = &rest[0..4];
        let m = &rest[4..6];
        let d = &rest[6..8];
        let hh = &rest[9..11];
        let mm = &rest[11..13];
        if y.chars().all(|c| c.is_ascii_digit()) && hh.chars().all(|c| c.is_ascii_digit()) {
            return format!("{y}-{m}-{d} {hh}:{mm}");
        }
    }
    rest.to_string()
}

pub fn list_screenshots_sync() -> Vec<ScreenshotEntry> {
    let prefixes = [
        ("GenshinImpact_", "GenshinImpact"),
        ("StarRail_", "StarRail"),
        ("ZenlessZoneZero_", "ZenlessZoneZero"),
        ("Endfield_", "Endfield"),
        ("Arknights_", "Arknights"),
        ("Nikke_", "Nikke"),
    ];

    let shots_dir = crate::setup_manager::screenshots_dir();
    let mut items: Vec<ScreenshotEntry> = fs::read_dir(&shots_dir)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let p = entry.ok()?.path();
            let filename = p.file_name()?.to_str()?.to_string();
            if !filename.to_lowercase().ends_with(".png") {
                return None;
            }
            for (prefix, game_id) in prefixes {
                if filename.starts_with(prefix) {
                    let stem = filename.trim_end_matches(".png");
                    return Some(ScreenshotEntry {
                        path: p.to_string_lossy().to_string(),
                        filename: filename.clone(),
                        game: game_id.to_string(),
                        timestamp_label: format_shot_stamp(stem, prefix),
                    });
                }
            }
            None
        })
        .collect();

    items.sort_by(|a, b| b.timestamp_label.cmp(&a.timestamp_label));
    items.truncate(36);
    items
}

fn normalize_ver(v: &str) -> String {
    v.trim().trim_start_matches('v').trim_start_matches('V').to_string()
}

static EXE_VERSION_CACHE: OnceLock<Mutex<HashMap<(PathBuf, SystemTime), Option<String>>>> =
    OnceLock::new();

fn probe_exe_version(path: &str) -> Option<String> {
    let p = Path::new(path);
    let modified = fs::metadata(p).ok()?.modified().ok()?;
    let cache = EXE_VERSION_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let key = (p.to_path_buf(), modified);

    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&key) {
            return cached.clone();
        }
    }

    #[cfg(windows)]
    let version = win_ffi::query_exe_product_version(path);
    #[cfg(not(windows))]
    let version: Option<String> = None;

    if let Ok(mut guard) = cache.lock() {
        if guard.len() >= 128 {
            guard.clear();
        }
        guard.insert(key, version.clone());
    }
    version
}

fn detect_installed_version(game_id: &str) -> Option<String> {
    let bots = crate::setup_manager::bots_dir();
    match game_id {
        "GenshinImpact" => {
            let base = crate::bot_config::resolve_bettergi_root_dir()
                .unwrap_or_else(|| bots.join("BetterGI").join("BetterGI"));
            let exe = base.join("BetterGI.exe");
            probe_exe_version(&exe.to_string_lossy())
        }
        "StarRail" => {
            let base = crate::bot_config::resolve_march7th_root_dir().unwrap_or_else(|| {
                bots.join("March7thAssistant")
                    .join("March7thAssistant_full")
            });
            let ver_file = base.join("assets").join("config").join("version.txt");
            if let Ok(raw) = fs::read_to_string(&ver_file) {
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
            let exe = base.join("March7th Assistant.exe");
            probe_exe_version(&exe.to_string_lossy())
        }
        "ZenlessZoneZero" => {
            if let Some(dir) =
                crate::bot_config::resolve_onedragon_root_dir().or_else(find_onedragon_dir)
            {
                let marker_ver = read_halcyon_version_marker(&dir);
                let git_ver = hidden_git_cmd()
                    .args([
                        "-C",
                        &dir.to_string_lossy(),
                        "describe",
                        "--tags",
                        "--abbrev=0",
                    ])
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                    .filter(|t| !t.is_empty());
                if let Some(best) = pick_newer_version(marker_ver, git_ver) {
                    return Some(best);
                }
            }
            let root = bots.join("OneDragon-Env");
            if let Ok(entries) = fs::read_dir(&root) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if let Some(pos) = name.find("-v") {
                        let tail = &name[pos + 1..];
                        let ver = tail.split('-').next().unwrap_or(tail);
                        if !ver.is_empty() {
                            return Some(ver.to_string());
                        }
                    }
                }
            }
            None
        }
        "Endfield" => {
            let base = crate::bot_config::resolve_maaend_root_opt()
                .unwrap_or_else(|| bots.join("MaaEnd"));
            let iface = base.join("interface.json");
            if let Ok(raw) = fs::read_to_string(&iface) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() && !t.contains("114514") {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(&base.join("MaaEnd.exe").to_string_lossy())
        }
        "Arknights" => {
            let base =
                crate::bot_config::resolve_maa_root_opt().unwrap_or_else(|| bots.join("MAA"));
            let ver_file = base.join("resource").join("version.json");
            if let Ok(raw) = fs::read_to_string(&ver_file) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(&base.join("MAA.exe").to_string_lossy())
        }
        "Nikke" => {
            if let Some(root) =
                crate::bot_config::resolve_nkas_root_opt().or_else(find_nkas_root)
            {
                let marker_ver = read_halcyon_version_marker(&root);
                let git_ver = hidden_git_cmd()
                    .args(["-C", &root.to_string_lossy(), "describe", "--tags", "--abbrev=0"])
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                    .filter(|t| !t.is_empty());
                if let Some(best) = pick_newer_version(marker_ver, git_ver) {
                    return Some(best);
                }
                for cand in [root.join("version.txt"), root.join("VERSION")] {
                    if let Ok(raw) = fs::read_to_string(&cand) {
                        let t = raw.trim();
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
                if find_nkas_exe().is_some() {
                    return Some("v1.2.0".to_string());
                }
            }
            None
        }
        "FateGrandOrder" => {
            let base = crate::bot_config::resolve_maafgo_root_opt()
                .unwrap_or_else(|| bots.join("MaaFgo"));
            let iface = base.join("interface.json");
            if let Ok(raw) = fs::read_to_string(&iface) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() && !t.contains("114514") {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(&base.join("MaaFgo.exe").to_string_lossy())
        }
        _ => None,
    }
}

#[derive(Clone, Deserialize)]
struct GhRelease {
    tag_name: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    body: Option<String>,
}

#[derive(Deserialize)]
struct MyMemoryResp {
    #[serde(rename = "responseData")]
    response_data: Option<MyMemoryData>,
    #[serde(rename = "responseStatus")]
    response_status: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct MyMemoryData {
    #[serde(rename = "translatedText")]
    translated_text: Option<String>,
}

fn has_cjk(text: &str) -> bool {
    text.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c))
}

fn cjk_count(text: &str) -> usize {
    text.chars()
        .filter(|c| ('\u{4E00}'..='\u{9FFF}').contains(c))
        .count()
}

fn percent_encode_utf8(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for &b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn translate_chunk_google_zh_en(chunk: &str) -> Option<String> {
    let encoded = percent_encode_utf8(chunk);
    let url = format!(
        "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=zh-CN&tl=en&q={encoded}"
    );
    let resp = crate::http_client::get(&url, &[("User-Agent", "Mozilla/5.0")], 8).ok()?;
    if !(200..300).contains(&resp.status) {
        return None;
    }
    let text = resp.text_lossy();
    let parsed = serde_json::from_str::<serde_json::Value>(text.trim()).ok()?;
    let arr = parsed.as_array()?;
    let mut joined = String::new();
    for item in arr {
        if let Some(s) = item.as_str() {
            joined.push_str(s);
        } else if let Some(s) = item.get(0).and_then(|v| v.as_str()) {
            joined.push_str(s);
        }
    }
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

fn translate_chunk_mymemory_zh_en(chunk: &str) -> Option<String> {
    // MyMemory caps queries at 500 bytes
    if chunk.len() > 450 {
        return None;
    }
    let encoded = percent_encode_utf8(chunk);
    let url = format!(
        "https://api.mymemory.translated.net/get?q={encoded}&langpair=zh-CN%7Cen"
    );
    let resp = crate::http_client::get(&url, &[("User-Agent", "Halcyon-App")], 6).ok()?;
    if !(200..300).contains(&resp.status) {
        return None;
    }
    let text = resp.text_lossy();
    let parsed = serde_json::from_str::<MyMemoryResp>(text.trim()).ok()?;
    let status_ok = match parsed.response_status {
        Some(serde_json::Value::Number(n)) => n.as_i64() == Some(200),
        Some(serde_json::Value::String(s)) => s == "200",
        _ => true,
    };
    if !status_ok {
        return None;
    }
    let translated = parsed.response_data?.translated_text?;
    if translated.trim().is_empty() || translated.contains("QUERY LENGTH LIMIT") {
        return None;
    }
    Some(translated)
}

fn translate_chunk_zh_en(chunk: &str) -> Option<String> {
    translate_chunk_google_zh_en(chunk).or_else(|| translate_chunk_mymemory_zh_en(chunk))
}

fn translate_notes_to_en(notes: &str) -> Option<String> {
    let orig_cjk = cjk_count(notes);
    if orig_cjk == 0 {
        return None;
    }

    // Group lines into <= 1200-char chunks (safe for Google Translate GET URL length)
    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();
    for line in notes.lines() {
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            if !current.is_empty() {
                current.push('\n');
            }
            continue;
        }
        let safe_line: String = trimmed.chars().take(600).collect();
        if !current.is_empty() && current.chars().count() + safe_line.chars().count() + 1 > 1000 {
            chunks.push(current);
            current = safe_line;
        } else {
            if !current.is_empty() {
                current.push('\n');
            }
            current.push_str(&safe_line);
        }
        if chunks.len() >= 4 {
            break;
        }
    }
    if !current.is_empty() && chunks.len() < 4 {
        chunks.push(current);
    }

    // Translate all chunks in parallel, tracking whether translation actually succeeded
    let handles: Vec<_> = chunks
        .into_iter()
        .map(|chunk| {
            thread::spawn(move || {
                if has_cjk(&chunk) {
                    match translate_chunk_zh_en(&chunk) {
                        Some(t) => (t, true),
                        None => (chunk, false),
                    }
                } else {
                    (chunk, false)
                }
            })
        })
        .collect();

    let mut translated_parts: Vec<String> = Vec::new();
    let mut any_translated = false;
    for h in handles {
        if let Ok((text, ok)) = h.join() {
            if ok {
                any_translated = true;
            }
            translated_parts.push(text);
        }
    }

    if !any_translated || translated_parts.is_empty() {
        return None;
    }

    let joined = translated_parts.join("\n");
    // Only claim it was translated if Chinese character count actually dropped
    if cjk_count(&joined) >= orig_cjk {
        return None;
    }

    Some(joined)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedBotRelease {
    fetched_at: u64,
    latest_version: Option<String>,
    release_url: String,
    published_at: Option<String>,
    notes: Option<String>,
    notes_en: Option<String>,
}

const BOT_UPDATE_CACHE_TTL_SECS: u64 = 600; // 10 minutes

fn bot_updates_cache_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("bot_updates_cache.json")
}

fn load_bot_updates_cache() -> HashMap<String, CachedBotRelease> {
    let path = bot_updates_cache_path();
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, CachedBotRelease>>(&s).ok())
        .unwrap_or_default()
}

fn save_bot_updates_cache(cache: &HashMap<String, CachedBotRelease>) {
    let path = bot_updates_cache_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(cache) {
        let _ = fs::write(path, text);
    }
}

fn now_unix_secs_runner() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn extract_xml_tag_value(xml: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{tag}");
    let start_idx = xml.find(&open_prefix)?;
    let after_open = &xml[start_idx + open_prefix.len()..];
    let gt = after_open.find('>')?;
    // Self-closing tag
    if after_open[..gt].trim_end().ends_with('/') {
        return None;
    }
    let body_start = start_idx + open_prefix.len() + gt + 1;
    let close_tag = format!("</{tag}>");
    let end_rel = xml[body_start..].find(&close_tag)?;
    Some(xml[body_start..body_start + end_rel].to_string())
}

fn unescape_xml_entities(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
}

fn html_to_plain_notes(html_escaped: &str) -> String {
    let html = unescape_xml_entities(html_escaped);
    let with_breaks = html
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("</p>", "\n")
        .replace("</li>", "\n")
        .replace("</h1>", "\n")
        .replace("</h2>", "\n")
        .replace("</h3>", "\n")
        .replace("</h4>", "\n")
        .replace("<li>", "- ");

    let mut out = String::with_capacity(with_breaks.len());
    let mut in_tag = false;
    for ch in with_breaks.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }

    let mut lines: Vec<String> = Vec::new();
    for line in out.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            lines.push(trimmed.to_string());
        }
    }
    lines.join("\n")
}

fn parse_github_releases_atom(xml: &str, repo: &str, preferred_tag: Option<&str>) -> Option<GhRelease> {
    let mut entries: Vec<GhRelease> = Vec::new();
    let mut cursor = xml;
    while let Some(start) = cursor.find("<entry>") {
        let rest = &cursor[start + "<entry>".len()..];
        let Some(end) = rest.find("</entry>") else {
            break;
        };
        let entry = &rest[..end];
        cursor = &rest[end + "</entry>".len()..];

        // Extract tag from href="https://github.com/{repo}/releases/tag/{TAG}"
        let tag_marker = "/releases/tag/";
        let tag_name = entry.find(tag_marker).and_then(|idx| {
            let after = &entry[idx + tag_marker.len()..];
            let end_q = after.find('"')?;
            let raw_tag = after[..end_q].trim();
            if raw_tag.is_empty() {
                None
            } else {
                Some(raw_tag.replace("%2B", "+").replace("%20", " "))
            }
        });

        let Some(tag) = tag_name else {
            continue;
        };

        let html_url = Some(format!("https://github.com/{repo}/releases/tag/{tag}"));
        let published_at = extract_xml_tag_value(entry, "updated").map(|s| s.trim().to_string());
        let body = extract_xml_tag_value(entry, "content")
            .map(|c| html_to_plain_notes(&c))
            .filter(|s| !s.is_empty());

        entries.push(GhRelease {
            tag_name: Some(tag),
            html_url,
            published_at,
            body,
        });
        if entries.len() >= 10 {
            break;
        }
    }

    if let Some(pref) = preferred_tag {
        if let Some(found) = entries
            .iter()
            .find(|e| e.tag_name.as_deref() == Some(pref))
            .cloned()
        {
            return Some(found);
        }
        return Some(GhRelease {
            tag_name: Some(pref.to_string()),
            html_url: Some(format!("https://github.com/{repo}/releases/tag/{pref}")),
            published_at: None,
            body: None,
        });
    }

    entries.into_iter().next()
}

fn extract_release_tag_from_text(text: &str, repo: &str) -> Option<String> {
    let marker = format!("/{}/releases/tag/", repo.to_ascii_lowercase());
    let lower = text.to_ascii_lowercase();
    let idx = lower.find(&marker)?;
    let rest = &text[idx + marker.len()..];
    let end = rest
        .find(['"', '\'', '?', '#', '<', '>', ' ', '\r', '\n'])
        .unwrap_or(rest.len());
    let tag = rest[..end].trim();
    if tag.is_empty() {
        None
    } else {
        Some(tag.replace("%2B", "+").replace("%20", " "))
    }
}

fn resolve_stable_latest_tag_via_redirect(repo: &str) -> Option<String> {
    let url = format!("https://github.com/{repo}/releases/latest");
    let resp = crate::http_client::get(&url, &[("User-Agent", "Halcyon-App")], 8).ok()?;
    if let Some(loc) = resp.header("location") {
        if let Some(tag) = extract_release_tag_from_text(loc, repo) {
            return Some(tag);
        }
    }
    if (200..300).contains(&resp.status) {
        let html = resp.text_lossy();
        if let Some(tag) = extract_release_tag_from_text(&html, repo) {
            return Some(tag);
        }
    }
    None
}

fn fetch_release_via_atom_fallback(repo: &str) -> Option<GhRelease> {
    let preferred_tag = resolve_stable_latest_tag_via_redirect(repo);
    let atom_url = format!("https://github.com/{repo}/releases.atom");
    if let Ok(resp) = crate::http_client::get(&atom_url, &[("User-Agent", "Halcyon-App")], 10) {
        if (200..300).contains(&resp.status) {
            let xml = resp.text_lossy();
            if let Some(rel) = parse_github_releases_atom(&xml, repo, preferred_tag.as_deref()) {
                return Some(rel);
            }
        }
    }

    // Even if Atom failed, the redirect tag alone is enough to know latest version
    preferred_tag.map(|tag| GhRelease {
        tag_name: Some(tag.clone()),
        html_url: Some(format!("https://github.com/{repo}/releases/tag/{tag}")),
        published_at: None,
        body: None,
    })
}

fn friendly_github_error(stderr: &str) -> String {
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("403") || lower.contains("429") || lower.contains("rate limit") {
        "GitHub rate limit reached — try again in a few minutes.".to_string()
    } else if lower.contains("timed out") || lower.contains("timeout") || lower.contains("(28)") {
        "GitHub request timed out — check your connection and try again.".to_string()
    } else if lower.contains("could not resolve") || lower.contains("(6)") || lower.contains("(7)") {
        "Could not reach GitHub — check your internet connection.".to_string()
    } else {
        "Could not check GitHub releases right now — try again shortly.".to_string()
    }
}

pub fn check_bot_updates_sync() -> Vec<BotUpdateInfo> {
    let existing_cache = load_bot_updates_cache();
    let now = now_unix_secs_runner();

    // Run all 7 bot release checks + translations concurrently
    let handles: Vec<_> = crate::game_meta::GAMES
        .iter()
        .filter_map(|g| Some((g.id, g.display_name, g.bot_name?, g.bot_repo?)))
        .map(|(id, game_name, bot_name, repo)| {
            let cached_entry = existing_cache.get(repo).cloned();
            thread::spawn(move || {
                let installed_version = detect_installed_version(id);
                let default_url = format!("https://github.com/{repo}/releases");

                // 1. Fresh disk cache hit -> skip GitHub entirely (zero API quota used)
                if let Some(ref c) = cached_entry {
                    if now.saturating_sub(c.fetched_at) < BOT_UPDATE_CACHE_TTL_SECS
                        && c.latest_version.is_some()
                    {
                        let update_available = match (&installed_version, &c.latest_version) {
                            (Some(inst), Some(lat)) => normalize_ver(inst) != normalize_ver(lat),
                            _ => false,
                        };
                        return (
                            BotUpdateInfo {
                                id: id.to_string(),
                                game_name: game_name.to_string(),
                                bot_name: bot_name.to_string(),
                                repo: repo.to_string(),
                                installed_version,
                                latest_version: c.latest_version.clone(),
                                update_available,
                                release_url: c.release_url.clone(),
                                published_at: c.published_at.clone(),
                                notes: c.notes.clone(),
                                notes_en: c.notes_en.clone(),
                                error: None,
                            },
                            None::<(String, CachedBotRelease)>,
                        );
                    }
                }

                // 2. Try GitHub REST API first, then fall back to zero-rate-limit releases.atom
                let api_url = format!("https://api.github.com/repos/{repo}/releases/latest");
                let resp = crate::http_client::get(
                    &api_url,
                    &[
                        ("User-Agent", "Halcyon-App"),
                        ("Accept", "application/vnd.github+json"),
                    ],
                    8,
                );

                let mut last_err = String::new();
                let mut resolved_release: Option<GhRelease> = None;

                match resp {
                    Ok(r) if (200..300).contains(&r.status) => {
                        let text = r.text_lossy();
                        if let Ok(rel) = serde_json::from_str::<GhRelease>(text.trim()) {
                            resolved_release = Some(rel);
                        } else {
                            last_err = "Could not parse GitHub release response.".to_string();
                        }
                    }
                    Ok(r) => {
                        last_err = friendly_github_error(&format!("HTTP {}", r.status));
                    }
                    Err(e) => {
                        last_err = friendly_github_error(&e);
                    }
                }

                if resolved_release.is_none() {
                    resolved_release = fetch_release_via_atom_fallback(repo);
                }

                if let Some(rel) = resolved_release {
                    let latest = rel.tag_name;
                    let update_available = match (&installed_version, &latest) {
                        (Some(inst), Some(lat)) => normalize_ver(inst) != normalize_ver(lat),
                        _ => false,
                    };
                    let notes = rel.body.map(|b| {
                        let trimmed = b.trim();
                        let truncated: String = trimmed.chars().take(650).collect();
                        if trimmed.chars().count() > 650 {
                            format!("{truncated}…")
                        } else {
                            truncated
                        }
                    });
                    let notes_en = notes.as_deref().and_then(translate_notes_to_en);
                    let release_url = rel.html_url.unwrap_or(default_url);
                    let fresh_cache = CachedBotRelease {
                        fetched_at: now,
                        latest_version: latest.clone(),
                        release_url: release_url.clone(),
                        published_at: rel.published_at.clone(),
                        notes: notes.clone(),
                        notes_en: notes_en.clone(),
                    };
                    return (
                        BotUpdateInfo {
                            id: id.to_string(),
                            game_name: game_name.to_string(),
                            bot_name: bot_name.to_string(),
                            repo: repo.to_string(),
                            installed_version,
                            latest_version: latest,
                            update_available,
                            release_url,
                            published_at: rel.published_at,
                            notes,
                            notes_en,
                            error: None,
                        },
                        Some((repo.to_string(), fresh_cache)),
                    );
                }

                // 3. Offline/error fallback: serve stale disk cache rather than showing Offline
                if let Some(c) = cached_entry {
                    if c.latest_version.is_some() {
                        let update_available = match (&installed_version, &c.latest_version) {
                            (Some(inst), Some(lat)) => normalize_ver(inst) != normalize_ver(lat),
                            _ => false,
                        };
                        return (
                            BotUpdateInfo {
                                id: id.to_string(),
                                game_name: game_name.to_string(),
                                bot_name: bot_name.to_string(),
                                repo: repo.to_string(),
                                installed_version,
                                latest_version: c.latest_version,
                                update_available,
                                release_url: c.release_url,
                                published_at: c.published_at,
                                notes: c.notes,
                                notes_en: c.notes_en,
                                error: None,
                            },
                            None,
                        );
                    }
                }

                (
                    BotUpdateInfo {
                        id: id.to_string(),
                        game_name: game_name.to_string(),
                        bot_name: bot_name.to_string(),
                        repo: repo.to_string(),
                        installed_version,
                        latest_version: None,
                        update_available: false,
                        release_url: default_url,
                        published_at: None,
                        notes: None,
                        notes_en: None,
                        error: Some(if last_err.is_empty() {
                            "Could not check GitHub releases right now — try again shortly."
                                .to_string()
                        } else {
                            last_err
                        }),
                    },
                    None,
                )
            })
        })
        .collect();

    let mut updated_cache = existing_cache;
    let mut cache_dirty = false;
    let mut results = Vec::new();
    for h in handles {
        if let Ok((info, fresh)) = h.join() {
            if let Some((repo, entry)) = fresh {
                updated_cache.insert(repo, entry);
                cache_dirty = true;
            }
            results.push(info);
        }
    }
    if cache_dirty {
        save_bot_updates_cache(&updated_cache);
    }
    results
}

/// Live peek of the primary monitor as a JPEG data URL (max 1440 px wide, quality 78).
/// Native GDI capture in-process; the PowerShell capture runs only if that fails.
pub fn capture_desktop_screen_base64_sync() -> Result<String, String> {
    match crate::win32_native::capture_primary_screen_jpeg_data_url() {
        Ok(data_url) => Ok(data_url),
        Err(_) => capture_desktop_screen_base64_powershell(),
    }
}

fn capture_desktop_screen_base64_powershell() -> Result<String, String> {
    let tmp_guard = TempPathGuard::new_file("halcyon_peek", "jpg");
    let out_literal = ps_single_quoted(&tmp_guard.path().to_string_lossy());
    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
try {{
    $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $maxW = 1440
    $outBmp = $bmp
    if ($bmp.Width -gt $maxW) {{
        $newH = [int]([double]$bmp.Height * ([double]$maxW / [double]$bmp.Width))
        $resized = New-Object System.Drawing.Bitmap($maxW, $newH)
        $rg = [System.Drawing.Graphics]::FromImage($resized)
        $rg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $rg.DrawImage($bmp, 0, 0, $maxW, $newH)
        $rg.Dispose()
        $outBmp = $resized
    }}
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object {{ $_.MimeType -eq 'image/jpeg' }} | Select-Object -First 1
    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]78)
    $outBmp.Save({out_literal}, $codec, $encParams)
    if ($outBmp -ne $bmp) {{ $outBmp.Dispose() }}
}} finally {{
    $g.Dispose()
    $bmp.Dispose()
}}
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .output()
        .map_err(|e| format!("Failed to capture desktop screen: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Screen capture failed (is the PC unlocked?)".to_string()
        } else {
            format!("Screen capture failed: {err}")
        });
    }

    let bytes = fs::read(tmp_guard.path())
        .map_err(|e| format!("Failed to read captured screen: {e}"))?;
    Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}

pub fn read_screenshot_base64_sync(path: String) -> Result<String, String> {
    read_screenshot_base64_in(&crate::setup_manager::screenshots_dir(), &path)
}

/// Read a screenshot confined to `shots_root` (see [`read_run_log_in`]).
fn read_screenshot_base64_in(shots_root: &Path, path: &str) -> Result<String, String> {
    let target = crate::security::canonical_child_of(shots_root, Path::new(path))?;
    if !target.is_file() {
        return Err("Screenshot file not found".to_string());
    }
    let normalized = target.to_string_lossy().to_lowercase();
    let mime = if normalized.ends_with(".jpg") || normalized.ends_with(".jpeg") {
        "image/jpeg"
    } else if normalized.ends_with(".png") {
        "image/png"
    } else {
        return Err("Unsupported image format".to_string());
    };

    let meta = fs::metadata(&target).map_err(|e| format!("Failed to inspect screenshot: {e}"))?;
    if meta.len() > MAX_SCREENSHOT_BYTES {
        return Err(format!(
            "Screenshot file exceeds maximum size of {} MiB",
            MAX_SCREENSHOT_BYTES / (1024 * 1024)
        ));
    }

    let bytes = fs::read(&target).map_err(|e| format!("Failed to read screenshot: {e}"))?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

fn split_cli_args(raw: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in raw.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !cur.is_empty() {
                    args.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        args.push(cur);
    }
    args
}

pub(crate) fn resolve_nikke_launcher_exe(game_exe: &Path) -> Option<PathBuf> {
    if game_exe.exists() {
        if let Some(fname) = game_exe.file_name().and_then(|s| s.to_str()) {
            if fname.to_ascii_lowercase().starts_with("nikke_launcher") {
                return Some(game_exe.to_path_buf());
            }
        }
    }

    // Standard NIKKE layout: <root>\NIKKE\game\nikke.exe -> <root>\Launcher\nikke_launcher.exe
    let mut cur = game_exe.parent();
    for _ in 0..4 {
        let Some(dir) = cur else { break };
        for rel in [
            r"Launcher\nikke_launcher.exe",
            r"Launcher\nikke_launcher_hmt.exe",
            "nikke_launcher.exe",
            "nikke_launcher_hmt.exe",
        ] {
            let cand = dir.join(rel);
            if cand.exists() {
                return Some(cand);
            }
        }
        cur = dir.parent();
    }

    for fallback in [
        r"D:\NIKKE\Launcher\nikke_launcher.exe",
        r"C:\NIKKE\Launcher\nikke_launcher.exe",
        r"C:\Program Files (x86)\NIKKE\Launcher\nikke_launcher.exe",
        r"C:\Program Files\NIKKE\Launcher\nikke_launcher.exe",
    ] {
        let cand = PathBuf::from(fallback);
        if cand.exists() {
            return Some(cand);
        }
    }

    None
}

pub fn launch_game_sync(game: String) -> Result<String, String> {
    let scan = scan_environment_sync();
    let probe = scan
        .games
        .into_iter()
        .find(|g| g.id == game)
        .ok_or_else(|| format!("Unsupported game: {game}"))?;

    let mut exe_path = PathBuf::from(&probe.game_exe);
    let mut launched_label = probe.display_name.clone();
    let mut is_external_launcher = false;

    if game == "FateGrandOrder" {
        let trimmed = probe.game_exe.trim();
        if trimmed.is_empty() {
            return Err(
                "No emulator or shortcut path configured for Fate/Grand Order. Set your emulator executable or .lnk/.url shortcut in Settings → Paths."
                    .to_string(),
            );
        }
        let lower = trimmed.to_ascii_lowercase();
        let is_shortcut_or_uri = lower.ends_with(".lnk")
            || lower.ends_with(".url")
            || lower.contains("://");
        if is_shortcut_or_uri {
            if !lower.contains("://") && !Path::new(trimmed).exists() {
                return Err(format!(
                    "Fate/Grand Order shortcut not found at {trimmed}"
                ));
            }
            crate::open_path_or_url(trimmed)?;
            return Ok(format!("Launched {launched_label}"));
        }
    }

    if game == "SilverPalace" {
        let paths_cfg = crate::setup_manager::load_paths_config_sync();
        let configured = paths_cfg
            .games
            .get("SilverPalace")
            .map(|g| g.game_exe.trim())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .or_else(|| (!probe.bot_exe.trim().is_empty()).then(|| PathBuf::from(&probe.bot_exe)))
            .or_else(|| (!probe.game_exe.trim().is_empty()).then(|| PathBuf::from(&probe.game_exe)));
        return crate::silver_palace_install::open_silver_palace_launcher(configured.as_deref());
    }

    if game == "Nikke" {
        // NIKKE requires signing in through Level Infinite's launcher rather than running nikke.exe directly
        if let Some(launcher) = resolve_nikke_launcher_exe(&exe_path) {
            exe_path = launcher;
            launched_label = "NIKKE Launcher".to_string();
            is_external_launcher = true;
        }
    }

    if !exe_path.exists() {
        if game == "Morimens" {
            crate::open_path_or_url("steam://rungameid/3052450")?;
            return Ok("Launched Morimens via Steam".to_string());
        }
        return Err(format!(
            "{} executable not found at {}",
            probe.display_name, probe.game_exe
        ));
    }

    let mut args: Vec<String> = Vec::new();
    let mut boost_priority = false;

    if !is_external_launcher {
        if let Ok(settings) = crate::game_registry::get_full_game_settings_sync(&game) {
            if settings.available {
                if !matches!(game.as_str(), "FateGrandOrder" | "WutheringWaves") {
                    if settings.display_mode == "borderless" {
                        args.push("-popupwindow".to_string());
                    } else if settings.display_mode == "fullscreen" {
                        args.push("-window-mode".to_string());
                        args.push("exclusive".to_string());
                    }
                    if settings.use_custom_resolution
                        && settings.width >= 640
                        && settings.height >= 480
                    {
                        args.push("-screen-width".to_string());
                        args.push(settings.width.to_string());
                        args.push("-screen-height".to_string());
                        args.push(settings.height.to_string());
                    }
                }
                if settings.use_custom_args && !settings.custom_args.trim().is_empty() {
                    args.extend(split_cli_args(&settings.custom_args));
                }
                boost_priority = settings.boost_game_priority;
            }
        }
    }

    let mut cmd = Command::new(&exe_path);
    if let Some(dir) = exe_path.parent() {
        cmd.current_dir(dir);
    }
    if !args.is_empty() {
        cmd.args(&args);
    }

    match cmd.spawn() {
        Ok(child) => {
            if boost_priority {
                let pid = child.id();
                thread::spawn(move || {
                    thread::sleep(std::time::Duration::from_millis(1200));
                    #[cfg(windows)]
                    win_ffi::set_pid_priority(pid, win_ffi::ABOVE_NORMAL_PRIORITY_CLASS);
                    #[cfg(not(windows))]
                    let _ = pid;
                });
            }
            Ok(format!("Launched {launched_label}"))
        }
        Err(e) if e.raw_os_error() == Some(740) => {
            // Game requires elevation (e.g. Genshin Impact) while Halcyon is running standard
            // (such as tauri dev): native UAC launch with CRT-quoted args, so an argument
            // with spaces reaches the game intact (Start-Process joined them unquoted).
            let params = crate::win32_native::join_windows_args(&args);
            match crate::win32_native::shell_execute_runas(
                &exe_path,
                Some(params.as_str()),
                exe_path.parent(),
                false,
            ) {
                Ok(_) => Ok(format!("Launched {launched_label}")),
                Err(crate::win32_native::RunAsError::Cancelled) => Err(format!(
                    "{} requires administrator permission — launch cancelled.",
                    probe.display_name
                )),
                Err(_) => Err(format!(
                    "Failed to launch {} as administrator.",
                    probe.display_name
                )),
            }
        }
        Err(e) => Err(format!("Failed to launch {launched_label}: {e}")),
    }
}

pub fn get_runner_status_sync(state: &RunnerState) -> Option<ActiveRun> {
    state.slot.active_run()
}

pub fn start_run_internal(
    events: EventSink,
    runner: &RunnerState,
    game: String,
    hide_bot_windows: bool,
) -> Result<ActiveRun, String> {
    if game == "Morimens" {
        return Err(
            "Morimens enforces strict anti-script/bot policies — automated daily runs are disabled for Morimens."
                .to_string(),
        );
    }
    if game == "WutheringWaves" {
        return Err(
            "Wuthering Waves enforces strict anti-cheat/bot policies — automated daily runs are disabled for Wuthering Waves."
                .to_string(),
        );
    }
    if game == "SilverPalace" {
        return Err(
            "Silver Palace is launcher-only — automation bots are not supported.".to_string(),
        );
    }
    let allowed = [
        "All",
        "GenshinImpact",
        "StarRail",
        "ZenlessZoneZero",
        "Endfield",
        "Arknights",
        "Nikke",
        "FateGrandOrder",
    ];
    if !allowed.contains(&game.as_str()) {
        return Err(format!("Unsupported game target: {game}"));
    }
    let script_path = crate::setup_manager::runner_script_path();
    let root_dir = crate::setup_manager::automation_root_dir();
    if script_path.exists() {
        let _ = crate::setup_manager::ensure_workspace_scaffold(&root_dir);
    }
    if !script_path.exists() {
        return Err(format!("Runner script not found at {}", script_path.display()));
    }

    let reserved = ActiveRun {
        pid: 0,
        game: game.clone(),
        started_at: now_iso_like(),
    };
    // Atomically reserve the shared automation slot (also refuses while a routine runs).
    let guard = runner.slot.acquire(reserved.clone(), None, events.clone())?;

    // Optional pre-daily native game update: runs on a background worker while the reserved
    // slot (pid 0) shows the run as active, so Stop cancels the update or the bot cleanly.
    let pre_update_targets = if crate::game_updater::current_settings().auto_update_before_dailies {
        crate::game_updater::pre_daily_targets(&game)
    } else {
        Vec::new()
    };
    let launch = RunLaunch {
        events,
        game,
        hide_bot_windows,
        started_at: reserved.started_at.clone(),
        script_path,
        root_dir,
    };
    if !pre_update_targets.is_empty() {
        return start_run_after_pre_update(launch, guard, pre_update_targets, reserved);
    }
    launch.spawn(guard)
}

/// Everything needed to start the runner script once the slot is reserved.
struct RunLaunch {
    events: EventSink,
    game: String,
    hide_bot_windows: bool,
    started_at: String,
    script_path: PathBuf,
    root_dir: PathBuf,
}

fn start_run_after_pre_update(
    launch: RunLaunch,
    mut guard: ActiveSlotGuard,
    targets: Vec<String>,
    reserved: ActiveRun,
) -> Result<ActiveRun, String> {
    let game = launch.game.clone();
    launch.events.emit_runner_state(RunnerStateEvent {
        running: true,
        game: Some(game.clone()),
        exit_code: None,
        message: Some(format!("Checking game updates before {game} dailies")),
    });
    guard.announce();
    guard.set_fallback(SlotOutcome {
        exit_code: None,
        message: format!("Failed to start the {game} pre-daily update worker"),
        had_failure: true,
    });
    // The guard moves into the worker: whatever happens there (or if the thread never
    // starts), its drop releases the slot and reports `running: false`.
    thread::Builder::new()
        .name("halcyon-pre-daily-update".to_string())
        .spawn(move || {
            let _awake_guard = crate::win32_native::AwakeGuard::acquire();
            let cancel = Arc::clone(guard.cancel_flag());
            let mut failure: Option<String> = None;
            for target in &targets {
                if cancel.load(Ordering::SeqCst) {
                    break;
                }
                if let Err(e) =
                    crate::game_updater::auto_update_before_daily_sync(target, &cancel, &launch.events)
                {
                    failure = Some(format!("{target}: {e}"));
                    break;
                }
            }
            if guard.is_cancelled() {
                // Stopped by the user: the guard reports "Run stopped by user".
                return;
            }
            if let Some(err) = failure {
                guard.finish(SlotOutcome {
                    exit_code: None,
                    message: format!("Pre-daily game update failed — dailies not started ({err})"),
                    had_failure: true,
                });
                return;
            }
            // On failure the guard (now inside `spawn`) has already reported the error.
            let _ = launch.spawn(guard);
        })
        .map_err(|e| format!("Failed to start pre-daily update worker: {e}"))?;
    Ok(reserved)
}

impl RunLaunch {
    /// Launch the runner script under an already-reserved slot and hand the guard to the
    /// thread that waits for it.
    fn spawn(self, mut guard: ActiveSlotGuard) -> Result<ActiveRun, String> {
        let RunLaunch {
            events,
            game,
            hide_bot_windows,
            started_at,
            script_path,
            root_dir,
        } = self;
        if guard.is_cancelled() {
            return Err("Run stopped by user".to_string());
        }
        let pwsh = resolve_pwsh();
        let mut args = vec![
            "-NoProfile".to_string(),
            "-ExecutionPolicy".to_string(),
            "Bypass".to_string(),
            "-File".to_string(),
            script_path.to_string_lossy().to_string(),
            "-Game".to_string(),
            game.clone(),
        ];
        if runner_supports_hide_bot_windows() {
            args.push("-HideBotWindows".to_string());
            args.push(if hide_bot_windows {
                "true".to_string()
            } else {
                "false".to_string()
            });
        }

        // Zero-touch bot config heal: seed BetterGI defaults or backfill empty/stale
        // game_exe paths before launching so existing users are healed automatically.
        if game == "All" {
            let _ = crate::bot_config::sync_all_bot_game_paths_if_missing();
        } else if let Err(e) = crate::bot_config::ensure_bot_runtime_config_ready(&game) {
            let message = format!("Failed to prepare {game} config: {e}");
            if matches!(game.as_str(), "Arknights" | "Endfield" | "Nikke") {
                guard.finish(SlotOutcome {
                    exit_code: None,
                    message: message.clone(),
                    had_failure: true,
                });
                return Err(message);
            }
            events.emit_runner_log(RunnerLogEvent {
                line: message,
                stream: "stderr".to_string(),
                game: game.clone(),
            });
        }

        // Mandatory crash-safe display/language switch for single-game runs (also guards
        // against Stop/kill or custom runner scripts; `"All"` switches per-game inside
        // run_gacha_dailies.ps1 with a post-run safety-net restore below).
        let env_guard = if game != "All" {
            match crate::game_registry::BotEnvGuard::enter(&game) {
                Ok(g) => {
                    if let Some(summary) = g.applied_summary() {
                        events.emit_runner_log(RunnerLogEvent {
                            line: format!(
                                "[Halcyon] Switched {game} to {summary} for bot run (will restore afterward)"
                            ),
                            stream: "stdout".to_string(),
                            game: game.clone(),
                        });
                    }
                    Some(g)
                }
                Err(e) => {
                    events.emit_runner_log(RunnerLogEvent {
                        line: format!(
                            "[Halcyon] Warning applying bot display/language profile for {game}: {e}"
                        ),
                        stream: "stderr".to_string(),
                        game: game.clone(),
                    });
                    None
                }
            }
        } else {
            None
        };

        let run_started_at = std::time::SystemTime::now();
        let mut child = match hidden_cmd(pwsh)
            .args(&args)
            .current_dir(&root_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
        {
            Ok(child) => child,
            Err(e) => {
                drop(env_guard);
                let msg = format!("Failed to launch runner: {e}");
                guard.finish(SlotOutcome {
                    exit_code: None,
                    message: msg.clone(),
                    had_failure: true,
                });
                return Err(msg);
            }
        };

        let pid = child.id();
        if !guard.attach_process(pid, None) {
            // A stop landed before the pid was published; nobody else can kill this child.
            kill_process_tree(pid);
            let _ = child.kill();
            let _ = child.wait();
            drop(env_guard);
            return Err("Run stopped by user".to_string());
        }
        let hider_guard = if hide_bot_windows {
            Some(spawn_bot_window_hider(pid, &game))
        } else {
            None
        };
        let run_info = ActiveRun {
            pid,
            game: game.clone(),
            started_at,
        };

        events.emit_runner_state(RunnerStateEvent {
            running: true,
            game: Some(game.clone()),
            exit_code: None,
            message: Some(format!("Started {game} dailies")),
        });
        guard.announce();

        if let Some(stdout) = child.stdout.take() {
            let events_out = events.clone();
            let game_out = game.clone();
            thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines().map_while(Result::ok) {
                    events_out.emit_runner_log(RunnerLogEvent {
                        line,
                        stream: "stdout".to_string(),
                        game: game_out.clone(),
                    });
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let events_err = events.clone();
            let game_err = game.clone();
            thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().map_while(Result::ok) {
                    events_err.emit_runner_log(RunnerLogEvent {
                        line,
                        stream: "stderr".to_string(),
                        game: game_err.clone(),
                    });
                }
            });
        }

        guard.set_fallback(SlotOutcome {
            exit_code: None,
            message: format!("Lost track of the {game} dailies runner"),
            had_failure: true,
        });
        let waiter = thread::Builder::new()
            .name("halcyon-dailies-wait".to_string())
            .spawn(move || {
                let _awake_guard = crate::win32_native::AwakeGuard::acquire();
                let hider_guard = hider_guard;
                let env_guard = env_guard;
                let exit_code = child.wait().ok().and_then(|s| s.code());
                drop(hider_guard);
                guard.detach_process(pid);
                if let Some(eg) = env_guard {
                    let _ = eg.restore_now();
                } else if game == "All" {
                    // Safety net if `"All"` was stopped/killed mid-game before PS finally ran.
                    let _ = crate::game_registry::restore_all_bot_envs_sync(true);
                }
                invalidate_environment_scan_cache();
                if guard.is_cancelled() {
                    // Stopped by the user: report it as such and skip the failure webhook.
                    return;
                }
                let finish_msg = match exit_code {
                    Some(0) => format!("{game} dailies completed"),
                    Some(c) => format!("{game} dailies exited with code {c}"),
                    None => format!("{game} dailies stopped"),
                };
                guard.finish(SlotOutcome {
                    exit_code,
                    message: finish_msg.clone(),
                    had_failure: exit_code != Some(0),
                });
                crate::discord_webhook::notify_run_finished_with_start_async(
                    game,
                    exit_code,
                    finish_msg,
                    Some(run_started_at),
                );
            });
        if let Err(e) = waiter {
            // The waiter closure (and the guard in it) is gone; do not leave an orphaned bot.
            kill_process_tree(pid);
            return Err(format!("Failed to monitor runner: {e}"));
        }

        Ok(run_info)
    }
}

/// Stop the active automation — a daily run *or* a routine — through the shared slot.
/// The owning worker releases the slot (and emits `running: false`) after its teardown.
pub fn stop_dailies_internal(runner: &RunnerState) -> Result<(), String> {
    runner.slot.request_stop();
    Ok(())
}

/// The `-CleanupOnly` result document, keys in the script's order.
#[derive(Serialize)]
struct CleanupReport<'a> {
    mode: &'static str,
    timestamp: &'a str,
    /// Always an array (the script emitted `null` / `{}` / a bare string for 0 / 1 entries).
    stopped: Vec<String>,
    count: usize,
    exit_code: i32,
    /// Matched processes Windows refused to end (elevated); omitted when empty.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    denied: Vec<String>,
}

fn format_cleanup_report(report: &crate::win32_native::TerminateReport, timestamp: &str) -> String {
    let doc = CleanupReport {
        mode: "cleanup",
        timestamp,
        stopped: report.stopped.iter().map(ToString::to_string).collect(),
        count: report.stopped.len(),
        exit_code: 0,
        denied: report.denied.iter().map(ToString::to_string).collect(),
    };
    serde_json::to_string_pretty(&doc).unwrap_or_default()
}

/// Close every leftover game / bot / emulator process (the runner script's `-CleanupOnly`
/// list). Native Toolhelp32 + TerminateProcess in-process; the script runs only if the
/// process list is unavailable.
pub fn cleanup_processes_sync() -> Result<String, String> {
    match crate::win32_native::terminate_processes_by_stem(
        crate::win32_native::GLOBAL_CLEANUP_PROCS,
        crate::win32_native::PROTECTED_PROCS,
    ) {
        Ok(report) => Ok(format_cleanup_report(&report, &now_iso_like())),
        Err(_) => cleanup_processes_via_script(),
    }
}

fn cleanup_processes_via_script() -> Result<String, String> {
    let script_path = crate::setup_manager::runner_script_path();
    let root_dir = crate::setup_manager::automation_root_dir();
    if script_path.exists() {
        let _ = crate::setup_manager::ensure_workspace_scaffold(&root_dir);
    }
    if !script_path.exists() {
        return Err(format!("Runner script not found at {}", script_path.display()));
    }
    let pwsh = resolve_pwsh();
    let script_str = script_path.to_string_lossy().to_string();
    let out = hidden_cmd(pwsh)
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            &script_str,
            "-CleanupOnly",
        ])
        .current_dir(&root_dir)
        .output()
        .map_err(|e| format!("Cleanup failed: {e}"))?;

    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn parse_schedule_from_xml(xml: &str) -> (String, String, String, String, Option<String>) {
    let mut mode = "manual".to_string();
    let mut time = "04:00".to_string();

    if let Some(trig_start) = xml.find("<Triggers") {
        let slice = &xml[trig_start..];
        let trig_end = slice.find("</Triggers>").unwrap_or(slice.len());
        let triggers = &slice[..trig_end];

        if let Some(cal_idx) = triggers.find("<CalendarTrigger") {
            let cal_slice = &triggers[cal_idx..];
            let cal_end = cal_slice
                .find("</CalendarTrigger>")
                .unwrap_or(cal_slice.len());
            let cal_block = &cal_slice[..cal_end];
            if !cal_block.contains("<Enabled>false</Enabled>")
                && !cal_block.contains("<Enabled>False</Enabled>")
            {
                mode = "daily".to_string();
                if let Some(sb_start) = cal_block.find("<StartBoundary>") {
                    let after = &cal_block[sb_start + "<StartBoundary>".len()..];
                    if let Some(sb_end) = after.find("</StartBoundary>") {
                        let boundary = after[..sb_end].trim();
                        if let Some(t_pos) = boundary.find('T') {
                            if let Some(parsed) =
                                boundary[t_pos + 1..].get(..5).and_then(parse_hhmm)
                            {
                                time = parsed;
                            }
                        }
                    }
                }
            }
        } else if let Some(logon_idx) = triggers.find("<LogonTrigger") {
            let logon_slice = &triggers[logon_idx..];
            let logon_end = logon_slice
                .find("</LogonTrigger>")
                .unwrap_or(logon_slice.len());
            let logon_block = &logon_slice[..logon_end];
            if !logon_block.contains("<Enabled>false</Enabled>")
                && !logon_block.contains("<Enabled>False</Enabled>")
            {
                mode = "logon".to_string();
            }
        }
    }

    let state = if crate::bot_config::is_task_xml_enabled(xml) {
        "Ready".to_string()
    } else {
        "Disabled".to_string()
    };

    let (target_kind, routine_id) = parse_schedule_target_from_xml(xml);

    (mode, time, state, target_kind, routine_id)
}

fn parse_schedule_target_from_xml(xml: &str) -> (String, Option<String>) {
    let Some(args_start) = xml.find("<Arguments>") else {
        return ("sequence".to_string(), None);
    };
    let after = &xml[args_start + "<Arguments>".len()..];
    let Some(args_end) = after.find("</Arguments>") else {
        return ("sequence".to_string(), None);
    };
    let raw_args = after[..args_end]
        .replace("&quot;", "\"")
        .replace("&amp;", "&");
    let Some(flag_idx) = raw_args.find("--run-routine") else {
        return ("sequence".to_string(), None);
    };
    let rest = raw_args[flag_idx + "--run-routine".len()..].trim_start();
    let rest = rest.strip_prefix('=').unwrap_or(rest).trim_start();
    let id = if let Some(quoted) = rest.strip_prefix('"') {
        quoted.split('"').next().unwrap_or("")
    } else {
        rest.split_whitespace().next().unwrap_or("")
    };
    let id = id.trim();
    if !id.is_empty() && crate::routines::is_schedulable_routine_id(id) {
        ("routine".to_string(), Some(id.to_string()))
    } else {
        ("sequence".to_string(), None)
    }
}

fn build_schedule_task_xml(
    mode: &str,
    clean_time: &str,
    exec_cmd: &str,
    exec_args: &str,
    root_dir: &str,
    description: &str,
    elevated: bool,
) -> String {
    let trigger_xml = if mode == "daily" {
        format!(
            r#"    <CalendarTrigger>
      <StartBoundary>2025-01-01T{clean_time}:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay>
        <DaysInterval>1</DaysInterval>
      </ScheduleByDay>
    </CalendarTrigger>"#
        )
    } else {
        r#"    <LogonTrigger>
      <Enabled>true</Enabled>
    </LogonTrigger>"#
            .to_string()
    };

    let run_level = if elevated {
        "HighestAvailable"
    } else {
        "LeastPrivilege"
    };
    let cmd_xml = crate::bot_config::xml_escape(exec_cmd);
    let args_xml = crate::bot_config::xml_escape(exec_args);
    let workdir_xml = crate::bot_config::xml_escape(root_dir);
    let desc_xml = crate::bot_config::xml_escape(description);

    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>{desc_xml}</Description>
  </RegistrationInfo>
  <Triggers>
{trigger_xml}
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>{run_level}</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <ExecutionTimeLimit>PT4H</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{cmd_xml}</Command>
      <Arguments>{args_xml}</Arguments>
      <WorkingDirectory>{workdir_xml}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>"#
    )
}

pub fn get_schedule_sync() -> ScheduleInfo {
    // Fast native path (~20-35ms): query Task Scheduler XML directly via schtasks.exe
    let found = crate::bot_config::schtasks_query_xml(TASK_NAME)
        .map(|xml| (TASK_NAME, xml))
        .or_else(|| {
            crate::bot_config::schtasks_query_xml(LEGACY_TASK_NAME)
                .map(|xml| (LEGACY_TASK_NAME, xml))
        });

    let Some((_active_name, xml)) = found else {
        return ScheduleInfo {
            exists: false,
            mode: "manual".to_string(),
            time: "04:00".to_string(),
            state: "Not registered".to_string(),
            next_run: None,
            target_kind: "sequence".to_string(),
            routine_id: None,
        };
    };

    let (mode, time, state, target_kind, routine_id) = parse_schedule_from_xml(&xml);

    ScheduleInfo {
        exists: true,
        mode,
        time,
        state,
        next_run: None,
        target_kind,
        routine_id,
    }
}

pub fn set_schedule_sync(
    mode: String,
    time: String,
    target_kind: Option<String>,
    routine_id: Option<String>,
) -> Result<ScheduleInfo, String> {
    let clean_mode = match mode.as_str() {
        "daily" | "logon" | "manual" => mode.as_str(),
        _ => return Err(format!("Invalid schedule mode: {mode}")),
    };

    let clean_target_kind = match target_kind.as_deref().unwrap_or("sequence") {
        "sequence" => "sequence",
        "routine" => "routine",
        other => return Err(format!("Invalid schedule target kind: {other}")),
    };

    // A daily trigger needs a real 24-hour time; logon/manual ignore it.
    let clean_time = match parse_hhmm(&time) {
        Some(t) => t,
        None if clean_mode == "daily" => {
            return Err(format!(
                "Invalid schedule time '{time}'. Use 24-hour HH:MM between 00:00 and 23:59."
            ));
        }
        None => "04:00".to_string(),
    };

    // If user chose Manual only, check cheaply via schtasks.exe (~20ms) and avoid PowerShell/UAC when not needed
    if clean_mode == "manual" {
        let has_primary = crate::bot_config::schtasks_task_exists(TASK_NAME);
        let has_legacy = crate::bot_config::schtasks_task_exists(LEGACY_TASK_NAME);
        if !has_primary && !has_legacy {
            return Ok(ScheduleInfo {
                exists: false,
                mode: "manual".to_string(),
                time: "04:00".to_string(),
                state: "Not registered".to_string(),
                next_run: None,
                target_kind: "sequence".to_string(),
                routine_id: None,
            });
        }

        let mut needs_uac = false;
        if has_primary && crate::bot_config::schtasks_delete_task(TASK_NAME).is_err() {
            needs_uac = true;
        }
        if has_legacy && crate::bot_config::schtasks_delete_task(LEGACY_TASK_NAME).is_err() {
            needs_uac = true;
        }
        if !needs_uac {
            return Ok(ScheduleInfo {
                exists: false,
                mode: "manual".to_string(),
                time: "04:00".to_string(),
                state: "Not registered".to_string(),
                next_run: None,
                target_kind: "sequence".to_string(),
                routine_id: None,
            });
        }

        let remove_script = format!(
            r#"$ErrorActionPreference = 'Stop'
foreach ($name in @('{TASK_NAME}', '{LEGACY_TASK_NAME}')) {{
    $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($t) {{
        Unregister-ScheduledTask -TaskName $name -Confirm:$false
    }}
}}
"#
        );

        crate::bot_config::run_elevated_powershell(
            &remove_script,
            "halcyon_schedule",
            "Administrator approval was cancelled. Approve the UAC prompt to clear the Windows schedule.",
        )?;

        return Ok(get_schedule_sync());
    }

    let root_dir_raw = crate::setup_manager::automation_root_dir()
        .to_string_lossy()
        .to_string();
    let is_elevated = crate::installer::is_current_process_elevated();

    let (exec_cmd, exec_args, work_dir, description, validated_routine_id) =
        if clean_target_kind == "routine" {
            let rid = routine_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Select a routine to run on this schedule.".to_string())?
                .to_string();
            if !crate::routines::is_schedulable_routine_id(&rid) {
                return Err(format!(
                    "Routine ID '{}' contains characters that cannot be scheduled.",
                    escape_ps_single_quoted(&rid)
                ));
            }
            let routines = crate::routines::load_routines_sync()?;
            let routine = routines
                .iter()
                .find(|r| r.id == rid)
                .ok_or_else(|| format!("Routine '{rid}' was not found."))?;
            let exe = crate::installer::preferred_halcyon_exe()
                .to_string_lossy()
                .to_string();
            let args = format!(r#"--run-routine "{rid}""#);
            let desc = format!("Runs Halcyon routine '{}' automatically.", routine.name);
            (exe, args, root_dir_raw.clone(), desc, Some(rid))
        } else {
            let runner_script_raw = crate::setup_manager::runner_script_path()
                .to_string_lossy()
                .to_string();
            let pwsh_exe = resolve_pwsh().to_string();
            let args = format!(
                r#"-NoProfile -ExecutionPolicy Bypass -File "{runner_script_raw}" -Game All"#
            );
            (
                pwsh_exe,
                args,
                root_dir_raw.clone(),
                "Runs configured gacha dailies via Halcyon.".to_string(),
                None,
            )
        };

    // Fast native path (~30ms, zero PowerShell cold-start): register task via schtasks.exe /XML.
    // Uses HighestAvailable when already elevated, or LeastPrivilege when non-elevated (no UAC).
    // If an existing admin-owned task denies overwrite, fall back to run_elevated_powershell below.
    let xml = build_schedule_task_xml(
        clean_mode,
        &clean_time,
        &exec_cmd,
        &exec_args,
        &work_dir,
        &description,
        is_elevated,
    );
    if crate::bot_config::schtasks_create_from_xml(TASK_NAME, &xml).is_ok() {
        if crate::bot_config::schtasks_task_exists(LEGACY_TASK_NAME) {
            let _ = crate::bot_config::schtasks_delete_task(LEGACY_TASK_NAME);
        }
        return Ok(ScheduleInfo {
            exists: true,
            mode: clean_mode.to_string(),
            time: clean_time,
            state: "Ready".to_string(),
            next_run: None,
            target_kind: clean_target_kind.to_string(),
            routine_id: validated_routine_id,
        });
    }

    let trigger_block = match clean_mode {
        "daily" => format!(r#"$trigger = New-ScheduledTaskTrigger -Daily -At '{clean_time}'"#),
        _ => r#"$trigger = New-ScheduledTaskTrigger -AtLogOn"#.to_string(),
    };

    let action_args = ps_single_quoted(&exec_args);
    let root_dir_lit = ps_single_quoted(&work_dir);
    let desc_lit = ps_single_quoted(&description);
    let exec_block = if clean_target_kind == "routine" {
        let exe_lit = ps_single_quoted(&exec_cmd);
        format!("$execPath = {exe_lit}")
    } else {
        "$execPath = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) { 'pwsh.exe' } else { 'powershell.exe' }".to_string()
    };
    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
{exec_block}
$action = New-ScheduledTaskAction -Execute $execPath -Argument {action_args} -WorkingDirectory {root_dir_lit}
{trigger_block}
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4) -StartWhenAvailable
Register-ScheduledTask -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -Description {desc_lit} | Out-Null
$legacy = Get-ScheduledTask -TaskName '{LEGACY_TASK_NAME}' -ErrorAction SilentlyContinue
if ($legacy) {{
    Unregister-ScheduledTask -TaskName '{LEGACY_TASK_NAME}' -Confirm:$false -ErrorAction SilentlyContinue
}}
"#
    );

    crate::bot_config::run_elevated_powershell(
        &script,
        "halcyon_schedule",
        "Administrator approval was cancelled. Approve the UAC prompt to update the Windows schedule.",
    )?;

    Ok(get_schedule_sync())
}

/* ===========================
   HALCYON SELF-UPDATE CHECK
=========================== */

pub const HALCYON_DISPLAY_VERSION: &str = "0.7.2";

const HALCYON_BUNDLED_NOTES: &str = r#"### Highlights
- **Arknights (MAA v6):** Native read-modify-write sync for `config/gui.new.json`, exact v6 `ClientType` enum mapping (`YoStarEN → EN`, etc.), automatic PC client launch (`ConnectSettings.Config = "PC"`, `StartPcClient`, `PcClientPath`, `RunDirectly`), `TaskChainError` failure tracking, `OverrideGuard` backup/restore, and pre-run config self-healing.
- **Endfield (MaaEnd):** Unattended `--autostart --instance Halcyon --quit-after-run` CLI launch, `__MXU_PRETASK__LaunchGamePC` pretask with automatic `Launcher.exe` discovery, and `CloseGamePC` sync.
- **NIKKE (NKAS):** Headless one-shot `toolkit\python.exe` execution (instead of opening the idle WebUI), automatic `LauncherPath` discovery, safe `"intl"`/`"hmt"` client mapping, and clean `WhenTaskQueueEmpty = "close_game"` exit.
- **Routines & Runner v15:** Routine "Leave open" steps now temporarily override native post-run close actions for MAA, MaaEnd, and NKAS; corrupt bot configs are preserved with explicit errors instead of being silently overwritten; `run_gacha_dailies.ps1` auto-upgrades to v15.
- **ZZZ Profile Polish:** Updated **Genesis Flare** attribute tint to azure blue (`#52a4ff`) with its 4-point star flame glyph."#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct HalcyonUpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub error: Option<String>,
}

/// Precedence key for a release tag. Compares the numeric core first, then puts a final
/// release above every pre-release of the same core (`0.6.0-rc1 < 0.6.0`), so the derived
/// `Ord` is a total preorder over any input string.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct SemverKey {
    /// `major.minor.patch.build`; missing or non-numeric parts are 0.
    pub core: (u64, u64, u64, u64),
    pub pre: SemverPre,
}

/// Variant order is precedence: any pre-release sorts below the release.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum SemverPre {
    /// Dot-separated identifiers, compared left to right; with equal leading identifiers the
    /// longer list wins (`alpha < alpha.1`), as in SemVer 2.0 §11.4.
    Pre(Vec<SemverIdent>),
    Release,
}

/// A numeric identifier sorts below an alphanumeric one (SemVer §11.4.3). Alphanumeric
/// identifiers compare in natural order (`rc2 < rc10`), not SemVer's plain ASCII order, so
/// an unpadded release-candidate counter still sorts the way it reads.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum SemverIdent {
    Numeric(u64),
    Alphanumeric(Vec<NaturalChunk>),
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum NaturalChunk {
    Number(u64),
    Text(String),
}

/// Digits as a number, saturating instead of failing on overflow; "" is 0.
fn saturating_digits(digits: &str) -> u64 {
    digits
        .bytes()
        .fold(0u64, |n, d| n.saturating_mul(10).saturating_add(u64::from(d - b'0')))
}

fn semver_ident(raw: &str) -> SemverIdent {
    if !raw.is_empty() && raw.bytes().all(|b| b.is_ascii_digit()) {
        return SemverIdent::Numeric(saturating_digits(raw));
    }
    let lower = raw.to_ascii_lowercase();
    let mut chunks = Vec::new();
    let mut rest = lower.as_str();
    while let Some(first) = rest.chars().next() {
        let is_digit = first.is_ascii_digit();
        let end = rest
            .find(|c: char| c.is_ascii_digit() != is_digit)
            .unwrap_or(rest.len());
        let (chunk, tail) = rest.split_at(end);
        chunks.push(if is_digit {
            NaturalChunk::Number(saturating_digits(chunk))
        } else {
            NaturalChunk::Text(chunk.to_string())
        });
        rest = tail;
    }
    SemverIdent::Alphanumeric(chunks)
}

/// Parse a version tag such as `v0.6.0`, `0.6.0-rc1`, `1.0.0-beta.2+build.7` or `1.2.3.4`.
///
/// Build metadata (`+…`) is ignored; the pre-release is everything after the first `-`, or
/// a letter-led suffix glued to a core part (`1.0.0rc1`). Never fails: unparseable input
/// yields a key with zero core parts.
pub fn parse_semver_tuple(v: &str) -> SemverKey {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let clean = clean.split_once('+').map_or(clean, |(before, _)| before);
    let (core_str, mut pre_str) = match clean.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (clean, None),
    };

    let mut core = [0u64; 4];
    let mut offset = 0usize;
    for (slot, part) in core.iter_mut().zip(core_str.split('.')) {
        let digits_end = part.find(|c: char| !c.is_ascii_digit()).unwrap_or(part.len());
        *slot = saturating_digits(&part[..digits_end]);
        if pre_str.is_none() && part[digits_end..].starts_with(|c: char| c.is_ascii_alphabetic()) {
            pre_str = Some(&core_str[offset + digits_end..]);
            break;
        }
        offset += part.len() + 1;
    }

    let pre = match pre_str.map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => SemverPre::Pre(p.split('.').map(semver_ident).collect()),
        None => SemverPre::Release,
    };
    SemverKey {
        core: (core[0], core[1], core[2], core[3]),
        pre,
    }
}

fn fetch_halcyon_release_json() -> Option<serde_json::Value> {
    (|| {
        if let Ok(resp) = crate::http_client::get(
            "https://api.github.com/repos/halcyonhub/Halcyon/releases/latest",
            &[
                ("Accept", "application/vnd.github+json"),
                ("User-Agent", "Halcyon-Hub"),
            ],
            10,
        ) {
            if (200..300).contains(&resp.status) {
                let raw = resp.text_lossy();
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(raw.trim()) {
                    if json.get("tag_name").and_then(|v| v.as_str()).is_some() {
                        return Some(json);
                    }
                }
            }
        }

        // Fallback for private repositories when GitHub CLI is authenticated locally
        if let Ok(o) = hidden_cmd("gh")
            .args(["api", "repos/halcyonhub/Halcyon/releases/latest"])
            .output()
        {
            if o.status.success() {
                let raw = String::from_utf8_lossy(&o.stdout);
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(raw.trim()) {
                    if json.get("tag_name").and_then(|v| v.as_str()).is_some() {
                        return Some(json);
                    }
                }
            }
        }

        None
    })()
    .or_else(|| fetch_release_json_via_expanded_assets(HALCYON_GITHUB_REPO))
}

const HALCYON_GITHUB_REPO: &str = "halcyonhub/Halcyon";

fn build_halcyon_update_info_from_release(
    current: &str,
    release: Option<GhRelease>,
) -> HalcyonUpdateInfo {
    let fallback_url = format!("https://github.com/{HALCYON_GITHUB_REPO}/releases");
    let bundled_notes = Some(HALCYON_BUNDLED_NOTES.to_string());

    let Some(rel) = release else {
        return HalcyonUpdateInfo {
            current_version: current.to_string(),
            latest_version: Some(current.to_string()),
            update_available: false,
            release_url: fallback_url,
            release_notes: bundled_notes,
            published_at: None,
            error: None,
        };
    };

    let Some(tag) = rel.tag_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        return HalcyonUpdateInfo {
            current_version: current.to_string(),
            latest_version: Some(current.to_string()),
            update_available: false,
            release_url: fallback_url,
            release_notes: bundled_notes,
            published_at: None,
            error: None,
        };
    };

    let latest = tag.trim_start_matches(['v', 'V']).to_string();
    let update_available = parse_semver_tuple(&latest) > parse_semver_tuple(current);
    let release_url = rel
        .html_url
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(fallback_url);
    let release_notes = rel
        .body
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or(bundled_notes);

    HalcyonUpdateInfo {
        current_version: current.to_string(),
        latest_version: Some(latest),
        update_available,
        release_url,
        release_notes,
        published_at: rel.published_at,
        error: None,
    }
}

pub fn check_halcyon_update_sync() -> HalcyonUpdateInfo {
    let release = fetch_halcyon_release_json()
        .and_then(|json| serde_json::from_value::<GhRelease>(json).ok())
        .filter(|rel| rel.tag_name.as_deref().is_some_and(|s| !s.trim().is_empty()))
        .or_else(|| fetch_release_via_atom_fallback(HALCYON_GITHUB_REPO));

    build_halcyon_update_info_from_release(HALCYON_DISPLAY_VERSION, release)
}

/// What a self-update attempt ended with. Only [`SelfUpdateOutcome::Launched`] means the
/// installer is running and waiting for Halcyon to exit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SelfUpdateOutcome {
    Launched(String),
    Cancelled(String),
}

impl SelfUpdateOutcome {
    /// Whether Halcyon must now exit so the launched installer can replace `halcyon.exe`.
    pub fn requires_exit(&self) -> bool {
        matches!(self, SelfUpdateOutcome::Launched(_))
    }

    pub fn into_message(self) -> String {
        match self {
            SelfUpdateOutcome::Launched(msg) | SelfUpdateOutcome::Cancelled(msg) => msg,
        }
    }
}

/* ===========================
   STREAMING SHA-256
=========================== */

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// Incremental SHA-256 (FIPS 180-4) so multi-megabyte installers hash in fixed memory.
struct Sha256 {
    state: [u32; 8],
    block: [u8; 64],
    block_len: usize,
    total_len: u64,
}

impl Sha256 {
    fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
                0x5be0cd19,
            ],
            block: [0; 64],
            block_len: 0,
            total_len: 0,
        }
    }

    fn compress(state: &mut [u32; 8], chunk: &[u8]) {
        let mut w = [0u32; 64];
        for (i, word) in chunk.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (slot, v) in state.iter_mut().zip([a, b, c, d, e, f, g, h]) {
            *slot = slot.wrapping_add(v);
        }
    }

    fn update(&mut self, mut data: &[u8]) {
        self.total_len = self.total_len.wrapping_add(data.len() as u64);
        if self.block_len > 0 {
            let take = (64 - self.block_len).min(data.len());
            self.block[self.block_len..self.block_len + take].copy_from_slice(&data[..take]);
            self.block_len += take;
            data = &data[take..];
            if self.block_len < 64 {
                return;
            }
            let block = self.block;
            Self::compress(&mut self.state, &block);
            self.block_len = 0;
        }
        let mut chunks = data.chunks_exact(64);
        for chunk in &mut chunks {
            Self::compress(&mut self.state, chunk);
        }
        let rest = chunks.remainder();
        self.block[..rest.len()].copy_from_slice(rest);
        self.block_len = rest.len();
    }

    fn finalize(mut self) -> [u8; 32] {
        let bit_len = self.total_len.wrapping_mul(8);
        self.update(&[0x80]);
        while self.block_len != 56 {
            self.update(&[0]);
        }
        self.update(&bit_len.to_be_bytes());
        let mut out = [0u8; 32];
        for (i, word) in self.state.iter().enumerate() {
            out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }
}

fn sha256_file(path: &Path) -> Result<[u8; 32], String> {
    let mut file =
        fs::File::open(path).map_err(|e| format!("Failed to open {} for hashing: {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed to hash {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize())
}

fn sha256_hex(digest: &[u8; 32]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn parse_sha256_hex(s: &str) -> Option<[u8; 32]> {
    let s = s.trim();
    if s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

/// A published SHA-256 for the installer, and where it came from.
#[derive(Debug, Clone, PartialEq, Eq)]
struct PublishedDigest {
    sha256: [u8; 32],
    source: String,
}

/// GitHub's own per-asset `digest` (`"sha256:<hex>"`). `Ok(None)` when absent/null or for a
/// non-SHA-256 algorithm; `Err` when it claims SHA-256 but is malformed.
fn asset_api_digest(asset: &serde_json::Value) -> Result<Option<PublishedDigest>, String> {
    let Some(raw) = asset.get("digest").and_then(|v| v.as_str()) else {
        return Ok(None);
    };
    let Some((algo, hex)) = raw.trim().split_once(':') else {
        return Err(format!("Unrecognized release asset digest: {raw}"));
    };
    if !algo.eq_ignore_ascii_case("sha256") {
        return Ok(None);
    }
    parse_sha256_hex(hex)
        .map(|sha256| {
            Some(PublishedDigest {
                sha256,
                source: "GitHub asset digest".to_string(),
            })
        })
        .ok_or_else(|| format!("Malformed SHA-256 release asset digest: {raw}"))
}

/// SHA-256 for `file_name` in `sha256sum`-style text (`<hex>  [*]<name>` lines), the
/// release notes, or a bare single-hash `.sha256` file (`allow_bare`).
fn find_sha256_for_file(text: &str, file_name: &str, allow_bare: bool) -> Option<[u8; 32]> {
    let wanted = file_name.to_ascii_lowercase();
    let mut bare: Vec<[u8; 32]> = Vec::new();
    for line in text.lines() {
        let tokens: Vec<&str> = line
            .split(|c: char| c.is_whitespace() || c == '|' || c == '`' || c == ':' || c == '=')
            .filter(|t| !t.is_empty())
            .collect();
        let Some(hash) = tokens.iter().find_map(|t| parse_sha256_hex(t)) else {
            continue;
        };
        let names_file = tokens.iter().any(|t| {
            let t = t.trim_start_matches('*').trim_matches(['(', ')', '"', '\'', '[', ']']);
            t.eq_ignore_ascii_case(&wanted)
        });
        if names_file {
            return Some(hash);
        }
        if tokens.len() == 1 {
            bare.push(hash);
        }
    }
    (allow_bare && bare.len() == 1).then(|| bare[0])
}

/// Find the installer's published SHA-256: GitHub's asset `digest`, then a checksum in the
/// release notes, then a `<installer>.sha256` / `SHA256SUMS` asset. `Ok(None)` only when
/// the release publishes none of these.
fn published_installer_digest(
    release: &serde_json::Value,
    asset: Option<&serde_json::Value>,
    asset_name: &str,
    headers: &[(&str, &str)],
) -> Result<Option<PublishedDigest>, String> {
    if let Some(asset) = asset {
        if let Some(found) = asset_api_digest(asset)? {
            return Ok(Some(found));
        }
    }
    if let Some(body) = release.get("body").and_then(|v| v.as_str()) {
        if let Some(sha256) = find_sha256_for_file(body, asset_name, false) {
            return Ok(Some(PublishedDigest {
                sha256,
                source: "release notes".to_string(),
            }));
        }
    }
    let per_file = format!("{asset_name}.sha256").to_ascii_lowercase();
    let checksum_asset = release
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets.iter().find_map(|a| {
                let name = a.get("name")?.as_str()?.to_ascii_lowercase();
                let per_file_match = name == per_file;
                let sums = matches!(
                    name.as_str(),
                    "sha256sums" | "sha256sums.txt" | "checksums.txt" | "checksums.sha256"
                );
                (per_file_match || sums).then(|| {
                    let url = a.get("browser_download_url")?.as_str()?.to_string();
                    Some((name, url, per_file_match))
                })?
            })
        });
    let Some((name, url, per_file_match)) = checksum_asset else {
        return Ok(None);
    };
    let resp = crate::http_client::get(&url, headers, 20)
        .map_err(|e| format!("Could not download the published checksum {name}: {e}"))?;
    if !(200..300).contains(&resp.status) {
        return Err(format!(
            "Could not download the published checksum {name} (HTTP {})",
            resp.status
        ));
    }
    find_sha256_for_file(&resp.text_lossy(), asset_name, per_file_match)
        .map(|sha256| Some(PublishedDigest { sha256, source: name.clone() }))
        .ok_or_else(|| format!("Published checksum {name} has no SHA-256 for {asset_name}"))
}

/// Check a downloaded installer against its published digest. `Ok(true)` when verified,
/// `Ok(false)` when nothing was published, `Err` on mismatch.
fn verify_installer_digest(path: &Path, expected: Option<&PublishedDigest>) -> Result<bool, String> {
    let Some(expected) = expected else {
        return Ok(false);
    };
    let actual = sha256_file(path)?;
    if actual != expected.sha256 {
        return Err(format!(
            "Downloaded Halcyon installer failed its integrity check ({} expects SHA-256 {}, got {}). The file was discarded.",
            expected.source,
            sha256_hex(&expected.sha256),
            sha256_hex(&actual)
        ));
    }
    Ok(true)
}

pub fn install_halcyon_update_sync(
    events: Option<&EventSink>,
) -> Result<SelfUpdateOutcome, String> {
    const KEY: &str = "halcyon:self-update";
    const TITLE: &str = "Updating Halcyon";
    let _progress_guard = ProgressRunGuard::new(KEY);

    emit_progress(
        events,
        KEY,
        TITLE,
        "resolving",
        "Fetching latest Halcyon release from GitHub...",
        Some(PHASE_RESOLVE_START),
        0,
        None,
        0,
    );

    let json = fetch_halcyon_release_json()
        .ok_or_else(|| "Could not reach GitHub Releases to download the latest Halcyon installer.".to_string())?;

    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Latest GitHub release is missing a version tag.".to_string())?;
    let latest = tag.trim_start_matches(['v', 'V']).to_string();

    // Prefer the NSIS x64-setup.exe asset directly from the GitHub release payload.
    let matched_asset = json
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets
                .iter()
                .find(|a| {
                    a.get("name")
                        .and_then(|n| n.as_str())
                        .map(|n| n.to_ascii_lowercase().ends_with("x64-setup.exe"))
                        .unwrap_or(false)
                })
                .or_else(|| {
                    assets.iter().find(|a| {
                        a.get("name")
                            .and_then(|n| n.as_str())
                            .map(|n| n.to_ascii_lowercase().ends_with("-setup.exe"))
                            .unwrap_or(false)
                    })
                })
        });

    let asset_url = matched_asset
        .and_then(|a| a.get("browser_download_url"))
        .and_then(|u| u.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            format!(
                "https://github.com/halcyonhub/Halcyon/releases/download/v{latest}/Halcyon_{latest}_x64-setup.exe"
            )
        });
    let api_asset_url = matched_asset
        .and_then(|a| a.get("url"))
        .and_then(|u| u.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let asset_name = matched_asset
        .and_then(|a| a.get("name"))
        .and_then(|n| n.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Halcyon_{latest}_x64-setup.exe"));
    let asset_size_hint = matched_asset
        .and_then(|a| a.get("size"))
        .and_then(|v| v.as_u64())
        .filter(|&n| n > 0);

    let safe_ver: String = latest
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
        .collect();
    let installer_dir = std::env::temp_dir().join("HalcyonUpdate");
    let installer_path = installer_dir.join(format!("Halcyon_{safe_ver}_x64-setup.exe"));

    let ua = format!("Halcyon/{HALCYON_DISPLAY_VERSION}");
    let headers = [
        ("User-Agent", ua.as_str()),
        ("Accept", "application/octet-stream"),
    ];

    let dl_guard = crate::http_client::register_download_control_with_aliases(
        KEY,
        &[&format!("bot_update:{KEY}")],
    );
    let control = Some(dl_guard.control().as_ref());

    emit_progress(
        events,
        KEY,
        TITLE,
        "downloading",
        format!("Downloading Halcyon v{latest} installer..."),
        Some(PHASE_DOWNLOAD_START),
        0,
        asset_size_hint,
        0,
    );

    let mut last_emit = std::time::Instant::now()
        .checked_sub(std::time::Duration::from_millis(250))
        .unwrap_or_else(std::time::Instant::now);

    let mut on_progress = |downloaded: u64, total: Option<u64>, speed_bps: u64| {
        let now = std::time::Instant::now();
        let effective_total = total.or(asset_size_hint);
        if now.duration_since(last_emit).as_millis() < 120
            && effective_total.map(|t| downloaded < t).unwrap_or(true)
        {
            return;
        }
        last_emit = now;
        let pct = match effective_total.filter(|&t| t > 0) {
            Some(t) => Some(scale_phase_ratio(
                downloaded,
                t,
                PHASE_DOWNLOAD_START,
                PHASE_EXTRACT_END,
            )),
            None => Some(PHASE_DOWNLOAD_START),
        };
        let is_paused = control.is_some_and(|c| c.is_paused());
        emit_progress(
            events,
            KEY,
            TITLE,
            if is_paused { "paused" } else { "downloading" },
            if is_paused {
                format!("Paused — Halcyon v{latest} installer")
            } else {
                format!("Downloading Halcyon v{latest} installer...")
            },
            pct,
            downloaded,
            effective_total,
            if is_paused { 0 } else { speed_bps },
        );
    };

    let bytes_written = match crate::http_client::download_to_file_with_progress_hinted(
        &asset_url,
        &headers,
        &installer_path,
        300,
        control,
        asset_size_hint,
        &mut on_progress,
    ) {
        Ok(n) => n,
        Err(public_err) if crate::http_client::is_cancelled_err(&public_err) => {
            let _ = fs::remove_file(&installer_path);
            emit_progress(
                events,
                KEY,
                TITLE,
                "cancelled",
                "Update cancelled.",
                None,
                0,
                None,
                0,
            );
            return Ok(SelfUpdateOutcome::Cancelled("Update cancelled.".to_string()));
        }
        Err(public_err) => {
            // Private-repository fallback: try authenticated GitHub API asset download via `gh auth token`,
            // then fall back to `gh release download`.
            let gh_token = hidden_cmd("gh")
                .args(["auth", "token"])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .filter(|t| !t.is_empty());

            let auth_res = if let (Some(api_url), Some(token)) = (api_asset_url.as_deref(), gh_token.as_deref()) {
                let auth_header = format!("Bearer {token}");
                let auth_headers = [
                    ("User-Agent", ua.as_str()),
                    ("Accept", "application/octet-stream"),
                    ("Authorization", auth_header.as_str()),
                ];
                crate::http_client::download_to_file_with_progress_hinted(
                    api_url,
                    &auth_headers,
                    &installer_path,
                    300,
                    control,
                    asset_size_hint,
                    &mut on_progress,
                )
            } else {
                Err(public_err.clone())
            };

            match auth_res {
                Ok(n) => n,
                Err(auth_err) if crate::http_client::is_cancelled_err(&auth_err) => {
                    let _ = fs::remove_file(&installer_path);
                    emit_progress(
                        events,
                        KEY,
                        TITLE,
                        "cancelled",
                        "Update cancelled.",
                        None,
                        0,
                        None,
                        0,
                    );
                    return Ok(SelfUpdateOutcome::Cancelled("Update cancelled.".to_string()));
                }
                Err(_) => {
                    let _ = fs::create_dir_all(&installer_dir);
                    let gh_dl = hidden_cmd("gh")
                        .args([
                            "release",
                            "download",
                            tag,
                            "--repo",
                            "halcyonhub/Halcyon",
                            "--pattern",
                            &asset_name,
                            "--output",
                            &installer_path.to_string_lossy(),
                            "--clobber",
                        ])
                        .output();
                    match gh_dl {
                        Ok(o) if o.status.success() => fs::metadata(&installer_path)
                            .map(|m| m.len())
                            .map_err(|e| format!("Downloaded installer missing: {e}"))?,
                        _ => return Err(public_err),
                    }
                }
            }
        }
    };

    // Verify the downloaded payload is a real Windows PE executable (>= 1 MiB, MZ magic).
    let valid_pe = if bytes_written >= 1024 * 1024 {
        fs::File::open(&installer_path)
            .and_then(|mut f| {
                use std::io::Read;
                let mut magic = [0u8; 2];
                f.read_exact(&mut magic)?;
                Ok(magic == *b"MZ")
            })
            .unwrap_or(false)
    } else {
        false
    };

    if !valid_pe {
        let _ = fs::remove_file(&installer_path);
        return Err("Downloaded Halcyon installer was incomplete or invalid. Please retry or download from GitHub.".to_string());
    }

    // Integrity: every download path converges here, so the digest check covers the public,
    // authenticated-API and `gh release download` routes alike.
    let verified = published_installer_digest(&json, matched_asset, &asset_name, &headers)
        .and_then(|digest| verify_installer_digest(&installer_path, digest.as_ref()));
    let verified = match verified {
        Ok(v) => v,
        Err(e) => {
            let _ = fs::remove_file(&installer_path);
            emit_progress(events, KEY, TITLE, "error", e.clone(), None, 0, None, 0);
            return Err(e);
        }
    };

    emit_progress(
        events,
        KEY,
        TITLE,
        "installing",
        if verified {
            format!("Installer SHA-256 verified — launching Halcyon v{latest} installer...")
        } else {
            format!("Launching Halcyon v{latest} installer (no published checksum to verify)...")
        },
        Some(95),
        bytes_written,
        Some(bytes_written),
        0,
    );

    let target_exe = crate::installer::preferred_halcyon_exe()
        .to_string_lossy()
        .to_string();
    let my_pid = std::process::id().to_string();
    Command::new(&installer_path)
        .args(["--update-target", &target_exe, "--wait-pid", &my_pid])
        .spawn()
        .map_err(|e| format!("Failed to launch Halcyon v{latest} installer: {e}"))?;

    emit_progress(
        events,
        KEY,
        TITLE,
        "done",
        format!("Halcyon v{latest} installer launched — closing Halcyon to apply update."),
        Some(PHASE_DONE),
        bytes_written,
        Some(bytes_written),
        0,
    );

    Ok(SelfUpdateOutcome::Launched(format!(
        "Launching Halcyon v{latest} installer..."
    )))
}

#[cfg(test)]
mod monotonic_progress_tests {
    use super::*;

    #[test]
    fn phase_scaling_spans_exact_bounds() {
        assert_eq!(scale_phase_ratio(0, 1000, PHASE_DOWNLOAD_START, PHASE_DOWNLOAD_END), 6);
        assert_eq!(scale_phase_ratio(500, 1000, PHASE_DOWNLOAD_START, PHASE_DOWNLOAD_END), 34);
        assert_eq!(scale_phase_ratio(1000, 1000, PHASE_DOWNLOAD_START, PHASE_DOWNLOAD_END), 62);
        assert_eq!(scale_phase_ratio(2000, 1000, PHASE_DOWNLOAD_START, PHASE_DOWNLOAD_END), 62);
        assert_eq!(scale_phase_ratio(0, 0, PHASE_INSTALL_START, PHASE_INSTALL_END), 88);

        assert_eq!(scale_phase_percent(0, PHASE_EXTRACT_START, PHASE_EXTRACT_END), 62);
        assert_eq!(scale_phase_percent(50, PHASE_EXTRACT_START, PHASE_EXTRACT_END), 75);
        assert_eq!(scale_phase_percent(100, PHASE_EXTRACT_START, PHASE_EXTRACT_END), 88);

        // Large 64-bit byte counts must not overflow.
        let ten_gb = 10u64 * 1024 * 1024 * 1024;
        assert_eq!(scale_phase_ratio(ten_gb / 2, ten_gb, PHASE_DOWNLOAD_START, PHASE_DOWNLOAD_END), 34);
        assert_eq!(scale_phase_ratio(ten_gb, ten_gb, PHASE_DOWNLOAD_START, PHASE_DOWNLOAD_END), 62);
    }

    #[test]
    fn monotonic_guard_never_regresses_and_resets_between_runs() {
        let key = "test:monotonic:maa";
        {
            let _guard = ProgressRunGuard::new(key);
            assert_eq!(normalize_monotonic_progress(key, "checking", Some(PHASE_RESOLVE_START)), Some(2));
            assert_eq!(normalize_monotonic_progress(key, "downloading", Some(PHASE_DOWNLOAD_START)), Some(6));
            assert_eq!(normalize_monotonic_progress(key, "downloading", Some(42)), Some(42));
            // Pause or transient None must never regress or clear numeric progress.
            assert_eq!(normalize_monotonic_progress(key, "paused", Some(42)), Some(42));
            assert_eq!(normalize_monotonic_progress(key, "downloading", None), Some(42));
            // Fallback retry starting lower must clamp to the watermark.
            assert_eq!(normalize_monotonic_progress(key, "downloading", Some(10)), Some(42));
            assert_eq!(normalize_monotonic_progress(key, "extracting", Some(PHASE_EXTRACT_START)), Some(62));
            assert_eq!(normalize_monotonic_progress(key, "extracting", Some(0)), Some(62));
            assert_eq!(normalize_monotonic_progress(key, "extracting", Some(PHASE_EXTRACT_END)), Some(88));
            assert_eq!(normalize_monotonic_progress(key, "installing", Some(PHASE_INSTALL_START)), Some(88));
            assert_eq!(normalize_monotonic_progress(key, "installing", Some(PHASE_INSTALL_END)), Some(98));
            assert_eq!(normalize_monotonic_progress(key, "done", Some(PHASE_DONE)), Some(100));
        }

        // Subsequent run for the same key starts cleanly at 2%.
        {
            let _guard = ProgressRunGuard::new(key);
            assert_eq!(normalize_monotonic_progress(key, "checking", Some(PHASE_RESOLVE_START)), Some(2));
            assert_eq!(normalize_monotonic_progress(key, "downloading", Some(35)), Some(35));
            // Simulate early error return dropping the guard without "done".
        }

        // Retry after error also starts cleanly at 2%.
        {
            let _guard = ProgressRunGuard::new(key);
            assert_eq!(normalize_monotonic_progress(key, "checking", Some(PHASE_RESOLVE_START)), Some(2));
            assert_eq!(normalize_monotonic_progress(key, "cancelled", None), None);
        }
    }

    #[test]
    fn monotonic_guard_isolates_concurrent_keys() {
        let k1 = "test:monotonic:concurrent_a";
        let k2 = "test:monotonic:concurrent_b";
        let _g1 = ProgressRunGuard::new(k1);
        let _g2 = ProgressRunGuard::new(k2);

        assert_eq!(normalize_monotonic_progress(k1, "downloading", Some(55)), Some(55));
        assert_eq!(normalize_monotonic_progress(k2, "checking", Some(2)), Some(2));
        assert_eq!(normalize_monotonic_progress(k1, "extracting", Some(70)), Some(70));
        assert_eq!(normalize_monotonic_progress(k2, "downloading", Some(18)), Some(18));
    }

    #[test]
    fn warm_scan_environment_hits_cache_under_5ms() {
        invalidate_environment_scan_cache();
        let first = scan_environment_sync();
        assert_eq!(first.games.len(), 10);

        let t0 = Instant::now();
        let second = scan_environment_sync();
        let elapsed = t0.elapsed();
        assert_eq!(second.games.len(), first.games.len());
        assert_eq!(second.automation_root, first.automation_root);
        assert!(
            elapsed < Duration::from_millis(5),
            "warm scan_environment_sync took {:?}, expected < 5ms",
            elapsed
        );
    }
}

#[cfg(test)]
mod automation_slot_tests {
    use super::*;
    use crate::events::{CoreEvent, EventSubscription};
    use std::collections::HashMap;

    static KILLED: Mutex<Vec<u32>> = Mutex::new(Vec::new());

    fn record_kill(pid: u32) {
        KILLED.lock().unwrap_or_else(|e| e.into_inner()).push(pid);
    }

    fn killed(pid: u32) -> bool {
        KILLED.lock().unwrap_or_else(|e| e.into_inner()).contains(&pid)
    }

    fn runner() -> RunnerState {
        RunnerState {
            slot: Arc::new(AutomationSlot::with_killer(record_kill)),
        }
    }

    fn dailies(game: &str) -> ActiveRun {
        ActiveRun {
            pid: 0,
            game: game.to_string(),
            started_at: "t0".to_string(),
        }
    }

    fn routine_run(name: &str) -> (ActiveRun, ActiveRoutineRun) {
        (
            ActiveRun {
                pid: 0,
                game: format!("Routine: {name}"),
                started_at: "t0".to_string(),
            },
            ActiveRoutineRun {
                routine_id: format!("id-{name}"),
                routine_name: name.to_string(),
                started_at: "t0".to_string(),
                node_states: HashMap::new(),
            },
        )
    }

    fn drain(rx: &EventSubscription) -> Vec<CoreEvent> {
        let mut out = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            out.push(ev);
        }
        out
    }

    fn runner_stops(events: &[CoreEvent]) -> Vec<RunnerStateEvent> {
        events
            .iter()
            .filter_map(|e| match e {
                CoreEvent::RunnerState(s) if !s.running => Some(s.clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn dailies_and_routines_share_one_exclusive_slot() {
        let state = runner();
        let sink = EventSink::new();
        let first = state
            .slot
            .acquire(dailies("All"), None, sink.clone())
            .expect("slot free");

        let (run, routine) = routine_run("Nightly");
        let err = state
            .slot
            .acquire(run.clone(), Some(routine.clone()), sink.clone())
            .err()
            .expect("routine refused while dailies run");
        assert!(err.contains("already active (All)"), "{err}");
        assert!(state.slot.acquire(dailies("StarRail"), None, sink.clone()).is_err());

        drop(first);
        let second = state
            .slot
            .acquire(run, Some(routine), sink.clone())
            .expect("slot free again after release");
        let err = state
            .slot
            .acquire(dailies("All"), None, sink)
            .err()
            .expect("dailies refused while routine runs");
        assert!(err.contains("Routine 'Nightly' is already running"), "{err}");
        assert!(second.run_id() > 0);
    }

    #[test]
    fn worker_panic_releases_slot_and_reports_stopped() {
        let state = runner();
        let sink = EventSink::new();
        let rx = sink.subscribe();
        let mut guard = state
            .slot
            .acquire(dailies("All"), None, sink.clone())
            .expect("slot free");
        guard.announce();

        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
            let _owned_by_worker = guard;
            panic!("worker blew up");
        }));
        assert!(result.is_err());
        assert!(state.slot.active_run().is_none(), "panic released the slot");
        let stops = runner_stops(&drain(&rx));
        assert_eq!(stops.len(), 1, "exactly one running:false");
        assert_eq!(
            stops[0].message.as_deref(),
            Some("All dailies stopped unexpectedly")
        );
        assert!(state.slot.acquire(dailies("All"), None, sink).is_ok());
    }

    #[test]
    fn dropped_worker_reports_its_fallback_and_silent_guard_emits_nothing() {
        let state = runner();
        let sink = EventSink::new();
        let rx = sink.subscribe();

        // Never announced (e.g. the runner failed to spawn before `running: true`): the
        // caller's `Err` is the only signal, so no terminal event is emitted.
        let silent = state.slot.acquire(dailies("All"), None, sink.clone()).unwrap();
        drop(silent);
        assert!(drain(&rx).is_empty());
        assert!(state.slot.active_run().is_none());

        // Announced, then the worker closure is dropped without running (thread spawn
        // failure): the fallback outcome is reported.
        let mut guard = state.slot.acquire(dailies("All"), None, sink).unwrap();
        guard.announce();
        guard.set_fallback(SlotOutcome {
            exit_code: None,
            message: "Failed to start worker".to_string(),
            had_failure: true,
        });
        let worker = move || drop(guard);
        drop(worker);
        let stops = runner_stops(&drain(&rx));
        assert_eq!(stops.len(), 1);
        assert_eq!(stops[0].message.as_deref(), Some("Failed to start worker"));
        assert!(state.slot.active_run().is_none());
    }

    #[test]
    fn stop_dailies_cancels_an_active_routine_without_releasing_its_slot() {
        let state = runner();
        let sink = EventSink::new();
        let rx = sink.subscribe();
        let (run, routine) = routine_run("Nightly");
        let mut guard = state.slot.acquire(run, Some(routine), sink.clone()).unwrap();
        guard.announce();
        assert!(guard.attach_process(4_100_001, Some("StarRail")));

        stop_dailies_internal(&state).expect("stop ok");
        assert!(guard.is_cancelled(), "routine cancel flag set");
        assert!(guard.power_cancelled(), "pending power action cancelled");
        assert!(killed(4_100_001), "running bot tree killed");
        assert!(
            state.slot.active_routine().is_some(),
            "slot stays reserved until the worker finishes teardown"
        );
        assert!(state.slot.acquire(dailies("All"), None, sink.clone()).is_err());

        // Worker tears down (restores overrides, waits on the bot) and drops its guard.
        guard.detach_process(4_100_001);
        drop(guard);
        let events = drain(&rx);
        let routine_end = events
            .iter()
            .find_map(|e| match e {
                CoreEvent::RoutineState(s) if !s.running => Some(s.clone()),
                _ => None,
            })
            .expect("routine running:false");
        assert_eq!(routine_end.message.as_deref(), Some("Stopped routine: Nightly"));
        let stops = runner_stops(&events);
        assert_eq!(stops.len(), 1);
        assert_eq!(stops[0].exit_code, Some(130));
        assert!(state.slot.acquire(dailies("All"), None, sink).is_ok());
    }

    #[test]
    fn stale_guard_never_clobbers_a_newer_run() {
        let state = runner();
        let sink = EventSink::new();
        let rx = sink.subscribe();
        let mut old = state.slot.acquire(dailies("All"), None, sink.clone()).unwrap();
        old.announce();
        // Simulate the old reservation being gone (e.g. an external reset) and a new run
        // taking the slot before the old worker finishes.
        state.slot.lock().take();
        let new = state.slot.acquire(dailies("StarRail"), None, sink).unwrap();

        old.finish(SlotOutcome {
            exit_code: Some(0),
            message: "All dailies completed".to_string(),
            had_failure: false,
        });
        assert_eq!(
            state.slot.active_run().map(|r| r.game),
            Some("StarRail".to_string()),
            "old guard left the newer run in place"
        );
        assert!(runner_stops(&drain(&rx)).is_empty(), "no stray running:false");
        drop(new);
    }

    #[test]
    fn stop_before_pid_is_published_is_not_lost() {
        let state = runner();
        let sink = EventSink::new();
        let guard = state.slot.acquire(dailies("All"), None, sink).unwrap();
        assert!(state.slot.request_stop());
        // The worker spawned its child after the stop: it must kill it itself.
        assert!(!guard.attach_process(4_100_002, None));
        assert_eq!(state.slot.active_run().map(|r| r.pid), Some(0));
        assert!(!killed(4_100_002), "stop had no pid to kill; the worker owns it");
    }

    #[test]
    fn detached_pid_is_never_killed_by_a_later_stop() {
        let state = runner();
        let sink = EventSink::new();
        let guard = state.slot.acquire(dailies("All"), None, sink).unwrap();
        assert!(guard.attach_process(4_100_003, Some("GenshinImpact")));
        assert_eq!(
            state.slot.active_run().map(|r| (r.pid, r.game)),
            Some((4_100_003, "GenshinImpact".to_string()))
        );
        guard.detach_process(4_100_003);
        assert_eq!(
            state.slot.active_run().map(|r| (r.pid, r.game)),
            Some((0, "All".to_string()))
        );
        state.slot.request_stop();
        assert!(!killed(4_100_003));
    }

    #[test]
    fn power_cancel_sent_before_the_countdown_still_wins() {
        let state = runner();
        let (run, routine) = routine_run("Nightly");
        let guard = state
            .slot
            .acquire(run, Some(routine), EventSink::new())
            .unwrap();
        assert!(state.slot.cancel_power_action());
        let started = Instant::now();
        assert_eq!(
            guard.await_power_countdown(Duration::from_secs(30)),
            PowerDecision::Cancelled
        );
        assert!(started.elapsed() < Duration::from_secs(5), "no wait when pre-cancelled");
    }

    #[test]
    fn power_countdown_proceeds_only_after_deadline_or_live_run_now() {
        let state = runner();
        let (run, routine) = routine_run("Nightly");
        let guard = state
            .slot
            .acquire(run, Some(routine), EventSink::new())
            .unwrap();

        // A stale "run now" sent while no countdown is visible is ignored…
        assert!(!state.slot.run_power_action_now());
        let started = Instant::now();
        assert_eq!(
            guard.await_power_countdown(Duration::from_millis(150)),
            PowerDecision::Proceed
        );
        assert!(started.elapsed() >= Duration::from_millis(150), "full countdown waited");

        // …while one sent during the countdown skips the remainder.
        let slot = Arc::clone(&state.slot);
        let waker = thread::spawn(move || {
            for _ in 0..200 {
                if slot.run_power_action_now() {
                    return true;
                }
                thread::sleep(Duration::from_millis(5));
            }
            false
        });
        let started = Instant::now();
        assert_eq!(
            guard.await_power_countdown(Duration::from_secs(30)),
            PowerDecision::Proceed
        );
        assert!(waker.join().unwrap());
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn stop_during_countdown_cancels_it() {
        let state = runner();
        let (run, routine) = routine_run("Nightly");
        let guard = state
            .slot
            .acquire(run, Some(routine), EventSink::new())
            .unwrap();
        let slot = Arc::clone(&state.slot);
        let stopper = thread::spawn(move || {
            thread::sleep(Duration::from_millis(50));
            slot.request_stop()
        });
        assert_eq!(
            guard.await_power_countdown(Duration::from_secs(30)),
            PowerDecision::Cancelled
        );
        assert!(stopper.join().unwrap());
    }

    #[test]
    fn poisoned_slot_lock_fails_the_countdown_closed() {
        let state = runner();
        let (run, routine) = routine_run("Nightly");
        let guard = state
            .slot
            .acquire(run, Some(routine), EventSink::new())
            .unwrap();
        let slot = Arc::clone(&state.slot);
        let _ = thread::spawn(move || {
            let _held = slot.entry.lock().unwrap();
            panic!("poison the slot lock");
        })
        .join();
        assert!(state.slot.entry.is_poisoned());
        assert_eq!(
            guard.await_power_countdown(Duration::from_millis(10)),
            PowerDecision::Cancelled
        );
        // Bookkeeping still recovers, so the poisoned slot is released, not stuck forever.
        drop(guard);
        assert!(state.slot.active_run().is_none());
    }

    #[test]
    fn node_states_update_the_routine_view() {
        let state = runner();
        let (run, routine) = routine_run("Nightly");
        let guard = state
            .slot
            .acquire(run, Some(routine), EventSink::new())
            .unwrap();
        guard.set_node_state("game-gi", "running");
        let view = state.slot.active_routine().expect("routine visible");
        assert_eq!(view.node_states.get("game-gi").map(String::as_str), Some("running"));
        assert_eq!(guard.routine_snapshot().map(|r| r.routine_name), Some("Nightly".into()));
    }
}

#[cfg(test)]
mod self_update_tests {
    use super::*;

    fn sha256_bytes(data: &[u8]) -> [u8; 32] {
        let mut h = Sha256::new();
        h.update(data);
        h.finalize()
    }

    #[test]
    fn only_a_launched_installer_requires_exit() {
        let launched = SelfUpdateOutcome::Launched("Launching Halcyon v0.7.0 installer...".into());
        let cancelled = SelfUpdateOutcome::Cancelled("Update cancelled.".into());
        assert!(launched.requires_exit());
        assert!(!cancelled.requires_exit());
        assert_eq!(cancelled.into_message(), "Update cancelled.");
        assert_eq!(launched.into_message(), "Launching Halcyon v0.7.0 installer...");
    }

    #[test]
    fn sha256_matches_known_vectors() {
        assert_eq!(
            sha256_hex(&sha256_bytes(b"")),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(&sha256_bytes(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_hex(&sha256_bytes(
                b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"
            )),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
        assert_eq!(
            sha256_hex(&sha256_bytes(&vec![b'a'; 1_000_000])),
            "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"
        );
    }

    #[test]
    fn chunked_sha256_equals_one_shot() {
        let data: Vec<u8> = (0..10_007u32).map(|i| (i * 31 % 251) as u8).collect();
        let one_shot = sha256_bytes(&data);
        for chunk in [1usize, 3, 63, 64, 65, 127, 4096] {
            let mut h = Sha256::new();
            for part in data.chunks(chunk) {
                h.update(part);
            }
            assert_eq!(h.finalize(), one_shot, "chunk size {chunk}");
        }
    }

    #[test]
    fn github_asset_digest_is_parsed_strictly() {
        let good = serde_json::json!({
            "digest": "sha256:BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD"
        });
        let found = asset_api_digest(&good).unwrap().expect("digest present");
        assert_eq!(found.sha256, sha256_bytes(b"abc"));

        assert_eq!(asset_api_digest(&serde_json::json!({})).unwrap(), None);
        assert_eq!(asset_api_digest(&serde_json::json!({ "digest": null })).unwrap(), None);
        assert_eq!(
            asset_api_digest(&serde_json::json!({ "digest": "sha512:abcd" })).unwrap(),
            None
        );
        assert!(asset_api_digest(&serde_json::json!({ "digest": "sha256:xyz" })).is_err());
    }

    #[test]
    fn checksum_text_matches_the_installer_name() {
        let abc = sha256_hex(&sha256_bytes(b"abc"));
        let other = sha256_hex(&sha256_bytes(b""));
        let sums = format!("{other}  Halcyon_0.7.0_x64.msi\n{abc} *Halcyon_0.7.0_x64-setup.exe\n");
        assert_eq!(
            find_sha256_for_file(&sums, "Halcyon_0.7.0_x64-setup.exe", false),
            Some(sha256_bytes(b"abc"))
        );
        let notes = format!("### SHA-256\n- `Halcyon_0.7.0_x64-setup.exe`: `{abc}`\n");
        assert_eq!(
            find_sha256_for_file(&notes, "Halcyon_0.7.0_x64-setup.exe", false),
            Some(sha256_bytes(b"abc"))
        );
        // A lone hash only counts for a per-file `.sha256` asset.
        assert_eq!(find_sha256_for_file(&format!("{abc}\n"), "x.exe", false), None);
        assert_eq!(
            find_sha256_for_file(&format!("{abc}\n"), "x.exe", true),
            Some(sha256_bytes(b"abc"))
        );
    }

    #[test]
    fn installer_digest_mismatch_is_rejected() {
        let dir = std::env::temp_dir().join(format!("halcyon_digest_{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("setup.exe");
        fs::write(&file, b"abc").unwrap();

        let right = PublishedDigest {
            sha256: sha256_bytes(b"abc"),
            source: "GitHub asset digest".into(),
        };
        let wrong = PublishedDigest {
            sha256: sha256_bytes(b"abd"),
            source: "GitHub asset digest".into(),
        };
        assert_eq!(verify_installer_digest(&file, Some(&right)), Ok(true));
        assert_eq!(verify_installer_digest(&file, None), Ok(false));
        let err = verify_installer_digest(&file, Some(&wrong)).unwrap_err();
        assert!(err.contains("integrity check"), "{err}");
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod input_hardening_tests {
    use super::*;

    #[test]
    fn hhmm_requires_a_real_24_hour_time() {
        assert_eq!(parse_hhmm("04:00").as_deref(), Some("04:00"));
        assert_eq!(parse_hhmm("23:59").as_deref(), Some("23:59"));
        assert_eq!(parse_hhmm("00:00").as_deref(), Some("00:00"));
        for bad in ["99:99", "24:00", "25:70", "12:60", "4:00", "04:0", "aa:bb", "", "0400", "é:00"] {
            assert_eq!(parse_hhmm(bad), None, "{bad:?} must be rejected");
        }
    }

    #[test]
    fn ps_literal_doubles_every_single_quote_kind_and_drops_controls() {
        assert_eq!(ps_single_quoted("Cody’s Dailies"), "'Cody’’s Dailies'");
        assert_eq!(
            escape_ps_single_quoted("a'b‘c’d‚e‛f"),
            "a''b‘‘c’’d‚‚e‛‛f"
        );
        assert_eq!(escape_ps_single_quoted("line\r\nbreak\0"), "linebreak");
    }

    #[test]
    fn schedule_xml_time_is_validated() {
        let xml = |t: &str| {
            format!(
                "<Triggers><CalendarTrigger><StartBoundary>2025-01-01T{t}</StartBoundary></CalendarTrigger></Triggers>"
            )
        };
        assert_eq!(parse_schedule_from_xml(&xml("06:30:00")).1, "06:30");
        assert_eq!(parse_schedule_from_xml(&xml("99:99:00")).1, "04:00");
    }

    #[test]
    fn schedule_xml_roundtrips_sequence_and_routine_targets() {
        let seq_xml = build_schedule_task_xml(
            "daily",
            "04:30",
            "pwsh.exe",
            r#"-NoProfile -ExecutionPolicy Bypass -File "C:\Halcyon\run_gacha_dailies.ps1" -Game All"#,
            r"C:\Halcyon",
            "Runs configured gacha dailies via Halcyon.",
            false,
        );
        let (mode, time, state, target_kind, routine_id) = parse_schedule_from_xml(&seq_xml);
        assert_eq!(mode, "daily");
        assert_eq!(time, "04:30");
        assert_eq!(state, "Ready");
        assert_eq!(target_kind, "sequence");
        assert_eq!(routine_id, None);

        let routine_xml = build_schedule_task_xml(
            "logon",
            "04:00",
            r"C:\Halcyon\Halcyon.exe",
            r#"--run-routine "routine-daily-123""#,
            r"C:\Halcyon",
            "Runs Halcyon routine 'Morning Dailies' automatically.",
            true,
        );
        let (mode, _time, state, target_kind, routine_id) = parse_schedule_from_xml(&routine_xml);
        assert_eq!(mode, "logon");
        assert_eq!(state, "Ready");
        assert_eq!(target_kind, "routine");
        assert_eq!(routine_id.as_deref(), Some("routine-daily-123"));
    }

    #[test]
    fn onedragon_asset_ranker_prefers_withruntime_full() {
        let assets = [
            "ZenlessZoneZero-OneDragon-RuntimeLauncher.zip",
            "ZenlessZoneZero-OneDragon-v2.6.2-WithRuntime.zip",
            "ZenlessZoneZero-OneDragon-v2.6.2-WithRuntime-Full.zip",
            "ZenlessZoneZero-OneDragon-v2.6.2.zip",
        ];
        let best = assets
            .iter()
            .filter_map(|&name| rank_onedragon_release_asset(name).map(|r| (r, name)))
            .min_by_key(|(r, _)| *r)
            .map(|(_, name)| name);
        assert_eq!(
            best,
            Some("ZenlessZoneZero-OneDragon-v2.6.2-WithRuntime-Full.zip")
        );
        assert_eq!(
            rank_onedragon_release_asset("ZenlessZoneZero-OneDragon-RuntimeLauncher.zip"),
            None
        );
    }

    #[test]
    fn pick_newer_version_prefers_higher_release_tag() {
        assert_eq!(
            pick_newer_version(Some("v2.6.2".to_string()), Some("v2.6.1".to_string())),
            Some("v2.6.2".to_string())
        );
        assert_eq!(
            pick_newer_version(Some("v2.6.1".to_string()), Some("v2.6.2".to_string())),
            Some("v2.6.2".to_string())
        );
        assert_eq!(
            pick_newer_version(Some("v2.6.2".to_string()), None),
            Some("v2.6.2".to_string())
        );
    }

    /// Run `script` through Windows PowerShell 5.1 and return stdout.
    #[cfg(windows)]
    fn run_powershell(script: &str, via_file: bool) -> String {
        let out = if via_file {
            let path = std::env::temp_dir().join(format!(
                "halcyon_ps_quote_{}_{}.ps1",
                std::process::id(),
                TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed)
            ));
            fs::write(&path, crate::bot_config::ps1_file_bytes(script)).unwrap();
            let out = hidden_cmd("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
                .arg(&path)
                .output();
            let _ = fs::remove_file(&path);
            out
        } else {
            hidden_cmd("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-Command", script])
                .output()
        }
        .expect("powershell.exe runs");
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    /// The literal must survive PowerShell's real parser — through `-Command` (UTF-16 command
    /// line) and through a `.ps1` file (the elevated path) — and come back code-point exact.
    #[cfg(windows)]
    #[test]
    fn ps_literals_round_trip_through_real_powershell() {
        let samples = [
            "x’; Write-Output PWNED; #",
            "x'; Write-Output PWNED; #",
            "Cody’s Dailies",
            "‘quoted‚ ‛name’",
            "ёлка дневные 每日 ‘ё’",
            "C:\\Users\\O’Brien\\AppData\\Local\\Temp\\x.ps1",
        ];
        for via_file in [false, true] {
            for sample in samples {
                let script = format!(
                    "$s = {}; ($s.ToCharArray() | ForEach-Object {{ [int]$_ }}) -join ','",
                    ps_single_quoted(sample)
                );
                let out = run_powershell(&script, via_file);
                let expected = sample
                    .chars()
                    .map(|c| (c as u32).to_string())
                    .collect::<Vec<_>>()
                    .join(",");
                assert!(!out.contains("PWNED"), "broke out via_file={via_file}: {sample:?} -> {out}");
                assert_eq!(out, expected, "via_file={via_file} sample={sample:?}");
            }
        }
    }

    fn temp_root(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "halcyon_confine_{tag}_{}_{}",
            std::process::id(),
            TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn run_log_reader_rejects_traversal() {
        let base = temp_root("logs");
        let logs = base.join("logs");
        let sibling = base.join("logs_other");
        fs::create_dir_all(&logs).unwrap();
        fs::create_dir_all(&sibling).unwrap();
        fs::write(logs.join("run.log"), "ok line").unwrap();
        fs::write(base.join("secret.txt"), "secret").unwrap();
        fs::write(sibling.join("x.log"), "sibling").unwrap();

        let inside = logs.join("run.log").to_string_lossy().to_string();
        let read = read_run_log_in(&logs, inside.clone()).expect("log inside folder");
        assert_eq!(read.content, "ok line");
        assert_eq!(read.path, inside, "caller's path is echoed back");

        for escape in [
            logs.join("..").join("secret.txt"),
            logs.join("..\\secret.txt"),
            PathBuf::from("..\\secret.txt"),
            sibling.join("x.log"),
            logs.clone(),
        ] {
            assert!(
                read_run_log_in(&logs, escape.to_string_lossy().to_string()).is_err(),
                "{} must be refused",
                escape.display()
            );
        }
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn screenshot_reader_rejects_traversal() {
        let base = temp_root("shots");
        let shots = base.join("screenshots");
        fs::create_dir_all(&shots).unwrap();
        fs::write(shots.join("a.png"), [0x89, b'P', b'N', b'G']).unwrap();
        fs::write(base.join("outside.png"), [0x89, b'P', b'N', b'G']).unwrap();

        let ok = read_screenshot_base64_in(&shots, &shots.join("a.png").to_string_lossy())
            .expect("screenshot inside folder");
        assert!(ok.starts_with("data:image/png;base64,"));
        for escape in [
            shots.join("..").join("outside.png"),
            shots.join("..\\outside.png"),
            PathBuf::from("..\\outside.png"),
        ] {
            assert!(
                read_screenshot_base64_in(&shots, &escape.to_string_lossy()).is_err(),
                "{} must be refused",
                escape.display()
            );
        }
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn staged_file_replaces_target_and_failure_keeps_the_original() {
        let base = temp_root("overlay");
        let staged = base.join("staged.dll");
        let target = base.join("installed.dll");
        fs::write(&staged, "new").unwrap();
        fs::write(&target, "old").unwrap();
        replace_file_from_staging(&staged, &target).expect("replace succeeds");
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");

        // A staged file that cannot be read fails both rename and copy: the installed file
        // must survive and the error must surface.
        let missing = base.join("missing.dll");
        assert!(replace_file_from_staging(&missing, &target).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");
        let _ = fs::remove_dir_all(&base);
    }

    /// A target held open without delete/write sharing (a running bot's DLL) makes both the
    /// rename and the copy fail; the original must survive and the error must surface.
    #[cfg(windows)]
    #[test]
    fn locked_target_is_reported_not_deleted() {
        use std::os::windows::fs::OpenOptionsExt;
        let base = temp_root("locked");
        let staged = base.join("staged.dll");
        let target = base.join("installed.dll");
        fs::write(&staged, "new").unwrap();
        fs::write(&target, "old").unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1) // FILE_SHARE_READ only
            .open(&target)
            .unwrap();
        let err = replace_file_from_staging(&staged, &target).unwrap_err();
        assert!(err.contains("installed.dll"), "{err}");
        drop(lock);
        assert_eq!(fs::read_to_string(&target).unwrap(), "old");
        let _ = fs::remove_dir_all(&base);
    }

    /// Bots ship read-only files; an update must still replace them (rename and the copy
    /// fallback both refuse a read-only target on Windows).
    #[test]
    fn read_only_target_is_replaced() {
        let base = temp_root("readonly");
        let staged = base.join("staged.dll");
        let target = base.join("installed.dll");
        fs::write(&staged, "new").unwrap();
        fs::write(&target, "old").unwrap();
        let mut perms = fs::metadata(&target).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&target, perms).unwrap();
        replace_file_from_staging(&staged, &target).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");

        // The directory-copy fallback overwrites read-only files the same way.
        let src_dir = base.join("src");
        let dst_dir = base.join("dst");
        fs::create_dir_all(&src_dir).unwrap();
        fs::create_dir_all(&dst_dir).unwrap();
        fs::write(src_dir.join("a.txt"), "new").unwrap();
        fs::write(dst_dir.join("a.txt"), "old").unwrap();
        let mut perms = fs::metadata(dst_dir.join("a.txt")).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(dst_dir.join("a.txt"), perms).unwrap();
        copy_dir_overlay_fallback(&src_dir, &dst_dir, &[], &src_dir).unwrap();
        assert_eq!(fs::read_to_string(dst_dir.join("a.txt")).unwrap(), "new");

        for p in [&target, &dst_dir.join("a.txt")] {
            if let Ok(meta) = fs::metadata(p) {
                let mut perms = meta.permissions();
                #[allow(clippy::permissions_set_readonly_false)]
                perms.set_readonly(false);
                let _ = fs::set_permissions(p, perms);
            }
        }
        let _ = fs::remove_dir_all(&base);
    }
}

#[cfg(all(test, windows))]
mod dailies_worker_tests {
    use super::*;
    use crate::events::CoreEvent;

    fn process_alive(pid: u32) -> bool {
        let out = hidden_cmd("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).contains(&format!("\"{pid}\""))
    }

    /// End to end through the real worker: a running dailies script holds the slot, Stop
    /// kills its process tree, and the waiter releases the slot with exactly one
    /// "Run stopped by user" (no completion message, so no webhook/failure path).
    #[test]
    fn stopping_a_real_dailies_run_kills_it_and_releases_the_slot_once() {
        let dir = std::env::temp_dir().join(format!("halcyon_dailies_stop_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let script = dir.join("run.ps1");
        fs::write(
            &script,
            crate::bot_config::ps1_file_bytes(
                "param([string]$Game, [string]$HideBotWindows)\nWrite-Output \"started $Game\"\nStart-Sleep -Seconds 120\n",
            ),
        )
        .unwrap();

        let slot = Arc::new(AutomationSlot::default());
        let sink = EventSink::new();
        let rx = sink.subscribe();
        let guard = slot
            .acquire(
                ActiveRun {
                    pid: 0,
                    game: "Test".to_string(),
                    started_at: "t0".to_string(),
                },
                None,
                sink.clone(),
            )
            .unwrap();
        let run = RunLaunch {
            events: sink.clone(),
            game: "Test".to_string(),
            hide_bot_windows: false,
            started_at: "t0".to_string(),
            script_path: script,
            root_dir: dir.clone(),
        }
        .spawn(guard)
        .unwrap();
        assert_ne!(run.pid, 0);

        // Wait until the script is really running (its first log line arrives).
        let mut seen = Vec::new();
        let deadline = Instant::now() + Duration::from_secs(20);
        while !seen.iter().any(|e| matches!(e, CoreEvent::RunnerLog(l) if l.line == "started Test")) {
            assert!(Instant::now() < deadline, "runner script never started: {seen:?}");
            if let Ok(ev) = rx.recv_timeout(Duration::from_millis(200)) {
                seen.push(ev);
            }
        }
        assert!(process_alive(run.pid));
        assert_eq!(slot.active_run().map(|r| r.pid), Some(run.pid));
        assert!(
            slot.acquire(
                ActiveRun {
                    pid: 0,
                    game: "Other".to_string(),
                    started_at: "t1".to_string(),
                },
                None,
                sink.clone(),
            )
            .is_err(),
            "a second run is refused while one is active"
        );

        assert!(slot.request_stop());
        let deadline = Instant::now() + Duration::from_secs(20);
        while slot.active_run().is_some() {
            assert!(Instant::now() < deadline, "slot was never released after Stop");
            thread::sleep(Duration::from_millis(50));
        }
        thread::sleep(Duration::from_millis(200));
        while let Ok(ev) = rx.try_recv() {
            seen.push(ev);
        }
        let stops: Vec<_> = seen
            .iter()
            .filter_map(|e| match e {
                CoreEvent::RunnerState(s) if !s.running => Some(s.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(stops.len(), 1, "{stops:?}");
        assert_eq!(stops[0].message.as_deref(), Some("Run stopped by user"));
        assert!(!process_alive(run.pid), "the runner process tree was killed");

        // The slot is reusable afterwards.
        drop(
            slot.acquire(
                ActiveRun {
                    pid: 0,
                    game: "Next".to_string(),
                    started_at: "t2".to_string(),
                },
                None,
                sink,
            )
            .unwrap(),
        );
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod native_fast_path_tests {
    use super::*;

    fn temp_script(tag: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "halcyon_caps_{tag}_{}_{}.ps1",
            std::process::id(),
            TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed)
        ))
    }

    #[test]
    fn runner_script_caps_cache_hits_until_the_script_changes() {
        // A private cache instance: tests run in parallel and must not share the global one.
        let cache = Mutex::new(None);
        let path = temp_script("hit");
        fs::write(&path, "param([string]$Game)\n").unwrap();

        let (caps, hit) = runner_script_caps_cached(&path, &cache);
        assert_eq!((caps, hit), (RunnerScriptCaps::default(), false));
        let (caps, hit) = runner_script_caps_cached(&path, &cache);
        assert_eq!((caps, hit), (RunnerScriptCaps::default(), true), "second read must hit");

        // Length change invalidates (independent of mtime resolution).
        fs::write(&path, "param([string]$Game, [string]$HideBotWindows)\n").unwrap();
        let (caps, hit) = runner_script_caps_cached(&path, &cache);
        assert!(!hit, "modified script must be re-read");
        assert_eq!(
            caps,
            RunnerScriptCaps { hide_bot_windows: true, skip_cleanup: false }
        );
        assert!(runner_script_caps_cached(&path, &cache).1);

        // Same length, new content + new mtime: invalidated by the mtime alone.
        let before = fs::metadata(&path).unwrap().len();
        fs::write(&path, "param([string]$Game, [switch]$SkipCleanup000)\n").unwrap();
        assert_eq!(fs::metadata(&path).unwrap().len(), before, "length must not change here");
        let later = SystemTime::now() + Duration::from_secs(5);
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(later)
            .unwrap();
        let (caps, hit) = runner_script_caps_cached(&path, &cache);
        assert!(!hit);
        assert_eq!(
            caps,
            RunnerScriptCaps { hide_bot_windows: false, skip_cleanup: true }
        );

        // A different script path never reuses another script's entry.
        let other = temp_script("other");
        fs::write(&other, "param([string]$Game, [switch]$SkipCleanup0000000)\n").unwrap();
        assert!(!runner_script_caps_cached(&other, &cache).1);

        // A missing script has no caps (as before) and is not cached.
        let _ = fs::remove_file(&path);
        let _ = fs::remove_file(&other);
        assert_eq!(
            runner_script_caps_cached(&path, &cache),
            (RunnerScriptCaps::default(), false)
        );
    }

    #[test]
    fn cleanup_report_keeps_the_script_keys_and_always_lists_stopped() {
        use crate::win32_native::{ProcessRef, TerminateReport};
        let empty = format_cleanup_report(&TerminateReport::default(), "2026-12-04T03:57:47.771+11:00");
        let v: serde_json::Value = serde_json::from_str(&empty).unwrap();
        assert_eq!(v["mode"], "cleanup");
        assert_eq!(v["stopped"], serde_json::json!([]));
        assert_eq!(v["count"], 0);
        assert_eq!(v["exit_code"], 0);
        assert!(v.get("denied").is_none(), "denied is omitted when empty");
        let keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        let order: Vec<usize> = ["\"mode\"", "\"timestamp\"", "\"stopped\"", "\"count\"", "\"exit_code\""]
            .iter()
            .map(|k| empty.find(k).unwrap())
            .collect();
        assert!(order.windows(2).all(|w| w[0] < w[1]), "script key order: {empty}");
        assert_eq!(keys.len(), 5);

        let report = TerminateReport {
            stopped: vec![ProcessRef { name: "BetterGI".into(), pid: 4120 }],
            denied: vec![ProcessRef { name: "GenshinImpact".into(), pid: 77 }],
        };
        let one: serde_json::Value =
            serde_json::from_str(&format_cleanup_report(&report, "t")).unwrap();
        assert_eq!(one["stopped"], serde_json::json!(["BetterGI (PID 4120)"]));
        assert_eq!(one["count"], 1);
        assert_eq!(one["denied"], serde_json::json!(["GenshinImpact (PID 77)"]));
    }

    #[test]
    fn fallback_bot_exe_finders_detect_standard_and_versioned_layouts() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_runner_bot_finders_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Empty bots dir -> all return None
        assert!(find_bettergi_exe_in(&dir).is_none());
        assert!(find_march7th_exe_in(&dir).is_none());
        assert!(find_onedragon_exe_in(&dir).is_none());
        assert!(find_maa_exe_in(&dir).is_none());

        // BetterGI flat layout
        let bgi_flat = dir.join("BetterGI").join("BetterGI.exe");
        fs::create_dir_all(bgi_flat.parent().unwrap()).unwrap();
        fs::write(&bgi_flat, b"stub").unwrap();
        assert_eq!(find_bettergi_exe_in(&dir), Some(bgi_flat));

        // March7thAssistant nested exe (no wrapper cmd yet)
        let m7a_exe = dir
            .join("March7thAssistant")
            .join("March7thAssistant_full")
            .join("March7th Assistant.exe");
        fs::create_dir_all(m7a_exe.parent().unwrap()).unwrap();
        fs::write(&m7a_exe, b"stub").unwrap();
        assert_eq!(find_march7th_exe_in(&dir), Some(m7a_exe));

        // OneDragon versioned folder without wrapper cmd
        let od_exe = dir
            .join("OneDragon-Env")
            .join("ZenlessZoneZero-OneDragon-v2.9.0")
            .join("OneDragon-RuntimeLauncher.exe");
        fs::create_dir_all(od_exe.parent().unwrap()).unwrap();
        fs::write(&od_exe, b"stub").unwrap();
        assert_eq!(find_onedragon_exe_in(&dir), Some(od_exe));

        // Wrapper cmd takes priority for OneDragon when present
        let od_cmd = dir.join("run_zzz_onedragon.cmd");
        fs::write(&od_cmd, b"@echo off\r\n").unwrap();
        assert_eq!(find_onedragon_exe_in(&dir), Some(od_cmd));

        // MAA exe
        let maa_exe = dir.join("MAA").join("MAA.exe");
        fs::create_dir_all(maa_exe.parent().unwrap()).unwrap();
        fs::write(&maa_exe, b"stub").unwrap();
        assert_eq!(find_maa_exe_in(&dir), Some(maa_exe));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn build_halcyon_update_info_detects_newer_release_and_clears_when_current() {
        let newer = build_halcyon_update_info_from_release(
            "0.7.0",
            Some(GhRelease {
                tag_name: Some("v0.7.1".to_string()),
                html_url: Some("https://github.com/halcyonhub/Halcyon/releases/tag/v0.7.1".to_string()),
                published_at: Some("2026-12-10T10:00:00Z".to_string()),
                body: Some("### Highlights\n- Fix update badge".to_string()),
            }),
        );
        assert!(newer.update_available);
        assert_eq!(newer.current_version, "0.7.0");
        assert_eq!(newer.latest_version.as_deref(), Some("0.7.1"));
        assert_eq!(
            newer.release_url,
            "https://github.com/halcyonhub/Halcyon/releases/tag/v0.7.1"
        );

        let same = build_halcyon_update_info_from_release(
            "0.7.0",
            Some(GhRelease {
                tag_name: Some("v0.7.0".to_string()),
                html_url: None,
                published_at: None,
                body: None,
            }),
        );
        assert!(!same.update_available);
        assert_eq!(same.latest_version.as_deref(), Some("0.7.0"));
        assert_eq!(
            same.release_url,
            "https://github.com/halcyonhub/Halcyon/releases"
        );

        let none = build_halcyon_update_info_from_release("0.7.0", None);
        assert!(!none.update_available);
        assert_eq!(none.latest_version.as_deref(), Some("0.7.0"));
    }

    #[test]
    fn game_run_result_cleaned_procs_deserializes_all_ps51_shapes() {
        // Empty JSON object `{}` (PS 5.1 ConvertTo-Json quirk on empty arrays)
        let r_obj: GameRunResult = serde_json::from_str(
            r#"{"game":"GenshinImpact","status":"success","cleaned_procs":{}}"#,
        )
        .unwrap();
        assert_eq!(r_obj.cleaned_procs, None);
        assert_eq!(r_obj.done_capture, None);
        assert_eq!(r_obj.done_capture_mode, None);

        // Empty array `[]`
        let r_empty: GameRunResult = serde_json::from_str(
            r#"{"game":"StarRail","status":"success","cleaned_procs":[]}"#,
        )
        .unwrap();
        assert_eq!(r_empty.cleaned_procs, None);

        // Array of strings `["a", "b"]`
        let r_arr: GameRunResult = serde_json::from_str(
            r#"{"game":"StarRail","status":"success","cleaned_procs":["StarRail (PID 100)","m7a (PID 200)"]}"#,
        )
        .unwrap();
        assert_eq!(
            r_arr.cleaned_procs.as_deref(),
            Some("StarRail (PID 100), m7a (PID 200)")
        );

        // Single string `"a"`
        let r_str: GameRunResult = serde_json::from_str(
            r#"{"game":"ZenlessZoneZero","status":"success","cleaned_procs":"ZenlessZoneZero (PID 42)","done_capture":"C:\\shots\\zzz.png","done_capture_mode":"game"}"#,
        )
        .unwrap();
        assert_eq!(
            r_str.cleaned_procs.as_deref(),
            Some("ZenlessZoneZero (PID 42)")
        );
        assert_eq!(r_str.done_capture.as_deref(), Some(r"C:\shots\zzz.png"));
        assert_eq!(r_str.done_capture_mode.as_deref(), Some("game"));

        // Explicit `null`
        let r_null: GameRunResult = serde_json::from_str(
            r#"{"game":"Arknights","status":"success","cleaned_procs":null}"#,
        )
        .unwrap();
        assert_eq!(r_null.cleaned_procs, None);

        // Omitted field
        let r_missing: GameRunResult =
            serde_json::from_str(r#"{"game":"Nikke","status":"success"}"#).unwrap();
        assert_eq!(r_missing.cleaned_procs, None);
    }

    #[test]
    fn m7a_daily_log_name_filters_out_crash_and_diag_logs() {
        assert!(is_m7a_daily_log_name("2026-04-12.log"));
        assert!(is_m7a_daily_log_name("2026-12-31.LOG"));
        assert!(!is_m7a_daily_log_name("crash.log"));
        assert!(!is_m7a_daily_log_name("config_diag.log"));
        assert!(!is_m7a_daily_log_name("2026-4-12.log"));
        assert!(!is_m7a_daily_log_name("2026-04-12.txt"));
    }

    #[test]
    fn log_sessions_segment_bettergi_m7a_onedragon_and_correlate_prelog_failures() {
        // 1. BetterGI: split on P<PID>:T<StartTick> change & 主窗体实例化 / InstanceService
        let bgi_log = "\
[04:00:01.100] [INF] [P1001:T111] InstanceService started
[04:00:02.000] [INF] [P1001:T111] 主窗体实例化
[04:01:00.000] [INF] [P1001:T111] Daily commissions done
[04:10:01.000] [INF] [P2002:T222] InstanceService started
[04:10:05.000] [ERR] [P2002:T222] Timeout waiting for game window
";
        let bgi_segs = segment_bot_log_text(
            "GenshinImpact",
            r"C:\Halcyon\bots\BetterGI\BetterGI\log\better-genshin-impact20260412.log",
            bgi_log,
            Some((2026, 4, 12)),
        );
        assert_eq!(bgi_segs.len(), 2, "BetterGI must split on PID:StartTick change");
        assert_eq!(bgi_segs[0].lines.len(), 3);
        assert_eq!(bgi_segs[1].lines.len(), 2);

        // 2. March7thAssistant: split on 开始运行, merge sub-runs within 20s, keep >20s separate
        let m7a_log = "\
2026-04-12 04:20:00 | INFO | 开始运行 完整运行
2026-04-12 04:20:10 | INFO | Step 1 complete
2026-04-12 04:20:18 | INFO | 开始运行 清体力
2026-04-12 04:21:00 | INFO | All tasks done
2026-04-12 05:00:00 | INFO | 开始运行 完整运行
2026-04-12 05:01:00 | WARNING | Retrying login
";
        let m7a_segs = segment_bot_log_text(
            "StarRail",
            r"C:\Halcyon\bots\March7thAssistant\userdata\logs\2026-04-12.log",
            m7a_log,
            Some((2026, 4, 12)),
        );
        assert_eq!(
            m7a_segs.len(),
            2,
            "M7A sub-runs within 20s must merge while later run stays separate"
        );
        assert_eq!(m7a_segs[0].lines.len(), 4);
        assert_eq!(m7a_segs[1].lines.len(), 2);

        // 3. OneDragon ZZZ: split on application_factory_manager / backward jump / >5m gap,
        //    keeping continuation Traceback lines attached to the entry.
        let od_log = "\
04:30:01.000 | INFO | application_factory_manager init
04:30:03.000 | INFO | onnx_ocr_matcher loaded
04:30:10.000 | ERROR | Unhandled exception in task
Traceback (most recent call last):
  File \"app.py\", line 42, in run
RuntimeError: boom
04:40:00.000 | INFO | New run after >5m gap
04:35:00.000 | INFO | Backward timestamp jump starts new session
";
        let od_segs = segment_bot_log_text(
            "ZenlessZoneZero",
            r"C:\Halcyon\bots\OneDragon\.log\log.txt",
            od_log,
            Some((2026, 4, 12)),
        );
        assert_eq!(od_segs.len(), 3, "OneDragon must split on >5m gap and backward jump");
        assert_eq!(
            od_segs[0].lines.len(),
            6,
            "Traceback continuation lines must remain attached to the first session"
        );
        assert!(od_segs[0].lines[3].starts_with("Traceback"));

        // 4. Correlation + synthetic session for pre-log ZZZ exit 103 failure
        let runs = vec![
            RunRecord {
                mode: Some("dailies".to_string()),
                timestamp: Some("2026-04-12T04:01:15-07:00".to_string()),
                exit_code: Some(0),
                results: vec![GameRunResult {
                    game: "GenshinImpact".to_string(),
                    display_name: Some("Genshin Impact".to_string()),
                    status: "success".to_string(),
                    exit_code: Some(0),
                    duration_sec: Some(74.0),
                    screenshot_path: None,
                    cleaned_procs: None,
                    error: None,
                    done_capture: None,
                    done_capture_mode: None,
                }],
                log_file: Some(r"C:\Halcyon\logs\run_20260412_040001.json".to_string()),
            },
            RunRecord {
                mode: Some("dailies".to_string()),
                timestamp: Some("2026-04-12T06:00:05-07:00".to_string()),
                exit_code: Some(1),
                results: vec![GameRunResult {
                    game: "ZenlessZoneZero".to_string(),
                    display_name: Some("Zenless Zone Zero".to_string()),
                    status: "bot_nonzero_exit".to_string(),
                    exit_code: Some(103),
                    duration_sec: Some(2.0),
                    screenshot_path: None,
                    cleaned_procs: None,
                    error: Some("Process exited with code 103.".to_string()),
                    done_capture: None,
                    done_capture_mode: None,
                }],
                log_file: Some(r"C:\Halcyon\logs\run_20260412_060003.json".to_string()),
            },
        ];

        let mut all_segs = Vec::new();
        all_segs.extend(bgi_segs);
        all_segs.extend(od_segs);
        let sessions = correlate_and_build_sessions(all_segs, &runs, None, None);

        // Newest session should be the 06:00 ZZZ exit 103 synthetic failure with stale_bot_log_notice
        assert_eq!(sessions[0].game, "ZenlessZoneZero");
        assert_eq!(sessions[0].exit_code, Some(103));
        assert!(
            sessions[0]
                .stale_bot_log_notice
                .as_deref()
                .is_some_and(|n| n.contains("103")),
            "pre-log failure must include stale_bot_log_notice mentioning exit code"
        );

        // BetterGI 04:00 session must correlate with run_20260412_040001.json
        let gi_first = sessions
            .iter()
            .find(|s| s.game == "GenshinImpact" && s.run_record.is_some())
            .expect("BetterGI 04:00 session should correlate with run_*.json");
        assert_eq!(gi_first.status, "success");
        assert_eq!(gi_first.exit_code, Some(0));
        assert!(gi_first.stale_bot_log_notice.is_none());
    }

    #[test]
    fn silver_palace_probe_validates_game_and_launcher_separately() {
        let base = std::env::temp_dir().join(format!(
            "halcyon_runner_sp_probe_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let touch = |p: &Path| {
            if let Some(parent) = p.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(p, b"stub").unwrap();
        };

        // 1. Nonexistent configured path must NOT be reported as installed or launcher-ready.
        let missing = base.join("Missing").join("SilverPalaceClient.exe");
        let (g_exe, g_det, l_exe, l_det) = probe_silver_palace_with(Some(&missing), None, &[]);
        assert!(!g_det);
        assert!(g_exe.is_empty());
        assert!(!l_det);
        assert!(l_exe.is_empty());

        // 2. Client-only split layout (with an unrelated generic Launcher.exe next to it):
        //    game client is detected, but launcher readiness MUST remain false.
        let split_root = base.join("Games");
        let unrelated_launcher = split_root.join("Launcher.exe");
        let split_client = split_root.join("Silver Palace").join("SilverPalaceClient.exe");
        touch(&unrelated_launcher);
        touch(&split_client);

        let (g_exe, g_det, l_exe, l_det) =
            probe_silver_palace_with(Some(&split_client), None, &[]);
        assert!(g_det);
        assert_eq!(PathBuf::from(&g_exe), split_client);
        assert!(!l_det, "client-only install must not report launcher readiness");
        assert!(l_exe.is_empty());

        // Unrelated generic Launcher.exe configured directly is rejected for both.
        let (g_exe, g_det, l_exe, l_det) =
            probe_silver_palace_with(Some(&unrelated_launcher), None, &[]);
        assert!(!g_det);
        assert!(g_exe.is_empty());
        assert!(!l_det);
        assert!(l_exe.is_empty());

        // 3. Launcher-only valid layout: launcher is ready, game client is not installed yet.
        let launcher_only = base.join("LauncherOnly");
        let official_launcher = launcher_only.join("Launcher.exe");
        touch(&official_launcher);
        touch(
            &launcher_only
                .join("1.2.8.2345")
                .join("SilverPalaceLauncherGlobal.exe"),
        );

        let (g_exe, g_det, l_exe, l_det) =
            probe_silver_palace_with(Some(&official_launcher), None, &[]);
        assert!(!g_det);
        assert!(g_exe.is_empty());
        assert!(l_det);
        assert_eq!(PathBuf::from(&l_exe), official_launcher);

        // 4. Full official layout: both client and validated launcher are detected.
        let full_client = launcher_only
            .join("Silver Palace")
            .join("SilverPalaceClient.exe");
        touch(&full_client);
        let (g_exe, g_det, l_exe, l_det) =
            probe_silver_palace_with(Some(&full_client), None, &[]);
        assert!(g_det);
        assert_eq!(PathBuf::from(&g_exe), full_client);
        assert!(l_det);
        assert_eq!(PathBuf::from(&l_exe), official_launcher);

        let _ = fs::remove_dir_all(&base);
    }

    /// Manual benchmark (captures the real screen in memory, writes nothing):
    /// `cargo test --lib -- --ignored --nocapture peek_native_benchmark`.
    /// (No PowerShell comparison: antivirus/AMSI flags the PowerShell capture script.)
    #[cfg(windows)]
    #[test]
    #[ignore = "benchmark; captures the real screen"]
    fn peek_native_benchmark() {
        for round in 0..3 {
            let t = Instant::now();
            let native = crate::win32_native::capture_primary_screen_jpeg_data_url();
            println!(
                "round {round}: native peek {:?} -> {}",
                t.elapsed(),
                native.map(|url| format!("{} KiB", url.len() / 1024)).unwrap_or_else(|e| e)
            );
        }
    }
}
