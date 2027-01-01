#!/usr/bin/env python3
"""西非圈設施圖去背批次（一次性離線腳本，v10）。

把西非圈 17 張單棟建築圖
（public/assets/improvements/d/west_african/ 9 張 384×384、
 public/assets/improvements/f/west_african/ 8 張 800×800）
去背：去背邏輯與 scripts/deback-style-f-culture.py 完全相同
（圓形羽化透明——中央主體保持不透明，邊緣向外漸隱至透明，
四角不再有方形底；外圈同時向地面色混色；citadel／horse_breeding
加寬沿用；不做亮度去背，不吃建築淺色高光與地面陰影）。

西非圈地面色取沙地 (217, 184, 120)，與伊斯蘭圈相同（薩赫勒泥磚
建築本就配沙地邊緣；先前西非圈設施圖亦暫用伊斯蘭圖佔位）。

原圖已備份在 ~/workspace/imagine_media/west-african-buildings-originals/，
重跑前務必先從備份還原原圖再跑（已去背的圖再跑會重複混色）；
檔名不變、直接覆寫。

用法：python3 scripts/deback-west-african.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent

# 標準參數（與 deback-style-f-culture.py 相同）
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

# 西非圈外圈地面色：薩赫勒沙地（與伊斯蘭圈相同）
GROUND = (217, 184, 120)

# d/ 含農田共 9 種；f/ 不含農田共 8 種（農田維持共用麥田圖）
TYPES_D = [
    "farm",
    "pasture",
    "village",
    "market",
    "academy",
    "caravanserai",
    "irrigation_canal",
    "horse_breeding",
    "citadel",
]
TYPES_F = [t for t in TYPES_D if t != "farm"]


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
    print(f"{path.parent.parent.name}/{path.parent.name}/{path.name}: 角落 alpha={corner_a} "
          f"中央 alpha={center_a} 邊緣(r~0.86) alpha={edge_a} "
          f"地面色={ground} 羽化起點={feather_start}")


def main() -> None:
    files: list[Path] = []
    d = ROOT / "public" / "assets" / "improvements" / "d" / "west_african"
    assert d.is_dir(), f"缺少文化目錄 {d}"
    for t in TYPES_D:
        p = d / f"{t}.webp"
        assert p.is_file(), f"缺少 {p}"
        files.append(p)
    f = ROOT / "public" / "assets" / "improvements" / "f" / "west_african"
    assert f.is_dir(), f"缺少文化目錄 {f}"
    for t in TYPES_F:
        p = f / f"{t}.webp"
        assert p.is_file(), f"缺少 {p}"
        files.append(p)
    assert len(files) == 17, f"預期 17 張圖，實際 {len(files)} 張"
    for path in files:
        deback(path, GROUND)
    print(f"done: {len(files)} 張去背完成（檔名不變，"
          f"原圖在 west-african-buildings-originals/）")


if __name__ == "__main__":
    main()
