class ResultFormatter:

    def _round_opt(self, value):
        return round(value, 2) if value is not None else None

    def format_result(
        self,
        session_id,
        exercise,
        squat_count,
        squat_state,
        knee_angle,
        feedback,
        session_summary,
        completed_reps,
        compensation_issues=None,
        hip_angle=None,
        back_angle=None,
        left_knee_angle=None,
        right_knee_angle=None,
        left_hip_angle=None,
        right_hip_angle=None,
    ):

        result = {
            "session_id": session_id,
            "exercise": exercise,
            "repetitions": squat_count,
            "current_phase": squat_state,
            "knee_angle": self._round_opt(knee_angle),
            "hip_angle": self._round_opt(hip_angle),
            "back_angle": self._round_opt(back_angle),
            "left_knee_angle": self._round_opt(left_knee_angle),
            "right_knee_angle": self._round_opt(right_knee_angle),
            "left_hip_angle": self._round_opt(left_hip_angle),
            "right_hip_angle": self._round_opt(right_hip_angle),
            "feedback": feedback,
            "session_summary": session_summary,
            "individual_repetitions": completed_reps,
            "compensation_issues": (
                compensation_issues
                if compensation_issues is not None
                else []
            ),
        }

        return result
