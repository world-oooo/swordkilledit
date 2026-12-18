"""Pixel-art asset pipeline for AI-generated sheets.

1. key out the flat chroma background (flood fill from the border only)
2. detect the fake-pixel grid (period + phase) from colour edges
3. resample every grid cell to one true pixel (dominant colour)
4. cut the sheet into sprites (connected components, grouped)

Used as a library by build_assets.py, or on its own:
  uv run --with pillow --with numpy python scripts/pixelart.py probe <png>
"""
from __future__ import annotations

import sys
from collections import deque

import numpy as np
from PIL import Image

KEYS = {
    "magenta": (255, 0, 255),
    "green": (0, 255, 0),
    "blue": (0, 0, 255),
}


def load_rgb(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.int16)


def key_mask(rgb: np.ndarray, key: str = "magenta", tol: int = 110) -> np.ndarray:
    """True where the pixel is background. Only pixels connected to the border
    count, so key-coloured details inside a sprite survive."""
    kr, kg, kb = KEYS[key]
    d = np.abs(rgb[..., 0] - kr) + np.abs(rgb[..., 1] - kg) + np.abs(rgb[..., 2] - kb)
    near = d < tol
    if key == "magenta":
        # also eat the pink anti-aliased fringe: strong r+b, weak g
        near |= (rgb[..., 0] > 170) & (rgb[..., 2] > 150) & (rgb[..., 1] < 110) & (np.abs(rgb[..., 0] - rgb[..., 2]) < 90)
    h, w = near.shape
    bg = np.zeros_like(near)
    q: deque = deque()
    for x in range(w):
        for y in (0, h - 1):
            if near[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if near[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and near[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    # enclosed pockets of pure key colour (gaps between limbs etc.) are background too
    tight = d < 70
    if key == "magenta":
        tight |= (rgb[..., 0] > 215) & (rgb[..., 2] > 215) & (rgb[..., 1] < 70)
    bg |= tight
    return bg


def _edge_profile(rgb: np.ndarray, fg: np.ndarray, axis: int) -> np.ndarray:
    if axis == 1:  # vertical edges -> profile over x
        diff = np.abs(np.diff(rgb, axis=1)).sum(axis=2)
        m = fg[:, 1:] & fg[:, :-1]
        prof = (diff * m).sum(axis=0).astype(np.float64)
    else:
        diff = np.abs(np.diff(rgb, axis=0)).sum(axis=2)
        m = fg[1:, :] & fg[:-1, :]
        prof = (diff * m).sum(axis=1).astype(np.float64)
    return prof


def detect_grid(rgb: np.ndarray, fg: np.ndarray, lo: float = 2.5, hi: float = 16.0):
    """Return (period, phase_x, phase_y). Period is shared on both axes."""
    best = None
    px = _edge_profile(rgb, fg, 1)
    py = _edge_profile(rgb, fg, 0)
    for p in np.arange(lo, hi, 0.01):
        sx, cx = _phase_score(px, p)
        sy, cy = _phase_score(py, p)
        score = sx + sy
        if best is None or score > best[0]:
            best = (score, p, cx, cy)
    # prefer the smallest period whose score is close to the best (avoid 2x multiples)
    _, p, cx, cy = best
    return float(p), cx, cy


def _phase_score(prof: np.ndarray, p: float):
    n = len(prof)
    idx = np.arange(n) + 0.5  # edge between i and i+1 sits at i+0.5... +0.5 again for pixel centre
    ang = 2 * np.pi * idx / p
    c = (prof * np.cos(ang)).sum()
    s = (prof * np.sin(ang)).sum()
    mag = np.hypot(c, s) / (prof.sum() + 1e-9)
    phase = (np.arctan2(s, c) / (2 * np.pi) * p) % p  # where edges sit
    return mag, phase


def resample(rgb: np.ndarray, fg: np.ndarray, p: float, ox: float, oy: float):
    """Each cell -> one pixel. Colour = median of the cell core; alpha = majority."""
    h, w = fg.shape
    # cell boundaries sit at ox + k*p (edges); cell k spans [ox+(k-1)p, ox+kp)
    start_x = ox - p * np.ceil(ox / p)
    start_y = oy - p * np.ceil(oy / p)
    nx = int(np.ceil((w - start_x) / p))
    ny = int(np.ceil((h - start_y) / p))
    out = np.zeros((ny, nx, 4), np.uint8)
    for j in range(ny):
        y0 = start_y + j * p
        ya, yb = int(round(y0 + p * 0.25)), int(round(y0 + p * 0.75))
        ya, yb = max(0, ya), min(h, max(yb, ya + 1))
        if ya >= h:
            continue
        for i in range(nx):
            x0 = start_x + i * p
            xa, xb = int(round(x0 + p * 0.25)), int(round(x0 + p * 0.75))
            xa, xb = max(0, xa), min(w, max(xb, xa + 1))
            if xa >= w:
                continue
            cell_fg = fg[ya:yb, xa:xb]
            if cell_fg.mean() < 0.5:
                continue
            cols = rgb[ya:yb, xa:xb][cell_fg]
            out[j, i, :3] = np.median(cols, axis=0).astype(np.uint8)
            out[j, i, 3] = 255
    return out


def components(alpha: np.ndarray, gap: int = 2, min_px: int = 12):
    """Connected opaque regions; regions closer than `gap` px are merged."""
    h, w = alpha.shape
    occ = alpha > 0
    # dilate for grouping
    dil = occ.copy()
    for _ in range(gap):
        d2 = dil.copy()
        d2[1:, :] |= dil[:-1, :]
        d2[:-1, :] |= dil[1:, :]
        d2[:, 1:] |= dil[:, :-1]
        d2[:, :-1] |= dil[:, 1:]
        dil = d2
    lab = np.zeros((h, w), np.int32)
    n = 0
    boxes = []
    for y in range(h):
        for x in range(w):
            if dil[y, x] and lab[y, x] == 0:
                n += 1
                lab[y, x] = n
                q = deque([(y, x)])
                x0 = x1 = x
                y0 = y1 = y
                cnt = 0
                while q:
                    cy, cx = q.popleft()
                    if occ[cy, cx]:
                        cnt += 1
                        x0, x1, y0, y1 = min(x0, cx), max(x1, cx), min(y0, cy), max(y1, cy)
                    for ny_, nx_ in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny_ < h and 0 <= nx_ < w and dil[ny_, nx_] and lab[ny_, nx_] == 0:
                            lab[ny_, nx_] = n
                            q.append((ny_, nx_))
                if cnt >= min_px:
                    boxes.append((x0, y0, x1 + 1, y1 + 1, cnt))
    return boxes


def sort_rows(boxes, tol_frac: float = 0.5):
    """Order boxes row by row (top to bottom, left to right)."""
    boxes = sorted(boxes, key=lambda b: (b[1] + b[3]) / 2)
    rows = []
    for b in boxes:
        cy = (b[1] + b[3]) / 2
        hgt = b[3] - b[1]
        for r in rows:
            rcy = np.mean([(o[1] + o[3]) / 2 for o in r])
            rh = np.mean([o[3] - o[1] for o in r])
            if abs(cy - rcy) < max(hgt, rh) * tol_frac:
                r.append(b)
                break
        else:
            rows.append([b])
    rows.sort(key=lambda r: np.mean([(o[1] + o[3]) / 2 for o in r]))
    return [sorted(r, key=lambda b: b[0]) for r in rows]


def process_sheet(path: str, key: str = "magenta", period: float | None = None):
    rgb = load_rgb(path)
    bg = key_mask(rgb, key)
    fg = ~bg
    if period is None:
        p, ox, oy = detect_grid(rgb, fg)
    else:
        _, ox, _ = _phase_score(_edge_profile(rgb, fg, 1), period)
        _, oy, _ = _phase_score(_edge_profile(rgb, fg, 0), period)
        p = period
    small = resample(rgb, fg, p, ox, oy)
    return small, p


if __name__ == "__main__":
    cmd, path = sys.argv[1], sys.argv[2]
    key = sys.argv[3] if len(sys.argv) > 3 else "magenta"
    if cmd == "probe":
        small, p = process_sheet(path, key)
        boxes = components(small[..., 3])
        rows = sort_rows(boxes)
        print(f"period={p:.3f} native={small.shape[1]}x{small.shape[0]} sprites={len(boxes)}")
        for i, r in enumerate(rows):
            print(f" row{i}: " + " ".join(f"{b[2]-b[0]}x{b[3]-b[1]}" for b in r))
        out = path.rsplit(".", 1)[0] + "_native.png"
        Image.fromarray(small, "RGBA").save(out)
        big = Image.fromarray(small, "RGBA").resize((small.shape[1] * 4, small.shape[0] * 4), Image.NEAREST)
        big.save(path.rsplit(".", 1)[0] + "_native_x4.png")
        print("wrote", out)
