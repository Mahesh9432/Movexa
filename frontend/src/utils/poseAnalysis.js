export const LANDMARKS = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
};

// Standard body bone connections matching MediaPipe's 33-point pose topology.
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

// Official MediaPipe Pose Landmarker float16 task bundles.
export const POSE_MODEL_VARIANTS = {
  full: {
    id: "full",
    label: "Balanced (Full)",
    shortLabel: "Full",
    sizeLabel: "~9 MB",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
    description: "Best balance of angle accuracy and smooth frame rate.",
  },
  heavy: {
    id: "heavy",
    label: "Accurate (Heavy)",
    shortLabel: "Heavy",
    sizeLabel: "~30 MB",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task",
    description: "Highest model capacity; slower in browser on laptops.",
  },
  lite: {
    id: "lite",
    label: "Fast (Lite)",
    shortLabel: "Lite",
    sizeLabel: "~5.5 MB",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
    description: "Fastest FPS for lower-power devices.",
  },
};

const JOINT_PRESETS = {
  knee: {
    key: "knee",
    label: "Knee",
    direction: "flexion",
    idealView: "side",
    viewTip: "Side view gives the cleanest knee bend reading.",
    left: [LANDMARKS.LEFT_HIP, LANDMARKS.LEFT_KNEE, LANDMARKS.LEFT_ANKLE],
    right: [LANDMARKS.RIGHT_HIP, LANDMARKS.RIGHT_KNEE, LANDMARKS.RIGHT_ANKLE],
    startThreshold: 155,
    peakThreshold: 110,
    minRom: 25,
    startCue: "Straighten your leg to start",
    peakCue: "Bend your knee further",
    returnCue: "Slowly return to straight",
  },
  elbow: {
    key: "elbow",
    label: "Elbow",
    direction: "flexion",
    idealView: "side",
    viewTip: "Stand slightly sideways so the elbow bend stays clear.",
    left: [LANDMARKS.LEFT_SHOULDER, LANDMARKS.LEFT_ELBOW, LANDMARKS.LEFT_WRIST],
    right: [
      LANDMARKS.RIGHT_SHOULDER,
      LANDMARKS.RIGHT_ELBOW,
      LANDMARKS.RIGHT_WRIST,
    ],
    startThreshold: 150,
    peakThreshold: 75,
    minRom: 35,
    startCue: "Extend your arm to start",
    peakCue: "Curl your arm up further",
    returnCue: "Lower your arm with control",
  },
  shoulder: {
    key: "shoulder",
    label: "Shoulder",
    direction: "elevation",
    idealView: "front",
    viewTip: "Face the camera for lateral raises, or stand sideways for front raises.",
    left: [LANDMARKS.LEFT_HIP, LANDMARKS.LEFT_SHOULDER, LANDMARKS.LEFT_ELBOW],
    right: [
      LANDMARKS.RIGHT_HIP,
      LANDMARKS.RIGHT_SHOULDER,
      LANDMARKS.RIGHT_ELBOW,
    ],
    startThreshold: 35,
    peakThreshold: 100,
    minRom: 30,
    startCue: "Rest your arm down at your side",
    peakCue: "Raise your arm higher",
    returnCue: "Slowly lower your arm",
  },
  hip: {
    key: "hip",
    label: "Hip",
    direction: "flexion",
    idealView: "side",
    viewTip: "Stand sideways to the camera for the clearest hip angle.",
    left: [LANDMARKS.LEFT_SHOULDER, LANDMARKS.LEFT_HIP, LANDMARKS.LEFT_KNEE],
    right: [
      LANDMARKS.RIGHT_SHOULDER,
      LANDMARKS.RIGHT_HIP,
      LANDMARKS.RIGHT_KNEE,
    ],
    startThreshold: 155,
    peakThreshold: 120,
    minRom: 20,
    startCue: "Stand or lie straight to start",
    peakCue: "Lift your knee or hip further",
    returnCue: "Return smoothly to start",
  },
  ankle: {
    key: "ankle",
    label: "Ankle",
    direction: "flexion",
    idealView: "side",
    viewTip: "Place the camera low and to the side of your foot.",
    left: [LANDMARKS.LEFT_KNEE, LANDMARKS.LEFT_ANKLE, LANDMARKS.LEFT_FOOT_INDEX],
    right: [
      LANDMARKS.RIGHT_KNEE,
      LANDMARKS.RIGHT_ANKLE,
      LANDMARKS.RIGHT_FOOT_INDEX,
    ],
    startThreshold: 120,
    peakThreshold: 95,
    minRom: 12,
    startCue: "Relax your foot to start",
    peakCue: "Flex your ankle further",
    returnCue: "Return slowly to neutral",
  },
};

function roundTo(value, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function smoothingFactor(dtSeconds, cutoffHz) {
  const r = 2 * Math.PI * cutoffHz * dtSeconds;
  return r / (r + 1);
}

function exponentialSmooth(alpha, value, prevValue) {
  return alpha * value + (1 - alpha) * prevValue;
}

/**
 * Adaptive 1€ (One Euro) low-pass filter (Casiez, Roussel & Vogel, CHI 2012).
 * Low cutoff suppresses jitter when stationary; higher speed raises the cutoff
 * so fast reps stay responsive without heavy phase lag.
 */
export class OneEuroFilter {
  constructor({
    minCutoff = 1.1,
    beta = 1.5,
    dCutoff = 1.0,
    maxGapSeconds = 0.5,
  } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.maxGapSeconds = maxGapSeconds;
    this.reset();
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrevMs = null;
  }

  filter(value, timestampMs) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return value;
    }

    if (
      this.xPrev === null ||
      this.tPrevMs === null ||
      typeof timestampMs !== "number" ||
      !Number.isFinite(timestampMs)
    ) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevMs = typeof timestampMs === "number" ? timestampMs : 0;
      return value;
    }

    const dtSeconds = (timestampMs - this.tPrevMs) / 1000;
    if (dtSeconds <= 0 || dtSeconds > this.maxGapSeconds) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevMs = timestampMs;
      return value;
    }

    const safeDt = Math.max(1e-3, dtSeconds);
    const dx = (value - this.xPrev) / safeDt;
    const alphaD = smoothingFactor(safeDt, this.dCutoff);
    const filteredDx = exponentialSmooth(alphaD, dx, this.dxPrev);

    const cutoff = this.minCutoff + this.beta * Math.abs(filteredDx);
    const alpha = smoothingFactor(safeDt, cutoff);
    const filteredX = exponentialSmooth(alpha, value, this.xPrev);

    this.xPrev = filteredX;
    this.dxPrev = filteredDx;
    this.tPrevMs = timestampMs;
    return filteredX;
  }
}

/**
 * Per-landmark 3-axis 1€ filter bank. Applies slightly stronger smoothing
 * to z because monocular depth carries higher frame-to-frame noise than x/y.
 */
export function createLandmarkSmoother({
  landmarkCount = 33,
  minCutoff = 1.1,
  beta = 1.5,
  zMinCutoff = 0.65,
  zBeta = 1.0,
  dCutoff = 1.0,
} = {}) {
  const filters = Array.from({ length: landmarkCount }, () => ({
    x: new OneEuroFilter({ minCutoff, beta, dCutoff }),
    y: new OneEuroFilter({ minCutoff, beta, dCutoff }),
    z: new OneEuroFilter({ minCutoff: zMinCutoff, beta: zBeta, dCutoff }),
  }));

  return {
    smooth(landmarks, timestampMs) {
      if (!Array.isArray(landmarks)) return null;

      return landmarks.map((pt, idx) => {
        if (!pt || idx >= filters.length) return pt;
        const bank = filters[idx];
        return {
          ...pt,
          x: bank.x.filter(pt.x, timestampMs),
          y: bank.y.filter(pt.y, timestampMs),
          z:
            typeof pt.z === "number" && Number.isFinite(pt.z)
              ? bank.z.filter(pt.z, timestampMs)
              : pt.z,
        };
      });
    },
    reset() {
      filters.forEach((bank) => {
        bank.x.reset();
        bank.y.reset();
        bank.z.reset();
      });
    },
  };
}

function getVisibility(pt) {
  return typeof pt?.visibility === "number" && Number.isFinite(pt.visibility)
    ? pt.visibility
    : 0;
}

function getPresence(pt) {
  return typeof pt?.presence === "number" && Number.isFinite(pt.presence)
    ? pt.presence
    : 1;
}

export function getPointScore(pt) {
  if (!pt) return 0;
  const vis = getVisibility(pt);
  const pres = getPresence(pt);
  return clamp(0.6 * vis + 0.4 * pres, 0, 1);
}

function isPointReliable(pt, minVisibility = 0.5, minPresence = 0.5, checkBounds = false) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  if (getVisibility(pt) < minVisibility) return false;
  if (getPresence(pt) < minPresence) return false;
  if (
    checkBounds &&
    (pt.x < -0.05 || pt.x > 1.05 || pt.y < -0.05 || pt.y > 1.05)
  ) {
    return false;
  }
  return true;
}

function angleBetweenVectors(u, v) {
  const magU = Math.hypot(u.x, u.y, u.z ?? 0);
  const magV = Math.hypot(v.x, v.y, v.z ?? 0);
  if (magU < 1e-6 || magV < 1e-6) return null;

  const dot = u.x * v.x + u.y * v.y + (u.z ?? 0) * (v.z ?? 0);
  const cosAngle = clamp(dot / (magU * magV), -1, 1);
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

function midpoint(a, b, includeZ = false) {
  if (!a || !b) return null;
  if (includeZ) {
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      z: ((a.z ?? 0) + (b.z ?? 0)) / 2,
    };
  }
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

/**
 * Aspect-ratio-corrected 2D angle (vertex at b).
 * MediaPipe normalizes x by videoWidth and y by videoHeight independently, so
 * multiplying x by aspectRatio = videoWidth / videoHeight restores uniform scale.
 */
export function calculateAngle2D(a, b, c, aspectRatio = 1) {
  if (!a || !b || !c) return null;
  const safeAspect =
    typeof aspectRatio === "number" && Number.isFinite(aspectRatio) && aspectRatio > 0
      ? aspectRatio
      : 1;

  return angleBetweenVectors(
    { x: (a.x - b.x) * safeAspect, y: a.y - b.y, z: 0 },
    { x: (c.x - b.x) * safeAspect, y: c.y - b.y, z: 0 }
  );
}

// Backward-compatible alias for earlier callers/tests.
export const calculateAngle = calculateAngle2D;

/**
 * True 3D joint angle from MediaPipe worldLandmarks (meters, hip-midpoint origin).
 */
export function calculateAngle3D(a, b, c) {
  if (!a || !b || !c) return null;
  if (
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(a.z) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y) ||
    !Number.isFinite(b.z) ||
    !Number.isFinite(c.x) ||
    !Number.isFinite(c.y) ||
    !Number.isFinite(c.z)
  ) {
    return null;
  }

  return angleBetweenVectors(
    { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z },
    { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z }
  );
}

function calculateTorsoRelativeAngle(
  landmarks,
  imageLandmarksForVisibility,
  jointKey,
  side,
  { is3D = false, aspectRatio = 1 } = {}
) {
  const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const lh = landmarks[LANDMARKS.LEFT_HIP];
  const rh = landmarks[LANDMARKS.RIGHT_HIP];

  const vLs = imageLandmarksForVisibility[LANDMARKS.LEFT_SHOULDER];
  const vRs = imageLandmarksForVisibility[LANDMARKS.RIGHT_SHOULDER];
  const vLh = imageLandmarksForVisibility[LANDMARKS.LEFT_HIP];
  const vRh = imageLandmarksForVisibility[LANDMARKS.RIGHT_HIP];

  if (
    !isPointReliable(vLs, 0.45, 0.45) ||
    !isPointReliable(vRs, 0.45, 0.45) ||
    !isPointReliable(vLh, 0.45, 0.45) ||
    !isPointReliable(vRh, 0.45, 0.45)
  ) {
    return null;
  }

  const safeAspect =
    !is3D && typeof aspectRatio === "number" && Number.isFinite(aspectRatio) && aspectRatio > 0
      ? aspectRatio
      : 1;

  const midShoulder = midpoint(ls, rs, is3D);
  const midHip = midpoint(lh, rh, is3D);

  if (!midShoulder || !midHip) return null;

  if (jointKey === "shoulder") {
    const shoulder =
      landmarks[
        side === "left" ? LANDMARKS.LEFT_SHOULDER : LANDMARKS.RIGHT_SHOULDER
      ];
    const elbow =
      landmarks[side === "left" ? LANDMARKS.LEFT_ELBOW : LANDMARKS.RIGHT_ELBOW];
    if (!shoulder || !elbow) return null;

    // Arm down alongside torso ~= 0 deg; horizontal raise ~= 90 deg; overhead ~= 180 deg.
    const torsoDown = {
      x: (midHip.x - midShoulder.x) * safeAspect,
      y: midHip.y - midShoulder.y,
      z: is3D ? (midHip.z ?? 0) - (midShoulder.z ?? 0) : 0,
    };
    const upperArm = {
      x: (elbow.x - shoulder.x) * safeAspect,
      y: elbow.y - shoulder.y,
      z: is3D ? (elbow.z ?? 0) - (shoulder.z ?? 0) : 0,
    };
    return angleBetweenVectors(torsoDown, upperArm);
  }

  if (jointKey === "hip") {
    const hip =
      landmarks[side === "left" ? LANDMARKS.LEFT_HIP : LANDMARKS.RIGHT_HIP];
    const knee =
      landmarks[side === "left" ? LANDMARKS.LEFT_KNEE : LANDMARKS.RIGHT_KNEE];
    if (!hip || !knee) return null;

    // Standing straight ~= 180 deg; thigh raised horizontal ~= 90 deg.
    const torsoUp = {
      x: (midShoulder.x - midHip.x) * safeAspect,
      y: midShoulder.y - midHip.y,
      z: is3D ? (midShoulder.z ?? 0) - (midHip.z ?? 0) : 0,
    };
    const thigh = {
      x: (knee.x - hip.x) * safeAspect,
      y: knee.y - hip.y,
      z: is3D ? (knee.z ?? 0) - (hip.z ?? 0) : 0,
    };
    return angleBetweenVectors(torsoUp, thigh);
  }

  return null;
}

export function resolveJointConfig(exercise) {
  const jointText = String(exercise?.target_joint || "").toLowerCase();
  const nameText = String(exercise?.name || "").toLowerCase();
  const combined = `${jointText} ${nameText}`;

  let preset = JOINT_PRESETS.knee;
  let usingDefaultJoint = false;

  if (/elbow|bicep|tricep|arm curl|curl/.test(combined)) {
    preset = JOINT_PRESETS.elbow;
  } else if (
    /shoulder|arm raise|lateral raise|overhead|abduction|deltoid/.test(combined)
  ) {
    preset = JOINT_PRESETS.shoulder;
  } else if (/ankle|calf|heel raise|dorsi|plantar/.test(combined)) {
    preset = JOINT_PRESETS.ankle;
  } else if (/hip|glute|bridge|march|leg lift|straight leg/.test(combined)) {
    preset = JOINT_PRESETS.hip;
  } else if (/knee|squat|lunge|quad|heel slide|hamstring/.test(combined)) {
    preset = JOINT_PRESETS.knee;
  } else {
    usingDefaultJoint = true;
  }

  let startThreshold = preset.startThreshold;
  let peakThreshold = preset.peakThreshold;

  // Use clinician-provided thresholds only when they describe a realistic
  // anatomical angle range (avoiding 0-90 relative ROM values overriding knee angles).
  const minT = exercise?.min_angle_threshold;
  const maxT = exercise?.max_angle_threshold;

  if (
    typeof minT === "number" &&
    typeof maxT === "number" &&
    Number.isFinite(minT) &&
    Number.isFinite(maxT) &&
    maxT - minT >= 25 &&
    maxT <= 180 &&
    (preset.direction === "elevation" ? minT >= 0 : minT >= 20)
  ) {
    const margin = Math.min(12, Math.max(5, (maxT - minT) * 0.1));
    if (preset.direction === "elevation") {
      startThreshold = roundTo(minT + margin, 1);
      peakThreshold = roundTo(maxT - margin, 1);
    } else {
      startThreshold = roundTo(maxT - margin, 1);
      peakThreshold = roundTo(minT + margin, 1);
    }
  }

  return {
    ...preset,
    startThreshold,
    peakThreshold,
    usingDefaultJoint,
  };
}

/**
 * Estimates user orientation relative to the camera using shoulder yaw (from 3D
 * world landmarks when present) or aspect-corrected shoulder-width/torso ratio.
 */
export function estimateCameraView(
  landmarks,
  jointConfig,
  { aspectRatio = 1, worldLandmarks = null } = {}
) {
  const idealView = jointConfig?.idealView || "side";
  const defaultTip = jointConfig?.viewTip || "";

  if (!Array.isArray(landmarks) || landmarks.length < 25) {
    return {
      view: "unknown",
      yawDegrees: null,
      idealView,
      tip: "",
    };
  }

  const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const lh = landmarks[LANDMARKS.LEFT_HIP];
  const rh = landmarks[LANDMARKS.RIGHT_HIP];

  if (
    !isPointReliable(ls, 0.4, 0.4) ||
    !isPointReliable(rs, 0.4, 0.4)
  ) {
    return {
      view: "unknown",
      yawDegrees: null,
      idealView,
      tip: "",
    };
  }

  let view = "unknown";
  let yawDegrees = null;

  if (
    Array.isArray(worldLandmarks) &&
    worldLandmarks.length >= 25 &&
    worldLandmarks[LANDMARKS.LEFT_SHOULDER] &&
    worldLandmarks[LANDMARKS.RIGHT_SHOULDER]
  ) {
    const wls = worldLandmarks[LANDMARKS.LEFT_SHOULDER];
    const wrs = worldLandmarks[LANDMARKS.RIGHT_SHOULDER];
    const dx = Math.abs(wls.x - wrs.x);
    const dz = Math.abs((wls.z ?? 0) - (wrs.z ?? 0));

    if (Math.hypot(dx, dz) > 0.05) {
      yawDegrees = roundTo((Math.atan2(dz, dx) * 180) / Math.PI, 1);
      if (yawDegrees <= 25) {
        view = "front";
      } else if (yawDegrees >= 55) {
        view = "side";
      } else {
        view = "diagonal";
      }
    }
  }

  if (view === "unknown" && isPointReliable(lh, 0.4, 0.4) && isPointReliable(rh, 0.4, 0.4)) {
    const safeAspect =
      typeof aspectRatio === "number" && Number.isFinite(aspectRatio) && aspectRatio > 0
        ? aspectRatio
        : 1;
    const midShoulder = midpoint(ls, rs, false);
    const midHip = midpoint(lh, rh, false);
    const torsoHeight = Math.hypot(
      (midShoulder.x - midHip.x) * safeAspect,
      midShoulder.y - midHip.y
    );
    const shoulderWidth = Math.hypot(
      (ls.x - rs.x) * safeAspect,
      ls.y - rs.y
    );

    if (torsoHeight > 0.08) {
      const ratio = shoulderWidth / torsoHeight;
      if (ratio >= 0.48) {
        view = "front";
      } else if (ratio <= 0.28) {
        view = "side";
      } else {
        view = "diagonal";
      }
    }
  }

  let tip = "";
  if (view !== "unknown" && view !== idealView) {
    if (view === "front" && idealView === "side") {
      tip = defaultTip;
    } else if (view === "side" && idealView === "front") {
      tip = defaultTip;
    }
  }

  return {
    view,
    yawDegrees,
    idealView,
    tip,
  };
}

export function pickBestSide(
  landmarks,
  jointConfig,
  {
    preferredSide = "auto",
    minVisibility = 0.5,
    minPresence = 0.5,
    aspectRatio = 1,
    worldLandmarks = null,
    angleMode = "auto",
    previousMode = null,
  } = {}
) {
  if (!Array.isArray(landmarks) || landmarks.length < 33 || !jointConfig) {
    return null;
  }

  const cameraView = estimateCameraView(landmarks, jointConfig, {
    aspectRatio,
    worldLandmarks,
  });

  const sidesToCheck =
    preferredSide === "left" || preferredSide === "right"
      ? [preferredSide]
      : ["left", "right"];

  let best = null;

  for (const side of sidesToCheck) {
    const indices = jointConfig[side];
    const pts = indices.map((idx) => landmarks[idx]);

    if (
      pts.some((p) => !isPointReliable(p, minVisibility, minPresence, false))
    ) {
      continue;
    }

    const visibilities = pts.map(getVisibility);
    const presences = pts.map(getPresence);
    const scores = pts.map(getPointScore);
    const minVis = Math.min(...visibilities);
    const avgScore =
      scores.reduce((sum, value) => sum + value, 0) / scores.length;

    const torso2D =
      jointConfig.key === "shoulder" || jointConfig.key === "hip"
        ? calculateTorsoRelativeAngle(landmarks, landmarks, jointConfig.key, side, {
            is3D: false,
            aspectRatio,
          })
        : null;
    const angle2D = torso2D ?? calculateAngle2D(pts[0], pts[1], pts[2], aspectRatio);

    let angle3D = null;
    let torso3D = null;
    if (Array.isArray(worldLandmarks) && worldLandmarks.length >= 33) {
      const wPts = indices.map((idx) => worldLandmarks[idx]);
      if (wPts.every(Boolean)) {
        torso3D =
          jointConfig.key === "shoulder" || jointConfig.key === "hip"
            ? calculateTorsoRelativeAngle(
                worldLandmarks,
                landmarks,
                jointConfig.key,
                side,
                { is3D: true }
              )
            : null;
        angle3D = torso3D ?? calculateAngle3D(wPts[0], wPts[1], wPts[2]);
      }
    }

    if (angle2D === null && angle3D === null) continue;

    const divergenceDeg =
      angle2D !== null && angle3D !== null
        ? roundTo(Math.abs(angle2D - angle3D), 1)
        : null;

    let modeUsed = "2d";
    if (angleMode === "3d" && angle3D !== null) {
      modeUsed = "3d";
    } else if (angleMode === "2d" && angle2D !== null) {
      modeUsed = "2d";
    } else if (angleMode === "auto") {
      if (angle2D === null && angle3D !== null) {
        modeUsed = "3d";
      } else if (angle3D !== null) {
        // Off-axis diagonal views distort 2D angles via foreshortening, so prefer 3D.
        // In clean front/side views, prefer aspect-corrected 2D to avoid monocular z noise.
        const yaw = cameraView.yawDegrees;
        if (yaw !== null) {
          const enter3D = yaw >= 28 && yaw <= 62;
          const stay3D = yaw >= 22 && yaw <= 68;
          const wants3D = previousMode === "3d" ? stay3D : enter3D;
          modeUsed = wants3D && (divergenceDeg === null || divergenceDeg <= 35) ? "3d" : "2d";
        } else if (cameraView.view === "diagonal") {
          modeUsed = divergenceDeg === null || divergenceDeg <= 35 ? "3d" : "2d";
        } else {
          modeUsed = "2d";
        }
      }
    } else if (angle2D === null) {
      modeUsed = "3d";
    }

    const activeAngle = modeUsed === "3d" ? angle3D : angle2D;
    if (activeAngle === null) continue;

    let confidence = clamp(avgScore, 0, 1);
    const highDivergence = divergenceDeg !== null && divergenceDeg > 25;
    if (highDivergence) {
      confidence = roundTo(Math.max(0.25, confidence * 0.85), 3);
    } else {
      confidence = roundTo(confidence, 3);
    }

    if (!best || avgScore > best._rawScore) {
      best = {
        side,
        indices,
        angle: roundTo(activeAngle, 2),
        angle2D: angle2D === null ? null : roundTo(angle2D, 2),
        angle3D: angle3D === null ? null : roundTo(angle3D, 2),
        modeUsed,
        divergenceDeg,
        highDivergence,
        confidence,
        minVisibility: roundTo(minVis, 3),
        minPresence: roundTo(Math.min(...presences), 3),
        torsoRelative: modeUsed === "3d" ? torso3D !== null : torso2D !== null,
        cameraView,
        aspectRatio: roundTo(aspectRatio, 3),
        _rawScore: avgScore,
      };
    }
  }

  if (!best) return null;
  const { _rawScore, ...clean } = best;
  void _rawScore;
  return clean;
}

export function detectCompensation(
  landmarks,
  jointKey,
  { aspectRatio = 1, worldLandmarks = null, cameraView = null } = {}
) {
  const flags = {};
  const issues = [];

  if (!Array.isArray(landmarks) || landmarks.length < 25) {
    return { flags, issues };
  }

  const safeAspect =
    typeof aspectRatio === "number" && Number.isFinite(aspectRatio) && aspectRatio > 0
      ? aspectRatio
      : 1;

  const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const lh = landmarks[LANDMARKS.LEFT_HIP];
  const rh = landmarks[LANDMARKS.RIGHT_HIP];

  if (
    isPointReliable(ls, 0.45, 0.45) &&
    isPointReliable(rs, 0.45, 0.45) &&
    isPointReliable(lh, 0.45, 0.45) &&
    isPointReliable(rh, 0.45, 0.45)
  ) {
    let leanDeg = null;
    if (
      Array.isArray(worldLandmarks) &&
      worldLandmarks.length >= 25 &&
      worldLandmarks[LANDMARKS.LEFT_SHOULDER] &&
      worldLandmarks[LANDMARKS.RIGHT_SHOULDER] &&
      worldLandmarks[LANDMARKS.LEFT_HIP] &&
      worldLandmarks[LANDMARKS.RIGHT_HIP]
    ) {
      const wMidS = midpoint(
        worldLandmarks[LANDMARKS.LEFT_SHOULDER],
        worldLandmarks[LANDMARKS.RIGHT_SHOULDER],
        true
      );
      const wMidH = midpoint(
        worldLandmarks[LANDMARKS.LEFT_HIP],
        worldLandmarks[LANDMARKS.RIGHT_HIP],
        true
      );
      // World y points downward, so upward vertical is (0, -1, 0).
      leanDeg = angleBetweenVectors(
        { x: wMidS.x - wMidH.x, y: wMidS.y - wMidH.y, z: wMidS.z - wMidH.z },
        { x: 0, y: -1, z: 0 }
      );
    }

    const midShoulder = midpoint(ls, rs, false);
    const midHip = midpoint(lh, rh, false);
    const dx = Math.abs(midShoulder.x - midHip.x) * safeAspect;
    const dy = Math.abs(midHip.y - midShoulder.y);
    const torsoHeight = Math.hypot(dx, dy);

    if (leanDeg === null && dy > 0.05) {
      leanDeg = (Math.atan2(dx, dy) * 180) / Math.PI;
    }

    if (leanDeg !== null && leanDeg > 25) {
      flags.excessive_trunk_lean = true;
      issues.push("Excessive trunk lean detected");
    }

    if (jointKey === "shoulder" && torsoHeight > 0.08) {
      // Scale-invariant shoulder hike check normalized by torso length.
      const normalizedShoulderDiff = Math.abs(ls.y - rs.y) / torsoHeight;
      if (normalizedShoulderDiff > 0.14) {
        flags.shoulder_asymmetry = true;
        issues.push("Keep both shoulders level");
      }
    }
  }

  // Frontal-plane knee valgus check (only reliable when facing camera).
  if (
    jointKey === "knee" &&
    landmarks.length >= 29 &&
    cameraView?.view === "front"
  ) {
    const lHip = landmarks[LANDMARKS.LEFT_HIP];
    const rHip = landmarks[LANDMARKS.RIGHT_HIP];
    const lKnee = landmarks[LANDMARKS.LEFT_KNEE];
    const rKnee = landmarks[LANDMARKS.RIGHT_KNEE];
    const lAnkle = landmarks[LANDMARKS.LEFT_ANKLE];
    const rAnkle = landmarks[LANDMARKS.RIGHT_ANKLE];

    const allVisible = [lHip, rHip, lKnee, rKnee, lAnkle, rAnkle].every((pt) =>
      isPointReliable(pt, 0.55, 0.55)
    );

    if (allVisible) {
      const hipWidth = Math.abs(lHip.x - rHip.x) * safeAspect;
      if (hipWidth > 0.04) {
        // Compute inward medial deviation of each knee from its hip-ankle line.
        const projectDeviation = (hip, knee, ankle) => {
          const spanY = ankle.y - hip.y;
          if (Math.abs(spanY) < 0.08) return 0;
          const t = clamp((knee.y - hip.y) / spanY, 0, 1);
          const expectedX = hip.x + (ankle.x - hip.x) * t;
          return (knee.x - expectedX) * safeAspect;
        };

        const bodyMidX = (lHip.x + rHip.x) / 2;
        const leftSign = lHip.x >= bodyMidX ? -1 : 1; // direction toward midline
        const rightSign = -leftSign;

        const leftInward = projectDeviation(lHip, lKnee, lAnkle) * leftSign;
        const rightInward = projectDeviation(rHip, rKnee, rAnkle) * rightSign;

        if (
          leftInward / hipWidth > 0.22 ||
          rightInward / hipWidth > 0.22
        ) {
          flags.possible_knee_valgus = true;
          issues.push("Keep knees aligned over your toes");
        }
      }
    }
  }

  return { flags, issues };
}

function isAtStart(angle, config) {
  return config.direction === "elevation"
    ? angle <= config.startThreshold
    : angle >= config.startThreshold;
}

function isAtPeak(angle, config) {
  return config.direction === "elevation"
    ? angle >= config.peakThreshold
    : angle <= config.peakThreshold;
}

function computeProgress(angle, config) {
  if (typeof angle !== "number" || !Number.isFinite(angle)) return 0;
  const span = config.peakThreshold - config.startThreshold;
  if (Math.abs(span) < 1) return 0;
  return roundTo(clamp((angle - config.startThreshold) / span, 0, 1), 3);
}

export function createRepTracker({
  targetSets = 3,
  targetReps = 10,
  jointConfig,
  restSeconds = 15,
  minRepDurationMs = 500,
  confirmFrames = 3,
  smoothingAlpha = null,
  existingRepCount = 0,
}) {
  const safeTargetSets = Math.max(1, Math.floor(Number(targetSets) || 1));
  const safeTargetReps = Math.max(1, Math.floor(Number(targetReps) || 1));
  const safeRestMs = Math.max(0, Math.floor(Number(restSeconds) || 0) * 1000);
  const safeConfirmFrames = Math.max(1, Math.floor(Number(confirmFrames) || 1));

  const defaultThresholds = {
    startThreshold: jointConfig.startThreshold,
    peakThreshold: jointConfig.peakThreshold,
  };
  let activeConfig = { ...jointConfig };
  let isCalibrated = false;

  let currentSet = Math.min(
    safeTargetSets,
    Math.floor(existingRepCount / safeTargetReps) + 1
  );
  let repsInSet = existingRepCount % safeTargetReps;
  let totalReps = existingRepCount;
  let phase = "waiting_start"; // waiting_start | ready | in_rep
  let sessionMode = "active"; // active | resting | completed
  let restEndsAtMs = null;

  let currentAngle = null;
  let smoothedAngle = null;
  let lastAngle2D = null;
  let lastAngle3D = null;
  let lastModeUsed = "2d";
  let lastDivergenceDeg = null;
  let lastCameraView = null;
  let lastUpdateMs = null;
  let prevFilteredAngle = null;

  let startStreak = 0;
  let peakStreak = 0;
  let lastStartAngle = null;
  let lastStartAngle2D = null;
  let lastStartAngle3D = null;
  let leftStartAtMs = null;
  let currentRep = null;
  let lastFeedback = activeConfig.startCue;
  let eventSeq = 0;
  let lastEvent = null;
  const recordedReps = [];

  function emitEvent(type, title, message, timestampMs = Date.now()) {
    eventSeq += 1;
    lastEvent = {
      id: eventSeq,
      type,
      title,
      message,
      timestampMs,
    };
  }

  if (existingRepCount >= safeTargetSets * safeTargetReps) {
    currentSet = safeTargetSets;
    repsInSet = safeTargetReps;
    sessionMode = "completed";
    lastFeedback = "All target sets and repetitions are complete.";
  }

  function startNextSet(nowMs = Date.now()) {
    if (sessionMode === "resting") {
      currentSet += 1;
      repsInSet = 0;
      phase = "waiting_start";
      sessionMode = "active";
      restEndsAtMs = null;
      currentRep = null;
      startStreak = 0;
      peakStreak = 0;
      leftStartAtMs = null;
      lastStartAngle = null;
      lastStartAngle2D = null;
      lastStartAngle3D = null;
      lastFeedback = `Set ${currentSet} started. ${activeConfig.startCue}.`;
      emitEvent("set", `Set ${currentSet}`, activeConfig.startCue, nowMs);
    }
  }

  function calibrateStart(angle, nowMs = Date.now()) {
    if (typeof angle !== "number" || !Number.isFinite(angle)) {
      return { ok: false, message: "Hold still in view before calibrating." };
    }

    if (activeConfig.direction === "elevation") {
      const nextStart = roundTo(
        clamp(angle + 8, 2, activeConfig.peakThreshold - 20),
        1
      );
      activeConfig = { ...activeConfig, startThreshold: nextStart };
    } else {
      const nextStart = roundTo(
        clamp(angle - 8, activeConfig.peakThreshold + 20, 178),
        1
      );
      activeConfig = { ...activeConfig, startThreshold: nextStart };
    }

    isCalibrated = true;
    phase = "ready";
    startStreak = 0;
    peakStreak = 0;
    leftStartAtMs = null;
    lastStartAngle = angle;
    lastStartAngle2D = null;
    lastStartAngle3D = null;
    currentRep = null;

    const message = `Start angle calibrated from ${Math.round(angle)}° (threshold ${Math.round(activeConfig.startThreshold)}°).`;
    lastFeedback = message;
    emitEvent("calibrated", "Start Calibrated", message, nowMs);
    return { ok: true, message, startThreshold: activeConfig.startThreshold };
  }

  function resetCalibration(nowMs = Date.now()) {
    activeConfig = {
      ...activeConfig,
      startThreshold: defaultThresholds.startThreshold,
      peakThreshold: defaultThresholds.peakThreshold,
    };
    isCalibrated = false;
    startStreak = 0;
    peakStreak = 0;
    leftStartAtMs = null;
    const message = `Thresholds reset to default (${Math.round(activeConfig.startThreshold)}° / ${Math.round(activeConfig.peakThreshold)}°).`;
    lastFeedback = message;
    emitEvent("calibrated", "Calibration Reset", message, nowMs);
  }

  function finalizeRep(nowMs, side) {
    const durationMs = Math.max(0, nowMs - currentRep.startedAtMs);
    if (durationMs < minRepDurationMs) {
      phase = "ready";
      currentRep = null;
      startStreak = 0;
      peakStreak = 0;
      leftStartAtMs = null;
      lastStartAngle = smoothedAngle;
      lastStartAngle2D = lastAngle2D;
      lastStartAngle3D = lastAngle3D;
      lastFeedback = "Move slower with control to count the rep.";
      emitEvent(
        "warning",
        "Too fast",
        "Move slower with control so each rep registers accurately.",
        nowMs
      );
      return null;
    }

    const romDegrees = roundTo(
      Math.max(0, currentRep.maxAngle - currentRep.minAngle),
      1
    );
    const rom2DDegrees =
      currentRep.minAngle2D !== null && currentRep.maxAngle2D !== null
        ? roundTo(Math.max(0, currentRep.maxAngle2D - currentRep.minAngle2D), 1)
        : null;
    const rom3DDegrees =
      currentRep.minAngle3D !== null && currentRep.maxAngle3D !== null
        ? roundTo(Math.max(0, currentRep.maxAngle3D - currentRep.minAngle3D), 1)
        : null;

    const avgConfidence = roundTo(
      currentRep.confidenceSum / Math.max(1, currentRep.sampleCount),
      3
    );
    const avgDivergence =
      currentRep.divergenceCount > 0
        ? roundTo(currentRep.divergenceSum / currentRep.divergenceCount, 1)
        : null;

    const isAssessed = currentRep.sampleCount >= 3 && avgConfidence >= 0.5;
    const assessmentStatus = isAssessed ? "ASSESSED" : "UNABLE_TO_ASSESS";

    const issueList = Array.from(currentRep.issues);
    const compFlags = { ...currentRep.flags };

    const toPeakMs = Math.max(0, currentRep.peakAtMs - currentRep.startedAtMs);
    const fromPeakMs = Math.max(0, nowMs - currentRep.peakAtMs);

    if (
      isAssessed &&
      (currentRep.peakVelocityDegS > 280 ||
        (fromPeakMs > 0 && fromPeakMs < 220))
    ) {
      compFlags.fast_uncontrolled_tempo = true;
      issueList.push("Uncontrolled tempo — slow down the return phase");
    }

    const lowRom = isAssessed && romDegrees < activeConfig.minRom;
    if (lowRom) {
      issueList.push("Partial range of motion");
    }

    let feedback = "Good controlled rep!";
    if (!isAssessed) {
      feedback = "Joint was partly hidden — keep your full body in view.";
    } else if (compFlags.possible_knee_valgus) {
      feedback = "Keep your knees tracking over your toes.";
    } else if (lowRom) {
      feedback = "Try to move through a fuller range of motion on the next rep.";
    } else if (compFlags.excessive_trunk_lean) {
      feedback = "Good rep — try to keep your torso upright.";
    } else if (compFlags.shoulder_asymmetry) {
      feedback = "Good rep — keep both shoulders level.";
    } else if (compFlags.fast_uncontrolled_tempo) {
      feedback = "Good rep — slow down as you return to start.";
    }

    totalReps += 1;
    repsInSet += 1;

    const metric = {
      rep_number: totalReps,
      assessment_status: assessmentStatus,
      range_of_motion: isAssessed ? romDegrees : null,
      confidence: clamp(avgConfidence, 0, 1),
      movement_data: {
        set_number: currentSet,
        rep_in_set: repsInSet,
        target_joint: activeConfig.label,
        side,
        min_angle: roundTo(currentRep.minAngle, 1),
        max_angle: roundTo(currentRep.maxAngle, 1),
        rom_degrees: romDegrees,
        rom_2d_degrees: rom2DDegrees,
        rom_3d_degrees: rom3DDegrees,
        angle_mode_used: currentRep.primaryModeUsed,
        camera_view: currentRep.cameraView || "unknown",
        torso_relative: currentRep.torsoRelative,
        aspect_ratio: currentRep.aspectRatio,
        avg_2d_3d_divergence: avgDivergence,
        duration_seconds: roundTo(durationMs / 1000, 2),
        to_peak_seconds: roundTo(toPeakMs / 1000, 2),
        from_peak_seconds: roundTo(fromPeakMs / 1000, 2),
        hold_at_peak_seconds: roundTo(currentRep.holdAtPeakMs / 1000, 2),
        peak_velocity_deg_s: roundTo(currentRep.peakVelocityDegS, 1),
        sample_count: currentRep.sampleCount,
      },
      compensation_flags: compFlags,
      detected_issues: issueList,
      feedback,
    };

    recordedReps.push(metric);
    currentRep = null;
    phase = "ready";
    startStreak = 0;
    peakStreak = 0;
    leftStartAtMs = null;
    lastStartAngle = smoothedAngle;
    lastStartAngle2D = lastAngle2D;
    lastStartAngle3D = lastAngle3D;

    if (repsInSet >= safeTargetReps) {
      if (currentSet >= safeTargetSets) {
        sessionMode = "completed";
        lastFeedback = `All ${safeTargetSets} sets complete! Save & Complete your session.`;
        emitEvent(
          "complete",
          "Workout Complete!",
          `Finished ${safeTargetSets} sets (${totalReps} reps). Ready to save.`,
          nowMs
        );
      } else if (safeRestMs > 0) {
        sessionMode = "resting";
        restEndsAtMs = nowMs + safeRestMs;
        lastFeedback = `Set ${currentSet} complete! Rest before Set ${currentSet + 1}.`;
        emitEvent(
          "set",
          `Set ${currentSet} Complete`,
          `${Math.round(safeRestMs / 1000)}s rest before Set ${currentSet + 1}.`,
          nowMs
        );
      } else {
        currentSet += 1;
        repsInSet = 0;
        phase = "waiting_start";
        lastFeedback = `Set ${currentSet - 1} complete! Starting Set ${currentSet}.`;
        emitEvent(
          "set",
          `Set ${currentSet - 1} Complete`,
          `Starting Set ${currentSet} now.`,
          nowMs
        );
      }
    } else {
      lastFeedback = `Rep ${repsInSet}/${safeTargetReps} — ${feedback}`;
      emitEvent(
        issueList.length > 0 ? "warning" : "rep",
        `Rep ${repsInSet} / ${safeTargetReps} • ${romDegrees}°`,
        feedback,
        nowMs
      );
    }

    return metric;
  }

  function getSnapshot(nowMs = Date.now()) {
    const restRemainingSeconds =
      sessionMode === "resting" && restEndsAtMs !== null
        ? Math.max(0, Math.ceil((restEndsAtMs - nowMs) / 1000))
        : 0;

    return {
      sessionMode,
      phase,
      currentSet,
      targetSets: safeTargetSets,
      repsInSet,
      targetReps: safeTargetReps,
      totalReps,
      targetTotalReps: safeTargetSets * safeTargetReps,
      currentAngle: currentAngle === null ? null : roundTo(currentAngle, 1),
      smoothedAngle: smoothedAngle === null ? null : roundTo(smoothedAngle, 1),
      angle2D: lastAngle2D === null ? null : roundTo(lastAngle2D, 1),
      angle3D: lastAngle3D === null ? null : roundTo(lastAngle3D, 1),
      modeUsed: lastModeUsed,
      divergenceDeg: lastDivergenceDeg,
      cameraView: lastCameraView,
      progressRatio: computeProgress(smoothedAngle, activeConfig),
      startThreshold: activeConfig.startThreshold,
      peakThreshold: activeConfig.peakThreshold,
      isCalibrated,
      restRemainingSeconds,
      feedback: lastFeedback,
      lastEvent,
      recordedReps: [...recordedReps],
    };
  }

  function update({
    angle,
    angle2D = null,
    angle3D = null,
    modeUsed = "2d",
    divergenceDeg = null,
    cameraView = null,
    torsoRelative = false,
    aspectRatio = 1,
    confidence = 0,
    side = "right",
    compensation = null,
    nowMs = Date.now(),
  }) {
    if (sessionMode === "resting") {
      if (restEndsAtMs !== null && nowMs >= restEndsAtMs) {
        startNextSet(nowMs);
      } else {
        return { repCompleted: null, snapshot: getSnapshot(nowMs) };
      }
    }

    if (sessionMode === "completed") {
      return { repCompleted: null, snapshot: getSnapshot(nowMs) };
    }

    if (typeof angle !== "number" || !Number.isFinite(angle)) {
      return { repCompleted: null, snapshot: getSnapshot(nowMs) };
    }

    currentAngle = angle;
    lastAngle2D = angle2D;
    lastAngle3D = angle3D;
    lastModeUsed = modeUsed;
    lastDivergenceDeg = divergenceDeg;
    lastCameraView = cameraView;

    // Landmarks are already 1€-smoothed in live mode; smoothingAlpha stays optional
    // for raw callers or deterministic unit tests.
    if (typeof smoothingAlpha === "number" && smoothingAlpha > 0 && smoothingAlpha < 1) {
      smoothedAngle =
        smoothedAngle === null
          ? angle
          : smoothingAlpha * angle + (1 - smoothingAlpha) * smoothedAngle;
    } else {
      smoothedAngle = angle;
    }

    const dtMs =
      lastUpdateMs !== null ? Math.max(0, nowMs - lastUpdateMs) : 0;
    const instVelocityDegS =
      prevFilteredAngle !== null && dtMs >= 15
        ? Math.abs(smoothedAngle - prevFilteredAngle) / (dtMs / 1000)
        : 0;
    lastUpdateMs = nowMs;
    prevFilteredAngle = smoothedAngle;

    let repCompleted = null;

    if (phase === "waiting_start") {
      if (isAtStart(smoothedAngle, activeConfig)) {
        startStreak += 1;
        if (startStreak >= safeConfirmFrames) {
          phase = "ready";
          startStreak = 0;
          peakStreak = 0;
          leftStartAtMs = null;
          lastStartAngle = smoothedAngle;
          lastStartAngle2D = angle2D;
          lastStartAngle3D = angle3D;
          lastFeedback = `Ready! ${activeConfig.peakCue}.`;
          emitEvent("ready", "Position Ready", activeConfig.peakCue, nowMs);
        }
      } else {
        startStreak = 0;
        lastFeedback = activeConfig.startCue;
      }
    } else if (phase === "ready") {
      if (isAtStart(smoothedAngle, activeConfig)) {
        peakStreak = 0;
        leftStartAtMs = null;
        lastStartAngle = smoothedAngle;
        lastStartAngle2D = angle2D;
        lastStartAngle3D = angle3D;
        lastFeedback = activeConfig.peakCue;
      } else {
        if (leftStartAtMs === null) {
          leftStartAtMs = nowMs;
        }
        if (isAtPeak(smoothedAngle, activeConfig)) {
          peakStreak += 1;
          if (peakStreak >= safeConfirmFrames) {
            phase = "in_rep";
            peakStreak = 0;
            startStreak = 0;
            const startA = lastStartAngle ?? smoothedAngle;
            const startA2D =
              lastStartAngle2D !== null ? lastStartAngle2D : angle2D;
            const startA3D =
              lastStartAngle3D !== null ? lastStartAngle3D : angle3D;
            currentRep = {
              startedAtMs: leftStartAtMs ?? nowMs,
              peakAtMs: nowMs,
              minAngle: Math.min(smoothedAngle, startA),
              maxAngle: Math.max(smoothedAngle, startA),
              peakExtremeAngle: smoothedAngle,
              minAngle2D:
                angle2D === null
                  ? startA2D
                  : Math.min(angle2D, startA2D ?? angle2D),
              maxAngle2D:
                angle2D === null
                  ? startA2D
                  : Math.max(angle2D, startA2D ?? angle2D),
              minAngle3D:
                angle3D === null
                  ? startA3D
                  : Math.min(angle3D, startA3D ?? angle3D),
              maxAngle3D:
                angle3D === null
                  ? startA3D
                  : Math.max(angle3D, startA3D ?? angle3D),
              primaryModeUsed: modeUsed,
              cameraView: cameraView?.view || "unknown",
              torsoRelative,
              aspectRatio: roundTo(aspectRatio, 3),
              confidenceSum: confidence,
              sampleCount: 1,
              divergenceSum: divergenceDeg ?? 0,
              divergenceCount: divergenceDeg !== null ? 1 : 0,
              holdAtPeakMs: 0,
              peakVelocityDegS: instVelocityDegS,
              flags: {},
              issues: new Set(),
            };
            if (compensation?.flags) {
              Object.assign(currentRep.flags, compensation.flags);
            }
            if (compensation?.issues) {
              compensation.issues.forEach((issue) => currentRep.issues.add(issue));
            }
            lastFeedback = activeConfig.returnCue;
          }
        } else {
          peakStreak = 0;
          lastFeedback = activeConfig.peakCue;
        }
      }
    } else if (phase === "in_rep" && currentRep) {
      currentRep.minAngle = Math.min(currentRep.minAngle, smoothedAngle);
      currentRep.maxAngle = Math.max(currentRep.maxAngle, smoothedAngle);
      if (angle2D !== null) {
        currentRep.minAngle2D =
          currentRep.minAngle2D === null
            ? angle2D
            : Math.min(currentRep.minAngle2D, angle2D);
        currentRep.maxAngle2D =
          currentRep.maxAngle2D === null
            ? angle2D
            : Math.max(currentRep.maxAngle2D, angle2D);
      }
      if (angle3D !== null) {
        currentRep.minAngle3D =
          currentRep.minAngle3D === null
            ? angle3D
            : Math.min(currentRep.minAngle3D, angle3D);
        currentRep.maxAngle3D =
          currentRep.maxAngle3D === null
            ? angle3D
            : Math.max(currentRep.maxAngle3D, angle3D);
      }

      const isMoreExtreme =
        activeConfig.direction === "elevation"
          ? smoothedAngle > currentRep.peakExtremeAngle
          : smoothedAngle < currentRep.peakExtremeAngle;
      if (isMoreExtreme) {
        currentRep.peakExtremeAngle = smoothedAngle;
        currentRep.peakAtMs = nowMs;
      }

      if (isAtPeak(smoothedAngle, activeConfig) && dtMs > 0 && dtMs < 500) {
        currentRep.holdAtPeakMs += dtMs;
      }
      currentRep.peakVelocityDegS = Math.max(
        currentRep.peakVelocityDegS,
        instVelocityDegS
      );

      currentRep.confidenceSum += confidence;
      currentRep.sampleCount += 1;
      if (divergenceDeg !== null) {
        currentRep.divergenceSum += divergenceDeg;
        currentRep.divergenceCount += 1;
      }

      if (compensation?.flags) {
        Object.assign(currentRep.flags, compensation.flags);
      }
      if (compensation?.issues) {
        compensation.issues.forEach((issue) => currentRep.issues.add(issue));
      }

      if (isAtStart(smoothedAngle, activeConfig)) {
        startStreak += 1;
        if (startStreak >= safeConfirmFrames) {
          repCompleted = finalizeRep(nowMs, side);
        }
      } else {
        startStreak = 0;
        if (compensation?.issues?.length) {
          lastFeedback = compensation.issues[0];
        }
      }
    }

    return { repCompleted, snapshot: getSnapshot(nowMs) };
  }

  return {
    update,
    skipRest: (nowMs = Date.now()) => startNextSet(nowMs),
    calibrateStart,
    resetCalibration,
    tick(nowMs = Date.now()) {
      if (sessionMode === "resting" && restEndsAtMs !== null && nowMs >= restEndsAtMs) {
        startNextSet(nowMs);
      }
      return getSnapshot(nowMs);
    },
    getSnapshot,
  };
}