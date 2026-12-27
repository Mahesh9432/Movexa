import math
import time

from angle_calculator import calculate_angle
from trunk_angle_calculator import TrunkAngleCalculator


EXERCISE_ORDER = [
    "Squat",
    "Shoulder Abduction",
    "Shoulder Flexion",
    "Overhead Press",
    "Elbow Flexion",
    "Knee Extension",
    "Hip Abduction",
]


# Clinical prototype configs for non-squat rehabilitation exercises.
# Thresholds are provisional and intended for physiotherapy validation.
EXERCISE_REGISTRY = {
    "Shoulder Abduction": {
        "display_name": "Shoulder Abduction",
        "short_label": "SHOULDER ABD",
        "group": "upper",
        "view_hint": "Face camera",
        "direction": "raise",  # Angle starts low and peaks high
        "rest_threshold": 25.0,
        "start_threshold": 32.0,
        "target_threshold": 85.0,
        "min_rom_degrees": 50.0,
        "valid_min": 0.0,
        "valid_max": 180.0,
        "primary_left_label": "LEFT SHOULDER",
        "primary_right_label": "RIGHT SHOULDER",
        "secondary_label": "ELBOW ANGLE",
        "bar_range": (0.0, 160.0),
        "secondary_range": (90.0, 180.0),
        "asymmetry_label": "Arm Asymmetry",
        "asymmetry_threshold": 15.0,
        "elbow_bend_threshold": 145.0,
        "max_back_lean": 18.0,
        "use_3d_in_front": False,
        "primary_triplets": ((23, 11, 13), (24, 12, 14)),  # hip-shoulder-elbow
        "secondary_triplets": ((11, 13, 15), (12, 14, 16)),  # shoulder-elbow-wrist
        "raise_cue": "Raise higher",
        "peak_cue": "Good height",
        "return_cue": "Lower slowly",
        "rest_cue": "Arms down",
        "high_category": ("Full Abduction", 120.0, "Target Raise"),
    },
    "Shoulder Flexion": {
        "display_name": "Shoulder Flexion",
        "short_label": "SHOULDER FLEX",
        "group": "upper",
        "view_hint": "Side or front view",
        "direction": "raise",
        "rest_threshold": 28.0,
        "start_threshold": 36.0,
        "target_threshold": 90.0,
        "min_rom_degrees": 50.0,
        "valid_min": 0.0,
        "valid_max": 180.0,
        "primary_left_label": "LEFT SHOULDER",
        "primary_right_label": "RIGHT SHOULDER",
        "secondary_label": "ELBOW ANGLE",
        "bar_range": (0.0, 170.0),
        "secondary_range": (90.0, 180.0),
        "asymmetry_label": "Arm Asymmetry",
        "asymmetry_threshold": 18.0,
        "elbow_bend_threshold": 140.0,
        "max_back_lean": 20.0,
        "use_3d_in_front": False,
        "primary_triplets": ((23, 11, 13), (24, 12, 14)),
        "secondary_triplets": ((11, 13, 15), (12, 14, 16)),
        "raise_cue": "Lift arm higher",
        "peak_cue": "Good reach",
        "return_cue": "Lower with control",
        "rest_cue": "Arms at side",
        "high_category": ("Overhead Flexion", 140.0, "Target Flexion"),
    },
    "Overhead Press": {
        "display_name": "Overhead Press",
        "short_label": "OH PRESS",
        "group": "upper",
        "view_hint": "Face camera",
        "direction": "raise",
        "rest_threshold": 100.0,
        "start_threshold": 112.0,
        "target_threshold": 148.0,
        "min_rom_degrees": 40.0,
        "valid_min": 20.0,
        "valid_max": 180.0,
        "primary_left_label": "LEFT SHOULDER",
        "primary_right_label": "RIGHT SHOULDER",
        "secondary_label": "ELBOW ANGLE",
        "bar_range": (60.0, 180.0),
        "secondary_range": (60.0, 180.0),
        "asymmetry_label": "Arm Asymmetry",
        "asymmetry_threshold": 18.0,
        "elbow_bend_threshold": None,
        "max_back_lean": 22.0,
        "use_3d_in_front": False,
        "primary_triplets": ((23, 11, 13), (24, 12, 14)),
        "secondary_triplets": ((11, 13, 15), (12, 14, 16)),
        "raise_cue": "Press higher",
        "peak_cue": "Full lockout",
        "return_cue": "Lower to shoulders",
        "rest_cue": "Ready to press",
        "high_category": ("Full Press", 162.0, "Target Press"),
    },
    "Elbow Flexion": {
        "display_name": "Elbow Flexion",
        "short_label": "ELBOW FLEX",
        "group": "upper",
        "view_hint": "Side or front view",
        "direction": "lower",  # Angle starts high (~160) and flexes low (<=55)
        "rest_threshold": 145.0,
        "start_threshold": 135.0,
        "target_threshold": 55.0,
        "min_rom_degrees": 65.0,
        "valid_min": 15.0,
        "valid_max": 180.0,
        "primary_left_label": "LEFT ELBOW",
        "primary_right_label": "RIGHT ELBOW",
        "secondary_label": "SHOULDER ANGLE",
        "bar_range": (30.0, 180.0),
        "secondary_range": (0.0, 90.0),
        "asymmetry_label": "Arm Asymmetry",
        "asymmetry_threshold": 15.0,
        "elbow_bend_threshold": None,
        "max_back_lean": 18.0,
        "use_3d_in_front": False,
        "primary_triplets": ((11, 13, 15), (12, 14, 16)),  # shoulder-elbow-wrist
        "secondary_triplets": ((23, 11, 13), (24, 12, 14)),  # hip-shoulder-elbow
        "raise_cue": "Curl higher",
        "peak_cue": "Good flexion",
        "return_cue": "Extend slowly",
        "rest_cue": "Arm extended",
        "high_category": ("Full Flexion", 45.0, "Normal Flexion"),
    },
    "Knee Extension": {
        "display_name": "Knee Extension",
        "short_label": "KNEE EXT",
        "group": "lower",
        "view_hint": "Side view recommended",
        "direction": "raise",  # Seated/bent ~90 -> extended >=155
        "rest_threshold": 115.0,
        "start_threshold": 124.0,
        "target_threshold": 155.0,
        "min_rom_degrees": 36.0,
        "valid_min": 35.0,
        "valid_max": 180.0,
        "primary_left_label": "LEFT KNEE",
        "primary_right_label": "RIGHT KNEE",
        "secondary_label": "HIP ANGLE",
        "bar_range": (60.0, 180.0),
        "secondary_range": (60.0, 180.0),
        "asymmetry_label": "Leg Asymmetry",
        "asymmetry_threshold": 20.0,
        "elbow_bend_threshold": None,
        "max_back_lean": 28.0,
        "use_3d_in_front": False,
        "primary_triplets": ((23, 25, 27), (24, 26, 28)),  # hip-knee-ankle
        "secondary_triplets": ((11, 23, 25), (12, 24, 26)),  # shoulder-hip-knee
        "raise_cue": "Extend knee fully",
        "peak_cue": "Full extension",
        "return_cue": "Bend slowly",
        "rest_cue": "Start seated/bent",
        "high_category": ("Full Extension", 166.0, "Target Extension"),
    },
    "Hip Abduction": {
        "display_name": "Hip Abduction",
        "short_label": "HIP ABD",
        "group": "lower",
        "view_hint": "Face camera",
        "direction": "raise",  # Standing leg vertical (~0-10) -> abducted >=30
        "rest_threshold": 12.0,
        "start_threshold": 16.0,
        "target_threshold": 30.0,
        "min_rom_degrees": 16.0,
        "valid_min": 0.0,
        "valid_max": 90.0,
        "primary_left_label": "LEFT HIP ABD",
        "primary_right_label": "RIGHT HIP ABD",
        "secondary_label": "KNEE ANGLE",
        "bar_range": (0.0, 55.0),
        "secondary_range": (120.0, 180.0),
        "asymmetry_label": None,  # Single-leg exercise by design
        "asymmetry_threshold": None,
        "elbow_bend_threshold": None,
        "max_back_lean": 18.0,
        "use_3d_in_front": False,
        "mode": "leg_from_vertical",
        "primary_triplets": ((23, 25, 27), (24, 26, 28)),
        "secondary_triplets": ((23, 25, 27), (24, 26, 28)),
        "raise_cue": "Lift leg wider",
        "peak_cue": "Good abduction",
        "return_cue": "Lower slowly",
        "rest_cue": "Legs together",
        "high_category": ("Full Abduction", 40.0, "Target Abduction"),
    },
}


def _midpoint(p1, p2):
    return tuple((p1[i] + p2[i]) * 0.5 for i in range(len(p1)))


def _vertical_tilt_deg(origin, target):
    """Angle in degrees from straight-down vertical (0 = vertical leg, 90 = horizontal)."""
    dx = target[0] - origin[0]
    dy = target[1] - origin[1]
    if not (math.isfinite(dx) and math.isfinite(dy)) or (dx == 0 and dy == 0):
        return None
    return math.degrees(math.atan2(abs(dx), max(1e-6, abs(dy))))


class RehabExerciseAnalyzer:
    """
    Generic, phase-aware repetition analyzer for upper & lower limb rehab exercises.

    Supports both:
    - direction="raise": rest -> RAISING -> PEAK -> LOWERING -> rest
    - direction="lower": rest -> DESCENDING -> BOTTOM -> ASCENDING -> rest
    """

    def __init__(self, exercise_name):
        if exercise_name not in EXERCISE_REGISTRY:
            raise ValueError(f"Unknown rehab exercise: {exercise_name}")
        self.exercise_name = exercise_name
        self.config = EXERCISE_REGISTRY[exercise_name]

        self.direction = self.config["direction"]
        self.rest_threshold = self.config["rest_threshold"]
        self.start_threshold = self.config["start_threshold"]
        self.target_threshold = self.config["target_threshold"]
        self.min_rom_degrees = self.config["min_rom_degrees"]
        self.valid_min = self.config["valid_min"]
        self.valid_max = self.config["valid_max"]

        self.min_peak_frames = 1 if self.config.get("group") == "upper" else 2
        self.minimum_samples = 5
        self.minimum_duration = 0.45
        self.max_rep_duration = 12.0

        self.state = "READY"
        self.rep_count = 0
        self.completed_reps = []
        self._reset_current_rep()

    def _reset_current_rep(self):
        self.state = "READY"
        self.rep_start_time = None
        self.min_angle = None
        self.max_angle = None
        self.min_secondary = None
        self.max_secondary = None
        self.max_back_angle = None
        self.rep_issues = set()
        self.sample_count = 0
        self._peak_streak = 0

    def _update_metrics(self, secondary_angle, back_angle, issues):
        if secondary_angle is not None and 0.0 <= secondary_angle <= 180.0:
            if self.min_secondary is None:
                self.min_secondary = secondary_angle
                self.max_secondary = secondary_angle
            else:
                self.min_secondary = min(self.min_secondary, secondary_angle)
                self.max_secondary = max(self.max_secondary, secondary_angle)
        if back_angle is not None and 0.0 <= back_angle <= 180.0:
            self.max_back_angle = back_angle if self.max_back_angle is None else max(self.max_back_angle, back_angle)
        if issues:
            self.rep_issues.update(issues)

    def _category_for_peak(self, peak_val):
        hi_label, hi_thresh, std_label = self.config["high_category"]
        if self.direction == "raise":
            return hi_label if peak_val >= hi_thresh else std_label
        return hi_label if peak_val <= hi_thresh else std_label

    def analyze(self, primary_angle, secondary_angle=None, back_angle=None, compensation_issues=None):
        if primary_angle is None or not math.isfinite(primary_angle):
            return self.state, self.rep_count
        if not (self.valid_min <= primary_angle <= self.valid_max):
            return self.state, self.rep_count

        if self.rep_start_time is not None:
            if (time.monotonic() - self.rep_start_time) > self.max_rep_duration:
                self._reset_current_rep()
                return self.state, self.rep_count

        if self.direction == "raise":
            started = primary_angle > self.start_threshold
            at_target = primary_angle >= self.target_threshold
            left_target = primary_angle < self.target_threshold
            back_at_rest = primary_angle <= self.rest_threshold
            active_phase, peak_phase, return_phase = "RAISING", "PEAK", "LOWERING"
        else:
            started = primary_angle < self.start_threshold
            at_target = primary_angle <= self.target_threshold
            left_target = primary_angle > self.target_threshold
            back_at_rest = primary_angle >= self.rest_threshold
            active_phase, peak_phase, return_phase = "DESCENDING", "BOTTOM", "ASCENDING"

        if self.state == "READY":
            if started:
                self.state = active_phase
                self.rep_start_time = time.monotonic()
                self.min_angle = primary_angle
                self.max_angle = primary_angle
                self.min_secondary = None
                self.max_secondary = None
                self.max_back_angle = None
                self.rep_issues = set()
                self.sample_count = 0
                self._peak_streak = 0

        if self.rep_start_time is not None:
            self.min_angle = min(self.min_angle, primary_angle)
            self.max_angle = max(self.max_angle, primary_angle)
            self.sample_count += 1
            self._update_metrics(secondary_angle, back_angle, compensation_issues)

        if self.state == active_phase:
            if at_target:
                self._peak_streak += 1
                if self._peak_streak >= self.min_peak_frames:
                    self.state = peak_phase
            else:
                self._peak_streak = 0
                if back_at_rest:
                    self._reset_current_rep()

        elif self.state == peak_phase:
            if left_target:
                self.state = return_phase

        elif self.state == return_phase:
            if back_at_rest:
                duration = time.monotonic() - self.rep_start_time
                rom = self.max_angle - self.min_angle
                # Reject ultra-brief single-frame tracking glitches (< 0.35s)
                if rom >= self.min_rom_degrees and duration >= 0.35:
                    self.rep_count += 1
                    status = (
                        "ASSESSED"
                        if (self.sample_count >= self.minimum_samples and duration >= self.minimum_duration)
                        else "UNABLE_TO_ASSESS"
                    )
                    peak_val = self.max_angle if self.direction == "raise" else self.min_angle
                    # Keep schema compatible with IndividualRep / doctor_report.html
                    self.completed_reps.append({
                        "rep_number": self.rep_count,
                        "min_knee_angle": round(self.min_angle, 2),
                        "max_knee_angle": round(self.max_angle, 2),
                        "rom_degrees": round(rom, 2),
                        "min_hip_angle": round(self.min_secondary, 2) if self.min_secondary is not None else None,
                        "max_hip_angle": round(self.max_secondary, 2) if self.max_secondary is not None else None,
                        "hip_rom_degrees": (
                            round(self.max_secondary - self.min_secondary, 2)
                            if self.min_secondary is not None and self.max_secondary is not None
                            else None
                        ),
                        "max_back_angle": round(self.max_back_angle, 2) if self.max_back_angle is not None else None,
                        "squat_depth_category": self._category_for_peak(peak_val),
                        "duration_seconds": round(duration, 2),
                        "sample_count": self.sample_count,
                        "assessment_status": status,
                        "compensation_issues": sorted(self.rep_issues),
                    })
                self._reset_current_rep()

        return self.state, self.rep_count

    def get_feedback(self, angle, state):
        if angle is None:
            return "Step into frame"
        if state in ("RAISING", "DESCENDING"):
            return self.config["peak_cue"] if (
                (self.direction == "raise" and angle >= self.target_threshold)
                or (self.direction == "lower" and angle <= self.target_threshold)
            ) else self.config["raise_cue"]
        if state in ("PEAK", "BOTTOM"):
            return self.config["peak_cue"]
        if state in ("LOWERING", "ASCENDING"):
            return self.config["return_cue"]
        return self.config["rest_cue"]

    def detect_compensations(
        self,
        left_primary,
        right_primary,
        active_primary,
        active_secondary,
        back_angle,
        state,
    ):
        issues = []
        max_lean = self.config.get("max_back_lean")
        if max_lean is not None and back_angle is not None and back_angle > max_lean:
            issues.append("Trunk Lean")

        asym_label = self.config.get("asymmetry_label")
        asym_thresh = self.config.get("asymmetry_threshold")
        # Only flag asymmetry when actively raised/curled well off rest position
        if self.direction == "raise":
            actively_moving = active_primary is not None and active_primary > (self.rest_threshold + 18.0)
        else:
            actively_moving = active_primary is not None and active_primary < (self.rest_threshold - 18.0)
        if (
            asym_label
            and asym_thresh is not None
            and state != "READY"
            and actively_moving
            and left_primary is not None
            and right_primary is not None
            and abs(left_primary - right_primary) > asym_thresh
        ):
            issues.append(asym_label)

        elbow_min = self.config.get("elbow_bend_threshold")
        if (
            elbow_min is not None
            and state in ("RAISING", "PEAK")
            and active_secondary is not None
            and active_primary is not None
            and active_primary > 50.0
            and active_secondary < elbow_min
        ):
            issues.append("Elbow Bend")

        return issues

    def get_completed_reps(self):
        return self.completed_reps


def compute_rehab_angles(
    exercise_name,
    landmarks,
    float_points,
    world_landmarks,
    confidence_checker,
    effective_view,
    prev_side=None,
    lock_side=False,
):
    """Compute left/right primary, secondary, and back angles for a rehab exercise."""
    cfg = EXERCISE_REGISTRY[exercise_name]
    use_3d = cfg.get("use_3d_in_front", False) and effective_view == "FRONT" and world_landmarks is not None
    trunk_calc = TrunkAngleCalculator()

    def _pt(i):
        if use_3d:
            lm = world_landmarks[i]
            return (lm.x, lm.y, lm.z)
        return float_points[i]

    lt_p, rt_p = cfg["primary_triplets"]
    lt_s, rt_s = cfg["secondary_triplets"]

    left_ok = confidence_checker.check_landmarks(landmarks, list(lt_p))
    right_ok = confidence_checker.check_landmarks(landmarks, list(rt_p))
    left_sec_ok = confidence_checker.check_landmarks(landmarks, list(lt_s))
    right_sec_ok = confidence_checker.check_landmarks(landmarks, list(rt_s))
    left_tr_ok = confidence_checker.check_landmarks(landmarks, [11, 23])
    right_tr_ok = confidence_checker.check_landmarks(landmarks, [12, 24])

    if cfg.get("mode") == "leg_from_vertical":
        # Hip abduction: angle of femur/leg away from straight downward vertical
        l_pri = _vertical_tilt_deg(_pt(23), _pt(27)) if left_ok else None
        r_pri = _vertical_tilt_deg(_pt(24), _pt(28)) if right_ok else None
    else:
        l_pri = calculate_angle(_pt(lt_p[0]), _pt(lt_p[1]), _pt(lt_p[2])) if left_ok else None
        r_pri = calculate_angle(_pt(rt_p[0]), _pt(rt_p[1]), _pt(rt_p[2])) if right_ok else None

    def _is_foreshortened(triplet):
        """Reject secondary 2D angle when distal limb points nearly straight at camera."""
        if use_3d or cfg.get("group") != "upper":
            return False
        a, b, c = triplet
        prox = math.hypot(float_points[b][0] - float_points[a][0], float_points[b][1] - float_points[a][1])
        dist = math.hypot(float_points[c][0] - float_points[b][0], float_points[c][1] - float_points[b][1])
        return prox > 1e-3 and (dist / prox) < 0.28

    l_sec = calculate_angle(_pt(lt_s[0]), _pt(lt_s[1]), _pt(lt_s[2])) if (left_sec_ok and not _is_foreshortened(lt_s)) else None
    r_sec = calculate_angle(_pt(rt_s[0]), _pt(rt_s[1]), _pt(rt_s[2])) if (right_sec_ok and not _is_foreshortened(rt_s)) else None

    back_angle = None
    if left_tr_ok and right_tr_ok:
        back_angle = trunk_calc.calculate_trunk_angle(_midpoint(_pt(11), _pt(12)), _midpoint(_pt(23), _pt(24)))
    elif left_tr_ok:
        back_angle = trunk_calc.calculate_trunk_angle(_pt(11), _pt(23))
    elif right_tr_ok:
        back_angle = trunk_calc.calculate_trunk_angle(_pt(12), _pt(24))

    l_vis = sum(landmarks[i].visibility for i in lt_p) / 3.0
    r_vis = sum(landmarks[i].visibility for i in rt_p) / 3.0

    # Pick the more visible side with hysteresis so active reps don't flicker L<->R
    if cfg.get("mode") == "leg_from_vertical" and l_pri is not None and r_pri is not None:
        selected_side = "LEFT" if l_pri >= r_pri else "RIGHT"
    elif lock_side and prev_side == "LEFT" and left_ok:
        selected_side = "LEFT"
    elif lock_side and prev_side == "RIGHT" and right_ok:
        selected_side = "RIGHT"
    elif left_ok and right_ok:
        if prev_side == "LEFT" and (r_vis - l_vis) < 0.08:
            selected_side = "LEFT"
        elif prev_side == "RIGHT" and (l_vis - r_vis) < 0.08:
            selected_side = "RIGHT"
        else:
            selected_side = "LEFT" if l_vis >= r_vis else "RIGHT"
    elif left_ok:
        selected_side = "LEFT"
    elif right_ok:
        selected_side = "RIGHT"
    else:
        selected_side = None

    return {
        "left_primary": l_pri,
        "right_primary": r_pri,
        "left_secondary": l_sec,
        "right_secondary": r_sec,
        "back_angle": back_angle,
        "left_ok": left_ok,
        "right_ok": right_ok,
        "left_vis": l_vis,
        "right_vis": r_vis,
        "selected_side": selected_side,
        "trunk_ok": left_tr_ok or right_tr_ok,
        "angle_source": "3D" if use_3d else effective_view,
    }
