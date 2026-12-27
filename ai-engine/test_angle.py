
import math
from angle_calculator import calculate_angle


# Test 1: Right angle
angle = calculate_angle(
    (0, 0),
    (0, 1),
    (1, 1)
)
print("Test 1:", angle)
assert math.isclose(angle, 90.0, abs_tol=1e-6)


# Test 2: Straight angle
angle = calculate_angle(
    (0, 0),
    (1, 0),
    (2, 0)
)
print("Test 2:", angle)
assert math.isclose(angle, 180.0, abs_tol=1e-6)


# Test 3: Obtuse angle (135 degrees)
angle = calculate_angle(
    (0, 0),
    (0, 1),
    (1, 2)
)
print("Test 3:", angle)
assert math.isclose(angle, 135.0, abs_tol=1e-6)


# Test 4: 3D right angle and near-straight angle precision (atan2)
angle_3d = calculate_angle((1, 0, 0), (0, 0, 0), (0, 0, 1))
assert math.isclose(angle_3d, 90.0, abs_tol=1e-6)

angle_near_straight = calculate_angle((-1, 0, 0), (0, 0, 0), (1, 1e-4, 0))
expected_near_straight = 180.0 - math.degrees(math.atan(1e-4))
assert math.isclose(angle_near_straight, expected_near_straight, abs_tol=1e-6)

# Test 5: Non-finite / degenerate coordinates return None
assert calculate_angle((float("nan"), 0), (0, 1), (1, 1)) is None
assert calculate_angle((0, 0), (0, 0), (1, 1)) is None
print("All angle tests passed!")
