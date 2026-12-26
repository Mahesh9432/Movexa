import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  SkipForward,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";

import {
  BODY_CONNECTIONS,
  POSE_MODEL_VARIANTS,
  createLandmarkSmoother,
  createRepTracker,
  detectCompensation,
  pickBestSide,
  resolveJointConfig,
} from "../../utils/poseAnalysis";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";

const POINT_MODES = [
  { id: "full", label: "Full" },
  { id: "joint", label: "Joint" },
  { id: "off", label: "Off" },
];

const ANGLE_MODES = [
  { id: "auto", label: "Auto (Hybrid)" },
  { id: "3d", label: "3D World" },
  { id: "2d", label: "2D Corrected" },
];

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

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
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

function drawPoseOverlay({
  ctx,
  boxW,
  boxH,
  videoW,
  videoH,
  landmarks,
  tracked,
  mirrored,
  pointsMode,
  displayAngle,
}) {
  ctx.clearRect(0, 0, boxW, boxH);
  if (pointsMode === "off" || !landmarks || landmarks.length < 33) return;

  const { renderW, renderH, offsetX, offsetY } = computeCoverTransform(
    boxW,
    boxH,
    videoW,
    videoH
  );

  const toX = (normX) => offsetX + (mirrored ? 1 - normX : normX) * renderW;
  const toY = (normY) => offsetY + normY * renderH;

  if (pointsMode === "full") {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";

    for (const [startIdx, endIdx] of BODY_CONNECTIONS) {
      const a = landmarks[startIdx];
      const b = landmarks[endIdx];
      if (!a || !b || (a.visibility ?? 0) < 0.45 || (b.visibility ?? 0) < 0.45) {
        continue;
      }

      ctx.beginPath();
      ctx.moveTo(toX(a.x), toY(a.y));
      ctx.lineTo(toX(b.x), toY(b.y));
      ctx.stroke();
    }

    // Body joint dots (shoulders down to toes)
    for (let i = 11; i < 33; i += 1) {
      const pt = landmarks[i];
      if (!pt || (pt.visibility ?? 0) < 0.45) continue;

      ctx.beginPath();
      ctx.arc(toX(pt.x), toY(pt.y), 4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
      ctx.stroke();
    }

    // Subtle head reference dots (nose + ears)
    for (const headIdx of [0, 7, 8]) {
      const pt = landmarks[headIdx];
      if (!pt || (pt.visibility ?? 0) < 0.5) continue;
      ctx.beginPath();
      ctx.arc(toX(pt.x), toY(pt.y), 2.8, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(226, 232, 240, 0.65)";
      ctx.fill();
    }
  }

  // Highlight active tracked joint triplet, arc sector, and angle badge
  if (tracked?.indices) {
    const [i0, i1, i2] = tracked.indices;
    const p0 = landmarks[i0];
    const p1 = landmarks[i1];
    const p2 = landmarks[i2];

    if (p0 && p1 && p2) {
      const x0 = toX(p0.x);
      const y0 = toY(p0.y);
      const x1 = toX(p1.x);
      const y1 = toY(p1.y);
      const x2 = toX(p2.x);
      const y2 = toY(p2.y);

      // Draw translucent angle wedge at vertex p1
      const a0 = Math.atan2(y0 - y1, x0 - x1);
      const a2 = Math.atan2(y2 - y1, x2 - x1);
      let diff = a2 - a0;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const arcRadius = Math.max(
        22,
        Math.min(48, Math.hypot(x0 - x1, y0 - y1) * 0.28, Math.hypot(x2 - x1, y2 - y1) * 0.28)
      );

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.arc(x1, y1, arcRadius, a0, a0 + diff, diff < 0);
      ctx.closePath();
      ctx.fillStyle = "rgba(20, 184, 166, 0.24)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x1, y1, arcRadius, a0, a0 + diff, diff < 0);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "rgba(94, 234, 212, 0.9)";
      ctx.stroke();

      // Active limb segments
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#14B8A6";
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Joint markers
      for (const [idx, pt] of [
        [0, p0],
        [1, p1],
        [2, p2],
      ]) {
        ctx.beginPath();
        ctx.arc(toX(pt.x), toY(pt.y), idx === 1 ? 8 : 6.5, 0, Math.PI * 2);
        ctx.fillStyle = idx === 1 ? "#14B8A6" : "#0F766E";
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = "#F0FDFA";
        ctx.stroke();
      }

      const angleVal = displayAngle ?? tracked.angle;
      const label = `${Math.round(angleVal)}°`;
      ctx.font = "700 15px system-ui, -apple-system, sans-serif";
      const metrics = ctx.measureText(label);
      const pillW = metrics.width + 18;
      const pillH = 28;
      const pillX = Math.min(boxW - pillW - 10, Math.max(10, x1 + 14));
      const pillY = Math.min(boxH - pillH - 10, Math.max(10, y1 - 34));

      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 9);
      ctx.fillStyle = "rgba(2, 6, 23, 0.82)";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "rgba(94, 234, 212, 0.55)";
      ctx.stroke();

      ctx.fillStyle = "#5EEAD4";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pillX + 9, pillY + pillH / 2 + 0.5);
    }
  }
}

export default function CameraCoach({
  sessionId,
  exercise,
  exerciseName,
  targetSets = 3,
  targetReps = 10,
  existingRepCount = 0,
  unsavedCount = 0,
  savingReps = false,
  submitting = false,
  restSeconds = 15,
  onRepRecorded,
  onAllSetsComplete,
  onSaveReps,
  onFinishSession,
  onExit,
}) {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const modelLoadSeqRef = useRef(0);
  const rafRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const lastTimestampRef = useRef(0);
  const allSetsNotifiedRef = useRef(false);
  const mountedRef = useRef(true);
  const toastSeqRef = useRef(0);
  const lastTrackerEventIdRef = useRef(0);
  const fpsWindowRef = useRef({ frames: 0, sinceMs: 0 });
  const lastModeUsedRef = useRef(null);

  const preferredSideRef = useRef("auto");
  const angleModeRef = useRef("auto");
  const pointsModeRef = useRef("full");
  const modelVariantRef = useRef("full");
  const pausedRef = useRef(false);
  const mirroredRef = useRef(true);
  const onRepRecordedRef = useRef(onRepRecorded);
  const onAllSetsCompleteRef = useRef(onAllSetsComplete);

  const jointConfig = useMemo(
    () => resolveJointConfig(exercise),
    [exercise]
  );

  const imageSmootherRef = useRef(null);
  const worldSmootherRef = useRef(null);
  const getSmoothers = useCallback(() => {
    if (imageSmootherRef.current === null) {
      imageSmootherRef.current = createLandmarkSmoother({
        minCutoff: 1.15,
        beta: 1.6,
        zMinCutoff: 0.7,
        zBeta: 1.0,
      });
    }
    if (worldSmootherRef.current === null) {
      worldSmootherRef.current = createLandmarkSmoother({
        minCutoff: 1.05,
        beta: 1.5,
        zMinCutoff: 0.55,
        zBeta: 0.9,
      });
    }
    return {
      imageSmoother: imageSmootherRef.current,
      worldSmoother: worldSmootherRef.current,
    };
  }, []);

  const initialRepCountRef = useRef(existingRepCount);
  const trackerRef = useRef(null);
  const getTracker = useCallback(() => {
    if (trackerRef.current === null) {
      trackerRef.current = createRepTracker({
        targetSets,
        targetReps,
        jointConfig,
        restSeconds,
        existingRepCount: initialRepCountRef.current,
      });
    }
    return trackerRef.current;
  }, [targetSets, targetReps, jointConfig, restSeconds]);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [modelVariant, setModelVariant] = useState("full");
  const [modelStatus, setModelStatus] = useState("idle"); // idle | loading | ready | error
  const [modelError, setModelError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [paused, setPaused] = useState(false);
  const [mirrored, setMirrored] = useState(true);
  const [pointsMode, setPointsMode] = useState("full"); // full | joint | off
  const [angleMode, setAngleMode] = useState("auto"); // auto | 3d | 2d
  const [preferredSide, setPreferredSide] = useState("auto");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trackedSideLabel, setTrackedSideLabel] = useState("");
  const [lowVisibility, setLowVisibility] = useState(false);
  const [fps, setFps] = useState(0);
  const [toasts, setToasts] = useState([]);

  const [snapshot, setSnapshot] = useState(() =>
    createRepTracker({
      targetSets,
      targetReps,
      jointConfig,
      restSeconds,
      existingRepCount,
    }).getSnapshot()
  );

  const pushToast = useCallback((type, title, message) => {
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToasts((prev) => [{ id, type, title, message }, ...prev].slice(0, 3));
    setTimeout(() => {
      if (!mountedRef.current) return;
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  useEffect(() => {
    preferredSideRef.current = preferredSide;
  }, [preferredSide]);

  useEffect(() => {
    angleModeRef.current = angleMode;
  }, [angleMode]);

  useEffect(() => {
    modelVariantRef.current = modelVariant;
  }, [modelVariant]);

  useEffect(() => {
    pointsModeRef.current = pointsMode;
    if (pointsMode === "off" && canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      }
    }
  }, [pointsMode]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    mirroredRef.current = mirrored;
  }, [mirrored]);

  useEffect(() => {
    onRepRecordedRef.current = onRepRecorded;
    onAllSetsCompleteRef.current = onAllSetsComplete;
  }, [onRepRecorded, onAllSetsComplete]);

  // Lock page scrolling while full-screen studio is open.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Keyboard shortcuts: Esc closes settings popover first, then exits studio cleanly.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        if (settingsOpen) {
          setSettingsOpen(false);
        } else {
          onExit?.();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [settingsOpen, onExit]);

  const stopEverything = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      }
    }

    setCameraActive(false);
    setFps(0);
  }, []);

  const loadLandmarker = useCallback(async (variantId = "full", forceReload = false) => {
    const variant = POSE_MODEL_VARIANTS[variantId] || POSE_MODEL_VARIANTS.full;

    if (!forceReload && landmarkerRef.current) {
      return landmarkerRef.current;
    }

    const loadSeq = modelLoadSeqRef.current + 1;
    modelLoadSeqRef.current = loadSeq;
    setModelStatus("loading");
    setModelError("");

    try {
      const { FilesetResolver, PoseLandmarker } = await import(
        "@mediapipe/tasks-vision"
      );
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

      const createWithDelegate = (delegate) =>
        PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: variant.url,
            delegate,
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.55,
          minPosePresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });

      let instance;
      try {
        instance = await createWithDelegate("GPU");
      } catch {
        // Fallback to CPU delegate on devices where WebGL/GPU initialization fails.
        instance = await createWithDelegate("CPU");
      }

      if (!mountedRef.current || modelLoadSeqRef.current !== loadSeq) {
        instance.close?.();
        return null;
      }

      if (landmarkerRef.current) {
        landmarkerRef.current.close?.();
      }
      landmarkerRef.current = instance;
      const { imageSmoother, worldSmoother } = getSmoothers();
      imageSmoother.reset();
      worldSmoother.reset();
      setModelStatus("ready");
      return instance;
    } catch (err) {
      if (mountedRef.current && modelLoadSeqRef.current === loadSeq) {
        setModelStatus("error");
        setModelError(
          err?.message || "Failed to load the pose estimation model."
        );
      }
      throw err;
    }
  }, [getSmoothers]);

  const handleModelChange = async (nextVariant) => {
    if (nextVariant === modelVariant && modelStatus === "ready") return;
    setModelVariant(nextVariant);
    modelVariantRef.current = nextVariant;
    const meta = POSE_MODEL_VARIANTS[nextVariant];
    pushToast("info", `Switching to ${meta.label}`, `Downloading ${meta.sizeLabel} model...`);
    try {
      await loadLandmarker(nextVariant, true);
      if (mountedRef.current) {
        pushToast("ready", `${meta.label} Ready`, meta.description);
      }
    } catch {
      if (mountedRef.current) {
        pushToast("warning", "Model load failed", "Check your internet connection and retry.");
      }
    }
  };

  const runLoop = useCallback(() => {
    fpsWindowRef.current = { frames: 0, sinceMs: performance.now() };

    const loop = () => {
      if (!mountedRef.current || !streamRef.current) return;

      const video = videoRef.current;
      const canvas = canvasRef.current;
      const container = containerRef.current;
      const landmarker = landmarkerRef.current;

      if (
        video &&
        canvas &&
        container &&
        landmarker &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        const boxW = Math.max(1, container.clientWidth);
        const boxH = Math.max(1, container.clientHeight);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(boxW * dpr);
        const targetH = Math.round(boxH * dpr);

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        if (video.currentTime !== lastVideoTimeRef.current) {
          lastVideoTimeRef.current = video.currentTime;
          const nowMs = Date.now();
          const perfNow = performance.now();
          const frameTs = Math.max(
            lastTimestampRef.current + 1,
            Math.round(perfNow)
          );
          lastTimestampRef.current = frameTs;

          // Update live FPS counter roughly every 600ms
          fpsWindowRef.current.frames += 1;
          const elapsed = perfNow - fpsWindowRef.current.sinceMs;
          if (elapsed >= 600) {
            setFps(Math.round((fpsWindowRef.current.frames * 1000) / elapsed));
            fpsWindowRef.current = { frames: 0, sinceMs: perfNow };
          }

          let rawImageLandmarks;
          let rawWorldLandmarks;
          try {
            const result = landmarker.detectForVideo(video, frameTs);
            rawImageLandmarks = result?.landmarks?.[0] || null;
            rawWorldLandmarks = result?.worldLandmarks?.[0] || null;
          } catch {
            // Skip occasional transient frame errors without crashing the loop.
            rawImageLandmarks = null;
            rawWorldLandmarks = null;
          }

          const { imageSmoother, worldSmoother } = getSmoothers();
          let landmarks = null;
          let worldLandmarks = null;

          if (rawImageLandmarks) {
            landmarks = imageSmoother.smooth(rawImageLandmarks, perfNow);
            worldLandmarks = rawWorldLandmarks
              ? worldSmoother.smooth(rawWorldLandmarks, perfNow)
              : null;
          } else {
            imageSmoother.reset();
            worldSmoother.reset();
          }

          const aspectRatio = video.videoWidth / video.videoHeight;
          const tracked = landmarks
            ? pickBestSide(landmarks, jointConfig, {
                preferredSide: preferredSideRef.current,
                minVisibility: 0.5,
                minPresence: 0.5,
                aspectRatio,
                worldLandmarks,
                angleMode: angleModeRef.current,
                previousMode: lastModeUsedRef.current,
              })
            : null;

          let nextSnapshot = null;
          if (!pausedRef.current) {
            const tracker = getTracker();
            if (tracked) {
              lastModeUsedRef.current = tracked.modeUsed;
              setLowVisibility(false);
              setTrackedSideLabel(
                `${tracked.side === "left" ? "Left" : "Right"} ${jointConfig.label}`
              );
              const compensation = detectCompensation(landmarks, jointConfig.key, {
                aspectRatio,
                worldLandmarks,
                cameraView: tracked.cameraView,
              });
              const { repCompleted, snapshot: updated } = tracker.update({
                angle: tracked.angle,
                angle2D: tracked.angle2D,
                angle3D: tracked.angle3D,
                modeUsed: tracked.modeUsed,
                divergenceDeg: tracked.divergenceDeg,
                cameraView: tracked.cameraView,
                torsoRelative: tracked.torsoRelative,
                aspectRatio,
                confidence: tracked.confidence,
                side: tracked.side,
                compensation,
                nowMs,
              });

              nextSnapshot = updated;
              setSnapshot(updated);

              if (
                updated.lastEvent &&
                updated.lastEvent.id !== lastTrackerEventIdRef.current
              ) {
                lastTrackerEventIdRef.current = updated.lastEvent.id;
                pushToast(
                  updated.lastEvent.type,
                  updated.lastEvent.title,
                  updated.lastEvent.message
                );
              }

              if (repCompleted) {
                onRepRecordedRef.current?.(repCompleted, updated.recordedReps);
              }

              if (
                updated.sessionMode === "completed" &&
                !allSetsNotifiedRef.current
              ) {
                allSetsNotifiedRef.current = true;
                onAllSetsCompleteRef.current?.(updated.recordedReps);
              }
            } else {
              setLowVisibility(true);
              const ticked = tracker.tick(nowMs);
              nextSnapshot = ticked;
              setSnapshot(ticked);
            }
          }

          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.save();
            ctx.scale(dpr, dpr);
            drawPoseOverlay({
              ctx,
              boxW,
              boxH,
              videoW: video.videoWidth,
              videoH: video.videoHeight,
              landmarks,
              tracked,
              mirrored: mirroredRef.current,
              pointsMode: pointsModeRef.current,
              displayAngle: nextSnapshot?.smoothedAngle ?? tracked?.angle,
            });
            ctx.restore();
          }
        }
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
  }, [getSmoothers, getTracker, jointConfig, pushToast]);

  const startCameraAndAI = useCallback(async () => {
    setCameraError("");
    setStarting(true);

    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error(
          "Your browser does not support webcam access here. Use Chrome, Edge, or Firefox on localhost or HTTPS."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setCameraActive(true);
      await loadLandmarker(modelVariantRef.current, false);

      if (mountedRef.current && streamRef.current) {
        lastVideoTimeRef.current = -1;
        runLoop();
      }
    } catch (err) {
      if (mountedRef.current) {
        setCameraError(getCameraErrorMessage(err));
        stopEverything();
      }
    } finally {
      if (mountedRef.current) {
        setStarting(false);
      }
    }
  }, [loadLandmarker, runLoop, stopEverything]);

  // Auto-start camera and AI pose tracker once when full-screen studio mounts.
  useEffect(() => {
    mountedRef.current = true;
    const timer = setTimeout(() => {
      if (mountedRef.current) {
        startCameraAndAI();
      }
    }, 0);

    return () => {
      mountedRef.current = false;
      clearTimeout(timer);
      stopEverything();
      if (landmarkerRef.current) {
        landmarkerRef.current.close?.();
        landmarkerRef.current = null;
      }
    };
  }, [sessionId, startCameraAndAI, stopEverything]);

  // Keep rest countdown ticking even when the person steps out of frame.
  useEffect(() => {
    if (snapshot.sessionMode !== "resting") return undefined;

    const interval = setInterval(() => {
      const ticked = getTracker().tick(Date.now());
      setSnapshot(ticked);
      if (
        ticked.lastEvent &&
        ticked.lastEvent.id !== lastTrackerEventIdRef.current
      ) {
        lastTrackerEventIdRef.current = ticked.lastEvent.id;
        pushToast(
          ticked.lastEvent.type,
          ticked.lastEvent.title,
          ticked.lastEvent.message
        );
      }
    }, 400);

    return () => clearInterval(interval);
  }, [getTracker, pushToast, snapshot.sessionMode]);

  const handleSkipRest = () => {
    const tracker = getTracker();
    tracker.skipRest(Date.now());
    const nextSnap = tracker.getSnapshot();
    setSnapshot(nextSnap);
    if (
      nextSnap.lastEvent &&
      nextSnap.lastEvent.id !== lastTrackerEventIdRef.current
    ) {
      lastTrackerEventIdRef.current = nextSnap.lastEvent.id;
      pushToast(
        nextSnap.lastEvent.type,
        nextSnap.lastEvent.title,
        nextSnap.lastEvent.message
      );
    }
  };

  const handleCalibrate = () => {
    const tracker = getTracker();
    const result = tracker.calibrateStart(snapshot.smoothedAngle, Date.now());
    const nextSnap = tracker.getSnapshot();
    setSnapshot(nextSnap);
    if (result.ok) {
      lastTrackerEventIdRef.current = nextSnap.lastEvent?.id ?? lastTrackerEventIdRef.current;
      pushToast("calibrated", "Start Calibrated", result.message);
    } else {
      pushToast("warning", "Cannot Calibrate", result.message);
    }
  };

  const handleResetCalibration = () => {
    const tracker = getTracker();
    tracker.resetCalibration(Date.now());
    const nextSnap = tracker.getSnapshot();
    setSnapshot(nextSnap);
    if (nextSnap.lastEvent) {
      lastTrackerEventIdRef.current = nextSnap.lastEvent.id;
      pushToast("calibrated", nextSnap.lastEvent.title, nextSnap.lastEvent.message);
    }
  };

  const handleSaveClick = async () => {
    if (!onSaveReps || unsavedCount === 0 || savingReps) return;
    const result = await onSaveReps();
    if (!mountedRef.current) return;
    if (result?.ok) {
      pushToast(
        "rep",
        "Metrics Saved",
        `Saved ${result.count} rep${result.count === 1 ? "" : "s"} to the server.`
      );
    } else if (result?.error) {
      pushToast("warning", "Save Failed", result.error);
    }
  };

  const phaseLabel =
    snapshot.sessionMode === "completed"
      ? "Done"
      : snapshot.sessionMode === "resting"
        ? `Rest ${snapshot.restRemainingSeconds}s`
        : paused
          ? "Paused"
          : lowVisibility && cameraActive
            ? "Low vis"
            : snapshot.phase === "in_rep"
              ? "In rep"
              : snapshot.phase === "ready"
                ? "Ready"
                : "Get set";

  const phaseDotClass =
    snapshot.sessionMode === "completed"
      ? "bg-emerald-400"
      : snapshot.sessionMode === "resting"
        ? "bg-amber-400"
        : paused || lowVisibility
          ? "bg-slate-400"
          : "bg-teal-400";

  const viewBadge =
    snapshot.cameraView?.view && snapshot.cameraView.view !== "unknown"
      ? `${snapshot.cameraView.view.charAt(0).toUpperCase()}${snapshot.cameraView.view.slice(1)}`
      : null;

  const currentModelMeta = POSE_MODEL_VARIANTS[modelVariant];

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 overflow-hidden bg-slate-950 text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Live Exercise Camera Studio"
    >
      {/* Full-viewport live webcam */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
          mirrored ? "scale-x-[-1]" : ""
        } ${cameraActive ? "opacity-100" : "opacity-0"}`}
      />

      {/* Crisp HiDPI pose skeleton / angle overlay mapped to object-cover */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Subtle top/bottom vignette so glass overlays stay readable in bright rooms */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-slate-950/60 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-slate-950/75 to-transparent" />

      {/* Top-Left Corner HUD + Pop-Up Stack */}
      <div className="absolute left-3 top-3 z-20 flex w-[min(320px,calc(100vw-110px))] flex-col gap-2 sm:left-4 sm:top-4 sm:w-80">
        <div className="rounded-2xl border border-white/15 bg-slate-950/68 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight text-white">
                {exerciseName || exercise?.name || "Live Session"}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-slate-300">
                {trackedSideLabel && !lowVisibility
                  ? trackedSideLabel
                  : `${jointConfig.label}${jointConfig.usingDefaultJoint ? " (default)" : ""}`}
                {" • "}
                {snapshot.modeUsed === "3d" ? "3D World" : "2D Corr"}
                {viewBadge ? ` • ${viewBadge}` : ""}
                {fps > 0 ? ` • ${fps} FPS` : ""}
              </p>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
              <span className={`h-2 w-2 rounded-full ${phaseDotClass}`} />
              {phaseLabel}
            </span>
          </div>

          {/* Primary counters */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-white/8 px-2.5 py-2">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-300">
                Set
              </p>
              <p className="mt-0.5 text-xl font-extrabold tabular-nums leading-none">
                {snapshot.currentSet}
                <span className="text-xs font-semibold text-slate-400">
                  /{snapshot.targetSets}
                </span>
              </p>
            </div>

            <div className="rounded-xl bg-teal-500/20 px-2.5 py-2 ring-1 ring-teal-400/30">
              <p className="text-[9px] font-bold uppercase tracking-wider text-teal-200">
                Reps
              </p>
              <p className="mt-0.5 text-xl font-extrabold tabular-nums leading-none text-teal-300">
                {snapshot.repsInSet}
                <span className="text-xs font-semibold text-teal-200/70">
                  /{snapshot.targetReps}
                </span>
              </p>
            </div>

            <div className="rounded-xl bg-white/8 px-2.5 py-2">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-300">
                Angle
              </p>
              <p className="mt-0.5 text-xl font-extrabold tabular-nums leading-none text-white">
                {snapshot.smoothedAngle !== null
                  ? `${Math.round(snapshot.smoothedAngle)}°`
                  : "—"}
              </p>
            </div>
          </div>

          {/* Live ROM progress bar from startThreshold to peakThreshold */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300">
              <span>Start {Math.round(snapshot.startThreshold)}°</span>
              <span className="tabular-nums text-teal-300">
                Total {snapshot.totalReps}/{snapshot.targetTotalReps}
              </span>
              <span>Target {Math.round(snapshot.peakThreshold)}°</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-400 to-emerald-400 transition-[width] duration-75"
                style={{ width: `${Math.round(snapshot.progressRatio * 100)}%` }}
              />
            </div>
          </div>

          {/* Compact live guidance message */}
          <p className="mt-2.5 text-[11px] leading-4 text-slate-200">
            {modelStatus === "loading"
              ? `Loading ${currentModelMeta.label} model (${currentModelMeta.sizeLabel})...`
              : modelError
                ? modelError
                : lowVisibility && cameraActive
                  ? `Step back so your ${jointConfig.label.toLowerCase()} is clearly in frame.`
                  : snapshot.cameraView?.tip
                    ? snapshot.cameraView.tip
                    : snapshot.feedback}
          </p>
        </div>

        {/* Non-blocking corner pop-up notifications */}
        {toasts.map((toast) => {
          const tone =
            toast.type === "complete"
              ? "border-emerald-400/50 bg-emerald-950/85 text-emerald-100"
              : toast.type === "warning"
                ? "border-amber-400/50 bg-amber-950/85 text-amber-100"
                : toast.type === "rep" || toast.type === "ready"
                  ? "border-teal-400/45 bg-slate-950/82 text-teal-50"
                  : toast.type === "calibrated"
                    ? "border-sky-400/45 bg-slate-950/82 text-sky-100"
                    : "border-white/20 bg-slate-950/80 text-white";

          return (
            <div
              key={toast.id}
              className={`rounded-xl border px-3 py-2 shadow-xl backdrop-blur-md ${tone}`}
            >
              <p className="text-xs font-bold leading-tight">{toast.title}</p>
              {toast.message && (
                <p className="mt-0.5 text-[11px] leading-snug opacity-90">
                  {toast.message}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Top-Right Minimal Controls (Model status + Unsaved badge + Exit) */}
      <div className="absolute right-3 top-3 z-20 flex items-center gap-2 sm:right-4 sm:top-4">
        {modelStatus === "loading" && (
          <span className="hidden items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/70 px-3 py-1.5 text-[11px] font-semibold backdrop-blur-md sm:inline-flex">
            <RefreshCw size={12} className="animate-spin text-teal-300" />
            Loading AI...
          </span>
        )}

        {unsavedCount > 0 && (
          <span className="hidden rounded-full border border-teal-400/35 bg-slate-950/75 px-3 py-1.5 text-[11px] font-bold text-teal-200 backdrop-blur-md sm:inline-flex">
            {unsavedCount} unsaved
          </span>
        )}

        <button
          type="button"
          onClick={() => onExit?.()}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/75 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-md transition hover:bg-slate-900"
          title="Exit camera studio (keeps unsaved reps)"
        >
          <X size={15} />
          <span className="hidden sm:inline">Exit Studio</span>
        </button>
      </div>

      {/* Inactive / Starting / Error States */}
      {!cameraActive && !starting && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center">
          <CameraOff size={40} className="mb-3 text-slate-400" />
          <p className="text-lg font-bold">Camera is off</p>
          <p className="mt-1.5 max-w-md text-sm text-slate-300">
            {cameraError ||
              "Allow webcam access to run on-device MediaPipe pose tracking with zero video uploaded to the server."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={startCameraAndAI}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-teal-400"
            >
              <Camera size={16} />
              Start Camera &amp; AI
            </button>
            <button
              type="button"
              onClick={() => onExit?.()}
              className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/15"
            >
              Back to Session
            </button>
          </div>
        </div>
      )}

      {starting && !cameraActive && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center">
          <RefreshCw size={32} className="mb-3 animate-spin text-teal-400" />
          <p className="text-sm font-semibold text-slate-100">
            Starting camera and {currentModelMeta.label} pose model...
          </p>
        </div>
      )}

      {/* Rest Countdown Overlay */}
      {snapshot.sessionMode === "resting" && (
        <div className="pointer-events-auto absolute inset-0 z-10 flex items-center justify-center bg-slate-950/55 p-6 backdrop-blur-sm">
          <div className="rounded-3xl border border-white/20 bg-slate-950/85 px-10 py-8 text-center shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
              Set {snapshot.currentSet} Complete
            </p>
            <p className="mt-2 text-6xl font-black tabular-nums text-white">
              {snapshot.restRemainingSeconds}s
            </p>
            <p className="mt-2 text-xs text-slate-300">
              Rest before Set {snapshot.currentSet + 1} of {snapshot.targetSets}
            </p>
            <button
              type="button"
              onClick={handleSkipRest}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
            >
              <SkipForward size={14} />
              Start Next Set Now
            </button>
          </div>
        </div>
      )}

      {/* Floating Settings Popover */}
      {settingsOpen && (
        <div className="absolute bottom-20 left-1/2 z-30 w-[min(340px,calc(100vw-24px))] -translate-x-1/2 rounded-2xl border border-white/20 bg-slate-950/92 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
              <Sparkles size={13} className="text-teal-300" />
              AI &amp; Tracking Settings
            </p>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X size={14} />
            </button>
          </div>

          <div className="mt-3 space-y-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Pose Model
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {Object.values(POSE_MODEL_VARIANTS).map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => handleModelChange(variant.id)}
                    className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                      modelVariant === variant.id
                        ? "bg-teal-500 text-slate-950"
                        : "bg-white/10 text-slate-200 hover:bg-white/15"
                    }`}
                  >
                    {variant.shortLabel}
                    <span className="block text-[9px] font-medium opacity-80">
                      {variant.sizeLabel}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-slate-400">
                {currentModelMeta.description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Angle Math
                </span>
                <select
                  value={angleMode}
                  onChange={(e) => setAngleMode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-teal-400"
                >
                  {ANGLE_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Side
                </span>
                <select
                  value={preferredSide}
                  onChange={(e) => setPreferredSide(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-teal-400"
                >
                  <option value="auto">Auto</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMirrored((m) => !m)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 font-semibold text-white hover:bg-white/15"
              >
                <FlipHorizontal2 size={13} />
                {mirrored ? "Mirrored" : "Normal"}
              </button>

              {snapshot.isCalibrated && (
                <button
                  type="button"
                  onClick={handleResetCalibration}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 font-semibold text-white hover:bg-white/15"
                >
                  <RotateCcw size={13} />
                  Reset Cal.
                </button>
              )}
            </div>

            {/* Live angle calculation diagnostics */}
            <div className="rounded-xl bg-white/6 px-3 py-2 font-mono text-[10px] text-slate-300">
              <div className="flex justify-between">
                <span>2D Corr: {snapshot.angle2D ?? "—"}°</span>
                <span>3D World: {snapshot.angle3D ?? "—"}°</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Diff: {snapshot.divergenceDeg ?? "—"}°</span>
                <span>Yaw: {snapshot.cameraView?.yawDegrees ?? "—"}°</span>
              </div>
            </div>

            {cameraError && (
              <div className="flex items-start gap-2 rounded-lg bg-red-950/70 p-2 text-[11px] text-red-200">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{cameraError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => onFinishSession?.("INCOMPLETE")}
              disabled={submitting || savingReps}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <XCircle size={14} />
              End &amp; Mark Incomplete
            </button>
          </div>
        </div>
      )}

      {/* Bottom Floating Glass Control Dock */}
      <div className="absolute bottom-3 left-1/2 z-20 flex max-w-[calc(100vw-20px)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-slate-950/72 px-3 py-2 shadow-2xl backdrop-blur-md sm:bottom-4">
        {/* Explicit Body Points Visibility Toggle */}
        <div
          className="flex items-center rounded-xl bg-white/10 p-0.5"
          role="group"
          aria-label="Body points visibility"
        >
          <span className="hidden px-2 text-[10px] font-bold uppercase tracking-wide text-slate-300 md:inline">
            Points
          </span>
          {POINT_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setPointsMode(mode.id)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                pointsMode === mode.id
                  ? "bg-teal-500 text-slate-950"
                  : "text-slate-200 hover:bg-white/10"
              }`}
              title={`Body points: ${mode.label}`}
            >
              {mode.id === "off" ? (
                <EyeOff size={12} />
              ) : (
                <Eye size={12} />
              )}
              {mode.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          disabled={!cameraActive}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-45"
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
          <span className="hidden sm:inline">{paused ? "Resume" : "Pause"}</span>
        </button>

        <button
          type="button"
          onClick={handleCalibrate}
          disabled={!cameraActive || snapshot.smoothedAngle === null}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-45 ${
            snapshot.isCalibrated
              ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40 hover:bg-sky-500/35"
              : "bg-white/10 text-white hover:bg-white/15"
          }`}
          title="Set your current relaxed position as the start threshold"
        >
          <Crosshair size={14} />
          <span className="hidden md:inline">
            {snapshot.isCalibrated ? "Calibrated" : "Calibrate"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen((open) => !open)}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
            settingsOpen
              ? "bg-white text-slate-950"
              : "bg-white/10 text-white hover:bg-white/15"
          }`}
          title="Model, angle math, side & mirror settings"
        >
          <SlidersHorizontal size={14} />
          <span className="hidden md:inline">Settings</span>
        </button>

        {unsavedCount > 0 && onSaveReps && (
          <button
            type="button"
            onClick={handleSaveClick}
            disabled={savingReps || submitting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-400/40 bg-teal-500/15 px-3 py-2 text-xs font-bold text-teal-200 hover:bg-teal-500/25 disabled:opacity-50"
          >
            <Save size={14} />
            {savingReps ? "Saving..." : `Save (${unsavedCount})`}
          </button>
        )}

        <button
          type="button"
          onClick={() => onFinishSession?.("COMPLETED")}
          disabled={submitting || savingReps}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <CheckCircle2 size={14} />
          {unsavedCount > 0 ? "Save & Complete" : "Complete"}
        </button>
      </div>
    </div>
  );
}