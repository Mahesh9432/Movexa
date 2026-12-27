from compensation_detector import CompensationDetector

detector = CompensationDetector()

# Test 1: Normal squat
res1 = detector.detect_all(100, 105, 30)
print("Test 1:", res1)
assert res1 == []

# Test 2: Excessive forward lean
res2 = detector.detect_all(100, 105, 55)
print("Test 2:", res2)
assert res2 == ["Excessive Forward Lean"]

# Test 3: Asymmetrical squat
res3 = detector.detect_all(90, 115, 30)
print("Test 3:", res3)
assert res3 == ["Asymmetrical Squat"]

# Test 4: Multiple issues
res4 = detector.detect_all(90, 115, 55)
print("Test 4:", res4)
assert res4 == ["Excessive Forward Lean", "Asymmetrical Squat"]

# Test 5: Missing/low-confidence angles do not trigger false alerts
res5 = detector.detect_all(90, None, None)
print("Test 5:", res5)
assert res5 == []

# Test 6: Hip asymmetry (pelvic shift)
res6 = detector.detect_all(95, 96, 25, left_hip_angle=85, right_hip_angle=110)
print("Test 6:", res6)
assert res6 == ["Hip Asymmetry"]

# Test 7: Hip hinge / leaning forward without bending knees
res7 = detector.detect_all(
    160, 162, 42,
    left_hip_angle=110, right_hip_angle=112,
    active_knee_angle=160, active_hip_angle=110,
)
print("Test 7:", res7)
assert res7 == ["Hip Hinge (Bend Knees)"]

print("All compensation tests passed!")
