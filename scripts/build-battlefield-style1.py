#!/usr/bin/env python3
"""Style 1 (日光黃金時刻寫實風) 2.5D 戰場素材切圖、去背與驗證腳本。

僅使用 Pillow（無需 NumPy）。

用法：
  python scripts/build-battlefield-style1.py \
      --land <land_3x2.jpg> \
      --water <water_stone_3x2.jpg> \
      --props <props_3x3.jpg> \
      --verify <verify_sheet.png>
"""
from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "assets" / "battlefield" / "textures"
PROP_DIR = ROOT / "public" / "assets" / "battlefield" / "props"

LAND_CELLS = [
    ["plains", "hill", "highland"],
    ["forest", "marsh", "beach"],
]
WATER_CELLS = [
    ["river", "ocean", "shoal"],
    ["moat", "courtyard", "stone"],
]
PROP_CELLS = [
    ["forest_grove", "highland_crag", "bridge"],
    ["wall", "gate", "tower"],
    ["granary", "keep", "breached_rubble"],
]


def slice_seamless_atlas(
    src_path: Path,
    grid_names: list[list[str]],
    out_dir: Path,
    inner_ratio: float = 0.82,
    out_size: int = 256,
    y_bias_by_name: dict[str, float] | None = None,
) -> list[tuple[str, Image.Image]]:
    img = Image.open(src_path).convert("RGB")
    w, h = img.size
    rows = len(grid_names)
    cols = len(grid_names[0])
    cw = w / cols
    ch = h / rows
    out_dir.mkdir(parents=True, exist_ok=True)

    results: list[tuple[str, Image.Image]] = []
    for r in range(rows):
        for c in range(cols):
            name = grid_names[r][c]
            ratio = 0.68 if (y_bias_by_name and name in y_bias_by_name) else inner_ratio
            y_bias = (y_bias_by_name or {}).get(name, 0.0)
            cx = (c + 0.5) * cw
            cy = (r + 0.5 + y_bias) * ch
            half = min(cw * ratio * 0.5, ch * ratio * 0.5)
            # 夾在單格範圍內避免切到鄰格
            cy = max(r * ch + half + 2, min((r + 1) * ch - half - 2, cy))
            cx = max(c * cw + half + 2, min((c + 1) * cw - half - 2, cx))
            box = (
                int(round(cx - half)),
                int(round(cy - half)),
                int(round(cx + half)),
                int(round(cy + half)),
            )
            tile = img.crop(box).resize((out_size, out_size), Image.Resampling.LANCZOS)
            out_path = out_dir / f"{name}.webp"
            tile.save(out_path, "WEBP", quality=88, method=6)
            results.append((name, tile))
            print(f"[tex] {name}.webp ({out_size}x{out_size}) box={box}")
    return results


def is_bg_pixel(r: int, g: int, b: int, lum_min: int, spread_max: int) -> bool:
    mx = max(r, g, b)
    mn = min(r, g, b)
    return mn >= lum_min and (mx - mn) <= spread_max


def flood_remove_white_bg(
    tile_rgb: Image.Image,
    lum_min: int = 224,
    spread_max: int = 28,
    soft_lum_min: int = 205,
    soft_spread_max: int = 36,
    remove_enclosed_white: bool = False,
) -> Image.Image:
    """從四邊邊界出發的 BFS 連通域洪泛去背＋2px 柔邊與去白邊反推。"""
    w, h = tile_rgb.size
    rgba = tile_rgb.convert("RGBA")
    px = rgba.load()

    # 1. BFS 標記與外圍邊界連通的背景像素
    bg = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()

    def try_seed(x: int, y: int) -> None:
        idx = y * w + x
        if bg[idx]:
            return
        r, g, b, _ = px[x, y]
        if is_bg_pixel(r, g, b, lum_min, spread_max):
            bg[idx] = 1
            q.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while q:
        x, y = q.popleft()
        if x > 0:
            try_seed(x - 1, y)
        if x < w - 1:
            try_seed(x + 1, y)
        if y > 0:
            try_seed(x, y - 1)
        if y < h - 1:
            try_seed(x, y + 1)

    # 1b. 若物件有封閉式純白背景洞（如樹幹縫隙、斷垣缺口），一併移除純白無色差像素
    if remove_enclosed_white:
        for y in range(h):
            for x in range(w):
                idx = y * w + x
                if bg[idx]:
                    continue
                r, g, b, _ = px[x, y]
                if is_bg_pixel(r, g, b, 236, 16):
                    bg[idx] = 1

    # 2. 計算 alpha（先以背景=0，前景=255）
    alpha = [0 if bg[i] else 255 for i in range(w * h)]

    # 3. 邊界內縮 1–2px 柔化接近白色的抗鋸齒白邊（de-fringe）
    for _pass in range(2):
        updates: list[tuple[int, int, int, int, int, int]] = []
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                idx = y * w + x
                if alpha[idx] == 0:
                    continue
                # 檢查是否有透明鄰居
                has_trans = (
                    alpha[idx - 1] < 128
                    or alpha[idx + 1] < 128
                    or alpha[idx - w] < 128
                    or alpha[idx + w] < 128
                )
                if not has_trans:
                    continue
                r, g, b, _ = px[x, y]
                if is_bg_pixel(r, g, b, soft_lum_min, soft_spread_max):
                    # 收集鄰近較深的不透明內部像素平均色，去除白邊 halo
                    sr = sg = sb = cnt = 0
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            if dx == 0 and dy == 0:
                                continue
                            nx, ny = x + dx, y + dy
                            nidx = ny * w + nx
                            if alpha[nidx] >= 200:
                                nr, ng, nb, _ = px[nx, ny]
                                if not is_bg_pixel(nr, ng, nb, lum_min, spread_max):
                                    sr += nr
                                    sg += ng
                                    sb += nb
                                    cnt += 1
                    new_a = int(alpha[idx] * (0.28 if is_bg_pixel(r, g, b, lum_min - 6, spread_max) else 0.58))
                    if cnt > 0:
                        nr, ng, nb = sr // cnt, sg // cnt, sb // cnt
                        updates.append((x, y, nr, ng, nb, new_a))
                    else:
                        updates.append((x, y, r, g, b, new_a))
        for x, y, r, g, b, a in updates:
            px[x, y] = (r, g, b, a)
            alpha[y * w + x] = a

    # 4. 寫入最終透明度（移除極淡噪點）
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            a = alpha[idx]
            if a < 18:
                px[x, y] = (0, 0, 0, 0)
            else:
                r, g, b, _ = px[x, y]
                px[x, y] = (r, g, b, a)

    return rgba


def normalize_prop_canvas(
    rgba: Image.Image,
    out_size: int = 256,
    pad_ratio: float = 0.06,
) -> Image.Image:
    """依非透明內容外接框裁切，等比縮放並底部置中對齊於 out_size×out_size 畫布。"""
    alpha_band = rgba.getchannel("A")
    # 忽略 alpha < 24 的微噪點
    mask = alpha_band.point(lambda a: 255 if a >= 24 else 0)
    bbox = mask.getbbox()
    canvas = Image.new("RGBA", (out_size, out_size), (0, 0, 0, 0))
    if not bbox:
        return canvas

    cropped = rgba.crop(bbox)
    cw, ch = cropped.size
    max_w = out_size * (1.0 - pad_ratio * 2)
    max_h = out_size * (1.0 - pad_ratio * 2)
    scale = min(max_w / cw, max_h / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    dest_x = (out_size - nw) // 2
    dest_y = out_size - int(round(out_size * pad_ratio)) - nh
    canvas.paste(resized, (dest_x, dest_y), resized)
    return canvas


def slice_props_sheet(
    src_path: Path,
    grid_names: list[list[str]],
    out_dir: Path,
    inset_ratio: float = 0.03,
    out_size: int = 256,
) -> list[tuple[str, Image.Image]]:
    img = Image.open(src_path).convert("RGB")
    w, h = img.size
    rows = len(grid_names)
    cols = len(grid_names[0])
    cw = w / cols
    ch = h / rows
    out_dir.mkdir(parents=True, exist_ok=True)

    enclosed_hole_props = {"forest_grove", "breached_rubble"}
    results: list[tuple[str, Image.Image]] = []
    for r in range(rows):
        for c in range(cols):
            name = grid_names[r][c]
            x0 = int(round((c + inset_ratio) * cw))
            y0 = int(round((r + inset_ratio) * ch))
            x1 = int(round((c + 1 - inset_ratio) * cw))
            y1 = int(round((r + 1 - inset_ratio) * ch))
            cell = img.crop((x0, y0, x1, y1))
            matted = flood_remove_white_bg(
                cell,
                remove_enclosed_white=(name in enclosed_hole_props),
            )
            norm = normalize_prop_canvas(matted, out_size=out_size)
            out_path = out_dir / f"{name}.webp"
            norm.save(out_path, "WEBP", quality=90, method=6)
            results.append((name, norm))
            print(f"[prop] {name}.webp ({out_size}x{out_size}) cell=({x0},{y0},{x1},{y1})")
    return results


def build_verify_sheet(
    textures: Iterable[tuple[str, Image.Image]],
    props: Iterable[tuple[str, Image.Image]],
    out_path: Path,
) -> None:
    tex_list = list(textures)
    prop_list = list(props)
    tile = 140
    gap = 14
    cols = 6
    rows_tex = (len(tex_list) + cols - 1) // cols
    rows_prop = (len(prop_list) + cols - 1) // cols
    W = cols * tile + (cols + 1) * gap
    H = (rows_tex + rows_prop) * (tile + 22) + (rows_tex + rows_prop + 2) * gap + 36

    sheet = Image.new("RGB", (W, H), (36, 30, 22))
    draw = ImageDraw.Draw(sheet)

    y = gap
    draw.text((gap, y), "STYLE 1 TEXTURES (12)", fill=(245, 217, 150))
    y += 22
    for i, (name, im) in enumerate(tex_list):
        r, c = divmod(i, cols)
        x = gap + c * (tile + gap)
        yy = y + r * (tile + 22 + gap)
        sheet.paste(im.resize((tile, tile), Image.Resampling.LANCZOS), (x, yy))
        draw.text((x + 2, yy + tile + 4), name, fill=(230, 220, 195))

    y += rows_tex * (tile + 22 + gap) + 14
    draw.text((gap, y), "STYLE 1 PROPS ON PLAINS/STONE (9)", fill=(245, 217, 150))
    y += 22
    plains_bg = tex_list[0][1].resize((tile, tile), Image.Resampling.LANCZOS)
    stone_bg = tex_list[-1][1].resize((tile, tile), Image.Resampling.LANCZOS)
    for i, (name, im) in enumerate(prop_list):
        r, c = divmod(i, cols)
        x = gap + c * (tile + gap)
        yy = y + r * (tile + 22 + gap)
        bg = (stone_bg if name in ("wall", "gate", "tower", "keep", "breached_rubble") else plains_bg).copy()
        scaled = im.resize((tile, tile), Image.Resampling.LANCZOS)
        bg.paste(scaled, (0, 0), scaled)
        sheet.paste(bg, (x, yy))
        draw.text((x + 2, yy + tile + 4), name, fill=(230, 220, 195))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, "PNG")
    print(f"[verify] saved {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--land", type=Path, required=True)
    parser.add_argument("--water", type=Path, required=True)
    parser.add_argument("--props", type=Path, required=True)
    parser.add_argument("--verify", type=Path, required=True)
    args = parser.parse_args()

    land_res = slice_seamless_atlas(args.land, LAND_CELLS, TEX_DIR)
    water_res = slice_seamless_atlas(
        args.water,
        WATER_CELLS,
        TEX_DIR,
        y_bias_by_name={"river": 0.14, "ocean": 0.14, "shoal": 0.10, "moat": 0.08},
    )
    prop_res = slice_props_sheet(args.props, PROP_CELLS, PROP_DIR)
    build_verify_sheet(land_res + water_res, prop_res, args.verify)
    print("DONE: 12 textures + 9 props generated.")


if __name__ == "__main__":
    main()
