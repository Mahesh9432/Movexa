import json
from pathlib import Path
import tempfile

import numpy as np

from session_recorder import SessionRecorder, compute_doctor_analytics

with tempfile.TemporaryDirectory() as tmpdir:
    rec = SessionRecorder(output_root=tmpdir, session_id="abcdef12-3456", enabled=True, target_fps=10.0)
    frame = np.full((360, 640, 3), (36, 42, 48), dtype=np.uint8)

    # Write a few frames at advancing timestamps
    assert rec.write_frame(frame, now=0.0) is True
    assert rec.write_frame(frame, now=0.12) is True
    assert rec.write_frame(frame, now=0.25) is True

    snap = rec.save_snapshot(frame, key="rep_01_bottom", label="Rep #1 Bottom", now=0.15)
    assert snap is not None
    # Deduplicated key should not save twice
    assert rec.save_snapshot(frame, key="rep_01_bottom", label="Rep #1 Bottom", now=0.20) is None

    assert rec.record_event("VOICE", "Good depth", dedupe_key="v_gd", now=0.15) is True
    assert rec.record_event("REP", "Rep #1 (Normal Squat)", dedupe_key="r_1", now=0.30) is True

    final_payload = {
        "session_id": "abcdef12-3456",
        "exercise": "Squat",
        "repetitions": 2,
        "current_phase": "STANDING",
        "knee_angle": 168.0,
        "feedback": "Stand straight",
        "session_summary": {"total_reps": 2, "duration_seconds": 6.0, "reps_per_minute": 20.0},
        "individual_repetitions": [
            {
                "rep_number": 1,
                "min_knee_angle": 94.0,
                "max_knee_angle": 168.0,
                "rom_degrees": 74.0,
                "min_hip_angle": 65.0,
                "max_hip_angle": 166.0,
                "hip_rom_degrees": 101.0,
                "max_back_angle": 47.0,
                "squat_depth_category": "Normal Squat",
                "duration_seconds": 1.8,
                "sample_count": 48,
                "assessment_status": "ASSESSED",
                "compensation_issues": ["Excessive Forward Lean"],
            },
            {
                "rep_number": 2,
                "min_knee_angle": 82.0,
                "max_knee_angle": 170.0,
                "rom_degrees": 88.0,
                "min_hip_angle": 58.0,
                "max_hip_angle": 170.0,
                "hip_rom_degrees": 112.0,
                "max_back_angle": 25.0,
                "squat_depth_category": "Deep Squat",
                "duration_seconds": 2.0,
                "sample_count": 52,
                "assessment_status": "ASSESSED",
                "compensation_issues": [],
            },
        ],
        "compensation_issues": [],
    }

    info = rec.finalize(final_payload)
    assert info is not None
    assert info["frames_recorded"] == 3
    assert info["snapshots_saved"] == 1
    assert Path(info["video_path"]).exists()
    assert Path(info["summary_path"]).exists()
    assert Path(info["report_path"]).exists()

    summary_json = json.loads(Path(info["summary_path"]).read_text(encoding="utf-8"))
    assert summary_json["doctor_analytics"]["deep_squats"] == 1
    assert summary_json["doctor_analytics"]["normal_squats"] == 1
    assert summary_json["doctor_analytics"]["compensation_frequency"] == {"Excessive Forward Lean": 1}

    report_html = Path(info["report_path"]).read_text(encoding="utf-8")
    assert "Clinical Exercise Review" in report_html
    assert "Excessive Forward Lean" in report_html
    assert "Rep #1 Bottom" in report_html

empty_analytics = compute_doctor_analytics([])
assert empty_analytics["assessed_reps"] == 0

print("All session recorder tests passed!")
