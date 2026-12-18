"""Turn the AI sheets in art/src into game-ready pixel art.

  uv run --with pillow --with numpy --with scipy python scripts/build_assets.py

For every sheet in MANIFEST:
  key out magenta -> split into grid cells -> quantise the sheet palette ->
  mode-downscale each sprite to its true pixel size -> clean the fringe ->
  pack everything into atlas pages + atlas.json (frame rects and anchors).
Illustrations (key art, story stills) are downscaled to native size as single PNGs.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
import pixelart as pa  # noqa: E402

WEB = Path(__file__).resolve().parent.parent
SRC = WEB / "art" / "src"
OUT = WEB / "public" / "assets"
PREVIEW = WEB / "art" / "preview"


def seq(prefix, n):
    return [f"{prefix}{i}" for i in range(n)]


# grid: (rows, cols); names: row-major list (None = skip); ref: (name, 'h'|'w', target px)
MANIFEST = {
    "hero_body": dict(grid=(3, 4), names=seq("hero.walk", 4) + ["hero.idle0", "hero.idle1", "hero.dash", "hero.hurt", "hero.kneel", "hero.raise", "hero.front", "hero.back"], ref=("hero.idle0", "h", 64)),
    "swords": dict(grid=(2, 3), names=seq("sword", 6), ref=("sword0", "w", 34), anchor="grip"),
    "mobs_forest": dict(grid=(2, 5), names=seq("goblin.walk", 4) + ["goblin.atk"] + seq("wolf.walk", 4) + ["wolf.atk"], ref=("goblin.walk0", "h", 36)),
    "mobs_ruins": dict(grid=(2, 5), names=seq("hollow.walk", 4) + ["hollow.atk"] + seq("archer.walk", 4) + ["archer.atk"], ref=("hollow.walk0", "h", 56)),
    "mobs_swamp": dict(grid=(2, 5), names=seq("slime.walk", 4) + ["slime.dead"] + seq("wraith.walk", 4) + ["wraith.atk"], ref=("wraith.walk0", "h", 54)),
    "mobs_volcano": dict(grid=(2, 5), names=seq("imp.walk", 4) + ["imp.atk"] + seq("gargoyle.walk", 4) + ["gargoyle.atk"], ref=("gargoyle.walk0", "h", 58)),
    "mobs_castle": dict(grid=(2, 5), names=seq("knight.walk", 4) + ["knight.atk"] + seq("fiend.walk", 4) + ["fiend.atk"], ref=("knight.walk0", "h", 70)),
    "boss_grok": dict(grid=(2, 3), names=["grok.idle0", "grok.idle1", "grok.windup", "grok.spin", "grok.slam", "grok.rage"], ref=("grok.idle0", "h", 120)),
    "boss_raven": dict(grid=(2, 3), names=["raven.idle0", "raven.idle1", "raven.windup", "raven.thrust", "raven.fog", "raven.down"], ref=("raven.idle0", "h", 92)),
    "boss_niren": dict(grid=(2, 3), names=["niren.idle0", "niren.idle1", "niren.cast", "niren.curse", "niren.clone", "niren.down"], ref=("niren.idle0", "h", 88)),
    "boss_caldera": dict(grid=(3, 2), names=["caldera.idle0", "caldera.idle1", "caldera.breath", "caldera.fly", "caldera.land", "caldera.down"], ref=("caldera.idle0", "w", 190)),
    "boss_baldak": dict(grid=(2, 3), names=["baldak.idle0", "baldak.idle1", "baldak.windup", "baldak.cast", "baldak.true", "baldak.spirit"], ref=("baldak.idle0", "h", 100)),
    "npcs": dict(grid=(3, 4), names=["hamel.idle0", "hamel.idle1", "hamel.up", "hamel.down", "pipi.idle0", "pipi.idle1", "pipi.wave", "pipi.count", "eiren.idle0", "eiren.idle1", "eiren.point", "eiren.worry"], ref=("hamel.idle0", "h", 62)),
    "props_forest": dict(grid=(3, 4), names=["forest.tree", "forest.deadtree", "forest.boulder", "forest.log", "forest.thorns", "forest.bush", "forest.mushroom", "forest.shrine", "forest.crate", "forest.barrel", "forest.spikes", "forest.torch"], ref=("forest.crate", "w", 24)),
    "props_ruins": dict(grid=(3, 4), names=["ruins.pillar", "ruins.rubble", "ruins.barrel", "ruins.crate", "ruins.cart", "ruins.lamp", "ruins.statue", "ruins.well", "ruins.sandbags", "ruins.candles", "ruins.fountain", "ruins.rack"], ref=("ruins.crate", "w", 24)),
    "props_swamp": dict(grid=(3, 4), names=["swamp.tree", "swamp.stump", "swamp.mushroom", "swamp.cauldron", "swamp.bones", "swamp.idol", "swamp.boat", "swamp.lantern", "swamp.reeds", "swamp.barrel", "swamp.crate", "swamp.fungi"], ref=("swamp.crate", "w", 24)),
    "props_volcano": dict(grid=(3, 4), names=["volcano.crystal", "volcano.column", "volcano.skull", "volcano.ribs", "volcano.brazier", "volcano.boulder", "volcano.sword", "volcano.gold", "volcano.vent", "volcano.crate", "volcano.barrel", "volcano.egg"], ref=("volcano.crate", "w", 24)),
    "props_castle": dict(grid=(3, 4), names=["castle.pillar", "castle.brazier", "castle.candelabra", "castle.armor", "castle.cage", "castle.coffin", "castle.banner", "castle.gargoyle", "castle.books", "castle.skulls", "castle.crate", "castle.chandelier"], ref=("castle.crate", "w", 24)),
    "props_village": dict(grid=(3, 4), names=seq("village.fire", 4) + ["village.forge", "village.wagon", "village.board", "village.well", "village.lamp", "village.barrels", "village.bench", "village.shrine"], ref=("village.fire0", "w", 40)),
    "items_equipment": dict(grid=(4, 6), names=[f"eq.{s}{r}" for r in range(4) for s in ("boots", "armor", "helmet", "gloves", "cape", "ring")], fit=24),
    "pickups": dict(grid=(4, 4), names=["pk.ember", "pk.gem", "pk.potion", "pk.mana", "pk.chest", "pk.chestopen", "pk.goldchest", "pk.goldchestopen", "pk.pedestal", "pk.altar", "pk.gate", "pk.gateopen", "pk.portal", "pk.grave", "pk.tnt", "pk.heart"], ref=("pk.chest", "w", 30)),
    "logo": dict(grid=(1, 1), names=["logo"], ref=("logo", "w", 300)),
    "portraits": dict(grid=(3, 4), names=["pt.serin", "pt.eiren", "pt.hamel", "pt.pipi", "pt.grok", "pt.raven", "pt.niren", "pt.caldera", "pt.baldak", "pt.baldak_spirit", "pt.raven2", "pt.serin2"], fit=92),
    "fx": dict(grid=(4, 5), names=seq("fx.spark", 5) + seq("fx.boom", 5) + seq("fx.dust", 5) + seq("fx.summon", 5), ref=("fx.boom2", "w", 60), anchor="center"),
}

# Per-sprite size overrides (axis, px). Sheets draw every prop at the same cell
# size, so world scale is set here: trees tower over the hero, crates don't.
H = lambda px: ("h", px)  # noqa: E731
W_ = lambda px: ("w", px)  # noqa: E731
SIZES = {
    "forest.tree": H(98), "forest.deadtree": H(86), "forest.boulder": H(34), "forest.log": W_(44), "forest.thorns": H(30),
    "forest.bush": H(30), "forest.mushroom": H(36), "forest.shrine": H(58), "forest.barrel": H(28), "forest.spikes": W_(30), "forest.torch": H(46),
    "ruins.pillar": H(84), "ruins.rubble": H(32), "ruins.cart": W_(52), "ruins.statue": H(80), "ruins.well": H(50), "ruins.sandbags": W_(44),
    "ruins.fountain": H(58), "ruins.rack": H(46), "ruins.barrel": H(28), "ruins.lamp": H(54), "ruins.candles": H(30),
    "swamp.tree": H(94), "swamp.stump": H(32), "swamp.mushroom": H(42), "swamp.cauldron": H(36), "swamp.bones": W_(36), "swamp.idol": H(66),
    "swamp.boat": W_(56), "swamp.reeds": H(42), "swamp.lantern": H(48), "swamp.fungi": H(32), "swamp.barrel": H(28),
    "volcano.crystal": H(54), "volcano.column": H(84), "volcano.skull": H(42), "volcano.ribs": H(56), "volcano.boulder": H(38),
    "volcano.sword": H(48), "volcano.gold": W_(40), "volcano.vent": W_(36), "volcano.egg": H(38), "volcano.brazier": H(46), "volcano.barrel": H(28),
    "castle.pillar": H(92), "castle.candelabra": H(54), "castle.armor": H(66), "castle.cage": H(62), "castle.coffin": W_(48), "castle.banner": H(78),
    "castle.gargoyle": H(60), "castle.books": H(36), "castle.skulls": H(30), "castle.chandelier": W_(46), "castle.brazier": H(46),
    "village.forge": H(98), "village.wagon": W_(80), "village.board": H(64), "village.well": H(66), "village.lamp": H(74),
    "village.barrels": H(46), "village.bench": W_(52), "village.shrine": H(72),
    "pk.gate": W_(98), "pk.gateopen": W_(98), "pk.portal": H(70), "pk.altar": H(50), "pk.grave": H(34), "pk.goldchest": W_(36),
    "pk.goldchestopen": W_(36), "pk.heart": W_(16), "pk.potion": H(18), "pk.mana": H(18), "pk.ember": H(12), "pk.gem": H(15), "pk.tnt": H(30),
}

TILES = ["forest", "ruins", "swamp", "volcano", "castle", "village"]
ILLUS = {"keyart": 400, "story_1": 400, "story_2": 400, "story_3": 400, "story_end": 400}


def quantise(rgb: np.ndarray, fg: np.ndarray, colors: int = 72):
    img = rgb.astype(np.uint8).copy()
    img[~fg] = (255, 0, 255)
    q = Image.fromarray(img, "RGB").quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    idx = np.asarray(q)
    pal = np.asarray(q.getpalette()[: colors * 3], np.uint8).reshape(-1, 3)
    return idx, pal


def mode_downscale(idx, fg, pal, x0, y0, w, h, tw, th, core=0.8):
    out = np.zeros((th, tw, 4), np.uint8)
    fx = w / tw
    fy = h / th
    m = (1 - core) / 2
    npal = len(pal)
    for j in range(th):
        ya = int(y0 + (j + m) * fy)
        yb = max(ya + 1, int(round(y0 + (j + 1 - m) * fy)))
        for i in range(tw):
            xa = int(x0 + (i + m) * fx)
            xb = max(xa + 1, int(round(x0 + (i + 1 - m) * fx)))
            f = fg[ya:yb, xa:xb]
            if f.size == 0 or f.mean() < 0.5:
                continue
            v = idx[ya:yb, xa:xb][f]
            c = np.bincount(v, minlength=npal).argmax()
            out[j, i, :3] = pal[c]
            out[j, i, 3] = 255
    return out


def clean(sp: np.ndarray):
    a = sp[..., 3] > 0
    r, g, b = sp[..., 0].astype(int), sp[..., 1].astype(int), sp[..., 2].astype(int)
    pinkish = (r > 150) & (b > 140) & (g < 110) & (np.abs(r - b) < 90)
    edge = a & ~ndimage.binary_erosion(a, structure=np.ones((3, 3)))
    kill = pinkish & edge
    sp[kill, 3] = 0
    a = sp[..., 3] > 0
    # remove isolated single pixels
    nb = ndimage.convolve(a.astype(int), np.ones((3, 3), int), mode="constant") - a
    sp[a & (nb == 0), 3] = 0
    return sp


def cells_for(fg: np.ndarray, rows: int, cols: int):
    """Union of foreground components per grid cell (assigned by centre)."""
    h, w = fg.shape
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    objs = ndimage.find_objects(lab)
    cells: dict[tuple[int, int], list] = {}
    for k, sl in enumerate(objs, start=1):
        if sl is None:
            continue
        sub = (lab[sl] == k) & fg[sl]
        cnt = int(sub.sum())
        if cnt < 30:
            continue
        ys, xs = np.nonzero(sub)
        cy = sl[0].start + ys.mean()
        cx = sl[1].start + xs.mean()
        cell = (min(rows - 1, int(cy / (h / rows))), min(cols - 1, int(cx / (w / cols))))
        cells.setdefault(cell, []).append((k, sl, cnt))
    out = {}
    for cell, items in cells.items():
        y0 = min(s[0].start for _, s, _ in items)
        y1 = max(s[0].stop for _, s, _ in items)
        x0 = min(s[1].start for _, s, _ in items)
        x1 = max(s[1].stop for _, s, _ in items)
        mask = np.zeros((y1 - y0, x1 - x0), bool)
        for k, s, _ in items:
            region = (lab[s] == k) & fg[s]
            mask[s[0].start - y0 : s[0].stop - y0, s[1].start - x0 : s[1].stop - x0] |= region
        out[cell] = (x0, y0, x1 - x0, y1 - y0, mask)
    return out


def anchor_for(sp: np.ndarray, mode: str = "feet"):
    a = sp[..., 3] > 0
    ys, xs = np.nonzero(a)
    if len(ys) == 0:
        return sp.shape[1] / 2, sp.shape[0]
    bottom = ys.max() + 1
    if mode == "grip":
        # swords: grip at the left end, vertical centre of the blade
        return float(xs.min() + 2), float((ys.min() + ys.max() + 1) / 2)
    if mode == "center":
        return float(xs.mean()), float(ys.mean())
    low = ys >= ys.min() + (bottom - ys.min()) * 0.6
    return float(np.median(xs[low])), float(bottom)


def process_sprites(name: str, spec: dict, sprites: dict):
    rgb = pa.load_rgb(str(SRC / f"{name}.png"))
    fg = ~pa.key_mask(rgb, "magenta")
    rows, cols = spec["grid"]
    cells = cells_for(fg, rows, cols)
    names = spec["names"]
    idx, pal = quantise(rgb, fg)
    found = {}
    for k, nm in enumerate(names):
        if nm is None:
            continue
        cell = (k // cols, k % cols)
        if cell not in cells:
            print(f"  ! {name}: missing cell {cell} for {nm}")
            continue
        found[nm] = cells[cell]
    if "fit" in spec:
        target = spec["fit"]
        for nm, (x0, y0, w, h, mask) in found.items():
            f = max(w, h) / target
            sp = render(idx, fg, pal, x0, y0, w, h, mask, f)
            sprites[nm] = (sp, anchor_for(sp, "center"))
        return
    ref_name, axis, px = spec["ref"]
    rx0, ry0, rw, rh, _ = found[ref_name]
    f = (rh if axis == "h" else rw) / px
    for nm, (x0, y0, w, h, mask) in found.items():
        fi = f
        if nm in SIZES:
            ax_, px_ = SIZES[nm]
            fi = (h if ax_ == "h" else w) / px_
        sp = render(idx, fg, pal, x0, y0, w, h, mask, fi)
        sprites[nm] = (sp, anchor_for(sp, spec.get("anchor", "feet")))
    print(f"  {name}: f={f:.2f} sprites={len(found)}/{len([n for n in names if n])}")


def render(idx, fg, pal, x0, y0, w, h, mask, f):
    tw = max(1, int(round(w / f)))
    th = max(1, int(round(h / f)))
    local_fg = np.zeros_like(fg)
    local_fg[y0 : y0 + h, x0 : x0 + w] = mask
    sp = mode_downscale(idx, local_fg, pal, x0, y0, w, h, tw, th)
    return clean(sp)


def inset(cell, frac=0.045):
    x0, y0, w, h, mask = cell
    dx, dy = int(w * frac) + 1, int(h * frac) + 1
    return x0 + dx, y0 + dy, w - 2 * dx, h - 2 * dy, mask


def fill_holes(sp: np.ndarray, border: int = 4):
    """Give every transparent pixel the colour of its nearest opaque neighbour.
    Key-colour fringe near the tile border is treated as a hole too."""
    r, g, b = sp[..., 0].astype(int), sp[..., 1].astype(int), sp[..., 2].astype(int)
    pinkish = (r - g > 40) & (b - g > 40) & (np.abs(r - b) < 100)
    rim = np.ones(sp.shape[:2], bool)
    rim[border:-border, border:-border] = False
    sp[pinkish & rim, 3] = 0
    a = sp[..., 3] > 0
    if a.all() or not a.any():
        sp[..., 3] = 255
        return sp
    _, (iy, ix) = ndimage.distance_transform_edt(~a, return_indices=True)
    sp = sp[iy, ix]
    sp[..., 3] = 255
    return sp


def process_tiles(region: str, sprites: dict):
    path = SRC / f"tiles_{region}.png"
    if not path.exists():
        print(f"  (no tiles_{region})")
        return
    rgb = pa.load_rgb(str(path))
    fg = ~pa.key_mask(rgb, "magenta")
    cells = cells_for(fg, 3, 6)
    idx, pal = quantise(rgb, fg, 96)
    floor_f = []
    for c in range(6):
        if (0, c) in cells:
            x0, y0, w, h, mask = inset(cells[(0, c)])
            sp = fill_holes(mode_downscale(idx, fg, pal, x0, y0, w, h, 32, 32))
            sprites[f"{region}.floor{c}"] = (sp, (0, 0))
            floor_f.append((w + h) / 64)
    for c in range(6):
        if (1, c) not in cells:
            continue
        x0, y0, w, h, mask = inset(cells[(1, c)])
        th = 64 if c < 3 else 32
        sp = fill_holes(mode_downscale(idx, fg, pal, x0, y0, w, h, 32, th))
        sprites[f"{region}.{'wall' if c < 3 else 'top'}{c % 3}"] = (sp, (0, 0))
    f = float(np.median(floor_f)) if floor_f else 4.0
    for c in range(6):
        if (2, c) not in cells:
            continue
        x0, y0, w, h, mask = cells[(2, c)]
        local = np.zeros_like(fg)
        local[y0 : y0 + h, x0 : x0 + w] = mask
        tw, th = max(1, round(w / f)), max(1, round(h / f))
        sp = clean(mode_downscale(idx, local, pal, x0, y0, w, h, tw, th))
        sprites[f"{region}.decal{c}"] = (sp, anchor_for(sp, "center"))
    print(f"  tiles_{region}: floor f={f:.2f}")


def pack(sprites: dict, page: int = 2048, pad: int = 2):
    items = sorted(sprites.items(), key=lambda kv: -kv[1][0].shape[0])
    pages = [np.zeros((page, page, 4), np.uint8)]
    frames = {}
    x = y = shelf = 0
    p = 0
    for nm, (sp, (ax, ay)) in items:
        h, w = sp.shape[:2]
        if x + w + pad > page:
            x = 0
            y += shelf + pad
            shelf = 0
        if y + h + pad > page:
            pages.append(np.zeros((page, page, 4), np.uint8))
            p += 1
            x = y = shelf = 0
        pages[p][y : y + h, x : x + w] = sp
        frames[nm] = [p, x, y, w, h, round(ax, 1), round(ay, 1)]
        x += w + pad
        shelf = max(shelf, h)
    used = []
    for i, pg in enumerate(pages):
        rows_used = np.nonzero(pg[..., 3].any(axis=1))[0]
        hh = int(rows_used.max() + 1) if len(rows_used) else 1
        hh = (hh + 15) // 16 * 16
        Image.fromarray(pg[:hh], "RGBA").save(OUT / f"atlas{i}.png", optimize=True)
        used.append([page, hh])
    return frames, used


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[1:])
    sprites: dict = {}
    for name, spec in MANIFEST.items():
        if not (SRC / f"{name}.png").exists():
            print(f"  (missing {name})")
            continue
        process_sprites(name, spec, sprites)
    for region in TILES:
        process_tiles(region, sprites)
    frames, pages = pack(sprites)
    (OUT / "atlas.json").write_text(json.dumps({"pages": pages, "frames": frames}, separators=(",", ":")))
    print(f"atlas: {len(frames)} frames on {len(pages)} page(s)")
    for name, width in ILLUS.items():
        p = SRC / f"{name}.png"
        if not p.exists():
            continue
        rgb = pa.load_rgb(str(p))
        f = rgb.shape[1] / width
        th = int(round(rgb.shape[0] / f))
        idx, pal = quantise(rgb, np.ones(rgb.shape[:2], bool), 128)
        sp = mode_downscale(idx, np.ones(rgb.shape[:2], bool), pal, 0, 0, rgb.shape[1], rgb.shape[0], width, th, core=0.6)
        sp[..., 3] = 255
        Image.fromarray(sp, "RGBA").convert("RGB").save(OUT / f"{name}.png", optimize=True)
        print(f"  {name}: {width}x{th}")
    # previews: every frame at x3 on a grey board
    if not only:
        prev = []
        for nm, (sp, _) in sprites.items():
            prev.append((nm, sp))
        W = 1800
        board = Image.new("RGBA", (W, 4000), (52, 50, 58, 255))
        x = y = sh = 0
        for nm, sp in sorted(prev):
            im = Image.fromarray(sp, "RGBA")
            im = im.resize((im.width * 3, im.height * 3), Image.NEAREST)
            if x + im.width > W:
                x = 0
                y += sh + 6
                sh = 0
            board.alpha_composite(im, (x, y))
            x += im.width + 6
            sh = max(sh, im.height)
        board.crop((0, 0, W, min(4000, y + sh + 6))).save(PREVIEW / "all.png")


if __name__ == "__main__":
    main()
