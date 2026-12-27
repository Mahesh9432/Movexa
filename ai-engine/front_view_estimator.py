import math

from angle_calculator import calculate_angle
from trunk_angle_calculator import TrunkAngleCalculator


def _clamp(value, low, high):
    return max(low, min(high, value))


def _midpoint(p1, p2):
    return tuple((p1[i] + p2[i]) * 0.5 for i in range(len(p1)))


def _median(values):
    s = sorted(values)
    n = len(s)
    mid = n // 2
    if n % 2 == 1:
        return s[mid]
    return 0.5 * (s[mid - 1] + s[mid])


class FrontViewEstimator:
    """
    Estimate sagittal squat angles (knee, hip, back) from a front-facing 2D camera.

    In front view, the thigh and torso rotate mostly along the camera depth axis (Z),
    so direct 2D pixel angles foreshorten badly. This estimator calibrates upright
    standing segment lengths using a robust median and computes vertical projection
    angles with an upright dead-zone so standing straight reads ~180 knee / ~0 back.
    """

    def __init__(self, calibration_frames=10):
        self.calibration_frames = calibration_frames
        self._trunk_calc = TrunkAngleCalculator()
        self.reset()

    def reset(self):
        self._left_thigh_samples = []
        self._right_thigh_samples = []
        self._left_shin_samples = []
        self._right_shin_samples = []
        self._torso_samples = []
        self._hip_y_samples = []

        self.base_left_thigh = None
        self.base_right_thigh = None
        self.base_left_shin = None
        self.base_right_shin = None
        self.base_torso = None
        self.base_hip_y = None
        self.calibrated = False

    def detect_view(self, float_points, current_view="SIDE", visibility_ok=True):
        """Classify camera orientation using shoulder-width / torso-height ratio."""
        if not visibility_ok:
            return current_view

        sh_w = abs(float_points[11][0] - float_points[12][0])
        mid_sh_y = 0.5 * (float_points[11][1] + float_points[12][1])
        mid_hp_y = 0.5 * (float_points[23][1] + float_points[24][1])
        torso_h = abs(mid_hp_y - mid_sh_y)
        if torso_h < 10.0:
            return current_view

        ratio = sh_w / torso_h
        if current_view == "FRONT":
            return "SIDE" if ratio < 0.38 else "FRONT"
        return "FRONT" if ratio >= 0.45 else "SIDE"

    def _is_upright_candidate(self, float_points, left_ok, right_ok, trunk_ok):
        """True when landmarks are vertically stacked like an upright standing pose."""
        if not (left_ok or right_ok) or not trunk_ok:
            return False

        mid_sh_y = 0.5 * (float_points[11][1] + float_points[12][1])
        mid_hp_y = 0.5 * (float_points[23][1] + float_points[24][1])
        if mid_hp_y - mid_sh_y < 20.0:
            return False

        for ok, (hp, kn, ak) in ((left_ok, (23, 25, 27)), (right_ok, (24, 26, 28))):
            if not ok:
                continue
            thigh = float_points[kn][1] - float_points[hp][1]
            shin = float_points[ak][1] - float_points[kn][1]
            if thigh < 15.0 or shin < 15.0:
                return False
            if thigh / max(1.0, shin) < 0.62:
                return False

        return True

    def update_calibration(self, float_points, left_ok, right_ok, trunk_ok):
        """Collect upright frames using a robust median to establish standing baselines."""
        if not self._is_upright_candidate(float_points, left_ok, right_ok, trunk_ok):
            return False

        mid_sh_y = 0.5 * (float_points[11][1] + float_points[12][1])
        mid_hp_y = 0.5 * (float_points[23][1] + float_points[24][1])
        torso_len = mid_hp_y - mid_sh_y

        l_thigh = float_points[25][1] - float_points[23][1] if left_ok else None
        r_thigh = float_points[26][1] - float_points[24][1] if right_ok else None
        l_shin = float_points[27][1] - float_points[25][1] if left_ok else None
        r_shin = float_points[28][1] - float_points[26][1] if right_ok else None

        if not self.calibrated:
            if l_thigh is not None:
                self._left_thigh_samples.append(l_thigh)
                self._left_shin_samples.append(l_shin)
            if r_thigh is not None:
                self._right_thigh_samples.append(r_thigh)
                self._right_shin_samples.append(r_shin)
            self._torso_samples.append(torso_len)
            self._hip_y_samples.append(mid_hp_y)

            if len(self._torso_samples) >= self.calibration_frames:
                self.base_torso = _median(self._torso_samples)
                self.base_hip_y = _median(self._hip_y_samples)
                if self._left_thigh_samples:
                    self.base_left_thigh = _median(self._left_thigh_samples)
                    self.base_left_shin = _median(self._left_shin_samples)
                if self._right_thigh_samples:
                    self.base_right_thigh = _median(self._right_thigh_samples)
                    self.base_right_shin = _median(self._right_shin_samples)
                self.calibrated = True
            return self.calibrated

        # Expand torso baseline immediately if user stands taller than initial calibration
        # (prevents fake 30+ deg standing back angle after starting slightly hunched)
        near_standing_height = mid_hp_y <= self.base_hip_y + 0.10 * self._active_base_thigh()
        if near_standing_height and torso_len > self.base_torso:
            self.base_torso = 0.70 * self.base_torso + 0.30 * torso_len
            self.base_hip_y = 0.85 * self.base_hip_y + 0.15 * mid_hp_y
        elif near_standing_height and torso_len >= 0.94 * self.base_torso:
            self.base_torso = 0.95 * self.base_torso + 0.05 * torso_len
            self.base_hip_y = 0.95 * self.base_hip_y + 0.05 * mid_hp_y

        if near_standing_height and torso_len >= 0.92 * self.base_torso:
            if l_thigh is not None and l_thigh >= 0.92 * (self.base_left_thigh or l_thigh):
                self.base_left_thigh = l_thigh if self.base_left_thigh is None else (0.94 * self.base_left_thigh + 0.06 * l_thigh)
                self.base_left_shin = l_shin if self.base_left_shin is None else (0.94 * self.base_left_shin + 0.06 * l_shin)
            if r_thigh is not None and r_thigh >= 0.92 * (self.base_right_thigh or r_thigh):
                self.base_right_thigh = r_thigh if self.base_right_thigh is None else (0.94 * self.base_right_thigh + 0.06 * r_thigh)
                self.base_right_shin = r_shin if self.base_right_shin is None else (0.94 * self.base_right_shin + 0.06 * r_shin)

        return True

    def _active_base_thigh(self):
        vals = [v for v in (self.base_left_thigh, self.base_right_thigh) if v is not None]
        return sum(vals) / len(vals) if vals else 1.0

    def _scale_factor(self, curr_shin, base_shin, low=0.82, high=1.18):
        if curr_shin is None or base_shin is None or base_shin < 10.0:
            return 1.0
        return _clamp(curr_shin / base_shin, low, high)

    def _leg_angles(self, hp_pt, kn_pt, ak_pt, base_thigh, base_shin, back_angle):
        if base_thigh is None or base_thigh < 10.0:
            return None, None
        curr_thigh_y = kn_pt[1] - hp_pt[1]
        curr_shin_y = ak_pt[1] - kn_pt[1]
        scale = self._scale_factor(curr_shin_y, base_shin, low=0.85, high=1.15)
        ratio = _clamp(curr_thigh_y / (base_thigh * scale), -0.65, 1.0)
        # Upright dead-zone avoids acos amplification near 1.0
        if ratio >= 0.985:
            thigh_tilt = 0.0
        else:
            thigh_tilt = math.degrees(math.acos(ratio))
        knee_angle = _clamp(180.0 - thigh_tilt, 40.0, 180.0)
        hip_angle = (
            _clamp(180.0 - (thigh_tilt + back_angle), 35.0, 180.0)
            if back_angle is not None
            else None
        )
        return round(knee_angle, 2), (round(hip_angle, 2) if hip_angle is not None else None)

    def estimate(self, float_points, left_ok, right_ok, trunk_ok, world_landmarks=None):
        """
        Return dict with accurate hybrid front-view angles and hip_drop_ratio:
        - Knee angles: calibrated 2D vertical thigh projection (crisp 180 deg lockout,
          avoids 3D knee compression that under-reads standing legs).
        - Hip & back angles: prefer 3D world landmarks when available (eliminates 2D
          acos foreshortening blowups like 59 deg fake back lean / 35 deg hip collapse).
        - Falls back to projected hip/back angles if world_landmarks are unavailable.
        """
        self.update_calibration(float_points, left_ok, right_ok, trunk_ok)

        # Compute 3D world hip & back angles even while calibrating
        w_left_hip = None
        w_right_hip = None
        w_back = None
        if world_landmarks is not None:
            def _wpt(i):
                lm = world_landmarks[i]
                return (lm.x, lm.y, lm.z)

            if left_ok and trunk_ok:
                w_left_hip = calculate_angle(_wpt(11), _wpt(23), _wpt(25))
            if right_ok and trunk_ok:
                w_right_hip = calculate_angle(_wpt(12), _wpt(24), _wpt(26))
            if trunk_ok:
                w_back = self._trunk_calc.calculate_trunk_angle(
                    _midpoint(_wpt(11), _wpt(12)),
                    _midpoint(_wpt(23), _wpt(24)),
                )

        if not self.calibrated:
            return {
                "calibrated": False,
                "left_knee": None,
                "right_knee": None,
                "left_hip": round(w_left_hip, 2) if w_left_hip is not None else None,
                "right_hip": round(w_right_hip, 2) if w_right_hip is not None else None,
                "back_angle": round(w_back, 2) if w_back is not None else None,
                "hip_drop_ratio": None,
            }

        mid_sh_y = 0.5 * (float_points[11][1] + float_points[12][1])
        mid_hp_y = 0.5 * (float_points[23][1] + float_points[24][1])

        # Tightly damped scale factor for distance compensation
        scales = []
        if left_ok and self.base_left_shin:
            scales.append(self._scale_factor(float_points[27][1] - float_points[25][1], self.base_left_shin, low=0.92, high=1.08))
        if right_ok and self.base_right_shin:
            scales.append(self._scale_factor(float_points[28][1] - float_points[26][1], self.base_right_shin, low=0.92, high=1.08))
        avg_scale = sum(scales) / len(scales) if scales else 1.0

        # Fallback projected back angle (used only when 3D world landmarks are missing)
        proj_back_angle = None
        if trunk_ok and self.base_torso and self.base_torso >= 10.0:
            curr_torso_y = max(0.0, mid_hp_y - mid_sh_y)
            torso_ratio = _clamp(curr_torso_y / (self.base_torso * avg_scale), 0.0, 1.0)
            if torso_ratio >= 0.965:
                pitch = 0.0
            else:
                pitch = math.degrees(math.acos(torso_ratio))
            mid_sh_x = 0.5 * (float_points[11][0] + float_points[12][0])
            mid_hp_x = 0.5 * (float_points[23][0] + float_points[24][0])
            lateral = math.degrees(math.atan2(abs(mid_sh_x - mid_hp_x), max(1.0, curr_torso_y)))
            proj_back_angle = round(_clamp(math.hypot(pitch, lateral), 0.0, 90.0), 2)

        back_angle = round(w_back, 2) if w_back is not None else proj_back_angle

        left_knee, proj_left_hip = (
            self._leg_angles(
                float_points[23],
                float_points[25],
                float_points[27],
                self.base_left_thigh if self.base_left_thigh is not None else self._active_base_thigh(),
                self.base_left_shin,
                proj_back_angle,
            )
            if left_ok
            else (None, None)
        )
        right_knee, proj_right_hip = (
            self._leg_angles(
                float_points[24],
                float_points[26],
                float_points[28],
                self.base_right_thigh if self.base_right_thigh is not None else self._active_base_thigh(),
                self.base_right_shin,
                proj_back_angle,
            )
            if right_ok
            else (None, None)
        )

        # Prefer 3D world hip angles in front view; fall back to projected estimate
        left_hip = round(w_left_hip, 2) if w_left_hip is not None else proj_left_hip
        right_hip = round(w_right_hip, 2) if w_right_hip is not None else proj_right_hip

        base_thigh = self._active_base_thigh()
        hip_drop_ratio = (mid_hp_y - self.base_hip_y) / max(1.0, base_thigh * avg_scale)

        return {
            "calibrated": True,
            "left_knee": left_knee,
            "right_knee": right_knee,
            "left_hip": left_hip,
            "right_hip": right_hip,
            "back_angle": back_angle,
            "hip_drop_ratio": hip_drop_ratio,
        }
