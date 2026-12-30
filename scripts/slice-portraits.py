#!/usr/bin/env python3
"""將 4 張 3×3 古典寫實油畫武將頭像圖表切成 36 張 384×384 JPEG，並產生驗證拼貼圖。

僅使用 Pillow（無需 NumPy）。
"""
from __future__ import annotations

import argparse
import shutil
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PORTRAIT_DIR = ROOT / "public" / "assets" / "portraits"
CUSTOM_DIR = PORTRAIT_DIR / "custom"

SHEET_LAYOUTS = {
    "s1": [
        ["custom_01", "custom_02", "custom_03"],
        ["custom_04", "custom_06", "custom_07"],
        ["custom_08", "custom_09", "custom_10"],
    ],
    "s2": [
        ["custom_11", "custom_12", "faction:southeast"],
        ["custom_13", "custom_14", "custom_15"],
        ["custom_16", "custom_17", "custom_18"],
    ],
    "s3": [
        ["custom_19", "custom_20", "custom_21"],
        ["custom_22", "custom_23", "custom_24"],
        ["custom_25", "custom_26", "custom_27"],
    ],
    "s4": [
        ["custom_28", "custom_29", "custom_30"],
        ["custom_31", "custom_32", "custom_33"],
        ["custom_34", "custom_35", "faction:north_europe"],
    ],
}


def slice_sheet(
    src_path: Path,
    layout: list[list[str]],
    inner_ratio: float = 0.90,
    out_size: int = 384,
) -> list[tuple[str, Image.Image]]:
    img = Image.open(src_path).convert("RGB")
    w, h = img.size
    rows, cols = len(layout), len(layout[0])
    cw, ch = w / cols, h / rows
    CUSTOM_DIR.mkdir(parents=True, exist_ok=True)
    PORTRAIT_DIR.mkdir(parents=True, exist_ok=True)

    results: list[tuple[str, Image.Image]] = []
    for r in range(rows):
        for c in range(cols):
            key = layout[r][c]
            cx = (c + 0.5) * cw
            cy = (r + 0.5) * ch
            half = min(cw, ch) * inner_ratio * 0.5
            box = (
                int(round(cx - half)),
                int(round(cy - half)),
                int(round(cx + half)),
                int(round(cy + half)),
            )
            tile = img.crop(box).resize((out_size, out_size), Image.Resampling.LANCZOS)
            if key.startswith("faction:"):
                fname = key.split(":", 1)[1]
                out_path = PORTRAIT_DIR / f"{fname}.jpg"
                label = fname
            else:
                out_path = CUSTOM_DIR / f"{key}.jpg"
                label = key
            tile.save(out_path, "JPEG", quality=90, optimize=True)
            results.append((label, tile))
            print(f"[portrait] {out_path.relative_to(ROOT)} box={box}")

    return results


def build_verify(items: list[tuple[str, Image.Image]], out_path: Path) -> None:
    cols = 6
    rows = (len(items) + cols - 1) // cols
    tile = 144
    gap = 10
    W = cols * tile + (cols + 1) * gap
    H = rows * (tile + 20) + (rows + 1) * gap
    sheet = Image.new("RGB", (W, H), (28, 22, 16))
    draw = ImageDraw.Draw(sheet)
    for i, (label, im) in enumerate(items):
        r, c = divmod(i, cols)
        x = gap + c * (tile + gap)
        y = gap + r * (tile + 20 + gap)
        sheet.paste(im.resize((tile, tile), Image.Resampling.LANCZOS), (x, y))
        draw.text((x + 3, y + tile + 3), label, fill=(240, 214, 150))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, "PNG")
    print(f"[verify] {out_path}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--s1", type=Path, required=True)
    p.add_argument("--s2", type=Path, required=True)
    p.add_argument("--s3", type=Path, required=True)
    p.add_argument("--s4", type=Path, required=True)
    p.add_argument("--verify", type=Path, required=True)
    args = p.parse_args()

    all_items: list[tuple[str, Image.Image]] = []
    for k in ("s1", "s2", "s3", "s4"):
        all_items.extend(slice_sheet(getattr(args, k), SHEET_LAYOUTS[k]))

    # 同步複製 custom_34.jpg（高加索女王）為 frontier.jpg（塔瑪爾女王）
    src_34 = CUSTOM_DIR / "custom_34.jpg"
    dst_frontier = PORTRAIT_DIR / "frontier.jpg"
    shutil.copy2(src_34, dst_frontier)
    print(f"[portrait] copied {src_34.relative_to(ROOT)} -> {dst_frontier.relative_to(ROOT)}")

    build_verify(all_items, args.verify)
    print(f"DONE: {len(all_items)} portraits + frontier.jpg")


if __name__ == "__main__":
    main()
