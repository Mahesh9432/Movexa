import queue
import shutil
import subprocess
import sys
import threading
import time


# Short, instant-response coaching cues (sized to fit inside fast ~1.3s reps)
ISSUE_PROMPTS = {
    "Excessive Forward Lean": "Chest up",
    "Asymmetrical Squat": "Balance both legs",
    "Hip Asymmetry": "Level your hips",
    "Hip Hinge (Bend Knees)": "Bend knees",
    "Arm Asymmetry": "Balance both arms",
    "Leg Asymmetry": "Balance both legs",
    "Elbow Bend": "Straighten elbows",
    "Trunk Lean": "Stand upright",
}


class VoiceCoach:
    """
    Ultra-low-latency, non-blocking offline voice coach for real-time exercise cues.

    Key latency fixes:
    - Uses Windows System.Speech SpeakAsync + SpeakAsyncCancelAll so newer cues
      immediately preempt stale audio (zero FIFO pipe backlog).
    - Keeps a single-slot queue (latest cue wins) so slow utterances never pile up.
    - Uses crisp, short phrases at a slightly brisk pace (Rate=2 on SAPI).
    - Supports pyttsx3, macOS `say`, and Linux `espeak-ng`/`espeak` fallbacks.
    """

    def __init__(
        self,
        enabled=True,
        min_gap_seconds=1.1,
        repeat_cooldown_seconds=3.8,
        speak_reps=True,
        speak_depth_cue=True,
        speak_welcome=True,
        backend="auto",
        rate=2,
    ):
        self.enabled = bool(enabled)
        self.min_gap_seconds = float(min_gap_seconds)
        self.repeat_cooldown_seconds = float(repeat_cooldown_seconds)
        self.speak_reps = bool(speak_reps)
        self.speak_depth_cue = bool(speak_depth_cue)
        self.speak_welcome = bool(speak_welcome)
        self.rate = int(max(-5, min(5, rate)))

        self._lock = threading.Lock()
        self._last_any_time = None
        self._last_key_time = {}
        self._last_rep_spoken = 0
        self._spoke_depth_this_rep = False
        self._spoke_calibration = False
        self._spoke_ready = False
        self._spoke_welcome = False
        self._framing_lost_since = None
        self._shallow_since = None
        self._last_spoken_text = ""
        self._last_spoken_at = None

        # Single-slot queue: never let stale cues pile up behind current speech
        self._queue = queue.Queue(maxsize=1)
        self._stop_event = threading.Event()
        self._ps_proc = None
        self._pyttsx_engine = None
        self._backend = self._select_backend(backend)
        self._worker = None

        if self._backend != "none":
            self._worker = threading.Thread(target=self._run_worker, daemon=True)
            self._worker.start()
            if self._backend == "sapi":
                threading.Thread(target=self._start_sapi, daemon=True).start()

    @property
    def backend_name(self):
        return self._backend

    def get_active_caption(self, ttl_seconds=2.2, now=None):
        """Return the last spoken cue text while it is fresh for HUD caption display."""
        now = time.monotonic() if now is None else float(now)
        with self._lock:
            if not self._last_spoken_text or self._last_spoken_at is None:
                return None
            if (now - self._last_spoken_at) <= ttl_seconds:
                return self._last_spoken_text
            return None

    def is_recently_speaking(self, window_seconds=0.7, now=None):
        """True shortly after a spoken cue starts (helps prevent mic echo triggers)."""
        now = time.monotonic() if now is None else float(now)
        with self._lock:
            if self._last_spoken_at is None:
                return False
            return (now - self._last_spoken_at) <= window_seconds

    def _select_backend(self, requested):
        if requested == "none":
            return "none"

        if requested in ("auto", "pyttsx3"):
            try:
                import pyttsx3  # noqa: F401
                return "pyttsx3"
            except Exception:
                if requested == "pyttsx3":
                    return "none"

        if requested in ("auto", "sapi") and sys.platform.startswith("win"):
            if shutil.which("powershell"):
                return "sapi"
            if requested == "sapi":
                return "none"

        if requested in ("auto", "say") and sys.platform == "darwin":
            if shutil.which("say"):
                return "say"

        if requested in ("auto", "espeak"):
            for cmd in ("espeak-ng", "espeak"):
                if shutil.which(cmd):
                    return cmd

        return "none"

    def _cancel_current_speech(self):
        self._drain_queue()
        if self._backend == "sapi" and self._ps_proc is not None and self._ps_proc.poll() is None:
            try:
                self._ps_proc.stdin.write("STOP|\n")
                self._ps_proc.stdin.flush()
            except Exception:
                pass

    def set_enabled(self, enabled):
        self.enabled = bool(enabled)
        if not self.enabled:
            self._cancel_current_speech()
            with self._lock:
                self._last_spoken_text = ""
                self._last_spoken_at = None

    def toggle(self):
        self.set_enabled(not self.enabled)
        if self.enabled:
            self.speak("Voice on", key="toggle", priority=2, force=True, interrupt=True)
        return self.enabled

    def reset_session(self):
        with self._lock:
            self._last_rep_spoken = 0
            self._spoke_depth_this_rep = False
            self._spoke_calibration = False
            self._spoke_ready = False
            self._framing_lost_since = None
            self._shallow_since = None
            self._last_key_time.clear()
        self._cancel_current_speech()

    def _drain_queue(self):
        try:
            while True:
                self._queue.get_nowait()
        except queue.Empty:
            pass

    def speak(self, text, key=None, priority=1, cooldown=None, force=False, interrupt=False, now=None):
        """Queue a spoken cue immediately (interrupt=True cancels any stale speech first)."""
        if not text:
            return False
        if not self.enabled and not force:
            return False

        now = time.monotonic() if now is None else float(now)
        key = key or text
        key_cooldown = self.repeat_cooldown_seconds if cooldown is None else float(cooldown)

        with self._lock:
            if not force:
                effective_gap = self.min_gap_seconds * (0.5 if priority >= 3 else 1.0)
                if self._last_any_time is not None and (now - self._last_any_time) < effective_gap:
                    return False
                last_k = self._last_key_time.get(key)
                if last_k is not None and (now - last_k) < key_cooldown:
                    return False

            self._last_any_time = now
            self._last_key_time[key] = now
            self._last_spoken_text = str(text)
            self._last_spoken_at = now

        if self._backend == "none":
            return True

        # Single-slot queue: drop any waiting stale cue so the newest cue plays immediately
        self._drain_queue()
        try:
            self._queue.put_nowait((str(text), bool(interrupt or priority >= 2)))
        except queue.Full:
            return False
        return True

    def speak_welcome_once(self, now=None):
        if not self.enabled or not self.speak_welcome or self._spoke_welcome:
            return None
        self._spoke_welcome = True
        msg = "Movexa ready"
        if self.speak(msg, key="welcome", priority=1, force=True, interrupt=False, now=now):
            return msg
        return None

    def announce_exercise(self, exercise_name):
        if not self.enabled:
            return None
        self.speak(str(exercise_name), key="exercise_switch", priority=2, force=True, interrupt=True)
        return str(exercise_name)

    def speak_session_complete(self, total_reps, wait_seconds=2.0):
        """Interrupt any stale cue and speak a brief closing summary."""
        if not self.enabled or self._backend == "none":
            return None
        if total_reps == 0:
            msg = "Session saved"
        elif total_reps == 1:
            msg = "Saved. 1 rep."
        else:
            msg = f"Saved. {total_reps} reps."
        self.speak(msg, key="session_done", priority=3, force=True, interrupt=True)
        deadline = time.monotonic() + max(0.2, wait_seconds)
        while not self._queue.empty() and time.monotonic() < deadline:
            time.sleep(0.03)
        time.sleep(0.25)
        return msg

    def _rep_message(self, squat_count, last_rep, is_squat=True):
        """Build a short, instant, exercise-appropriate rep confirmation cue."""
        if squat_count % 5 == 0:
            return f"{squat_count}, great"
        if last_rep and not last_rep.get("compensation_issues"):
            if is_squat and last_rep.get("max_hip_angle") is not None and last_rep["max_hip_angle"] < 145:
                return f"{squat_count}, stand tall"
            if last_rep.get("duration_seconds") is not None and last_rep["duration_seconds"] < 0.75:
                return f"{squat_count}, slower"
        return str(squat_count)

    def update(
        self,
        *,
        squat_state,
        squat_count,
        compensation_issues,
        is_confident,
        pose_detected,
        front_calibrating=False,
        leaning_without_squat=False,
        knee_angle=None,
        last_rep=None,
        is_squat=True,
        now=None,
    ):
        """Evaluate live state and emit at most one immediate, non-delayed cue."""
        now = time.monotonic() if now is None else float(now)
        if not self.enabled:
            return None

        # 1. Rep completed — interrupt immediately so the number matches the rep live
        if self.speak_reps and squat_count > self._last_rep_spoken:
            self._last_rep_spoken = squat_count
            self._spoke_depth_this_rep = False
            self._shallow_since = None
            msg = self._rep_message(squat_count, last_rep, is_squat=is_squat)
            if self.speak(msg, key=f"rep_{squat_count}", priority=2, force=True, interrupt=True, now=now):
                return msg

        # 2. Framing / calibration guidance (delayed so brief flickers stay silent)
        if not pose_detected or not is_confident:
            self._shallow_since = None
            if self._framing_lost_since is None:
                self._framing_lost_since = now
            elif now - self._framing_lost_since >= 3.0:
                msg = "Step back"
                if self.speak(msg, key="framing", priority=1, cooldown=7.0, interrupt=False, now=now):
                    return msg
            return None
        self._framing_lost_since = None

        if front_calibrating:
            if not self._spoke_calibration:
                msg = "Stand straight"
                if self.speak(msg, key="calibrate", priority=1, cooldown=10.0, interrupt=False, now=now):
                    self._spoke_calibration = True
                    return msg
            return None

        if self._spoke_calibration and not self._spoke_ready:
            self._spoke_ready = True
            msg = "Ready"
            if self.speak(msg, key="ready", priority=2, cooldown=10.0, interrupt=True, now=now):
                return msg

        if squat_state in ("STANDING", "READY"):
            self._spoke_depth_this_rep = False
            self._shallow_since = None

        # 3. Urgent form corrections preempt older speech immediately
        if compensation_issues:
            first_issue = compensation_issues[0]
            msg = ISSUE_PROMPTS.get(first_issue, first_issue)
            if self.speak(msg, key=f"issue_{first_issue}", priority=3, interrupt=True, now=now):
                return msg
            return None

        if leaning_without_squat:
            msg = "Drop hips"
            if self.speak(msg, key="lean_no_squat", priority=3, interrupt=True, now=now):
                return msg
            return None

        # 4. Crisp target confirmation once per rep (exercise-appropriate wording)
        if self.speak_depth_cue and squat_state in ("BOTTOM", "PEAK") and not self._spoke_depth_this_rep:
            self._shallow_since = None
            msg = "Good depth" if is_squat else "Good"
            if self.speak(msg, key="good_depth", priority=2, cooldown=1.2, interrupt=True, now=now):
                self._spoke_depth_this_rep = True
                return msg

        # 5. Gentle depth nudge only for squats when lingering mid-squat (> 1.5s)
        if (
            is_squat
            and squat_state == "DESCENDING"
            and knee_angle is not None
            and 102.0 <= knee_angle <= 130.0
        ):
            if self._shallow_since is None:
                self._shallow_since = now
            elif now - self._shallow_since >= 1.5:
                msg = "Deeper"
                if self.speak(msg, key="deeper_nudge", priority=1, cooldown=4.5, interrupt=False, now=now):
                    self._shallow_since = now
                    return msg
        else:
            self._shallow_since = None

        return None

    def _start_sapi(self):
        if self._ps_proc is not None and self._ps_proc.poll() is None:
            return True
        ps_script = (
            "Add-Type -AssemblyName System.Speech; "
            "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
            f"$s.Rate = {self.rate}; "
            "$s.Volume = 100; "
            "while (($line = [Console]::In.ReadLine()) -ne $null) { "
            "  if ($line -eq '__MOVEXA_EXIT__') { $s.SpeakAsyncCancelAll(); break } "
            "  if ($line -eq 'STOP|') { $s.SpeakAsyncCancelAll(); continue } "
            "  if ($line.StartsWith('NOW|')) { "
            "    $txt = $line.Substring(4).Trim(); "
            "    if ($txt.Length -gt 0) { $s.SpeakAsyncCancelAll(); [void]$s.SpeakAsync($txt) } "
            "  } elseif ($line.StartsWith('SAY|')) { "
            "    $txt = $line.Substring(4).Trim(); "
            "    if ($txt.Length -gt 0 -and $s.State -ne 'Speaking') { [void]$s.SpeakAsync($txt) } "
            "  } "
            "}"
        )
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            self._ps_proc = subprocess.Popen(
                ["powershell", "-NoProfile", "-Command", ps_script],
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                creationflags=creation_flags,
            )
            return True
        except Exception:
            self._ps_proc = None
            return False

    def _speak_blocking(self, text, interrupt=True):
        if self._backend == "sapi":
            if self._start_sapi() and self._ps_proc.stdin is not None:
                try:
                    clean = text.replace("\r", " ").replace("\n", " ").replace("|", " ").strip()
                    prefix = "NOW|" if interrupt else "SAY|"
                    self._ps_proc.stdin.write(prefix + clean + "\n")
                    self._ps_proc.stdin.flush()
                except Exception:
                    self._stop_sapi()
        elif self._backend == "pyttsx3":
            try:
                if self._pyttsx_engine is None:
                    import pyttsx3
                    self._pyttsx_engine = pyttsx3.init()
                    self._pyttsx_engine.setProperty("rate", 195)
                if interrupt:
                    self._pyttsx_engine.stop()
                self._pyttsx_engine.say(text)
                self._pyttsx_engine.runAndWait()
            except Exception:
                pass
        elif self._backend == "say":
            try:
                subprocess.run(["say", "-r", "210", text], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            except Exception:
                pass
        elif self._backend in ("espeak-ng", "espeak"):
            try:
                subprocess.run([self._backend, "-s", "190", text], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            except Exception:
                pass

    def _stop_sapi(self):
        proc = self._ps_proc
        self._ps_proc = None
        if proc is None:
            return
        try:
            if proc.stdin is not None and proc.poll() is None:
                proc.stdin.write("__MOVEXA_EXIT__\n")
                proc.stdin.flush()
                proc.stdin.close()
            proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    def _run_worker(self):
        while not self._stop_event.is_set():
            try:
                item = self._queue.get(timeout=0.2)
            except queue.Empty:
                continue
            if self._stop_event.is_set():
                break
            text, interrupt = item
            self._speak_blocking(text, interrupt=interrupt)
        self._stop_sapi()

    def close(self):
        self._stop_event.set()
        self._cancel_current_speech()
        if self._worker is not None and self._worker.is_alive():
            self._worker.join(timeout=2.0)
        self._stop_sapi()
