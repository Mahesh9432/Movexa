import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";

import {
  BODY_CONNECTIONS,
  EXERCISE_ORDER,
  ISSUE_META,
  POSE_MODEL_VARIANTS,
  computeRepProgress,
  createFrameAnalyzer,
  createVoiceCoach,
  getExerciseMeta,
  matchExerciseKey,
} from "../../utils/poseAnalysis";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";

const OVERLAY_OPTIONS = [
  { id: "FULL", label: "Full" },
  { id: "POINTS", label: "Points" },
  { id: "OFF", label: "Off" },
];

const VIEW_MODES = ["AUTO", "SIDE", "FRONT", "3D"];
const DEFAULT_REST_SECONDS = 30;

const PHASE_LABELS = {
  STANDING: "Ready",
  READY: "Ready",
  DESCENDING: "Lowering",
  BOTTOM: "Bottom",
  ASCENDING: "Rising",
  RAISING: "Lifting",
  PEAK: "Hold",
  LOWERING: "Lowering",
};

const EXERCISE_TIPS = {
  "Shoulder Flexion": "Stand tall, keep ribs down, and lift your straight arm forward—avoid arching your back or bending the elbow.",
  "Shoulder Abduction": "Face the camera and lift arms out to the sides smoothly without shrugging shoulders or leaning sideways.",
  "Overhead Press": "Press evenly overhead while keeping your lower back neutral and shoulders away from your ears.",
  "Elbow Flexion": "Keep your upper arm pinned beside your ribs—curl slowly without swinging your torso.",
  "Knee Extension": "Sit upright with thigh supported and extend your knee fully without leaning backward.",
  "Hip Abduction": "Stand tall facing the camera, lift your straight leg sideways, and keep your pelvis level.",
  Squat: "Lower smoothly with chest upright, weight balanced on both feet, and knees tracking over toes.",
};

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

function drawPill(ctx, x, y, text, borderColor, boxW, boxH, alignRight = false) {
  ctx.font = "700 12px Inter, system-ui, -apple-system, sans-serif";
  const padX = 9;
  const h = 24;
  const w = ctx.measureText(text).width + padX * 2;
  const rawX = alignRight ? x - w : x;
  const px = Math.min(boxW - w - 10, Math.max(10, rawX));
  const py = Math.min(boxH - h - 10, Math.max(10, y));

  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(px, py, w, h, 8);
  } else {
    ctx.rect(px, py, w, h);
  }
  ctx.fillStyle = "rgba(7, 13, 23, 0.84)";
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  ctx.fillStyle = "#F8FAFC";
  ctx.textBaseline = "middle";
  ctx.fillText(text, px + padX, py + h / 2 + 0.5);
}

function drawJointArc(ctx, p0, p1, p2, accentRgba) {
  const a1 = Math.atan2(p0.y - p1.y, p0.x - p1.x);
  const a2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const end = a1 + diff;
  const anticlockwise = diff < 0;
  const radius = 28;

  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.arc(p1.x, p1.y, radius, a1, end, anticlockwise);
  ctx.closePath();
  ctx.fillStyle = accentRgba.replace("1)", "0.2)");
  ctx.fill();

  ctx.beginPath();
  ctx.arc(p1.x, p1.y, radius, a1, end, anticlockwise);
  ctx.lineWidth = 2;
  ctx.strokeStyle = accentRgba.replace("1)", "0.92)");
  ctx.stroke();
}

function drawPoseSkeleton({
  ctx,
  boxW,
  boxH,
  videoW,
  videoH,
  landmarks,
  frame,
  mirrored,
  overlayMode,
  atTarget,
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

  const zones = new Set(frame?.faultZones || []);
  const hasTrunkAlert = zones.has("trunk");
  const hasElbowAlert = zones.has("elbow");
  const hasShoulderAlert = zones.has("shoulder");
  const hasKneeAlert = zones.has("knee");
  const hasHipAlert = zones.has("hip");
  const hasArmsAlert = zones.has("arms");

  const activePrimaryHasWarn =
    hasArmsAlert || (!isSquat && (hasElbowAlert || hasShoulderAlert)) || (isSquat && hasKneeAlert);

  const limbSolid = activePrimaryHasWarn
    ? "rgba(251, 191, 36, 1)"
    : atTarget
      ? "rgba(52, 211, 153, 1)"
      : "rgba(45, 212, 191, 1)";
  const limbStroke = activePrimaryHasWarn
    ? "#FBBF24"
    : atTarget
      ? "#34D399"
      : "#14B8A6";

  const drawSegment = (aIdx, bIdx, color, width = 4.5) => {
    if (!landmarks[aIdx] || !landmarks[bIdx] || !visOk(aIdx, 0.4) || !visOk(bIdx, 0.4)) return;
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(toX(landmarks[aIdx].x), toY(landmarks[aIdx].y));
    ctx.lineTo(toX(landmarks[bIdx].x), toY(landmarks[bIdx].y));
    ctx.stroke();
  };

  if (overlayMode === "FULL") {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Subtle full body wireframe
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(226, 232, 240, 0.36)";
    for (const [aIdx, bIdx] of BODY_CONNECTIONS) {
      if (!visOk(aIdx, 0.45) || !visOk(bIdx, 0.45)) continue;
      const a = landmarks[aIdx];
      const b = landmarks[bIdx];
      ctx.beginPath();
      ctx.moveTo(toX(a.x), toY(a.y));
      ctx.lineTo(toX(b.x), toY(b.y));
      ctx.stroke();
    }

    // Active tracked primary limb & goniometer arc
    if (activeTriplet) {
      const [i0, i1, i2] = activeTriplet;
      if (landmarks[i0] && landmarks[i1] && landmarks[i2]) {
        const p0 = { x: toX(landmarks[i0].x), y: toY(landmarks[i0].y) };
        const p1 = { x: toX(landmarks[i1].x), y: toY(landmarks[i1].y) };
        const p2 = { x: toX(landmarks[i2].x), y: toY(landmarks[i2].y) };

        drawJointArc(ctx, p0, p1, p2, limbSolid);
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = limbStroke;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }

    // Targeted anatomical fault highlights so the patient immediately sees WHERE to fix
    const shL = landmarks[11];
    const shR = landmarks[12];
    const hpL = landmarks[23];
    const hpR = landmarks[24];
    if (hasTrunkAlert && shL && shR && hpL && hpR) {
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = "#FB7185";
      ctx.beginPath();
      ctx.moveTo(toX((shL.x + shR.x) / 2), toY((shL.y + shR.y) / 2));
      ctx.lineTo(toX((hpL.x + hpR.x) / 2), toY((hpL.y + hpR.y) / 2));
      ctx.stroke();
      drawSegment(11, 12, "rgba(251, 113, 133, 0.7)", 3.5);
    }

    if (hasElbowAlert) {
      const elTri = activeSide === "RIGHT" ? [12, 14, 16] : [11, 13, 15];
      drawSegment(elTri[0], elTri[1], "#FBBF24", 5.2);
      drawSegment(elTri[1], elTri[2], "#FBBF24", 5.2);
    }

    if (hasShoulderAlert) {
      drawSegment(7, 11, "#FBBF24", 3.5);
      drawSegment(8, 12, "#FBBF24", 3.5);
      drawSegment(11, 12, "#FBBF24", 4.5);
    }

    if (hasHipAlert) {
      drawSegment(23, 24, "#FBBF24", 5.2);
    }

    if (hasArmsAlert && !isSquat) {
      drawSegment(11, 13, "#FBBF24", 4.5);
      drawSegment(12, 14, "#FBBF24", 4.5);
    }

    if (hasKneeAlert && isSquat) {
      const valgus = frame?.compensationIssues?.includes("Knee Valgus");
      const kColor = valgus ? "#FB7185" : "#FBBF24";
      drawSegment(23, 25, kColor, 4.8);
      drawSegment(25, 27, kColor, 4.8);
      drawSegment(24, 26, kColor, 4.8);
      drawSegment(26, 28, kColor, 4.8);
    } else if (hasKneeAlert && !isSquat) {
      const legTri = activeSide === "RIGHT" ? [24, 26, 28] : [23, 25, 27];
      drawSegment(legTri[0], legTri[1], "#FBBF24", 5.0);
      drawSegment(legTri[1], legTri[2], "#FBBF24", 5.0);
    }
  }

  // Joint points (shown in FULL and POINTS modes)
  for (let i = 11; i < 33; i += 1) {
    if (!visOk(i, 0.45)) continue;
    const pt = landmarks[i];
    const isActiveJoint = activeTriplet?.includes(i);
    const isFaultElbow = hasElbowAlert && (i === 13 || i === 14);
    const isFaultShoulder = hasShoulderAlert && (i === 11 || i === 12);
    const isFaultKnee = hasKneeAlert && (i === 25 || i === 26);

    let radius = isActiveJoint ? (overlayMode === "POINTS" ? 6.5 : 5.6) : 3.2;
    let fill = isActiveJoint ? limbStroke : "rgba(248, 250, 252, 0.85)";
    if (isFaultElbow || isFaultShoulder) {
      radius = 8.5;
      fill = "#FBBF24";
    } else if (isFaultKnee) {
      radius = 8.5;
      fill = frame?.compensationIssues?.includes("Knee Valgus") ? "#FB7185" : "#FBBF24";
    }

    ctx.beginPath();
    ctx.arc(toX(pt.x), toY(pt.y), radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(7, 13, 23, 0.78)";
    ctx.stroke();
  }

  if (overlayMode !== "FULL") return;

  // Outward-facing angle callouts relative to torso midline
  const hpL = landmarks[23];
  const hpR = landmarks[24];
  const bodyCenterX = hpL && hpR ? toX((hpL.x + hpR.x) / 2) : boxW / 2;

  const leftVertex = landmarks[ltP[1]];
  const rightVertex = landmarks[rtP[1]];
  if (frame?.leftPrimary !== null && leftVertex && visOk(ltP[1], 0.5)) {
    const vx = toX(leftVertex.x);
    const vy = toY(leftVertex.y);
    const placeRight = vx >= bodyCenterX;
    drawPill(
      ctx,
      vx + (placeRight ? 14 : -14),
      vy - 12,
      `${Math.round(frame.leftPrimary)}°`,
      activeSide === "LEFT" ? limbSolid.replace("1)", "0.95)") : "rgba(148,163,184,0.45)",
      boxW,
      boxH,
      !placeRight
    );
  }
  if (frame?.rightPrimary !== null && rightVertex && visOk(rtP[1], 0.5)) {
    const vx = toX(rightVertex.x);
    const vy = toY(rightVertex.y);
    const placeRight = vx >= bodyCenterX;
    drawPill(
      ctx,
      vx + (placeRight ? 14 : -14),
      vy - 12,
      `${Math.round(frame.rightPrimary)}°`,
      activeSide === "RIGHT" ? limbSolid.replace("1)", "0.95)") : "rgba(148,163,184,0.45)",
      boxW,
      boxH,
      !placeRight
    );
  }

  // Dedicated callout pill directly next to a bent elbow or leaning back!
  if (hasElbowAlert && frame?.activeSecondary !== null) {
    const elIdx = activeSide === "RIGHT" ? 14 : 13;
    const el = landmarks[elIdx];
    if (el && visOk(elIdx, 0.45)) {
      const ex = toX(el.x);
      const ey = toY(el.y);
      const placeRight = ex >= bodyCenterX;
      drawPill(
        ctx,
        ex + (placeRight ? 14 : -14),
        ey - 12,
        `Elbow ${Math.round(frame.activeSecondary)}°`,
        "rgba(251, 191, 36, 0.95)",
        boxW,
        boxH,
        !placeRight
      );
    }
  }

  if (frame?.trunkAngle !== null && (hasTrunkAlert || isSquat)) {
    const shL = landmarks[11];
    const shR = landmarks[12];
    if (shL && shR && hpL && hpR) {
      const mx = toX((shL.x + shR.x + hpL.x + hpR.x) / 4);
      const my = toY((shL.y + shR.y + hpL.y + hpR.y) / 4);
      drawPill(
        ctx,
        mx - 36,
        my - 12,
        `Back ${Math.round(frame.trunkAngle)}°`,
        hasTrunkAlert ? "rgba(251, 113, 133, 0.95)" : "rgba(148,163,184,0.45)",
        boxW,
        boxH
      );
    }
  }

  if (hasShoulderAlert) {
    const shIdx = activeSide === "RIGHT" ? 12 : 11;
    const sh = landmarks[shIdx];
    if (sh && visOk(shIdx, 0.45)) {
      const sx = toX(sh.x);
      const sy = toY(sh.y);
      drawPill(
        ctx,
        sx - 44,
        sy - 36,
        "Relax shoulder",
        "rgba(251, 191, 36, 0.95)",
        boxW,
        boxH
      );
    }
  }
}

function ProgressRing({
  value,
  max,
  size = 80,
  stroke = 6.5,
  color = "#2DD4BF",
  track = "rgba(255,255,255,0.1)",
  pulse = false,
  children,
}) {
  const safeMax = Math.max(1, max);
  const ratio = Math.min(1, Math.max(0, value / safeMax));
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const dashOffset = circ * (1 - ratio);

  return (
    <div
      className={`relative shrink-0 flex items-center justify-center transition-transform duration-300 ${
        pulse ? "scale-105" : "scale-100"
      }`}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={track}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset,stroke] duration-200 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {children}
      </div>
    </div>
  );
}

function AngleSparkline({ values }) {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (valid.length < 2) {
    return (
      <div className="h-12 flex items-center justify-center text-[11px] text-slate-400 border border-white/10 rounded-xl bg-white/[0.03]">
        Waiting for motion…
      </div>
    );
  }
  const w = 240;
  const h = 48;
  const min = Math.min(...valid, 0);
  const max = Math.max(...valid, min + 10);
  const range = Math.max(10, max - min);
  const points = values
    .map((v, idx) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return null;
      const x = (idx / Math.max(1, values.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-12 rounded-xl bg-white/[0.03] border border-white/10"
      aria-label="Live angle trend"
    >
      <polyline
        fill="none"
        stroke="#2DD4BF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

/**
 * Minimal animated biomechanical form diagram (like Hinge Health / Physitrack mini-guides).
 */
function ExerciseGuideDiagram({ exerciseKey }) {
  const label = getExerciseMeta(exerciseKey).viewHint;
  const animId = exerciseKey.toLowerCase().replace(/\s+/g, "-");
  let limb;

  if (exerciseKey === "Shoulder Flexion") {
    limb = (
      <g>
        <line x1="48" y1="36" x2="48" y2="70" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="48" y1="70" x2="48" y2="104" stroke="#94A3B8" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="48" cy="24" r="7" fill="#E2E8F0" />
        <line x1="48" y1="38" x2="48" y2="66" stroke="#2DD4BF" strokeWidth="3.5" strokeLinecap="round">
          <animateTransform
            attributeName="transform"
            type="rotate"
            values="0 48 38; -115 48 38; -115 48 38; 0 48 38"
            dur="4s"
            repeatCount="indefinite"
          />
        </line>
      </g>
    );
  } else if (exerciseKey === "Shoulder Abduction" || exerciseKey === "Overhead Press") {
    const startRot = exerciseKey === "Overhead Press" ? -95 : -12;
    const endRot = exerciseKey === "Overhead Press" ? -160 : -92;
    limb = (
      <g>
        <line x1="56" y1="36" x2="56" y2="70" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="49" y1="70" x2="47" y2="104" stroke="#94A3B8" strokeWidth="3.2" strokeLinecap="round" />
        <line x1="63" y1="70" x2="65" y2="104" stroke="#94A3B8" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="56" cy="24" r="7" fill="#E2E8F0" />
        <line x1="46" y1="38" x2="46" y2="64" stroke="#2DD4BF" strokeWidth="3.2" strokeLinecap="round">
          <animateTransform
            attributeName="transform"
            type="rotate"
            values={`${-startRot} 46 38; ${-endRot} 46 38; ${-startRot} 46 38`}
            dur="4s"
            repeatCount="indefinite"
          />
        </line>
        <line x1="66" y1="38" x2="66" y2="64" stroke="#2DD4BF" strokeWidth="3.2" strokeLinecap="round">
          <animateTransform
            attributeName="transform"
            type="rotate"
            values={`${startRot} 66 38; ${endRot} 66 38; ${startRot} 66 38`}
            dur="4s"
            repeatCount="indefinite"
          />
        </line>
      </g>
    );
  } else if (exerciseKey === "Elbow Flexion") {
    limb = (
      <g>
        <line x1="48" y1="36" x2="48" y2="70" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="48" y1="70" x2="48" y2="104" stroke="#94A3B8" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="48" cy="24" r="7" fill="#E2E8F0" />
        <line x1="48" y1="38" x2="48" y2="56" stroke="#94A3B8" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="48" y1="56" x2="48" y2="74" stroke="#2DD4BF" strokeWidth="3.5" strokeLinecap="round">
          <animateTransform
            attributeName="transform"
            type="rotate"
            values="0 48 56; -120 48 56; -120 48 56; 0 48 56"
            dur="3.6s"
            repeatCount="indefinite"
          />
        </line>
      </g>
    );
  } else if (exerciseKey === "Hip Abduction") {
    limb = (
      <g>
        <line x1="56" y1="36" x2="56" y2="68" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="50" y1="68" x2="50" y2="104" stroke="#94A3B8" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="56" cy="24" r="7" fill="#E2E8F0" />
        <line x1="62" y1="68" x2="62" y2="104" stroke="#2DD4BF" strokeWidth="3.5" strokeLinecap="round">
          <animateTransform
            attributeName="transform"
            type="rotate"
            values="0 62 68; -36 62 68; -36 62 68; 0 62 68"
            dur="3.8s"
            repeatCount="indefinite"
          />
        </line>
      </g>
    );
  } else if (exerciseKey === "Knee Extension") {
    limb = (
      <g>
        <line x1="36" y1="38" x2="36" y2="70" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="36" y1="70" x2="66" y2="70" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="36" cy="26" r="7" fill="#E2E8F0" />
        <line x1="66" y1="70" x2="66" y2="102" stroke="#2DD4BF" strokeWidth="3.5" strokeLinecap="round">
          <animateTransform
            attributeName="transform"
            type="rotate"
            values="0 66 70; -82 66 70; -82 66 70; 0 66 70"
            dur="3.8s"
            repeatCount="indefinite"
          />
        </line>
      </g>
    );
  } else {
    // Squat
    limb = (
      <g>
        <circle cx="54" cy="26" r="7" fill="#E2E8F0">
          <animate attributeName="cy" values="26; 46; 46; 26" dur="4s" repeatCount="indefinite" />
        </circle>
        <line x1="54" y1="34" x2="54" y2="66" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round">
          <animate attributeName="y1" values="34; 54; 54; 34" dur="4s" repeatCount="indefinite" />
          <animate attributeName="y2" values="66; 84; 84; 66" dur="4s" repeatCount="indefinite" />
          <animate attributeName="x2" values="54; 44; 44; 54" dur="4s" repeatCount="indefinite" />
        </line>
        <polyline fill="none" stroke="#2DD4BF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <animate
            attributeName="points"
            values="54,66 56,86 54,104; 44,84 68,84 54,104; 44,84 68,84 54,104; 54,66 56,86 54,104"
            dur="4s"
            repeatCount="indefinite"
          />
        </polyline>
      </g>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/10 p-2.5">
      <svg
        key={animId}
        viewBox="0 0 112 114"
        className="w-16 h-16 shrink-0 rounded-lg bg-slate-900/80 border border-white/10"
        aria-label={`${exerciseKey} form guide`}
      >
        <line x1="18" y1="106" x2="94" y2="106" stroke="rgba(148,163,184,0.3)" strokeWidth="2" />
        {limb}
      </svg>
      <div className="min-w-0 space-y-1">
        <p className="text-[11px] font-bold text-teal-300">{label}</p>
        <p className="text-[11px] leading-4 text-slate-300/90">
          {EXERCISE_TIPS[exerciseKey] || EXERCISE_TIPS.Squat}
        </p>
      </div>
    </div>
  );
}

function FramingGuides({ visible }) {
  return (
    <div
      className={`pointer-events-none absolute inset-[7%] sm:inset-[9%] z-10 transition-opacity duration-500 ${
        visible ? "opacity-75" : "opacity-0"
      }`}
      aria-hidden="true"
    >
      <div className="absolute top-0 left-0 w-10 h-10 border-t-2 border-l-2 border-teal-300/80 rounded-tl-2xl" />
      <div className="absolute top-0 right-0 w-10 h-10 border-t-2 border-r-2 border-teal-300/80 rounded-tr-2xl" />
      <div className="absolute bottom-0 left-0 w-10 h-10 border-b-2 border-l-2 border-teal-300/80 rounded-bl-2xl" />
      <div className="absolute bottom-0 right-0 w-10 h-10 border-b-2 border-r-2 border-teal-300/80 rounded-br-2xl" />
    </div>
  );
}

function buildSummaryStats(reps) {
  const count = reps.length;
  const avgRom = count
    ? Math.round(reps.reduce((acc, r) => acc + (Number(r.rom) || 0), 0) / count)
    : 0;
  const cleanCount = reps.filter((r) => r.issues.length === 0).length;
  const cleanPct = count ? Math.round((cleanCount / count) * 100) : 100;
  const issueMap = new Map();
  for (const r of reps) {
    for (const issue of r.issues) {
      issueMap.set(issue, (issueMap.get(issue) || 0) + 1);
    }
  }
  const topIssues = Array.from(issueMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  return { count, avgRom, cleanPct, topIssues, timeline: [...reps] };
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
  const safeTargetSets = Math.max(1, Number(targetSets) || 1);
  const safeTargetReps = Math.max(1, Number(targetReps) || 1);
  const totalTargetReps = safeTargetSets * safeTargetReps;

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
  const activeSecondsRef = useRef(0);
  const completedNotifiedRef = useRef(false);
  const sessionRepsRef = useRef([]);
  const repToastTimerRef = useRef(null);
  const repPulseTimerRef = useRef(null);
  const settingsRef = useRef(null);
  const pickerRef = useRef(null);

  const analyzerRef = useRef(null);
  const voiceRef = useRef(null);

  const [modelVariant, setModelVariant] = useState("lite");
  const [overlayMode, setOverlayMode] = useState("FULL");
  const [viewMode, setViewMode] = useState("AUTO");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [mirrored, setMirrored] = useState(true);
  const [railTab, setRailTab] = useState("guide"); // guide | metrics
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeExerciseKey, setActiveExerciseKey] = useState(initialExerciseKey);

  const [paused, setPaused] = useState(false);
  const [restState, setRestState] = useState(null);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [summaryStats, setSummaryStats] = useState(null);
  const [extraRepsMode, setExtraRepsMode] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [repPulse, setRepPulse] = useState(false);
  const [repToast, setRepToast] = useState(null);
  const [recentSetReps, setRecentSetReps] = useState([]); // [{ clean, rom, issue }]

  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [errorMessage, setErrorMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const [hud, setHud] = useState({
    poseDetected: false,
    isConfident: false,
    frontCalibrating: false,
    calibrationProgress: 0,
    phase: initialExerciseKey === "Squat" ? "STANDING" : "READY",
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
    priorityIssue: null,
    priorityCue: null,
    faultZones: [],
    angularSpeedDegPerSec: 0,
    baselineReady: false,
    feedbackText: "Preparing camera & pose tracking…",
    voiceCaption: null,
    fps: 0,
    history: [],
    progressPercent: 0,
    atTarget: false,
  });

  const exerciseMeta = useMemo(
    () => getExerciseMeta(activeExerciseKey),
    [activeExerciseKey]
  );

  // Keep refs synced with state outside render
  const callbacksRef = useRef({ onRepRecorded, onAllSetsComplete });
  const overlayRef = useRef(overlayMode);
  const mirroredRef = useRef(mirrored);
  const pausedRef = useRef(paused);
  const restingRef = useRef(Boolean(restState));
  const completionRef = useRef(completionOpen);
  const extraRepsRef = useRef(extraRepsMode);
  const exerciseKeyRef = useRef(activeExerciseKey);
  const targetSetsRef = useRef(safeTargetSets);
  const targetRepsRef = useRef(safeTargetReps);

  useEffect(() => {
    callbacksRef.current = { onRepRecorded, onAllSetsComplete };
    overlayRef.current = overlayMode;
    mirroredRef.current = mirrored;
    pausedRef.current = paused;
    restingRef.current = Boolean(restState);
    completionRef.current = completionOpen;
    extraRepsRef.current = extraRepsMode;
    exerciseKeyRef.current = activeExerciseKey;
    targetSetsRef.current = safeTargetSets;
    targetRepsRef.current = safeTargetReps;
  }, [
    onRepRecorded,
    onAllSetsComplete,
    overlayMode,
    mirrored,
    paused,
    restState,
    completionOpen,
    extraRepsMode,
    activeExerciseKey,
    safeTargetSets,
    safeTargetReps,
  ]);

  const showToast = useCallback((toast) => {
    if (repToastTimerRef.current) clearTimeout(repToastTimerRef.current);
    setRepToast(toast);
    repToastTimerRef.current = setTimeout(() => {
      setRepToast(null);
    }, 2500);
  }, []);

  useEffect(() => {
    analyzerRef.current = createFrameAnalyzer({
      exerciseKey: initialExerciseKey,
      viewMode: "AUTO",
      visibilityThreshold: 0.5,
      targetSets: safeTargetSets,
      targetReps: safeTargetReps,
      existingRepCount,
    });
    voiceRef.current = createVoiceCoach({ enabled: true });

    return () => {
      if (repToastTimerRef.current) clearTimeout(repToastTimerRef.current);
      if (repPulseTimerRef.current) clearTimeout(repPulseTimerRef.current);
      voiceRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close menus on outside click
  useEffect(() => {
    if (!settingsOpen && !pickerOpen) return undefined;
    const onPointerDown = (event) => {
      if (settingsOpen && settingsRef.current && !settingsRef.current.contains(event.target)) {
        setSettingsOpen(false);
      }
      if (pickerOpen && pickerRef.current && !pickerRef.current.contains(event.target)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [settingsOpen, pickerOpen]);

  // Active workout timer (excludes loading, paused, rest, and completion overlay)
  const isTrackingActive =
    status === "ready" && !paused && !restState && !completionOpen;

  useEffect(() => {
    if (!isTrackingActive) return undefined;
    let lastTick = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      activeSecondsRef.current += (now - lastTick) / 1000;
      lastTick = now;
      setElapsedSeconds(activeSecondsRef.current);
    }, 250);
    return () => clearInterval(id);
  }, [isTrackingActive]);

  // Between-set rest countdown
  useEffect(() => {
    if (!restState || paused) return undefined;
    const id = setInterval(() => {
      setRestState((prev) => {
        if (!prev) return null;
        const next = prev.remaining - 1;
        if (next <= 0) {
          setRecentSetReps([]);
          voiceRef.current?.speak(
            `Set ${prev.nextSet}. Begin when ready.`,
            `start_set_${prev.nextSet}`,
            { force: true, interrupt: true }
          );
          return null;
        }
        if (next === 3) {
          voiceRef.current?.speak("3, 2, 1", "rest_countdown", {
            force: true,
            interrupt: true,
          });
        }
        return { ...prev, remaining: next };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [Boolean(restState), paused]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectExercise = useCallback(
    (nextKey) => {
      setPickerOpen(false);
      if (nextKey === activeExerciseKey) return;
      setActiveExerciseKey(nextKey);
      angleHistoryRef.current = [];
      completedNotifiedRef.current = false;
      sessionRepsRef.current = [];
      setRecentSetReps([]);
      setRestState(null);
      setCompletionOpen(false);
      setSummaryStats(null);
      setExtraRepsMode(false);
      setPaused(false);
      analyzerRef.current?.reset({ newExercise: nextKey, keepBackendCounter: true });
      voiceRef.current?.resetSession();
      voiceRef.current?.speak(nextKey, `ex_${nextKey}`, { force: true, interrupt: true });
      setHud((prev) => ({
        ...prev,
        repCount: 0,
        setNumber: 1,
        repsInSet: 0,
        history: [],
        compensationIssues: [],
        priorityIssue: null,
        priorityCue: null,
        faultZones: [],
        progressPercent: 0,
        atTarget: false,
        phase: nextKey === "Squat" ? "STANDING" : "READY",
      }));
      showToast({
        id: Date.now(),
        title: `Switched to ${nextKey}`,
        detail: getExerciseMeta(nextKey).viewHint,
        tone: "info",
      });
    },
    [activeExerciseKey, showToast]
  );

  const cycleExercise = useCallback(() => {
    const idx = EXERCISE_ORDER.indexOf(activeExerciseKey);
    selectExercise(EXERCISE_ORDER[(idx + 1) % EXERCISE_ORDER.length]);
  }, [activeExerciseKey, selectExercise]);

  const setSelectedViewMode = useCallback((mode) => {
    setViewMode(mode);
    analyzerRef.current?.setViewMode(mode);
  }, []);

  const cycleViewMode = useCallback(() => {
    setViewMode((prev) => {
      const next = VIEW_MODES[(VIEW_MODES.indexOf(prev) + 1) % VIEW_MODES.length];
      analyzerRef.current?.setViewMode(next);
      return next;
    });
  }, []);

  const cycleOverlay = useCallback(() => {
    setOverlayMode((prev) => {
      const idx = OVERLAY_OPTIONS.findIndex((o) => o.id === prev);
      return OVERLAY_OPTIONS[(idx + 1) % OVERLAY_OPTIONS.length].id;
    });
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      voiceRef.current?.setEnabled(next);
      if (next) {
        voiceRef.current?.speak("Voice on", "voice_toggle", {
          force: true,
          interrupt: true,
        });
      }
      return next;
    });
  }, []);

  const togglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      voiceRef.current?.speak(next ? "Paused" : "Resumed", `pause_${next}`, {
        force: true,
        interrupt: true,
      });
      return next;
    });
  }, []);

  const handleReset = useCallback(() => {
    angleHistoryRef.current = [];
    completedNotifiedRef.current = false;
    sessionRepsRef.current = [];
    setRecentSetReps([]);
    setRestState(null);
    setCompletionOpen(false);
    setSummaryStats(null);
    setExtraRepsMode(false);
    setPaused(false);
    analyzerRef.current?.reset({ newExercise: activeExerciseKey, keepBackendCounter: true });
    voiceRef.current?.resetSession();
    setHud((prev) => ({
      ...prev,
      repCount: 0,
      setNumber: 1,
      repsInSet: 0,
      history: [],
      compensationIssues: [],
      priorityIssue: null,
      priorityCue: null,
      faultZones: [],
      progressPercent: 0,
      atTarget: false,
      phase: activeExerciseKey === "Squat" ? "STANDING" : "READY",
    }));
    showToast({
      id: Date.now(),
      title: "Counter reset",
      detail: "Starting fresh from Set 1",
      tone: "info",
    });
  }, [activeExerciseKey, showToast]);

  const extendRest = useCallback(() => {
    setRestState((prev) =>
      prev ? { ...prev, remaining: prev.remaining + 15, total: prev.total + 15 } : null
    );
  }, []);

  const skipRest = useCallback(() => {
    setRecentSetReps([]);
    setRestState((prev) => {
      if (prev) {
        voiceRef.current?.speak(
          `Set ${prev.nextSet}. Begin when ready.`,
          `skip_set_${prev.nextSet}`,
          { force: true, interrupt: true }
        );
      }
      return null;
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event) => {
      if (
        event.target?.tagName === "INPUT" ||
        event.target?.tagName === "SELECT" ||
        event.target?.tagName === "TEXTAREA"
      ) {
        return;
      }
      if (event.code === "Space" && status === "ready" && !completionOpen) {
        event.preventDefault();
        togglePause();
        return;
      }
      const k = event.key.toLowerCase();
      if (k === "a") cycleOverlay();
      else if (k === "m") cycleViewMode();
      else if (k === "v") toggleVoice();
      else if (k === "e") cycleExercise();
      else if (k === "d") setRailTab((t) => (t === "metrics" ? "guide" : "metrics"));
      else if (k === "s") setSettingsOpen((v) => !v);
      else if (k === "r") handleReset();
      else if (event.key === "Escape") {
        if (settingsOpen) setSettingsOpen(false);
        else if (pickerOpen) setPickerOpen(false);
        else onExit?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    completionOpen,
    cycleExercise,
    cycleOverlay,
    cycleViewMode,
    handleReset,
    onExit,
    pickerOpen,
    settingsOpen,
    status,
    togglePause,
    toggleVoice,
  ]);

  // Camera + MediaPipe PoseLandmarker loop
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
          // Ignore close errors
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

          const skipAnalysis =
            pausedRef.current || restingRef.current || completionRef.current;

          if (v && c && lm && analyzer && v.readyState >= 2 && v.videoWidth > 0) {
            if (skipAnalysis) {
              const ctx = c.getContext("2d");
              if (ctx) ctx.clearRect(0, 0, c.width, c.height);
            } else if (v.currentTime !== lastVideoTimeRef.current) {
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

              const { percent: progressPercent, atTarget } = computeRepProgress(
                exerciseKeyRef.current,
                frame.activePrimary
              );

              const ctx = c.getContext("2d");
              if (ctx) {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                drawPoseSkeleton({
                  ctx,
                  boxW: box.width,
                  boxH: box.height,
                  videoW: v.videoWidth,
                  videoH: v.videoHeight,
                  landmarks,
                  frame,
                  mirrored: mirroredRef.current,
                  overlayMode: overlayRef.current,
                  atTarget,
                });
              }

              const win = fpsWindowRef.current;
              win.push(nowMs);
              while (win.length > 0 && nowMs - win[0] > 1000) win.shift();

              angleHistoryRef.current.push(frame.activePrimary);
              if (angleHistoryRef.current.length > 60) angleHistoryRef.current.shift();

              const repJustFinished = Boolean(frame.newRepMetric);
              const targetRepsNow = targetRepsRef.current;
              const targetSetsNow = targetSetsRef.current;
              const totalGoalNow = targetSetsNow * targetRepsNow;

              if (repJustFinished) {
                const last = frame.lastRep;
                const issues = last?.compensation_issues || [];
                const repEntry = {
                  rom: last?.rom_degrees ?? 0,
                  issues,
                  clean: issues.length === 0,
                  category: last?.squat_depth_category || "Completed",
                  repNumber: frame.repCount,
                };
                sessionRepsRef.current.push(repEntry);
                setRecentSetReps((prev) => [...prev.slice(-(targetRepsNow - 1)), repEntry]);

                callbacksRef.current.onRepRecorded?.(frame.newRepMetric);

                if (repPulseTimerRef.current) clearTimeout(repPulseTimerRef.current);
                setRepPulse(true);
                repPulseTimerRef.current = setTimeout(() => setRepPulse(false), 380);

                showToast({
                  id: nowMs,
                  title: `Rep ${frame.repCount} · ${repEntry.category}`,
                  detail:
                    issues.length > 0
                      ? `${repEntry.rom}° ROM · ${issues[0]}`
                      : `${repEntry.rom}° ROM · Clean form`,
                  tone: issues.length > 0 ? "warn" : "good",
                });

                if (frame.allSetsComplete && !extraRepsRef.current) {
                  if (!completedNotifiedRef.current) {
                    completedNotifiedRef.current = true;
                    callbacksRef.current.onAllSetsComplete?.();
                  }
                  voiceRef.current?.speak(
                    "All sets complete. Great work.",
                    "all_complete",
                    { force: true, interrupt: true, nowMs }
                  );
                  setSummaryStats(buildSummaryStats(sessionRepsRef.current));
                  setCompletionOpen(true);
                } else if (
                  frame.repCount > 0 &&
                  frame.repCount % targetRepsNow === 0 &&
                  frame.repCount < totalGoalNow
                ) {
                  const finishedSet = Math.floor(frame.repCount / targetRepsNow);
                  voiceRef.current?.speak(
                    `Set ${finishedSet} complete. Rest for ${DEFAULT_REST_SECONDS} seconds.`,
                    `rest_${finishedSet}`,
                    { force: true, interrupt: true, nowMs }
                  );
                  setRestState({
                    completedSet: finishedSet,
                    nextSet: finishedSet + 1,
                    remaining: DEFAULT_REST_SECONDS,
                    total: DEFAULT_REST_SECONDS,
                  });
                } else {
                  voiceRef.current?.update(frame, nowMs);
                }
              } else {
                voiceRef.current?.update(frame, nowMs);
              }

              if (nowMs - lastUiUpdateRef.current >= 90 || repJustFinished) {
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
                  priorityIssue: frame.priorityIssue,
                  priorityCue: frame.priorityCue,
                  faultZones: frame.faultZones,
                  angularSpeedDegPerSec: frame.angularSpeedDegPerSec,
                  baselineReady: frame.baselineReady,
                  feedbackText: frame.feedbackText,
                  voiceCaption: voiceRef.current?.getCaption(nowMs) || null,
                  fps: win.length,
                  history: [...angleHistoryRef.current],
                  progressPercent,
                  atTarget,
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
  }, [modelVariant, retryCount, showToast]);

  const phaseLabel = PHASE_LABELS[hud.phase] || hud.phase;
  const displaySetReps = extraRepsMode
    ? hud.repCount - totalTargetReps
    : hud.repsInSet;
  const displayRingMax = extraRepsMode ? Math.max(10, displaySetReps + 1) : safeTargetReps;
  const activeTrackingLive =
    status === "ready" && !paused && !restState && !completionOpen;

  const topIssueSeverity = hud.priorityIssue
    ? ISSUE_META[hud.priorityIssue]?.severity || "warn"
    : null;
  const topBannerText = !hud.isConfident
    ? hud.feedbackText
    : hud.frontCalibrating
      ? `Hold still to calibrate… ${Math.round(hud.calibrationProgress * 100)}%`
      : hud.priorityCue || hud.feedbackText;

  const maxTimelineRom = summaryStats
    ? Math.max(60, ...summaryStats.timeline.map((r) => Number(r.rom) || 0))
    : 100;

  return (
    <div className="fixed inset-0 z-50 bg-[#070D17] text-white flex flex-col lg:flex-row overflow-hidden select-none">
      {/* LEFT / MAIN STAGE: Unobstructed Camera Feed */}
      <div className="relative flex-1 min-h-[54vh] lg:min-h-0 overflow-hidden bg-slate-950">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-cover transition-[filter] duration-300 ${
            mirrored ? "-scale-x-100" : ""
          } ${paused || restState || completionOpen ? "brightness-50 blur-[2px]" : ""}`}
        />

        {/* Soft edge vignette */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at center, transparent 54%, rgba(2,6,23,0.52) 100%)",
          }}
        />

        <FramingGuides visible={activeTrackingLive && !hud.isConfident} />

        {/* Live skeleton + anatomical fault highlights */}
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full pointer-events-none" />

        {/* Top-left subtle brand & status chip */}
        <div className="absolute top-3.5 left-3.5 z-20 inline-flex items-center gap-2 rounded-full bg-slate-950/60 border border-white/12 backdrop-blur-md px-3 py-1.5 text-[11px] font-semibold">
          <span
            className={`h-2 w-2 rounded-full ${
              !activeTrackingLive
                ? "bg-amber-400"
                : !hud.isConfident
                  ? "bg-slate-400"
                  : topIssueSeverity === "alert"
                    ? "bg-rose-400"
                    : topIssueSeverity === "warn"
                      ? "bg-amber-400"
                      : "bg-emerald-400"
            }`}
          />
          <span className="tracking-wide text-slate-100">Movexa Live</span>
          <span className="text-white/30">•</span>
          <span className="text-teal-300 font-bold">{hud.angleSource}</span>
        </div>

        {/* Top-center SINGLE Priority Coaching Cue Pill (readable from 10 ft) */}
        {activeTrackingLive && (
          <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-20 max-w-[min(92%,560px)] pt-9 sm:pt-0">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-4 sm:px-5 py-2 backdrop-blur-lg shadow-2xl transition-colors duration-200 ${
                !hud.isConfident || hud.frontCalibrating
                  ? "border-white/15 bg-slate-950/75 text-slate-100"
                  : topIssueSeverity === "alert"
                    ? "border-rose-400/50 bg-rose-950/85 text-rose-100"
                    : topIssueSeverity === "warn"
                      ? "border-amber-400/50 bg-amber-950/85 text-amber-100"
                      : "border-emerald-400/35 bg-slate-950/72 text-emerald-100"
              }`}
              role="status"
              aria-live="polite"
            >
              {topIssueSeverity ? (
                <AlertTriangle
                  size={16}
                  className={
                    topIssueSeverity === "alert"
                      ? "text-rose-300 shrink-0"
                      : "text-amber-300 shrink-0"
                  }
                />
              ) : hud.isConfident && !hud.frontCalibrating ? (
                <CheckCircle2 size={16} className="text-emerald-300 shrink-0" />
              ) : (
                <Activity size={15} className="text-teal-300 shrink-0" />
              )}
              <span className="text-xs sm:text-sm font-bold tracking-tight">
                {topBannerText}
              </span>
            </div>
            {hud.voiceCaption && (
              <p className="text-center text-[11px] text-teal-200/90 mt-1 drop-shadow">
                {hud.voiceCaption}
              </p>
            )}
          </div>
        )}

        {/* Top-right compact timer + close */}
        <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-1.5">
          <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-slate-950/60 border border-white/12 backdrop-blur-md px-3 py-1.5 text-[11px] font-mono text-slate-200 tabular-nums">
            {formatElapsed(elapsedSeconds)}
          </div>
          <button
            type="button"
            onClick={onExit}
            title="Close camera (pauses session, keeps unsaved reps)"
            aria-label="Close camera studio"
            className="rounded-full bg-slate-950/60 hover:bg-rose-500/30 border border-white/12 backdrop-blur-md p-2 text-slate-200 hover:text-rose-100 transition"
          >
            <X size={15} />
          </button>
        </div>

        {/* Rep-Completed Micro Toast */}
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[92%]">
          {repToast && activeTrackingLive && (
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 backdrop-blur-md shadow-xl text-xs font-bold ${
                repToast.tone === "good"
                  ? "border-emerald-300/35 bg-emerald-950/80 text-emerald-100"
                  : repToast.tone === "warn"
                    ? "border-amber-300/35 bg-amber-950/85 text-amber-100"
                    : "border-white/15 bg-slate-950/80 text-slate-100"
              }`}
            >
              {repToast.tone === "good" && <CheckCircle2 size={14} className="text-emerald-300" />}
              <span>{repToast.title}</span>
              <span className="font-medium opacity-80 hidden sm:inline">{repToast.detail}</span>
            </div>
          )}
        </div>

        {/* Bottom-center Minimal Control Dock */}
        <div
          ref={settingsRef}
          className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2"
        >
          {settingsOpen && (
            <div className="w-[286px] rounded-2xl border border-white/15 bg-slate-950/95 backdrop-blur-xl p-4 shadow-2xl space-y-3.5 text-xs mb-1">
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Camera Angle Mode
                </p>
                <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/5 p-1">
                  {VIEW_MODES.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSelectedViewMode(mode)}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                        viewMode === mode
                          ? "bg-teal-400 text-slate-950"
                          : "text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="movexa-pose-model"
                  className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block"
                >
                  Tracking Quality
                </label>
                <select
                  id="movexa-pose-model"
                  value={modelVariant}
                  onChange={(e) => setModelVariant(e.target.value)}
                  className="w-full rounded-xl bg-white/10 border border-white/10 text-white text-xs font-medium px-2.5 py-2 outline-none"
                >
                  {Object.values(POSE_MODEL_VARIANTS).map((m) => (
                    <option key={m.id} value={m.id} className="text-slate-900">
                      {m.label} ({m.sizeLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleReset}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 py-2 font-semibold text-slate-200 transition"
                >
                  <RotateCcw size={13} />
                  Reset Set
                </button>
                <button
                  type="button"
                  disabled={submitting || savingReps}
                  onClick={() => onFinishSession?.("INCOMPLETE")}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 py-2 font-semibold text-amber-200 transition disabled:opacity-50"
                >
                  <XCircle size={13} />
                  End Early
                </button>
              </div>

              <p className="text-[10px] leading-4 text-slate-400">
                Space pause • E exercise • A overlay • M view • V voice • D metrics • R reset • Esc close
              </p>
            </div>
          )}

          <div className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-slate-950/72 backdrop-blur-lg p-1.5 shadow-2xl">
            <button
              type="button"
              onClick={togglePause}
              disabled={status !== "ready" || completionOpen}
              title={paused ? "Resume (Space)" : "Pause (Space)"}
              aria-label={paused ? "Resume session" : "Pause session"}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 transition"
            >
              {paused ? <Play size={13} /> : <Pause size={13} />}
              <span className="hidden sm:inline">{paused ? "Resume" : "Pause"}</span>
            </button>

            <button
              type="button"
              onClick={toggleVoice}
              title="Toggle voice coach (V)"
              aria-label="Toggle voice coach"
              className={`rounded-full p-2 transition ${
                voiceEnabled
                  ? "bg-teal-500/25 text-teal-200 hover:bg-teal-500/35"
                  : "bg-white/10 text-slate-400 hover:bg-white/20"
              }`}
            >
              {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>

            <button
              type="button"
              onClick={cycleOverlay}
              title="Cycle skeleton overlay (A)"
              className="inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-semibold transition"
            >
              {overlayMode === "OFF" ? <EyeOff size={13} /> : <Eye size={13} />}
              {OVERLAY_OPTIONS.find((o) => o.id === overlayMode)?.label}
            </button>

            <button
              type="button"
              onClick={() => setMirrored((v) => !v)}
              title="Flip camera mirror"
              aria-label="Mirror camera"
              className={`rounded-full p-2 transition ${
                mirrored
                  ? "bg-white/15 text-teal-200"
                  : "bg-white/10 text-slate-400 hover:bg-white/20"
              }`}
            >
              <FlipHorizontal2 size={14} />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              title="Settings (S)"
              aria-label="Studio settings"
              aria-expanded={settingsOpen}
              className={`rounded-full p-2 transition ${
                settingsOpen
                  ? "bg-white/25 text-white"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              <Settings2 size={14} />
            </button>
          </div>
        </div>

        {/* Between-Set Rest Overlay */}
        {restState && !paused && !completionOpen && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-6">
            <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-slate-950/84 backdrop-blur-xl p-7 text-center shadow-2xl space-y-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-xs font-bold text-emerald-200">
                <Timer size={13} />
                Set {restState.completedSet} Complete
              </div>
              <div className="flex justify-center">
                <ProgressRing
                  value={restState.remaining}
                  max={restState.total}
                  size={132}
                  stroke={8}
                  color="#2DD4BF"
                >
                  <span className="text-3xl font-extrabold tabular-nums">
                    {formatElapsed(restState.remaining)}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-0.5">rest</span>
                </ProgressRing>
              </div>
              <p className="text-xs text-slate-300">
                Next up: <strong className="text-white">Set {restState.nextSet} of {safeTargetSets}</strong>
              </p>
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={extendRest}
                  className="rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 px-4 py-2 text-xs font-bold transition"
                >
                  +15s
                </button>
                <button
                  type="button"
                  onClick={skipRest}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 px-5 py-2 text-xs font-bold transition"
                >
                  <SkipForward size={14} />
                  Skip Rest
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pause Overlay */}
        {paused && !completionOpen && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-6">
            <div className="w-full max-w-xs rounded-3xl border border-white/15 bg-slate-950/88 backdrop-blur-xl p-7 text-center shadow-2xl space-y-5">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">Session Paused</h2>
                <p className="text-xs text-slate-400 mt-1">
                  {hud.repCount} of {totalTargetReps} reps • {formatElapsed(elapsedSeconds)}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={togglePause}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 py-2.5 text-sm font-bold transition"
                >
                  <Play size={15} />
                  Resume
                </button>
                <button
                  type="button"
                  disabled={submitting || savingReps}
                  onClick={() => onFinishSession?.("INCOMPLETE")}
                  className="rounded-xl border border-white/15 hover:bg-white/10 py-2 text-xs font-semibold text-slate-300 transition disabled:opacity-50"
                >
                  End Session Early
                </button>
              </div>
            </div>
          </div>
        )}

        {/* All-Sets Complete Clinical Summary Overlay */}
        {completionOpen && summaryStats && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-5 overflow-y-auto">
            <div className="w-full max-w-lg rounded-3xl border border-white/15 bg-slate-950/92 backdrop-blur-xl p-6 sm:p-7 shadow-2xl space-y-5">
              <div className="text-center space-y-1.5">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
                  <CheckCircle2 className="text-emerald-300" size={26} />
                </div>
                <h2 className="text-xl font-extrabold tracking-tight">Session Complete</h2>
                <p className="text-xs text-slate-300">
                  {safeTargetSets} sets of {exerciseMeta.displayName} finished.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Reps</p>
                  <p className="text-lg font-extrabold tabular-nums mt-0.5">{summaryStats.count}</p>
                </div>
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Avg ROM</p>
                  <p className="text-lg font-extrabold tabular-nums mt-0.5">{summaryStats.avgRom}°</p>
                </div>
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Form Score</p>
                  <p className="text-lg font-extrabold text-emerald-300 tabular-nums mt-0.5">
                    {summaryStats.cleanPct}%
                  </p>
                </div>
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Time</p>
                  <p className="text-lg font-extrabold tabular-nums mt-0.5">
                    {formatElapsed(elapsedSeconds)}
                  </p>
                </div>
              </div>

              {/* Per-rep ROM bar timeline */}
              {summaryStats.timeline.length > 0 && (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold text-slate-400">
                    <span>Rep-by-rep range of motion</span>
                    <span className="font-medium normal-case text-slate-300">
                      Green = clean · Amber = form note
                    </span>
                  </div>
                  <div className="flex items-end gap-1 h-14">
                    {summaryStats.timeline.map((r, i) => {
                      const pct = Math.max(18, Math.round(((Number(r.rom) || 0) / maxTimelineRom) * 100));
                      return (
                        <div
                          key={`${r.repNumber}-${i}`}
                          title={`Rep ${r.repNumber}: ${r.rom}° ROM${
                            r.issues.length ? ` — ${r.issues.join(", ")}` : " — Clean"
                          }`}
                          className={`flex-1 rounded-t-md transition-all ${
                            r.clean ? "bg-emerald-400/85" : "bg-amber-400/85"
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 text-xs">
                {summaryStats.topIssues.length === 0 ? (
                  <p className="text-emerald-200 font-medium text-center">
                    No unnecessary compensations detected across your sets.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Compensations to work on
                    </p>
                    {summaryStats.topIssues.map(([issue, cnt]) => (
                      <div key={issue} className="flex items-center justify-between text-slate-200">
                        <span>{issue}</span>
                        <span className="text-amber-300 font-semibold tabular-nums">
                          {cnt} {cnt === 1 ? "rep" : "reps"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={submitting || savingReps}
                  onClick={() => onFinishSession?.("COMPLETED")}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 py-3 text-sm font-bold transition disabled:opacity-50"
                >
                  <CheckCircle2 size={16} />
                  {submitting || savingReps ? "Saving…" : "Save & Complete Session"}
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExtraRepsMode(true);
                      setCompletionOpen(false);
                    }}
                    className="flex-1 rounded-xl border border-white/15 hover:bg-white/10 py-2 text-xs font-semibold text-slate-200 transition"
                  >
                    Do Extra Reps
                  </button>
                  {unsavedCount > 0 && (
                    <button
                      type="button"
                      disabled={savingReps || submitting}
                      onClick={onSaveReps}
                      className="flex-1 rounded-xl border border-white/15 hover:bg-white/10 py-2 text-xs font-semibold text-slate-200 transition disabled:opacity-50"
                    >
                      Save Reps Only
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {status === "loading" && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm">
            <div className="text-center space-y-3 px-6 max-w-sm">
              <RefreshCw className="mx-auto animate-spin text-teal-300" size={30} />
              <p className="text-sm font-bold">Starting Movexa AI Coach…</p>
              <p className="text-xs text-slate-400 leading-5">
                Pose tracking runs privately in your browser — camera video is never uploaded or saved.
              </p>
            </div>
          </div>
        )}

        {/* Error Overlay */}
        {status === "error" && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/94 p-6">
            <div className="max-w-md w-full rounded-3xl border border-rose-400/25 bg-slate-900 p-7 text-center space-y-4 shadow-2xl">
              <AlertCircle className="mx-auto text-rose-400" size={32} />
              <h2 className="text-base font-bold">Camera Could Not Start</h2>
              <p className="text-xs text-slate-300 leading-5">{errorMessage}</p>
              <div className="flex justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setRetryCount((n) => n + 1)}
                  className="rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 px-5 py-2 text-xs font-bold transition"
                >
                  Retry Camera
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  className="rounded-xl border border-white/20 px-5 py-2 text-xs font-semibold text-white hover:bg-white/10 transition"
                >
                  Back
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* RIGHT COACHING RAIL (clean, zero obstruction over the patient's body) */}
      <aside className="w-full lg:w-[348px] shrink-0 bg-[#0C1424] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col max-h-[46vh] lg:max-h-none">
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Exercise Picker Header */}
          <div ref={pickerRef} className="relative">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-teal-300">
              Movexa AI Coach
            </p>
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className="mt-0.5 w-full flex items-center justify-between gap-2 text-left group"
              aria-expanded={pickerOpen}
              aria-haspopup="listbox"
            >
              <span className="text-lg font-extrabold tracking-tight text-white group-hover:text-teal-200 transition truncate">
                {exerciseMeta.displayName}
              </span>
              <ChevronDown
                size={16}
                className={`shrink-0 text-slate-400 transition-transform ${
                  pickerOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {exerciseMeta.viewHint} • Private on-device analysis
            </p>

            {pickerOpen && (
              <div
                role="listbox"
                aria-label="Choose exercise"
                className="absolute left-0 right-0 top-full mt-2 z-40 rounded-2xl border border-white/15 bg-slate-900/98 p-1.5 shadow-2xl space-y-0.5 max-h-64 overflow-y-auto"
              >
                {EXERCISE_ORDER.map((name) => {
                  const meta = getExerciseMeta(name);
                  const selected = name === activeExerciseKey;
                  return (
                    <button
                      key={name}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => selectExercise(name)}
                      className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                        selected
                          ? "bg-teal-500/20 text-teal-200"
                          : "text-slate-200 hover:bg-white/10"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{name}</p>
                        <p className="text-[10px] text-slate-400 truncate">{meta.viewHint}</p>
                      </div>
                      {selected && <Check size={14} className="shrink-0 text-teal-300" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Hero Rep & Set Progress */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-3.5">
            <div className="flex items-center gap-4">
              <ProgressRing
                value={displaySetReps}
                max={displayRingMax}
                size={84}
                stroke={7}
                color={hud.atTarget ? "#34D399" : "#2DD4BF"}
                pulse={repPulse}
              >
                <span className="text-2xl font-extrabold leading-none tabular-nums">
                  {displaySetReps}
                </span>
                <span className="text-[10px] font-medium text-slate-400 tabular-nums mt-0.5">
                  {extraRepsMode ? "extra" : `of ${safeTargetReps}`}
                </span>
              </ProgressRing>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {extraRepsMode ? "Bonus Set" : `Set ${hud.setNumber} of ${safeTargetSets}`}
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {hud.repCount}/{totalTargetReps} total
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-400/15 px-2.5 py-0.5 text-[11px] font-bold text-teal-200">
                    <Activity size={11} />
                    {phaseLabel}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {formatElapsed(elapsedSeconds)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 tabular-nums">
                  {exerciseMeta.primaryLabel}:{" "}
                  <strong className="text-white">
                    {hud.activePrimary !== null ? `${Math.round(hud.activePrimary)}°` : "—"}
                  </strong>
                  {hud.trunkAngle !== null ? (
                    <span className="text-slate-400"> • Back {Math.round(hud.trunkAngle)}°</span>
                  ) : null}
                </p>
              </div>
            </div>

            {/* Live Target Depth Gauge */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                <span className="text-slate-400">Target Range</span>
                <span
                  className={`tabular-nums ${
                    hud.atTarget ? "text-emerald-300" : "text-slate-200"
                  }`}
                >
                  {hud.atTarget ? "Target reached" : `${hud.progressPercent}%`}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-150 ${
                    hud.atTarget ? "bg-emerald-400" : "bg-teal-400"
                  }`}
                  style={{ width: `${hud.progressPercent}%` }}
                />
              </div>
            </div>

            {/* Current Set Rep Dots */}
            {!extraRepsMode && safeTargetReps <= 20 && (
              <div className="flex items-center gap-1.5 pt-0.5" aria-label="Current set progress">
                {Array.from({ length: safeTargetReps }).map((_, idx) => {
                  const rep = recentSetReps[idx];
                  return (
                    <span
                      key={idx}
                      className={`h-2 flex-1 rounded-full transition-colors ${
                        !rep
                          ? "bg-white/10"
                          : rep.clean
                            ? "bg-emerald-400"
                            : "bg-amber-400"
                      }`}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Toggleable Form Guide / Live Biomechanics Metrics */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/10">
              <button
                type="button"
                onClick={() => setRailTab("guide")}
                className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                  railTab === "guide"
                    ? "bg-white/15 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Form Guide
              </button>
              <button
                type="button"
                onClick={() => setRailTab("metrics")}
                className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                  railTab === "metrics"
                    ? "bg-white/15 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Live Angles
              </button>
            </div>

            {railTab === "guide" ? (
              <ExerciseGuideDiagram exerciseKey={activeExerciseKey} />
            ) : (
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-2.5">
                <AngleSparkline values={hud.history} />
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] font-mono text-slate-300 tabular-nums">
                  <div>Primary: {hud.activePrimary !== null ? `${Math.round(hud.activePrimary)}°` : "—"}</div>
                  <div>Secondary: {hud.activeSecondary !== null ? `${Math.round(hud.activeSecondary)}°` : "—"}</div>
                  <div>Back lean: {hud.trunkAngle !== null ? `${Math.round(hud.trunkAngle)}°` : "—"}</div>
                  <div>Speed: {hud.angularSpeedDegPerSec}°/s</div>
                  <div>L vis: {(hud.leftVisAvg * 100).toFixed(0)}%</div>
                  <div>R vis: {(hud.rightVisAvg * 100).toFixed(0)}%</div>
                  <div>Side: {hud.selectedSide || "—"}</div>
                  <div>FPS: {hud.fps}</div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Rail Footer Action */}
        <div className="p-3.5 sm:p-4 border-t border-white/10 bg-[#09101D] flex items-center gap-2">
          {unsavedCount > 0 && (
            <button
              type="button"
              disabled={savingReps || submitting}
              onClick={onSaveReps}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3.5 py-2.5 text-xs font-bold text-white disabled:opacity-50 transition"
            >
              <Save size={14} />
              {savingReps ? "Saving…" : `Save (${unsavedCount})`}
            </button>
          )}
          <button
            type="button"
            disabled={submitting || savingReps}
            onClick={() => onFinishSession?.("COMPLETED")}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 py-2.5 px-4 text-xs sm:text-sm font-bold disabled:opacity-50 transition"
          >
            <CheckCircle2 size={15} />
            {unsavedCount > 0 ? "Save & Finish" : "Finish Session"}
          </button>
        </div>
      </aside>
    </div>
  );
}