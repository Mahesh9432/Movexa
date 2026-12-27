class CompensationDetector:

    def __init__(self):

        self.forward_lean_threshold = 45
        self.asymmetry_threshold = 15
        self.hip_asymmetry_threshold = 15
        self.hip_hinge_hip_threshold = 125
        self.hip_hinge_knee_threshold = 145
        self.active_asymmetry_knee_threshold = 148

    # Detect excessive forward lean from vertical back angle
    def detect_forward_lean(self, trunk_angle):

        if trunk_angle is None:
            return False

        return trunk_angle > self.forward_lean_threshold

    # Detect asymmetrical knee flexion (only when actively squatting, not casual standing shifts)
    def detect_asymmetry(self, left_knee_angle, right_knee_angle, squat_state=None):

        if left_knee_angle is None or right_knee_angle is None:
            return False

        if (
            squat_state == "STANDING"
            and min(left_knee_angle, right_knee_angle) >= self.active_asymmetry_knee_threshold
        ):
            return False

        return abs(left_knee_angle - right_knee_angle) > self.asymmetry_threshold

    # Detect asymmetrical hip flexion / pelvic shift (only when actively squatting)
    def detect_hip_asymmetry(
        self,
        left_hip_angle,
        right_hip_angle,
        active_knee_angle=None,
        squat_state=None,
    ):

        if left_hip_angle is None or right_hip_angle is None:
            return False

        if (
            squat_state == "STANDING"
            and (active_knee_angle is None or active_knee_angle >= self.active_asymmetry_knee_threshold)
        ):
            return False

        return abs(left_hip_angle - right_hip_angle) > self.hip_asymmetry_threshold

    # Detect bending at the hip/back without bending the knees
    # Suppress while rising from a completed squat (ASCENDING/BOTTOM) to avoid false alerts
    def detect_hip_hinge(
        self,
        knee_angle,
        hip_angle,
        squat_state=None,
        hip_drop_ratio=None,
    ):

        if knee_angle is None or hip_angle is None:
            return False

        if squat_state in ("ASCENDING", "BOTTOM"):
            return False

        if hip_drop_ratio is not None and hip_drop_ratio >= 0.25:
            return False

        return (
            hip_angle < self.hip_hinge_hip_threshold
            and knee_angle > self.hip_hinge_knee_threshold
        )

    # Detect all available compensation patterns
    def detect_all(
        self,
        left_knee_angle,
        right_knee_angle,
        trunk_angle,
        left_hip_angle=None,
        right_hip_angle=None,
        active_knee_angle=None,
        active_hip_angle=None,
        squat_state=None,
        hip_drop_ratio=None,
    ):

        issues = []

        if self.detect_forward_lean(trunk_angle):
            issues.append("Excessive Forward Lean")

        if self.detect_asymmetry(left_knee_angle, right_knee_angle, squat_state=squat_state):
            issues.append("Asymmetrical Squat")

        if self.detect_hip_asymmetry(
            left_hip_angle,
            right_hip_angle,
            active_knee_angle=active_knee_angle,
            squat_state=squat_state,
        ):
            issues.append("Hip Asymmetry")

        if self.detect_hip_hinge(
            active_knee_angle,
            active_hip_angle,
            squat_state=squat_state,
            hip_drop_ratio=hip_drop_ratio,
        ):
            issues.append("Hip Hinge (Bend Knees)")

        return issues
