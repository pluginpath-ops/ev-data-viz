#!/usr/bin/env python3
"""Cut a vehicle out of its background (macOS: uses Apple Vision). See docs/cutout-pipeline.md.

  cutout.py scan [DIR]          cut out every front / profile / rear / side / back image in DIR
                                (default LocalDev/curation/photos) that has no alpha channel; the original
                                moves to DIR/originals/, the cutout is written as <name>.png in its place
  cutout.py one IMAGE [-o OUT]  cut out one image to OUT (default <name>.cutout.png); nothing is moved

How it works:
  1. Apple Vision's foreground mask (the engine behind Preview's Remove Background).
  2. Alpha = that mask snapped to the image's own edges (guided filter), smoothed, re-thresholded and
     anti-aliased. Alpha never comes from a color key: keying fails exactly where body and backdrop
     look alike (dark tire on dark floor, pale roof rail on a pale wall).
  3. Edge colors only: in a thin edge zone the backdrop is un-mixed using colors read from
     just outside and just inside, so no pale outline survives on dark parts.
"""
import argparse
import fcntl
import json
import os
import re
import shutil
import sys
import tempfile

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None   # local files we saved ourselves; the originals can be 100 megapixels

HERE = os.path.dirname(os.path.abspath(__file__))
PHOTOS = os.path.normpath(os.path.join(HERE, "..", "..", "LocalDev", "curation", "photos"))
VIEW = re.compile(r"-(front|profile|rear|side|back)\.(png|jpe?g|webp|gif|avif)$", re.I)
CACHE = ".cutout-cache.json"   # files already known to have alpha: name -> [mtime_ns, size]


# ── Apple Vision ────────────────────────────────────────────────────────────────────────
def vision_mask(png_path):
    """Foreground mask as an 8-bit 'L' image the size of the input."""
    import Foundation, Quartz, Vision
    handler = Vision.VNImageRequestHandler.alloc().initWithURL_options_(
        Foundation.NSURL.fileURLWithPath_(png_path), Foundation.NSDictionary.dictionary())
    req = Vision.VNGenerateForegroundInstanceMaskRequest.alloc().init()
    ok, err = handler.performRequests_error_([req], None)
    if not ok or not req.results():
        raise RuntimeError(f"Vision found no foreground ({err})")
    obs = req.results()[0]
    buf, err = obs.generateScaledMaskForImageForInstances_fromRequestHandler_error_(obs.allInstances(), handler, None)
    if buf is None:
        raise RuntimeError(f"Vision mask failed ({err})")
    ci = Quartz.CIImage.imageWithCVPixelBuffer_(buf)
    cg = Quartz.CIContext.contextWithOptions_(None).createCGImage_fromRect_format_colorSpace_(
        ci, ci.extent(), Quartz.kCIFormatL8, Quartz.CGColorSpaceCreateDeviceGray())
    out = png_path + ".mask.png"
    dest = Quartz.CGImageDestinationCreateWithURL(Foundation.NSURL.fileURLWithPath_(out), "public.png", 1, None)
    Quartz.CGImageDestinationAddImage(dest, cg, None)
    Quartz.CGImageDestinationFinalize(dest)
    m = Image.open(out).convert("L"); m.load(); os.remove(out)
    return m


# ── Cutout ──────────────────────────────────────────────────────────────────────────────
def _box(x, r):
    c = np.cumsum(np.pad(x, ((r + 1, r), (r + 1, r)), mode="edge"), 0).cumsum(1)
    n = 2 * r + 1
    return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)


def _alpha(img, mask, up=4, smooth=2.4, center=0.55, width=0.10):
    """Smooth anti-aliased alpha from a coarse mask: guided filter, upsample, blur, steep threshold, box-downsample."""
    W, H = img.size
    r = max(3, round(max(W, H) / 250))
    G = np.asarray(img.convert("L"), dtype=np.float64) / 255.0
    P = np.asarray(mask, dtype=np.float64) / 255.0
    mG, mP = _box(G, r), _box(P, r)
    k = (_box(G * P, r) - mG * mP) / (_box(G * G, r) - mG * mG + 2e-3)           # He et al., guided filter
    P = np.clip(_box(k, r) * G + _box(mP - k * mG, r), 0, 1)
    big = Image.fromarray((P * 255).round().astype(np.uint8)).resize((W * up, H * up), Image.BICUBIC)
    m = np.asarray(big.filter(ImageFilter.GaussianBlur(smooth)), dtype=np.float32) / 255.0
    lo, hi = center - width / 2, center + width / 2
    t = np.clip((m - lo) / (hi - lo), 0, 1)
    t = t * t * (3 - 2 * t)
    small = Image.fromarray((t * 255).round().astype(np.uint8)).resize((W, H), Image.BOX)
    return np.asarray(small, dtype=np.float32) / 255.0


def _edge_colors(C, A):
    """Un-mix the backdrop from the colors in a thin zone around the edge; alpha is not touched."""
    H, W = A.shape
    N = max(2, round(max(W, H) / 700))
    hard = A > 0.5

    def morph(b, n, f):
        return np.asarray(Image.fromarray((b * 255).astype(np.uint8)).filter(f(2 * n + 1)), dtype=np.uint8) > 127

    def grow(known, iters):                      # fill outward ring by ring: local colors, no blur
        kn = known.astype(np.float32)
        acc = C * kn[..., None]
        for _ in range(iters):
            den = _box(kn, 1)
            new = (den > 0) & (kn == 0)
            if not new.any():
                break
            for c in range(3):
                acc[..., c] = np.where(new, _box(acc[..., c], 1) / np.maximum(den, 1e-6), acc[..., c])
            kn = np.where(new, 1.0, kn)
        return acc

    inside = morph(hard, N, ImageFilter.MinFilter)
    outside = ~morph(hard, N, ImageFilter.MaxFilter)
    zone = ~inside & ~outside
    F, B = grow(inside, N + 3), grow(outside, N + 3)
    unmix = np.clip((C - (1 - A[..., None]) * B) / np.maximum(A[..., None], 0.05), 0, 255)
    s = np.clip((A - 0.3) / 0.5, 0, 1)[..., None]
    return np.where(zone[..., None], s * unmix + (1 - s) * F, C)


def cut_out(img_rgb, mask):
    C = np.asarray(img_rgb, dtype=np.float32)
    A = _alpha(img_rgb, mask)
    rgb = _edge_colors(C, A)
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), A * 255]).round().astype(np.uint8), "RGBA")


MAX_SIDE = 2400   # size photos are stored at 1600 px; bigger inputs only make huge PNGs. The original is kept at full size.


def _mask_with_fallback(img, tmp):
    """Vision on the image; if it finds nothing (a small car in a big frame), on a smaller copy, scaled back up."""
    src = os.path.join(tmp, "in.png")
    img.save(src)
    try:
        return vision_mask(src)
    except RuntimeError:
        pass
    small = img.copy()
    small.thumbnail((1024, 1024), Image.LANCZOS)
    small.save(src)
    try:
        return vision_mask(src).resize(img.size, Image.BICUBIC)
    except RuntimeError:
        pass
    # a small car in a busy scene: look only at the middle 60% (the vehicle is nearly always centered)
    W, H = img.size
    box = (round(W * 0.2), round(H * 0.2), round(W * 0.8), round(H * 0.8))
    img.crop(box).save(src)
    full = Image.new("L", img.size, 0)
    full.paste(vision_mask(src), box[:2])
    return full


def _second_pass(img, mask, tmp):
    """Vision's mask is coarse and rounds off small parts (a mirror, an antenna). Run it again on a tight crop of the
    vehicle, where it has more pixels to work with, and take the union of the two masks."""
    a = np.asarray(mask) > 127
    if not a.any():
        return mask
    ys, xs = np.where(a)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    pw, ph = int((x1 - x0) * 0.25), int((y1 - y0) * 0.25)
    box = (max(0, x0 - pw), max(0, y0 - ph), min(img.width, x1 + pw), min(img.height, y1 + ph))
    crop = img.crop(box)
    k = min(2.0, MAX_SIDE / max(crop.size))
    crop = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
    path = os.path.join(tmp, "crop.png")
    crop.save(path)
    try:
        m2 = vision_mask(path).resize((box[2] - box[0], box[3] - box[1]), Image.BICUBIC)
    except RuntimeError:
        return mask
    full = Image.new("L", img.size, 0)
    full.paste(m2, box[:2])
    return Image.fromarray(np.maximum(np.asarray(mask), np.asarray(full)))


def cutout_file(path, out_path, tmp):
    img = Image.open(path)
    img.seek(0)
    img.draft("RGB", (MAX_SIDE, MAX_SIDE))      # JPEG: decode at reduced size
    img = img.convert("RGB")
    if max(img.size) > MAX_SIDE:
        k = MAX_SIDE / max(img.size)
        img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
    cut_out(img, _second_pass(img, _mask_with_fallback(img, tmp), tmp)).save(out_path)


# ── Scan ────────────────────────────────────────────────────────────────────────────────
def has_alpha(path):
    """True only if the image has an alpha channel that actually cuts something out."""
    im = Image.open(path)
    if im.mode not in ("RGBA", "LA", "PA") and "transparency" not in im.info:
        return False
    return im.convert("RGBA").getchannel("A").getextrema()[0] < 255


def scan(folder):
    folder = os.path.abspath(folder)
    with open(os.path.join(folder, ".cutout.lock"), "w") as lock:     # one scan at a time; a second waits, then finds nothing left
        fcntl.flock(lock, fcntl.LOCK_EX)
        return _scan(folder)


def _scan(folder):
    cache_path = os.path.join(folder, CACHE)
    try:
        cache = json.load(open(cache_path))
    except (OSError, ValueError):
        cache = {}
    stat = lambda p: [os.stat(p).st_mtime_ns, os.stat(p).st_size]
    done, dirty = 0, False
    for name in sorted(os.listdir(folder)):
        path = os.path.join(folder, name)
        if not (VIEW.search(name) and os.path.isfile(path)) or cache.get(name) == stat(path):
            continue
        stem = os.path.splitext(name)[0]
        out = os.path.join(folder, stem + ".png")
        try:
            if has_alpha(path):
                cache[name], dirty = stat(path), True
                continue
            if out != path and os.path.exists(out) and has_alpha(out):   # a cutout of this view already exists
                continue
            with tempfile.TemporaryDirectory() as tmp:
                result = os.path.join(tmp, "out.png")
                cutout_file(path, result, tmp)
                originals = os.path.join(folder, "originals")
                os.makedirs(originals, exist_ok=True)
                kept = os.path.join(originals, name)
                n = 1
                while os.path.exists(kept):
                    kept = os.path.join(originals, f"{n}-{name}"); n += 1
                shutil.move(path, kept)
                try:
                    shutil.move(result, out)
                except Exception:
                    shutil.move(kept, path)                              # leave things as they were
                    raise
            cache.pop(name, None)
            cache[stem + ".png"], dirty = stat(out), True
            print(f"cutout: {name} -> {stem}.png (original kept in originals/)")
            done += 1
        except Exception as e:
            print(f"cutout: FAILED {name}: {e}")
    if dirty:
        json.dump(cache, open(cache_path, "w"))
    return done


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan"); s.add_argument("dir", nargs="?", default=PHOTOS)
    o = sub.add_parser("one"); o.add_argument("image"); o.add_argument("-o", "--out")
    a = ap.parse_args()
    if a.cmd == "scan":
        scan(a.dir)
    else:
        out = a.out or os.path.splitext(a.image)[0] + ".cutout.png"
        with tempfile.TemporaryDirectory() as tmp:
            cutout_file(a.image, out, tmp)
        print(f"cutout: wrote {out}")


if __name__ == "__main__":
    sys.exit(main())
