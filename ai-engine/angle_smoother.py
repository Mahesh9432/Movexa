
from collections import deque
import math


class AngleSmoother:

    def __init__(self, window_size=5):

        if window_size < 1:
            raise ValueError("window_size must be at least 1")

        self.angles = deque(maxlen=window_size)

    def reset(self):

        self.angles.clear()

    def smooth(self, angle):

        if angle is None or not math.isfinite(angle):
            # Clear stale samples so dropouts do not skew resumed tracking
            self.angles.clear()
            return None

        self.angles.append(angle)

        smoothed_angle = sum(self.angles) / len(self.angles)

        return smoothed_angle

