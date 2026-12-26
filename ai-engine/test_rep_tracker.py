import time

from squat_analyzer import SquatAnalyzer

analyzer = SquatAnalyzer()

# Simulate one squat repetition
angles = [
    170, 150, 130, 105,
    100, 110, 130, 150, 165
]

for angle in angles:
    analyzer.analyze(angle)
    time.sleep(0.2)

print("MOVEXA INDIVIDUAL REP RESULTS")

reps = analyzer.get_completed_reps()
for rep in reps:
    print(rep)

print("Total repetitions:", analyzer.rep_count)

assert analyzer.rep_count == 1
assert len(reps) == 1
assert reps[0]["sample_count"] == 8
assert reps[0]["min_knee_angle"] == 100
assert reps[0]["max_knee_angle"] == 165
assert reps[0]["rom_degrees"] == 65
assert reps[0]["assessment_status"] == "ASSESSED"

# Verify partial dip does not get stuck in DESCENDING or count as a rep
partial_analyzer = SquatAnalyzer()
for angle in [170, 155, 165]:
    partial_analyzer.analyze(angle)

assert partial_analyzer.state == "STANDING"
assert partial_analyzer.rep_count == 0
assert partial_analyzer.rep_start_time is None
print("All rep tracker tests passed!")