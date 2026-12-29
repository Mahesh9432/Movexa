from app.services.ai_metrics_adapter import adapt_ai_result


def test_adapt_ai_result_preserves_darshan_pr4_fields():
    payload = {
        "session_id": "00000000-0000-0000-0000-000000000001",
        "exercise": "Squat",
        "compensation_issues": ["Excessive Forward Lean"],
        "individual_repetitions": [
            {
                "rep_number": 1,
                "min_knee_angle": 85.0,
                "max_knee_angle": 168.0,
                "rom_degrees": 83.0,
                "min_hip_angle": 74.5,
                "max_hip_angle": 171.2,
                "hip_rom_degrees": 96.7,
                "max_back_angle": 46.5,
                "squat_depth_category": "Deep Squat",
                "duration_seconds": 2.1,
                "sample_count": 24,
                "assessment_status": "ASSESSED",
                "compensation_issues": ["Excessive Forward Lean"],
            }
        ],
    }

    batch = adapt_ai_result(payload)
    assert len(batch.repetitions_data) == 1
    rep = batch.repetitions_data[0]
    assert rep.range_of_motion == 83.0
    assert rep.compensation_flags == ["Excessive Forward Lean"]
    assert rep.detected_issues == ["Excessive Forward Lean"]
    assert rep.feedback == "Deep Squat"
    assert rep.movement_data["exercise"] == "Squat"
    assert rep.movement_data["min_hip_angle"] == 74.5
    assert rep.movement_data["max_hip_angle"] == 171.2
    assert rep.movement_data["hip_rom_degrees"] == 96.7
    assert rep.movement_data["max_back_angle"] == 46.5
    assert rep.movement_data["squat_depth_category"] == "Deep Squat"
