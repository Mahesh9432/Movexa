/**
 * Movexa AI Movement Analysis Engine — runs locally in the browser via MediaPipe Pose.
 *
 * Includes:
 * - 2D/3D joint angle math       (atan2(norm(cross), dot))
 * - Trunk vertical inclination   (2D/3D upright lean tracking)
 * - Adaptive angle smoother      (median despike + velocity-aware EMA)
 * - Landmark confidence gating   (visibility + finite coordinate checks)
 * - Front-view depth estimator   (median standing baseline + hybrid 2D/3D)
 * - Compensation detector        (forward lean, asymmetry, hip hinge)
 * - Squat state machine          (depth categories + hip-drop/flexion checks)
 * - Multi-exercise analyzer      (6 upper/lower rehab exercises + side hysteresis)
 * - Browser voice coach          (Web Speech API cues with cooldowns)
 */

export const BODY_CONNECTIONS = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [27, 29],
  [29, 31],
  [27, 31],
  [24, 26],
  [26, 28],
  [28, 30],
  [30, 32],
  [28, 32],
];

// MediaPipe Pose Landmarker float16 bundles (defaults to Lite for smooth real-time FPS).
export const POSE_MODEL_VARIANTS = {
  lite: {
    id: "lite",
    label: "Fast (Lite — Recommended)",
    shortLabel: "Lite",
    sizeLabel: "~5.5 MB",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
    description: "Lightweight model for smooth real-time tracking on laptops and tablets.",
  },
  full: {
    id: "full",
    label: "Balanced (Full)",
    shortLabel: "Full",
    sizeLabel: "~9 MB",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
    description: "Higher model capacity with slightly slower browser FPS.",
  },
  heavy: {
    id: "heavy",
    label: "Accurate (Heavy)",
    shortLabel: "Heavy",
    sizeLabel: "~30 MB",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task",
    description: "Largest model; best on strong desktop GPUs.",
  },
};

export const EXERCISE_ORDER = [
  "Squat",
  "Shoulder Abduction",
  "Shoulder Flexion",
  "Overhead Press",
  "Elbow Flexion",
  "Knee Extension",
  "Hip Abduction",
];

// Exercise configuration registry.
// Thresholds are provisional prototype values pending clinical validation.
export const EXERCISE_REGISTRY = {
  "Shoulder Abduction": {
    displayName: "Shoulder Abduction",
    shortLabel: "SHOULDER ABD",
    group: "upper",
    viewHint: "Face camera",
    direction: "raise",
    restThreshold: 25.0,
    startThreshold: 32.0,
    targetThreshold: 85.0,
    minRomDegrees: 50.0,
    validMin: 0.0,
    validMax: 180.0,
    primaryLeftLabel: "LEFT SHOULDER",
    primaryRightLabel: "RIGHT SHOULDER",
    secondaryLabel: "ELBOW ANGLE",
    barRange: [0.0, 160.0],
    secondaryRange: [90.0, 180.0],
    asymmetryLabel: "Arm Asymmetry",
    asymmetryThreshold: 15.0,
    elbowBendThreshold: 148.0,
    maxBackLean: 14.0,
    maxBackDelta: 10.0,
    maxLateralLean: 11.0,
    maxSpeedDegPerSec: 115.0,
    checkShrug: true,
    expectedPlane: "frontal",
    use3dInFront: false,
    primaryTriplets: [
      [23, 11, 13],
      [24, 12, 14],
    ],
    secondaryTriplets: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    raiseCue: "Raise arms out to sides",
    peakCue: "Good height — hold briefly",
    returnCue: "Lower slowly",
    restCue: "Stand tall, arms relaxed",
    highCategory: ["Full Abduction", 120.0, "Target Raise"],
  },
  "Shoulder Flexion": {
    displayName: "Shoulder Flexion",
    shortLabel: "SHOULDER FLEX",
    group: "upper",
    viewHint: "Side or front view",
    direction: "raise",
    restThreshold: 28.0,
    startThreshold: 36.0,
    targetThreshold: 90.0,
    minRomDegrees: 50.0,
    validMin: 0.0,
    validMax: 180.0,
    primaryLeftLabel: "LEFT SHOULDER",
    primaryRightLabel: "RIGHT SHOULDER",
    secondaryLabel: "ELBOW ANGLE",
    barRange: [0.0, 170.0],
    secondaryRange: [90.0, 180.0],
    asymmetryLabel: "Arm Asymmetry",
    asymmetryThreshold: 16.0,
    elbowBendThreshold: 150.0,
    maxBackLean: 16.0,
    maxBackDelta: 10.0,
    maxLateralLean: 11.0,
    maxSpeedDegPerSec: 115.0,
    checkShrug: true,
    expectedPlane: "sagittal",
    use3dInFront: false,
    primaryTriplets: [
      [23, 11, 13],
      [24, 12, 14],
    ],
    secondaryTriplets: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    raiseCue: "Lift arm forward smoothly",
    peakCue: "Good reach — keep ribs down",
    returnCue: "Lower with control",
    restCue: "Stand tall, arms at side",
    highCategory: ["Overhead Flexion", 140.0, "Target Flexion"],
  },
  "Overhead Press": {
    displayName: "Overhead Press",
    shortLabel: "OH PRESS",
    group: "upper",
    viewHint: "Face camera",
    direction: "raise",
    restThreshold: 100.0,
    startThreshold: 112.0,
    targetThreshold: 148.0,
    minRomDegrees: 40.0,
    validMin: 20.0,
    validMax: 180.0,
    primaryLeftLabel: "LEFT SHOULDER",
    primaryRightLabel: "RIGHT SHOULDER",
    secondaryLabel: "ELBOW ANGLE",
    barRange: [60.0, 180.0],
    secondaryRange: [60.0, 180.0],
    asymmetryLabel: "Arm Asymmetry",
    asymmetryThreshold: 15.0,
    elbowBendThreshold: null,
    maxBackLean: 15.0,
    maxBackDelta: 10.0,
    maxLateralLean: 11.0,
    maxSpeedDegPerSec: 130.0,
    checkShrug: true,
    use3dInFront: false,
    primaryTriplets: [
      [23, 11, 13],
      [24, 12, 14],
    ],
    secondaryTriplets: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    raiseCue: "Press evenly overhead",
    peakCue: "Full lockout",
    returnCue: "Lower to shoulders",
    restCue: "Ready to press",
    highCategory: ["Full Press", 162.0, "Target Press"],
  },
  "Elbow Flexion": {
    displayName: "Elbow Flexion",
    shortLabel: "ELBOW FLEX",
    group: "upper",
    viewHint: "Side or front view",
    direction: "lower",
    restThreshold: 145.0,
    startThreshold: 135.0,
    targetThreshold: 55.0,
    minRomDegrees: 65.0,
    validMin: 15.0,
    validMax: 180.0,
    primaryLeftLabel: "LEFT ELBOW",
    primaryRightLabel: "RIGHT ELBOW",
    secondaryLabel: "SHOULDER ANGLE",
    barRange: [30.0, 180.0],
    secondaryRange: [0.0, 90.0],
    asymmetryLabel: "Arm Asymmetry",
    asymmetryThreshold: 14.0,
    elbowBendThreshold: null,
    maxBackLean: 14.0,
    maxBackDelta: 10.0,
    maxLateralLean: 10.0,
    maxSpeedDegPerSec: 140.0,
    maxShoulderSwing: 32.0,
    checkShrug: true,
    use3dInFront: false,
    primaryTriplets: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    secondaryTriplets: [
      [23, 11, 13],
      [24, 12, 14],
    ],
    raiseCue: "Curl smoothly — elbows pinned",
    peakCue: "Good flexion",
    returnCue: "Lower with control",
    restCue: "Arm straight at side",
    highCategory: ["Full Flexion", 45.0, "Normal Flexion"],
  },
  "Knee Extension": {
    displayName: "Knee Extension",
    shortLabel: "KNEE EXT",
    group: "lower",
    viewHint: "Side view recommended",
    direction: "raise",
    restThreshold: 115.0,
    startThreshold: 124.0,
    targetThreshold: 155.0,
    minRomDegrees: 36.0,
    validMin: 35.0,
    validMax: 180.0,
    primaryLeftLabel: "LEFT KNEE",
    primaryRightLabel: "RIGHT KNEE",
    secondaryLabel: "HIP ANGLE",
    barRange: [60.0, 180.0],
    secondaryRange: [60.0, 180.0],
    asymmetryLabel: "Leg Asymmetry",
    asymmetryThreshold: 18.0,
    elbowBendThreshold: null,
    maxBackLean: 22.0,
    maxBackDelta: 12.0,
    maxLateralLean: 14.0,
    maxSpeedDegPerSec: 130.0,
    checkHipLift: true,
    use3dInFront: false,
    primaryTriplets: [
      [23, 25, 27],
      [24, 26, 28],
    ],
    secondaryTriplets: [
      [11, 23, 25],
      [12, 24, 26],
    ],
    raiseCue: "Extend knee fully",
    peakCue: "Full extension — hold",
    returnCue: "Lower slowly",
    restCue: "Start seated/bent",
    highCategory: ["Full Extension", 166.0, "Target Extension"],
  },
  "Hip Abduction": {
    displayName: "Hip Abduction",
    shortLabel: "HIP ABD",
    group: "lower",
    viewHint: "Face camera",
    direction: "raise",
    restThreshold: 12.0,
    startThreshold: 16.0,
    targetThreshold: 30.0,
    minRomDegrees: 16.0,
    validMin: 0.0,
    validMax: 90.0,
    primaryLeftLabel: "LEFT HIP ABD",
    primaryRightLabel: "RIGHT HIP ABD",
    secondaryLabel: "KNEE ANGLE",
    barRange: [0.0, 55.0],
    secondaryRange: [120.0, 180.0],
    asymmetryLabel: null,
    asymmetryThreshold: null,
    elbowBendThreshold: null,
    maxBackLean: 14.0,
    maxBackDelta: 10.0,
    maxLateralLean: 10.0,
    maxSpeedDegPerSec: 75.0,
    minKneeStraight: 155.0,
    checkHipHike: true,
    use3dInFront: false,
    mode: "leg_from_vertical",
    primaryTriplets: [
      [23, 25, 27],
      [24, 26, 28],
    ],
    secondaryTriplets: [
      [23, 25, 27],
      [24, 26, 28],
    ],
    raiseCue: "Lift leg out smoothly",
    peakCue: "Good lift — torso tall",
    returnCue: "Lower with control",
    restCue: "Stand tall, legs together",
    highCategory: ["Full Abduction", 40.0, "Target Abduction"],
  },
};

export const ISSUE_META = {
  "Excessive Forward Lean": {
    priority: 1,
    zone: "trunk",
    severity: "alert",
    cue: "Lift your chest — keep back tall",
    voice: "Chest up",
  },
  "Trunk Lean": {
    priority: 1,
    zone: "trunk",
    severity: "alert",
    cue: "Keep your back upright (avoid arching)",
    voice: "Keep back straight",
  },
  "Lateral Trunk Lean": {
    priority: 2,
    zone: "trunk",
    severity: "alert",
    cue: "Keep your torso centered over your hips",
    voice: "Stay centered",
  },
  "Knee Valgus": {
    priority: 2,
    zone: "knee",
    severity: "alert",
    cue: "Press knees gently outward over toes",
    voice: "Knees out",
  },
  "Shoulder Shrug": {
    priority: 3,
    zone: "shoulder",
    severity: "warn",
    cue: "Relax your shoulders away from your ears",
    voice: "Relax shoulders",
  },
  "Hip Hinge (Bend Knees)": {
    priority: 3,
    zone: "hip",
    severity: "warn",
    cue: "Bend your knees as you lower",
    voice: "Bend knees",
  },
  "Elbow Bend": {
    priority: 4,
    zone: "elbow",
    severity: "warn",
    cue: "Straighten your elbow as you lift",
    voice: "Straighten elbow",
  },
  "Shoulder Swinging": {
    priority: 4,
    zone: "shoulder",
    severity: "warn",
    cue: "Keep your upper arm tucked still",
    voice: "Keep elbow still",
  },
  "Knee Bend": {
    priority: 4,
    zone: "knee",
    severity: "warn",
    cue: "Keep your lifted leg straight",
    voice: "Keep knee straight",
  },
  "Hip Hike": {
    priority: 4,
    zone: "hip",
    severity: "warn",
    cue: "Keep your pelvis level",
    voice: "Level your hips",
  },
  "Hip Lift": {
    priority: 4,
    zone: "hip",
    severity: "warn",
    cue: "Keep your thigh resting steady",
    voice: "Keep hip steady",
  },
  "Hip Shift": {
    priority: 5,
    zone: "hip",
    severity: "warn",
    cue: "Center weight between both feet",
    voice: "Center your weight",
  },
  "Hip Asymmetry": {
    priority: 5,
    zone: "hip",
    severity: "warn",
    cue: "Level both hips",
    voice: "Level your hips",
  },
  "Asymmetrical Squat": {
    priority: 5,
    zone: "knee",
    severity: "warn",
    cue: "Balance both legs evenly",
    voice: "Balance both legs",
  },
  "Arm Asymmetry": {
    priority: 5,
    zone: "arms",
    severity: "warn",
    cue: "Raise both arms evenly",
    voice: "Balance both arms",
  },
  "Leg Asymmetry": {
    priority: 5,
    zone: "knee",
    severity: "warn",
    cue: "Extend both legs evenly",
    voice: "Balance both legs",
  },
  "Torso Rotation": {
    priority: 6,
    zone: "trunk",
    severity: "warn",
    cue: "Keep your chest facing forward",
    voice: "Don't twist torso",
  },
  "Arm Drifting Out": {
    priority: 6,
    zone: "arms",
    severity: "warn",
    cue: "Keep your arm moving straight in front",
    voice: "Keep arm in front",
  },
  "Arm Drifting Forward": {
    priority: 6,
    zone: "arms",
    severity: "warn",
    cue: "Lift your arm straight out to the side",
    voice: "Lift out to side",
  },
  "Too Fast / Momentum": {
    priority: 7,
    zone: "pace",
    severity: "warn",
    cue: "Slow down — avoid swinging with momentum",
    voice: "Move slower",
  },
};

export const ISSUE_PROMPTS = Object.fromEntries(
  Object.entries(ISSUE_META).map(([k, v]) => [k, v.voice])
);

export const EXERCISE_CHECKLISTS = {
  "Shoulder Flexion": [
    { id: "trunk", label: "Back upright", issues: ["Trunk Lean", "Lateral Trunk Lean", "Torso Rotation"] },
    { id: "elbow", label: "Elbows straight", issues: ["Elbow Bend"] },
    { id: "shoulder", label: "Shoulders relaxed", issues: ["Shoulder Shrug"] },
    { id: "path", label: "Arm straight ahead", issues: ["Arm Drifting Out", "Arm Asymmetry"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
  "Shoulder Abduction": [
    { id: "trunk", label: "Torso upright", issues: ["Trunk Lean", "Lateral Trunk Lean", "Torso Rotation"] },
    { id: "elbow", label: "Elbows straight", issues: ["Elbow Bend"] },
    { id: "shoulder", label: "Shoulders relaxed", issues: ["Shoulder Shrug"] },
    { id: "path", label: "Arms out to side", issues: ["Arm Drifting Forward", "Arm Asymmetry"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
  "Overhead Press": [
    { id: "trunk", label: "No back arch", issues: ["Trunk Lean", "Lateral Trunk Lean", "Torso Rotation"] },
    { id: "shoulder", label: "Shoulders down", issues: ["Shoulder Shrug"] },
    { id: "symmetry", label: "Even press", issues: ["Arm Asymmetry"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
  "Elbow Flexion": [
    { id: "trunk", label: "Torso still", issues: ["Trunk Lean", "Lateral Trunk Lean", "Torso Rotation"] },
    { id: "swing", label: "Upper arm pinned", issues: ["Shoulder Swinging"] },
    { id: "shoulder", label: "Shoulders relaxed", issues: ["Shoulder Shrug"] },
    { id: "symmetry", label: "Even curl", issues: ["Arm Asymmetry"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
  "Knee Extension": [
    { id: "trunk", label: "Back supported", issues: ["Trunk Lean", "Lateral Trunk Lean"] },
    { id: "hip", label: "Thigh stays down", issues: ["Hip Lift"] },
    { id: "symmetry", label: "Even extension", issues: ["Leg Asymmetry"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
  "Hip Abduction": [
    { id: "trunk", label: "No side lean", issues: ["Trunk Lean", "Lateral Trunk Lean"] },
    { id: "hip", label: "Pelvis level", issues: ["Hip Hike"] },
    { id: "knee", label: "Knee straight", issues: ["Knee Bend"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
  Squat: [
    { id: "trunk", label: "Chest upright", issues: ["Excessive Forward Lean", "Hip Hinge (Bend Knees)"] },
    { id: "valgus", label: "Knees aligned", issues: ["Knee Valgus"] },
    { id: "balance", label: "Balanced legs", issues: ["Asymmetrical Squat"] },
    { id: "hips", label: "Level hips", issues: ["Hip Asymmetry", "Hip Shift"] },
    { id: "pace", label: "Controlled pace", issues: ["Too Fast / Momentum"] },
  ],
};

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function round2(value) {
  return value === null || value === undefined || !Number.isFinite(value)
    ? null
    : Math.round(value * 100) / 100;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function midpoint(p1, p2) {
  const dim = Math.min(p1.length, p2.length);
  const out = new Array(dim);
  for (let i = 0; i < dim; i += 1) {
    out[i] = (p1[i] + p2[i]) * 0.5;
  }
  return out;
}

function verticalTiltDeg(origin, target) {
  const dx = target[0] - origin[0];
  const dy = target[1] - origin[1];
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) {
    return null;
  }
  return (Math.atan2(Math.abs(dx), Math.max(1e-6, Math.abs(dy))) * 180) / Math.PI;
}

/**
 * Exact port of angle_calculator.py.
 * Supports 2D ([x, y]) and 3D ([x, y, z]) points using atan2(norm(cross), dot).
 */
export function calculateAngle(pointA, pointB, pointC) {
  if (!pointA || !pointB || !pointC) return null;
  const dim = Math.min(pointA.length, pointB.length, pointC.length);
  if (dim !== 2 && dim !== 3) return null;

  for (let i = 0; i < dim; i += 1) {
    if (
      !Number.isFinite(pointA[i]) ||
      !Number.isFinite(pointB[i]) ||
      !Number.isFinite(pointC[i])
    ) {
      return null;
    }
  }

  const v1 = new Array(dim);
  const v2 = new Array(dim);
  for (let i = 0; i < dim; i += 1) {
    v1[i] = pointA[i] - pointB[i];
    v2[i] = pointC[i] - pointB[i];
  }

  let dot;
  let crossNorm;

  if (dim === 2) {
    if (Math.hypot(v1[0], v1[1]) === 0 || Math.hypot(v2[0], v2[1]) === 0) {
      return null;
    }
    dot = v1[0] * v2[0] + v1[1] * v2[1];
    crossNorm = Math.abs(v1[0] * v2[1] - v1[1] * v2[0]);
  } else {
    if (
      Math.hypot(v1[0], v1[1], v1[2]) === 0 ||
      Math.hypot(v2[0], v2[1], v2[2]) === 0
    ) {
      return null;
    }
    dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    const cx = v1[1] * v2[2] - v1[2] * v2[1];
    const cy = v1[2] * v2[0] - v1[0] * v2[2];
    const cz = v1[0] * v2[1] - v1[1] * v2[0];
    crossNorm = Math.hypot(cx, cy, cz);
  }

  if (!Number.isFinite(dot) || !Number.isFinite(crossNorm)) return null;
  return (Math.atan2(crossNorm, dot) * 180) / Math.PI;
}

/**
 * Exact port of trunk_angle_calculator.py.
 * Returns trunk inclination from vertical (0 = upright) in degrees.
 */
export function calculateTrunkAngle(shoulder, hip) {
  if (!shoulder || !hip) return null;
  const dim = Math.min(shoulder.length, hip.length);
  if (dim !== 2 && dim !== 3) return null;

  for (let i = 0; i < dim; i += 1) {
    if (!Number.isFinite(shoulder[i]) || !Number.isFinite(hip[i])) return null;
  }

  const dx = shoulder[0] - hip[0];
  const dy = shoulder[1] - hip[1];
  const horizontal =
    dim === 3 ? Math.hypot(dx, shoulder[2] - hip[2]) : Math.abs(dx);
  const vertical = Math.abs(dy);

  if (horizontal === 0 && vertical === 0) return null;
  return round2((Math.atan2(horizontal, vertical) * 180) / Math.PI);
}

/**
 * Exact port of angle_smoother.py.
 * Median despike filter + velocity-aware adaptive EMA; resets cleanly on dropouts.
 */
export function createAngleSmoother({
  windowSize = 5,
  minAlpha = 0.22,
  maxAlpha = 0.8,
  speedScale = 12.0,
  medianWindow = 3,
} = {}) {
  if (windowSize < 1) {
    throw new Error("windowSize must be at least 1");
  }
  const safeMinAlpha = clamp(minAlpha, 0.01, 1.0);
  const safeMaxAlpha = clamp(maxAlpha, safeMinAlpha, 1.0);
  const safeSpeedScale = Math.max(1e-6, speedScale);
  const safeMedianWindow = Math.max(1, medianWindow);

  let medianBuf = [];
  let smoothed = null;

  const reset = () => {
    medianBuf = [];
    smoothed = null;
  };

  const smooth = (angle) => {
    if (angle === null || angle === undefined || !Number.isFinite(angle)) {
      reset();
      return null;
    }

    const val = Number(angle);
    medianBuf.push(val);
    if (medianBuf.length > safeMedianWindow) {
      medianBuf.shift();
    }
    const sorted = [...medianBuf].sort((a, b) => a - b);
    const despiked = sorted[Math.floor(sorted.length / 2)];

    if (smoothed === null) {
      smoothed = despiked;
      return smoothed;
    }

    const delta = Math.abs(despiked - smoothed);
    const t = Math.min(1.0, delta / safeSpeedScale);
    const alpha = safeMinAlpha + (safeMaxAlpha - safeMinAlpha) * t;
    smoothed = alpha * despiked + (1.0 - alpha) * smoothed;
    return smoothed;
  };

  return { smooth, reset };
}

/**
 * Exact port of confidence_checker.py.
 */
export function checkLandmarks(
  landmarks,
  requiredIndices,
  visibilityThreshold = 0.5
) {
  if (!landmarks || !requiredIndices || requiredIndices.length === 0) {
    return false;
  }

  for (const index of requiredIndices) {
    if (index < 0 || index >= landmarks.length) return false;
    const lm = landmarks[index];
    if (!lm) return false;
    const vis = lm.visibility;
    if (vis === null || vis === undefined || !Number.isFinite(vis)) {
      return false;
    }
    if (vis < visibilityThreshold) return false;
    if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  }

  return true;
}

/**
 * Exact port of front_view_estimator.py.
 * Uses calibrated 2D vertical projection for knee lockout + 3D world landmarks for hip/back.
 */
export function createFrontViewEstimator({ calibrationFrames = 10 } = {}) {
  let leftThighSamples = [];
  let rightThighSamples = [];
  let leftShinSamples = [];
  let rightShinSamples = [];
  let torsoSamples = [];
  let hipYSamples = [];

  let baseLeftThigh = null;
  let baseRightThigh = null;
  let baseLeftShin = null;
  let baseRightShin = null;
  let baseTorso = null;
  let baseHipY = null;
  let calibrated = false;

  const reset = () => {
    leftThighSamples = [];
    rightThighSamples = [];
    leftShinSamples = [];
    rightShinSamples = [];
    torsoSamples = [];
    hipYSamples = [];
    baseLeftThigh = null;
    baseRightThigh = null;
    baseLeftShin = null;
    baseRightShin = null;
    baseTorso = null;
    baseHipY = null;
    calibrated = false;
  };

  const activeBaseThigh = () => {
    const vals = [baseLeftThigh, baseRightThigh].filter((v) => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 1.0;
  };

  const scaleFactor = (currShin, baseShin, low = 0.82, high = 1.18) => {
    if (currShin === null || baseShin === null || baseShin < 10.0) return 1.0;
    return clamp(currShin / baseShin, low, high);
  };

  const detectView = (floatPoints, currentView = "SIDE", visibilityOk = true) => {
    if (!visibilityOk || !floatPoints) return currentView;
    const shW = Math.abs(floatPoints[11][0] - floatPoints[12][0]);
    const midShY = 0.5 * (floatPoints[11][1] + floatPoints[12][1]);
    const midHpY = 0.5 * (floatPoints[23][1] + floatPoints[24][1]);
    const torsoH = Math.abs(midHpY - midShY);
    if (torsoH < 10.0) return currentView;

    const ratio = shW / torsoH;
    if (currentView === "FRONT") {
      return ratio < 0.38 ? "SIDE" : "FRONT";
    }
    return ratio >= 0.45 ? "FRONT" : "SIDE";
  };

  const isUprightCandidate = (floatPoints, leftOk, rightOk, trunkOk) => {
    if (!(leftOk || rightOk) || !trunkOk) return false;
    const midShY = 0.5 * (floatPoints[11][1] + floatPoints[12][1]);
    const midHpY = 0.5 * (floatPoints[23][1] + floatPoints[24][1]);
    if (midHpY - midShY < 20.0) return false;

    for (const [ok, [hp, kn, ak]] of [
      [leftOk, [23, 25, 27]],
      [rightOk, [24, 26, 28]],
    ]) {
      if (!ok) continue;
      const thigh = floatPoints[kn][1] - floatPoints[hp][1];
      const shin = floatPoints[ak][1] - floatPoints[kn][1];
      if (thigh < 15.0 || shin < 15.0) return false;
      if (thigh / Math.max(1.0, shin) < 0.62) return false;
    }

    return true;
  };

  const updateCalibration = (floatPoints, leftOk, rightOk, trunkOk) => {
    if (!isUprightCandidate(floatPoints, leftOk, rightOk, trunkOk)) {
      return false;
    }

    const midShY = 0.5 * (floatPoints[11][1] + floatPoints[12][1]);
    const midHpY = 0.5 * (floatPoints[23][1] + floatPoints[24][1]);
    const torsoLen = midHpY - midShY;

    const lThigh = leftOk ? floatPoints[25][1] - floatPoints[23][1] : null;
    const rThigh = rightOk ? floatPoints[26][1] - floatPoints[24][1] : null;
    const lShin = leftOk ? floatPoints[27][1] - floatPoints[25][1] : null;
    const rShin = rightOk ? floatPoints[28][1] - floatPoints[26][1] : null;

    if (!calibrated) {
      if (lThigh !== null) {
        leftThighSamples.push(lThigh);
        leftShinSamples.push(lShin);
      }
      if (rThigh !== null) {
        rightThighSamples.push(rThigh);
        rightShinSamples.push(rShin);
      }
      torsoSamples.push(torsoLen);
      hipYSamples.push(midHpY);

      if (torsoSamples.length >= calibrationFrames) {
        baseTorso = median(torsoSamples);
        baseHipY = median(hipYSamples);
        if (leftThighSamples.length) {
          baseLeftThigh = median(leftThighSamples);
          baseLeftShin = median(leftShinSamples);
        }
        if (rightThighSamples.length) {
          baseRightThigh = median(rightThighSamples);
          baseRightShin = median(rightShinSamples);
        }
        calibrated = true;
      }
      return calibrated;
    }

    const nearStanding = midHpY <= baseHipY + 0.1 * activeBaseThigh();
    if (nearStanding && torsoLen > baseTorso) {
      baseTorso = 0.7 * baseTorso + 0.3 * torsoLen;
      baseHipY = 0.85 * baseHipY + 0.15 * midHpY;
    } else if (nearStanding && torsoLen >= 0.94 * baseTorso) {
      baseTorso = 0.95 * baseTorso + 0.05 * torsoLen;
      baseHipY = 0.95 * baseHipY + 0.05 * midHpY;
    }

    if (nearStanding && torsoLen >= 0.92 * baseTorso) {
      if (lThigh !== null && lThigh >= 0.92 * (baseLeftThigh ?? lThigh)) {
        baseLeftThigh =
          baseLeftThigh === null ? lThigh : 0.94 * baseLeftThigh + 0.06 * lThigh;
        baseLeftShin =
          baseLeftShin === null ? lShin : 0.94 * baseLeftShin + 0.06 * lShin;
      }
      if (rThigh !== null && rThigh >= 0.92 * (baseRightThigh ?? rThigh)) {
        baseRightThigh =
          baseRightThigh === null ? rThigh : 0.94 * baseRightThigh + 0.06 * rThigh;
        baseRightShin =
          baseRightShin === null ? rShin : 0.94 * baseRightShin + 0.06 * rShin;
      }
    }

    return true;
  };

  const legAngles = (hpPt, knPt, akPt, baseThigh, baseShin, backAngle) => {
    if (baseThigh === null || baseThigh < 10.0) return [null, null];
    const currThighY = knPt[1] - hpPt[1];
    const currShinY = akPt[1] - knPt[1];
    const scale = scaleFactor(currShinY, baseShin, 0.85, 1.15);
    const ratio = clamp(currThighY / (baseThigh * scale), -0.65, 1.0);
    const thighTilt = ratio >= 0.985 ? 0.0 : (Math.acos(ratio) * 180) / Math.PI;
    const kneeAngle = clamp(180.0 - thighTilt, 40.0, 180.0);
    const hipAngle =
      backAngle !== null ? clamp(180.0 - (thighTilt + backAngle), 35.0, 180.0) : null;
    return [round2(kneeAngle), hipAngle !== null ? round2(hipAngle) : null];
  };

  const estimate = (floatPoints, leftOk, rightOk, trunkOk, worldLandmarks = null) => {
    updateCalibration(floatPoints, leftOk, rightOk, trunkOk);

    let wLeftHip = null;
    let wRightHip = null;
    let wBack = null;

    if (worldLandmarks && worldLandmarks.length >= 29) {
      const wpt = (i) => [worldLandmarks[i].x, worldLandmarks[i].y, worldLandmarks[i].z];
      if (leftOk && trunkOk) {
        wLeftHip = calculateAngle(wpt(11), wpt(23), wpt(25));
      }
      if (rightOk && trunkOk) {
        wRightHip = calculateAngle(wpt(12), wpt(24), wpt(26));
      }
      if (trunkOk) {
        wBack = calculateTrunkAngle(
          midpoint(wpt(11), wpt(12)),
          midpoint(wpt(23), wpt(24))
        );
      }
    }

    if (!calibrated) {
      return {
        calibrated: false,
        leftKnee: null,
        rightKnee: null,
        leftHip: round2(wLeftHip),
        rightHip: round2(wRightHip),
        backAngle: round2(wBack),
        hipDropRatio: null,
      };
    }

    const midShY = 0.5 * (floatPoints[11][1] + floatPoints[12][1]);
    const midHpY = 0.5 * (floatPoints[23][1] + floatPoints[24][1]);

    const scales = [];
    if (leftOk && baseLeftShin) {
      scales.push(scaleFactor(floatPoints[27][1] - floatPoints[25][1], baseLeftShin, 0.92, 1.08));
    }
    if (rightOk && baseRightShin) {
      scales.push(scaleFactor(floatPoints[28][1] - floatPoints[26][1], baseRightShin, 0.92, 1.08));
    }
    const avgScale = scales.length ? scales.reduce((a, b) => a + b, 0) / scales.length : 1.0;

    let projBackAngle = null;
    if (trunkOk && baseTorso !== null && baseTorso >= 10.0) {
      const currTorsoY = Math.max(0.0, midHpY - midShY);
      const torsoRatio = clamp(currTorsoY / (baseTorso * avgScale), 0.0, 1.0);
      const pitch = torsoRatio >= 0.965 ? 0.0 : (Math.acos(torsoRatio) * 180) / Math.PI;
      const midShX = 0.5 * (floatPoints[11][0] + floatPoints[12][0]);
      const midHpX = 0.5 * (floatPoints[23][0] + floatPoints[24][0]);
      const lateral = (Math.atan2(Math.abs(midShX - midHpX), Math.max(1.0, currTorsoY)) * 180) / Math.PI;
      projBackAngle = round2(clamp(Math.hypot(pitch, lateral), 0.0, 90.0));
    }

    const backAngle = wBack !== null ? round2(wBack) : projBackAngle;

    const [leftKnee, projLeftHip] = leftOk
      ? legAngles(
          floatPoints[23],
          floatPoints[25],
          floatPoints[27],
          baseLeftThigh ?? activeBaseThigh(),
          baseLeftShin,
          projBackAngle
        )
      : [null, null];

    const [rightKnee, projRightHip] = rightOk
      ? legAngles(
          floatPoints[24],
          floatPoints[26],
          floatPoints[28],
          baseRightThigh ?? activeBaseThigh(),
          baseRightShin,
          projBackAngle
        )
      : [null, null];

    const leftHip = wLeftHip !== null ? round2(wLeftHip) : projLeftHip;
    const rightHip = wRightHip !== null ? round2(wRightHip) : projRightHip;
    const hipDropRatio = (midHpY - baseHipY) / Math.max(1.0, activeBaseThigh() * avgScale);

    return {
      calibrated: true,
      leftKnee,
      rightKnee,
      leftHip,
      rightHip,
      backAngle,
      hipDropRatio,
    };
  };

  return {
    reset,
    detectView,
    updateCalibration,
    estimate,
    isCalibrated: () => calibrated,
    getProgress: () => Math.min(1, torsoSamples.length / calibrationFrames),
  };
}

/**
 * Exact port of compensation_detector.py.
 */
export function detectSquatCompensations({
  leftKneeAngle = null,
  rightKneeAngle = null,
  trunkAngle = null,
  leftHipAngle = null,
  rightHipAngle = null,
  activeKneeAngle = null,
  activeHipAngle = null,
  squatState = null,
  hipDropRatio = null,
} = {}) {
  const issues = [];

  if (trunkAngle !== null && trunkAngle > 45) {
    issues.push("Excessive Forward Lean");
  }

  const kneeActive = !(
    squatState === "STANDING" &&
    leftKneeAngle !== null &&
    rightKneeAngle !== null &&
    Math.min(leftKneeAngle, rightKneeAngle) >= 148
  );
  if (
    kneeActive &&
    leftKneeAngle !== null &&
    rightKneeAngle !== null &&
    Math.abs(leftKneeAngle - rightKneeAngle) > 15
  ) {
    issues.push("Asymmetrical Squat");
  }

  const hipActive = !(
    squatState === "STANDING" &&
    (activeKneeAngle === null || activeKneeAngle >= 148)
  );
  if (
    hipActive &&
    leftHipAngle !== null &&
    rightHipAngle !== null &&
    Math.abs(leftHipAngle - rightHipAngle) > 15
  ) {
    issues.push("Hip Asymmetry");
  }

  const suppressHinge =
    squatState === "ASCENDING" ||
    squatState === "BOTTOM" ||
    (hipDropRatio !== null && hipDropRatio >= 0.25);
  if (
    !suppressHinge &&
    activeKneeAngle !== null &&
    activeHipAngle !== null &&
    activeHipAngle < 125 &&
    activeKneeAngle > 145
  ) {
    issues.push("Hip Hinge (Bend Knees)");
  }

  return issues;
}

/**
 * Exact port of form_feedback.py.
 */
export function getSquatFeedback(kneeAngle, squatState) {
  if (kneeAngle === null || kneeAngle === undefined) return "Unable to Assess";
  if (squatState === "DESCENDING") {
    return kneeAngle > 100 ? "Squat deeper" : "Good squat depth";
  }
  if (squatState === "BOTTOM") return "Good squat depth";
  if (squatState === "ASCENDING") return "Keep pushing up";
  if (squatState === "STANDING" && kneeAngle >= 160) return "Stand straight";
  return "Keep moving";
}

/**
 * Exact port of squat_analyzer.py.
 */
export function createSquatAnalyzer() {
  const standingThreshold = 160;
  const descendingStartThreshold = 152;
  const bottomThreshold = 100;
  const minValidKneeAngle = 35;
  const minRomDegrees = 50;
  const minBottomFrames = 2;
  const minHipDropRatio = 0.25;
  const maxBottomHipAngle = 135;
  const maxRepDurationMs = 12000;
  const minimumSamples = 5;
  const minimumDurationMs = 500;

  let state = "STANDING";
  let repCount = 0;
  let completedReps = [];

  let repStartMs = null;
  let minKnee = null;
  let maxKnee = null;
  let minHip = null;
  let maxHip = null;
  let maxBack = null;
  let repIssues = new Set();
  let sampleCount = 0;
  let bottomStreak = 0;

  const resetCurrentRep = () => {
    state = "STANDING";
    repStartMs = null;
    minKnee = null;
    maxKnee = null;
    minHip = null;
    maxHip = null;
    maxBack = null;
    repIssues = new Set();
    sampleCount = 0;
    bottomStreak = 0;
  };

  const reset = () => {
    resetCurrentRep();
    repCount = 0;
    completedReps = [];
  };

  const analyze = ({
    kneeAngle,
    hipDropRatio = null,
    hipAngle = null,
    backAngle = null,
    compensationIssues = null,
    nowMs = performance.now(),
  }) => {
    if (kneeAngle === null || kneeAngle === undefined || !Number.isFinite(kneeAngle)) {
      return { state, repCount, newRep: null };
    }
    if (kneeAngle < minValidKneeAngle || kneeAngle > 180) {
      return { state, repCount, newRep: null };
    }

    const hipDropOk = hipDropRatio === null || hipDropRatio >= minHipDropRatio;
    const hipFlexionOk = hipAngle === null || hipAngle <= maxBottomHipAngle;
    let newRep = null;

    if (state === "STANDING") {
      if (kneeAngle < descendingStartThreshold) {
        state = "DESCENDING";
        repStartMs = nowMs;
        minKnee = kneeAngle;
        maxKnee = kneeAngle;
        minHip = null;
        maxHip = null;
        maxBack = null;
        repIssues = new Set();
        sampleCount = 0;
        bottomStreak = 0;
      }
    }

    if (repStartMs !== null) {
      if (nowMs - repStartMs > maxRepDurationMs) {
        resetCurrentRep();
        return { state, repCount, newRep: null };
      }

      minKnee = Math.min(minKnee, kneeAngle);
      maxKnee = Math.max(maxKnee, kneeAngle);
      sampleCount += 1;

      if (hipAngle !== null && hipAngle >= 0 && hipAngle <= 180) {
        minHip = minHip === null ? hipAngle : Math.min(minHip, hipAngle);
        maxHip = maxHip === null ? hipAngle : Math.max(maxHip, hipAngle);
      }
      if (backAngle !== null && backAngle >= 0 && backAngle <= 180) {
        maxBack = maxBack === null ? backAngle : Math.max(maxBack, backAngle);
      }
      if (Array.isArray(compensationIssues)) {
        for (const issue of compensationIssues) repIssues.add(issue);
      }
    }

    if (state === "DESCENDING") {
      if (kneeAngle <= bottomThreshold && hipDropOk && hipFlexionOk) {
        bottomStreak += 1;
        if (bottomStreak >= minBottomFrames) {
          state = "BOTTOM";
        }
      } else {
        bottomStreak = 0;
        if (kneeAngle >= standingThreshold) {
          resetCurrentRep();
        }
      }
    } else if (state === "BOTTOM") {
      if (kneeAngle > bottomThreshold) {
        state = "ASCENDING";
      }
    } else if (state === "ASCENDING") {
      if (kneeAngle >= standingThreshold) {
        const durationMs = Math.max(0, nowMs - repStartMs);
        const rom = maxKnee - minKnee;

        if (rom >= minRomDegrees) {
          repCount += 1;
          const assessmentStatus =
            sampleCount >= minimumSamples && durationMs >= minimumDurationMs
              ? "ASSESSED"
              : "UNABLE_TO_ASSESS";
          const depthCategory = minKnee < 90.0 ? "Deep Squat" : "Normal Squat";
          const hipRom =
            minHip !== null && maxHip !== null ? round2(maxHip - minHip) : null;

          newRep = {
            rep_number: repCount,
            min_knee_angle: round2(minKnee),
            max_knee_angle: round2(maxKnee),
            rom_degrees: round2(rom),
            min_hip_angle: round2(minHip),
            max_hip_angle: round2(maxHip),
            hip_rom_degrees: hipRom,
            max_back_angle: round2(maxBack),
            squat_depth_category: depthCategory,
            duration_seconds: round2(durationMs / 1000),
            sample_count: sampleCount,
            assessment_status: assessmentStatus,
            compensation_issues: [...repIssues].sort(),
          };
          completedReps.push(newRep);
        }

        resetCurrentRep();
      }
    }

    return { state, repCount, newRep };
  };

  return {
    analyze,
    reset,
    standingThreshold,
    getCompletedReps: () => completedReps,
    getState: () => state,
    getRepCount: () => repCount,
  };
}

/**
 * Exact port of RehabExerciseAnalyzer from rehab_exercises.py.
 */
export function createRehabExerciseAnalyzer(exerciseName) {
  const config = EXERCISE_REGISTRY[exerciseName];
  if (!config) {
    throw new Error(`Unknown rehab exercise: ${exerciseName}`);
  }

  const minPeakFrames = config.group === "upper" ? 1 : 2;
  const minimumSamples = 5;
  const minimumDurationMs = 450;
  const maxRepDurationMs = 12000;

  let state = "READY";
  let repCount = 0;
  let completedReps = [];

  let repStartMs = null;
  let minAngle = null;
  let maxAngle = null;
  let minSecondary = null;
  let maxSecondary = null;
  let maxBackAngle = null;
  let repIssues = new Set();
  let sampleCount = 0;
  let peakStreak = 0;

  const resetCurrentRep = () => {
    state = "READY";
    repStartMs = null;
    minAngle = null;
    maxAngle = null;
    minSecondary = null;
    maxSecondary = null;
    maxBackAngle = null;
    repIssues = new Set();
    sampleCount = 0;
    peakStreak = 0;
  };

  const reset = () => {
    resetCurrentRep();
    repCount = 0;
    completedReps = [];
  };

  const categoryForPeak = (peakVal) => {
    const [hiLabel, hiThresh, stdLabel] = config.highCategory;
    if (config.direction === "raise") {
      return peakVal >= hiThresh ? hiLabel : stdLabel;
    }
    return peakVal <= hiThresh ? hiLabel : stdLabel;
  };

  const analyze = ({
    primaryAngle,
    secondaryAngle = null,
    backAngle = null,
    compensationIssues = null,
    nowMs = performance.now(),
  }) => {
    if (primaryAngle === null || primaryAngle === undefined || !Number.isFinite(primaryAngle)) {
      return { state, repCount, newRep: null };
    }
    if (primaryAngle < config.validMin || primaryAngle > config.validMax) {
      return { state, repCount, newRep: null };
    }

    if (repStartMs !== null && nowMs - repStartMs > maxRepDurationMs) {
      resetCurrentRep();
      return { state, repCount, newRep: null };
    }

    const isRaise = config.direction === "raise";
    const started = isRaise
      ? primaryAngle > config.startThreshold
      : primaryAngle < config.startThreshold;
    const atTarget = isRaise
      ? primaryAngle >= config.targetThreshold
      : primaryAngle <= config.targetThreshold;
    const leftTarget = isRaise
      ? primaryAngle < config.targetThreshold
      : primaryAngle > config.targetThreshold;
    const backAtRest = isRaise
      ? primaryAngle <= config.restThreshold
      : primaryAngle >= config.restThreshold;

    const activePhase = isRaise ? "RAISING" : "DESCENDING";
    const peakPhase = isRaise ? "PEAK" : "BOTTOM";
    const returnPhase = isRaise ? "LOWERING" : "ASCENDING";
    let newRep = null;

    if (state === "READY" && started) {
      state = activePhase;
      repStartMs = nowMs;
      minAngle = primaryAngle;
      maxAngle = primaryAngle;
      minSecondary = null;
      maxSecondary = null;
      maxBackAngle = null;
      repIssues = new Set();
      sampleCount = 0;
      peakStreak = 0;
    }

    if (repStartMs !== null) {
      minAngle = Math.min(minAngle, primaryAngle);
      maxAngle = Math.max(maxAngle, primaryAngle);
      sampleCount += 1;

      if (secondaryAngle !== null && secondaryAngle >= 0 && secondaryAngle <= 180) {
        minSecondary =
          minSecondary === null ? secondaryAngle : Math.min(minSecondary, secondaryAngle);
        maxSecondary =
          maxSecondary === null ? secondaryAngle : Math.max(maxSecondary, secondaryAngle);
      }
      if (backAngle !== null && backAngle >= 0 && backAngle <= 180) {
        maxBackAngle =
          maxBackAngle === null ? backAngle : Math.max(maxBackAngle, backAngle);
      }
      if (Array.isArray(compensationIssues)) {
        for (const issue of compensationIssues) repIssues.add(issue);
      }
    }

    if (state === activePhase) {
      if (atTarget) {
        peakStreak += 1;
        if (peakStreak >= minPeakFrames) state = peakPhase;
      } else {
        peakStreak = 0;
        if (backAtRest) resetCurrentRep();
      }
    } else if (state === peakPhase) {
      if (leftTarget) state = returnPhase;
    } else if (state === returnPhase && backAtRest) {
      const durationMs = Math.max(0, nowMs - repStartMs);
      const rom = maxAngle - minAngle;
      if (rom >= config.minRomDegrees && durationMs >= 350) {
        repCount += 1;
        const status =
          sampleCount >= minimumSamples && durationMs >= minimumDurationMs
            ? "ASSESSED"
            : "UNABLE_TO_ASSESS";
        const peakVal = isRaise ? maxAngle : minAngle;

        newRep = {
          rep_number: repCount,
          min_knee_angle: round2(minAngle),
          max_knee_angle: round2(maxAngle),
          rom_degrees: round2(rom),
          min_hip_angle: round2(minSecondary),
          max_hip_angle: round2(maxSecondary),
          hip_rom_degrees:
            minSecondary !== null && maxSecondary !== null
              ? round2(maxSecondary - minSecondary)
              : null,
          max_back_angle: round2(maxBackAngle),
          squat_depth_category: categoryForPeak(peakVal),
          duration_seconds: round2(durationMs / 1000),
          sample_count: sampleCount,
          assessment_status: status,
          compensation_issues: [...repIssues].sort(),
        };
        completedReps.push(newRep);
      }
      resetCurrentRep();
    }

    return { state, repCount, newRep };
  };

  const getFeedback = (angle, currentState) => {
    if (angle === null || angle === undefined) return "Step into frame";
    if (currentState === "RAISING" || currentState === "DESCENDING") {
      const hitTarget =
        (config.direction === "raise" && angle >= config.targetThreshold) ||
        (config.direction === "lower" && angle <= config.targetThreshold);
      return hitTarget ? config.peakCue : config.raiseCue;
    }
    if (currentState === "PEAK" || currentState === "BOTTOM") return config.peakCue;
    if (currentState === "LOWERING" || currentState === "ASCENDING") return config.returnCue;
    return config.restCue;
  };

  const detectCompensations = ({
    leftPrimary = null,
    rightPrimary = null,
    activePrimary = null,
    activeSecondary = null,
    backAngle = null,
    baseBackAngle = null,
    baseSecondaryAngle = null,
    currentState = state,
  } = {}) => {
    const issues = [];
    const backDelta =
      backAngle !== null && baseBackAngle !== null ? Math.abs(backAngle - baseBackAngle) : 0;
    const exceededAbsoluteBack =
      config.maxBackLean !== null && backAngle !== null && backAngle > config.maxBackLean;
    const exceededDeltaBack =
      config.maxBackDelta !== undefined &&
      config.maxBackDelta !== null &&
      baseBackAngle !== null &&
      backDelta > config.maxBackDelta;
    if (exceededAbsoluteBack || exceededDeltaBack) {
      issues.push("Trunk Lean");
    }

    const activelyMoving =
      activePrimary !== null &&
      (config.direction === "raise"
        ? activePrimary > config.restThreshold + 12.0
        : activePrimary < config.restThreshold - 12.0);

    if (
      config.asymmetryLabel &&
      config.asymmetryThreshold !== null &&
      currentState !== "READY" &&
      activelyMoving &&
      leftPrimary !== null &&
      rightPrimary !== null &&
      Math.abs(leftPrimary - rightPrimary) > config.asymmetryThreshold
    ) {
      issues.push(config.asymmetryLabel);
    }

    // Catch bent elbows on shoulder flexion/abduction from early lift (>35°) through peak
    if (
      config.elbowBendThreshold !== null &&
      (currentState === "RAISING" || currentState === "PEAK" || activelyMoving) &&
      activeSecondary !== null &&
      activePrimary !== null &&
      activePrimary > 35.0 &&
      activeSecondary < config.elbowBendThreshold
    ) {
      issues.push("Elbow Bend");
    }

    // Elbow Flexion: catch upper arm swinging away from torso
    if (
      config.maxShoulderSwing !== undefined &&
      config.maxShoulderSwing !== null &&
      currentState !== "READY" &&
      activeSecondary !== null &&
      (activeSecondary > config.maxShoulderSwing ||
        (baseSecondaryAngle !== null && activeSecondary - baseSecondaryAngle > 20.0))
    ) {
      issues.push("Shoulder Swinging");
    }

    // Hip Abduction: catch lifted knee bending instead of straight-leg raise
    if (
      config.minKneeStraight !== undefined &&
      config.minKneeStraight !== null &&
      (currentState === "RAISING" || currentState === "PEAK") &&
      activePrimary !== null &&
      activePrimary > 18.0 &&
      activeSecondary !== null &&
      activeSecondary < config.minKneeStraight
    ) {
      issues.push("Knee Bend");
    }

    // Knee Extension: catch thigh/hip lifting sharply off support
    if (
      config.checkHipLift &&
      (currentState === "RAISING" || currentState === "PEAK") &&
      baseSecondaryAngle !== null &&
      activeSecondary !== null &&
      Math.abs(activeSecondary - baseSecondaryAngle) > 20.0
    ) {
      issues.push("Hip Lift");
    }

    return issues;
  };

  return {
    config,
    analyze,
    reset,
    getFeedback,
    detectCompensations,
    getCompletedReps: () => completedReps,
    getState: () => state,
    getRepCount: () => repCount,
  };
}

/**
 * Exact port of compute_rehab_angles() from rehab_exercises.py.
 */
export function computeRehabAngles({
  exerciseName,
  landmarks,
  floatPoints,
  worldLandmarks = null,
  visibilityThreshold = 0.5,
  effectiveView = "SIDE",
  prevSide = null,
  lockSide = false,
}) {
  const cfg = EXERCISE_REGISTRY[exerciseName];
  const use3d =
    Boolean(cfg.use3dInFront) && effectiveView === "FRONT" && Boolean(worldLandmarks);

  const pt = (i) => {
    if (use3d && worldLandmarks[i]) {
      return [worldLandmarks[i].x, worldLandmarks[i].y, worldLandmarks[i].z];
    }
    return floatPoints[i];
  };

  const [ltP, rtP] = cfg.primaryTriplets;
  const [ltS, rtS] = cfg.secondaryTriplets;

  const leftOk = checkLandmarks(landmarks, ltP, visibilityThreshold);
  const rightOk = checkLandmarks(landmarks, rtP, visibilityThreshold);
  const leftSecOk = checkLandmarks(landmarks, ltS, visibilityThreshold);
  const rightSecOk = checkLandmarks(landmarks, rtS, visibilityThreshold);
  const leftTrOk = checkLandmarks(landmarks, [11, 23], visibilityThreshold);
  const rightTrOk = checkLandmarks(landmarks, [12, 24], visibilityThreshold);

  const isForeshortened = (triplet) => {
    if (use3d || cfg.group !== "upper") return false;
    const [a, b, c] = triplet;
    const prox = Math.hypot(
      floatPoints[b][0] - floatPoints[a][0],
      floatPoints[b][1] - floatPoints[a][1]
    );
    const dist = Math.hypot(
      floatPoints[c][0] - floatPoints[b][0],
      floatPoints[c][1] - floatPoints[b][1]
    );
    return prox > 1e-3 && dist / prox < 0.28;
  };

  const leftPrimary =
    cfg.mode === "leg_from_vertical"
      ? leftOk
        ? verticalTiltDeg(pt(23), pt(27))
        : null
      : leftOk
        ? calculateAngle(pt(ltP[0]), pt(ltP[1]), pt(ltP[2]))
        : null;

  const rightPrimary =
    cfg.mode === "leg_from_vertical"
      ? rightOk
        ? verticalTiltDeg(pt(24), pt(28))
        : null
      : rightOk
        ? calculateAngle(pt(rtP[0]), pt(rtP[1]), pt(rtP[2]))
        : null;

  const pt3dOr2d = (i) => {
    if (worldLandmarks && worldLandmarks[i]) {
      return [worldLandmarks[i].x, worldLandmarks[i].y, worldLandmarks[i].z];
    }
    return floatPoints[i];
  };

  const leftSecondary = leftSecOk
    ? worldLandmarks
      ? calculateAngle(pt3dOr2d(ltS[0]), pt3dOr2d(ltS[1]), pt3dOr2d(ltS[2]))
      : !isForeshortened(ltS)
        ? calculateAngle(pt(ltS[0]), pt(ltS[1]), pt(ltS[2]))
        : null
    : null;
  const rightSecondary = rightSecOk
    ? worldLandmarks
      ? calculateAngle(pt3dOr2d(rtS[0]), pt3dOr2d(rtS[1]), pt3dOr2d(rtS[2]))
      : !isForeshortened(rtS)
        ? calculateAngle(pt(rtS[0]), pt(rtS[1]), pt(rtS[2]))
        : null
    : null;

  let backAngle = null;
  if (leftTrOk && rightTrOk) {
    backAngle = calculateTrunkAngle(midpoint(pt(11), pt(12)), midpoint(pt(23), pt(24)));
  } else if (leftTrOk) {
    backAngle = calculateTrunkAngle(pt(11), pt(23));
  } else if (rightTrOk) {
    backAngle = calculateTrunkAngle(pt(12), pt(24));
  }

  const leftVis = ltP.reduce((s, i) => s + (landmarks[i]?.visibility ?? 0), 0) / 3;
  const rightVis = rtP.reduce((s, i) => s + (landmarks[i]?.visibility ?? 0), 0) / 3;

  let selectedSide = null;
  if (cfg.mode === "leg_from_vertical" && leftPrimary !== null && rightPrimary !== null) {
    selectedSide = leftPrimary >= rightPrimary ? "LEFT" : "RIGHT";
  } else if (lockSide && prevSide === "LEFT" && leftOk) {
    selectedSide = "LEFT";
  } else if (lockSide && prevSide === "RIGHT" && rightOk) {
    selectedSide = "RIGHT";
  } else if (leftOk && rightOk) {
    if (prevSide === "LEFT" && rightVis - leftVis < 0.08) selectedSide = "LEFT";
    else if (prevSide === "RIGHT" && leftVis - rightVis < 0.08) selectedSide = "RIGHT";
    else selectedSide = leftVis >= rightVis ? "LEFT" : "RIGHT";
  } else if (leftOk) {
    selectedSide = "LEFT";
  } else if (rightOk) {
    selectedSide = "RIGHT";
  }

  return {
    leftPrimary,
    rightPrimary,
    leftSecondary,
    rightSecondary,
    backAngle,
    leftOk,
    rightOk,
    leftVis,
    rightVis,
    selectedSide,
    trunkOk: leftTrOk || rightTrOk,
    angleSource: use3d ? "3D" : effectiveView,
  };
}

/**
 * Return UI metadata and threshold bounds for any supported exercise.
 */
export function getExerciseMeta(exerciseKey = "Squat") {
  if (exerciseKey === "Squat" || !EXERCISE_REGISTRY[exerciseKey]) {
    return {
      key: "Squat",
      displayName: "Squat",
      shortLabel: "SQUAT",
      group: "lower",
      viewHint: "Side or front view",
      direction: "lower",
      restThreshold: 160,
      targetThreshold: 100,
      primaryLabel: "Knee angle",
      secondaryLabel: "Hip angle",
      restCue: "Stand tall to begin",
      peakCue: "Depth reached",
    };
  }
  const cfg = EXERCISE_REGISTRY[exerciseKey];
  return {
    key: exerciseKey,
    displayName: cfg.displayName,
    shortLabel: cfg.shortLabel,
    group: cfg.group,
    viewHint: cfg.viewHint,
    direction: cfg.direction,
    restThreshold: cfg.restThreshold,
    targetThreshold: cfg.targetThreshold,
    primaryLabel: cfg.primaryLeftLabel
      .replace(/^LEFT\s+/, "")
      .toLowerCase()
      .replace(/^\w/, (c) => c.toUpperCase()),
    secondaryLabel: cfg.secondaryLabel
      .toLowerCase()
      .replace(/^\w/, (c) => c.toUpperCase()),
    restCue: cfg.restCue,
    peakCue: cfg.peakCue,
  };
}

/**
 * Compute 0–100% progress from rest position toward target angle for live HUD gauges.
 */
export function computeRepProgress(exerciseKey, angle) {
  if (typeof angle !== "number" || !Number.isFinite(angle)) {
    return { percent: 0, atTarget: false };
  }
  const meta = getExerciseMeta(exerciseKey);
  const span = Math.abs(meta.targetThreshold - meta.restThreshold);
  if (span < 1) return { percent: 0, atTarget: false };

  if (meta.direction === "raise") {
    const percent = clamp(((angle - meta.restThreshold) / span) * 100, 0, 100);
    return { percent: Math.round(percent), atTarget: angle >= meta.targetThreshold };
  }
  const percent = clamp(((meta.restThreshold - angle) / span) * 100, 0, 100);
  return { percent: Math.round(percent), atTarget: angle <= meta.targetThreshold };
}

/**
 * Map a prescribed exercise name or target joint to one of the 7 supported exercises.
 */
export function matchExerciseKey(exerciseName = "", targetJoint = "") {
  const name = String(exerciseName || "").toLowerCase();
  const joint = String(targetJoint || "").toLowerCase();

  if (name.includes("overhead") || name.includes("shoulder press")) {
    return "Overhead Press";
  }
  if (name.includes("abduction") && (name.includes("hip") || name.includes("leg") || joint.includes("hip"))) {
    return "Hip Abduction";
  }
  if (name.includes("side leg") || name.includes("leg raise")) {
    return "Hip Abduction";
  }
  if (name.includes("abduction") || name.includes("lateral raise") || name.includes("side raise")) {
    return "Shoulder Abduction";
  }
  if (name.includes("flexion") && (name.includes("elbow") || name.includes("bicep") || joint.includes("elbow"))) {
    return "Elbow Flexion";
  }
  if (name.includes("curl") || joint.includes("elbow")) {
    return "Elbow Flexion";
  }
  if (
    name.includes("front raise") ||
    name.includes("shoulder flexion") ||
    (joint.includes("shoulder") && (name.includes("flexion") || name.includes("raise")))
  ) {
    return "Shoulder Flexion";
  }
  if (joint.includes("shoulder")) {
    return "Shoulder Abduction";
  }
  if (name.includes("knee extension") || name.includes("leg extension") || name.includes("quad")) {
    return "Knee Extension";
  }
  if (name.includes("squat")) {
    return "Squat";
  }
  if (joint.includes("hip")) {
    return "Hip Abduction";
  }
  if (joint.includes("knee")) {
    return "Squat";
  }
  return "Squat";
}

/**
 * Format one completed rep from SquatAnalyzer or RehabExerciseAnalyzer into Movexa's
 * backend RepMetricCreate contract while preserving all biomechanics metrics.
 */
export function formatRepForBackend({
  rep,
  repNumber,
  setNumber,
  exerciseName,
  angleSource,
  confidence,
  feedback,
}) {
  const isAssessed = rep.assessment_status === "ASSESSED";
  const issues = Array.isArray(rep.compensation_issues) ? rep.compensation_issues : [];

  return {
    rep_number: repNumber,
    assessment_status: isAssessed ? "ASSESSED" : "UNABLE_TO_ASSESS",
    range_of_motion: isAssessed ? rep.rom_degrees : null,
    confidence:
      confidence !== null && confidence !== undefined && Number.isFinite(confidence)
        ? round2(clamp(confidence, 0, 1))
        : null,
    movement_data: {
      exercise: exerciseName,
      set_number: setNumber,
      angle_source: angleSource,
      min_knee_angle: rep.min_knee_angle,
      max_knee_angle: rep.max_knee_angle,
      rom_degrees: rep.rom_degrees,
      min_hip_angle: rep.min_hip_angle,
      max_hip_angle: rep.max_hip_angle,
      hip_rom_degrees: rep.hip_rom_degrees,
      max_back_angle: rep.max_back_angle,
      squat_depth_category: rep.squat_depth_category,
      duration_seconds: rep.duration_seconds,
      sample_count: rep.sample_count,
    },
    compensation_flags: issues.length > 0 ? issues : null,
    detected_issues: issues.length > 0 ? issues : null,
    feedback: feedback || rep.squat_depth_category || null,
  };
}

function wrapAngleRad(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Sort active compensation issues by clinical priority so the UI shows one clear cue at a time.
 */
export function prioritizeIssues(issues = []) {
  return [...new Set(issues)].sort(
    (a, b) => (ISSUE_META[a]?.priority ?? 99) - (ISSUE_META[b]?.priority ?? 99)
  );
}

/**
 * Detect secondary compensatory / unnecessary movements across front, side, and 3D views.
 * Pure function so every clinical check can be unit-tested independently.
 */
export function detectExtraCompensations({
  exerciseName = "Squat",
  landmarks = null,
  floatPoints = null,
  worldLandmarks = null,
  selectedSide = null,
  activePrimary = null,
  phase = "READY",
  effectiveView = "SIDE",
  visibilityThreshold = 0.5,
  angularSpeedDegPerSec = null,
  baseline = {},
} = {}) {
  const issues = [];
  if (!Array.isArray(landmarks) || !Array.isArray(floatPoints) || landmarks.length < 29) {
    return issues;
  }

  const isSquat = exerciseName === "Squat";
  const cfg = isSquat ? null : EXERCISE_REGISTRY[exerciseName];
  const isAtRest = phase === "READY" || phase === "STANDING";
  const isActiveMotion = isSquat
    ? phase !== "STANDING" && (activePrimary === null || activePrimary < 152)
    : !isAtRest;

  const shLOk = checkLandmarks(landmarks, [11], visibilityThreshold);
  const shROk = checkLandmarks(landmarks, [12], visibilityThreshold);
  const hpLOk = checkLandmarks(landmarks, [23], visibilityThreshold);
  const hpROk = checkLandmarks(landmarks, [24], visibilityThreshold);
  const bothShoulders = shLOk && shROk;
  const bothHips = hpLOk && hpROk;

  const torsoLen =
    bothShoulders && bothHips
      ? Math.max(
          1,
          Math.hypot(
            (floatPoints[11][0] + floatPoints[12][0]) / 2 -
              (floatPoints[23][0] + floatPoints[24][0]) / 2,
            (floatPoints[11][1] + floatPoints[12][1]) / 2 -
              (floatPoints[23][1] + floatPoints[24][1]) / 2
          )
        )
      : shLOk && hpLOk
        ? Math.max(1, Math.hypot(floatPoints[11][0] - floatPoints[23][0], floatPoints[11][1] - floatPoints[23][1]))
        : shROk && hpROk
          ? Math.max(1, Math.hypot(floatPoints[12][0] - floatPoints[24][0], floatPoints[12][1] - floatPoints[24][1]))
          : 0;

  const shoulderWidth =
    bothShoulders ? Math.abs(floatPoints[12][0] - floatPoints[11][0]) : 0;
  const isFrontish =
    effectiveView === "FRONT" || (torsoLen > 1 && shoulderWidth / torsoLen > 0.3);

  // 1. Lateral trunk lean (side-bending in front view)
  if (bothShoulders && bothHips && isFrontish) {
    const shMidX = (floatPoints[11][0] + floatPoints[12][0]) / 2;
    const shMidY = (floatPoints[11][1] + floatPoints[12][1]) / 2;
    const hpMidX = (floatPoints[23][0] + floatPoints[24][0]) / 2;
    const hpMidY = (floatPoints[23][1] + floatPoints[24][1]) / 2;
    const latDeg =
      (Math.atan2(Math.abs(shMidX - hpMidX), Math.max(1, Math.abs(hpMidY - shMidY))) * 180) /
      Math.PI;
    const maxLat = cfg?.maxLateralLean ?? 14.0;
    if (latDeg > maxLat) {
      issues.push("Lateral Trunk Lean");
    }
  }

  // 2. Shoulder hiking / shrugging (upper-trap substitution)
  if (cfg?.checkShrug && isActiveMotion && torsoLen > 1) {
    // Allow natural scapular elevation near full overhead reach (>115° flexion/abd, >148° press)
    const shrugCap = exerciseName === "Overhead Press" ? 148 : 115;
    if (activePrimary === null || activePrimary <= shrugCap) {
      const earShL =
        checkLandmarks(landmarks, [7, 11], 0.4) && floatPoints[11][1] > floatPoints[7][1]
          ? (floatPoints[11][1] - floatPoints[7][1]) / torsoLen
          : null;
      const earShR =
        checkLandmarks(landmarks, [8, 12], 0.4) && floatPoints[12][1] > floatPoints[8][1]
          ? (floatPoints[12][1] - floatPoints[8][1]) / torsoLen
          : null;
      const shrunkL =
        earShL !== null &&
        baseline.leftEarShRatio > 0 &&
        earShL < baseline.leftEarShRatio * 0.78;
      const shrunkR =
        earShR !== null &&
        baseline.rightEarShRatio > 0 &&
        earShR < baseline.rightEarShRatio * 0.78;

      let unevenSh = false;
      if (bothShoulders && isFrontish && selectedSide) {
        const activeShY =
          selectedSide === "LEFT" ? floatPoints[11][1] : floatPoints[12][1];
        const otherShY =
          selectedSide === "LEFT" ? floatPoints[12][1] : floatPoints[11][1];
        // Smaller Y = higher on screen
        if ((otherShY - activeShY) / torsoLen > 0.13) {
          unevenSh = true;
        }
      }
      if (shrunkL || shrunkR || unevenSh) {
        issues.push("Shoulder Shrug");
      }
    }
  }

  // 3. Torso rotation / twist (3D world yaw difference between shoulders & pelvis)
  if (worldLandmarks && worldLandmarks.length >= 25 && bothShoulders && bothHips && isActiveMotion) {
    const shL = worldLandmarks[11];
    const shR = worldLandmarks[12];
    const hpL = worldLandmarks[23];
    const hpR = worldLandmarks[24];
    const shSpan = Math.hypot(shR.x - shL.x, shR.z - shL.z);
    const hpSpan = Math.hypot(hpR.x - hpL.x, hpR.z - hpL.z);
    if (shSpan > 0.12 && hpSpan > 0.1) {
      const shYaw = Math.atan2(shR.z - shL.z, shR.x - shL.x);
      const hpYaw = Math.atan2(hpR.z - hpL.z, hpR.x - hpL.x);
      const yawDiffDeg = (Math.abs(wrapAngleRad(shYaw - hpYaw)) * 180) / Math.PI;
      if (yawDiffDeg > 22.0) {
        issues.push("Torso Rotation");
      }
    }
  }

  // 4. Arm movement plane drift (front raise drifting sideways or lateral raise drifting forward)
  if (
    cfg?.expectedPlane &&
    worldLandmarks &&
    worldLandmarks.length >= 25 &&
    bothHips &&
    selectedSide &&
    isActiveMotion &&
    activePrimary !== null &&
    activePrimary > 45 &&
    activePrimary < 145
  ) {
    const shIdx = selectedSide === "LEFT" ? 11 : 12;
    const elIdx = selectedSide === "LEFT" ? 13 : 14;
    if (checkLandmarks(landmarks, [shIdx, elIdx], 0.45)) {
      const hpL = worldLandmarks[23];
      const hpR = worldLandmarks[24];
      const lx = hpR.x - hpL.x;
      const lz = hpR.z - hpL.z;
      const lMag = Math.hypot(lx, lz);
      if (lMag > 0.1) {
        const uLatX = lx / lMag;
        const uLatZ = lz / lMag;
        const uFwdX = -uLatZ;
        const uFwdZ = uLatX;
        const ax = worldLandmarks[elIdx].x - worldLandmarks[shIdx].x;
        const az = worldLandmarks[elIdx].z - worldLandmarks[shIdx].z;
        const armHoriz = Math.hypot(ax, az);
        if (armHoriz > 0.08) {
          const latProj = Math.abs(ax * uLatX + az * uLatZ);
          const fwdProj = Math.abs(ax * uFwdX + az * uFwdZ);
          if (cfg.expectedPlane === "sagittal" && latProj > Math.max(0.05, fwdProj) * 1.15) {
            issues.push("Arm Drifting Out");
          } else if (
            cfg.expectedPlane === "frontal" &&
            fwdProj > Math.max(0.05, latProj) * 1.15
          ) {
            issues.push("Arm Drifting Forward");
          }
        }
      }
    }
  }

  // 5. Hip Abduction: pelvic hiking / drop in front view
  if (cfg?.checkHipHike && bothHips && isFrontish && isActiveMotion && (activePrimary ?? 0) > 16) {
    const pelvisTiltDeg =
      (Math.atan2(
        Math.abs(floatPoints[24][1] - floatPoints[23][1]),
        Math.max(1, Math.abs(floatPoints[24][0] - floatPoints[23][0]))
      ) *
        180) /
      Math.PI;
    if (pelvisTiltDeg > 11.0) {
      issues.push("Hip Hike");
    }
  }

  // 6. Squat: Knee Valgus & Lateral Hip Shift in front view
  if (
    isSquat &&
    isFrontish &&
    activePrimary !== null &&
    activePrimary < 148 &&
    checkLandmarks(landmarks, [23, 24, 25, 26, 27, 28], visibilityThreshold)
  ) {
    const kneeW = Math.abs(floatPoints[26][0] - floatPoints[25][0]);
    const ankleW = Math.abs(floatPoints[28][0] - floatPoints[27][0]);
    const hipW = Math.abs(floatPoints[24][0] - floatPoints[23][0]);
    if (ankleW > 10) {
      const ratio = kneeW / ankleW;
      const baseRatio = baseline.kneeAnkleRatio;
      if (ratio < 0.78 || (baseRatio > 0 && ratio < baseRatio * 0.8)) {
        issues.push("Knee Valgus");
      }
    }
    if (hipW > 10) {
      const hipMidX = (floatPoints[23][0] + floatPoints[24][0]) / 2;
      const ankleMidX = (floatPoints[27][0] + floatPoints[28][0]) / 2;
      if (Math.abs(hipMidX - ankleMidX) / hipW > 0.18) {
        issues.push("Hip Shift");
      }
    }
  }

  // 7. Excessive speed / jerky momentum
  const maxSpeed = cfg?.maxSpeedDegPerSec ?? 120.0;
  if (
    isActiveMotion &&
    angularSpeedDegPerSec !== null &&
    Number.isFinite(angularSpeedDegPerSec) &&
    angularSpeedDegPerSec > maxSpeed
  ) {
    issues.push("Too Fast / Momentum");
  }

  return issues;
}

/**
 * Build an exercise-specific real-time Form Checklist for transparent coaching UI.
 */
export function buildFormChecklist({
  exerciseName = "Squat",
  isConfident = false,
  activeIssues = [],
  trunkAngle = null,
  activeSecondary = null,
  angularSpeedDegPerSec = null,
} = {}) {
  const template = EXERCISE_CHECKLISTS[exerciseName] || EXERCISE_CHECKLISTS.Squat;
  const issueSet = new Set(activeIssues);

  return template.map((item) => {
    const hit = item.issues.find((iss) => issueSet.has(iss)) || null;
    if (!isConfident) {
      return { id: item.id, label: item.label, status: "pending", detail: "Waiting", issue: null };
    }
    if (hit) {
      let detail = hit;
      if (hit === "Trunk Lean" || hit === "Excessive Forward Lean") {
        detail = trunkAngle !== null ? `${Math.round(trunkAngle)}° lean` : hit;
      } else if (hit === "Elbow Bend" && activeSecondary !== null) {
        detail = `Bent ${Math.round(activeSecondary)}°`;
      } else if (hit === "Knee Bend" && activeSecondary !== null) {
        detail = `Bent ${Math.round(activeSecondary)}°`;
      } else if (hit === "Too Fast / Momentum") {
        detail = "Slow down";
      } else if (hit === "Shoulder Shrug") {
        detail = "Relax down";
      } else if (hit === "Shoulder Swinging") {
        detail = "Keep still";
      } else if (hit === "Knee Valgus") {
        detail = "Knees out";
      } else if (hit === "Hip Hike") {
        detail = "Level hips";
      } else if (hit === "Arm Drifting Out") {
        detail = "Keep in front";
      } else if (hit === "Arm Drifting Forward") {
        detail = "Out to side";
      } else if (hit === "Lateral Trunk Lean") {
        detail = "Side lean";
      } else if (hit === "Torso Rotation") {
        detail = "Don't twist";
      }
      const severity = ISSUE_META[hit]?.severity || "warn";
      return {
        id: item.id,
        label: item.label,
        status: severity === "alert" ? "alert" : "warn",
        detail,
        issue: hit,
      };
    }

    let okDetail = "Good";
    if (item.id === "elbow" && activeSecondary !== null) {
      okDetail = `${Math.round(activeSecondary)}°`;
    } else if (item.id === "trunk" && trunkAngle !== null) {
      okDetail = `${Math.round(trunkAngle)}°`;
    } else if (item.id === "pace" && angularSpeedDegPerSec !== null && angularSpeedDegPerSec > 8) {
      okDetail = "Steady";
    }
    return { id: item.id, label: item.label, status: "ok", detail: okDetail, issue: null };
  });
}

/**
 * High-level stateful frame orchestrator for live in-browser rep and posture tracking.
 */
export function createFrameAnalyzer({
  exerciseKey = "Squat",
  viewMode = "AUTO",
  visibilityThreshold = 0.5,
  targetSets = 3,
  targetReps = 10,
  existingRepCount = 0,
} = {}) {
  let activeExercise = EXERCISE_ORDER.includes(exerciseKey) ? exerciseKey : "Squat";
  let activeViewMode = ["AUTO", "SIDE", "FRONT", "3D"].includes(viewMode) ? viewMode : "AUTO";

  let squatAnalyzer = createSquatAnalyzer();
  let rehabAnalyzer =
    activeExercise === "Squat" ? null : createRehabExerciseAnalyzer(activeExercise);
  const frontEstimator = createFrontViewEstimator({ calibrationFrames: 10 });

  const leftPrimarySmoother = createAngleSmoother({ minAlpha: 0.22, maxAlpha: 0.8, speedScale: 12 });
  const rightPrimarySmoother = createAngleSmoother({ minAlpha: 0.22, maxAlpha: 0.8, speedScale: 12 });
  const leftSecSmoother = createAngleSmoother({ minAlpha: 0.2, maxAlpha: 0.76, speedScale: 12 });
  const rightSecSmoother = createAngleSmoother({ minAlpha: 0.2, maxAlpha: 0.76, speedScale: 12 });
  const trunkSmoother = createAngleSmoother({ minAlpha: 0.2, maxAlpha: 0.72, speedScale: 10 });

  let selectedSide = null;
  let lastEffectiveView = null;
  let baselineHipY = null;
  let baselineThighLen = null;
  let baseTrunkAngle = null;
  let baseLeftEarShRatio = null;
  let baseRightEarShRatio = null;
  let baseSecondaryAngle = null;
  let baseKneeAnkleRatio = null;
  let prevPrimaryAngle = null;
  let prevPrimaryTimeMs = null;
  let smoothedSpeedDegPerSec = 0;
  let issueStreaks = new Map();
  let totalRepsRecorded = 0;
  let nextBackendRepNumber = existingRepCount + 1;

  const resetSmoothers = () => {
    leftPrimarySmoother.reset();
    rightPrimarySmoother.reset();
    leftSecSmoother.reset();
    rightSecSmoother.reset();
    trunkSmoother.reset();
    frontEstimator.reset();
    baselineHipY = null;
    baselineThighLen = null;
    baseTrunkAngle = null;
    baseLeftEarShRatio = null;
    baseRightEarShRatio = null;
    baseSecondaryAngle = null;
    baseKneeAnkleRatio = null;
    prevPrimaryAngle = null;
    prevPrimaryTimeMs = null;
    smoothedSpeedDegPerSec = 0;
    lastEffectiveView = null;
    issueStreaks = new Map();
  };

  const reset = ({ newExercise = activeExercise, keepBackendCounter = true } = {}) => {
    if (EXERCISE_ORDER.includes(newExercise)) activeExercise = newExercise;
    squatAnalyzer = createSquatAnalyzer();
    rehabAnalyzer =
      activeExercise === "Squat" ? null : createRehabExerciseAnalyzer(activeExercise);
    selectedSide = null;
    totalRepsRecorded = 0;
    if (!keepBackendCounter) nextBackendRepNumber = 1;
    resetSmoothers();
  };

  const setViewMode = (mode) => {
    if (!["AUTO", "SIDE", "FRONT", "3D"].includes(mode)) return;
    activeViewMode = mode;
    resetSmoothers();
  };

  const debounceIssues = (rawIssues) => {
    const rawSet = new Set(rawIssues);
    for (const [k, v] of issueStreaks.entries()) {
      if (!rawSet.has(k)) {
        if (v <= 1) issueStreaks.delete(k);
        else issueStreaks.set(k, v - 1);
      }
    }
    const active = [];
    for (const issue of rawIssues) {
      const next = (issueStreaks.get(issue) ?? 0) + 1;
      issueStreaks.set(issue, next);
      if (next >= 3) active.push(issue);
    }
    return active;
  };

  const processFrame = ({
    landmarks,
    worldLandmarks = null,
    width = 1280,
    height = 720,
    nowMs = performance.now(),
  }) => {
    const poseDetected = Array.isArray(landmarks) && landmarks.length >= 29;
    const isSquat = rehabAnalyzer === null;
    const activeSet = Math.min(targetSets, Math.floor(totalRepsRecorded / targetReps) + 1);
    const repsInCurrentSet = totalRepsRecorded % targetReps;

    if (!poseDetected) {
      leftPrimarySmoother.reset();
      rightPrimarySmoother.reset();
      leftSecSmoother.reset();
      rightSecSmoother.reset();
      trunkSmoother.reset();
      selectedSide = null;
      return {
        poseDetected: false,
        isConfident: false,
        frontCalibrating: false,
        calibrationProgress: 0,
        exerciseName: activeExercise,
        rehabConfig: rehabAnalyzer?.config ?? null,
        selectedSide: null,
        angleSource: activeViewMode,
        phase: isSquat ? squatAnalyzer.getState() : rehabAnalyzer.getState(),
        repCount: totalRepsRecorded,
        setNumber: activeSet,
        repsInSet: repsInCurrentSet,
        targetSets,
        targetReps,
        leftPrimary: null,
        rightPrimary: null,
        activePrimary: null,
        leftSecondary: null,
        rightSecondary: null,
        activeSecondary: null,
        trunkAngle: null,
        leftVisAvg: 0,
        rightVisAvg: 0,
        leftConfident: false,
        rightConfident: false,
        leftSecConfident: false,
        rightSecConfident: false,
        compensationIssues: [],
        priorityIssue: null,
        priorityCue: null,
        faultZones: [],
        angularSpeedDegPerSec: 0,
        baselineReady: false,
        readiness: { poseDetected: false, bodyFramed: false, baselineReady: false },
        formChecklist: buildFormChecklist({ exerciseName: activeExercise, isConfident: false }),
        leaningWithoutSquat: false,
        feedbackText: "No pose detected — step into frame",
        newRepMetric: null,
        lastRep: null,
      };
    }

    const floatPoints = landmarks.map((lm) => [lm.x * width, lm.y * height]);
    const leftHipOk = checkLandmarks(landmarks, [11, 23, 25], visibilityThreshold);
    const rightHipOk = checkLandmarks(landmarks, [12, 24, 26], visibilityThreshold);
    const leftTrOk = checkLandmarks(landmarks, [11, 23], visibilityThreshold);
    const rightTrOk = checkLandmarks(landmarks, [12, 24], visibilityThreshold);
    const trunkOk = leftTrOk || rightTrOk;

    let effectiveView = activeViewMode;
    if (activeViewMode === "AUTO") {
      effectiveView = frontEstimator.detectView(
        floatPoints,
        lastEffectiveView || "SIDE",
        trunkOk
      );
    } else if (activeViewMode === "3D" && !worldLandmarks) {
      effectiveView = "SIDE";
    }
    const use3d = effectiveView === "3D" && Boolean(worldLandmarks);
    const pt = (i) =>
      use3d ? [worldLandmarks[i].x, worldLandmarks[i].y, worldLandmarks[i].z] : floatPoints[i];

    if (lastEffectiveView !== null && effectiveView !== lastEffectiveView) {
      leftPrimarySmoother.reset();
      rightPrimarySmoother.reset();
      leftSecSmoother.reset();
      rightSecSmoother.reset();
      trunkSmoother.reset();
    }
    lastEffectiveView = effectiveView;

    let leftConfident;
    let rightConfident;
    let leftSecConfident;
    let rightSecConfident;
    let rawLeftPrimary;
    let rawRightPrimary;
    let rawLeftSec;
    let rawRightSec;
    let rawTrunk = null;
    let leftVisAvg;
    let rightVisAvg;
    let frontCalibrating = false;
    let frontHipDrop = null;
    let angleSource;

    if (isSquat) {
      leftConfident = checkLandmarks(landmarks, [23, 25, 27], visibilityThreshold);
      rightConfident = checkLandmarks(landmarks, [24, 26, 28], visibilityThreshold);
      leftSecConfident = leftHipOk;
      rightSecConfident = rightHipOk;
      leftVisAvg =
        ((landmarks[23]?.visibility ?? 0) +
          (landmarks[25]?.visibility ?? 0) +
          (landmarks[27]?.visibility ?? 0)) /
        3;
      rightVisAvg =
        ((landmarks[24]?.visibility ?? 0) +
          (landmarks[26]?.visibility ?? 0) +
          (landmarks[28]?.visibility ?? 0)) /
        3;

      const lockLeg = squatAnalyzer.getState() !== "STANDING";
      if (lockLeg && selectedSide === "LEFT" && leftConfident) selectedSide = "LEFT";
      else if (lockLeg && selectedSide === "RIGHT" && rightConfident) selectedSide = "RIGHT";
      else if (leftConfident && rightConfident) {
        if (selectedSide === "LEFT" && rightVisAvg - leftVisAvg < 0.08) selectedSide = "LEFT";
        else if (selectedSide === "RIGHT" && leftVisAvg - rightVisAvg < 0.08) selectedSide = "RIGHT";
        else selectedSide = leftVisAvg >= rightVisAvg ? "LEFT" : "RIGHT";
      } else if (leftConfident) selectedSide = "LEFT";
      else if (rightConfident) selectedSide = "RIGHT";
      else selectedSide = null;

      if (effectiveView === "FRONT") {
        const est = frontEstimator.estimate(
          floatPoints,
          leftConfident,
          rightConfident,
          trunkOk,
          worldLandmarks
        );
        frontCalibrating = !est.calibrated;
        frontHipDrop = est.hipDropRatio;
        rawLeftPrimary = est.leftKnee;
        rawRightPrimary = est.rightKnee;
        rawLeftSec = est.leftHip;
        rawRightSec = est.rightHip;
        rawTrunk = est.backAngle;
        angleSource = worldLandmarks ? "FRONT+3D" : "FRONT";
      } else {
        rawLeftPrimary = leftConfident ? calculateAngle(pt(23), pt(25), pt(27)) : null;
        rawRightPrimary = rightConfident ? calculateAngle(pt(24), pt(26), pt(28)) : null;
        rawLeftSec = leftHipOk ? calculateAngle(pt(11), pt(23), pt(25)) : null;
        rawRightSec = rightHipOk ? calculateAngle(pt(12), pt(24), pt(26)) : null;
        if (leftTrOk && rightTrOk) {
          rawTrunk = calculateTrunkAngle(midpoint(pt(11), pt(12)), midpoint(pt(23), pt(24)));
        } else if (selectedSide === "RIGHT" && rightTrOk) {
          rawTrunk = calculateTrunkAngle(pt(12), pt(24));
        } else if (leftTrOk) {
          rawTrunk = calculateTrunkAngle(pt(11), pt(23));
        } else if (rightTrOk) {
          rawTrunk = calculateTrunkAngle(pt(12), pt(24));
        }
        angleSource = use3d ? "3D" : "SIDE";
      }
    } else {
      const res = computeRehabAngles({
        exerciseName: activeExercise,
        landmarks,
        floatPoints,
        worldLandmarks,
        visibilityThreshold,
        effectiveView,
        prevSide: selectedSide,
        lockSide: rehabAnalyzer.getState() !== "READY",
      });
      leftConfident = res.leftOk;
      rightConfident = res.rightOk;
      leftSecConfident = res.leftSecondary !== null;
      rightSecConfident = res.rightSecondary !== null;
      rawLeftPrimary = res.leftPrimary;
      rawRightPrimary = res.rightPrimary;
      rawLeftSec = res.leftSecondary;
      rawRightSec = res.rightSecondary;
      rawTrunk = res.backAngle;
      leftVisAvg = res.leftVis;
      rightVisAvg = res.rightVis;
      selectedSide = res.selectedSide;
      angleSource = res.angleSource;
    }

    const leftPrimary = leftPrimarySmoother.smooth(rawLeftPrimary);
    const rightPrimary = rightPrimarySmoother.smooth(rawRightPrimary);
    const leftSecondary = leftSecSmoother.smooth(rawLeftSec);
    const rightSecondary = rightSecSmoother.smooth(rawRightSec);
    const trunkAngle = trunkSmoother.smooth(rawTrunk);

    const activePrimary =
      selectedSide === "LEFT" ? leftPrimary : selectedSide === "RIGHT" ? rightPrimary : null;
    const activeSecondary =
      selectedSide === "LEFT" && leftSecondary !== null
        ? leftSecondary
        : selectedSide === "RIGHT" && rightSecondary !== null
          ? rightSecondary
          : (leftSecondary ?? rightSecondary);

    const isConfident = selectedSide !== null && activePrimary !== null;
    let phase = isSquat ? squatAnalyzer.getState() : rehabAnalyzer.getState();
    let compensationIssues = [];
    let leaningWithoutSquat = false;
    let feedbackText = "Step back — keep tracked joints visible";
    let newRep;
    let newRepMetric = null;

    if (frontCalibrating) {
      feedbackText = "Stand straight to calibrate";
    } else if (isConfident) {
      if (isSquat) {
        let hipDropRatio = frontHipDrop;
        if (effectiveView !== "FRONT") {
          const hipIdx = selectedSide === "LEFT" ? 23 : 24;
          const kneeIdx = selectedSide === "LEFT" ? 25 : 26;
          const hipY = floatPoints[hipIdx][1];
          const kneeY = floatPoints[kneeIdx][1];
          const thighLen = Math.max(1, Math.abs(kneeY - hipY));
          if (
            activePrimary >= squatAnalyzer.standingThreshold &&
            (trunkAngle === null || trunkAngle <= 30)
          ) {
            if (baselineHipY === null) {
              baselineHipY = hipY;
              baselineThighLen = thighLen;
            } else {
              baselineHipY = 0.9 * baselineHipY + 0.1 * hipY;
              baselineThighLen = 0.9 * baselineThighLen + 0.1 * thighLen;
            }
          }
          hipDropRatio =
            baselineHipY !== null && baselineThighLen !== null
              ? (hipY - baselineHipY) / Math.max(1, baselineThighLen)
              : null;
        }

        // Update resting posture baseline while upright at rest
        const atRestNow = isSquat ? phase === "STANDING" : phase === "READY";
        if (atRestNow && (trunkAngle === null || trunkAngle <= 20)) {
          const blend = (prev, next) =>
            next === null || !Number.isFinite(next)
              ? prev
              : prev === null
                ? next
                : 0.9 * prev + 0.1 * next;
          baseTrunkAngle = blend(baseTrunkAngle, trunkAngle);
          if (isSquat && checkLandmarks(landmarks, [25, 26, 27, 28], visibilityThreshold)) {
            const ankleW = Math.abs(floatPoints[28][0] - floatPoints[27][0]);
            const kneeW = Math.abs(floatPoints[26][0] - floatPoints[25][0]);
            if (ankleW > 10) baseKneeAnkleRatio = blend(baseKneeAnkleRatio, kneeW / ankleW);
          } else if (!isSquat) {
            baseSecondaryAngle = blend(baseSecondaryAngle, activeSecondary);
          }
          const shLOkBase = checkLandmarks(landmarks, [11], visibilityThreshold);
          const shROkBase = checkLandmarks(landmarks, [12], visibilityThreshold);
          const hpLOkBase = checkLandmarks(landmarks, [23], visibilityThreshold);
          const hpROkBase = checkLandmarks(landmarks, [24], visibilityThreshold);
          const tLen =
            shLOkBase && shROkBase && hpLOkBase && hpROkBase
              ? Math.max(
                  1,
                  Math.hypot(
                    (floatPoints[11][0] + floatPoints[12][0]) / 2 -
                      (floatPoints[23][0] + floatPoints[24][0]) / 2,
                    (floatPoints[11][1] + floatPoints[12][1]) / 2 -
                      (floatPoints[23][1] + floatPoints[24][1]) / 2
                  )
                )
              : shLOkBase && hpLOkBase
                ? Math.max(1, Math.hypot(floatPoints[11][0] - floatPoints[23][0], floatPoints[11][1] - floatPoints[23][1]))
                : shROkBase && hpROkBase
                  ? Math.max(1, Math.hypot(floatPoints[12][0] - floatPoints[24][0], floatPoints[12][1] - floatPoints[24][1]))
                  : 0;
          if (tLen > 1) {
            if (checkLandmarks(landmarks, [7, 11], 0.4) && floatPoints[11][1] > floatPoints[7][1]) {
              baseLeftEarShRatio = blend(baseLeftEarShRatio, (floatPoints[11][1] - floatPoints[7][1]) / tLen);
            }
            if (checkLandmarks(landmarks, [8, 12], 0.4) && floatPoints[12][1] > floatPoints[8][1]) {
              baseRightEarShRatio = blend(baseRightEarShRatio, (floatPoints[12][1] - floatPoints[8][1]) / tLen);
            }
          }
        }

        // Smooth angular velocity (°/s) for momentum detection
        if (activePrimary !== null && prevPrimaryAngle !== null && prevPrimaryTimeMs !== null) {
          const dtSec = clamp((nowMs - prevPrimaryTimeMs) / 1000, 0.015, 0.5);
          const instSpeed = Math.abs(activePrimary - prevPrimaryAngle) / dtSec;
          smoothedSpeedDegPerSec = 0.72 * smoothedSpeedDegPerSec + 0.28 * instSpeed;
        }
        prevPrimaryAngle = activePrimary;
        prevPrimaryTimeMs = nowMs;

        const extraIssues = detectExtraCompensations({
          exerciseName: activeExercise,
          landmarks,
          floatPoints,
          worldLandmarks,
          selectedSide,
          activePrimary,
          phase,
          effectiveView,
          visibilityThreshold,
          angularSpeedDegPerSec: smoothedSpeedDegPerSec,
          baseline: {
            leftEarShRatio: baseLeftEarShRatio,
            rightEarShRatio: baseRightEarShRatio,
            kneeAnkleRatio: baseKneeAnkleRatio,
          },
        });

        const baseIssues = detectSquatCompensations({
          leftKneeAngle: leftPrimary,
          rightKneeAngle: rightPrimary,
          trunkAngle,
          leftHipAngle: leftSecondary,
          rightHipAngle: rightSecondary,
          activeKneeAngle: activePrimary,
          activeHipAngle: activeSecondary,
          squatState: phase,
          hipDropRatio,
        });
        const rawIssues = [...new Set([...baseIssues, ...extraIssues])];
        compensationIssues = prioritizeIssues(debounceIssues(rawIssues));
        leaningWithoutSquat =
          compensationIssues.includes("Hip Hinge (Bend Knees)") ||
          (phase === "STANDING" && compensationIssues.includes("Excessive Forward Lean"));

        const updated = squatAnalyzer.analyze({
          kneeAngle: activePrimary,
          hipDropRatio,
          hipAngle: activeSecondary,
          backAngle: trunkAngle,
          compensationIssues,
          nowMs,
        });
        phase = updated.state;
        newRep = updated.newRep;
        feedbackText = leaningWithoutSquat
          ? "Drop your hips & bend knees (avoid leaning)"
          : getSquatFeedback(activePrimary, phase);
      } else {
        // Update resting posture baseline while upright at rest
        if (phase === "READY" && (trunkAngle === null || trunkAngle <= 20)) {
          const blend = (prev, next) =>
            next === null || !Number.isFinite(next)
              ? prev
              : prev === null
                ? next
                : 0.9 * prev + 0.1 * next;
          baseTrunkAngle = blend(baseTrunkAngle, trunkAngle);
          baseSecondaryAngle = blend(baseSecondaryAngle, activeSecondary);
          const shLOkBase = checkLandmarks(landmarks, [11], visibilityThreshold);
          const shROkBase = checkLandmarks(landmarks, [12], visibilityThreshold);
          const hpLOkBase = checkLandmarks(landmarks, [23], visibilityThreshold);
          const hpROkBase = checkLandmarks(landmarks, [24], visibilityThreshold);
          const tLen =
            shLOkBase && shROkBase && hpLOkBase && hpROkBase
              ? Math.max(
                  1,
                  Math.hypot(
                    (floatPoints[11][0] + floatPoints[12][0]) / 2 -
                      (floatPoints[23][0] + floatPoints[24][0]) / 2,
                    (floatPoints[11][1] + floatPoints[12][1]) / 2 -
                      (floatPoints[23][1] + floatPoints[24][1]) / 2
                  )
                )
              : shLOkBase && hpLOkBase
                ? Math.max(1, Math.hypot(floatPoints[11][0] - floatPoints[23][0], floatPoints[11][1] - floatPoints[23][1]))
                : shROkBase && hpROkBase
                  ? Math.max(1, Math.hypot(floatPoints[12][0] - floatPoints[24][0], floatPoints[12][1] - floatPoints[24][1]))
                  : 0;
          if (tLen > 1) {
            if (checkLandmarks(landmarks, [7, 11], 0.4) && floatPoints[11][1] > floatPoints[7][1]) {
              baseLeftEarShRatio = blend(baseLeftEarShRatio, (floatPoints[11][1] - floatPoints[7][1]) / tLen);
            }
            if (checkLandmarks(landmarks, [8, 12], 0.4) && floatPoints[12][1] > floatPoints[8][1]) {
              baseRightEarShRatio = blend(baseRightEarShRatio, (floatPoints[12][1] - floatPoints[8][1]) / tLen);
            }
          }
        }

        if (activePrimary !== null && prevPrimaryAngle !== null && prevPrimaryTimeMs !== null) {
          const dtSec = clamp((nowMs - prevPrimaryTimeMs) / 1000, 0.015, 0.5);
          const instSpeed = Math.abs(activePrimary - prevPrimaryAngle) / dtSec;
          smoothedSpeedDegPerSec = 0.72 * smoothedSpeedDegPerSec + 0.28 * instSpeed;
        }
        prevPrimaryAngle = activePrimary;
        prevPrimaryTimeMs = nowMs;

        const baseIssues = rehabAnalyzer.detectCompensations({
          leftPrimary,
          rightPrimary,
          activePrimary,
          activeSecondary,
          backAngle: trunkAngle,
          baseBackAngle: baseTrunkAngle,
          baseSecondaryAngle,
          currentState: phase,
        });
        const extraIssues = detectExtraCompensations({
          exerciseName: activeExercise,
          landmarks,
          floatPoints,
          worldLandmarks,
          selectedSide,
          activePrimary,
          phase,
          effectiveView,
          visibilityThreshold,
          angularSpeedDegPerSec: smoothedSpeedDegPerSec,
          baseline: {
            leftEarShRatio: baseLeftEarShRatio,
            rightEarShRatio: baseRightEarShRatio,
            kneeAnkleRatio: baseKneeAnkleRatio,
          },
        });
        const rawIssues = [...new Set([...baseIssues, ...extraIssues])];
        compensationIssues = prioritizeIssues(debounceIssues(rawIssues));

        const updated = rehabAnalyzer.analyze({
          primaryAngle: activePrimary,
          secondaryAngle: activeSecondary,
          backAngle: trunkAngle,
          compensationIssues,
          nowMs,
        });
        phase = updated.state;
        newRep = updated.newRep;
        feedbackText = rehabAnalyzer.getFeedback(activePrimary, phase);
      }

      if (newRep) {
        totalRepsRecorded += 1;
        const completedSet = Math.min(
          targetSets,
          Math.floor((totalRepsRecorded - 1) / targetReps) + 1
        );
        const sideConfidence = selectedSide === "LEFT" ? leftVisAvg : rightVisAvg;
        newRepMetric = formatRepForBackend({
          rep: newRep,
          repNumber: nextBackendRepNumber,
          setNumber: completedSet,
          exerciseName: activeExercise,
          angleSource,
          confidence: sideConfidence,
          feedback:
            newRep.compensation_issues.length > 0
              ? `${newRep.squat_depth_category} • ${newRep.compensation_issues.join(", ")}`
              : newRep.squat_depth_category,
        });
        nextBackendRepNumber += 1;
      }
    }

    const allCompleted = isSquat
      ? squatAnalyzer.getCompletedReps()
      : rehabAnalyzer.getCompletedReps();
    const lastRep = allCompleted.length ? allCompleted[allCompleted.length - 1] : null;
    const setNumber = Math.min(targetSets, Math.floor(totalRepsRecorded / targetReps) + 1);
    const repsInSet = totalRepsRecorded % targetReps;
    const priorityIssue = compensationIssues[0] || null;
    const priorityCue = priorityIssue ? ISSUE_META[priorityIssue]?.cue || priorityIssue : null;
    const faultZones = [...new Set(compensationIssues.map((i) => ISSUE_META[i]?.zone).filter(Boolean))];
    const baselineReady = !frontCalibrating && (baseTrunkAngle !== null || frontEstimator.isCalibrated());
    const formChecklist = buildFormChecklist({
      exerciseName: activeExercise,
      isConfident: isConfident && !frontCalibrating,
      activeIssues: compensationIssues,
      trunkAngle,
      activeSecondary,
      angularSpeedDegPerSec: smoothedSpeedDegPerSec,
    });

    return {
      poseDetected: true,
      isConfident,
      frontCalibrating,
      calibrationProgress: frontEstimator.getProgress(),
      exerciseName: activeExercise,
      rehabConfig: rehabAnalyzer?.config ?? null,
      selectedSide,
      angleSource,
      phase,
      repCount: totalRepsRecorded,
      setNumber,
      repsInSet,
      targetSets,
      targetReps,
      leftPrimary,
      rightPrimary,
      activePrimary,
      leftSecondary,
      rightSecondary,
      activeSecondary,
      trunkAngle,
      leftVisAvg,
      rightVisAvg,
      leftConfident,
      rightConfident,
      leftSecConfident,
      rightSecConfident,
      compensationIssues,
      priorityIssue,
      priorityCue,
      faultZones,
      angularSpeedDegPerSec: Math.round(smoothedSpeedDegPerSec),
      baselineReady,
      readiness: {
        poseDetected: true,
        bodyFramed: isConfident,
        baselineReady,
      },
      formChecklist,
      leaningWithoutSquat,
      feedbackText,
      newRepMetric,
      lastRep,
      allSetsComplete: totalRepsRecorded >= targetSets * targetReps,
    };
  };

  return {
    processFrame,
    reset,
    setViewMode,
    getExerciseName: () => activeExercise,
    getViewMode: () => activeViewMode,
  };
}

/**
 * Browser Web Speech API voice coach for live exercise cues and rep counts.
 */
export function createVoiceCoach({
  enabled = true,
  minGapMs = 1100,
  repeatCooldownMs = 3800,
} = {}) {
  let isEnabled = Boolean(enabled);
  let lastAnyMs = 0;
  let lastKeyMs = new Map();
  let lastRepSpoken = 0;
  let spokeCalibration = false;
  let spokeReady = false;
  let activeCaption = null;
  let activeCaptionUntil = 0;

  const supported =
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance === "function";

  const cancel = () => {
    if (supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech cancellation errors on unsupported devices
      }
    }
  };

  const speak = (text, key, { force = false, interrupt = true, nowMs = performance.now() } = {}) => {
    if (!isEnabled || !supported || !text) return null;
    if (!force) {
      if (nowMs - lastAnyMs < minGapMs) return null;
      const lastK = lastKeyMs.get(key) ?? -Infinity;
      if (nowMs - lastK < repeatCooldownMs) return null;
    }

    lastAnyMs = nowMs;
    lastKeyMs.set(key, nowMs);
    activeCaption = text;
    activeCaptionUntil = nowMs + 2200;

    try {
      if (interrupt) window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.rate = 1.08;
      utterance.volume = 1;
      window.speechSynthesis.speak(utterance);
    } catch {
      return null;
    }
    return text;
  };

  const update = (frame, nowMs = performance.now()) => {
    if (!isEnabled || !frame) return null;

    if (frame.repCount > lastRepSpoken) {
      lastRepSpoken = frame.repCount;
      return speak(`Rep ${frame.repCount}`, `rep_${frame.repCount}`, {
        force: true,
        interrupt: true,
        nowMs,
      });
    }

    if (frame.frontCalibrating && !spokeCalibration) {
      spokeCalibration = true;
      return speak("Stand straight to calibrate", "calibrate", { force: true, nowMs });
    }

    if (frame.isConfident && !frame.frontCalibrating && !spokeReady) {
      spokeReady = true;
      return speak("Ready. Begin when set.", "ready", { force: true, nowMs });
    }

    const topIssue = frame.priorityIssue || frame.compensationIssues[0];
    if (topIssue) {
      const prompt = ISSUE_PROMPTS[topIssue] || topIssue;
      return speak(prompt, `issue_${topIssue}`, { nowMs });
    }

    if (frame.leaningWithoutSquat) {
      return speak("Bend knees", "hinge", { nowMs });
    }

    return null;
  };

  const setEnabled = (next) => {
    isEnabled = Boolean(next);
    if (!isEnabled) {
      cancel();
      activeCaption = null;
      activeCaptionUntil = 0;
    }
  };

  const resetSession = () => {
    lastRepSpoken = 0;
    spokeCalibration = false;
    spokeReady = false;
    lastKeyMs = new Map();
    activeCaption = null;
    activeCaptionUntil = 0;
  };

  const getCaption = (nowMs = performance.now()) =>
    activeCaption && nowMs <= activeCaptionUntil ? activeCaption : null;

  return {
    supported,
    isEnabled: () => isEnabled,
    setEnabled,
    speak,
    update,
    resetSession,
    getCaption,
    close: cancel,
  };
}