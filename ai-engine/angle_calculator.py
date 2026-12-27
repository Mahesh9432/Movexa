import math


def calculate_angle(point_a, point_b, point_c):
    """
    Calculate the interior angle (in degrees) at vertex point_b formed by
    point_a -> point_b -> point_c.

    Supports both 2D (x, y) and 3D (x, y, z) coordinates.
    Uses atan2(norm(cross), dot) for better numerical precision near 0 and 180 deg.
    """
    if point_a is None or point_b is None or point_c is None:
        return None

    dim = min(len(point_a), len(point_b), len(point_c))
    if dim not in (2, 3):
        return None

    a = point_a[:dim]
    b = point_b[:dim]
    c = point_c[:dim]

    if not all(math.isfinite(coord) for coord in (*a, *b, *c)):
        return None

    v1 = tuple(a[i] - b[i] for i in range(dim))
    v2 = tuple(c[i] - b[i] for i in range(dim))

    if dim == 2:
        mag1 = math.hypot(v1[0], v1[1])
        mag2 = math.hypot(v2[0], v2[1])
        if mag1 == 0 or mag2 == 0:
            return None
        dot = v1[0] * v2[0] + v1[1] * v2[1]
        cross_norm = abs(v1[0] * v2[1] - v1[1] * v2[0])
    else:
        mag1 = math.hypot(v1[0], v1[1], v1[2])
        mag2 = math.hypot(v2[0], v2[1], v2[2])
        if mag1 == 0 or mag2 == 0:
            return None
        dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]
        cx = v1[1] * v2[2] - v1[2] * v2[1]
        cy = v1[2] * v2[0] - v1[0] * v2[2]
        cz = v1[0] * v2[1] - v1[1] * v2[0]
        cross_norm = math.hypot(cx, cy, cz)

    if not (math.isfinite(dot) and math.isfinite(cross_norm)):
        return None

    return math.degrees(math.atan2(cross_norm, dot))
