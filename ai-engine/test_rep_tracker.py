import time

from squat_analyzer import SquatAnalyzer

# 1. Full valid squat rep (knee + hip flexion + back angle + real hip drop)
analyzer = SquatAnalyzer()
angles = [170, 150, 130, 105, 98, 95, 105, 130, 150, 165]
hip_angles = [172, 152, 128, 102, 92, 88, 100, 126, 150, 170]
back_angles = [5, 12, 20, 26, 30, 32, 25, 18, 10, 6]
hip_drops = [0.0, 0.08, 0.20, 0.38, 0.50, 0.52, 0.36, 0.20, 0.08, 0.0]

for knee, hip, back, drop in zip(angles, hip_angles, back_angles, hip_drops):
    analyzer.analyze(
        knee,
        hip_drop_ratio=drop,
        hip_angle=hip,
        back_angle=back,
        compensation_issues=["Asymmetrical Squat"] if knee == 95 else [],
    )
    time.sleep(0.08)

print("MOVEXA INDIVIDUAL REP RESULTS")
reps = analyzer.get_completed_reps()
for rep in reps:
    print(rep)
print("Total repetitions:", analyzer.rep_count)

assert analyzer.rep_count == 1
assert len(reps) == 1
assert reps[0]["sample_count"] == 9
assert reps[0]["min_knee_angle"] == 95
assert reps[0]["max_knee_angle"] == 165
assert reps[0]["rom_degrees"] == 70
assert reps[0]["min_hip_angle"] == 88
assert reps[0]["max_hip_angle"] == 170
assert reps[0]["hip_rom_degrees"] == 82
assert reps[0]["max_back_angle"] == 32
assert reps[0]["squat_depth_category"] == "Normal Squat"
assert reps[0]["compensation_issues"] == ["Asymmetrical Squat"]
assert reps[0]["assessment_status"] == "ASSESSED"

# 2. Partial dip / half-bend should NOT count a rep
partial_analyzer = SquatAnalyzer()
for angle in [170, 155, 140, 120, 112, 130, 150, 165]:
    partial_analyzer.analyze(angle, hip_drop_ratio=0.15, hip_angle=140, back_angle=18)
assert partial_analyzer.state == "STANDING"
assert partial_analyzer.rep_count == 0

# 3. Forward lean hitting deep knee angle WITHOUT hip drop should NOT count a rep
lean_analyzer = SquatAnalyzer()
for angle in [170, 145, 120, 95, 90, 95, 125, 150, 168]:
    lean_analyzer.analyze(angle, hip_drop_ratio=0.08, hip_angle=110, back_angle=52)
assert lean_analyzer.state == "STANDING"
assert lean_analyzer.rep_count == 0

# 4. Knee bend WITHOUT hip flexion (hip stays open > 135 deg) should NOT count a rep
no_hip_flex = SquatAnalyzer()
for angle in [170, 145, 120, 95, 92, 95, 125, 150, 168]:
    no_hip_flex.analyze(angle, hip_drop_ratio=0.40, hip_angle=155, back_angle=10)
assert no_hip_flex.state == "STANDING"
assert no_hip_flex.rep_count == 0

# 5. Anatomically implausible glitch (< 35 deg) is rejected cleanly
glitch_analyzer = SquatAnalyzer()
for angle in [170, 145, 120, 95, 9, 98, 125, 150, 168]:
    glitch_analyzer.analyze(angle, hip_drop_ratio=0.45, hip_angle=90, back_angle=22)
assert glitch_analyzer.rep_count == 1
assert glitch_analyzer.get_completed_reps()[0]["min_knee_angle"] == 95

print("All rep tracker tests passed!")
