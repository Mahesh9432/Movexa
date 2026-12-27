from voice_coach import VoiceCoach

# Use backend="none" so unit tests run silently & deterministically
coach = VoiceCoach(
    enabled=True,
    min_gap_seconds=1.1,
    repeat_cooldown_seconds=3.8,
    backend="none",
)

# 0. Short welcome message fires once
assert coach.speak_welcome_once(now=0.1) == "Movexa ready"
assert coach.speak_welcome_once(now=1.0) is None

# 1. Calibration prompt spoken once, then Ready once calibrated
m1 = coach.update(
    squat_state="STANDING",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    front_calibrating=True,
    now=2.0,
)
assert m1 == "Stand straight"
assert coach.get_active_caption(now=3.0) == "Stand straight"

m1_dup = coach.update(
    squat_state="STANDING",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    front_calibrating=True,
    now=15.0,
)
assert m1_dup is None

m_ready = coach.update(
    squat_state="STANDING",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    front_calibrating=False,
    now=17.0,
)
assert m_ready == "Ready"

# 2. Form warning cue fires & respects repeat cooldown
m2 = coach.update(
    squat_state="DESCENDING",
    squat_count=0,
    compensation_issues=["Excessive Forward Lean"],
    is_confident=True,
    pose_detected=True,
    now=19.0,
)
assert m2 == "Chest up"
assert coach.update(
    squat_state="DESCENDING",
    squat_count=0,
    compensation_issues=["Excessive Forward Lean"],
    is_confident=True,
    pose_detected=True,
    now=20.5,
) is None
assert coach.update(
    squat_state="DESCENDING",
    squat_count=0,
    compensation_issues=["Excessive Forward Lean"],
    is_confident=True,
    pose_detected=True,
    now=24.0,
) == "Chest up"

# 3. Gentle depth nudge after lingering mid-squat (> 1.5s)
assert coach.update(
    squat_state="DESCENDING",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    knee_angle=118.0,
    now=28.0,
) is None
assert coach.update(
    squat_state="DESCENDING",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    knee_angle=115.0,
    now=30.0,
) == "Deeper"

# 4. Good depth spoken once per rep
m3 = coach.update(
    squat_state="BOTTOM",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    now=32.0,
)
assert m3 == "Good depth"
assert coach.update(
    squat_state="BOTTOM",
    squat_count=0,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    now=35.0,
) is None

# 5. Rep count confirmation + milestone phrasing
m4 = coach.update(
    squat_state="STANDING",
    squat_count=1,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    now=35.5,
)
assert m4 == "1"

m5 = coach.update(
    squat_state="STANDING",
    squat_count=5,
    compensation_issues=[],
    is_confident=True,
    pose_detected=True,
    now=42.0,
)
assert m5 == "5, great"

# 6. Brief tracking drop stays silent; 3s drop prompts patient
assert coach.update(
    squat_state="STANDING",
    squat_count=5,
    compensation_issues=[],
    is_confident=False,
    pose_detected=False,
    now=50.0,
) is None
assert coach.update(
    squat_state="STANDING",
    squat_count=5,
    compensation_issues=[],
    is_confident=False,
    pose_detected=False,
    now=53.5,
) == "Step back"

# 7. Mute clears caption and silences cues
coach.set_enabled(False)
assert coach.get_active_caption(now=54.0) is None
assert coach.update(
    squat_state="DESCENDING",
    squat_count=5,
    compensation_issues=["Asymmetrical Squat"],
    is_confident=True,
    pose_detected=True,
    now=60.0,
) is None

coach.close()
print("All voice coach tests passed!")
