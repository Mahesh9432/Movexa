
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


# Test 4: Non-finite coordinates return None
assert calculate_angle((float("nan"), 0), (0, 1), (1, 1)) is None
assert calculate_angle((0, 0), (0, 0), (1, 1)) is None
print("All angle tests passed!")
