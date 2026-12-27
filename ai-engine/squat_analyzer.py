import time


class SquatAnalyzer:

    def __init__(self):

        self.state = "STANDING"
        self.rep_count = 0

        # Provisional biomechanics thresholds (aligned with FormFeedback & HUD)
        self.standing_threshold = 160
        self.descending_start_threshold = 152
        self.bottom_threshold = 100
        self.min_valid_knee_angle = 35
        self.min_rom_degrees = 50
        self.min_bottom_frames = 2
        self.min_hip_drop_ratio = 0.25
        self.max_bottom_hip_angle = 135
        self.max_rep_duration = 12.0

        # Repetition tracking
        self.completed_reps = []
        self.rep_start_time = None
        self.min_knee_angle = None
        self.max_knee_angle = None
        self.min_hip_angle = None
        self.max_hip_angle = None
        self.max_back_angle = None
        self.rep_compensation_issues = set()
        self.sample_count = 0
        self._bottom_streak = 0
        self._max_hip_drop_ratio = 0.0

        # Preliminary quality checks
        self.minimum_samples = 5
        self.minimum_duration = 0.5

    def _reset_current_rep(self):
        self.state = "STANDING"
        self.rep_start_time = None
        self.min_knee_angle = None
        self.max_knee_angle = None
        self.min_hip_angle = None
        self.max_hip_angle = None
        self.max_back_angle = None
        self.rep_compensation_issues = set()
        self.sample_count = 0
        self._bottom_streak = 0
        self._max_hip_drop_ratio = 0.0

    def _update_complementary_metrics(self, hip_angle, back_angle, compensation_issues):
        if hip_angle is not None and 0 <= hip_angle <= 180:
            if self.min_hip_angle is None:
                self.min_hip_angle = hip_angle
                self.max_hip_angle = hip_angle
            else:
                self.min_hip_angle = min(self.min_hip_angle, hip_angle)
                self.max_hip_angle = max(self.max_hip_angle, hip_angle)

        if back_angle is not None and 0 <= back_angle <= 180:
            if self.max_back_angle is None:
                self.max_back_angle = back_angle
            else:
                self.max_back_angle = max(self.max_back_angle, back_angle)

        if compensation_issues:
            self.rep_compensation_issues.update(compensation_issues)

    def analyze(
        self,
        knee_angle,
        hip_drop_ratio=None,
        hip_angle=None,
        back_angle=None,
        compensation_issues=None,
    ):

        if knee_angle is None:
            return self.state, self.rep_count

        # Reject invalid or anatomically implausible knee glitches (e.g. 9 deg overlaps)
        if not self.min_valid_knee_angle <= knee_angle <= 180:
            return self.state, self.rep_count

        # Complementary checks: real squat requires hip drop AND coordinated hip flexion
        hip_drop_ok = (
            hip_drop_ratio is None
            or hip_drop_ratio >= self.min_hip_drop_ratio
        )
        hip_flexion_ok = (
            hip_angle is None
            or hip_angle <= self.max_bottom_hip_angle
        )

        # Standing -> Descending (require a real bend below descending_start_threshold)
        if self.state == "STANDING":

            if knee_angle < self.descending_start_threshold:

                self.state = "DESCENDING"

                self.rep_start_time = time.monotonic()
                self.min_knee_angle = knee_angle
                self.max_knee_angle = knee_angle
                self.min_hip_angle = None
                self.max_hip_angle = None
                self.max_back_angle = None
                self.rep_compensation_issues = set()
                self.sample_count = 0
                self._bottom_streak = 0
                self._max_hip_drop_ratio = hip_drop_ratio if hip_drop_ratio is not None else 0.0

        # Track repetition measurements
        if self.rep_start_time is not None:
            # Abort stale in-progress attempts (e.g. pausing/walking away mid-descent)
            if (time.monotonic() - self.rep_start_time) > self.max_rep_duration:
                self._reset_current_rep()
                return self.state, self.rep_count

            self.min_knee_angle = min(self.min_knee_angle, knee_angle)
            self.max_knee_angle = max(self.max_knee_angle, knee_angle)
            self.sample_count += 1
            if hip_drop_ratio is not None:
                self._max_hip_drop_ratio = max(self._max_hip_drop_ratio, hip_drop_ratio)
            self._update_complementary_metrics(hip_angle, back_angle, compensation_issues)

        # Descending -> Bottom (require sustained depth + hip drop + hip flexion)
        if self.state == "DESCENDING":

            if knee_angle <= self.bottom_threshold and hip_drop_ok and hip_flexion_ok:
                self._bottom_streak += 1
                if self._bottom_streak >= self.min_bottom_frames:
                    self.state = "BOTTOM"
            else:
                self._bottom_streak = 0
                if knee_angle >= self.standing_threshold:
                    self._reset_current_rep()

        # Bottom -> Ascending
        elif self.state == "BOTTOM":

            if knee_angle > self.bottom_threshold:
                self.state = "ASCENDING"

        # Ascending -> Standing (count rep only if ROM & quality thresholds are met)
        elif self.state == "ASCENDING":

            if knee_angle >= self.standing_threshold:

                end_time = time.monotonic()
                rep_duration = end_time - self.rep_start_time
                rom = self.max_knee_angle - self.min_knee_angle

                if rom >= self.min_rom_degrees:
                    self.rep_count += 1

                    if (
                        self.sample_count >= self.minimum_samples
                        and rep_duration >= self.minimum_duration
                    ):
                        assessment_status = "ASSESSED"
                    else:
                        assessment_status = "UNABLE_TO_ASSESS"

                    depth_category = (
                        "Deep Squat"
                        if self.min_knee_angle < 90.0
                        else "Normal Squat"
                    )

                    hip_rom = (
                        round(self.max_hip_angle - self.min_hip_angle, 2)
                        if self.min_hip_angle is not None and self.max_hip_angle is not None
                        else None
                    )

                    rep_result = {
                        "rep_number": self.rep_count,
                        "min_knee_angle": round(self.min_knee_angle, 2),
                        "max_knee_angle": round(self.max_knee_angle, 2),
                        "rom_degrees": round(rom, 2),
                        "min_hip_angle": round(self.min_hip_angle, 2) if self.min_hip_angle is not None else None,
                        "max_hip_angle": round(self.max_hip_angle, 2) if self.max_hip_angle is not None else None,
                        "hip_rom_degrees": hip_rom,
                        "max_back_angle": round(self.max_back_angle, 2) if self.max_back_angle is not None else None,
                        "squat_depth_category": depth_category,
                        "duration_seconds": round(rep_duration, 2),
                        "sample_count": self.sample_count,
                        "assessment_status": assessment_status,
                        "compensation_issues": sorted(self.rep_compensation_issues),
                    }

                    self.completed_reps.append(rep_result)

                self._reset_current_rep()

        return self.state, self.rep_count

    def get_completed_reps(self):
        return self.completed_reps
