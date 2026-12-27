import queue
import shutil
import subprocess
import sys
import threading
import time


# Closed grammar phrases mapped to normalized actions
COMMAND_MAP = {
    "stop": "stop",
    "stop session": "stop",
    "quit": "stop",
    "exit": "stop",
    "finish": "stop",
    "end session": "stop",
    "reset": "reset",
    "restart": "reset",
    "reset session": "reset",
    "pause": "pause",
    "pause recording": "pause",
    "resume": "resume",
    "continue": "resume",
    "start recording": "resume",
    "mute": "mute",
    "quiet": "mute",
    "silence": "mute",
    "unmute": "unmute",
    "voice on": "unmute",
    "speak": "unmute",
    "next exercise": "next_exercise",
    "switch exercise": "next_exercise",
    "change exercise": "next_exercise",
}


class VoiceCommandListener:
    """
    Offline, non-blocking hands-free microphone command listener for Windows.

    Uses built-in System.Speech.Recognition with a strict closed grammar so
    recognition is fast, private/local, and needs no extra Python packages.
    Falls back silently if no microphone or recognizer is available.
    """

    def __init__(
        self,
        enabled=True,
        min_confidence=0.70,
        stop_confidence=0.75,
        cooldown_seconds=1.2,
        backend="auto",
        echo_guard=None,
    ):
        self.enabled = bool(enabled)
        self.min_confidence = float(min_confidence)
        self.stop_confidence = float(stop_confidence)
        self.cooldown_seconds = float(cooldown_seconds)
        self._echo_guard = echo_guard

        self._queue = queue.Queue(maxsize=4)
        self._stop_event = threading.Event()
        self._ready_event = threading.Event()
        self._proc = None
        self._reader_thread = None
        self._last_action_time = {}

        self.available = False
        self.status_message = "disabled"
        self._backend = self._select_backend(backend)

        if self.enabled and self._backend == "sapi":
            self._reader_thread = threading.Thread(target=self._run_sapi_listener, daemon=True)
            self._reader_thread.start()
            # Wait briefly so caller can display accurate MIC status
            self._ready_event.wait(timeout=2.5)
        elif not self.enabled:
            self.status_message = "disabled"
        else:
            self.status_message = "unavailable (Windows System.Speech required)"

    def _select_backend(self, requested):
        if requested == "none":
            return "none"
        if requested in ("auto", "sapi") and sys.platform.startswith("win") and shutil.which("powershell"):
            return "sapi"
        return "none"

    def _parse_and_enqueue(self, raw_line, now=None):
        """Parse recognizer stdout lines and return normalized action if accepted."""
        line = (raw_line or "").strip()
        if not line:
            return None

        if line.startswith("READY|"):
            self.available = True
            self.status_message = line.split("|", 1)[1].strip() or "ready"
            self._ready_event.set()
            return None

        if line.startswith("ERROR|"):
            self.available = False
            raw_err = line.split("|", 1)[1].strip() or "error"
            if "SetInputToDefaultAudioDevice" in raw_err or "requested data item" in raw_err.lower():
                self.status_message = "No default microphone enabled in Windows Sound Settings"
            else:
                self.status_message = raw_err
            self._ready_event.set()
            return None

        if not line.startswith("CMD|"):
            return None

        parts = line.split("|", 2)
        if len(parts) != 3:
            return None

        try:
            confidence = float(parts[1])
        except ValueError:
            return None

        phrase = parts[2].strip().lower()
        action = COMMAND_MAP.get(phrase)
        if action is None:
            return None

        threshold = self.stop_confidence if action == "stop" else self.min_confidence
        if confidence < threshold:
            return None

        # Ignore commands fired while our own VoiceCoach audio is actively playing
        if self._echo_guard is not None:
            try:
                if self._echo_guard():
                    return None
            except Exception:
                pass

        now = time.monotonic() if now is None else float(now)
        last_t = self._last_action_time.get(action)
        if last_t is not None and (now - last_t) < self.cooldown_seconds:
            return None
        self._last_action_time[action] = now

        if self._queue.full():
            try:
                self._queue.get_nowait()
            except queue.Empty:
                pass
        try:
            self._queue.put_nowait((action, phrase, round(confidence, 2)))
        except queue.Full:
            return None
        return action

    def poll(self):
        """Non-blocking poll returning (action, phrase, confidence) or None."""
        try:
            return self._queue.get_nowait()
        except queue.Empty:
            return None

    def _build_ps_script(self):
        escaped = ",".join("'" + p.replace("'", "''") + "'" for p in COMMAND_MAP.keys())
        return (
            "$ErrorActionPreference = 'Stop'; "
            "try { "
            "  Add-Type -AssemblyName System.Speech; "
            "  $regs = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers(); "
            "  if ($regs.Count -eq 0) { throw 'No offline speech recognizer installed' } "
            "  $info = $regs | Where-Object { $_.Culture.Name -like 'en*' } | Select-Object -First 1; "
            "  if ($null -eq $info) { $info = $regs[0] } "
            "  $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info); "
            "  $rec.SetInputToDefaultAudioDevice(); "
            f"  $choices = New-Object System.Speech.Recognition.Choices(@({escaped})); "
            "  $gb = New-Object System.Speech.Recognition.GrammarBuilder; "
            "  $gb.Culture = $rec.RecognizerInfo.Culture; "
            "  $gb.Append($choices); "
            "  $grammar = New-Object System.Speech.Recognition.Grammar($gb); "
            "  $rec.LoadGrammar($grammar); "
            "  $rec.InitialSilenceTimeout = [TimeSpan]::Zero; "
            "  $rec.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(350); "
            "  [Console]::Out.WriteLine('READY|' + $rec.RecognizerInfo.Culture.Name); "
            "  [Console]::Out.Flush(); "
            "  while ($true) { "
            "    $res = $rec.Recognize([TimeSpan]::FromMilliseconds(500)); "
            "    if ($null -ne $res) { "
            "      $conf = $res.Confidence.ToString([System.Globalization.CultureInfo]::InvariantCulture); "
            "      [Console]::Out.WriteLine('CMD|' + $conf + '|' + $res.Text); "
            "      [Console]::Out.Flush(); "
            "    } "
            "  } "
            "} catch { "
            "  [Console]::Out.WriteLine('ERROR|' + $_.Exception.Message); "
            "  [Console]::Out.Flush(); "
            "}"
        )

    def _run_sapi_listener(self):
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            self._proc = subprocess.Popen(
                ["powershell", "-NoProfile", "-Command", self._build_ps_script()],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                creationflags=creation_flags,
            )
        except Exception as e:
            self.available = False
            self.status_message = str(e)
            self._ready_event.set()
            return

        try:
            while not self._stop_event.is_set() and self._proc.stdout is not None:
                line = self._proc.stdout.readline()
                if not line:
                    break
                self._parse_and_enqueue(line)
        finally:
            self._ready_event.set()
            self._terminate_proc()

    def _terminate_proc(self):
        proc = self._proc
        self._proc = None
        if proc is None:
            return
        try:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    def close(self):
        self._stop_event.set()
        self._terminate_proc()
        if self._reader_thread is not None and self._reader_thread.is_alive():
            self._reader_thread.join(timeout=1.5)
