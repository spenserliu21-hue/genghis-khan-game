#!/usr/bin/env python3
"""風格 E 合成總貼圖（一次性離線腳本，方案 b）。

把 13 張文化圈地形質感貼圖（public/assets/zones/<文化>.webp，
1024x1024）按開局 Voronoi 分區（scripts/style-e-cells.json，由遊戲
自己的 buildEurasiaWorld + getCultureAt 算出）合成一張風格 E 地形
總貼圖 public/assets/maps/eurasia_style_e.jpg（2048x1152，遊戲載入時
再放大到 4096 繪製，與 A-D 風格做法相同）。

合成方式：底圖為風格 E 歐亞大畫（預覽圖，帶海岸線、河流、山脈等地理
資訊）；每個文化圈的地形貼圖以 0.5 透明度疊在其分區上，分區遮罩經
高斯模糊（約每側 3-5 格過渡帶），交界無硬線；海洋格不疊任何貼圖，
海面維持底圖原貌。

限制（已寫入 SPEC §5.2 里程碑 3i）：合成圖是靜態的，只反映開局
34 城的分區；新城建立使分區重算時，地面質感不會跟著變（城市本體
的文化圖仍按新分區顯示，只有地面質感維持原合成圖）。

用法：
  npx vite-node scripts/style-e-extract.ts   # 先抽資料（只需跑一次）
  python3 scripts/build-style-e-composite.py
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
ZONES_DIR = ROOT / "public" / "assets" / "zones"
MAPS_DIR = ROOT / "public" / "assets" / "maps"
BASE_PREVIEW = (
    Path.home()
    / "workspace" / "your_files" / "genghis-khan-game-screenshots"
    / "風格E預覽" / "風格E-大地圖樣本.webp"
)

OUT_W, OUT_H = 2048, 1152
MASK_W, MASK_H = 512, 288
MASK_BLUR_PX = 8          # 約每側 3-5 格過渡帶（512 寬時 1 格約 2.1px）
ZONE_ALPHA = 0.5          # 分區貼圖疊加透明度（底圖地理資訊仍透出）
TILE_PX = 256             # 貼圖在總圖上的重複尺寸（2048/256 = 每行 8 塊）

CULTURES = [
    "mongol", "north_chinese", "south_chinese", "islamic", "indian",
    "japanese", "southeast", "west_european", "east_european",
    "byzantine", "egyptian", "north_european", "korean",
]

# 除錯分區圖用色（僅供檢查，不進遊戲）
ZONE_COLORS = {
    "mongol": (212, 175, 55), "north_chinese": (198, 140, 60),
    "south_chinese": (70, 160, 90), "islamic": (190, 150, 80),
    "indian": (150, 170, 70), "japanese": (60, 130, 90),
    "southeast": (50, 150, 70), "west_european": (110, 170, 80),
    "east_european": (90, 130, 110), "byzantine": (170, 160, 90),
    "egyptian": (225, 190, 90), "north_european": (200, 215, 225),
    "korean": (80, 140, 90),
}


def hex_to_uv(col: int, row: int, cols: int, rows: int) -> tuple[float, float]:
    """與 ThreeMapCanvas.tsx 的 hexToUV 完全相同的公式。"""
    u = (col + 0.5 * (row & 1) + 0.5) / (cols + 0.5)
    v = (row + 0.5) / rows
    return u, v


def flatten_tile(tile: Image.Image) -> Image.Image:
    """去除貼圖的大尺度明暗漸變（否則平鋪時每塊交界出現亮度條紋），
    只保留細部質感；同時把平均色保留下來（分區色調不變）。"""
    arr = np.asarray(tile.convert("RGB")).astype(np.float32)
    low = np.asarray(
        tile.convert("RGB").filter(ImageFilter.GaussianBlur(64))
    ).astype(np.float32)
    mean = arr.mean(axis=(0, 1), keepdims=True)
    flat = np.clip(arr - low + mean, 0, 255).astype(np.uint8)
    return Image.fromarray(flat)


def make_seamless(tile: Image.Image) -> Image.Image:
    """把貼圖做成真正無縫：半幅錯位版（邊緣取自原圖中央、本身已無縫）
    與原圖以平滑遮罩混合——邊緣用錯位版、中央用原圖，過渡帶重影
    經縮小後幾乎看不見。鏡像平鋪會在沙漠、草原等平坦區留下對稱
    萬花筒花紋，已棄用。"""
    arr = np.asarray(tile.convert("RGB")).astype(np.float32)
    h, w, _ = arr.shape
    shifted = np.roll(arr, shift=(h // 2, w // 2), axis=(0, 1))
    yy, xx = np.mgrid[0:h, 0:w]
    ux = np.abs(xx / w - 0.5) * 2.0  # 0 中央 → 1 邊緣
    uy = np.abs(yy / h - 0.5) * 2.0
    def smooth(a: np.ndarray) -> np.ndarray:
        t = np.clip((a - 0.25) / 0.20, 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)
    mask = (smooth(ux) * smooth(uy))[..., None]
    out = shifted * mask + arr * (1.0 - mask)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def build_pattern(tile_path: Path) -> Image.Image:
    """把 1024 貼圖做無縫處理、縮成 TILE_PX 後平鋪成總圖尺寸的圖案畫布。"""
    tile = flatten_tile(
        Image.open(tile_path).convert("RGB").resize((TILE_PX, TILE_PX), Image.LANCZOS)
    )
    tile = make_seamless(tile)
    canvas = Image.new("RGB", (OUT_W, OUT_H))
    for y in range(0, OUT_H, TILE_PX):
        for x in range(0, OUT_W, TILE_PX):
            canvas.paste(tile, (x, y))
    return canvas


def build_land_mask(cells, cols: int, rows: int) -> Image.Image:
    """陸地遮罩（海洋=0）：用來把模糊後分區遮罩的滲色擋在海岸線外，
    避免貼圖花紋漫進海裡。本身只做小幅模糊（約 1-2 格），海岸仍俐落。"""
    mask = Image.new("L", (MASK_W, MASK_H), 0)
    draw = ImageDraw.Draw(mask)
    r = 2.6
    for c in cells:
        if c["terrain"] == "ocean":
            continue
        u, v = hex_to_uv(c["col"], c["row"], cols, rows)
        x, y = u * MASK_W, v * MASK_H
        draw.ellipse([x - r, y - r, x + r, y + r], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(2))
    return mask.resize((OUT_W, OUT_H), Image.BICUBIC)


def build_mask(cells, culture: str, cols: int, rows: int) -> Image.Image:
    """該文化圈的分區遮罩（海洋格不畫），高斯模糊後成過渡帶。"""
    mask = Image.new("L", (MASK_W, MASK_H), 0)
    draw = ImageDraw.Draw(mask)
    r = 2.6
    for c in cells:
        if c["culture"] != culture or c["terrain"] == "ocean":
            continue
        u, v = hex_to_uv(c["col"], c["row"], cols, rows)
        x, y = u * MASK_W, v * MASK_H
        draw.ellipse([x - r, y - r, x + r, y + r], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(MASK_BLUR_PX))
    return mask.resize((OUT_W, OUT_H), Image.BICUBIC)


def main() -> None:
    data = json.loads((ROOT / "scripts" / "style-e-cells.json").read_text())
    cols, rows, cells = data["cols"], data["rows"], data["cells"]
    print(f"cells={len(cells)} cols={cols} rows={rows}")

    base = Image.open(BASE_PREVIEW).convert("RGB").resize((OUT_W, OUT_H), Image.LANCZOS)
    out = np.asarray(base).astype(np.float32)
    land_mask = np.asarray(build_land_mask(cells, cols, rows)).astype(np.float32) / 255.0

    for culture in CULTURES:
        land = sum(1 for c in cells if c["culture"] == culture and c["terrain"] != "ocean")
        pattern = np.asarray(build_pattern(ZONES_DIR / f"{culture}.webp")).astype(np.float32)
        mask = np.asarray(build_mask(cells, culture, cols, rows)).astype(np.float32) / 255.0
        # 模糊遮罩會把花紋滲進海裡（黑海、地中海一帶最明顯），
        # 用陸地遮罩把滲色擋在海岸線外；分區交界的過渡帶不受影響。
        mask = mask * land_mask
        m = (mask * ZONE_ALPHA)[..., None]
        out = out * (1.0 - m) + pattern * m
        print(f"{culture}: land hexes={land} mask max={mask.max():.2f}")

    result = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    out_path = MAPS_DIR / "eurasia_style_e.jpg"
    result.save(out_path, "JPEG", quality=88)
    print(f"saved {out_path} {result.size} ({out_path.stat().st_size} bytes)")

    # 除錯用分區圖：每格按文化著色、海洋深藍，檢查邊界與過渡帶。
    debug = Image.new("RGB", (1024, 576), (20, 40, 70))
    dd = ImageDraw.Draw(debug)
    for c in cells:
        u, v = hex_to_uv(c["col"], c["row"], cols, rows)
        x, y = u * 1024, v * 576
        color = (20, 60, 110) if c["terrain"] == "ocean" else ZONE_COLORS[c["culture"]]
        dd.rectangle([x - 2.5, y - 3, x + 2.5, y + 3], fill=color)
    debug_path = ROOT / "scripts" / "style-e-zones-debug.png"
    debug.save(debug_path)
    print(f"saved {debug_path}")


if __name__ == "__main__":
    main()
