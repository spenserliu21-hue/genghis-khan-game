#!/usr/bin/env python3
"""建築圖去背批次（一次性離線腳本，風格 E）。

把 13 張文化圖（public/assets/cultures/*.webp）與 9 張設施圖
（public/assets/improvements/*.webp）去背：圓形羽化透明——中央
主體保持不透明，邊緣向外漸隱至透明，四角不再有方形底；外圈
同時向該文化／設施的地面色混色（例如埃及留沙色邊緣、北歐留
雪地邊緣），去背後的邊緣在遊戲裡看起來像地面自然收邊，而不是
一張貼紙的白邊。

2026-12-21 無縫修正：羽化帶加寬（0.90→0.82 起羽化，地面混色帶
0.80 起、最高混 75%），平鋪在地面上時邊緣漸層更長、更融進地形；
遊戲內看板邊框已移除（src/utils/cityBoard.ts、improvementBoard.ts
不再畫邊框圓環），選取提示改由獨立選取環 Sprite 另外掛上。

原圖已備份在 ~/workspace/imagine_media/style-e-backup/originals/，
重跑前務必先從備份還原原圖再跑（已去背的圖再跑會重複混色）；
檔名不變、直接覆寫；地面文化徽章本來就是圓形裁切，不受影響。

用法：先 cp 備份原圖回 public/assets/cultures/ 與 public/assets/improvements/，
再 python3 scripts/deback-style-e.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent

# 圓形羽化：r<=0.82 全不透明，0.82→1.00 線性淡出（半徑以半邊長為 1）
# 2026-12-21 無縫修正：由 0.90 加寬至 0.82，邊緣漸層更長、更融進地形。
FEATHER_START = 0.82
# 地面混色帶：r 在 0.80→1.00 間漸向地面色混，最高混 75%
GROUND_START = 0.80
GROUND_MIX = 0.75

# 各圖外圈地面色（取自該文化／設施的地面）
GROUND_COLORS = {
    # 文化圖
    "mongol": (127, 174, 86), "north_chinese": (194, 161, 90),
    "south_chinese": (93, 168, 95), "islamic": (217, 184, 120),
    "indian": (168, 176, 96), "japanese": (78, 143, 90),
    "southeast": (63, 143, 79), "west_european": (111, 160, 85),
    "east_european": (93, 138, 78), "byzantine": (154, 160, 107),
    "egyptian": (224, 192, 120), "north_european": (223, 232, 238),
    "korean": (91, 145, 83),
    # 設施圖
    "farm": (138, 154, 75), "pasture": (127, 174, 86),
    "village": (176, 154, 106), "market": (181, 154, 114),
    "academy": (207, 196, 168), "caravanserai": (217, 184, 120),
    "irrigation_canal": (106, 154, 122), "horse_breeding": (127, 174, 86),
    "citadel": (154, 147, 138),
}


def deback(path: Path, ground: tuple[int, int, int]) -> None:
    img = Image.open(path).convert("RGB")
    w, h = img.size
    # 橢圓半徑（x、y 各自歸一化）：遊戲內看板以正方形拉伸顯示，
    # 去背的羽化圈與顯示形狀一致；正方形圖時退化為圓形。
    arr = np.asarray(img).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.sqrt(((xx + 0.5) / w - 0.5) ** 2 + ((yy + 0.5) / h - 0.5) ** 2) * 2.0
    alpha = np.clip((1.0 - r) / (1.0 - FEATHER_START), 0.0, 1.0)
    t = np.clip((r - GROUND_START) / (1.0 - GROUND_START), 0.0, 1.0)
    mix = (t * t * (3.0 - 2.0 * t) * GROUND_MIX)[..., None]
    ground_arr = np.array(ground, dtype=np.float32)
    rgb = arr * (1.0 - mix) + ground_arr * mix
    out = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8),
                     (alpha * 255).astype(np.uint8)])
    Image.fromarray(out, "RGBA").save(path, "WEBP", quality=90, method=6)
    # 回報角落是否確實透明、中央是否仍不透明
    corner_a = int(out[0, 0, 3])
    center_a = int(out[h // 2, w // 2, 3])
    print(f"{path.name}: 角落 alpha={corner_a} 中央 alpha={center_a} 地面色={ground}")


def main() -> None:
    files = sorted((ROOT / "public" / "assets" / "cultures").glob("*.webp"))
    files += sorted((ROOT / "public" / "assets" / "improvements").glob("*.webp"))
    assert len(files) == 22, f"預期 22 張圖，實際 {len(files)} 張"
    for path in files:
        deback(path, GROUND_COLORS[path.stem])
    print(f"done: {len(files)} 張去背完成（檔名不變，原圖在 style-e-backup/originals/）")


if __name__ == "__main__":
    main()
