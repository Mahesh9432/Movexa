import math
from pathlib import Path
import cv2
import numpy as np

try:
    from PIL import Image, ImageDraw, ImageFont
    _PIL_AVAILABLE = True
except Exception:
    _PIL_AVAILABLE = False

_FONT_CACHE = {}
_GLYPH_MASK_CACHE = {}
_GLASS_MASK_CACHE = {}
_FONT_PATHS = {
    "regular": [
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ],
    "semibold": [
        "C:/Windows/Fonts/seguisb.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "bold": [
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
}


def _weight_name(thickness):
    if thickness >= 3:
        return "bold"
    if thickness >= 2:
        return "semibold"
    return "regular"


def _get_font(pixel_size, weight="regular"):
    if not _PIL_AVAILABLE:
        return None
    if isinstance(weight, bool):
        weight = "semibold" if weight else "regular"
    px = max(10, int(round(pixel_size)))
    key = (px, weight)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    for path in _FONT_PATHS.get(weight, _FONT_PATHS["regular"]):
        if Path(path).exists():
            try:
                font = ImageFont.truetype(path, px)
                _FONT_CACHE[key] = font
                return font
            except Exception:
                continue
    font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


def _text_size(text, scale, thickness=1):
    """Measure tight text width/height matching active font renderer."""
    font = _get_font(scale * 30.0, weight=_weight_name(thickness))
    if font is not None:
        bbox = font.getbbox(str(text), anchor="ls")
        return max(1, bbox[2] - bbox[0]), max(1, bbox[3] - bbox[1])
    (tw, th), _ = cv2.getTextSize(str(text), cv2.FONT_HERSHEY_SIMPLEX, scale, thickness)
    return tw, th


def _centered_baseline(center_y, text, scale, thickness=1):
    """Return baseline y that visually centers text around center_y."""
    font = _get_font(scale * 30.0, weight=_weight_name(thickness))
    if font is not None:
        bbox = font.getbbox(str(text), anchor="ls")
        return int(round(center_y - (bbox[1] + bbox[3]) * 0.5))
    (_, th), _ = cv2.getTextSize(str(text), cv2.FONT_HERSHEY_SIMPLEX, scale, thickness)
    return int(round(center_y + th * 0.5))


def _fit_text(text, max_width, scale, thickness=1):
    """Truncate text with ellipsis only if it exceeds max_width."""
    s = str(text)
    tw, _ = _text_size(s, scale, thickness)
    if tw <= max_width or len(s) <= 4:
        return s
    ell = "..."
    lo, hi = 1, len(s) - 1
    best = ell
    while lo <= hi:
        mid = (lo + hi) // 2
        cand = s[:mid].rstrip() + ell
        cw, _ = _text_size(cand, scale, thickness)
        if cw <= max_width:
            best = cand
            lo = mid + 1
        else:
            hi = mid - 1
    return best


def _render_glyph_mask(text, px, weight):
    """Rasterize text once into a tight anti-aliased alpha mask (cached)."""
    key = (text, px, weight)
    cached = _GLYPH_MASK_CACHE.get(key)
    if cached is not None:
        return cached
    if len(_GLYPH_MASK_CACHE) > 768:
        _GLYPH_MASK_CACHE.clear()

    font = _get_font(px, weight=weight)
    bbox = font.getbbox(text, anchor="ls")
    pad = 1
    mw = max(1, (bbox[2] - bbox[0]) + pad * 2)
    mh = max(1, (bbox[3] - bbox[1]) + pad * 2)
    mask_img = Image.new("L", (mw, mh), 0)
    draw = ImageDraw.Draw(mask_img)
    draw.text((-bbox[0] + pad, -bbox[1] + pad), text, font=font, fill=255, anchor="ls")
    alpha = (np.asarray(mask_img, dtype=np.float32) * (1.0 / 255.0))[:, :, None]
    entry = (alpha, bbox[0] - pad, bbox[1] - pad)
    _GLYPH_MASK_CACHE[key] = entry
    return entry


def _blend_text_item(frame, text, x, y, scale, color, thickness=1):
    """Alpha-blend one anti-aliased glyph mask onto only its tight frame ROI."""
    if not text:
        return
    if not _PIL_AVAILABLE:
        cv2.putText(frame, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, scale, color, thickness, cv2.LINE_AA)
        return
    px = max(10, int(round(scale * 30.0)))
    alpha, dx, dy = _render_glyph_mask(text, px, _weight_name(thickness))
    mh, mw = alpha.shape[:2]
    fh, fw = frame.shape[:2]

    dst_x1 = x + dx
    dst_y1 = y + dy
    dst_x2 = dst_x1 + mw
    dst_y2 = dst_y1 + mh

    cx1 = max(0, dst_x1)
    cy1 = max(0, dst_y1)
    cx2 = min(fw, dst_x2)
    cy2 = min(fh, dst_y2)
    if cx2 <= cx1 or cy2 <= cy1:
        return

    a_roi = alpha[cy1 - dst_y1:cy2 - dst_y1, cx1 - dst_x1:cx2 - dst_x1]
    roi = frame[cy1:cy2, cx1:cx2]
    col = np.array((color[0], color[1], color[2]), dtype=np.float32).reshape(1, 1, 3)
    blended = col * a_roi + roi.astype(np.float32) * (1.0 - a_roi)
    roi[:] = blended.astype(np.uint8)


class _TextBatch:
    """Queue crisp anti-aliased Segoe UI text renders and composite tightly."""

    def __init__(self):
        self.items = []

    def add(self, text, org, scale, color, thickness=1):
        self.items.append((str(text), int(org[0]), int(org[1]), float(scale), color, int(thickness)))

    def flush(self, frame):
        if not self.items:
            return
        for text, x, y, scale, color, thickness in self.items:
            _blend_text_item(frame, text, x, y, scale, color, thickness)
        self.items.clear()


# Modern dark-clinical color palette (BGR)
BG_VOID = (14, 11, 9)
BG_DARK = (20, 16, 13)
BG_CARD = (26, 21, 17)
BG_KEYCAP = (42, 36, 30)
BORDER_SUBTLE = (78, 70, 58)
BORDER_LIGHT = (118, 108, 92)
TRACK_BG = (48, 42, 36)

TEXT_PRIMARY = (250, 248, 245)
TEXT_SECONDARY = (196, 188, 178)
TEXT_MUTED = (146, 138, 128)

TEAL = (194, 218, 48)       # Active / Deep accent (#30DAC2)
GREEN = (128, 206, 52)      # Normal / Good depth (#34CE80)
CYAN = (232, 198, 82)       # Standing / Secondary (#52C6E8)
AMBER = (40, 190, 250)      # Partial / Caution (#FABE28)
RED = (88, 82, 242)         # Alert / No Pose (#F25258)
SLATE_BONE = (132, 124, 114)

PHASE_COLORS = {
    "STANDING": CYAN,
    "READY": CYAN,
    "DESCENDING": AMBER,
    "RAISING": AMBER,
    "BOTTOM": GREEN,
    "PEAK": GREEN,
    "ASCENDING": TEAL,
    "LOWERING": TEAL,
}

POSE_CONNECTIONS = [
    (11, 12),
    (11, 13), (13, 15),
    (12, 14), (14, 16),
    (11, 23), (12, 24),
    (23, 24),
    (23, 25), (25, 27),
    (24, 26), (26, 28),
]


def _clamp(value, low, high):
    return max(low, min(high, value))


def _zone_for_angle(angle_deg):
    """Map knee angle to the user's squat classification zones."""
    if angle_deg is None:
        return "NO DATA", TEXT_MUTED
    if angle_deg >= 160.0:
        return "STANDING", CYAN
    if angle_deg >= 120.0:
        return "PARTIAL", AMBER
    if angle_deg >= 90.0:
        return "NORMAL", GREEN
    return "DEEP", TEAL


def _hip_zone_color(hip_angle):
    if hip_angle is None:
        return TEXT_MUTED
    if hip_angle >= 155.0:
        return CYAN
    if hip_angle >= 120.0:
        return AMBER
    if hip_angle >= 70.0:
        return GREEN
    return TEAL


def _trunk_color(trunk_angle):
    if trunk_angle is None:
        return TEXT_MUTED
    if trunk_angle > 45.0:
        return RED
    if trunk_angle > 30.0:
        return AMBER
    return GREEN


def _rounded_rect(img, pt1, pt2, radius, color, thickness=-1, line_type=cv2.LINE_AA):
    x1, y1 = int(pt1[0]), int(pt1[1])
    x2, y2 = int(pt2[0]), int(pt2[1])
    if x2 <= x1 or y2 <= y1:
        return
    r = max(1, min(int(radius), (x2 - x1) // 2, (y2 - y1) // 2))

    if thickness < 0:
        cv2.rectangle(img, (x1 + r, y1), (x2 - r, y2), color, -1)
        cv2.rectangle(img, (x1, y1 + r), (x2, y2 - r), color, -1)
        cv2.circle(img, (x1 + r, y1 + r), r, color, -1, line_type)
        cv2.circle(img, (x2 - r, y1 + r), r, color, -1, line_type)
        cv2.circle(img, (x1 + r, y2 - r), r, color, -1, line_type)
        cv2.circle(img, (x2 - r, y2 - r), r, color, -1, line_type)
    else:
        cv2.line(img, (x1 + r, y1), (x2 - r, y1), color, thickness, line_type)
        cv2.line(img, (x1 + r, y2), (x2 - r, y2), color, thickness, line_type)
        cv2.line(img, (x1, y1 + r), (x1, y2 - r), color, thickness, line_type)
        cv2.line(img, (x2, y1 + r), (x2, y2 - r), color, thickness, line_type)
        cv2.ellipse(img, (x1 + r, y1 + r), (r, r), 180, 0, 90, color, thickness, line_type)
        cv2.ellipse(img, (x2 - r, y1 + r), (r, r), 270, 0, 90, color, thickness, line_type)
        cv2.ellipse(img, (x2 - r, y2 - r), (r, r), 0, 0, 90, color, thickness, line_type)
        cv2.ellipse(img, (x1 + r, y2 - r), (r, r), 90, 0, 90, color, thickness, line_type)


def _get_glass_mask(rw, rh, radius):
    key = (rw, rh, int(radius))
    cached = _GLASS_MASK_CACHE.get(key)
    if cached is not None:
        return cached
    if len(_GLASS_MASK_CACHE) > 96:
        _GLASS_MASK_CACHE.clear()
    mask = np.zeros((rh, rw), dtype=np.uint8)
    _rounded_rect(mask, (0, 0), (rw - 1, rh - 1), radius, 255, -1)
    _GLASS_MASK_CACHE[key] = mask
    return mask


_PANEL_COLOR_CACHE = {}
_GRADIENT_CACHE = {}


def _get_color_panel(rw, rh, bg_color):
    key = (rw, rh, bg_color)
    panel = _PANEL_COLOR_CACHE.get(key)
    if panel is not None:
        return panel
    if len(_PANEL_COLOR_CACHE) > 64:
        _PANEL_COLOR_CACHE.clear()
    panel = np.empty((rh, rw, 3), dtype=np.uint8)
    panel[:, :] = bg_color
    _PANEL_COLOR_CACHE[key] = panel
    return panel


def _draw_glass_card(frame, x1, y1, x2, y2, radius=14, alpha=0.84, border_color=BORDER_SUBTLE, bg_color=BG_CARD, border_thickness=1):
    h, w = frame.shape[:2]
    rx1, ry1 = max(0, int(x1)), max(0, int(y1))
    rx2, ry2 = min(w, int(x2)), min(h, int(y2))
    rw, rh = rx2 - rx1, ry2 - ry1
    if rw <= 2 or rh <= 2:
        return

    # Subtle soft drop shadow (C++ SIMD) for depth separation over bright rooms
    if rw > 80 and rh > 60:
        sh_off = max(2, min(5, int(round(radius * 0.25))))
        sx1, sy1 = rx1 + sh_off, ry1 + sh_off
        sx2, sy2 = min(w, rx2 + sh_off), min(h, ry2 + sh_off)
        if sx2 > sx1 and sy2 > sy1:
            sh_roi = frame[sy1:sy2, sx1:sx2]
            cv2.convertScaleAbs(sh_roi, sh_roi, 0.80, 0)

    roi = frame[ry1:ry2, rx1:rx2]
    mask_u8 = _get_glass_mask(rw, rh, radius)
    panel = _get_color_panel(rw, rh, bg_color)
    blended = cv2.addWeighted(roi, 1.0 - alpha, panel, alpha, 0)
    cv2.copyTo(blended, mask_u8, roi)

    # Subtle 1px inner top highlight edge for crisp glass feel
    if rw > 2 * radius + 4 and border_color is not None:
        cv2.line(
            frame,
            (rx1 + int(radius), ry1 + 1),
            (rx2 - int(radius) - 1, ry1 + 1),
            tuple(min(255, c + 24) for c in bg_color),
            1,
            cv2.LINE_AA,
        )

    if border_color is not None:
        _rounded_rect(frame, (rx1, ry1), (rx2 - 1, ry2 - 1), radius, border_color, border_thickness, cv2.LINE_AA)


def _draw_text(frame, text, org, scale, color, thickness=1, batch=None):
    if batch is not None:
        batch.add(text, org, scale, color, thickness)
        return
    _blend_text_item(frame, str(text), int(org[0]), int(org[1]), float(scale), color, int(thickness))


def _draw_degree_value(frame, value, right_x, baseline_y, scale, color, thickness=2, batch=None):
    """Draw numeric angle aligned to right_x with crisp true Unicode degree symbol."""
    if value is None:
        tw, _ = _text_size("--", scale, thickness)
        _draw_text(frame, "--", (right_x - tw, baseline_y), scale, TEXT_MUTED, thickness, batch=batch)
        return
    if _PIL_AVAILABLE:
        txt = f"{value:.1f}°"
        tw, _ = _text_size(txt, scale, thickness)
        _draw_text(frame, txt, (right_x - tw, baseline_y), scale, color, thickness, batch=batch)
        return
    txt = f"{value:.1f}"
    tw, th = _text_size(txt, scale, thickness)
    ring_r = max(2, int(round(2.4 * scale / 0.52)))
    vx = int(round(right_x - tw - ring_r * 2 - 4))
    _draw_text(frame, txt, (vx, baseline_y), scale, color, thickness)
    cv2.circle(
        frame,
        (vx + tw + ring_r + 2, int(round(baseline_y - th + ring_r))),
        ring_r,
        color,
        1,
        cv2.LINE_AA,
    )


def _draw_dashed_line(frame, pt1, pt2, color, thickness=1, dash=7, gap=5):
    x1, y1 = float(pt1[0]), float(pt1[1])
    x2, y2 = float(pt2[0]), float(pt2[1])
    length = math.hypot(x2 - x1, y2 - y1)
    if length < 1:
        return
    dx = (x2 - x1) / length
    dy = (y2 - y1) / length
    dist = 0.0
    while dist < length:
        end = min(length, dist + dash)
        p1 = (int(round(x1 + dx * dist)), int(round(y1 + dy * dist)))
        p2 = (int(round(x1 + dx * end)), int(round(y1 + dy * end)))
        cv2.line(frame, p1, p2, color, thickness, cv2.LINE_AA)
        dist += dash + gap


def _apply_edge_gradients(frame, top_h, bot_h):
    """Apply subtle dark top/bottom scrims using fast cached uint16 ramps."""
    h, w = frame.shape[:2]
    if top_h > 0:
        th = min(h, int(top_h))
        key = ("top", th)
        ramp = _GRADIENT_CACHE.get(key)
        if ramp is None:
            r = np.linspace(0.45, 1.0, th, dtype=np.float32).reshape(th, 1, 1)
            ramp = (r * 256.0).astype(np.uint16)
            _GRADIENT_CACHE[key] = ramp
        roi = frame[0:th, 0:w]
        roi[:] = ((roi.astype(np.uint16) * ramp) >> 8).astype(np.uint8)
    if bot_h > 0:
        bh = min(h, int(bot_h))
        key = ("bot", bh)
        ramp = _GRADIENT_CACHE.get(key)
        if ramp is None:
            r = np.linspace(1.0, 0.38, bh, dtype=np.float32).reshape(bh, 1, 1)
            ramp = (r * 256.0).astype(np.uint16)
            _GRADIENT_CACHE[key] = ramp
        roi = frame[h - bh:h, 0:w]
        roi[:] = ((roi.astype(np.uint16) * ramp) >> 8).astype(np.uint8)


def _draw_glow_line(frame, p1, p2, color, core_thickness=2, ui_scale=1.0):
    """Draw a high-contrast bone segment with soft outer glow and dark backing."""
    x1, y1 = int(p1[0]), int(p1[1])
    x2, y2 = int(p2[0]), int(p2[1])
    ct = max(2, int(round(core_thickness * ui_scale)))
    pad = max(10, int(round(12 * ui_scale)))
    h, w = frame.shape[:2]
    rx1 = max(0, min(x1, x2) - pad)
    ry1 = max(0, min(y1, y2) - pad)
    rx2 = min(w, max(x1, x2) + pad + 1)
    ry2 = min(h, max(y1, y2) + pad + 1)
    if rx2 <= rx1 or ry2 <= ry1:
        return

    roi = frame[ry1:ry2, rx1:rx2]
    glow = roi.copy()
    cv2.line(glow, (x1 - rx1, y1 - ry1), (x2 - rx1, y2 - ry1), color, ct + max(6, int(round(7 * ui_scale))), cv2.LINE_AA)
    cv2.addWeighted(glow, 0.24, roi, 0.76, 0, roi)
    cv2.line(roi, (x1 - rx1, y1 - ry1), (x2 - rx1, y2 - ry1), BG_VOID, ct + max(3, int(round(3 * ui_scale))), cv2.LINE_AA)
    cv2.line(roi, (x1 - rx1, y1 - ry1), (x2 - rx1, y2 - ry1), color, ct, cv2.LINE_AA)


def _boxes_overlap(a, b, pad=6):
    return not (a[2] + pad <= b[0] or b[2] + pad <= a[0] or a[3] + pad <= b[1] or b[3] + pad <= a[1])


def _draw_angle_arc(frame, p_a, p_b, p_c, angle_deg, color, radius=32, side_label=None, label_side=None, ui_scale=1.0, placed_badges=None, prefer_up=False):
    """Draw a translucent protractor wedge with tick marks and non-overlapping angle pill."""
    if angle_deg is None or p_a is None or p_b is None or p_c is None:
        return

    bx, by = float(p_b[0]), float(p_b[1])
    a1 = math.degrees(math.atan2(p_a[1] - by, p_a[0] - bx))
    a2 = math.degrees(math.atan2(p_c[1] - by, p_c[0] - bx))

    diff = (a2 - a1) % 360.0
    if diff > 180.0:
        start_angle = a2
        sweep = 360.0 - diff
    else:
        start_angle = a1
        sweep = diff

    center = (int(round(bx)), int(round(by)))
    r = max(18, int(round(radius * ui_scale)))
    arc_thick = max(2, int(round(2.0 * ui_scale)))

    # Local ROI blend for fast, crisp translucent wedge
    h, w = frame.shape[:2]
    pad = r + int(round(8 * ui_scale))
    rx1, ry1 = max(0, center[0] - pad), max(0, center[1] - pad)
    rx2, ry2 = min(w, center[0] + pad), min(h, center[1] + pad)
    if rx2 > rx1 and ry2 > ry1:
        roi = frame[ry1:ry2, rx1:rx2]
        wedge = roi.copy()
        lc = (center[0] - rx1, center[1] - ry1)
        cv2.ellipse(wedge, lc, (r, r), 0, start_angle, start_angle + sweep, color, -1, cv2.LINE_AA)
        cv2.addWeighted(wedge, 0.24, roi, 0.76, 0, roi)

    cv2.ellipse(frame, center, (r, r), 0, start_angle, start_angle + sweep, color, arc_thick, cv2.LINE_AA)

    # Fine outer protractor ticks every 30 deg across the sweep
    tick_out = int(round(4.5 * ui_scale))
    tick_in = int(round(2.0 * ui_scale))
    tick_deg = start_angle
    while tick_deg <= start_angle + sweep:
        rad = math.radians(tick_deg)
        p_in = (int(round(bx + math.cos(rad) * (r - tick_in))), int(round(by + math.sin(rad) * (r - tick_in))))
        p_out = (int(round(bx + math.cos(rad) * (r + tick_out))), int(round(by + math.sin(rad) * (r + tick_out))))
        cv2.line(frame, p_in, p_out, color, max(1, int(round(ui_scale))), cv2.LINE_AA)
        tick_deg += 30.0

    label = f"{angle_deg:.1f}°" if side_label is None else f"{side_label}  {angle_deg:.1f}°"
    font_scale = 0.49 * ui_scale
    tw, th = _text_size(label, font_scale, 2)
    h_pad = int(round(10 * ui_scale))
    v_pad = int(round(7 * ui_scale))
    badge_w = tw + h_pad * 2
    badge_h = th + v_pad * 2

    if label_side == "left":
        lx = int(round(bx - r - badge_w // 2 - 16 * ui_scale))
        ly = int(round(by - (badge_h * 0.6 if prefer_up else 0)))
    elif label_side == "right":
        lx = int(round(bx + r + badge_w // 2 + 16 * ui_scale))
        ly = int(round(by - (badge_h * 0.6 if prefer_up else 0)))
    else:
        mid_rad = math.radians(start_angle + sweep / 2.0)
        lx = int(round(bx + math.cos(mid_rad) * (r + 30 * ui_scale)))
        ly = int(round(by + math.sin(mid_rad) * (r + 24 * ui_scale)))

    # Keep badges clear of both top header and bottom feedback/warning zone
    margin_x = int(round(14 * ui_scale))
    top_min = int(round(70 * ui_scale))
    bot_max = max(top_min, h - badge_h - int(round(118 * ui_scale)))
    px1 = _clamp(lx - badge_w // 2, margin_x, max(margin_x, w - badge_w - margin_x))
    py1 = _clamp(ly - badge_h // 2, top_min, bot_max)

    # Collision avoidance so H/L/R/B angle badges never overlap during deep squats
    gap = int(round(7 * ui_scale))
    if placed_badges:
        step = badge_h + gap
        cand = (px1, py1, px1 + badge_w, py1 + badge_h)
        if any(_boxes_overlap(cand, b, pad=gap // 2) for b in placed_badges):
            dirs = (-1, 1) if prefer_up else (1, -1)
            found = None
            for k in range(1, 7):
                for d in dirs:
                    ny = _clamp(py1 + d * k * step, top_min, bot_max)
                    nc = (px1, ny, px1 + badge_w, ny + badge_h)
                    if not any(_boxes_overlap(nc, b, pad=gap // 2) for b in placed_badges):
                        found = ny
                        break
                if found is not None:
                    break
            if found is not None:
                py1 = found

    px2 = px1 + badge_w
    py2 = py1 + badge_h
    if placed_badges is not None:
        placed_badges.append((px1, py1, px2, py2))

    _draw_glass_card(frame, px1, py1, px2, py2, radius=int(round(9 * ui_scale)), alpha=0.90, border_color=color, bg_color=BG_DARK, border_thickness=max(1, int(round(1.2 * ui_scale))))
    by_mid = _centered_baseline((py1 + py2) * 0.5, label, font_scale, 2)
    _draw_text(frame, label, (px1 + h_pad, by_mid), font_scale, TEXT_PRIMARY, 2)


def _draw_segmented_bar(frame, x, y, width, height, value, min_val, max_val, segments, needle_color=TEXT_PRIMARY):
    """Draw a horizontal zone-colored bar with a crisp vertical position needle."""
    x, y, width, height = int(x), int(y), int(width), int(height)
    _rounded_rect(frame, (x, y), (x + width, y + height), height // 2, TRACK_BG, -1)

    span = max(1e-6, max_val - min_val)
    for seg_start, seg_end, seg_color in segments:
        sx1 = int(round(x + _clamp((seg_start - min_val) / span, 0.0, 1.0) * width))
        sx2 = int(round(x + _clamp((seg_end - min_val) / span, 0.0, 1.0) * width))
        if sx2 > sx1:
            # Slightly muted zone track
            muted = tuple(int(c * 0.42 + t * 0.58) for c, t in zip(seg_color, TRACK_BG))
            cv2.rectangle(frame, (sx1, y + 1), (sx2, y + height - 1), muted, -1)

    # Crisp thin border around track
    _rounded_rect(frame, (x, y), (x + width, y + height), height // 2, BORDER_SUBTLE, 1, cv2.LINE_AA)

    if value is not None:
        norm = _clamp((value - min_val) / span, 0.0, 1.0)
        nx = int(round(x + norm * width))
        cv2.line(frame, (nx, y - 3), (nx, y + height + 3), BG_VOID, 4, cv2.LINE_AA)
        cv2.line(frame, (nx, y - 3), (nx, y + height + 3), needle_color, 2, cv2.LINE_AA)
        cv2.circle(frame, (nx, y + height // 2), max(3, height // 2 + 1), needle_color, -1, cv2.LINE_AA)


def _draw_rep_ring(frame, cx, cy, radius, rep_count, depth_pct, accent_color, scale):
    """Draw a hero circular depth gauge framing the live repetition counter."""
    center = (int(cx), int(cy))
    r = int(radius)
    stroke = max(4, int(round(6 * scale)))

    # Track ring
    cv2.circle(frame, center, r, TRACK_BG, stroke, cv2.LINE_AA)

    # Active progress sweep from 12 o'clock clockwise
    sweep = _clamp(depth_pct, 0.0, 1.0) * 360.0
    if sweep >= 2.0:
        cv2.ellipse(frame, center, (r, r), 0, -90.0, -90.0 + sweep, accent_color, stroke, cv2.LINE_AA)
        end_rad = math.radians(-90.0 + sweep)
        tip = (int(round(cx + math.cos(end_rad) * r)), int(round(cy + math.sin(end_rad) * r)))
        cv2.circle(frame, tip, max(3, stroke // 2 + 1), TEXT_PRIMARY, -1, cv2.LINE_AA)

    # Big centered rep count (crisp TrueType Bold, zero pixelation)
    rep_str = str(rep_count)
    font_s = (1.38 if len(rep_str) <= 2 else 1.08) * scale
    tw, _ = _text_size(rep_str, font_s, 3)
    _draw_text(frame, rep_str, (cx - tw // 2, _centered_baseline(cy - int(6 * scale), rep_str, font_s, 3)), font_s, TEXT_PRIMARY, 3)

    lbl = "REPS"
    lw, _ = _text_size(lbl, 0.37 * scale, 2)
    _draw_text(frame, lbl, (cx - lw // 2, cy + int(22 * scale)), 0.37 * scale, TEXT_MUTED, 2)


def draw_skeleton(
    frame,
    landmarks,
    draw_points,
    float_points,
    selected_leg,
    left_confident,
    right_confident,
    smoothed_left_angle,
    smoothed_right_angle,
    smoothed_trunk_angle,
    trunk_side,
    visibility_threshold=0.5,
    smoothed_left_hip_angle=None,
    smoothed_right_hip_angle=None,
    left_hip_confident=False,
    right_hip_confident=False,
    show_angles=True,
    rehab_cfg=None,
):
    """Draw neon-soft anti-aliased skeleton, glowing joints, angle protractors, and hip plumb line."""
    fh, fw = frame.shape[:2]
    ui_scale = _clamp(min(fw / 1280.0, fh / 720.0), 0.70, 1.65)
    placed_badges = []
    # Upper-body rehab exercises highlight arms; lower-body exercises highlight legs
    if rehab_cfg is not None and rehab_cfg.get("group") == "upper":
        arm_left_edges = {(11, 13), (13, 15)}
        arm_right_edges = {(12, 14), (14, 16)}
        for a, b in POSE_CONNECTIONS:
            vis_a = getattr(landmarks[a], "visibility", 0.0)
            vis_b = getattr(landmarks[b], "visibility", 0.0)
            edge = (min(a, b), max(a, b))
            if edge in arm_left_edges:
                if left_confident:
                    _draw_glow_line(frame, draw_points[a], draw_points[b], TEAL if selected_leg == "LEFT" else CYAN, core_thickness=3 if selected_leg == "LEFT" else 2, ui_scale=ui_scale)
                else:
                    cv2.line(frame, draw_points[a], draw_points[b], (82, 78, 74), max(2, int(round(2 * ui_scale))), cv2.LINE_AA)
            elif edge in arm_right_edges:
                if right_confident:
                    _draw_glow_line(frame, draw_points[a], draw_points[b], TEAL if selected_leg == "RIGHT" else CYAN, core_thickness=3 if selected_leg == "RIGHT" else 2, ui_scale=ui_scale)
                else:
                    cv2.line(frame, draw_points[a], draw_points[b], (82, 78, 74), max(2, int(round(2 * ui_scale))), cv2.LINE_AA)
            else:
                c = SLATE_BONE if (vis_a >= visibility_threshold and vis_b >= visibility_threshold) else (76, 72, 68)
                cv2.line(frame, draw_points[a], draw_points[b], BG_VOID, max(4, int(round(4 * ui_scale))), cv2.LINE_AA)
                cv2.line(frame, draw_points[a], draw_points[b], c, max(2, int(round(2 * ui_scale))), cv2.LINE_AA)

        for idx in (11, 12, 13, 14, 15, 16, 23, 24):
            vis = getattr(landmarks[idx], "visibility", 0.0)
            pt = draw_points[idx]
            is_primary = idx in (11, 12, 13, 14)
            r = int(round((7 if is_primary else 5) * ui_scale))
            col = TEAL if (is_primary and vis >= visibility_threshold) else (TEXT_PRIMARY if vis >= visibility_threshold else (105, 100, 94))
            cv2.circle(frame, pt, r + max(2, int(round(3 * ui_scale))), BG_VOID, -1, cv2.LINE_AA)
            cv2.circle(frame, pt, r, col, -1, cv2.LINE_AA)
            cv2.circle(frame, pt, max(2, r - int(round(3 * ui_scale))), BG_DARK, -1, cv2.LINE_AA)

        if show_angles:
            lt_p, rt_p = rehab_cfg["primary_triplets"]
            if left_confident and smoothed_left_angle is not None:
                _draw_angle_arc(
                    frame,
                    float_points[lt_p[0]],
                    float_points[lt_p[1]],
                    float_points[lt_p[2]],
                    smoothed_left_angle,
                    TEAL if selected_leg == "LEFT" else CYAN,
                    radius=30,
                    side_label="L",
                    label_side="left" if float_points[lt_p[1]][0] <= float_points[rt_p[1]][0] else "right",
                    ui_scale=ui_scale,
                    placed_badges=placed_badges,
                )
            if right_confident and smoothed_right_angle is not None:
                _draw_angle_arc(
                    frame,
                    float_points[rt_p[0]],
                    float_points[rt_p[1]],
                    float_points[rt_p[2]],
                    smoothed_right_angle,
                    TEAL if selected_leg == "RIGHT" else CYAN,
                    radius=30,
                    side_label="R",
                    label_side="right" if float_points[rt_p[1]][0] >= float_points[lt_p[1]][0] else "left",
                    ui_scale=ui_scale,
                    placed_badges=placed_badges,
                )
        return

    left_leg_edges = {(23, 25), (25, 27)}
    right_leg_edges = {(24, 26), (26, 28)}

    _, left_zone_color = _zone_for_angle(smoothed_left_angle)
    _, right_zone_color = _zone_for_angle(smoothed_right_angle)

    # Subtle torso midline axis
    if (
        getattr(landmarks[11], "visibility", 0.0) >= visibility_threshold
        and getattr(landmarks[12], "visibility", 0.0) >= visibility_threshold
        and getattr(landmarks[23], "visibility", 0.0) >= visibility_threshold
        and getattr(landmarks[24], "visibility", 0.0) >= visibility_threshold
    ):
        mid_sh = (
            (draw_points[11][0] + draw_points[12][0]) // 2,
            (draw_points[11][1] + draw_points[12][1]) // 2,
        )
        mid_hp = (
            (draw_points[23][0] + draw_points[24][0]) // 2,
            (draw_points[23][1] + draw_points[24][1]) // 2,
        )
        _draw_dashed_line(frame, mid_sh, mid_hp, BORDER_LIGHT, max(1, int(round(ui_scale))), dash=int(round(5 * ui_scale)), gap=int(round(5 * ui_scale)))

    bone_dark_w = max(4, int(round(4 * ui_scale)))
    bone_w = max(2, int(round(2 * ui_scale)))
    for a, b in POSE_CONNECTIONS:
        vis_a = getattr(landmarks[a], "visibility", 0.0)
        vis_b = getattr(landmarks[b], "visibility", 0.0)
        edge = (min(a, b), max(a, b))

        # Skip segments fully below/above the visible frame (prevents trailing over footer)
        if max(draw_points[a][1], draw_points[b][1]) < 0 or min(draw_points[a][1], draw_points[b][1]) > fh - int(round(62 * ui_scale)):
            continue
        if edge in left_leg_edges:
            if not left_confident:
                cv2.line(frame, draw_points[a], draw_points[b], (82, 78, 74), bone_w, cv2.LINE_AA)
                continue
            color = left_zone_color if selected_leg == "LEFT" else CYAN
            _draw_glow_line(frame, draw_points[a], draw_points[b], color, core_thickness=3 if selected_leg == "LEFT" else 2, ui_scale=ui_scale)
        elif edge in right_leg_edges:
            if not right_confident:
                cv2.line(frame, draw_points[a], draw_points[b], (82, 78, 74), bone_w, cv2.LINE_AA)
                continue
            color = right_zone_color if selected_leg == "RIGHT" else CYAN
            _draw_glow_line(frame, draw_points[a], draw_points[b], color, core_thickness=3 if selected_leg == "RIGHT" else 2, ui_scale=ui_scale)
        else:
            c = SLATE_BONE if (vis_a >= visibility_threshold and vis_b >= visibility_threshold) else (76, 72, 68)
            cv2.line(frame, draw_points[a], draw_points[b], BG_VOID, bone_dark_w, cv2.LINE_AA)
            cv2.line(frame, draw_points[a], draw_points[b], c, bone_w, cv2.LINE_AA)

    # Concentric glowing joint rings
    for idx in (11, 12, 23, 24, 25, 26, 27, 28):
        vis = getattr(landmarks[idx], "visibility", 0.0)
        pt = draw_points[idx]
        if idx == 25:
            r, col = int(round(8 * ui_scale)), (left_zone_color if left_confident else (105, 100, 94))
        elif idx == 26:
            r, col = int(round(8 * ui_scale)), (right_zone_color if right_confident else (105, 100, 94))
        else:
            r, col = int(round(5 * ui_scale)), (TEXT_PRIMARY if vis >= visibility_threshold else (105, 100, 94))

        cv2.circle(frame, pt, r + max(2, int(round(3 * ui_scale))), BG_VOID, -1, cv2.LINE_AA)
        cv2.circle(frame, pt, r, col, -1, cv2.LINE_AA)
        cv2.circle(frame, pt, max(2, r - int(round(3 * ui_scale))), BG_DARK, -1, cv2.LINE_AA)
        if idx in (25, 26):
            cv2.circle(frame, pt, max(2, int(round(2 * ui_scale))), TEXT_PRIMARY, -1, cv2.LINE_AA)

    if not show_angles:
        return

    # Live knee angle protractors (placed outward so L/R pills never overlap)
    if left_confident and smoothed_left_angle is not None:
        _draw_angle_arc(
            frame,
            float_points[23],
            float_points[25],
            float_points[27],
            smoothed_left_angle,
            left_zone_color if selected_leg == "LEFT" else CYAN,
            radius=32,
            side_label="L",
            label_side="left" if float_points[25][0] <= float_points[26][0] else "right",
            ui_scale=ui_scale,
            placed_badges=placed_badges,
        )

    if right_confident and smoothed_right_angle is not None:
        _draw_angle_arc(
            frame,
            float_points[24],
            float_points[26],
            float_points[28],
            smoothed_right_angle,
            right_zone_color if selected_leg == "RIGHT" else CYAN,
            radius=32,
            side_label="R",
            label_side="right" if float_points[26][0] >= float_points[25][0] else "left",
            ui_scale=ui_scale,
            placed_badges=placed_badges,
        )

    # Vertical plumb line + back-angle arc at hip + outward hip-flexion badge
    if trunk_side is not None and smoothed_trunk_angle is not None:
        shoulder_idx, hip_idx = (11, 23) if trunk_side == "LEFT" else (12, 24)
        hip_pt = float_points[hip_idx]
        shoulder_pt = float_points[shoulder_idx]
        torso_len = max(55.0 * ui_scale, math.hypot(shoulder_pt[0] - hip_pt[0], shoulder_pt[1] - hip_pt[1]))
        vert_pt = (hip_pt[0], hip_pt[1] - torso_len * 0.78)
        t_color = _trunk_color(smoothed_trunk_angle)

        _draw_dashed_line(frame, hip_pt, vert_pt, TEXT_SECONDARY, max(1, int(round(ui_scale))), dash=int(round(6 * ui_scale)), gap=int(round(5 * ui_scale)))
        _draw_angle_arc(frame, vert_pt, hip_pt, shoulder_pt, smoothed_trunk_angle, t_color, radius=24, side_label="B", ui_scale=ui_scale, placed_badges=placed_badges, prefer_up=True)

    # Active hip flexion arc (shoulder-hip-knee) placed outward & stacked cleanly above knee badge
    if selected_leg == "LEFT" and left_hip_confident and smoothed_left_hip_angle is not None:
        h_side = "left" if float_points[23][0] <= float_points[24][0] else "right"
        _draw_angle_arc(
            frame,
            float_points[11],
            float_points[23],
            float_points[25],
            smoothed_left_hip_angle,
            _hip_zone_color(smoothed_left_hip_angle),
            radius=28,
            side_label="H",
            label_side=h_side,
            ui_scale=ui_scale,
            placed_badges=placed_badges,
            prefer_up=True,
        )
    elif selected_leg == "RIGHT" and right_hip_confident and smoothed_right_hip_angle is not None:
        h_side = "right" if float_points[24][0] >= float_points[23][0] else "left"
        _draw_angle_arc(
            frame,
            float_points[12],
            float_points[24],
            float_points[26],
            smoothed_right_hip_angle,
            _hip_zone_color(smoothed_right_hip_angle),
            radius=28,
            side_label="H",
            label_side=h_side,
            ui_scale=ui_scale,
            placed_badges=placed_badges,
            prefer_up=True,
        )


def _draw_sparkline(frame, x1, y1, x2, y2, angle_history, ui_scale=1.0, rehab_cfg=None):
    """Draw a zone-banded area sparkline scaled dynamically to the active exercise."""
    if x2 - x1 < int(100 * ui_scale) or y2 - y1 < int(50 * ui_scale):
        return

    _draw_glass_card(frame, x1, y1, x2, y2, radius=int(round(14 * ui_scale)), alpha=0.84)
    p14 = int(round(14 * ui_scale))
    if rehab_cfg is None:
        title = "KNEE ANGLE TREND"
        y_min, y_max = 50.0, 185.0
        ticks = ((160.0, CYAN), (120.0, AMBER), (90.0, GREEN), (60.0, TEAL))
        band_lo, band_mid, band_hi = 60.0, 90.0, 120.0
    else:
        b_min, b_max = rehab_cfg["bar_range"]
        title = f"{rehab_cfg.get('short_label', 'ANGLE')} TREND"
        pad_span = max(8.0, (b_max - b_min) * 0.08)
        y_min, y_max = b_min - pad_span * 0.5, b_max + pad_span * 0.5
        tgt = float(rehab_cfg["target_threshold"])
        rst = float(rehab_cfg["rest_threshold"])
        mid = round((b_min + b_max) * 0.5 / 5.0) * 5.0
        ticks = ((round(b_max), CYAN), (round(tgt), GREEN), (round(mid), AMBER), (round(rst), TEXT_MUTED))
        band_lo = min(rst, tgt)
        band_hi = max(rst, tgt)
        band_mid = tgt

    _draw_text(frame, title, (x1 + p14, y1 + int(round(22 * ui_scale))), 0.41 * ui_scale, TEXT_MUTED, 2)

    gx1, gy1 = x1 + p14, y1 + int(round(32 * ui_scale))
    gx2, gy2 = x2 - int(round(46 * ui_scale)), y2 - p14
    gh = gy2 - gy1
    gw = gx2 - gx1
    if gh < 20 or gw < 24:
        return

    span = max(1e-6, y_max - y_min)

    def y_for(deg):
        norm = _clamp((deg - y_min) / span, 0.0, 1.0)
        return int(round(gy2 - norm * gh))

    # Translucent target zone bands
    roi = frame[gy1:gy2, gx1:gx2]
    bands = roi.copy()
    if rehab_cfg is None:
        cv2.rectangle(bands, (0, y_for(band_hi) - gy1), (gw, y_for(band_mid) - gy1), GREEN, -1)
        cv2.rectangle(bands, (0, y_for(band_mid) - gy1), (gw, y_for(band_lo) - gy1), TEAL, -1)
    else:
        if rehab_cfg["direction"] == "raise":
            cv2.rectangle(bands, (0, y_for(y_max) - gy1), (gw, y_for(band_mid) - gy1), GREEN, -1)
        else:
            cv2.rectangle(bands, (0, y_for(band_mid) - gy1), (gw, y_for(y_min) - gy1), GREEN, -1)
    cv2.addWeighted(bands, 0.16, roi, 0.84, 0, roi)

    # Dashed reference ticks (dedupe overlapping integer labels)
    tick_scale = 0.38 * ui_scale
    seen_y = []
    for deg, col in ticks:
        yy = y_for(deg)
        if any(abs(yy - sy) < int(14 * ui_scale) for sy in seen_y):
            continue
        seen_y.append(yy)
        _draw_dashed_line(frame, (gx1, yy), (gx2, yy), col if col != TEXT_MUTED else (92, 86, 80), 1, dash=int(round(4 * ui_scale)), gap=int(round(4 * ui_scale)))
        deg_txt = f"{int(deg)}"
        _draw_text(frame, deg_txt, (gx2 + int(round(10 * ui_scale)), _centered_baseline(yy, deg_txt, tick_scale, 2)), tick_scale, col, 2)

    valid_points = [a for a in angle_history if a is not None]
    if len(valid_points) < 2:
        msg = "Waiting for angle data..."
        ms = 0.41 * ui_scale
        mw, mh = _text_size(msg, ms, 1)
        pad_x, pad_y = int(round(11 * ui_scale)), int(round(7 * ui_scale))
        px1 = gx1 + max(0, (gw - mw - pad_x * 2) // 2)
        py1 = gy1 + max(0, (gh - mh - pad_y * 2) // 2)
        px2 = px1 + mw + pad_x * 2
        py2 = py1 + mh + pad_y * 2
        _rounded_rect(frame, (px1, py1), (px2, py2), int(round(7 * ui_scale)), BG_DARK, -1)
        _rounded_rect(frame, (px1, py1), (px2, py2), int(round(7 * ui_scale)), BORDER_LIGHT, 1, cv2.LINE_AA)
        _draw_text(frame, msg, (px1 + pad_x, _centered_baseline((py1 + py2) * 0.5, msg, ms, 1)), ms, TEXT_SECONDARY, 1)
        return

    n = len(angle_history)
    runs = []
    current = []
    for i, val in enumerate(angle_history):
        if val is None:
            if len(current) >= 2:
                runs.append(current)
            current = []
            continue
        px = int(round(gx1 + (i / max(1, n - 1)) * gw))
        py = y_for(val)
        current.append((px, py))
    if len(current) >= 2:
        runs.append(current)

    # Translucent area fill + crisp glowing polyline
    line_w = max(2, int(round(2.2 * ui_scale)))
    for run in runs:
        poly = np.array(
            run + [(run[-1][0], gy2), (run[0][0], gy2)],
            dtype=np.int32,
        )
        fill_layer = frame[gy1:gy2, gx1:gx2].copy()
        local_poly = poly - np.array([gx1, gy1], dtype=np.int32)
        cv2.fillPoly(fill_layer, [local_poly], TEAL)
        cv2.addWeighted(fill_layer, 0.22, frame[gy1:gy2, gx1:gx2], 0.78, 0, frame[gy1:gy2, gx1:gx2])
        cv2.polylines(frame, [np.array(run, dtype=np.int32)], False, TEAL, line_w, cv2.LINE_AA)

    if runs:
        last_pt = runs[-1][-1]
        cv2.circle(frame, last_pt, max(5, int(round(6 * ui_scale))), TEAL, max(1, int(round(1.5 * ui_scale))), cv2.LINE_AA)
        cv2.circle(frame, last_pt, max(3, int(round(3.2 * ui_scale))), TEXT_PRIMARY, -1, cv2.LINE_AA)


def _draw_keycap(frame, x, y, key_text, desc_text, scale):
    """Draw a compact rounded keycap + label shortcut hint."""
    k_scale = 0.38 * scale
    d_scale = 0.38 * scale
    kw, _ = _text_size(key_text, k_scale, 2)
    cap_w = max(int(21 * scale), kw + int(11 * scale))
    cap_h = int(21 * scale)
    cy = y + cap_h * 0.5
    _rounded_rect(frame, (x, y), (x + cap_w, y + cap_h), int(5 * scale), BG_KEYCAP, -1)
    _rounded_rect(frame, (x, y), (x + cap_w, y + cap_h), int(5 * scale), BORDER_LIGHT, 1, cv2.LINE_AA)
    _draw_text(frame, key_text, (x + (cap_w - kw) // 2, _centered_baseline(cy, key_text, k_scale, 2)), k_scale, TEXT_PRIMARY, 2)

    dw, _ = _text_size(desc_text, d_scale, 1)
    _draw_text(frame, desc_text, (x + cap_w + int(5 * scale), _centered_baseline(cy, desc_text, d_scale, 1)), d_scale, TEXT_SECONDARY, 1)
    return x + cap_w + dw + int(14 * scale)


def render_hud(
    frame,
    *,
    squat_count,
    squat_state,
    smoothed_left_angle,
    smoothed_right_angle,
    smoothed_trunk_angle,
    selected_leg,
    is_confident,
    pose_detected,
    feedback_text,
    compensation_issues,
    angle_source,
    fps,
    elapsed_seconds,
    left_vis_avg,
    right_vis_avg,
    last_rep,
    angle_history,
    show_debug=False,
    ws_connected=False,
    smoothed_left_hip_angle=None,
    smoothed_right_hip_angle=None,
    active_hip_angle=None,
    voice_enabled=True,
    voice_caption=None,
    is_recording=False,
    mic_active=False,
    overlay_mode="FULL",
    exercise_name="Squat",
    rehab_cfg=None,
):
    """Render the upgraded Movexa clinical biomechanics HUD onto the frame."""
    h, w = frame.shape[:2]
    scale = _clamp(min(w / 1280.0, h / 720.0), 0.62, 1.65)
    pad = int(round(16 * scale))

    # Subtle top & bottom framing gradients for crisp contrast over bright backgrounds
    _apply_edge_gradients(frame, top_h=int(88 * scale), bot_h=int(98 * scale))

    # 1. Top Header Bar
    bar_h = int(round(56 * scale))
    bar_overlay = frame[0:bar_h, 0:w].copy()
    frame[0:bar_h, 0:w] = cv2.addWeighted(np.full_like(bar_overlay, BG_VOID), 0.82, bar_overlay, 0.18, 0)
    cv2.line(frame, (0, bar_h - 1), (w, bar_h - 1), BORDER_SUBTLE, 1)
    cv2.line(frame, (0, bar_h - 1), (int(w * 0.16), bar_h - 1), TEAL, max(2, int(round(2 * scale))))

    # Brand mark
    cv2.circle(frame, (pad + int(8 * scale), bar_h // 2), max(5, int(6 * scale)), TEAL, -1, cv2.LINE_AA)
    cv2.circle(frame, (pad + int(8 * scale), bar_h // 2), max(9, int(10 * scale)), TEAL, max(1, int(round(1.2 * scale))), cv2.LINE_AA)
    brand_x = pad + int(24 * scale)
    brand_scale = 0.72 * scale
    brand_w, _ = _text_size("MOVEXA", brand_scale, 3)
    _draw_text(frame, "MOVEXA", (brand_x, _centered_baseline(bar_h * 0.5, "MOVEXA", brand_scale, 3)), brand_scale, TEXT_PRIMARY, 3)
    subtitle = exercise_name.upper() if exercise_name else "AI REHAB STUDIO"
    sub_scale = 0.42 * scale
    _draw_text(frame, subtitle, (brand_x + brand_w + int(14 * scale), _centered_baseline(bar_h * 0.5, subtitle, sub_scale, 2)), sub_scale, TEAL if exercise_name != "Squat" else TEXT_MUTED, 2)

    # Center timer & telemetry pill
    mins = int(elapsed_seconds // 60)
    secs = int(elapsed_seconds % 60)
    meta_parts = [f"{mins:02d}:{secs:02d}", f"{fps:4.1f} FPS"]
    if ws_connected:
        meta_parts.append("LIVE")
    meta_parts.append("VOICE ON" if voice_enabled else "MUTED")
    if mic_active:
        meta_parts.append("MIC")
    meta_text = "  |  ".join(meta_parts)
    meta_scale = 0.45 * scale
    rec_scale = 0.43 * scale
    mw, _ = _text_size(meta_text, meta_scale, 1)
    rec_w = (_text_size("REC", rec_scale, 2)[0] + int(24 * scale)) if is_recording else 0
    mp_w = mw + int(30 * scale) + rec_w
    mp_h = int(30 * scale)
    mx1 = (w - mp_w) // 2
    my1 = (bar_h - mp_h) // 2
    _draw_glass_card(frame, mx1, my1, mx1 + mp_w, my1 + mp_h, radius=mp_h // 2, alpha=0.84, border_color=BORDER_SUBTLE, bg_color=BG_CARD)
    tx_meta = mx1 + int(15 * scale)
    if is_recording:
        blink_on = int(elapsed_seconds * 2) % 2 == 0
        cv2.circle(frame, (tx_meta + int(4 * scale), bar_h // 2), max(3, int(4 * scale)), RED if blink_on else (120, 62, 62), -1, cv2.LINE_AA)
        _draw_text(frame, "REC", (tx_meta + int(13 * scale), _centered_baseline(bar_h * 0.5, "REC", rec_scale, 2)), rec_scale, RED if blink_on else TEXT_SECONDARY, 2)
        tx_meta += rec_w
    _draw_text(frame, meta_text, (tx_meta, _centered_baseline(bar_h * 0.5, meta_text, meta_scale, 1)), meta_scale, TEXT_SECONDARY, 1)

    # Right tracking status pill
    if not pose_detected:
        status_label, status_color = "NO POSE", RED
    elif is_confident:
        status_label, status_color = f"TRACKING {angle_source}", GREEN
    else:
        status_label, status_color = "PARTIAL POSE", AMBER

    st_scale = 0.43 * scale
    sw, _ = _text_size(status_label, st_scale, 2)
    pill_w = sw + int(36 * scale)
    pill_h = int(30 * scale)
    px2 = w - pad
    px1 = px2 - pill_w
    py1 = (bar_h - pill_h) // 2
    _draw_glass_card(frame, px1, py1, px2, py1 + pill_h, radius=pill_h // 2, alpha=0.88, border_color=status_color, bg_color=BG_CARD)
    cv2.circle(frame, (px1 + int(14 * scale), bar_h // 2), max(4, int(4 * scale)), status_color, -1, cv2.LINE_AA)
    _draw_text(frame, status_label, (px1 + int(24 * scale), _centered_baseline(bar_h * 0.5, status_label, st_scale, 2)), st_scale, TEXT_PRIMARY, 2)

    # 2. Left Telemetry Dashboard Card
    active_angle = smoothed_left_angle if selected_leg == "LEFT" else smoothed_right_angle
    if rehab_cfg is None:
        zone_label, zone_color = _zone_for_angle(active_angle)
        depth_pct = _clamp((160.0 - active_angle) / 60.0, 0.0, 1.0) if active_angle is not None else 0.0
    else:
        r_t = rehab_cfg["rest_threshold"]
        tg_t = rehab_cfg["target_threshold"]
        if active_angle is None:
            depth_pct, zone_label, zone_color = 0.0, "NO DATA", TEXT_MUTED
        elif rehab_cfg["direction"] == "raise":
            depth_pct = _clamp((active_angle - r_t) / max(1.0, tg_t - r_t), 0.0, 1.0)
        else:
            depth_pct = _clamp((r_t - active_angle) / max(1.0, r_t - tg_t), 0.0, 1.0)
        if active_angle is not None:
            if depth_pct >= 1.0:
                zone_label, zone_color = "TARGET", GREEN
            elif depth_pct >= 0.25:
                zone_label, zone_color = "ACTIVE", AMBER
            else:
                zone_label, zone_color = "READY", CYAN

    card_w = int(round(274 * scale))
    cx1 = pad
    cy1 = bar_h + pad
    cx2 = cx1 + card_w
    card_h = int(round((472 if show_debug else 426) * scale))
    cy2 = min(h - int(round(80 * scale)), cy1 + card_h)

    _draw_glass_card(frame, cx1, cy1, cx2, cy2, radius=int(16 * scale), alpha=0.80, border_color=BORDER_SUBTLE)

    lx = cx1 + int(16 * scale)
    rx = cx2 - int(16 * scale)
    inner_w = rx - lx

    # Hero Rep Ring + Phase / Depth Zone Pills
    ring_r = int(42 * scale)
    _draw_rep_ring(frame, lx + ring_r + int(4 * scale), cy1 + int(62 * scale), ring_r, squat_count, depth_pct, zone_color, scale)

    badge_x = lx + ring_r * 2 + int(22 * scale)
    _draw_text(frame, "PHASE", (badge_x, cy1 + int(34 * scale)), 0.36 * scale, TEXT_MUTED, 1)
    phase_color = PHASE_COLORS.get(squat_state, TEAL)
    ph_y1, ph_y2 = cy1 + int(40 * scale), cy1 + int(65 * scale)
    _rounded_rect(frame, (badge_x, ph_y1), (rx, ph_y2), int(6 * scale), phase_color, -1)
    pw, _ = _text_size(squat_state, 0.42 * scale, 2)
    _draw_text(frame, squat_state, (badge_x + (rx - badge_x - pw) // 2, _centered_baseline((ph_y1 + ph_y2) * 0.5, squat_state, 0.42 * scale, 2)), 0.42 * scale, BG_VOID, 2)

    zone_heading = "SQUAT ZONE" if rehab_cfg is None else "TARGET ZONE"
    _draw_text(frame, zone_heading, (badge_x, cy1 + int(83 * scale)), 0.36 * scale, TEXT_MUTED, 1)
    zn_y1, zn_y2 = cy1 + int(89 * scale), cy1 + int(112 * scale)
    _rounded_rect(frame, (badge_x, zn_y1), (rx, zn_y2), int(6 * scale), BG_KEYCAP, -1)
    _rounded_rect(frame, (badge_x, zn_y1), (rx, zn_y2), int(6 * scale), zone_color, 1, cv2.LINE_AA)
    zw, _ = _text_size(zone_label, 0.40 * scale, 2)
    _draw_text(frame, zone_label, (badge_x + (rx - badge_x - zw) // 2, _centered_baseline((zn_y1 + zn_y2) * 0.5, zone_label, 0.40 * scale, 2)), 0.40 * scale, zone_color, 2)

    y = cy1 + int(124 * scale)
    cv2.line(frame, (lx, y), (rx, y), BORDER_SUBTLE, 1)
    y += int(22 * scale)

    knee_segments = [
        (60.0, 90.0, TEAL),      # Deep
        (90.0, 120.0, GREEN),    # Normal
        (120.0, 150.0, AMBER),   # Partial
        (150.0, 180.0, CYAN),    # Standing
    ]
    hip_segments = [
        (45.0, 70.0, TEAL),      # Deep hip flexion
        (70.0, 120.0, GREEN),    # Normal squat hip flexion
        (120.0, 155.0, AMBER),   # Partial bend
        (155.0, 180.0, CYAN),    # Upright
    ]
    trunk_segments = [
        (0.0, 30.0, GREEN),
        (30.0, 45.0, AMBER),
        (45.0, 70.0, RED),
    ]

    def draw_zone_row(title, value, is_active, val_color, segments, min_v, max_v):
        nonlocal y
        tx = lx
        if is_active:
            cv2.circle(frame, (lx + int(4 * scale), y - int(5 * scale)), max(3, int(3 * scale)), val_color, -1, cv2.LINE_AA)
            tx = lx + int(13 * scale)
        _draw_text(frame, title, (tx, y), 0.41 * scale, TEXT_PRIMARY if is_active else TEXT_SECONDARY, 1)
        _draw_degree_value(frame, value, rx, y, 0.50 * scale, val_color if value is not None else TEXT_MUTED, 2)
        y += int(9 * scale)
        _draw_segmented_bar(frame, lx, y, inner_w, max(7, int(8 * scale)), value, min_v, max_v, segments, needle_color=val_color if value is not None else TEXT_MUTED)
        y += int(29 * scale)

    if rehab_cfg is None:
        _, lc_col = _zone_for_angle(smoothed_left_angle)
        _, rc_col = _zone_for_angle(smoothed_right_angle)
        draw_zone_row("LEFT KNEE", smoothed_left_angle, selected_leg == "LEFT", lc_col, knee_segments, 60.0, 180.0)
        draw_zone_row("RIGHT KNEE", smoothed_right_angle, selected_leg == "RIGHT", rc_col, knee_segments, 60.0, 180.0)
        draw_zone_row("HIP ANGLE", active_hip_angle, False, _hip_zone_color(active_hip_angle), hip_segments, 45.0, 180.0)
        draw_zone_row("BACK ANGLE", smoothed_trunk_angle, False, _trunk_color(smoothed_trunk_angle), trunk_segments, 0.0, 70.0)
    else:
        b_min, b_max = rehab_cfg["bar_range"]
        s_min, s_max = rehab_cfg["secondary_range"]
        rehab_pri_segs = [(b_min, b_max, GREEN)]
        rehab_sec_segs = [(s_min, s_max, CYAN)]
        draw_zone_row(rehab_cfg["primary_left_label"], smoothed_left_angle, selected_leg == "LEFT", TEAL if selected_leg == "LEFT" else CYAN, rehab_pri_segs, b_min, b_max)
        draw_zone_row(rehab_cfg["primary_right_label"], smoothed_right_angle, selected_leg == "RIGHT", TEAL if selected_leg == "RIGHT" else CYAN, rehab_pri_segs, b_min, b_max)
        draw_zone_row(rehab_cfg["secondary_label"], active_hip_angle, False, CYAN, rehab_sec_segs, s_min, s_max)
        draw_zone_row("BACK ANGLE", smoothed_trunk_angle, False, _trunk_color(smoothed_trunk_angle), trunk_segments, 0.0, 70.0)

    # Bilateral Asymmetry Strip (Knee & Hip)
    if smoothed_left_angle is not None and smoothed_right_angle is not None:
        k_diff = abs(smoothed_left_angle - smoothed_right_angle)
        k_asym_color = RED if k_diff > 15.0 else (AMBER if k_diff > 10.0 else GREEN)
    else:
        k_diff, k_asym_color = None, TEXT_MUTED
    if smoothed_left_hip_angle is not None and smoothed_right_hip_angle is not None:
        h_diff = abs(smoothed_left_hip_angle - smoothed_right_hip_angle)
        h_asym_color = RED if h_diff > 15.0 else (AMBER if h_diff > 10.0 else GREEN)
    else:
        h_diff, h_asym_color = None, TEXT_MUTED

    _draw_text(frame, "KNEE DIFF", (lx, y), 0.36 * scale, TEXT_MUTED, 1)
    _draw_degree_value(frame, k_diff, lx + int(112 * scale), y, 0.42 * scale, k_asym_color, 1)
    _draw_text(frame, "HIP DIFF", (lx + int(128 * scale), y), 0.36 * scale, TEXT_MUTED, 1)
    _draw_degree_value(frame, h_diff, rx, y, 0.42 * scale, h_asym_color, 1)
    y += int(15 * scale)

    # Tiny zone legend
    legend_items = [("60-90 Deep", TEAL), ("90-120 Norm", GREEN), ("120-150 Part", AMBER)]
    lx_cur = lx
    leg_scale = 0.34 * scale
    leg_r = max(3, int(round(3 * scale)))
    for l_txt, l_col in legend_items:
        cv2.circle(frame, (lx_cur + leg_r, y + int(4 * scale)), leg_r, l_col, -1, cv2.LINE_AA)
        _draw_text(frame, l_txt, (lx_cur + leg_r * 2 + int(4 * scale), y + int(8 * scale)), leg_scale, TEXT_MUTED, 1)
        ltw, _ = _text_size(l_txt, leg_scale, 1)
        lx_cur += ltw + int(16 * scale)

    y += int(24 * scale)
    if show_debug and y + int(34 * scale) <= cy2:
        cv2.line(frame, (lx, y - int(8 * scale)), (rx, y - int(8 * scale)), BORDER_SUBTLE, 1)
        _draw_text(
            frame,
            f"VIS  L {left_vis_avg * 100:3.0f}%   R {right_vis_avg * 100:3.0f}%",
            (lx, y + int(9 * scale)),
            0.38 * scale,
            TEXT_SECONDARY,
            1,
        )
        _draw_text(
            frame,
            f"MODE {angle_source}   ACTIVE {selected_leg or 'NONE'}   OVL {overlay_mode}",
            (lx, y + int(27 * scale)),
            0.36 * scale,
            TEXT_MUTED,
            1,
        )

    # 3. Right Panel (Zone-Banded Sparkline + Last Rep Card)
    if w >= 720:
        rw = int(round(264 * scale))
        rx2 = w - pad
        rx1 = rx2 - rw
        sy1 = bar_h + pad
        sy2 = sy1 + int(round(142 * scale))
        _draw_sparkline(frame, rx1, sy1, rx2, sy2, angle_history, ui_scale=scale, rehab_cfg=rehab_cfg)

        if last_rep is not None:
            ly1 = sy2 + int(round(12 * scale))
            ly2 = ly1 + int(round(124 * scale))
            _draw_glass_card(frame, rx1, ly1, rx2, ly2, radius=int(round(14 * scale)), alpha=0.84)

            p14 = int(round(14 * scale))
            rep_cat, rep_col = _zone_for_angle(last_rep["min_knee_angle"])
            _draw_text(frame, f"LAST REP  #{last_rep['rep_number']}", (rx1 + p14, ly1 + int(23 * scale)), 0.42 * scale, TEXT_MUTED, 2)
            rc_scale = 0.36 * scale
            bt_w, _ = _text_size(rep_cat, rc_scale, 2)
            bp_pad = int(round(8 * scale))
            bp1 = rx2 - p14 - bt_w - bp_pad * 2
            bp_y1, bp_y2 = ly1 + int(8 * scale), ly1 + int(28 * scale)
            _rounded_rect(frame, (bp1, bp_y1), (rx2 - p14, bp_y2), int(round(6 * scale)), BG_KEYCAP, -1)
            _rounded_rect(frame, (bp1, bp_y1), (rx2 - p14, bp_y2), int(round(6 * scale)), rep_col, 1, cv2.LINE_AA)
            _draw_text(frame, rep_cat, (bp1 + bp_pad, _centered_baseline((bp_y1 + bp_y2) * 0.5, rep_cat, rc_scale, 2)), rc_scale, rep_col, 2)

            _draw_text(frame, "ROM", (rx1 + p14, ly1 + int(52 * scale)), 0.39 * scale, TEXT_MUTED, 2)
            _draw_degree_value(frame, last_rep["rom_degrees"], rx2 - p14, ly1 + int(54 * scale), 0.58 * scale, TEXT_PRIMARY, 2)

            # Visual range span bar (min -> max)
            bar_x1, bar_x2 = rx1 + p14, rx2 - p14
            bar_y = ly1 + int(64 * scale)
            bar_h_px = max(7, int(round(7 * scale)))
            bar_w = bar_x2 - bar_x1
            _rounded_rect(frame, (bar_x1, bar_y), (bar_x2, bar_y + bar_h_px), bar_h_px // 2, TRACK_BG, -1)
            sx1 = int(round(bar_x1 + _clamp((last_rep["min_knee_angle"] - 40.0) / 140.0, 0.0, 1.0) * bar_w))
            sx2 = int(round(bar_x1 + _clamp((last_rep["max_knee_angle"] - 40.0) / 140.0, 0.0, 1.0) * bar_w))
            if sx2 > sx1:
                _rounded_rect(frame, (sx1, bar_y), (sx2, bar_y + bar_h_px), bar_h_px // 2, rep_col, -1)

            hip_min_str = f"{last_rep['min_hip_angle']:.1f}°" if last_rep.get("min_hip_angle") is not None else "--"
            back_max_str = f"{last_rep['max_back_angle']:.1f}°" if last_rep.get("max_back_angle") is not None else "--"
            _draw_text(
                frame,
                f"Hip Min {hip_min_str}   Back Max {back_max_str}",
                (rx1 + p14, ly1 + int(90 * scale)),
                0.40 * scale,
                TEXT_SECONDARY,
                1,
            )
            _draw_text(
                frame,
                f"Time {last_rep['duration_seconds']:.2f}s   Samples {last_rep['sample_count']}",
                (rx1 + p14, ly1 + int(112 * scale)),
                0.38 * scale,
                TEXT_MUTED,
                1,
            )

    # 4. Compensation Warning Pills
    banner_h = int(round(48 * scale))
    by2 = h - pad
    by1 = by2 - banner_h

    if compensation_issues:
        wy = by1 - int(round(38 * scale))
        pill_h_w = int(30 * scale)
        w_scale = 0.44 * scale
        pill_specs = []
        total_w = 0
        for issue in compensation_issues:
            label = f"!  {issue}"
            iw, _ = _text_size(label, w_scale, 2)
            pw_i = iw + int(24 * scale)
            pill_specs.append((label, pw_i))
            total_w += pw_i + int(10 * scale)
        total_w -= int(10 * scale)
        wx = max(pad, (w - total_w) // 2)
        for label, pw_i in pill_specs:
            _draw_glass_card(frame, wx, wy, wx + pw_i, wy + pill_h_w, radius=int(round(14 * scale)), alpha=0.92, border_color=RED, bg_color=(28, 22, 48))
            _draw_text(frame, label, (wx + int(12 * scale), _centered_baseline(wy + pill_h_w * 0.5, label, w_scale, 2)), w_scale, AMBER, 2)
            wx += pw_i + int(10 * scale)

    # 5. Bottom Row: Voice Caption (left) + Feedback Banner (center-left) + Keycaps (right)
    hints = [("Q", "Quit"), ("R", "Reset"), ("E", "Exer"), ("V", "Voice"), ("C", "Rec"), ("A", "Angles"), ("D", "Debug"), ("M", "View")]
    k_scale = 0.38 * scale
    hint_total_w = 0
    for k, d in hints:
        kw, _ = _text_size(k, k_scale, 2)
        dw, _ = _text_size(d, k_scale, 1)
        hint_total_w += max(int(21 * scale), kw + int(11 * scale)) + int(5 * scale) + dw + int(14 * scale)

    show_hints = w >= 1120
    hx_start = (w - pad - hint_total_w + int(10 * scale)) if show_hints else (w - pad)

    cap_zone_w = 0
    cap_label = None
    cap_scale = 0.40 * scale
    if voice_enabled and voice_caption:
        cap_label = _fit_text(f'"{voice_caption}"', int(round(210 * scale)), cap_scale, 1)
        cw_est, _ = _text_size(cap_label, cap_scale, 1)
        cap_w = min(int(round(252 * scale)), cw_est + int(36 * scale))
        cap_zone_w = cap_w + int(14 * scale)
        cap_x1 = pad
        cap_y1 = by1 + int(8 * scale)
        cap_y2 = by2 - int(8 * scale)
        _draw_glass_card(frame, cap_x1, cap_y1, cap_x1 + cap_w, cap_y2, radius=10, alpha=0.86, border_color=TEAL, bg_color=BG_DARK)
        cv2.circle(frame, (cap_x1 + int(13 * scale), (cap_y1 + cap_y2) // 2), max(3, int(4 * scale)), TEAL, -1, cv2.LINE_AA)
        _draw_text(frame, cap_label, (cap_x1 + int(23 * scale), _centered_baseline((cap_y1 + cap_y2) * 0.5, cap_label, cap_scale, 1)), cap_scale, TEXT_PRIMARY, 1)

    fb_scale = 0.52 * scale
    left_edge = pad + cap_zone_w
    right_edge = (hx_start - int(20 * scale)) if show_hints else (w - pad)
    avail_w = max(int(240 * scale), right_edge - left_edge)
    display_fb = _fit_text(feedback_text, avail_w - int(38 * scale), fb_scale, 2)
    fw, _ = _text_size(display_fb, fb_scale, 2)
    bw = min(avail_w, max(int(round(300 * scale)), fw + int(48 * scale)))
    bx1 = left_edge + max(0, (avail_w - bw) // 2)
    bx2 = bx1 + bw

    if not pose_detected:
        fb_accent = RED
    elif not is_confident or "leaning" in feedback_text.lower():
        fb_accent = AMBER
    elif "good" in feedback_text.lower():
        fb_accent = GREEN
    else:
        fb_accent = TEAL

    _draw_glass_card(frame, bx1, by1, bx2, by2, radius=int(13 * scale), alpha=0.90, border_color=BORDER_LIGHT)
    _rounded_rect(frame, (bx1 + 6, by1 + 8), (bx1 + 11, by2 - 8), 2, fb_accent, -1)
    _draw_text(frame, display_fb, (bx1 + 16 + max(0, (bw - 24 - fw) // 2), _centered_baseline((by1 + by2) * 0.5, display_fb, fb_scale, 2)), fb_scale, TEXT_PRIMARY, 2)

    if show_hints:
        hx = hx_start
        hy = by1 + (banner_h - int(21 * scale)) // 2
        for k, d in hints:
            hx = _draw_keycap(frame, hx, hy, k, d, scale)

    return frame
