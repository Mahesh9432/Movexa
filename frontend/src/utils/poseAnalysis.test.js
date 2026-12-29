import test from "node:test";
import assert from "node:assert/strict";

import {
  EXERCISE_ORDER,
  buildFormChecklist,
  calculateAngle,
  calculateTrunkAngle,
  checkLandmarks,
  computeRepProgress,
  createAngleSmoother,
  createFrontViewEstimator,
  createRehabExerciseAnalyzer,
  createSquatAnalyzer,
  detectExtraCompensations,
  detectSquatCompensations,
  formatRepForBackend,
  getExerciseMeta,
  matchExerciseKey,
  prioritizeIssues,
} from "./poseAnalysis.js";

test("calculateAngle matches 2D and 3D reference cases", () => {
  assert.equal(Math.round(calculateAngle([0, 1], [0, 0], [1, 0]) * 10) / 10, 90.0);
  assert.equal(Math.round(calculateAngle([-1, 0], [0, 0], [1, 0]) * 10) / 10, 180.0);
  assert.equal(Math.round(calculateAngle([-1, 0, 0], [0, 0, 0], [1, 1, 0]) * 10) / 10, 135.0);
  assert.equal(calculateAngle([0, 0], [0, 0], [1, 0]), null);
  assert.equal(calculateAngle([NaN, 0], [0, 0], [1, 0]), null);
});

test("calculateTrunkAngle measures inclination in 2D and 3D", () => {
  assert.equal(calculateTrunkAngle([0, 0], [0, 10]), 0);
  assert.equal(calculateTrunkAngle([10, 0], [0, 10]), 45);
  assert.equal(calculateTrunkAngle([0, 0, 10], [0, 10, 0]), 45);
});

test("createAngleSmoother despikes, responds to fast motion, and resets on null", () => {
  const smoother = createAngleSmoother({ minAlpha: 0.22, maxAlpha: 0.8, speedScale: 12 });
  assert.equal(smoother.smooth(160), 160);
  assert.equal(smoother.smooth(160), 160);
  // Single spike rejected by 3-sample median
  assert.equal(smoother.smooth(90), 160);
  // Fast real step responds quickly
  const stepped = smoother.smooth(100);
  assert.ok(stepped < 130, `expected fast drop, got ${stepped}`);
  // Dropout clears history cleanly
  assert.equal(smoother.smooth(null), null);
  assert.equal(smoother.smooth(175), 175);
});

test("checkLandmarks rejects missing, low-visibility, and non-finite points", () => {
  const pts = [{ x: 0.5, y: 0.5, visibility: 0.9 }, { x: 0.6, y: 0.6, visibility: 0.2 }];
  assert.equal(checkLandmarks(pts, [0], 0.5), true);
  assert.equal(checkLandmarks(pts, [0, 1], 0.5), false);
  assert.equal(checkLandmarks([{ x: NaN, y: 0.5, visibility: 0.9 }], [0], 0.5), false);
});

test("detectSquatCompensations catches forward lean, asymmetry, hip asymmetry, and hip hinge", () => {
  assert.deepEqual(
    detectSquatCompensations({
      leftKneeAngle: 170,
      rightKneeAngle: 168,
      trunkAngle: 10,
      squatState: "STANDING",
    }),
    []
  );
  assert.deepEqual(
    detectSquatCompensations({ leftKneeAngle: 120, rightKneeAngle: 118, trunkAngle: 50 }),
    ["Excessive Forward Lean"]
  );
  assert.deepEqual(
    detectSquatCompensations({ leftKneeAngle: 100, rightKneeAngle: 125, trunkAngle: 20 }),
    ["Asymmetrical Squat"]
  );
  assert.deepEqual(
    detectSquatCompensations({
      leftKneeAngle: 110,
      rightKneeAngle: 112,
      trunkAngle: 20,
      leftHipAngle: 90,
      rightHipAngle: 112,
      activeKneeAngle: 110,
    }),
    ["Hip Asymmetry"]
  );
  assert.deepEqual(
    detectSquatCompensations({
      leftKneeAngle: 160,
      rightKneeAngle: 160,
      trunkAngle: 35,
      activeKneeAngle: 160,
      activeHipAngle: 110,
      squatState: "STANDING",
      hipDropRatio: 0.05,
    }),
    ["Hip Hinge (Bend Knees)"]
  );
});

test("front view estimator calibrates standing baseline and tracks parallel squat depth", () => {
  const est = createFrontViewEstimator({ calibrationFrames: 5 });
  const standing = Array.from({ length: 33 }, () => [500, 300]);
  standing[11] = [440, 200];
  standing[12] = [560, 200];
  standing[23] = [460, 380];
  standing[24] = [540, 380];
  standing[25] = [460, 520];
  standing[26] = [540, 520];
  standing[27] = [460, 660];
  standing[28] = [540, 660];

  for (let i = 0; i < 5; i += 1) {
    est.estimate(standing, true, true, true, null);
  }
  const resStand = est.estimate(standing, true, true, true, null);
  assert.equal(resStand.calibrated, true);
  assert.equal(resStand.leftKnee, 180);
  assert.equal(resStand.backAngle, 0);

  // Parallel squat: hips drop to knee level (thigh vertical projection -> ~0)
  const parallel = standing.map((p) => [...p]);
  parallel[23] = [460, 520];
  parallel[24] = [540, 520];
  parallel[11] = [440, 355];
  parallel[12] = [560, 355];
  const resPar = est.estimate(parallel, true, true, true, null);
  assert.ok(resPar.leftKnee >= 85 && resPar.leftKnee <= 95, `expected ~90 knee, got ${resPar.leftKnee}`);
  assert.ok(resPar.hipDropRatio >= 0.9, `expected hip drop >= 0.9, got ${resPar.hipDropRatio}`);
});

test("createSquatAnalyzer counts full squat rep with depth category and issues", () => {
  const sq = createSquatAnalyzer();
  const seq = [165, 148, 130, 110, 96, 95, 110, 135, 155, 165];
  let last = null;
  let t = 0;
  for (const angle of seq) {
    const out = sq.analyze({
      kneeAngle: angle,
      hipDropRatio: angle < 110 ? 0.5 : 0.1,
      hipAngle: angle < 110 ? 90 : 170,
      backAngle: 28,
      compensationIssues: angle === 95 ? ["Asymmetrical Squat"] : [],
      nowMs: t,
    });
    if (out.newRep) last = out.newRep;
    t += 120;
  }
  assert.equal(sq.getRepCount(), 1);
  assert.ok(last !== null);
  assert.equal(last.squat_depth_category, "Normal Squat");
  assert.equal(last.assessment_status, "ASSESSED");
  assert.deepEqual(last.compensation_issues, ["Asymmetrical Squat"]);

  const metric = formatRepForBackend({
    rep: last,
    repNumber: 1,
    setNumber: 1,
    exerciseName: "Squat",
    angleSource: "SIDE",
    confidence: 0.91,
    feedback: "Normal Squat",
  });
  assert.equal(metric.range_of_motion, 70);
  assert.equal(metric.movement_data.squat_depth_category, "Normal Squat");
  assert.deepEqual(metric.compensation_flags, ["Asymmetrical Squat"]);
});

test("all 6 non-squat rehab exercises count reps cleanly", () => {
  assert.equal(EXERCISE_ORDER.length, 7);
  const sequences = {
    "Shoulder Abduction": [18, 40, 70, 95, 95, 60, 20],
    "Shoulder Flexion": [20, 45, 80, 106, 106, 65, 22],
    "Overhead Press": [95, 120, 145, 165, 165, 130, 95],
    "Elbow Flexion": [155, 120, 80, 46, 46, 95, 155],
    "Knee Extension": [105, 130, 150, 171, 171, 140, 108],
    "Hip Abduction": [6, 20, 28, 36, 36, 22, 8],
  };

  for (const [name, seq] of Object.entries(sequences)) {
    const analyzer = createRehabExerciseAnalyzer(name);
    let t = 0;
    for (const angle of seq) {
      analyzer.analyze({ primaryAngle: angle, nowMs: t });
      t += 120;
    }
    assert.equal(analyzer.getRepCount(), 1, `Expected 1 rep for ${name}`);
  }
});

test("matchExerciseKey maps prescription names to the 7 supported exercises", () => {
  assert.equal(matchExerciseKey("Bodyweight Squat", "Knee"), "Squat");
  assert.equal(matchExerciseKey("Seated Knee Extension", "Knee"), "Knee Extension");
  assert.equal(matchExerciseKey("Lateral Raise", "Shoulder"), "Shoulder Abduction");
  assert.equal(matchExerciseKey("Front Raise", "Shoulder"), "Shoulder Flexion");
  assert.equal(matchExerciseKey("Shoulder Press", "Shoulder"), "Overhead Press");
  assert.equal(matchExerciseKey("Bicep Curl", "Elbow"), "Elbow Flexion");
  assert.equal(matchExerciseKey("Standing Hip Abduction", "Hip"), "Hip Abduction");
});

test("getExerciseMeta and computeRepProgress handle lower and raise exercises", () => {
  const squat = getExerciseMeta("Squat");
  assert.equal(squat.displayName, "Squat");
  assert.equal(squat.direction, "lower");
  assert.deepEqual(computeRepProgress("Squat", 160), { percent: 0, atTarget: false });
  assert.deepEqual(computeRepProgress("Squat", 130), { percent: 50, atTarget: false });
  assert.deepEqual(computeRepProgress("Squat", 95), { percent: 100, atTarget: true });

  const shoulder = getExerciseMeta("Shoulder Abduction");
  assert.equal(shoulder.direction, "raise");
  assert.equal(shoulder.viewHint, "Face camera");
  assert.deepEqual(computeRepProgress("Shoulder Abduction", 25), { percent: 0, atTarget: false });
  assert.deepEqual(computeRepProgress("Shoulder Abduction", 55), { percent: 50, atTarget: false });
  assert.deepEqual(computeRepProgress("Shoulder Abduction", 90), { percent: 100, atTarget: true });
  assert.deepEqual(computeRepProgress("Shoulder Abduction", null), { percent: 0, atTarget: false });
});

test("Shoulder Flexion catches bending back (baseline delta) and early elbow bend", () => {
  const flex = createRehabExerciseAnalyzer("Shoulder Flexion");
  // Baseline upright trunk is 3°; leaning back to 15° (delta 12° > 10°) is caught even below 16° abs
  const backLeanIssues = flex.detectCompensations({
    activePrimary: 70,
    activeSecondary: 170,
    backAngle: 15,
    baseBackAngle: 3,
    currentState: "RAISING",
  });
  assert.ok(backLeanIssues.includes("Trunk Lean"));

  // Elbow bent to 132° at 45° shoulder elevation is caught early
  const elbowIssues = flex.detectCompensations({
    activePrimary: 45,
    activeSecondary: 132,
    backAngle: 4,
    baseBackAngle: 3,
    currentState: "RAISING",
  });
  assert.ok(elbowIssues.includes("Elbow Bend"));
});

test("Elbow Flexion catches shoulder swinging, Hip Abduction catches knee bend, Knee Extension catches hip lift", () => {
  const curl = createRehabExerciseAnalyzer("Elbow Flexion");
  assert.ok(
    curl.detectCompensations({
      activePrimary: 80,
      activeSecondary: 40,
      baseSecondaryAngle: 12,
      currentState: "DESCENDING",
    }).includes("Shoulder Swinging")
  );

  const hipAbd = createRehabExerciseAnalyzer("Hip Abduction");
  assert.ok(
    hipAbd.detectCompensations({
      activePrimary: 28,
      activeSecondary: 142,
      currentState: "RAISING",
    }).includes("Knee Bend")
  );

  const kneeExt = createRehabExerciseAnalyzer("Knee Extension");
  assert.ok(
    kneeExt.detectCompensations({
      activePrimary: 150,
      activeSecondary: 118,
      baseSecondaryAngle: 92,
      currentState: "RAISING",
    }).includes("Hip Lift")
  );
});

test("detectExtraCompensations catches shrug, side lean, torso twist, arm drift, knee valgus, hip hike, and fast tempo", () => {
  const mkLandmarks = () =>
    Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95 }));

  const pts = Array.from({ length: 33 }, () => [640, 360]);
  // Upright standing front view template
  pts[7] = [590, 150]; // L ear
  pts[8] = [690, 150]; // R ear
  pts[11] = [560, 220]; // L sh (ear-sh = 70)
  pts[12] = [720, 220]; // R sh
  pts[23] = [580, 420]; // L hip (torsoLen = 200, ear-sh ratio = 0.35)
  pts[24] = [700, 420]; // R hip
  pts[25] = [580, 560];
  pts[26] = [700, 560];
  pts[27] = [580, 680];
  pts[28] = [700, 680];

  // Shoulder shrug (left ear-sh shrinks to 30 -> ratio 0.15 < 0.35 * 0.78) + lateral lean
  const shrugPts = pts.map((p) => [...p]);
  shrugPts[11] = [510, 180]; // raised + shifted left
  shrugPts[12] = [670, 220];
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  world[11] = { x: -0.2, y: -0.4, z: 0.12 }; // twisted shoulders vs flat hips
  world[12] = { x: 0.2, y: -0.4, z: -0.12 };
  world[23] = { x: -0.15, y: 0, z: 0 };
  world[24] = { x: 0.15, y: 0, z: 0 };
  // Arm drifted far sideways for Shoulder Flexion
  world[13] = { x: -0.55, y: -0.35, z: 0.14 };

  const issues = detectExtraCompensations({
    exerciseName: "Shoulder Flexion",
    landmarks: mkLandmarks(),
    floatPoints: shrugPts,
    worldLandmarks: world,
    selectedSide: "LEFT",
    activePrimary: 75,
    phase: "RAISING",
    effectiveView: "FRONT",
    angularSpeedDegPerSec: 140,
    baseline: { leftEarShRatio: 0.35, rightEarShRatio: 0.35, kneeAnkleRatio: 1.0 },
  });
  assert.ok(issues.includes("Lateral Trunk Lean"), `Missing side lean in ${issues}`);
  assert.ok(issues.includes("Shoulder Shrug"), `Missing shrug in ${issues}`);
  assert.ok(issues.includes("Torso Rotation"), `Missing twist in ${issues}`);
  assert.ok(issues.includes("Arm Drifting Out"), `Missing arm drift in ${issues}`);
  assert.ok(issues.includes("Too Fast / Momentum"), `Missing speed in ${issues}`);

  // Squat knee valgus + hip shift
  const valgusPts = pts.map((p) => [...p]);
  valgusPts[25] = [625, 560];
  valgusPts[26] = [655, 560]; // kneeW = 30 vs ankleW = 120 -> 0.25
  valgusPts[23] = [615, 420];
  valgusPts[24] = [735, 420]; // hipMidX = 675 vs ankleMidX = 640 (shift 35/120 > 0.18)
  const sqIssues = detectExtraCompensations({
    exerciseName: "Squat",
    landmarks: mkLandmarks(),
    floatPoints: valgusPts,
    selectedSide: "LEFT",
    activePrimary: 110,
    phase: "DESCENDING",
    effectiveView: "FRONT",
    baseline: { kneeAnkleRatio: 1.0 },
  });
  assert.ok(sqIssues.includes("Knee Valgus"), `Missing valgus in ${sqIssues}`);
  assert.ok(sqIssues.includes("Hip Shift"), `Missing hip shift in ${sqIssues}`);

  // Hip Abduction pelvic hike
  const hikePts = pts.map((p) => [...p]);
  hikePts[23] = [580, 390];
  hikePts[24] = [700, 440];
  const hipIssues = detectExtraCompensations({
    exerciseName: "Hip Abduction",
    landmarks: mkLandmarks(),
    floatPoints: hikePts,
    selectedSide: "LEFT",
    activePrimary: 28,
    phase: "RAISING",
    effectiveView: "FRONT",
  });
  assert.ok(hipIssues.includes("Hip Hike"), `Missing hip hike in ${hipIssues}`);
});

test("prioritizeIssues and buildFormChecklist surface highest-priority cues cleanly", () => {
  const ordered = prioritizeIssues(["Too Fast / Momentum", "Elbow Bend", "Trunk Lean"]);
  assert.deepEqual(ordered, ["Trunk Lean", "Elbow Bend", "Too Fast / Momentum"]);

  const checklist = buildFormChecklist({
    exerciseName: "Shoulder Flexion",
    isConfident: true,
    activeIssues: ["Elbow Bend", "Trunk Lean"],
    trunkAngle: 22,
    activeSecondary: 132,
  });
  const backRow = checklist.find((c) => c.id === "trunk");
  const elbowRow = checklist.find((c) => c.id === "elbow");
  const shoulderRow = checklist.find((c) => c.id === "shoulder");
  assert.equal(backRow.status, "alert");
  assert.equal(backRow.detail, "22° lean");
  assert.equal(elbowRow.status, "warn");
  assert.equal(elbowRow.detail, "Bent 132°");
  assert.equal(shoulderRow.status, "ok");
});