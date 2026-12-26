import os
import requests
import uuid
import websocket
import json
import cv2
import time

from result_formatter import ResultFormatter
from session_tracker import SessionTracker
from form_feedback import FormFeedback
from pose_detector import PoseDetector
from angle_calculator import calculate_angle
from angle_smoother import AngleSmoother
from squat_analyzer import SquatAnalyzer
from confidence_checker import ConfidenceChecker
from compensation_detector import CompensationDetector
from trunk_angle_calculator import TrunkAngleCalculator


# Pose landmark connections
POSE_CONNECTIONS = [
    (11, 12),
    (11, 13), (13, 15),
    (12, 14), (14, 16),
    (11, 23), (12, 24),
    (23, 24),
    (23, 25), (25, 27),
    (24, 26), (26, 28)
]

def main():
    api_url = os.getenv("MOVEXA_API_URL", "http://127.0.0.1:8000/api/ai/results")
    ws_url = os.getenv("MOVEXA_WS_URL", "ws://127.0.0.1:8000/ws/ai/live")

    ws = websocket.WebSocket()

    try:
        ws.connect(ws_url)
        print("Connected to Movexa WebSocket:", ws_url)
    except Exception as e:
        print("WebSocket connection failed:", e)
        ws = None

    # Initialize webcam
    cap = cv2.VideoCapture(0)

    # Initialize AI components
    detector = PoseDetector()
    squat_analyzer = SquatAnalyzer()
    left_angle_smoother = AngleSmoother(window_size=5)
    right_angle_smoother = AngleSmoother(window_size=5)
    trunk_angle_smoother = AngleSmoother(window_size=5)
    confidence_checker = ConfidenceChecker(
        visibility_threshold=0.5
    )
    compensation_detector = CompensationDetector()
    trunk_angle_calculator = TrunkAngleCalculator()

    form_feedback = FormFeedback()
    feedback_text = "Waiting for movement..."
    compensation_issues = []
    session_id = str(uuid.uuid4())

    session_tracker = SessionTracker()
    session_tracker.start_session()
    result_formatter = ResultFormatter()

    # Initialize variables
    squat_state = "STANDING"
    squat_count = 0
    status_text = "Waiting for pose..."
    smoothed_left_angle = None
    smoothed_right_angle = None
    smoothed_trunk_angle = None
    selected_knee_angle = None
    last_printed_count = 0

    start_time = time.monotonic()
    last_timestamp_ms = -1

    while cap.isOpened():

        success, frame = cap.read()

        if not success:
            print("Unable to access webcam")
            break

        # Mirror camera
        frame = cv2.flip(frame, 1)

        # Strictly increasing MediaPipe timestamp
        timestamp_ms = int((time.monotonic() - start_time) * 1000)
        if timestamp_ms <= last_timestamp_ms:
            timestamp_ms = last_timestamp_ms + 1
        last_timestamp_ms = timestamp_ms

        # Detect pose
        result = detector.detect_pose(frame, timestamp_ms)

        if result.pose_landmarks:

            landmarks = result.pose_landmarks[0]

            left_indices = [23, 25, 27]
            right_indices = [24, 26, 28]

            left_confident = confidence_checker.check_landmarks(
                landmarks,
                left_indices
            )
            right_confident = confidence_checker.check_landmarks(
                landmarks,
                right_indices
            )

            left_visibility = (
                sum(landmarks[i].visibility for i in left_indices) / 3
                if left_confident
                else -1.0
            )
            right_visibility = (
                sum(landmarks[i].visibility for i in right_indices) / 3
                if right_confident
                else -1.0
            )

            # Prefer a fully visible leg over one with an occluded joint
            if left_confident or right_confident:
                if left_visibility >= right_visibility:
                    selected_leg = "LEFT"
                else:
                    selected_leg = "RIGHT"
                is_confident = True
            else:
                selected_leg = None
                is_confident = False

            height, width, _ = frame.shape
            float_points = []
            draw_points = []

            # Keep float coordinates for accurate angles and int coordinates for drawing
            for landmark in landmarks:

                fx = landmark.x * width
                fy = landmark.y * height
                float_points.append((fx, fy))

                px = int(fx)
                py = int(fy)
                draw_points.append((px, py))

                cv2.circle(
                    frame,
                    (px, py),
                    5,
                    (0, 255, 0),
                    -1
                )

            # Draw skeleton
            for connection in POSE_CONNECTIONS:

                start_point = draw_points[connection[0]]
                end_point = draw_points[connection[1]]

                cv2.line(
                    frame,
                    start_point,
                    end_point,
                    (255, 0, 0),
                    2
                )

            # Calculate knee angles only for confident legs
            raw_left_knee_angle = (
                calculate_angle(
                    float_points[23],
                    float_points[25],
                    float_points[27]
                )
                if left_confident
                else None
            )
            raw_right_knee_angle = (
                calculate_angle(
                    float_points[24],
                    float_points[26],
                    float_points[28]
                )
                if right_confident
                else None
            )

            # Smooth each side independently (resets on None dropout)
            smoothed_left_angle = left_angle_smoother.smooth(
                raw_left_knee_angle
            )
            smoothed_right_angle = right_angle_smoother.smooth(
                raw_right_knee_angle
            )

            # Select knee angle from the chosen confident leg
            if selected_leg == "LEFT":
                selected_knee_angle = smoothed_left_angle
            elif selected_leg == "RIGHT":
                selected_knee_angle = smoothed_right_angle
            else:
                selected_knee_angle = None

            # Calculate trunk angle using the selected side (fallback to other visible side)
            left_trunk_confident = confidence_checker.check_landmarks(
                landmarks,
                [11, 23]
            )
            right_trunk_confident = confidence_checker.check_landmarks(
                landmarks,
                [12, 24]
            )

            if selected_leg == "RIGHT" and right_trunk_confident:
                raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                    float_points[12],
                    float_points[24]
                )
            elif left_trunk_confident:
                raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                    float_points[11],
                    float_points[23]
                )
            elif right_trunk_confident:
                raw_trunk_angle = trunk_angle_calculator.calculate_trunk_angle(
                    float_points[12],
                    float_points[24]
                )
            else:
                raw_trunk_angle = None

            smoothed_trunk_angle = trunk_angle_smoother.smooth(
                raw_trunk_angle
            )

            # Confidence-based squat analysis
            if is_confident and selected_knee_angle is not None:

                # Analyze squat
                squat_state, squat_count = squat_analyzer.analyze(
                    selected_knee_angle
                )
                session_tracker.update_reps(squat_count)

                # Update squat phase
                status_text = f"Squat Phase: {squat_state}"

                # Generate normal squat feedback
                feedback_text = form_feedback.get_feedback(
                    selected_knee_angle,
                    squat_state
                )

                # Detect compensation using smoothed, visibility-checked angles
                compensation_issues = compensation_detector.detect_all(
                    smoothed_left_angle,
                    smoothed_right_angle,
                    smoothed_trunk_angle
                )

                # Add compensation warnings to feedback
                if compensation_issues:
                    feedback_text += " | " + " | ".join(compensation_issues)

                # Generate structured JSON result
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
                    compensation_issues=compensation_issues
                )

                # Print JSON only when squat count changes
                if squat_count != last_printed_count:
                    print("\n========== MOVEXA JSON RESULT ==========")
                    print(json.dumps(json_result, indent=4))
                    print("========================================")
                    last_printed_count = squat_count

            else:

                status_text = "Unable to Assess"
                feedback_text = "Unable to Assess"
                compensation_issues = []

            # Display squat phase
            cv2.putText(
                frame,
                status_text,
                (30, 170),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.8,
                (0, 255, 0) if is_confident else (0, 0, 255),
                2
            )

            # Display repetition count
            cv2.putText(
                frame,
                f"Squat Count: {squat_count}",
                (30, 215),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.8,
                (0, 255, 255),
                2
            )

            # Display form feedback
            cv2.putText(
                frame,
                f"Feedback: {feedback_text}",
                (30, 260),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (255, 255, 0),
                2
            )

            # Display left knee angle when confident
            if smoothed_left_angle is not None:

                cv2.putText(
                    frame,
                    f"Left Knee: {int(round(smoothed_left_angle))}",
                    (30, 50),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.8,
                    (0, 255, 255),
                    2
                )

            # Display right knee angle when confident
            if smoothed_right_angle is not None:

                cv2.putText(
                    frame,
                    f"Right Knee: {int(round(smoothed_right_angle))}",
                    (30, 90),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.8,
                    (0, 255, 255),
                    2
                )

            # Display trunk angle when confident
            if smoothed_trunk_angle is not None:

                cv2.putText(
                    frame,
                    f"Trunk Lean: {int(round(smoothed_trunk_angle))}",
                    (30, 130),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.8,
                    (0, 255, 255),
                    2
                )

        else:

            left_angle_smoother.reset()
            right_angle_smoother.reset()
            trunk_angle_smoother.reset()
            smoothed_left_angle = None
            smoothed_right_angle = None
            smoothed_trunk_angle = None
            selected_knee_angle = None
            compensation_issues = []
            feedback_text = "No pose detected"
            status_text = "No Pose Detected"

            cv2.putText(
                frame,
                status_text,
                (30, 50),
                cv2.FONT_HERSHEY_SIMPLEX,
                1,
                (0, 0, 255),
                2
            )

        # Show webcam
        cv2.imshow(
            "Movexa - AI Movement Analysis",
            frame
        )

        # Press Q to exit
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    # Stop session timer
    session_tracker.end_session()

    # Generate session summary
    summary = session_tracker.get_summary()

    # Generate final session JSON after stopping timer
    final_json_result = result_formatter.format_result(
        session_id=session_id,
        exercise="Squat",
        squat_count=squat_count,
        squat_state=squat_state,
        knee_angle=selected_knee_angle,
        feedback=feedback_text,
        session_summary=summary,
        completed_reps=squat_analyzer.get_completed_reps(),
        compensation_issues=compensation_issues
    )

    # Send final session result to FastAPI REST endpoint
    try:
        response = requests.post(
            api_url,
            json=final_json_result,
            timeout=10
        )

        if response.status_code == 200:
            print("Final session result sent to FastAPI successfully!")
            print("Backend response (JSON):")
            print(json.dumps(response.json(), indent=4))
        else:
            print("FastAPI error:", response.status_code)
            print(response.text)

    except requests.exceptions.RequestException as e:
        print("Could not send final session result:", e)

    # Send final AI result over WebSocket and close cleanly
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

    # Release resources
    cap.release()
    detector.close()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
