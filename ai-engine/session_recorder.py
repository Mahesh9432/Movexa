from collections import Counter
from datetime import datetime
import html
import json
from pathlib import Path
import shutil
import subprocess
import time

import cv2


_REPORT_LABELS = {
    "Squat": {
        "rom_kpi": "Avg Knee ROM",
        "sec_kpi": "Avg Min Hip",
        "split_kpi": "Depth Split",
        "pri_col": "Knee Min → Max",
        "sec_col": "Hip Min → Max",
        "cat_col": "Depth",
        "consistency_noun": "squat depth",
    },
    "Shoulder Abduction": {
        "rom_kpi": "Avg Shoulder ROM",
        "sec_kpi": "Avg Min Elbow",
        "split_kpi": "Category Split",
        "pri_col": "Shoulder Min → Max",
        "sec_col": "Elbow Min → Max",
        "cat_col": "Result",
        "consistency_noun": "raise height",
    },
    "Shoulder Flexion": {
        "rom_kpi": "Avg Shoulder ROM",
        "sec_kpi": "Avg Min Elbow",
        "split_kpi": "Category Split",
        "pri_col": "Shoulder Min → Max",
        "sec_col": "Elbow Min → Max",
        "cat_col": "Result",
        "consistency_noun": "reach height",
    },
    "Overhead Press": {
        "rom_kpi": "Avg Shoulder ROM",
        "sec_kpi": "Avg Min Elbow",
        "split_kpi": "Category Split",
        "pri_col": "Shoulder Min → Max",
        "sec_col": "Elbow Min → Max",
        "cat_col": "Result",
        "consistency_noun": "press height",
    },
    "Elbow Flexion": {
        "rom_kpi": "Avg Elbow ROM",
        "sec_kpi": "Avg Min Shoulder",
        "split_kpi": "Category Split",
        "pri_col": "Elbow Min → Max",
        "sec_col": "Shoulder Min → Max",
        "cat_col": "Result",
        "consistency_noun": "curl flexion",
    },
    "Knee Extension": {
        "rom_kpi": "Avg Knee ROM",
        "sec_kpi": "Avg Min Hip",
        "split_kpi": "Category Split",
        "pri_col": "Knee Min → Max",
        "sec_col": "Hip Min → Max",
        "cat_col": "Result",
        "consistency_noun": "knee extension",
    },
    "Hip Abduction": {
        "rom_kpi": "Avg Abduction ROM",
        "sec_kpi": "Avg Min Knee",
        "split_kpi": "Category Split",
        "pri_col": "Abduction Min → Max",
        "sec_col": "Knee Min → Max",
        "cat_col": "Result",
        "consistency_noun": "abduction angle",
    },
}


def _labels_for_exercise(exercise):
    return _REPORT_LABELS.get(exercise, _REPORT_LABELS["Squat"])


def _transcode_to_h264(video_path):
    """If ffmpeg is installed, transcode mp4v -> browser-playable H.264 yuv420p."""
    if video_path is None or not Path(video_path).exists():
        return video_path, False
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return video_path, False
    src = Path(video_path)
    tmp = src.with_name(src.stem + "_h264.mp4")
    try:
        proc = subprocess.run(
            [
                ffmpeg, "-y", "-loglevel", "error",
                "-i", str(src),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                str(tmp),
            ],
            capture_output=True,
            timeout=90,
        )
        if proc.returncode == 0 and tmp.exists() and tmp.stat().st_size > 1000:
            tmp.replace(src)
            return src, True
    except Exception:
        pass
    if tmp.exists():
        try:
            tmp.unlink()
        except Exception:
            pass
    return video_path, False


def _avg(values):
    valid = [v for v in values if v is not None]
    return round(sum(valid) / len(valid), 2) if valid else None


def compute_doctor_analytics(completed_reps, exercise="Squat"):
    """Aggregate clinically useful metrics & exercise-aware notes for doctor review."""
    is_squat = (exercise == "Squat")
    labels = _labels_for_exercise(exercise)
    total = len(completed_reps)
    if total == 0:
        return {
            "assessed_reps": 0,
            "deep_squats": 0,
            "normal_squats": 0,
            "avg_knee_rom": None,
            "avg_min_knee_angle": None,
            "avg_min_hip_angle": None,
            "avg_max_back_angle": None,
            "avg_rep_duration": None,
            "compensation_frequency": {},
            "clinical_notes": ["No completed repetitions recorded in this session."],
        }

    assessed = sum(1 for r in completed_reps if r.get("assessment_status") == "ASSESSED")
    deep = sum(1 for r in completed_reps if r.get("squat_depth_category") == "Deep Squat")
    normal = sum(1 for r in completed_reps if r.get("squat_depth_category") == "Normal Squat")

    comp_counter = Counter()
    limited_hip_ext = 0
    for rep in completed_reps:
        for iss in rep.get("compensation_issues", []):
            comp_counter[iss] += 1
        if is_squat:
            max_hip = rep.get("max_hip_angle")
            if max_hip is not None and max_hip < 145:
                limited_hip_ext += 1

    notes = []
    if comp_counter:
        for iss, cnt in comp_counter.most_common():
            notes.append(f"{iss} observed in {cnt} of {total} reps.")
    else:
        notes.append("No compensation patterns flagged across completed reps.")

    if is_squat and limited_hip_ext > 0:
        notes.append(
            f"Incomplete hip extension at standing (<145 deg) on {limited_hip_ext} of {total} reps."
        )

    min_knees = [r.get("min_knee_angle") for r in completed_reps if r.get("min_knee_angle") is not None]
    peak_vals = [
        (r.get("max_knee_angle") if (not is_squat and exercise != "Elbow Flexion") else r.get("min_knee_angle"))
        for r in completed_reps
    ]
    peak_vals = [v for v in peak_vals if v is not None]
    if len(peak_vals) >= 2:
        spread = round(max(peak_vals) - min(peak_vals), 1)
        noun = labels["consistency_noun"].capitalize()
        if spread > 30:
            notes.append(f"{noun} varied widely across reps ({spread} deg spread).")
        else:
            notes.append(f"Consistent {labels['consistency_noun']} across reps ({spread} deg spread).")

    return {
        "assessed_reps": assessed,
        "deep_squats": deep,
        "normal_squats": normal,
        "avg_knee_rom": _avg([r.get("rom_degrees") for r in completed_reps]),
        "avg_min_knee_angle": _avg(min_knees),
        "avg_min_hip_angle": _avg([r.get("min_hip_angle") for r in completed_reps]),
        "avg_max_back_angle": _avg([r.get("max_back_angle") for r in completed_reps]),
        "avg_rep_duration": _avg([r.get("duration_seconds") for r in completed_reps]),
        "compensation_frequency": dict(comp_counter),
        "clinical_notes": notes,
    }


def _build_doctor_html(payload):
    """Render a clean, self-contained HTML report for physician/physiotherapist review."""
    sid = html.escape(str(payload.get("session_id", "")))
    exercise = html.escape(str(payload.get("exercise", "Squat")))
    started = html.escape(str(payload.get("started_at", "")))
    ended = html.escape(str(payload.get("ended_at", "")))
    summary = payload.get("session_summary") or {}
    analytics = payload.get("doctor_analytics") or {}
    reps = payload.get("individual_repetitions") or []
    snapshots = payload.get("key_snapshots") or []
    events = payload.get("key_events") or []
    video_name = payload.get("video_filename")

    def fmt(val, suffix=""):
        return f"{val}{suffix}" if val is not None else "--"

    # Build notes list
    notes_html = "".join(f"<li>{html.escape(n)}</li>" for n in analytics.get("clinical_notes", []))

    # Build compensation badges
    comp_freq = analytics.get("compensation_frequency") or {}
    if comp_freq:
        comp_html = "".join(
            f'<span class="chip warn">{html.escape(k)}: {v}x</span>'
            for k, v in comp_freq.items()
        )
    else:
        comp_html = '<span class="chip ok">None detected</span>'

    # Build reps table rows
    rep_rows = []
    for r in reps:
        issues = r.get("compensation_issues") or []
        flags_html = (
            ", ".join(html.escape(i) for i in issues) if issues else "Clean"
        )
        cat = html.escape(str(r.get("squat_depth_category") or "--"))
        status = html.escape(str(r.get("assessment_status") or "--"))
        rep_rows.append(
            f"<tr>"
            f"<td>#{r.get('rep_number')}</td>"
            f"<td>{fmt(r.get('min_knee_angle'), '°')} → {fmt(r.get('max_knee_angle'), '°')}</td>"
            f"<td>{fmt(r.get('rom_degrees'), '°')}</td>"
            f"<td>{fmt(r.get('min_hip_angle'), '°')} → {fmt(r.get('max_hip_angle'), '°')}</td>"
            f"<td>{fmt(r.get('max_back_angle'), '°')}</td>"
            f"<td>{cat}</td>"
            f"<td>{fmt(r.get('duration_seconds'), ' s')}</td>"
            f"<td>{flags_html}</td>"
            f"<td><span class='badge {'ok' if status == 'ASSESSED' else 'warn'}'>{status}</span></td>"
            f"</tr>"
        )
    reps_table_body = (
        "".join(rep_rows)
        if rep_rows
        else '<tr><td colspan="9" class="muted">No repetitions completed.</td></tr>'
    )

    # Snapshot gallery
    snap_cards = []
    for snap in snapshots:
        rel = html.escape(f"key_frames/{snap['filename']}")
        label = html.escape(snap["label"])
        ts = snap["timestamp_s"]
        snap_cards.append(
            f'<figure class="snap">'
            f'<img src="{rel}" alt="{label}" loading="lazy">'
            f'<figcaption><strong>{label}</strong> · {ts:.1f}s</figcaption>'
            f'</figure>'
        )
    snaps_html = (
        "".join(snap_cards)
        if snap_cards
        else '<p class="muted">No keyframe snapshots captured.</p>'
    )

    # Event timeline (capped cleanly for readability)
    ev_rows = "".join(
        f"<tr><td class='mono'>{ev['timestamp_s']:05.1f}s</td>"
        f"<td><span class='badge info'>{html.escape(ev['type'])}</span></td>"
        f"<td>{html.escape(ev['message'])}</td></tr>"
        for ev in events[:60]
    )
    if not ev_rows:
        ev_rows = '<tr><td colspan="3" class="muted">No events recorded.</td></tr>'

    video_is_h264 = bool(payload.get("video_h264", False))
    if video_name:
        safe_v = html.escape(video_name)
        hint = (
            ""
            if video_is_h264
            else ' <span class="muted">· If your browser shows a blank player for <code>mp4v</code>, open in VLC/Media Player or install <code>ffmpeg</code> for inline H.264.</span>'
        )
        video_section = (
            f'<video controls preload="metadata" src="{safe_v}"></video>'
            f'<div class="sub" style="margin-top:8px;"><a href="{safe_v}" download style="color:var(--accent);text-decoration:none;font-weight:600;">Download video ({safe_v})</a>{hint}</div>'
        )
    else:
        video_section = '<p class="muted">No video file recorded.</p>'

    labels = _labels_for_exercise(payload.get("exercise", "Squat"))
    is_squat_rep = (payload.get("exercise", "Squat") == "Squat")
    if is_squat_rep:
        split_val = f"{analytics.get('deep_squats', 0)}D / {analytics.get('normal_squats', 0)}N"
    else:
        cat_counts = Counter(r.get("squat_depth_category") or "Other" for r in reps)
        split_val = f"{analytics.get('assessed_reps', 0)}/{len(reps)}" if not cat_counts else f"{cat_counts.most_common(1)[0][1]} / {len(reps)}"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Movexa Doctor Review — {sid[:8]}</title>
<style>
  :root {{
    --bg: #0f1419; --card: #171e26; --border: #2a3440;
    --text: #f3f6f8; --muted: #9aa7b4; --accent: #2dd4bf;
    --ok: #34d399; --warn: #fbbf24; --bad: #f87171;
  }}
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); padding: 28px; line-height: 1.5; }}
  .wrap {{ max-width: 1120px; margin: 0 auto; }}
  header {{ display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 22px; flex-wrap: wrap; gap: 12px; }}
  h1 {{ margin: 0; font-size: 24px; letter-spacing: 0.3px; }}
  .brand {{ color: var(--accent); }}
  .sub {{ color: var(--muted); font-size: 13px; margin-top: 4px; }}
  .btn {{ background: var(--accent); color: #0b1116; border: none; padding: 9px 14px; border-radius: 8px; font-weight: 600; cursor: pointer; }}
  .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 22px; }}
  .kpi {{ background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }}
  .kpi .label {{ color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; }}
  .kpi .val {{ font-size: 24px; font-weight: 700; margin-top: 4px; }}
  .card {{ background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; margin-bottom: 20px; }}
  h2 {{ margin: 0 0 12px; font-size: 16px; color: var(--text); }}
  video {{ width: 100%; max-height: 520px; border-radius: 10px; background: #000; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; }}
  th, td {{ padding: 9px 10px; border-bottom: 1px solid var(--border); text-align: left; }}
  th {{ color: var(--muted); font-weight: 600; font-size: 12px; text-transform: uppercase; }}
  .mono {{ font-family: ui-monospace, SFMono-Regular, Consolas, monospace; color: var(--accent); }}
  .muted {{ color: var(--muted); }}
  .chip, .badge {{ display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; margin-right: 6px; margin-bottom: 6px; }}
  .ok {{ background: rgba(52,211,153,0.16); color: var(--ok); }}
  .warn {{ background: rgba(251,191,36,0.16); color: var(--warn); }}
  .info {{ background: rgba(45,212,191,0.16); color: var(--accent); }}
  .snaps {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }}
  .snap {{ margin: 0; background: #10161c; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }}
  .snap img {{ width: 100%; display: block; }}
  .snap figcaption {{ padding: 8px 10px; font-size: 12px; color: var(--muted); }}
  ul {{ margin: 8px 0 0; padding-left: 18px; }}
  li {{ margin-bottom: 4px; }}
  @media print {{ body {{ background: #fff; color: #111; }} .card, .kpi {{ border-color: #ddd; background: #fff; }} .btn {{ display: none; }} video {{ display: none; }} }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1><span class="brand">MOVEXA</span> · Clinical Exercise Review</h1>
      <div class="sub">Exercise: <strong>{exercise}</strong> · Session ID: <span class="mono">{sid}</span> · {started} → {ended}</div>
    </div>
    <button class="btn" onclick="window.print()">Print / Save PDF</button>
  </header>

  <section class="grid">
    <div class="kpi"><div class="label">Total Reps</div><div class="val">{summary.get('total_reps', 0)}</div></div>
    <div class="kpi"><div class="label">Duration</div><div class="val">{fmt(summary.get('duration_seconds'), 's')}</div></div>
    <div class="kpi"><div class="label">Pace</div><div class="val">{fmt(summary.get('reps_per_minute'))}/m</div></div>
    <div class="kpi"><div class="label">{html.escape(labels['rom_kpi'])}</div><div class="val">{fmt(analytics.get('avg_knee_rom'), '°')}</div></div>
    <div class="kpi"><div class="label">{html.escape(labels['sec_kpi'])}</div><div class="val">{fmt(analytics.get('avg_min_hip_angle'), '°')}</div></div>
    <div class="kpi"><div class="label">Avg Max Back</div><div class="val">{fmt(analytics.get('avg_max_back_angle'), '°')}</div></div>
    <div class="kpi"><div class="label">{html.escape(labels['split_kpi'])}</div><div class="val">{html.escape(split_val)}</div></div>
  </section>

  <section class="card">
    <h2>Clinical Notes &amp; Compensation Summary</h2>
    <div>{comp_html}</div>
    <ul>{notes_html}</ul>
  </section>

  <section class="card">
    <h2>Annotated Session Video</h2>
    {video_section}
  </section>

  <section class="card">
    <h2>Per-Repetition Biomechanics</h2>
    <div style="overflow-x:auto;">
      <table>
        <thead>
          <tr><th>Rep</th><th>{html.escape(labels['pri_col'])}</th><th>ROM</th><th>{html.escape(labels['sec_col'])}</th><th>Back Max</th><th>{html.escape(labels['cat_col'])}</th><th>Time</th><th>Flags</th><th>Status</th></tr>
        </thead>
        <tbody>{reps_table_body}</tbody>
      </table>
    </div>
  </section>

  <section class="card">
    <h2>Key Posture Snapshots</h2>
    <div class="snaps">{snaps_html}</div>
  </section>

  <section class="card">
    <h2>Event Timeline</h2>
    <table>
      <thead><tr><th style="width:90px;">Time</th><th style="width:120px;">Type</th><th>Details</th></tr></thead>
      <tbody>{ev_rows}</tbody>
    </table>
  </section>
  <p class="sub">Note: Provisional AI-assisted telerehabilitation measurements for clinical review — not a standalone medical diagnosis.</p>
</div>
</body>
</html>"""


class SessionRecorder:
    """
    Captures an annotated clinical review video, key posture snapshots,
    structured JSON summary, and a self-contained HTML report for doctor review.
    """

    def __init__(
        self,
        output_root=None,
        session_id="session",
        enabled=True,
        target_fps=20.0,
        max_snapshots=12,
    ):
        self.output_root = Path(output_root) if output_root else Path(__file__).parent / "recordings"
        self.session_id = str(session_id)
        self.enabled = bool(enabled)
        self.target_fps = float(max(5.0, min(30.0, target_fps)))
        self.max_snapshots = int(max(1, max_snapshots))

        self.recording = self.enabled
        self.started_at = datetime.now().astimezone().isoformat(timespec="seconds")
        self._start_mono = time.monotonic()

        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        short_id = self.session_id[:8]
        self.session_dir = self.output_root / f"session_{stamp}_{short_id}"
        self.keyframes_dir = self.session_dir / "key_frames"
        self.video_path = None
        self.video_filename = None
        self.summary_path = self.session_dir / "session_summary.json"
        self.report_path = self.session_dir / "doctor_report.html"

        self._writer = None
        self._frame_size = None
        self._last_write_time = 0.0
        self.frames_recorded = 0
        self.key_snapshots = []
        self.key_events = []
        self._saved_snapshot_keys = set()
        self._last_event_key_time = {}

        if self.enabled:
            self.keyframes_dir.mkdir(parents=True, exist_ok=True)

    def set_enabled(self, enabled):
        self.enabled = bool(enabled)
        self.recording = self.enabled

    def toggle_recording(self):
        if not self.enabled:
            return False
        self.recording = not self.recording
        state = "RESUMED" if self.recording else "PAUSED"
        self.record_event("RECORDING", f"Video capture {state.lower()}")
        return self.recording

    def _open_writer(self, frame, max_width=1280):
        h, w = frame.shape[:2]
        # Keep doctor MP4 compact & fast to encode (720p) while live UI & JPG snapshots stay full 1080p
        if w > max_width:
            scale = max_width / float(w)
            rw = int(round(w * scale))
            rh = int(round(h * scale))
            rw -= rw % 2
            rh -= rh % 2
            self._frame_size = (rw, rh)
        else:
            self._frame_size = (w, h)
        # Try MP4 first for direct browser playback; fall back to XVID/AVI if unavailable
        candidates = [
            ("doctor_review.mp4", "mp4v"),
            ("doctor_review.avi", "XVID"),
        ]
        for filename, codec in candidates:
            path = self.session_dir / filename
            fourcc = cv2.VideoWriter_fourcc(*codec)
            writer = cv2.VideoWriter(str(path), fourcc, self.target_fps, self._frame_size)
            if writer.isOpened():
                self._writer = writer
                self.video_path = path
                self.video_filename = filename
                return True
            writer.release()
        self._writer = None
        return False

    def write_frame(self, frame, now=None):
        """Write an annotated frame to disk, throttled smoothly to target_fps."""
        if not self.enabled or not self.recording or frame is None:
            return False

        now = time.monotonic() if now is None else float(now)
        if self._writer is None:
            if not self._open_writer(frame):
                return False

        min_interval = 1.0 / self.target_fps
        if self.frames_recorded > 0 and (now - self._last_write_time) < min_interval * 0.85:
            return False

        h, w = frame.shape[:2]
        out_frame = (
            cv2.resize(frame, self._frame_size)
            if (w, h) != self._frame_size
            else frame
        )
        self._writer.write(out_frame)
        self._last_write_time = now
        self.frames_recorded += 1
        return True

    def save_snapshot(self, frame, key, label, now=None):
        """Save a deduplicated annotated keyframe JPG for the doctor report."""
        if not self.enabled or frame is None:
            return None
        if key in self._saved_snapshot_keys or len(self.key_snapshots) >= self.max_snapshots:
            return None

        self._saved_snapshot_keys.add(key)
        now = time.monotonic() if now is None else float(now)
        ts = round(max(0.0, now - self._start_mono), 2)
        safe_key = "".join(ch if ch.isalnum() or ch in ("_", "-") else "_" for ch in str(key))
        filename = f"{len(self.key_snapshots) + 1:02d}_{safe_key}.jpg"
        path = self.keyframes_dir / filename
        cv2.imwrite(str(path), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
        entry = {"filename": filename, "label": str(label), "timestamp_s": ts}
        self.key_snapshots.append(entry)
        return entry

    def record_event(self, event_type, message, dedupe_key=None, cooldown=2.0, now=None):
        """Record a timestamped event in the session timeline."""
        if not self.enabled:
            return False
        now = time.monotonic() if now is None else float(now)
        if dedupe_key is not None:
            last_t = self._last_event_key_time.get(dedupe_key)
            if last_t is not None and (now - last_t) < cooldown:
                return False
            self._last_event_key_time[dedupe_key] = now

        ts = round(max(0.0, now - self._start_mono), 2)
        self.key_events.append({"timestamp_s": ts, "type": str(event_type), "message": str(message)})
        return True

    def finalize(self, final_json_result):
        """Close video writer and generate doctor JSON summary + HTML report."""
        if self._writer is not None:
            self._writer.release()
            self._writer = None

        if not self.enabled:
            return None

        ended_at = datetime.now().astimezone().isoformat(timespec="seconds")
        video_h264 = False
        if self.video_path is not None and self.video_filename == "doctor_review.mp4":
            self.video_path, video_h264 = _transcode_to_h264(self.video_path)
        exercise = final_json_result.get("exercise", "Squat")
        analytics = compute_doctor_analytics(
            final_json_result.get("individual_repetitions") or [],
            exercise=exercise,
        )

        payload = dict(final_json_result)
        payload.update({
            "started_at": self.started_at,
            "ended_at": ended_at,
            "recording_dir": str(self.session_dir),
            "video_path": str(self.video_path) if self.video_path else None,
            "video_filename": self.video_filename,
            "video_h264": video_h264,
            "frames_recorded": self.frames_recorded,
            "video_fps": self.target_fps,
            "doctor_analytics": analytics,
            "key_snapshots": self.key_snapshots,
            "key_events": self.key_events,
            "report_path": str(self.report_path),
            "summary_path": str(self.summary_path),
        })

        self.summary_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        self.report_path.write_text(_build_doctor_html(payload), encoding="utf-8")

        return {
            "recording_dir": str(self.session_dir),
            "video_path": str(self.video_path) if self.video_path else None,
            "summary_path": str(self.summary_path),
            "report_path": str(self.report_path),
            "frames_recorded": self.frames_recorded,
            "snapshots_saved": len(self.key_snapshots),
            "doctor_analytics": analytics,
        }
