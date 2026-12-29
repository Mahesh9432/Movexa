import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Bug,
  CheckCircle2,
  Eye,
  EyeOff,
  FlipHorizontal2,
  RefreshCw,
  RotateCcw,
  Save,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";

import {
  BODY_CONNECTIONS,
  EXERCISE_ORDER,
  POSE_MODEL_VARIANTS,
  createFrameAnalyzer,
  createVoiceCoach,
  matchExerciseKey,
} from "../../utils/poseAnalysis";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";

const OVERLAY_MODES = ["FULL", "POINTS", "OFF"];
const VIEW_MODES = ["AUTO", "SIDE", "FRONT", "3D"];

function getCameraErrorMessage(err) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser address bar, then retry.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera device was detected. Connect a webcam and try again.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is busy in another app (like Zoom or Teams). Close it and try again.";
  }
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "Camera access requires HTTPS or localhost.";
  }
  return err?.message || "Unable to start camera and pose analysis.";
}

function formatElapsed(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function computeCoverTransform(boxW, boxH, videoW, videoH) {
  const videoAspect = videoW / videoH;
  const boxAspect = boxW / boxH;
  let renderW;
  let renderH;
  let offsetX;
  let offsetY;
  if (boxAspect > videoAspect) {
    renderW = boxW;
    renderH = boxW / videoAspect;
    offsetX = 0;
    offsetY = (boxH - renderH) / 2;
  } else {
    renderH = boxH;
    renderW = boxH * videoAspect;
    offsetX = (boxW - renderW) / 2;
    offsetY = 0;
  }
  return { renderW, renderH, offsetX, offsetY };
}

function drawPill(ctx, x, y, text, color, boxW, boxH) {
  ctx.font = "700 13px system-ui, -apple-system, sans-serif";
  const padX = 8;
  const h = 24;
  const w = ctx.measureText(text).width + padX * 2;
  const px = Math.min(boxW - w - 8, Math.max(8, x));
  const py = Math.min(boxH - h - 8, Math.max(8, y));

  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(px, py, w, h, 8);
  } else {
    ctx.rect(px, py, w, h);
  }
  ctx.fillStyle = "rgba(8, 15, 28, 0.82)";
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = color;
  ctx.stroke();

  ctx.fillStyle = "#F8FAFC";
  ctx.textBaseline = "middle";
  ctx.fillText(text, px + padX, py + h / 2 + 0.5);
}

function drawDarshanSkeleton({
  ctx,
  boxW,
  boxH,
  videoW,
  videoH,
  landmarks,
  frame,
  mirrored,
  overlayMode,
}) {
  ctx.clearRect(0, 0, boxW, boxH);
  if (overlayMode === "OFF" || !landmarks || landmarks.length < 29) return;

  const { renderW, renderH, offsetX, offsetY } = computeCoverTransform(
    boxW,
    boxH,
    videoW,
    videoH
  );
  const toX = (nx) => offsetX + (mirrored ? 1 - nx : nx) * renderW;
  const toY = (ny) => offsetY + ny * renderH;
  const visOk = (i, thresh = 0.5) => (landmarks[i]?.visibility ?? 0) >= thresh;

  const activeSide = frame?.selectedSide;
  const isSquat = !frame?.rehabConfig;
  const [ltP, rtP] = frame?.rehabConfig?.primaryTriplets || [
    [23, 25, 27],
    [24, 26, 28],
  ];
  const activeTriplet =
    activeSide === "LEFT" ? ltP : activeSide === "RIGHT" ? rtP : null;

  // Base body bones
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = "rgba(226, 232, 240, 0.48)";
  for (const [aIdx, bIdx] of BODY_CONNECTIONS) {
    if (!visOk(aIdx, 0.45) || !visOk(bIdx, 0.45)) continue;
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    ctx.beginPath();
    ctx.moveTo(toX(a.x), toY(a.y));
    ctx.lineTo(toX(b.x), toY(b.y));
    ctx.stroke();
  }

  // Highlight active tracked limb segment in teal
  if (activeTriplet) {
    const [i0, i1, i2] = activeTriplet;
    if (landmarks[i0] && landmarks[i1] && landmarks[i2]) {
      ctx.lineWidth = 4.6;
      ctx.strokeStyle = "#14B8A6";
      ctx.beginPath();
      ctx.moveTo(toX(landmarks[i0].x), toY(landmarks[i0].y));
      ctx.lineTo(toX(landmarks[i1].x), toY(landmarks[i1].y));
      ctx.lineTo(toX(landmarks[i2].x), toY(landmarks[i2].y));
      ctx.stroke();
    }
  }

  // Joint points
  for (let i = 11; i < 33; i += 1) {
    if (!visOk(i, 0.45)) continue;
    const pt = landmarks[i];
    const isActiveJoint = activeTriplet?.includes(i);
    ctx.beginPath();
    ctx.arc(toX(pt.x), toY(pt.y), isActiveJoint ? 6.5 : 3.8, 0, Math.PI * 2);
    ctx.fillStyle = isActiveJoint ? "#2DD4BF" : "rgba(255,255,255,0.9)";
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = "rgba(15, 23, 42, 0.72)";
    ctx.stroke();
  }

  if (overlayMode !== "FULL") return;

  // Angle pills at left/right primary joints, hip (squat), and trunk
  const leftVertex = landmarks[ltP[1]];
  const rightVertex = landmarks[rtP[1]];
  if (frame?.leftPrimary !== null && leftVertex && visOk(ltP[1], 0.5)) {
    drawPill(
      ctx,
      toX(leftVertex.x) + 12,
      toY(leftVertex.y) - 12,
      `${Math.round(frame.leftPrimary)}°`,
      activeSide === "LEFT" ? "rgba(45,212,191,0.95)" : "rgba(148,163,184,0.55)",
      boxW,
      boxH
    );
  }
  if (frame?.rightPrimary !== null && rightVertex && visOk(rtP[1], 0.5)) {
    drawPill(
      ctx,
      toX(rightVertex.x) - 52,
      toY(rightVertex.y) - 12,
      `${Math.round(frame.rightPrimary)}°`,
      activeSide === "RIGHT" ? "rgba(45,212,191,0.95)" : "rgba(148,163,184,0.55)",
      boxW,
      boxH
    );
  }
  if (isSquat && frame?.activeSecondary !== null) {
    const hipIdx = activeSide === "RIGHT" ? 24 : 23;
    const hp = landmarks[hipIdx];
    if (hp && visOk(hipIdx, 0.5)) {
      drawPill(
        ctx,
        toX(hp.x) + 12,
        toY(hp.y) - 24,
        `Hip ${Math.round(frame.activeSecondary)}°`,
        "rgba(56,189,248,0.8)",
        boxW,
        boxH
      );
    }
  }
  if (frame?.trunkAngle !== null) {
    const shL = landmarks[11];
    const shR = landmarks[12];
    const hpL = landmarks[23];
    const hpR = landmarks[24];
    if (shL && shR && hpL && hpR) {
      const mx = (shL.x + shR.x + hpL.x + hpR.x) / 4;
      const my = (shL.y + shR.y + hpL.y + hpR.y) / 4;
      drawPill(
        ctx,
        toX(mx) - 34,
        toY(my) - 12,
        `Back ${Math.round(frame.trunkAngle)}°`,
        frame.trunkAngle > 45 ? "rgba(251,113,133,0.95)" : "rgba(148,163,184,0.55)",
        boxW,
        boxH
      );
    }
  }
}

function AngleSparkline({ values }) {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (valid.length < 2) {
    return (
      <div className="h-10 flex items-center justify-center text-[10px] text-slate-400/80 border border-white/10 rounded-lg bg-slate-950/40">
        Waiting for motion…
      </div>
    );
  }
  const w = 180;
  const h = 40;
  const min = Math.min(...valid, 0);
  const max = Math.max(...valid, min + 10);
  const range = Math.max(10, max - min);
  const points = values
    .map((v, idx) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return null;
      const x = (idx / Math.max(1, values.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-10 rounded-lg bg-slate-950/45 border border-white/10"
      aria-label="Live angle trend"
    >
      <polyline
        fill="none"
        stroke="#2DD4BF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export default function CameraCoach({
  exercise,
  exerciseName,
  targetSets = 3,
  targetReps = 10,
  existingRepCount = 0,
  unsavedCount = 0,
  savingReps = false,
  submitting = false,
  onRepRecorded,
  onAllSetsComplete,
  onSaveReps,
  onFinishSession,
  onExit,
}) {
  const initialExerciseKey = useMemo(
    () => matchExerciseKey(exercise?.name || exerciseName, exercise?.target_joint),
    [exercise?.name, exercise?.target_joint, exerciseName]
  );

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const rafRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const lastUiUpdateRef = useRef(0);
  const fpsWindowRef = useRef([]);
  const angleHistoryRef = useRef([]);
  const sessionStartRef = useRef(0);
  const completedNotifiedRef = useRef(false);

  const analyzerRef = useRef(null);
  const voiceRef = useRef(null);

  const [modelVariant, setModelVariant] = useState("lite");
  const [overlayMode, setOverlayMode] = useState("FULL");
  const [viewMode, setViewMode] = useState("AUTO");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [mirrored, setMirrored] = useState(true);
  const [showDebug, setShowDebug] = useState(false);
  const [activeExerciseKey, setActiveExerciseKey] = useState(initialExerciseKey);

  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [errorMessage, setErrorMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const [hud, setHud] = useState({
    poseDetected: false,
    isConfident: false,
    frontCalibrating: false,
    calibrationProgress: 0,
    phase: "STANDING",
    repCount: 0,
    setNumber: 1,
    repsInSet: 0,
    selectedSide: null,
    angleSource: "AUTO",
    leftPrimary: null,
    rightPrimary: null,
    activePrimary: null,
    activeSecondary: null,
    trunkAngle: null,
    leftVisAvg: 0,
    rightVisAvg: 0,
    compensationIssues: [],
    feedbackText: "Starting Darshan AI camera…",
    lastRep: null,
    voiceCaption: null,
    fps: 0,
    elapsed: 0,
    history: [],
    allSetsComplete: false,
  });

  // Keep latest callbacks/settings in refs so the rAF loop never restarts unnecessarily.
  const callbacksRef = useRef({ onRepRecorded, onAllSetsComplete });
  const overlayRef = useRef(overlayMode);
  const mirroredRef = useRef(mirrored);
  useEffect(() => {
    callbacksRef.current = { onRepRecorded, onAllSetsComplete };
    overlayRef.current = overlayMode;
    mirroredRef.current = mirrored;
  }, [onRepRecorded, onAllSetsComplete, overlayMode, mirrored]);

  // Initialize analyzer & voice coach once
  useEffect(() => {
    analyzerRef.current = createFrameAnalyzer({
      exerciseKey: initialExerciseKey,
      viewMode: "AUTO",
      visibilityThreshold: 0.5,
      targetSets,
      targetReps,
      existingRepCount,
    });
    voiceRef.current = createVoiceCoach({ enabled: true });
    sessionStartRef.current = performance.now();

    return () => {
      voiceRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cycleExercise = useCallback(() => {
    const nextIdx = (EXERCISE_ORDER.indexOf(activeExerciseKey) + 1) % EXERCISE_ORDER.length;
    const nextKey = EXERCISE_ORDER[nextIdx];
    setActiveExerciseKey(nextKey);
    angleHistoryRef.current = [];
    completedNotifiedRef.current = false;
    analyzerRef.current?.reset({ newExercise: nextKey, keepBackendCounter: true });
    voiceRef.current?.resetSession();
    voiceRef.current?.speak(nextKey, `ex_${nextKey}`, { force: true, interrupt: true });
  }, [activeExerciseKey]);

  const cycleViewMode = useCallback(() => {
    setViewMode((prev) => {
      const next = VIEW_MODES[(VIEW_MODES.indexOf(prev) + 1) % VIEW_MODES.length];
      analyzerRef.current?.setViewMode(next);
      return next;
    });
  }, []);

  const cycleOverlay = useCallback(() => {
    setOverlayMode((prev) => OVERLAY_MODES[(OVERLAY_MODES.indexOf(prev) + 1) % OVERLAY_MODES.length]);
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      voiceRef.current?.setEnabled(next);
      if (next) {
        voiceRef.current?.speak("Voice on", "voice_toggle", { force: true, interrupt: true });
      }
      return next;
    });
  }, []);

  const handleReset = useCallback(() => {
    angleHistoryRef.current = [];
    completedNotifiedRef.current = false;
    analyzerRef.current?.reset({ newExercise: activeExerciseKey, keepBackendCounter: true });
    voiceRef.current?.resetSession();
  }, [activeExerciseKey]);

  // Keyboard shortcuts matching Darshan's camera.py
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.target?.tagName === "INPUT" || event.target?.tagName === "SELECT") return;
      const k = event.key.toLowerCase();
      if (k === "a") cycleOverlay();
      else if (k === "m") cycleViewMode();
      else if (k === "v") toggleVoice();
      else if (k === "e") cycleExercise();
      else if (k === "d") setShowDebug((v) => !v);
      else if (k === "r") handleReset();
      else if (event.key === "Escape") onExit?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cycleExercise, cycleOverlay, cycleViewMode, handleReset, onExit, toggleVoice]);

  // Load MediaPipe PoseLandmarker + webcam stream and run Darshan's analysis loop
  useEffect(() => {
    let cancelled = false;

    const cleanup = () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch {
          // ignore close errors
        }
        landmarkerRef.current = null;
      }
    };

    const start = async () => {
      setStatus("loading");
      setErrorMessage("");
      lastVideoTimeRef.current = -1;

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Your browser does not support webcam access.");
        }

        const [visionModule, stream] = await Promise.all([
          import("@mediapipe/tasks-vision"),
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: "user",
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          }),
        ]);

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const { FilesetResolver, PoseLandmarker } = visionModule;
        const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        const variantCfg = POSE_MODEL_VARIANTS[modelVariant] || POSE_MODEL_VARIANTS.lite;

        let landmarker;
        try {
          landmarker = await PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: variantCfg.url, delegate: "GPU" },
            runningMode: "VIDEO",
            numPoses: 1,
            minPoseDetectionConfidence: 0.6,
            minPosePresenceConfidence: 0.6,
            minTrackingConfidence: 0.6,
          });
        } catch {
          landmarker = await PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: variantCfg.url, delegate: "CPU" },
            runningMode: "VIDEO",
            numPoses: 1,
            minPoseDetectionConfidence: 0.6,
            minPosePresenceConfidence: 0.6,
            minTrackingConfidence: 0.6,
          });
        }

        if (cancelled) {
          landmarker.close();
          return;
        }

        landmarkerRef.current = landmarker;
        setStatus("ready");

        const loop = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          const lm = landmarkerRef.current;
          const analyzer = analyzerRef.current;

          if (v && c && lm && analyzer && v.readyState >= 2 && v.videoWidth > 0) {
            if (v.currentTime !== lastVideoTimeRef.current) {
              lastVideoTimeRef.current = v.currentTime;
              const nowMs = performance.now();

              const box = c.getBoundingClientRect();
              const dpr = Math.min(window.devicePixelRatio || 1, 2);
              const nextW = Math.max(1, Math.round(box.width * dpr));
              const nextH = Math.max(1, Math.round(box.height * dpr));
              if (c.width !== nextW || c.height !== nextH) {
                c.width = nextW;
                c.height = nextH;
              }

              const result = lm.detectForVideo(v, nowMs);
              const landmarks = result?.landmarks?.[0] || null;
              const worldLandmarks = result?.worldLandmarks?.[0] || null;

              const frame = analyzer.processFrame({
                landmarks,
                worldLandmarks,
                width: v.videoWidth,
                height: v.videoHeight,
                nowMs,
              });

              const ctx = c.getContext("2d");
              if (ctx) {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                drawDarshanSkeleton({
                  ctx,
                  boxW: box.width,
                  boxH: box.height,
                  videoW: v.videoWidth,
                  videoH: v.videoHeight,
                  landmarks,
                  frame,
                  mirrored: mirroredRef.current,
                  overlayMode: overlayRef.current,
                });
              }

              // Track FPS smoothly
              const win = fpsWindowRef.current;
              win.push(nowMs);
              while (win.length > 0 && nowMs - win[0] > 1000) win.shift();

              angleHistoryRef.current.push(frame.activePrimary);
              if (angleHistoryRef.current.length > 60) angleHistoryRef.current.shift();

              voiceRef.current?.update(frame, nowMs);

              if (frame.newRepMetric) {
                callbacksRef.current.onRepRecorded?.(frame.newRepMetric);
              }
              if (frame.allSetsComplete && !completedNotifiedRef.current) {
                completedNotifiedRef.current = true;
                callbacksRef.current.onAllSetsComplete?.();
              }

              if (nowMs - lastUiUpdateRef.current >= 90 || frame.newRepMetric) {
                lastUiUpdateRef.current = nowMs;
                setHud({
                  poseDetected: frame.poseDetected,
                  isConfident: frame.isConfident,
                  frontCalibrating: frame.frontCalibrating,
                  calibrationProgress: frame.calibrationProgress,
                  phase: frame.phase,
                  repCount: frame.repCount,
                  setNumber: frame.setNumber,
                  repsInSet: frame.repsInSet,
                  selectedSide: frame.selectedSide,
                  angleSource: frame.angleSource,
                  leftPrimary: frame.leftPrimary,
                  rightPrimary: frame.rightPrimary,
                  activePrimary: frame.activePrimary,
                  activeSecondary: frame.activeSecondary,
                  trunkAngle: frame.trunkAngle,
                  leftVisAvg: frame.leftVisAvg,
                  rightVisAvg: frame.rightVisAvg,
                  compensationIssues: frame.compensationIssues,
                  feedbackText: frame.feedbackText,
                  lastRep: frame.lastRep,
                  voiceCaption: voiceRef.current?.getCaption(nowMs) || null,
                  fps: win.length,
                  elapsed: (nowMs - sessionStartRef.current) / 1000,
                  history: [...angleHistoryRef.current],
                  allSetsComplete: frame.allSetsComplete,
                });
              }
            }
          }

          rafRef.current = requestAnimationFrame(loop);
        };

        rafRef.current = requestAnimationFrame(loop);
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setErrorMessage(getCameraErrorMessage(err));
        }
      }
    };

    start();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [modelVariant, retryCount]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-white overflow-hidden select-none">
      {/* Full-screen live camera feed */}
      <video
        ref={videoRef}
        playsInline
        muted
        className={`absolute inset-0 h-full w-full object-cover ${
          mirrored ? "-scale-x-100" : ""
        }`}
      />

      {/* Darshan skeleton & angle badge overlay */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full pointer-events-none" />

      {/* Top-left Glass HUD — Reps, Sets, Phase, Angles & Sparkline */}
      <div className="absolute top-4 left-4 z-20 w-[264px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-slate-950/65 backdrop-blur-md p-4 shadow-2xl space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-widest text-teal-300">
              Darshan AI Engine
            </p>
            <button
              type="button"
              onClick={cycleExercise}
              title="Click or press E to cycle 7 exercises"
              className="mt-0.5 text-left text-sm font-extrabold text-white hover:text-teal-200 transition truncate max-w-full"
            >
              {activeExerciseKey}
            </button>
          </div>
          <span className="shrink-0 rounded-full bg-teal-400/20 border border-teal-300/30 px-2 py-0.5 text-[10px] font-bold text-teal-200">
            {hud.angleSource}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
            <p className="text-[10px] uppercase tracking-wider text-slate-300">Reps</p>
            <p className="text-2xl font-extrabold tabular-nums leading-tight mt-0.5">
              {hud.repCount}
              <span className="text-xs font-semibold text-slate-400 ml-1">
                / {targetSets * targetReps}
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
            <p className="text-[10px] uppercase tracking-wider text-slate-300">Set</p>
            <p className="text-2xl font-extrabold tabular-nums leading-tight mt-0.5">
              {hud.setNumber}
              <span className="text-xs font-semibold text-slate-400 ml-1">/ {targetSets}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-teal-200">
            <Activity size={13} />
            {hud.phase}
          </span>
          <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
            {hud.activePrimary !== null ? `${Math.round(hud.activePrimary)}°` : "—"}
            {hud.trunkAngle !== null ? ` • Back ${Math.round(hud.trunkAngle)}°` : ""}
          </span>
        </div>

        <AngleSparkline values={hud.history} />

        {hud.lastRep && (
          <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-1.5 text-[11px] text-emerald-100">
            Last: <strong>{hud.lastRep.squat_depth_category}</strong> • ROM{" "}
            {hud.lastRep.rom_degrees}°
          </div>
        )}

        {showDebug && (
          <div className="rounded-lg bg-slate-900/90 border border-white/10 p-2 text-[10px] font-mono text-slate-300 space-y-0.5">
            <div>
              L vis: {(hud.leftVisAvg * 100).toFixed(0)}% | R vis:{" "}
              {(hud.rightVisAvg * 100).toFixed(0)}%
            </div>
            <div>
              Side: {hud.selectedSide || "none"} | Cal:{" "}
              {Math.round(hud.calibrationProgress * 100)}%
            </div>
            <div>
              Sec: {hud.activeSecondary !== null ? `${Math.round(hud.activeSecondary)}°` : "—"}
            </div>
          </div>
        )}
      </div>

      {/* Top-right Controls */}
      <div className="absolute top-4 right-4 z-20 flex flex-col items-end gap-2 max-w-[calc(100vw-2rem)]">
        <div className="flex flex-wrap justify-end items-center gap-1.5 rounded-2xl border border-white/15 bg-slate-950/65 backdrop-blur-md p-1.5 shadow-2xl">
          <span className="px-2 py-1 text-[11px] font-mono text-slate-300 tabular-nums">
            {hud.fps} FPS • {formatElapsed(hud.elapsed)}
          </span>

          <button
            type="button"
            onClick={cycleViewMode}
            title="Cycle view mode (M)"
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-bold"
          >
            {viewMode}
          </button>

          <button
            type="button"
            onClick={cycleOverlay}
            title="Toggle skeleton/angle overlay (A)"
            className="inline-flex items-center gap-1 rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-bold"
          >
            {overlayMode === "OFF" ? <EyeOff size={13} /> : <Eye size={13} />}
            {overlayMode}
          </button>

          <button
            type="button"
            onClick={toggleVoice}
            title="Toggle voice coach (V)"
            className={`rounded-xl p-1.5 ${
              voiceEnabled ? "bg-teal-500/25 text-teal-200" : "bg-white/10 text-slate-400"
            }`}
            aria-label="Toggle voice coach"
          >
            {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>

          <button
            type="button"
            onClick={() => setMirrored((v) => !v)}
            title="Flip camera mirror"
            className="rounded-xl bg-white/10 hover:bg-white/20 p-1.5"
            aria-label="Mirror camera"
          >
            <FlipHorizontal2 size={14} />
          </button>

          <button
            type="button"
            onClick={() => setShowDebug((v) => !v)}
            title="Toggle debug info (D)"
            className={`rounded-xl p-1.5 ${
              showDebug ? "bg-amber-500/30 text-amber-200" : "bg-white/10 text-slate-300"
            }`}
            aria-label="Debug metrics"
          >
            <Bug size={14} />
          </button>

          <button
            type="button"
            onClick={handleReset}
            title="Reset rep counter (R)"
            className="rounded-xl bg-white/10 hover:bg-white/20 p-1.5"
            aria-label="Reset session counter"
          >
            <RotateCcw size={14} />
          </button>

          <select
            value={modelVariant}
            onChange={(e) => setModelVariant(e.target.value)}
            aria-label="Pose model quality"
            className="rounded-xl bg-white/10 text-white text-[11px] font-semibold px-2 py-1.5 outline-none"
          >
            {Object.values(POSE_MODEL_VARIANTS).map((m) => (
              <option key={m.id} value={m.id} className="text-slate-900">
                {m.shortLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onExit}
            title="Exit camera studio (Esc)"
            className="rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 p-1.5"
            aria-label="Exit Live Camera Studio"
          >
            <X size={15} />
          </button>
        </div>

        {/* Save / Finish quick actions */}
        <div className="flex flex-wrap justify-end gap-1.5">
          {unsavedCount > 0 && (
            <button
              type="button"
              disabled={savingReps || submitting}
              onClick={onSaveReps}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/90 text-slate-900 hover:bg-white px-3 py-1.5 text-xs font-bold shadow-lg disabled:opacity-50"
            >
              <Save size={13} />
              {savingReps ? "Saving…" : `Save Reps (${unsavedCount})`}
            </button>
          )}
          <button
            type="button"
            disabled={submitting || savingReps}
            onClick={() => onFinishSession?.("COMPLETED")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 px-3.5 py-1.5 text-xs font-bold shadow-lg disabled:opacity-50"
          >
            <CheckCircle2 size={14} />
            {unsavedCount > 0 ? "Save & Complete" : "Complete"}
          </button>
          <button
            type="button"
            disabled={submitting || savingReps}
            onClick={() => onFinishSession?.("INCOMPLETE")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/75 border border-amber-300/40 text-amber-200 hover:bg-slate-900 px-3 py-1.5 text-xs font-semibold shadow-lg disabled:opacity-50"
          >
            <XCircle size={13} />
            End Early
          </button>
        </div>
      </div>

      {/* Bottom Live Feedback & Compensation Chips */}
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[92vw]">
        {hud.frontCalibrating && (
          <div className="w-64 rounded-full bg-slate-950/75 border border-teal-300/35 px-4 py-1.5 text-center text-[11px] font-bold text-teal-200">
            Calibrating upright baseline… {Math.round(hud.calibrationProgress * 100)}%
          </div>
        )}

        {hud.compensationIssues.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5">
            {hud.compensationIssues.map((issue) => (
              <span
                key={issue}
                className="rounded-full bg-rose-500/85 text-white px-3 py-1 text-[11px] font-bold shadow-lg"
              >
                {issue}
              </span>
            ))}
          </div>
        )}

        <div className="rounded-2xl border border-white/15 bg-slate-950/70 backdrop-blur-md px-5 py-2.5 text-center shadow-2xl">
          <p className="text-sm font-bold text-white">{hud.feedbackText}</p>
          {hud.voiceCaption && (
            <p className="text-[11px] text-teal-200/90 mt-0.5">{hud.voiceCaption}</p>
          )}
          <p className="text-[10px] text-slate-400 mt-1 hidden sm:block">
            Keys: E switch exercise • M view mode • A overlay • V voice • D debug • R reset • Esc exit • Privacy: no video recorded
          </p>
        </div>
      </div>

      {/* Loading overlay */}
      {status === "loading" && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm">
          <div className="text-center space-y-3 px-6">
            <RefreshCw className="mx-auto animate-spin text-teal-300" size={30} />
            <p className="text-sm font-bold">Loading Darshan AI Pose Engine…</p>
            <p className="text-xs text-slate-400">
              Model runs privately in your browser — camera video is never uploaded or saved.
            </p>
          </div>
        </div>
      )}

      {/* Error overlay */}
      {status === "error" && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/92 p-6">
          <div className="max-w-md w-full rounded-2xl border border-rose-400/30 bg-slate-900 p-6 text-center space-y-4">
            <AlertCircle className="mx-auto text-rose-400" size={32} />
            <h2 className="text-base font-bold">Camera Could Not Start</h2>
            <p className="text-xs text-slate-300 leading-5">{errorMessage}</p>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={() => setRetryCount((n) => n + 1)}
                className="rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 px-4 py-2 text-xs font-bold"
              >
                Retry Camera
              </button>
              <button
                type="button"
                onClick={onExit}
                className="rounded-xl border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                Back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}