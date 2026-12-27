from collections import deque
import math


class AngleSmoother:
    """
    Adaptive angle smoother combining a median spike filter with a
    velocity-aware exponential moving average (One-Euro-style response).

    - Low jitter when holding still (small angle delta -> lower alpha).
    - Low lag during fast movement (large angle delta -> higher alpha).
    - Clears history on None / non-finite dropouts so stale readings never bleed in.
    """

    def __init__(
        self,
        window_size=5,
        min_alpha=0.22,
        max_alpha=0.80,
        speed_scale=12.0,
        median_window=3,
    ):
        if window_size < 1:
            raise ValueError("window_size must be at least 1")

        self.window_size = window_size
        self.min_alpha = max(0.01, min(1.0, min_alpha))
        self.max_alpha = max(self.min_alpha, min(1.0, max_alpha))
        self.speed_scale = max(1e-6, float(speed_scale))

        self.angles = deque(maxlen=window_size)
        self._median_buffer = deque(maxlen=max(1, median_window))
        self._smoothed = None

    def reset(self):
        self.angles.clear()
        self._median_buffer.clear()
        self._smoothed = None

    def smooth(self, angle):
        if angle is None or not math.isfinite(angle):
            # Clear stale samples so dropouts do not skew resumed tracking
            self.reset()
            return None

        angle = float(angle)
        self._median_buffer.append(angle)
        sorted_buf = sorted(self._median_buffer)
        despiked = sorted_buf[len(sorted_buf) // 2]

        self.angles.append(despiked)

        if self._smoothed is None:
            self._smoothed = despiked
            return self._smoothed

        delta = abs(despiked - self._smoothed)
        # Smoothly ramp responsiveness up as joint velocity increases
        t = min(1.0, delta / self.speed_scale)
        alpha = self.min_alpha + (self.max_alpha - self.min_alpha) * t

        self._smoothed = alpha * despiked + (1.0 - alpha) * self._smoothed
        return self._smoothed
