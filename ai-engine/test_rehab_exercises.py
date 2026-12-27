import time

from rehab_exercises import EXERCISE_ORDER, EXERCISE_REGISTRY, RehabExerciseAnalyzer


# Ensure Squat + all 6 rehab exercises are registered
assert "Squat" in EXERCISE_ORDER
assert len(EXERCISE_REGISTRY) == 6

test_sequences = {
    "Shoulder Abduction": [12, 38, 65, 92, 95, 70, 40, 18],
    "Shoulder Flexion": [14, 40, 72, 98, 102, 74, 42, 16],
    "Overhead Press": [85, 118, 140, 160, 162, 138, 112, 92],
    "Elbow Flexion": [162, 128, 95, 50, 46, 85, 122, 155],
    "Knee Extension": [95, 125, 145, 164, 166, 142, 118, 100],
    "Hip Abduction": [4, 18, 25, 34, 36, 24, 15, 6],
}

for name, seq in test_sequences.items():
    an = RehabExerciseAnalyzer(name)
    for angle in seq:
        an.analyze(angle, secondary_angle=170.0, back_angle=6.0)
        time.sleep(0.10)
    reps = an.get_completed_reps()
    assert an.rep_count == 1, f"{name}: expected 1 rep, got {an.rep_count}"
    assert reps[0]["assessment_status"] == "ASSESSED", f"{name}: {reps[0]}"
    assert reps[0]["rom_degrees"] >= an.min_rom_degrees
    print(f"  OK {name:20s} -> ROM={reps[0]['rom_degrees']:5.1f} deg, cat={reps[0]['squat_depth_category']}")

# Partial shoulder raise should NOT count
sa = RehabExerciseAnalyzer("Shoulder Abduction")
for a in [10, 40, 62, 55, 30, 12]:
    sa.analyze(a)
assert sa.rep_count == 0

# Compensation checks
assert "Elbow Bend" in sa.detect_compensations(80, 82, 80, 120, 8, "RAISING")
assert "Arm Asymmetry" in sa.detect_compensations(92, 68, 92, 170, 8, "RAISING")
assert "Trunk Lean" in sa.detect_compensations(85, 85, 85, 170, 26, "RAISING")

print("All rehabilitation exercise tests passed!")
