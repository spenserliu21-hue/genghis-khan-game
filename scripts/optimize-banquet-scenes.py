"""Optimize banquet backdrop images to 1280x720 (16:9) WebP using pure Pillow."""

import sys
from pathlib import Path
from PIL import Image

TARGET_W = 1280
TARGET_H = 720
QUALITY = 84
OUT_DIR = Path(r"d:\GenghisKhan\public\assets\banquet\scenes")


def cover_resize(img: Image.Image, tw: int, th: int) -> Image.Image:
    w, h = img.size
    target_ratio = tw / th
    src_ratio = w / h
    if src_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = (w - new_w) // 2
        img = img.crop((left, 0, left + new_w, h))
    elif src_ratio < target_ratio:
        new_h = int(round(w / target_ratio))
        top = (h - new_h) // 2
        img = img.crop((0, top, w, top + new_h))
    return img.resize((tw, th), Image.Resampling.LANCZOS)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Args: key=path pairs
    pairs = sys.argv[1:]
    if not pairs:
        print("Usage: optimize-banquet-scenes.py key1=path1 key2=path2 ...")
        return 1
    for item in pairs:
        if "=" not in item:
            print(f"Skipping invalid arg: {item}")
            continue
        key, src_str = item.split("=", 1)
        src = Path(src_str)
        if not src.exists():
            print(f"MISSING: {key} -> {src}")
            return 2
        with Image.open(src) as im:
            rgb = im.convert("RGB")
            out_im = cover_resize(rgb, TARGET_W, TARGET_H)
            dest = OUT_DIR / f"{key}.webp"
            out_im.save(dest, "WEBP", quality=QUALITY, method=6)
            kb = dest.stat().st_size / 1024.0
            print(f"OK: {key} -> {dest} ({TARGET_W}x{TARGET_H}, {kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
