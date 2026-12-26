import assert from "node:assert/strict";
import test from "node:test";

import {
  LANDMARKS,
  OneEuroFilter,
  calculateAngle,
  calculateAngle2D,
  calculateAngle3D,
  createLandmarkSmoother,
  createRepTracker,
  detectCompensation,
  estimateCameraView,
  pickBestSide,
  resolveJointConfig,
} from "./poseAnalysis.js";

function makeLandmarks(defaults = {}) {
  return Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.9,
    presence: 0.9,
    ...defaults,
  }));
}

test("OneEuroFilter suppresses stationary jitter and responds quickly to a step", () => {
  const filter = new OneEuroFilter({ minCutoff: 1.0, beta: 1.5, dCutoff: 1.0 });
  const noisy = [0.5, 0.53, 0.47, 0.52, 0.48, 0.51, 0.49, 0.52, 0.48, 0.5];
  const outputs = noisy.map((v, i) => filter.filter(v, i * 33));

  const variance = (arr) => {
    const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
    return arr.reduce((s, x) => s + (x - mean) ** 2, 0) / arr.length;
  };

  assert.ok(variance(outputs) < variance(noisy) * 0.4);

  // Fast step movement should converge sharply within a few frames
  let val = outputs[outputs.length - 1];
  for (let i = 1; i <= 6; i += 1) {
    val = filter.filter(0.9, (noisy.length + i) * 33);
  }
  assert.ok(val > 0.82, `Expected fast response > 0.82, got ${val}`);
});

test("createLandmarkSmoother filters coordinates while preserving visibility and presence", () => {
  const smoother = createLandmarkSmoother();
  const lms = makeLandmarks({ x: 0.5, y: 0.5, z: 0.1, visibility: 0.77, presence: 0.88 });
  const first = smoother.smooth(lms, 0);
  assert.equal(first[LANDMARKS.LEFT_KNEE].visibility, 0.77);
  assert.equal(first[LANDMARKS.LEFT_KNEE].presence, 0.88);
  assert.equal(first[LANDMARKS.LEFT_KNEE].x, 0.5);

  lms[LANDMARKS.LEFT_KNEE] = { x: 0.7, y: 0.5, z: 0.3, visibility: 0.61, presence: 0.64 };
  const second = smoother.smooth(lms, 33);
  assert.ok(second[LANDMARKS.LEFT_KNEE].x > 0.5 && second[LANDMARKS.LEFT_KNEE].x < 0.7);
  assert.equal(second[LANDMARKS.LEFT_KNEE].visibility, 0.61);
  assert.equal(second[LANDMARKS.LEFT_KNEE].presence, 0.64);
});

test("calculateAngle2D corrects 16:9 aspect-ratio distortion", () => {
  const aspect = 16 / 9;
  // A true 45° diagonal in pixels has dx = 9/16, dy = 1 in normalized coordinates.
  const a = { x: 9 / 16, y: 1 };
  const b = { x: 0, y: 0 };
  const c = { x: 0, y: 1 };

  const uncorrected = calculateAngle(a, b, c, 1);
  const corrected = calculateAngle2D(a, b, c, aspect);

  assert.ok(Math.abs(uncorrected - 29.36) < 0.2, `uncorrected=${uncorrected}`);
  assert.ok(Math.abs(corrected - 45) < 0.01, `corrected=${corrected}`);

  assert.equal(
    calculateAngle2D({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }, aspect),
    null
  );
});

test("calculateAngle3D remains invariant under 3D rotation", () => {
  const angleXY = calculateAngle3D(
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 }
  );
  // Rotate the horizontal segment 45° into Z depth
  const s = Math.SQRT1_2;
  const angleRotated = calculateAngle3D(
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: s, y: 0, z: s }
  );
  assert.ok(Math.abs(angleXY - 90) < 0.001);
  assert.ok(Math.abs(angleRotated - 90) < 0.001);
});

test("estimateCameraView detects front, side, and diagonal views", () => {
  const knee = resolveJointConfig({ target_joint: "Knee" });
  const lms = makeLandmarks();

  const frontWorld = makeLandmarks();
  frontWorld[LANDMARKS.LEFT_SHOULDER] = { x: 0.2, y: -0.3, z: 0 };
  frontWorld[LANDMARKS.RIGHT_SHOULDER] = { x: -0.2, y: -0.3, z: 0 };
  assert.equal(
    estimateCameraView(lms, knee, { worldLandmarks: frontWorld }).view,
    "front"
  );

  const sideWorld = makeLandmarks();
  sideWorld[LANDMARKS.LEFT_SHOULDER] = { x: 0.02, y: -0.3, z: 0.2 };
  sideWorld[LANDMARKS.RIGHT_SHOULDER] = { x: -0.02, y: -0.3, z: -0.2 };
  assert.equal(
    estimateCameraView(lms, knee, { worldLandmarks: sideWorld }).view,
    "side"
  );

  const diagWorld = makeLandmarks();
  diagWorld[LANDMARKS.LEFT_SHOULDER] = { x: 0.14, y: -0.3, z: 0.14 };
  diagWorld[LANDMARKS.RIGHT_SHOULDER] = { x: -0.14, y: -0.3, z: -0.14 };
  const diag = estimateCameraView(lms, knee, { worldLandmarks: diagWorld });
  assert.equal(diag.view, "diagonal");
  assert.ok(diag.yawDegrees >= 40 && diag.yawDegrees <= 50);
});

test("pickBestSide gates on presence + visibility and uses 3D on diagonal view in auto mode", () => {
  const lms = makeLandmarks({ visibility: 0.1, presence: 0.1 });
  // Left knee has high visibility but low presence -> should be rejected
  lms[LANDMARKS.LEFT_HIP] = { x: 0.5, y: 0.2, visibility: 0.95, presence: 0.2 };
  lms[LANDMARKS.LEFT_KNEE] = { x: 0.5, y: 0.5, visibility: 0.95, presence: 0.2 };
  lms[LANDMARKS.LEFT_ANKLE] = { x: 0.7, y: 0.5, visibility: 0.95, presence: 0.2 };

  // Right knee passes both visibility and presence
  lms[LANDMARKS.RIGHT_HIP] = { x: 0.5, y: 0.2, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_KNEE] = { x: 0.5, y: 0.5, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_ANKLE] = { x: 0.7, y: 0.8, visibility: 0.9, presence: 0.9 };

  // Diagonal shoulders for auto 3D selection
  lms[LANDMARKS.LEFT_SHOULDER] = { x: 0.55, y: 0.1, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_SHOULDER] = { x: 0.45, y: 0.1, visibility: 0.9, presence: 0.9 };

  const world = makeLandmarks();
  world[LANDMARKS.LEFT_SHOULDER] = { x: 0.14, y: -0.4, z: 0.14 };
  world[LANDMARKS.RIGHT_SHOULDER] = { x: -0.14, y: -0.4, z: -0.14 };
  world[LANDMARKS.RIGHT_HIP] = { x: 0, y: 0, z: 0 };
  world[LANDMARKS.RIGHT_KNEE] = { x: 0, y: 0.4, z: 0 };
  world[LANDMARKS.RIGHT_ANKLE] = { x: 0.2, y: 0.75, z: 0.1 };

  const knee = resolveJointConfig({ target_joint: "Knee" });
  const chosen = pickBestSide(lms, knee, {
    aspectRatio: 16 / 9,
    worldLandmarks: world,
    angleMode: "auto",
  });

  assert.equal(chosen.side, "right");
  assert.equal(chosen.modeUsed, "3d");
  assert.ok(typeof chosen.angle2D === "number");
  assert.ok(typeof chosen.angle3D === "number");
  assert.equal(chosen.cameraView.view, "diagonal");

  // Manual 2D override respected
  const forced2D = pickBestSide(lms, knee, {
    aspectRatio: 16 / 9,
    worldLandmarks: world,
    angleMode: "2d",
  });
  assert.equal(forced2D.modeUsed, "2d");
  assert.equal(forced2D.angle, forced2D.angle2D);
});

test("pickBestSide uses torso-relative angle for shoulder elevation", () => {
  const shoulder = resolveJointConfig({ target_joint: "Shoulder" });
  const lms = makeLandmarks();
  // Upright torso centered around x=0.5, arm raised straight out to right (90° from torso).
  lms[LANDMARKS.LEFT_SHOULDER] = { x: 0.6, y: 0.3, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_SHOULDER] = { x: 0.4, y: 0.3, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.LEFT_HIP] = { x: 0.58, y: 0.65, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_HIP] = { x: 0.42, y: 0.65, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_ELBOW] = { x: 0.2, y: 0.3, visibility: 0.9, presence: 0.9 };

  const res = pickBestSide(lms, shoulder, {
    preferredSide: "right",
    aspectRatio: 16 / 9,
  });
  assert.equal(res.torsoRelative, true);
  assert.ok(Math.abs(res.angle2D - 90) < 3, `Expected ~90 deg, got ${res.angle2D}`);
});

test("detectCompensation flags trunk lean and frontal knee valgus", () => {
  const lms = makeLandmarks();
  lms[LANDMARKS.LEFT_SHOULDER] = { x: 0.72, y: 0.2, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_SHOULDER] = { x: 0.82, y: 0.2, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.LEFT_HIP] = { x: 0.3, y: 0.6, visibility: 0.9, presence: 0.9 };
  lms[LANDMARKS.RIGHT_HIP] = { x: 0.4, y: 0.6, visibility: 0.9, presence: 0.9 };

  const leanComp = detectCompensation(lms, "knee", { aspectRatio: 16 / 9 });
  assert.equal(leanComp.flags.excessive_trunk_lean, true);

  // Front-view valgus test: person facing camera, left hip on right side of image (x=0.6)
  // Left knee caves inward strongly toward midline (x=0.51 vs hip-ankle line at 0.6)
  const valgus = makeLandmarks();
  valgus[LANDMARKS.LEFT_SHOULDER] = { x: 0.6, y: 0.2, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.RIGHT_SHOULDER] = { x: 0.4, y: 0.2, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.LEFT_HIP] = { x: 0.6, y: 0.5, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.RIGHT_HIP] = { x: 0.4, y: 0.5, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.LEFT_KNEE] = { x: 0.51, y: 0.7, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.RIGHT_KNEE] = { x: 0.4, y: 0.7, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.LEFT_ANKLE] = { x: 0.6, y: 0.9, visibility: 0.9, presence: 0.9 };
  valgus[LANDMARKS.RIGHT_ANKLE] = { x: 0.4, y: 0.9, visibility: 0.9, presence: 0.9 };

  const valgusComp = detectCompensation(valgus, "knee", {
    aspectRatio: 1,
    cameraView: { view: "front" },
  });
  assert.equal(valgusComp.flags.possible_knee_valgus, true);

  // Side view should NOT fire frontal knee valgus
  const sideComp = detectCompensation(valgus, "knee", {
    aspectRatio: 1,
    cameraView: { view: "side" },
  });
  assert.equal(sideComp.flags.possible_knee_valgus, undefined);
});

test("createRepTracker debounces single-frame spikes and emits full biomechanics metrics", () => {
  const config = resolveJointConfig({ target_joint: "Knee" });
  const tracker = createRepTracker({
    targetSets: 1,
    targetReps: 2,
    jointConfig: config,
    restSeconds: 0,
    confirmFrames: 3,
  });

  // Establish ready state across 3 frames
  tracker.update({ angle: 165, confidence: 0.9, nowMs: 100 });
  tracker.update({ angle: 165, confidence: 0.9, nowMs: 200 });
  let res = tracker.update({ angle: 165, confidence: 0.9, nowMs: 300 });
  assert.equal(res.snapshot.phase, "ready");
  assert.equal(res.snapshot.lastEvent.type, "ready");

  // Single-frame noisy spike to 95° should NOT trigger in_rep
  tracker.update({ angle: 95, confidence: 0.9, nowMs: 400 });
  res = tracker.update({ angle: 165, confidence: 0.9, nowMs: 500 });
  assert.equal(res.snapshot.phase, "ready");
  assert.equal(res.snapshot.totalReps, 0);

  // Valid controlled rep with 3-frame confirmation at peak and return
  tracker.update({ angle: 140, angle2D: 140, angle3D: 138, confidence: 0.92, nowMs: 1000 });
  tracker.update({ angle: 100, angle2D: 100, angle3D: 98, confidence: 0.92, nowMs: 1300 });
  tracker.update({ angle: 95, angle2D: 95, angle3D: 94, confidence: 0.92, nowMs: 1500 });
  tracker.update({ angle: 95, angle2D: 95, angle3D: 94, confidence: 0.92, nowMs: 1700 });
  tracker.update({ angle: 125, angle2D: 125, angle3D: 123, confidence: 0.92, nowMs: 2000 });
  tracker.update({ angle: 162, angle2D: 162, angle3D: 160, confidence: 0.92, nowMs: 2300 });
  tracker.update({ angle: 165, angle2D: 165, angle3D: 163, confidence: 0.92, nowMs: 2500 });
  res = tracker.update({ angle: 165, angle2D: 165, angle3D: 163, confidence: 0.92, nowMs: 2700 });

  assert.equal(res.repCompleted.rep_number, 1);
  assert.equal(res.repCompleted.assessment_status, "ASSESSED");
  assert.equal(res.repCompleted.range_of_motion, 70);
  assert.ok(res.repCompleted.movement_data.to_peak_seconds >= 0.6);
  assert.ok(res.repCompleted.movement_data.from_peak_seconds >= 0.9);
  assert.ok(res.repCompleted.movement_data.duration_seconds >= 1.6);
  assert.equal(res.repCompleted.movement_data.rom_2d_degrees, 70);
  assert.equal(res.repCompleted.movement_data.rom_3d_degrees, 69);
  assert.ok(res.snapshot.lastEvent.type === "rep" || res.snapshot.lastEvent.type === "warning");

  // Strict RepMetricCreate top-level keys only (extra="forbid" compatibility)
  assert.deepEqual(Object.keys(res.repCompleted).sort(), [
    "assessment_status",
    "compensation_flags",
    "confidence",
    "detected_issues",
    "feedback",
    "movement_data",
    "range_of_motion",
    "rep_number",
  ]);
});

test("calibrateStart adapts threshold for limited range of motion and handles UNABLE_TO_ASSESS", () => {
  const config = resolveJointConfig({ target_joint: "Knee" });
  const tracker = createRepTracker({
    targetSets: 1,
    targetReps: 1,
    jointConfig: config,
    confirmFrames: 1,
  });

  // Patient can only straighten knee to 145° (default startThreshold is 155°)
  const cal = tracker.calibrateStart(145, 500);
  assert.equal(cal.ok, true);
  assert.equal(cal.startThreshold, 137);
  assert.equal(tracker.getSnapshot().isCalibrated, true);

  tracker.update({ angle: 145, confidence: 0.3, nowMs: 1000 });
  tracker.update({ angle: 100, confidence: 0.3, nowMs: 1600 });
  tracker.update({ angle: 100, confidence: 0.3, nowMs: 1900 });
  const done = tracker.update({ angle: 142, confidence: 0.3, nowMs: 2400 });

  assert.equal(done.repCompleted.rep_number, 1);
  assert.equal(done.repCompleted.assessment_status, "UNABLE_TO_ASSESS");
  assert.equal(done.repCompleted.range_of_motion, null);
  assert.equal(done.snapshot.sessionMode, "completed");
});

test("resolveJointConfig preserves realistic clinician thresholds and ignores 0-90 knee range", () => {
  const ignored = resolveJointConfig({
    name: "Knee Extension",
    target_joint: "Knee",
    min_angle_threshold: 0,
    max_angle_threshold: 90,
  });
  assert.equal(ignored.startThreshold, 155);
  assert.equal(ignored.peakThreshold, 110);

  const custom = resolveJointConfig({
    name: "Knee Bend",
    target_joint: "Knee",
    min_angle_threshold: 70,
    max_angle_threshold: 170,
  });
  assert.equal(custom.startThreshold, 160);
  assert.equal(custom.peakThreshold, 80);
});