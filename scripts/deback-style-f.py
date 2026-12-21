#!/usr/bin/env python3
"""風格 F 單棟建築圖去背批次（一次性離線腳本）。

把 8 張風格 F 單棟建築圖（public/assets/improvements/f/*.webp）
去背：圓形羽化透明——中央主體保持不透明，邊緣向外漸隱至透明，
四角不再有方形底；外圈同時向該設施的地面色混色，去背後的邊緣
在遊戲裡平鋪地面時看起來像地面自然收邊，而不是一張貼紙的白邊。
做法與 scripts/deback-style-e.py 相同（同一羽化／混色邏輯），
只差在作用對象與兩處逐圖加寬：

- citadel 石造要塞：原圖帶微縮模型式草地底座（草丘＋土層邊緣），
  羽化帶由 0.82 提前到 0.70、地面混色帶由 0.80 提前到 0.65、
  最高混 85%，讓底座土層邊緣在半透明帶裡被磨掉，不留一圈土邊。
- horse_breeding 皇家牧馬場：原圖背景邊緣接近純白淡底，
  羽化帶提前到 0.75、地面混色帶提前到 0.70、最高混 85%，
  否則白邊在遊戲裡會露餡。

農田 farm 不在風格 F 換圖範圍（維持現有麥田圖），風格 F 的
farm 直接沿用 public/assets/improvements/farm.webp，故本腳本
不處理 farm；其餘 7 張用標準參數（羽化 0.82、混色帶 0.80／75%）。

原圖已備份在 ~/workspace/imagine_media/style-f-backup/originals/，
重跑前務必先從備份還原原圖再跑（已去背的圖再跑會重複混色）；
檔名不變、直接覆寫。

用法：先 cp 備份原圖回 public/assets/improvements/f/，
再 python3 scripts/deback-style-f.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent

# 標準參數（與 deback-style-e.py 無縫修正版相同）
FEATHER_START = 0.82
GROUND_START = 0.80
GROUND_MIX = 0.75

# 逐圖加寬（羽化起點、地面混色起點、最高混色比例）
OVERRIDES = {
    # 石造要塞：底座土層邊緣要磨掉
    "citadel": (0.70, 0.65, 0.85),
    # 皇家牧馬場：背景邊緣接近純白淡底，白邊要磨掉
    "horse_breeding": (0.75, 0.70, 0.85),
}

# 各圖外圈地面色（取自該設施的地面，與 deback-style-e.py 相同）
GROUND_COLORS = {
    "pasture": (127, 174, 86),
    "village": (176, 154, 106),
    "market": (181, 154, 114),
    "academy": (207, 196, 168),
    "caravanserai": (217, 184, 120),
    "irrigation_canal": (106, 154, 122),
    "horse_breeding": (127, 174, 86),
    "citadel": (154, 147, 138),
}


def deback(path: Path, ground: tuple[int, int, int]) -> None:
    feather_start, ground_start, ground_mix = OVERRIDES.get(
        path.stem, (FEATHER_START, GROUND_START, GROUND_MIX)
    )
    img = Image.open(path).convert("RGB")
    w, h = img.size
    arr = np.asarray(img).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.sqrt(((xx + 0.5) / w - 0.5) ** 2 + ((yy + 0.5) / h - 0.5) ** 2) * 2.0
    alpha = np.clip((1.0 - r) / (1.0 - feather_start), 0.0, 1.0)
    t = np.clip((r - ground_start) / (1.0 - ground_start), 0.0, 1.0)
    mix = (t * t * (3.0 - 2.0 * t) * ground_mix)[..., None]
    ground_arr = np.array(ground, dtype=np.float32)
    rgb = arr * (1.0 - mix) + ground_arr * mix
    out = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8),
                     (alpha * 255).astype(np.uint8)])
    Image.fromarray(out, "RGBA").save(path, "WEBP", quality=90, method=6)
    # 回報角落是否確實透明、中央是否仍不透明、邊緣羽化是否生效
    corner_a = int(out[0, 0, 3])
    center_a = int(out[h // 2, w // 2, 3])
    edge_a = int(out[h // 2, int(w * 0.93), 3])
    print(f"{path.name}: 角落 alpha={corner_a} 中央 alpha={center_a} "
          f"邊緣(r~0.86) alpha={edge_a} 地面色={ground} "
          f"羽化起點={feather_start}")


def main() -> None:
    files = sorted((ROOT / "public" / "assets" / "improvements" / "f").glob("*.webp"))
    assert len(files) == 8, f"預期 8 張圖，實際 {len(files)} 張"
    for path in files:
        deback(path, GROUND_COLORS[path.stem])
    print(f"done: {len(files)} 張去背完成（檔名不變，原圖在 style-f-backup/originals/）")


if __name__ == "__main__":
    main()
