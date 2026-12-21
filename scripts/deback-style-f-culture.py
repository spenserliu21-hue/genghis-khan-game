#!/usr/bin/env python3
"""風格 F 按文化分版 104 張圖去背批次（一次性離線腳本）。

把 13 個文化圈 × 8 種設施的單棟建築圖
（public/assets/improvements/f/<文化 id>/<設施>.webp）
去背：圓形羽化透明——中央主體保持不透明，邊緣向外漸隱至透明，
四角不再有方形底；外圈同時向該文化的地面色混色，去背後的邊緣
在遊戲裡平鋪地面時看起來像地面自然收邊，而不是一張貼紙的白邊。
做法與 scripts/deback-style-f.py 相同（同一羽化／混色邏輯），
地面色改按文化圈分別指定（埃及留沙色邊緣、北歐留雪地邊緣等）；
逐圖加寬與 style-f 相同：citadel（底座土層邊緣磨掉）、
horse_breeding（白底邊緣磨掉）。

農田 farm 不列入按文化分版（維持共用麥田圖），本腳本不處理 farm。

原圖已備份在 ~/workspace/imagine_media/style-f-culture-backup/<文化>/<設施>.webp，
重跑前務必先從備份還原原圖再跑（已去背的圖再跑會重複混色）；
檔名不變、直接覆寫。

用法：先 cp 備份原圖回 public/assets/improvements/f/<文化>/，
再 python3 scripts/deback-style-f-culture.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent

# 標準參數（與 deback-style-f.py 無縫修正版相同）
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

# 各文化圈外圈地面色
GROUND_COLORS = {
    "mongol": (127, 174, 86),        # 草原綠
    "north_chinese": (176, 154, 106),  # 黃土
    "south_chinese": (106, 154, 122),  # 水田綠
    "islamic": (217, 184, 120),      # 沙地
    "west_european": (127, 174, 86),  # 綠色田野
    "east_european": (127, 174, 86),  # 綠色田野
    "byzantine": (181, 154, 114),    # 乾草地
    "egyptian": (217, 184, 120),     # 沙地
    "indian": (176, 154, 106),       # 乾土
    "japanese": (127, 174, 86),      # 綠地
    "southeast": (106, 154, 122),    # 熱帶綠
    "north_european": (154, 147, 138),  # 岩地／雪地
    "korean": (127, 174, 86),        # 綠地
}

TYPES = [
    "pasture",
    "village",
    "market",
    "academy",
    "caravanserai",
    "irrigation_canal",
    "horse_breeding",
    "citadel",
]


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
    corner_a = int(out[0, 0, 3])
    center_a = int(out[h // 2, w // 2, 3])
    edge_a = int(out[h // 2, int(w * 0.93), 3])
    print(f"{path.parent.name}/{path.name}: 角落 alpha={corner_a} "
          f"中央 alpha={center_a} 邊緣(r~0.86) alpha={edge_a} "
          f"地面色={ground} 羽化起點={feather_start}")


def main() -> None:
    base = ROOT / "public" / "assets" / "improvements" / "f"
    files: list[Path] = []
    for culture in sorted(GROUND_COLORS):
        d = base / culture
        assert d.is_dir(), f"缺少文化目錄 {d}"
        for t in TYPES:
            p = d / f"{t}.webp"
            assert p.is_file(), f"缺少 {p}"
            files.append(p)
    assert len(files) == 104, f"預期 104 張圖，實際 {len(files)} 張"
    for path in files:
        deback(path, GROUND_COLORS[path.parent.name])
    print(f"done: {len(files)} 張去背完成（檔名不變，"
          f"原圖在 style-f-culture-backup/<文化>/）")


if __name__ == "__main__":
    main()
