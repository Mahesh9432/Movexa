from collections import deque
import ctypes
import json
import os
import threading
import time
import uuid

import cv2
import requests
import websocket

from angle_calculator import calculate_angle
from angle_smoother import AngleSmoother
from compensation_detector import CompensationDetector
from confidence_checker import ConfidenceChecker
from form_feedback import FormFeedback
from front_view_estimator import FrontViewEstimator
from hud_renderer import draw_skeleton, render_hud
from pose_detector import PoseDetector
from rehab_exercises import EXERCISE_ORDER, EXERCISE_REGISTRY, RehabExerciseAnalyzer, compute_rehab_angles
from result_formatter import ResultFormatter
from session_recorder import SessionRecorder
from session_tracker import SessionTracker
from squat_analyzer import SquatAnalyzer
from trunk_angle_calculator import TrunkAngleCalculator
from voice_coach import VoiceCoach
from voice_commands import VoiceCommandListener


def _enable_dpi_awareness():
    """Disable Windows bitmap scaling so OpenCV displays crisp 1:1 native pixels."""
    if os.name != "nt":
        return
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


def _pick_canvas_size():
    """Match Full HD 1080p monitors natively so UI text & vectors render razor-sharp."""
    env_size = os.getenv("MOVEXA_RENDER_SIZE", "").lower().strip()
    if "x" in env_size:
        try:
            w_s, h_s = env_size.split("x", 1)
            return max(640, int(w_s)), max(360, int(h_s))
        except Exception:
            pass
    if os.name == "nt":
        try:
            u32 = ctypes.windll.user32
            pw, ph = int(u32.GetSystemMetrics(0)), int(u32.GetSystemMetrics(1))
            if pw >= 1600 and ph >= 900:
                return 1920, 1080
        except Exception:
            pass
    return 1280, 720


def _midpoint(p1, p2):
    return tuple((p1[i] + p2[i]) * 0.5 for i in range(len(p1)))


def _point_for_angle(world_landmarks, float_points, index, use_3d=False):
    """Use 2D float image coords by default (avoids monocular lite-model z drift on leans)."""
    if use_3d and world_landmarks is not None and index < len(world_landmarks):
        lm = world_landmarks[index]
        return (lm.x, lm.y, lm.z)
    return float_points[index]


def _trim_black_borders(frame):
    """Strip solid pure-black digital letterbox/pillarbox bars injected by webcam drivers."""
    fh, fw = frame.shape[:2]
    if fh < 60 or fw < 80:
        return frame
    # Fast subsampled brightness profile (16x cheaper than full-frame percentile)
    gray = cv2.cvtColor(frame[::4, ::4], cv2.COLOR_BGR2GRAY)
    row_max = gray.max(axis=1)
    col_max = gray.max(axis=0)
    active_rows = (row_max > 18).nonzero()[0]
    active_cols = (col_max > 18).nonzero()[0]
    if active_rows.size == 0 or active_cols.size == 0:
        return frame

    y1 = max(0, int(active_rows[0]) * 4)
    y2 = min(fh, int(active_rows[-1] + 1) * 4)
    x1 = max(0, int(active_cols[0]) * 4)
    x2 = min(fw, int(active_cols[-1] + 1) * 4)

    # Guard against over-cropping genuinely dark rooms or tiny borders
    cw, ch = x2 - x1, y2 - y1
    if cw < int(fw * 0.55) or ch < int(fh * 0.55):
        return frame
    if (fw - cw) <= 12 and (fh - ch) <= 12:
        return frame
    return frame[y1:y2, x1:x2]


def _fit_frame_to_canvas(frame, target_w=1280, target_h=720):
    """
    Scale frame cleanly to a 16:9 canvas with zero black bars and zero body cropping.
    If the webcam is 4:3, fills the side margins with a soft darkened blur of the live
    frame so the floating glass HUD looks seamless when maximized or fullscreen.

    Returns (canvas_frame, offset_x, offset_y, scale).
    """
    fh, fw = frame.shape[:2]
    target_ratio = target_w / float(target_h)
    src_ratio = fw / float(max(1, fh))

    if abs(src_ratio - target_ratio) < 0.03:
        resized = cv2.resize(frame, (target_w, target_h), interpolation=cv2.INTER_LINEAR)
        return resized, 0.0, 0.0, target_w / float(max(1, fw))

    # Build soft, darkened ambient background (downscaled first for ultra-fast blur)
    small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_LINEAR)
    blurred_small = cv2.GaussianBlur(small, (25, 25), 0)
    bg = cv2.resize(blurred_small, (target_w, target_h), interpolation=cv2.INTER_LINEAR)
    bg = (bg.astype("float32") * 0.58).astype("uint8")

    # Place sharp uncropped camera frame centered inside the 16:9 canvas
    scale = min(target_w / float(max(1, fw)), target_h / float(max(1, fh)))
    nw = max(1, int(round(fw * scale)))
    nh = max(1, int(round(fh * scale)))
    sharp = cv2.resize(frame, (nw, nh), interpolation=cv2.INTER_LINEAR)

    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    bg[oy:oy + nh, ox:ox + nw] = sharp
    return bg, float(ox), float(oy), scale


def main():
    _enable_dpi_awareness()
    canvas_w, canvas_h = _pick_canvas_size()
    api_url = os.getenv("MOVEXA_API_URL", "http://127.0.0.1:8000/api/ai/results")
    ws_url = os.getenv("MOVEXA_WS_URL", "ws://127.0.0.1:8000/ws/ai/live")

    ws = websocket.WebSocket()
    ws_connected = False

    try:
        ws.connect(ws_url, timeout=2)
        ws_connected = True
        print("Connected to Movexa WebSocket:", ws_url)
    except Exception as e:
        print("WebSocket connection failed:", e)
        ws = None

    # Initialize webcam (enable MJPG to unlock true 1280x720 widescreen on Windows webcams)
    cap = cv2.VideoCapture(0)
    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    if not cap.isOpened():
        print("Unable to open webcam.")
        if ws is not None:
            ws.close()
        return

    # Initialize AI components
    detector = PoseDetector(
        min_detection_confidence=0.6,
        min_presence_confidence=0.6,
        min_tracking_confidence=0.6,
    )
    squat_analyzer = SquatAnalyzer()
    left_angle_smoother = AngleSmoother(min_alpha=0.22, max_alpha=0.80, speed_scale=12.0)
    right_angle_smoother = AngleSmoother(min_alpha=0.22, max_alpha=0.80, speed_scale=12.0)
    left_hip_smoother = AngleSmoother(min_alpha=0.20, max_alpha=0.76, speed_scale=12.0)
    right_hip_smoother = AngleSmoother(min_alpha=0.20, max_alpha=0.76, speed_scale=12.0)
    trunk_angle_smoother = AngleSmoother(min_alpha=0.20, max_alpha=0.72, speed_scale=10.0)
    confidence_checker = ConfidenceChecker(visibility_threshold=0.5)
    compensation_detector = CompensationDetector()
    trunk_angle_calculator = TrunkAngleCalculator()
    form_feedback = FormFeedback()
    session_tracker = SessionTracker()
    session_tracker.start_session()
    result_formatter = ResultFormatter()
    front_estimator = FrontViewEstimator(calibration_frames=10)
    voice_enabled_env = os.getenv("MOVEXA_VOICE", "1").lower() not in ("0", "false", "off")
    voice_coach = VoiceCoach(enabled=voice_enabled_env)
    print(f"Voice coach: {'ON' if voice_coach.enabled else 'OFF'} (backend: {voice_coach.backend_name})")
    voice_coach.speak_welcome_once()

    voice_cmd_env = os.getenv("MOVEXA_VOICE_CMD", "1").lower() not in ("0", "false", "off")
    voice_listener = VoiceCommandListener(
        enabled=voice_cmd_env,
        echo_guard=lambda: voice_coach.is_recently_speaking(window_seconds=0.8),
    )
    print(
        f"Voice commands (mic): {'ON' if voice_listener.available else 'OFF'} "
        f"({voice_listener.status_message})"
    )

    record_enabled_env = os.getenv("MOVEXA_RECORD", "1").lower() not in ("0", "false", "off")
    session_id = str(uuid.uuid4())
    recorder = SessionRecorder(session_id=session_id, enabled=record_enabled_env)
    if recorder.enabled:
        print("Doctor video capture: ON ->", recorder.session_dir)

    feedback_text = "Step into frame to begin"
    compensation_issues = []
    issue_streaks = {}
    ISSUE_MIN_FRAMES = 3
    squat_state = "STANDING"
    squat_count = 0
    selected_leg = None
    smoothed_left_angle = None
    smoothed_right_angle = None
    smoothed_left_hip_angle = None
    smoothed_right_hip_angle = None
    smoothed_trunk_angle = None
    selected_knee_angle = None
    selected_hip_angle = None
    last_printed_count = 0
    show_debug = False
    overlay_cycle = ["FULL", "POINTS", "OFF"]
    env_overlay = os.getenv("MOVEXA_OVERLAY", "full").upper()
    if env_overlay in ("0", "FALSE", "NONE"):
        env_overlay = "OFF"
    overlay_mode = env_overlay if env_overlay in overlay_cycle else "FULL"
    mode_cycle = ["AUTO", "SIDE", "FRONT", "3D"]

    # Multi-exercise selector (defaults to Squat; press 'E' or say "next exercise")
    env_exercise = os.getenv("MOVEXA_EXERCISE", "Squat").strip()
    active_exercise = env_exercise if env_exercise in EXERCISE_ORDER else "Squat"
    rehab_analyzer = RehabExerciseAnalyzer(active_exercise) if active_exercise != "Squat" else None
    print(f"Active exercise: {active_exercise} (press 'E' to cycle {len(EXERCISE_ORDER)} rehab exercises)")
    env_mode = os.getenv("MOVEXA_ANGLE_MODE", "auto").upper()
    if env_mode == "2D":
        env_mode = "SIDE"
    view_mode = env_mode if env_mode in mode_cycle else "AUTO"
    detected_view = "SIDE"
    last_effective_view = None
    angle_history = deque(maxlen=60)
    baseline_hip_y = None
    baseline_thigh_len = None

    start_time = time.monotonic()
    last_timestamp_ms = -1
    prev_frame_time = start_time
    fps = 0.0

    def _active_completed_reps():
        return squat_analyzer.get_completed_reps() if rehab_analyzer is None else rehab_analyzer.get_completed_reps()

    def reset_session(new_exercise=None):
        nonlocal squat_analyzer, rehab_analyzer, active_exercise, session_tracker, session_id, recorder
        nonlocal feedback_text, compensation_issues, squat_state, squat_count
        nonlocal selected_knee_angle, selected_hip_angle, last_printed_count, start_time
        nonlocal baseline_hip_y, baseline_thigh_len, last_effective_view
        # Save previous recording cleanly in the background so switching exercises has zero stutter
        if recorder.enabled:
            prev_recorder = recorder
            prev_summary = session_tracker.get_summary()
            prev_json = result_formatter.format_result(
                session_id=session_id,
                exercise=active_exercise,
                squat_count=squat_count,
                squat_state=squat_state,
                knee_angle=selected_knee_angle,
                feedback=feedback_text if squat_count > 0 else "Reset before completing reps",
                session_summary=prev_summary,
                completed_reps=_active_completed_reps(),
                compensation_issues=compensation_issues,
            )
            threading.Thread(target=prev_recorder.finalize, args=(prev_json,), daemon=True).start()
        if new_exercise is not None and new_exercise in EXERCISE_ORDER:
            active_exercise = new_exercise
        squat_analyzer = SquatAnalyzer()
        rehab_analyzer = RehabExerciseAnalyzer(active_exercise) if active_exercise != "Squat" else None
        # Tune smoothing snappier for dynamic upper/lower rehab exercises; keep steadier damping for squats
        if rehab_analyzer is None:
            left_angle_smoother.min_alpha, left_angle_smoother.max_alpha, left_angle_smoother.speed_scale = 0.22, 0.80, 12.0
            right_angle_smoother.min_alpha, right_angle_smoother.max_alpha, right_angle_smoother.speed_scale = 0.22, 0.80, 12.0
            left_hip_smoother.min_alpha, left_hip_smoother.max_alpha, left_hip_smoother.speed_scale = 0.20, 0.76, 12.0
            right_hip_smoother.min_alpha, right_hip_smoother.max_alpha, right_hip_smoother.speed_scale = 0.20, 0.76, 12.0
        else:
            left_angle_smoother.min_alpha, left_angle_smoother.max_alpha, left_angle_smoother.speed_scale = 0.38, 0.92, 7.0
            right_angle_smoother.min_alpha, right_angle_smoother.max_alpha, right_angle_smoother.speed_scale = 0.38, 0.92, 7.0
            left_hip_smoother.min_alpha, left_hip_smoother.max_alpha, left_hip_smoother.speed_scale = 0.34, 0.88, 8.0
            right_hip_smoother.min_alpha, right_hip_smoother.max_alpha, right_hip_smoother.speed_scale = 0.34, 0.88, 8.0
        left_angle_smoother.reset()
        right_angle_smoother.reset()
        left_hip_smoother.reset()
        right_hip_smoother.reset()
        trunk_angle_smoother.reset()
        front_estimator.reset()
        angle_history.clear()
        baseline_hip_y = None
        baseline_thigh_len = None
        last_effective_view = None
        voice_coach.reset_session()
        session_tracker = SessionTracker()
        session_tracker.start_session()
        session_id = str(uuid.uuid4())
        recorder = SessionRecorder(session_id=session_id, enabled=record_enabled_env)
        feedback_text = (
            f"{active_exercise} - begin"
            if active_exercise == "Squat"
            else f"{active_exercise} ({EXERCISE_REGISTRY[active_exercise]['view_hint']})"
        )
        compensation_issues = []
        issue_streaks.clear()
        squat_state = "STANDING" if rehab_analyzer is None else "READY"
        squat_count = 0
        selected_knee_angle = None
        selected_hip_angle = None
        last_printed_count = 0
        start_time = time.monotonic()

    window_name = "Movexa - AI Movement Analysis"
    cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
    init_w = min(canvas_w, 1600) if canvas_w >= 1920 else canvas_w
    init_h = int(round(init_w * (canvas_h / float(canvas_w))))
    cv2.resizeWindow(window_name, init_w, init_h)
    print(f"Render canvas: {canvas_w}x{canvas_h} (window {init_w}x{init_h}, press 'F' for 1:1 fullscreen)")
    is_fullscreen = False

    while cap.isOpened():
        success, frame = cap.read()
        if not success:
            print("Unable to access webcam")
            break

        now = time.monotonic()
        dt = now - prev_frame_time
        prev_frame_time = now
        if dt > 0:
            instant_fps = 1.0 / dt
            fps = instant_fps if fps == 0.0 else (0.15 * instant_fps + 0.85 * fps)

        # Mirror camera for natural user UX and strip any pure-black driver bars before pose detection
        frame = cv2.flip(frame, 1)
        frame = _trim_black_borders(frame)

        # Strictly increasing MediaPipe timestamp
        timestamp_ms = int((now - start_time) * 1000)
        if timestamp_ms <= last_timestamp_ms:
            timestamp_ms = last_timestamp_ms + 1
        last_timestamp_ms = timestamp_ms

        # Detect pose on the raw sharp camera frame before canvas composition
        result = detector.detect_pose(frame, timestamp_ms)

        # Fit smoothly onto native 16:9 canvas (Full HD 1080p on 1080p displays for crisp 1:1 text)
        frame, view_ox, view_oy, view_scale = _fit_frame_to_canvas(frame, canvas_w, canvas_h)

        pose_detected = bool(result.pose_landmarks)
        is_confident = False
        angle_source = view_mode
        left_vis_avg = 0.0
        right_vis_avg = 0.0
        left_hip_confident = False
        right_hip_confident = False

        front_calibrating = False
        leaning_without_squat = False
        if pose_detected:
            landmarks = result.pose_landmarks[0]
            world_landmarks = (
                result.pose_world_landmarks[0]
                if getattr(result, "pose_world_landmarks", None)
                else None
            )

            left_indices = [23, 25, 27]
            right_indices = [24, 26, 28]

            left_vis_avg = sum(landmarks[i].visibility for i in left_indices) / 3.0
            right_vis_avg = sum(landmarks[i].visibility for i in right_indices) / 3.0

            left_confident = confidence_checker.check_landmarks(landmarks, left_indices)
            right_confident = confidence_checker.check_landmarks(landmarks, right_indices)
            left_trunk_confident = confidence_checker.check_landmarks(landmarks, [11, 23])
            right_trunk_confident = confidence_checker.check_landmarks(landmarks, [12, 24])
            left_hip_confident = confidence_checker.check_landmarks(landmarks, [11, 23, 25])
            right_hip_confident = confidence_checker.check_landmarks(landmarks, [12, 24, 26])

            # Prefer a fully visible leg over one with an occluded joint
            if left_confident or right_confident:
                left_score = left_vis_avg if left_confident else -1.0
                right_score = right_vis_avg if right_confident else -1.0
                selected_leg = "LEFT" if left_score >= right_score else "RIGHT"
                is_confident = True
            else:
                selected_leg = None
                is_confident = False

            height, width, _ = frame.shape
            # Map normalized landmarks accurately into the centered video region on the 16:9 canvas
            raw_w = max(1.0, (width - 2.0 * view_ox))
            raw_h = max(1.0, (height - 2.0 * view_oy))
            float_points = [
                (view_ox + lm.x * raw_w, view_oy + lm.y * raw_h)
                for lm in landmarks
            ]
            draw_points = [(int(round(x)), int(round(y))) for x, y in float_points]

            # Automatically detect FRONT vs SIDE view unless user pinned a mode with 'M'
            if view_mode == "AUTO":
                detected_view = front_estimator.detect_view(
                    float_points,
                    current_view=detected_view,
                    visibility_ok=(left_trunk_confident and right_trunk_confident),
                )
                effective_view = detected_view
            elif view_mode == "3D" and world_landmarks is None:
                effective_view = "SIDE"
            else:
                effective_view = view_mode

            if last_effective_view is not None and effective_view != last_effective_view:
                left_angle_smoother.reset()
                right_angle_smoother.reset()
                left_hip_smoother.reset()
                right_hip_smoother.reset()
                trunk_angle_smoother.reset()
            last_effective_view = effective_view

            use_3d = effective_view == "3D"
            angle_source = effective_view
            front_hip_drop = None
            front_calibrating = False
            trunk_side = None

            if rehab_analyzer is not None:
                # Non-squat rehabilitation exercise branch
                rm = compute_rehab_angles(
                    active_exercise,
                    landmarks,
                    float_points,
                    world_landmarks,
                    confidence_checker,
                    effective_view,
                    prev_side=selected_leg,
                    lock_side=(squat_state != "READY"),
                )
                left_confident = rm["left_ok"]
                right_confident = rm["right_ok"]
                left_vis_avg = rm["left_vis"]
                right_vis_avg = rm["right_vis"]
                selected_leg = rm["selected_side"]
                is_confident = left_confident or right_confident
                angle_source = rm["angle_source"]

                smoothed_left_angle = left_angle_smoother.smooth(rm["left_primary"])
                smoothed_right_angle = right_angle_smoother.smooth(rm["right_primary"])
                smoothed_left_hip_angle = left_hip_smoother.smooth(rm["left_secondary"])
                smoothed_right_hip_angle = right_hip_smoother.smooth(rm["right_secondary"])
                smoothed_trunk_angle = trunk_angle_smoother.smooth(rm["back_angle"])

                selected_knee_angle = smoothed_left_angle if selected_leg == "LEFT" else smoothed_right_angle
                selected_hip_angle = (
                    smoothed_left_hip_angle if selected_leg == "LEFT" and smoothed_left_hip_angle is not None
                    else (smoothed_right_hip_angle if selected_leg == "RIGHT" and smoothed_right_hip_angle is not None
                          else (smoothed_left_hip_angle if smoothed_left_hip_angle is not None else smoothed_right_hip_angle))
                )

                if overlay_mode in ("FULL", "POINTS"):
                    draw_skeleton(
                        frame,
                        landmarks,
                        draw_points,
                        float_points,
                        selected_leg,
                        left_confident,
                        right_confident,
                        smoothed_left_angle,
                        smoothed_right_angle,
                        smoothed_trunk_angle,
                        trunk_side,
                        visibility_threshold=confidence_checker.visibility_threshold,
                        show_angles=(overlay_mode == "FULL"),
                        rehab_cfg=rehab_analyzer.config,
                    )

                if is_confident and selected_knee_angle is not None:
                    # Brief 1.0s settle grace after switching exercises prevents false Trunk Lean alerts
                    if (now - start_time) < 1.0:
                        raw_issues = []
                    else:
                        raw_issues = rehab_analyzer.detect_compensations(
                            smoothed_left_angle,
                            smoothed_right_angle,
                            selected_knee_angle,
                            selected_hip_angle,
                            smoothed_trunk_angle,
                            squat_state,
                        )
                    raw_set = set(raw_issues)
                    for key_issue in list(issue_streaks.keys()):
                        if key_issue not in raw_set:
                            del issue_streaks[key_issue]
                    compensation_issues = []
                    for iss in raw_issues:
                        issue_streaks[iss] = issue_streaks.get(iss, 0) + 1
                        if issue_streaks[iss] >= ISSUE_MIN_FRAMES:
                            compensation_issues.append(iss)

                    squat_state, squat_count = rehab_analyzer.analyze(
                        selected_knee_angle,
                        secondary_angle=selected_hip_angle,
                        back_angle=smoothed_trunk_angle,
                        compensation_issues=compensation_issues,
                    )
                    session_tracker.update_reps(squat_count)
                    feedback_text = rehab_analyzer.get_feedback(selected_knee_angle, squat_state)
                    angle_history.append(selected_knee_angle)

                    if squat_count != last_printed_count:
                        session_summary = session_tracker.get_summary()
                        json_result = result_formatter.format_result(
                            session_id=session_id,
                            exercise=active_exercise,
                            squat_count=squat_count,
                            squat_state=squat_state,
                            knee_angle=selected_knee_angle,
                            feedback=feedback_text,
                            session_summary=session_summary,
                            completed_reps=rehab_analyzer.get_completed_reps(),
                            compensation_issues=compensation_issues,
                            hip_angle=selected_hip_angle,
                            back_angle=smoothed_trunk_angle,
                            left_knee_angle=smoothed_left_angle,
                            right_knee_angle=smoothed_right_angle,
                            left_hip_angle=smoothed_left_hip_angle,
                            right_hip_angle=smoothed_right_hip_angle,
                        )
                        print(f"\n========== MOVEXA {active_exercise.upper()} JSON ==========")
                        print(json.dumps(json_result, indent=4))
                        print("========================================")
                        last_printed_count = squat_count
                else:
                    feedback_text = f"Position body in frame ({rehab_analyzer.config['view_hint']})"
                    compensation_issues = []
                    angle_history.append(None)

                completed_reps = rehab_analyzer.get_completed_reps()
            else:
                if effective_view == "FRONT":
                    fv = front_estimator.estimate(
                        float_points,
                        left_confident,
                        right_confident,
                        left_trunk_confident or right_trunk_confident,
                        world_landmarks=world_landmarks,
                    )
                    front_calibrating = not fv["calibrated"]
                    raw_left_knee_angle = fv["left_knee"]
                    raw_right_knee_angle = fv["right_knee"]
                    raw_left_hip_angle = fv["left_hip"]
                    raw_right_hip_angle = fv["right_hip"]
                    raw_trunk_angle = fv["back_angle"]
                    front_hip_drop = fv["hip_drop_ratio"]
                    if left_trunk_confident or right_trunk_confident:
                        trunk_side = selected_leg if selected_leg in ("LEFT", "RIGHT") else ("LEFT" if left_trunk_confident else "RIGHT")
                else:
                    raw_left_knee_angle = (
                        calculate_angle(
                            _point_for_angle(world_landmarks, float_points, 23, use_3d),
                            _point_for_angle(world_landmarks, float_points, 25, use_3d),
                            _point_for_angle(world_landmarks, float_points, 27, use_3d),
                        )
                        if left_confident
                        else None
                    )
                    raw_right_knee_angle = (
                        calculate_angle(
                            _point_for_angle(world_landmarks, float_points, 24, use_3d),
                            _point_for_angle(world_landmarks, float_points, 26, use_3d),
                            _point_for_angle(world_landmarks, float_points, 28, use_3d),
                        )
                        if right_confident
                        else None
                    )

                    raw_left_hip_angle = (
                        calculate_angle(
                            _point_for_angle(world_landmarks, float_points, 11, use_3d),
                            _point_for_angle(world_landmarks, float_points, 23, use_3d),
                            _point_for_angle(world_landmarks, float_points, 25, use_3d),
                        )
                        if left_hip_confident
                        else None
                    )
                    raw_right_hip_angle = (
                        calculate_angle(
                            _point_for_angle(world_landmarks, float_points, 12, use_3d),
                            _point_for_angle(world_landmarks, float_points, 24, use_3d),
                            _point_for_angle(world_landmarks, float_points, 26, use_3d),
                        )
                        if right_hip_confident
                        else None
                    )

                    raw_trunk_angle = None
                    if left_trunk_confident and right_trunk_confident:
                        trunk_side = selected_leg if selected_leg in ("LEFT", "RIGHT") else "LEFT"
                        mid_shoulder = _midpoint(
                            _point_for_angle(world_landmarks, float_points, 11, use_3d),
                            _point_for_angle(world_landmarks, float_points, 12, use_3d),
                        )
                        mid_hip = _midpoint(
                            _point_for_angle(world_landmarks, float_points, 23, use_3d),
                            _point_for_angle(world_landmarks, float_points, 24, use_3d),
                        )
                        raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                            mid_shoulder,
                            mid_hip,
                        )
                    elif selected_leg == "RIGHT" and right_trunk_confident:
                        trunk_side = "RIGHT"
                        raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                            _point_for_angle(world_landmarks, float_points, 12, use_3d),
                            _point_for_angle(world_landmarks, float_points, 24, use_3d),
                        )
                    elif left_trunk_confident:
                        trunk_side = "LEFT"
                        raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                            _point_for_angle(world_landmarks, float_points, 11, use_3d),
                            _point_for_angle(world_landmarks, float_points, 23, use_3d),
                        )
                    elif right_trunk_confident:
                        trunk_side = "RIGHT"
                        raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                            _point_for_angle(world_landmarks, float_points, 12, use_3d),
                            _point_for_angle(world_landmarks, float_points, 24, use_3d),
                        )

                smoothed_left_angle = left_angle_smoother.smooth(raw_left_knee_angle)
                smoothed_right_angle = right_angle_smoother.smooth(raw_right_knee_angle)
                smoothed_left_hip_angle = left_hip_smoother.smooth(raw_left_hip_angle)
                smoothed_right_hip_angle = right_hip_smoother.smooth(raw_right_hip_angle)
                smoothed_trunk_angle = trunk_angle_smoother.smooth(raw_trunk_angle)

                if selected_leg == "LEFT":
                    selected_knee_angle = smoothed_left_angle
                elif selected_leg == "RIGHT":
                    selected_knee_angle = smoothed_right_angle
                else:
                    selected_knee_angle = None

                if selected_leg == "LEFT" and smoothed_left_hip_angle is not None:
                    selected_hip_angle = smoothed_left_hip_angle
                elif selected_leg == "RIGHT" and smoothed_right_hip_angle is not None:
                    selected_hip_angle = smoothed_right_hip_angle
                elif smoothed_left_hip_angle is not None:
                    selected_hip_angle = smoothed_left_hip_angle
                else:
                    selected_hip_angle = smoothed_right_hip_angle

                if overlay_mode in ("FULL", "POINTS"):
                    draw_skeleton(
                        frame,
                        landmarks,
                        draw_points,
                        float_points,
                        selected_leg,
                        left_confident,
                        right_confident,
                        smoothed_left_angle,
                        smoothed_right_angle,
                        smoothed_trunk_angle,
                        trunk_side,
                        visibility_threshold=confidence_checker.visibility_threshold,
                        smoothed_left_hip_angle=smoothed_left_hip_angle,
                        smoothed_right_hip_angle=smoothed_right_hip_angle,
                        left_hip_confident=left_hip_confident,
                        right_hip_confident=right_hip_confident,
                        show_angles=(overlay_mode == "FULL"),
                    )

                if front_calibrating:
                    feedback_text = "Stand straight to calibrate"
                    compensation_issues = []
                    angle_history.append(None)
                elif is_confident and selected_knee_angle is not None:
                    if effective_view == "FRONT":
                        hip_drop_ratio = front_hip_drop
                    else:
                        hip_idx, knee_idx = (23, 25) if selected_leg == "LEFT" else (24, 26)
                        hip_y = float_points[hip_idx][1]
                        knee_y = float_points[knee_idx][1]
                        thigh_len = max(1.0, abs(knee_y - hip_y))

                        upright_standing = (
                            selected_knee_angle >= squat_analyzer.standing_threshold
                            and (smoothed_trunk_angle is None or smoothed_trunk_angle <= 30.0)
                        )
                        if upright_standing:
                            if baseline_hip_y is None:
                                baseline_hip_y = hip_y
                                baseline_thigh_len = thigh_len
                            else:
                                baseline_hip_y = 0.90 * baseline_hip_y + 0.10 * hip_y
                                baseline_thigh_len = 0.90 * baseline_thigh_len + 0.10 * thigh_len

                        hip_drop_ratio = (
                            (hip_y - baseline_hip_y) / max(1.0, baseline_thigh_len)
                            if baseline_hip_y is not None and baseline_thigh_len is not None
                            else None
                        )

                    raw_issues = compensation_detector.detect_all(
                        smoothed_left_angle,
                        smoothed_right_angle,
                        smoothed_trunk_angle,
                        left_hip_angle=smoothed_left_hip_angle,
                        right_hip_angle=smoothed_right_hip_angle,
                        active_knee_angle=selected_knee_angle,
                        active_hip_angle=selected_hip_angle,
                        squat_state=squat_state,
                        hip_drop_ratio=hip_drop_ratio,
                    )
                    raw_set = set(raw_issues)
                    for key_issue in list(issue_streaks.keys()):
                        if key_issue not in raw_set:
                            del issue_streaks[key_issue]
                    compensation_issues = []
                    for iss in raw_issues:
                        issue_streaks[iss] = issue_streaks.get(iss, 0) + 1
                        if issue_streaks[iss] >= ISSUE_MIN_FRAMES:
                            compensation_issues.append(iss)

                    squat_state, squat_count = squat_analyzer.analyze(
                        selected_knee_angle,
                        hip_drop_ratio=hip_drop_ratio,
                        hip_angle=selected_hip_angle,
                        back_angle=smoothed_trunk_angle,
                        compensation_issues=compensation_issues,
                    )
                    session_tracker.update_reps(squat_count)

                    leaning_without_squat = (
                        (
                            smoothed_trunk_angle is not None
                            and smoothed_trunk_angle > 45.0
                            and hip_drop_ratio is not None
                            and hip_drop_ratio < squat_analyzer.min_hip_drop_ratio
                        )
                        or "Hip Hinge (Bend Knees)" in compensation_issues
                    )
                    if leaning_without_squat:
                        feedback_text = "Drop your hips & bend knees (avoid leaning)"
                    else:
                        feedback_text = form_feedback.get_feedback(selected_knee_angle, squat_state)

                    angle_history.append(selected_knee_angle)

                    if squat_count != last_printed_count:
                        session_summary = session_tracker.get_summary()
                        json_result = result_formatter.format_result(
                            session_id=session_id,
                            exercise="Squat",
                            squat_count=squat_count,
                            squat_state=squat_state,
                            knee_angle=selected_knee_angle,
                            feedback=feedback_text,
                            session_summary=session_summary,
                            completed_reps=squat_analyzer.get_completed_reps(),
                            compensation_issues=compensation_issues,
                            hip_angle=selected_hip_angle,
                            back_angle=smoothed_trunk_angle,
                            left_knee_angle=smoothed_left_angle,
                            right_knee_angle=smoothed_right_angle,
                            left_hip_angle=smoothed_left_hip_angle,
                            right_hip_angle=smoothed_right_hip_angle,
                        )
                        print("\n========== MOVEXA JSON RESULT ==========")
                        print(json.dumps(json_result, indent=4))
                        print("========================================")
                        last_printed_count = squat_count
                else:
                    feedback_text = "Step back - keep hips, knees & ankles visible"
                    compensation_issues = []
                    angle_history.append(None)

                completed_reps = squat_analyzer.get_completed_reps()
        else:
            left_angle_smoother.reset()
            right_angle_smoother.reset()
            left_hip_smoother.reset()
            right_hip_smoother.reset()
            trunk_angle_smoother.reset()
            selected_leg = None
            smoothed_left_angle = None
            smoothed_right_angle = None
            smoothed_left_hip_angle = None
            smoothed_right_hip_angle = None
            smoothed_trunk_angle = None
            selected_knee_angle = None
            selected_hip_angle = None
            compensation_issues = []
            feedback_text = "No pose detected - step into frame"
            angle_history.append(None)

        completed_reps = _active_completed_reps()
        last_rep = completed_reps[-1] if completed_reps else None

        # Speak calm, rate-limited coaching cues & log spoken cues into doctor timeline
        spoken_cue = voice_coach.update(
            squat_state=squat_state,
            squat_count=squat_count,
            compensation_issues=compensation_issues,
            is_confident=is_confident,
            pose_detected=pose_detected,
            front_calibrating=front_calibrating,
            leaning_without_squat=leaning_without_squat,
            knee_angle=selected_knee_angle,
            last_rep=last_rep,
            is_squat=(rehab_analyzer is None),
        )
        if spoken_cue:
            recorder.record_event("VOICE", spoken_cue, dedupe_key=f"voice_{spoken_cue}", cooldown=1.0)

        if compensation_issues:
            for iss in compensation_issues:
                recorder.record_event("WARNING", iss, dedupe_key=f"warn_{iss}", cooldown=4.0)

        render_hud(
            frame,
            squat_count=squat_count,
            squat_state=squat_state,
            smoothed_left_angle=smoothed_left_angle,
            smoothed_right_angle=smoothed_right_angle,
            smoothed_trunk_angle=smoothed_trunk_angle,
            selected_leg=selected_leg,
            is_confident=is_confident,
            pose_detected=pose_detected,
            feedback_text=feedback_text,
            compensation_issues=compensation_issues,
            angle_source=angle_source,
            fps=fps,
            elapsed_seconds=now - start_time,
            left_vis_avg=left_vis_avg,
            right_vis_avg=right_vis_avg,
            last_rep=last_rep,
            angle_history=angle_history,
            show_debug=show_debug,
            ws_connected=ws_connected,
            smoothed_left_hip_angle=smoothed_left_hip_angle,
            smoothed_right_hip_angle=smoothed_right_hip_angle,
            active_hip_angle=selected_hip_angle,
            voice_enabled=voice_coach.enabled,
            voice_caption=voice_coach.get_active_caption(),
            is_recording=recorder.recording,
            mic_active=voice_listener.available,
            overlay_mode=overlay_mode,
            exercise_name=active_exercise,
            rehab_cfg=(rehab_analyzer.config if rehab_analyzer is not None else None),
        )

        # Capture doctor review video frame + key posture snapshots
        recorder.write_frame(frame, now=now)
        if is_confident and pose_detected:
            if squat_state == "BOTTOM":
                rep_tag = squat_count + 1
                recorder.save_snapshot(
                    frame,
                    key=f"rep_{rep_tag:02d}_bottom",
                    label=f"Rep #{rep_tag} Bottom",
                    now=now,
                )
            elif compensation_issues:
                iss = compensation_issues[0]
                recorder.save_snapshot(
                    frame,
                    key=f"issue_{iss.lower()}",
                    label=f"Issue: {iss}",
                    now=now,
                )

        if squat_count > 0 and squat_count == last_printed_count and last_rep is not None:
            recorder.record_event(
                "REP",
                f"Rep #{last_rep['rep_number']} ({last_rep['squat_depth_category']}, ROM {last_rep['rom_degrees']:.1f} deg)",
                dedupe_key=f"rep_{last_rep['rep_number']}",
                cooldown=3600.0,
                now=now,
            )

        # Poll hands-free microphone voice commands ("stop", "reset", "pause", "resume", "mute", "unmute")
        spoken_cmd = voice_listener.poll()
        if spoken_cmd is not None:
            action, phrase, conf = spoken_cmd
            print(f"Voice command detected: '{phrase}' -> {action} (conf={conf})")
            recorder.record_event("MIC", f"Voice command: {phrase} ({action})", dedupe_key=f"mic_{action}", cooldown=1.0)
            if action == "stop":
                feedback_text = "Stopping session..."
                break
            elif action == "reset":
                reset_session()
            elif action == "pause":
                if recorder.recording:
                    recorder.toggle_recording()
                feedback_text = "Video capture paused"
                voice_coach.speak("Paused", key="cmd_pause", priority=2, force=True, interrupt=True)
            elif action == "resume":
                if not recorder.recording:
                    recorder.toggle_recording()
                feedback_text = "Video capture resumed"
                voice_coach.speak("Resumed", key="cmd_resume", priority=2, force=True, interrupt=True)
            elif action == "mute":
                voice_coach.set_enabled(False)
                feedback_text = "Voice instructions muted"
            elif action == "unmute":
                voice_coach.set_enabled(True)
                feedback_text = "Voice instructions enabled"
                voice_coach.speak("Voice on", key="cmd_unmute", priority=2, force=True, interrupt=True)
            elif action == "next_exercise":
                next_ex = EXERCISE_ORDER[(EXERCISE_ORDER.index(active_exercise) + 1) % len(EXERCISE_ORDER)]
                reset_session(new_exercise=next_ex)
                voice_coach.announce_exercise(next_ex)

        cv2.imshow(window_name, frame)

        key = cv2.waitKey(1) & 0xFF
        if key in (ord("q"), ord("Q"), 27):  # Q or Esc
            break
        elif key in (ord("r"), ord("R")):
            reset_session()
        elif key in (ord("d"), ord("D")):
            show_debug = not show_debug
        elif key in (ord("m"), ord("M")):
            idx = mode_cycle.index(view_mode)
            view_mode = mode_cycle[(idx + 1) % len(mode_cycle)]
            left_angle_smoother.reset()
            right_angle_smoother.reset()
            left_hip_smoother.reset()
            right_hip_smoother.reset()
            trunk_angle_smoother.reset()
            front_estimator.reset()
            baseline_hip_y = None
            baseline_thigh_len = None
            last_effective_view = None
            feedback_text = f"View mode: {view_mode}"
        elif key in (ord("v"), ord("V")):
            state_on = voice_coach.toggle()
            feedback_text = f"Voice instructions {'enabled' if state_on else 'muted'}"
        elif key in (ord("c"), ord("C")):
            rec_on = recorder.toggle_recording()
            feedback_text = f"Video capture {'resumed' if rec_on else 'paused'}"
        elif key in (ord("a"), ord("A")):
            overlay_mode = overlay_cycle[(overlay_cycle.index(overlay_mode) + 1) % len(overlay_cycle)]
            labels = {
                "FULL": "Overlay: Angles & points ON",
                "POINTS": "Overlay: Points only (angles hidden)",
                "OFF": "Overlay: Angles & points OFF",
            }
            feedback_text = labels[overlay_mode]
        elif key in (ord("e"), ord("E")):
            next_ex = EXERCISE_ORDER[(EXERCISE_ORDER.index(active_exercise) + 1) % len(EXERCISE_ORDER)]
            reset_session(new_exercise=next_ex)
            voice_coach.announce_exercise(next_ex)
        elif key in (ord("f"), ord("F")):
            is_fullscreen = not is_fullscreen
            cv2.setWindowProperty(
                window_name,
                cv2.WND_PROP_FULLSCREEN,
                cv2.WINDOW_FULLSCREEN if is_fullscreen else cv2.WINDOW_NORMAL,
            )

    # Stop session timer and prepare final payload
    session_tracker.end_session()
    summary = session_tracker.get_summary()

    final_feedback = feedback_text
    if compensation_issues:
        final_feedback = f"{feedback_text} | {' | '.join(compensation_issues)}"

    final_json_result = result_formatter.format_result(
        session_id=session_id,
        exercise=active_exercise,
        squat_count=squat_count,
        squat_state=squat_state,
        knee_angle=selected_knee_angle,
        feedback=final_feedback,
        session_summary=summary,
        completed_reps=_active_completed_reps(),
        compensation_issues=compensation_issues,
        hip_angle=selected_hip_angle,
        back_angle=smoothed_trunk_angle,
        left_knee_angle=smoothed_left_angle,
        right_knee_angle=smoothed_right_angle,
        left_hip_angle=smoothed_left_hip_angle,
        right_hip_angle=smoothed_right_hip_angle,
    )

    # Finalize doctor review video, key snapshots, JSON summary, and HTML report
    rec_info = recorder.finalize(final_json_result)
    if rec_info is not None:
        final_json_result["recording_dir"] = rec_info["recording_dir"]
        final_json_result["video_path"] = rec_info["video_path"]
        final_json_result["report_path"] = rec_info["report_path"]
        final_json_result["doctor_analytics"] = rec_info["doctor_analytics"]
        print("\n========== DOCTOR REVIEW PACKAGE ==========")
        print("Folder:   ", rec_info["recording_dir"])
        print("Video:    ", rec_info["video_path"], f"({rec_info['frames_recorded']} frames)")
        print("Report:   ", rec_info["report_path"])
        print("Snapshots:", rec_info["snapshots_saved"])
        print("===========================================")

    try:
        response = requests.post(api_url, json=final_json_result, timeout=10)
        if response.status_code == 200:
            print("Final session result sent to FastAPI successfully!")
            print("Backend response (JSON):")
            print(json.dumps(response.json(), indent=4))
        else:
            print("FastAPI error:", response.status_code)
            print(response.text)
    except requests.exceptions.RequestException as e:
        print("Could not send final session result:", e)

    if ws is not None and ws.connected:
        try:
            ws.send(json.dumps(final_json_result))
        except Exception as e:
            print("WebSocket disconnected:", e)
        finally:
            try:
                ws.close()
            except Exception:
                pass
            ws = None

    print("\n========== FINAL MOVEXA SESSION JSON ==========")
    print(json.dumps(final_json_result, indent=4))
    print("================================================")

    if summary is not None:
        print("\n========== MOVEXA SESSION SUMMARY ==========")
        print("Total Squats:", summary["total_reps"])
        print("Duration:", summary["duration_seconds"], "seconds")
        print("Reps Per Minute:", summary["reps_per_minute"])
        print("========================================")

    voice_listener.close()
    voice_coach.speak_session_complete(squat_count)
    voice_coach.close()
    cap.release()
    detector.close()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
