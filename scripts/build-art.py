"""Paints the draughts board, pieces and laurel wreaths: a height map is drawn, then lit from the top left.
Everything is our own drawing. Usage: python scripts/build-art.py   -> public/play/*.webp (needs numpy, scipy, pillow)"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d

OUT = Path(__file__).resolve().parent.parent / "public" / "play"
rng = np.random.default_rng(7)
LIGHT = np.array([-0.45, -0.62, 0.64])
LIGHT = LIGHT / np.linalg.norm(LIGHT)


def light(height, strength):
    """Diffuse and glossy light on a height map."""
    gy, gx = np.gradient(height * strength)
    n = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    diffuse = np.clip(n @ LIGHT, 0, 1)
    half = LIGHT + np.array([0, 0, 1.0])
    half /= np.linalg.norm(half)
    return diffuse, np.clip(n @ half, 0, 1)


def dome(mask, radius):
    """Rounded relief from a flat shape."""
    d = np.clip(distance_transform_edt(mask) / radius, 0, 1)
    return np.sqrt(1 - (1 - d) ** 2)


def grain(h, w, across, seed_shift=0.0):
    """Wood: long soft fibres with slow waves."""
    y, x = np.mgrid[0:h, 0:w].astype(float)
    wave = gaussian_filter(rng.standard_normal((h, w)), (h / 5, 6))
    wave /= abs(wave).max() + 1e-9
    rings = np.sin((x / across + wave * 1.6 + seed_shift) * 6.283)
    fibre = gaussian_filter1d(rng.standard_normal((h, w)), 14, axis=0)
    fibre = gaussian_filter1d(fibre, 0.6, axis=1)
    fibre /= fibre.std()
    return rings * 0.5 + fibre * 0.32


def mix(a, b, t):
    return np.asarray(a, float) * (1 - t[..., None]) + np.asarray(b, float) * t[..., None]


def save(rgb, alpha, name, size=None, quality=86):
    a = np.dstack([np.clip(rgb, 0, 255), np.clip(alpha, 0, 1) * 255]) if alpha is not None else np.clip(rgb, 0, 255)
    im = Image.fromarray(a.astype(np.uint8))
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(OUT / name, "WEBP", quality=quality, method=6)
    print(name, im.size, (OUT / name).stat().st_size)


# ---------- the board ----------
def spiral(draw, cx, cy, r, start, turn, width, turns=1.55):
    """A volute that thins towards its eye, with a bud inside."""
    for i in range(140):
        t = i / 139
        a = start + turn * t * turns * 2 * np.pi
        rr = r * (1 - t) ** 0.8
        x, y, s = cx + np.cos(a) * rr, cy + np.sin(a) * rr, width * (1 - 0.55 * t)
        draw.ellipse([x - s, y - s, x + s, y + s], fill=255)
    draw.ellipse([cx - width * 1.5, cy - width * 1.5, cx + width * 1.5, cy + width * 1.5], fill=255)


def leaf(draw, x, y, angle, length, width):
    pts = []
    for s in (1, -1):
        for i in range(17):
            t = i / 16 if s == 1 else 1 - i / 16
            w = s * width * np.sin(np.pi * t ** 0.75)
            pts.append((x + np.cos(angle) * length * t - np.sin(angle) * w, y + np.sin(angle) * length * t + np.cos(angle) * w))
    draw.polygon(pts, fill=255)


def carving(length, width):
    """One side of the frame: a wavy stem with volutes and leaves, mirrored around its middle."""
    im = Image.new("L", (length, width), 0)
    d = ImageDraw.Draw(im)
    half, mid, n = length / 2, width / 2, 5
    step = half / n
    amp = width * 0.2
    for side in (-1, 1):
        for i in range(700):
            u = i / 699 * half
            x, y = half + side * u, mid + np.sin(u / step * np.pi) * amp
            s = width * 0.045
            d.ellipse([x - s, y - s, x + s, y + s], fill=255)
        for i in range(n):
            up = 1 if i % 2 else -1
            cx, cy = half + side * (i + 0.5) * step, mid + up * width * 0.1
            spiral(d, cx, cy, width * 0.27, (np.pi / 2) * up, side * up, width * 0.056)
            for k, (da, dl) in enumerate([(-0.55, 0.3), (0.0, 0.36), (0.55, 0.3)]):
                leaf(d, half + side * (i + 0.98) * step, mid - up * width * (0.05 + 0.05 * k), (0 if side > 0 else np.pi) + da * side + up * 0.9 * side, width * dl * 1.12, width * 0.092)
            leaf(d, cx - step * 0.42, cy + up * width * 0.2, up * 1.1, width * 0.26, width * 0.075)
            leaf(d, cx + step * 0.42, cy + up * width * 0.2, np.pi - up * 1.1, width * 0.26, width * 0.075)
    leaf(d, half, mid + width * 0.36, -np.pi / 2, width * 0.72, width * 0.13)
    return np.asarray(im) > 127


def rosette(size):
    im = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(im)
    c = size / 2
    for i in range(8):
        a = i * np.pi / 4
        leaf(d, c + np.cos(a) * size * 0.07, c + np.sin(a) * size * 0.07, a, size * (0.38 if i % 2 else 0.33), size * 0.1)
    d.ellipse([c - size * 0.065, c - size * 0.065, c + size * 0.065, c + size * 0.065], fill=255)
    return np.asarray(im) > 127


def board():
    N, F = 1760, 158  # whole picture, frame width (9 % on each side)
    cell = (N - 2 * F) / 8
    y, x = np.mgrid[0:N, 0:N].astype(float)
    edge = np.minimum(np.minimum(x, N - 1 - x), np.minimum(y, N - 1 - y))
    # frame relief: outer bead, carved field, inner bead
    a, b = 30, F - 34
    shape = np.zeros((N, N), bool)
    strip = carving(N - 2 * F, b - a)
    shape[a:b, F:N - F] = strip
    shape[N - b:N - a, F:N - F] = strip[::-1]
    shape[F:N - F, a:b] = strip.T
    shape[F:N - F, N - b:N - a] = strip[::-1].T
    r = rosette(b - a)
    for yy in (a, N - b):
        for xx in (a, N - b):
            shape[yy:yy + b - a, xx:xx + b - a] = r
    h = dome(shape, 9) * 11
    ground = (edge > a) & (edge < b)
    hollow = gaussian_filter((ground & ~shape).astype(float), 1.6)
    h += np.where(edge < a - 4, np.sqrt(np.clip(1 - ((edge - (a - 4) / 2) / ((a - 4) / 2)) ** 2, 0, 1)) * 12, 0)
    inner = (edge > b + 4) & (edge < F - 6)
    h += np.where(inner, np.sqrt(np.clip(1 - ((edge - (b + 4 + F - 6) / 2) / ((F - 10 - b) / 2)) ** 2, 0, 1)) * 10, 0)
    h = gaussian_filter(h, 1.3)
    diffuse, gloss = light(h, 0.62)
    g = grain(N, N, 90)
    tone = np.clip(0.5 + g * 0.16, 0, 1)
    wood = mix([128, 74, 28], [206, 132, 58], tone)
    depth = np.clip(gaussian_filter(h, 9) - h, 0, 9) / 9  # carved hollows collect shade
    frame = wood * (0.28 + 1.12 * diffuse[..., None]) * (1 - 0.5 * depth[..., None]) * (1 - 0.6 * hollow[..., None])
    frame += (gloss[..., None] ** 26) * np.array([255, 205, 120]) * 0.6
    out = frame
    # squares
    for r_ in range(8):
        for c in range(8):
            y0, y1 = round(F + r_ * cell), round(F + (r_ + 1) * cell)
            x0, x1 = round(F + c * cell), round(F + (c + 1) * cell)
            t = grain(y1 - y0, x1 - x0, rng.uniform(46, 90), rng.uniform())
            if (r_ + c) % 2:
                sq = mix([58, 36, 25], [92, 60, 42], np.clip(0.42 + t * 0.2 + rng.uniform(-0.1, 0.1), 0, 1))
            else:
                sq = mix([206, 150, 92], [238, 190, 134], np.clip(0.55 + t * 0.2 + rng.uniform(-0.14, 0.14), 0, 1))
            yy, xx = np.mgrid[0:y1 - y0, 0:x1 - x0]
            rim = np.minimum(np.minimum(yy, y1 - y0 - 1 - yy), np.minimum(xx, x1 - x0 - 1 - xx))
            sq = sq * (0.86 + 0.14 * np.clip(rim / 3, 0, 1))[..., None]
            out[y0:y1, x0:x1] = sq
    # the frame throws a shade on the field; a thin gold line between them
    inside = edge - F
    field = inside >= 0
    tl = np.minimum(x - F, y - F)
    out = np.where(field[..., None], out * (1 - 0.42 * np.exp(-np.clip(tl, 0, None) / 13))[..., None], out)
    line = (edge >= F - 7) & (edge < F - 1)
    out = np.where(line[..., None], np.array([226, 178, 92]) * (0.72 + 0.5 * diffuse[..., None]), out)
    glow = np.clip(1.08 - 0.28 * np.hypot(x / N - 0.42, y / N - 0.36), 0, 1.1)
    save(out * glow[..., None], None, "board.webp", (880, 880), 80)


# ---------- the pieces ----------
def piece(name, low, high, wall, king):
    S = 640
    y, x = np.mgrid[0:S, 0:S].astype(float)
    R, cx, cy, squash, thick = 268, S / 2, 268, 0.86, 74
    top_y = cy
    u, v = (x - cx) / R, (y - top_y) / (R * squash)
    r = np.hypot(u, v)
    rim = np.clip((1 - r) / 0.09, 0, 1)
    h = np.sqrt(1 - (1 - rim) ** 2) * 30
    for ring, width, depth in [(0.8, 0.028, 15), (0.66, 0.02, 9), (0.5, 0.026, 13), (0.33, 0.02, 9)]:
        if king and ring < 0.7:
            continue
        h -= depth * np.exp(-((r - ring) / width) ** 2)
    if king:
        crown = Image.new("L", (S, S), 0)
        d = ImageDraw.Draw(crown)
        k = lambda px, py: (cx + px * R, top_y + py * R * squash)
        d.polygon([k(-0.44, 0.2), k(-0.52, -0.3), k(-0.25, -0.04), k(0, -0.44), k(0.25, -0.04), k(0.52, -0.3), k(0.44, 0.2)], fill=255)
        d.polygon([k(-0.44, 0.27), k(0.44, 0.27), k(0.42, 0.4), k(-0.42, 0.4)], fill=255)
        for px, py in [(-0.52, -0.36), (0, -0.51), (0.52, -0.36)]:
            X, Y = k(px, py)
            d.ellipse([X - 19, Y - 17, X + 19, Y + 17], fill=255)
        gold = np.asarray(crown) > 127
        h += dome(gold, 14) * 17
    h = gaussian_filter(h, 1.6)
    diffuse, gloss = light(h, 0.34)
    n = gaussian_filter(rng.standard_normal((S, S)), (3, 26))
    n /= n.std()
    face = mix(low, high, np.clip(diffuse * 1.05 - 0.16 + n * 0.018, 0, 1))
    face += (gloss ** 40)[..., None] * 70 + (gloss ** 9)[..., None] * 12
    if king:
        metal = mix([118, 70, 12], [255, 214, 112], np.clip(diffuse * 1.35 - 0.32, 0, 1)) + (gloss ** 30)[..., None] * 95
        face = np.where(gold[..., None], metal, face)
    # side wall: the same outline moved down, with milled ridges
    wall_mask = (np.abs(u) <= 1) & (y > top_y) & (y < top_y + R * squash * np.sqrt(np.clip(1 - u ** 2, 0, 1)) + thick)
    turn = np.arcsin(np.clip(u, -1, 1))
    ridges = 0.86 + 0.14 * np.cos(turn * 74)
    lit = np.clip(0.92 - 0.55 * (u + 0.35) ** 2, 0.16, 1) * ridges
    drop = y - (top_y + R * squash * np.sqrt(np.clip(1 - u ** 2, 0, 1)))
    lit = lit * np.clip(1.08 - drop / thick * 0.5, 0, 1.1)
    rgb = np.asarray(wall, float) * lit[..., None]
    soft = lambda m: gaussian_filter(m.astype(float), 1.1)
    top = soft(r <= 1)
    rgb = rgb * (1 - top[..., None]) + face * top[..., None]
    body = np.maximum(top, soft(wall_mask))
    sx, sy = (x - cx - 14) / (R * 1.06), (y - (top_y + thick + 16)) / (R * squash * 1.04)
    shade = gaussian_filter((np.hypot(sx, sy) <= 1).astype(float), 13) * 0.62
    alpha = body + shade * (1 - body)
    rgb = np.where(alpha[..., None] > 0, rgb * (body / np.maximum(alpha, 1e-6))[..., None], 0)
    save(rgb, alpha, name, (176, 176), 88)


# ---------- laurel wreath ----------
def wreath(name, low, high):
    S = 720
    c = S / 2
    height = np.zeros((S, S))
    for ring, count, length, width, tilt in [(0.385, 15, 0.125, 0.034, 0.62), (0.405, 15, 0.12, 0.032, -0.35), (0.4, 15, 0.115, 0.03, 0.12)]:
        for side in (1, -1):
            for i in range(count):
                im = Image.new("L", (S, S), 0)
                a = np.pi / 2 - side * (0.16 + i / count * 2.72)
                x, y = c + np.cos(a) * S * ring, c + np.sin(a) * S * ring
                leaf(ImageDraw.Draw(im), x, y, a - side * (np.pi / 2 - tilt), S * length * (1 - 0.25 * i / count), S * width * (1 - 0.2 * i / count))
                height = np.maximum(height, dome(np.asarray(im) > 127, 13) * (14 + 4 * (i % 2)))
    im = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(im)
    for px, py, rr in [(0, 0.41, 0.045), (-0.055, 0.425, 0.028), (0.055, 0.425, 0.028)]:
        d.ellipse([c + S * (px - rr), c + S * (py - rr), c + S * (px + rr), c + S * (py + rr)], fill=255)
    height = np.maximum(height, dome(np.asarray(im) > 127, 20) * 24)
    alpha = gaussian_filter((height > 0).astype(float), 1.2)
    diffuse, gloss = light(gaussian_filter(height, 1.2), 0.5)
    rgb = mix(low, high, np.clip(diffuse * 1.3 - 0.26, 0, 1)) + (gloss ** 24)[..., None] * 80
    save(rgb, alpha, name, (240, 240), 86)


if __name__ == "__main__":
    board()
    piece("disc-w.webp", [120, 112, 96], [250, 246, 234], [186, 178, 160], False)
    piece("disc-b.webp", [4, 5, 7], [104, 109, 118], [58, 61, 68], False)
    piece("disc-wk.webp", [120, 112, 96], [250, 246, 234], [186, 178, 160], True)
    piece("disc-bk.webp", [4, 5, 7], [104, 109, 118], [58, 61, 68], True)
    wreath("wreath-gold.webp", [92, 54, 8], [255, 216, 120])
    wreath("wreath-silver.webp", [48, 54, 64], [226, 232, 240])
