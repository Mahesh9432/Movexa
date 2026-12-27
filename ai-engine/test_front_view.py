import math

from front_view_estimator import FrontViewEstimator


def _make_pose(sh_y, sh_x_half, hp_y, hp_x_half, kn_y, ak_y, x_center=640.0):
    pts = [(x_center, 0.0)] * 33
    pts[11] = (x_center - sh_x_half, sh_y)
    pts[12] = (x_center + sh_x_half, sh_y)
    pts[23] = (x_center - hp_x_half, hp_y)
    pts[24] = (x_center + hp_x_half, hp_y)
    pts[25] = (x_center - hp_x_half, kn_y)
    pts[26] = (x_center + hp_x_half, kn_y)
    pts[27] = (x_center - hp_x_half, ak_y)
    pts[28] = (x_center + hp_x_half, ak_y)
    return pts


est = FrontViewEstimator(calibration_frames=5)

# 1. Auto view detection: front vs side
front_stand = _make_pose(sh_y=180, sh_x_half=75, hp_y=360, hp_x_half=50, kn_y=500, ak_y=640)
side_stand = _make_pose(sh_y=180, sh_x_half=18, hp_y=360, hp_x_half=14, kn_y=500, ak_y=640)
assert est.detect_view(front_stand, "SIDE") == "FRONT"
assert est.detect_view(side_stand, "FRONT") == "SIDE"

# 2. Calibrate upright standing (5 frames)
for _ in range(5):
    out = est.estimate(front_stand, True, True, True)
assert out["calibrated"] is True
assert math.isclose(out["left_knee"], 180.0, abs_tol=1.0)
assert math.isclose(out["back_angle"], 0.0, abs_tol=1.0)
assert math.isclose(out["hip_drop_ratio"], 0.0, abs_tol=0.05)

# 3. Forward lean in front view (torso compresses vertically, hips do NOT drop)
lean = _make_pose(sh_y=233, sh_x_half=75, hp_y=360, hp_x_half=50, kn_y=500, ak_y=640)
lean_out = est.estimate(lean, True, True, True)
assert lean_out["left_knee"] > 170.0, f"Expected straight knee on lean, got {lean_out}"
assert 40.0 <= lean_out["back_angle"] <= 50.0, f"Expected ~45 deg back lean, got {lean_out}"
assert lean_out["hip_drop_ratio"] < 0.05

# 4. Parallel squat in front view (hips drop level with knees)
parallel = _make_pose(sh_y=335, sh_x_half=75, hp_y=500, hp_x_half=50, kn_y=500, ak_y=640)
par_out = est.estimate(parallel, True, True, True)
assert 88.0 <= par_out["left_knee"] <= 92.0, f"Expected ~90 deg knee at parallel, got {par_out}"
assert par_out["hip_drop_ratio"] > 0.85
assert 60.0 <= par_out["left_hip"] <= 90.0, f"Expected flexed hip at parallel, got {par_out}"

# 5. Deep squat (hips below knees)
deep = _make_pose(sh_y=375, sh_x_half=75, hp_y=535, hp_x_half=50, kn_y=500, ak_y=640)
deep_out = est.estimate(deep, True, True, True)
assert 70.0 <= deep_out["left_knee"] <= 80.0, f"Expected ~75 deg knee in deep squat, got {deep_out}"
assert deep_out["hip_drop_ratio"] > 1.1

# 6. Hybrid mode: prefers 3D world hip & back angles when available, keeps projected knee
from types import SimpleNamespace
wlm = [SimpleNamespace(x=0.0, y=0.0, z=0.0) for _ in range(33)]
# Upright torso in 3D, slight forward lean (30 deg), knee bent forward along Z
wlm[11] = SimpleNamespace(x=-0.18, y=-0.43, z=-0.25)
wlm[12] = SimpleNamespace(x=0.18, y=-0.43, z=-0.25)
wlm[23] = SimpleNamespace(x=-0.12, y=0.0, z=0.0)
wlm[24] = SimpleNamespace(x=0.12, y=0.0, z=0.0)
wlm[25] = SimpleNamespace(x=-0.12, y=0.0, z=-0.40)
wlm[26] = SimpleNamespace(x=0.12, y=0.0, z=-0.40)
hybrid = est.estimate(parallel, True, True, True, world_landmarks=wlm)
assert 88.0 <= hybrid["left_knee"] <= 92.0
assert 25.0 <= hybrid["back_angle"] <= 35.0, f"Expected ~30 deg 3D back angle, got {hybrid}"
assert 55.0 <= hybrid["left_hip"] <= 70.0, f"Expected ~60 deg 3D hip angle, got {hybrid}"

print("Standing:", out)
print("Lean:", lean_out)
print("Parallel:", par_out)
print("Deep:", deep_out)
print("Hybrid:", hybrid)
print("All front-view estimator tests passed!")
