import math


class TrunkAngleCalculator:
    """
    Calculate trunk inclination angle from vertical (degrees, 0 = upright).

    Supports both 2D (x, y) and 3D (x, y, z) shoulder/hip landmarks.
    In 3D (MediaPipe world landmarks), horizontal offset uses hypot(dx, dz)
    so forward lean is captured regardless of camera facing angle.
    """

    def calculate_trunk_angle(self, shoulder, hip):
        if shoulder is None or hip is None:
            return None

        dim = min(len(shoulder), len(hip))
        if dim not in (2, 3):
            return None

        s = shoulder[:dim]
        h = hip[:dim]

        if not all(math.isfinite(coord) for coord in (*s, *h)):
            return None

        dx = s[0] - h[0]
        dy = s[1] - h[1]

        if dim == 3:
            dz = s[2] - h[2]
            horizontal = math.hypot(dx, dz)
        else:
            horizontal = abs(dx)

        vertical = abs(dy)

        if horizontal == 0 and vertical == 0:
            return None

        angle = math.degrees(math.atan2(horizontal, vertical))
        return round(angle, 2)
