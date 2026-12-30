#!/usr/bin/env python3
"""將 6 張路線 B 電影級寫實戰場大圖統一縮放轉存為 1600×900 WebP。

僅使用 Pillow（無需 NumPy）。
"""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "assets" / "battlefield" / "scenes"


def convert_to_16x9_webp(src: Path, name: str, width: int = 1600, height: int = 900) -> None:
    img = Image.open(src).convert("RGB")
    sw, sh = img.size
    target_aspect = width / height
    cur_aspect = sw / sh
    if cur_aspect > target_aspect:
        new_w = int(round(sh * target_aspect))
        left = (sw - new_w) // 2
        img = img.crop((left, 0, left + new_w, sh))
    elif cur_aspect < target_aspect:
        new_h = int(round(sw / target_aspect))
        top = (sh - new_h) // 2
        img = img.crop((0, top, sw, top + new_h))

    out = img.resize((width, height), Image.Resampling.LANCZOS)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    dst = OUT_DIR / f"{name}.webp"
    out.save(dst, "WEBP", quality=88, method=6)
    kb = dst.stat().st_size / 1024
    print(f"[scene] {dst.relative_to(ROOT)} ({width}x{height}) {kb:.1f} KB")


def main() -> None:
    p = argparse.ArgumentParser()
    for name in ("siege_large", "siege_small", "field", "river_ford", "naval_sea", "naval_landing"):
        p.add_argument(f"--{name}", type=Path, required=True)
    args = p.parse_args()

    for name in ("siege_large", "siege_small", "field", "river_ford", "naval_sea", "naval_landing"):
        convert_to_16x9_webp(getattr(args, name), name)
    print("DONE: 6 battlefield scene WebP files ready.")


if __name__ == "__main__":
    main()
