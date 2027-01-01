import type { CultureId } from '../types/game';
import { assetUrl } from './assetPath';

/**
 * 風格 E · 文化分區繪畫地形（方案 b：合成總貼圖）。
 *
 * 地形分三層：
 * 1. 底圖：風格 E 歐亞大畫（`public/assets/maps/eurasia_style_e.jpg`
 *    的底圖來源，預覽圖 `風格E-大地圖樣本`），帶海岸線、河流、山脈
 *    等地理資訊；
 * 2. 分區貼圖：14 個文化圈各一張地形質感貼圖
 *    （`public/assets/zones/<文化 id>.webp`，1024×1024，暖光固定
 *    左上），按開局 Voronoi 分區（34 座城為中心）以
 *    `STYLE_E_ZONE_ALPHA` 透明度疊在底圖上，分區邊界經高斯模糊
 *    形成每側約 3–5 格的過渡帶，海洋格不疊貼圖；
 * 3. 合成：離線腳本 `scripts/build-style-e-composite.py`（先跑
 *    `npx vite-node scripts/style-e-extract.ts` 抽取遊戲自己的
 *    分區資料），產出 `public/assets/maps/eurasia_style_e.jpg`
 *    （2048×1152，遊戲載入時再放大到 4096 繪製，與 A–D 風格做法
 *    相同）。分區貼圖本身保留在 repo 內，作為合成的來源資產。
 *
 * 限制（使用者決定，2026-12-21：走方案 b；已寫入 SPEC §5.2
 * 里程碑 3i）：合成圖是靜態的，只反映開局 34 城的分區；新城建立
 * 使分區重算時，地面質感不會跟著變——城市本體的文化圖仍按新分區
 * 顯示，只有地面質感維持原合成圖。
 */

/** 13 個文化圈的分區地形質感貼圖（合成來源資產）。 */
export const STYLE_E_ZONE_TILES: Record<CultureId, string> = {
  mongol: assetUrl('/assets/zones/mongol.webp'),
  north_chinese: assetUrl('/assets/zones/north_chinese.webp'),
  south_chinese: assetUrl('/assets/zones/south_chinese.webp'),
  islamic: assetUrl('/assets/zones/islamic.webp'),
  indian: assetUrl('/assets/zones/indian.webp'),
  japanese: assetUrl('/assets/zones/japanese.webp'),
  southeast: assetUrl('/assets/zones/southeast.webp'),
  west_european: assetUrl('/assets/zones/west_european.webp'),
  east_european: assetUrl('/assets/zones/east_european.webp'),
  byzantine: assetUrl('/assets/zones/byzantine.webp'),
  egyptian: assetUrl('/assets/zones/egyptian.webp'),
  north_european: assetUrl('/assets/zones/north_european.webp'),
  korean: assetUrl('/assets/zones/korean.webp'),
  // v11: 西非圈專屬分區貼圖（薩赫勒稀樹草原、尼日河支流；風格 E/F 已自選單隱藏）。
  west_african: assetUrl('/assets/zones/west_african.webp'),
};

/** 合成時分區貼圖疊在底圖上的透明度（底圖地理資訊仍透出）。 */
export const STYLE_E_ZONE_ALPHA = 0.5;
/** 合成時分區遮罩的高斯模糊半徑（512 寬遮罩上的 px，約每側 3–5 格）。 */
export const STYLE_E_ZONE_MASK_BLUR_PX = 8;
/** 合成總貼圖尺寸（遊戲載入時放大到 4096 繪製）。 */
export const STYLE_E_COMPOSITE_WIDTH = 2048;
export const STYLE_E_COMPOSITE_HEIGHT = 1152;

/**
 * 道路端點收縮（風格 E 道路接合修正）。
 *
 * 道路本來畫成格心到格心直線，經過城市／設施格時會鑽進石座底下、
 * 看起來從圖下面穿過斷掉；改為在城市格收進城牆底環邊緣
 * （`CITY_ROAD_END_RADIUS`）、在設施格收進平鋪圖外緣
 * （`IMPROVEMENT_ROAD_END_RADIUS`，2026-12-21 無縫修正後設施
 * 已無小石座、圖直接平鋪地面），道路接到建築地塊邊緣、
 * 不鑽進建築底下；去背後的立牌透明處則讓出身後的道路。
 * 兩端收縮量各自指定；線段太短（小於兩端收縮量之和）時收至中點、
 * 不反向；零長度線段原樣回傳。
 */
export interface ShortenedSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export function shortenRoadSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  pullApx: number,
  pullBpx: number,
): ShortenedSegment {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len <= 0) return { ax, ay, bx, by };
  const ux = dx / len;
  const uy = dy / len;
  // 兩端收縮量之和超過線長時，各收一半、在中點會合，不反向。
  const pullA = Math.min(Math.max(0, pullApx), len / 2);
  const pullB = Math.min(Math.max(0, pullBpx), len - pullA);
  return {
    ax: ax + ux * pullA,
    ay: ay + uy * pullA,
    bx: bx - ux * pullB,
    by: by - uy * pullB,
  };
}

/** 城市道路端點收到的半徑（世界單位）：城牆底環外緣 1.68。 */
export const CITY_ROAD_END_RADIUS = 1.68;
/** 設施道路端點收到的半徑（世界單位）：平鋪圖外緣 1.1（圖寬 2.2 的一半）。 */
export const IMPROVEMENT_ROAD_END_RADIUS = 1.1;

/** 世界單位半徑換算成覆蓋貼圖上的 px（覆蓋貼圖寬 texWidth 對應世界寬 worldWidth）。 */
export function roadPullbackPx(radiusWorldUnits: number, texWidth: number, worldWidth: number): number {
  if (worldWidth <= 0) return 0;
  return (radiusWorldUnits * texWidth) / worldWidth;
}
