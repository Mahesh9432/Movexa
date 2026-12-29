import test from "node:test";
import assert from "node:assert/strict";

import {
  EXERCISE_ORDER,
  calculateAngle,
  calculateTrunkAngle,
  checkLandmarks,
  createAngleSmoother,
  createFrontViewEstimator,
  createRehabExerciseAnalyzer,
  createSquatAnalyzer,
  detectSquatCompensations,
  formatRepForBackend,
  matchExerciseKey,
} from "./poseAnalysis.js";

test("calculateAngle matches Darshan's 2D and 3D test cases", () => {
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

test("all 6 non-squat Darshan rehab exercises count reps cleanly", () => {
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

test("matchExerciseKey maps prescription names to Darshan's 7 exercises", () => {
  assert.equal(matchExerciseKey("Bodyweight Squat", "Knee"), "Squat");
  assert.equal(matchExerciseKey("Seated Knee Extension", "Knee"), "Knee Extension");
  assert.equal(matchExerciseKey("Lateral Raise", "Shoulder"), "Shoulder Abduction");
  assert.equal(matchExerciseKey("Front Raise", "Shoulder"), "Shoulder Flexion");
  assert.equal(matchExerciseKey("Shoulder Press", "Shoulder"), "Overhead Press");
  assert.equal(matchExerciseKey("Bicep Curl", "Elbow"), "Elbow Flexion");
  assert.equal(matchExerciseKey("Standing Hip Abduction", "Hip"), "Hip Abduction");
});