import type { CultureId } from '../types/game';
import { hexKey } from './hex';

/**
 * 3D 地圖城市本體（文化圖＋城牆城門）。
 *
 * 城市本體＝石質底座＋城牆＋城門＋貼在地面主體上的文化圖：
 * 城牆（石環＋城門樓＋瞭望塔，程式幾何）讓城市一眼看得出是
 * 城市——蒙古城市（哈拉和林）也一樣，不能只剩一張平面圖；
 * 文化圖以圓形徽章貼在城內的地面主體上，是城市的主視覺。
 * 兩者結合、不互相遮掉；名牌（城市名 Lv.）保留在上方。
 *
 * 點選某城市格子時，整張文化圖以立牌形式彈出放大
 * CITY_BOARD_SELECTED_ZOOM 倍（同一張圖，不另生第二張）；
 * 取消選取時立牌收起，只留城牆＋地面圖。立牌是 Sprite，
 * 永遠朝向鏡頭；只掛在 citiesGroup，從不進入拾取 raycast
 *（ThreeMapCanvas 的 getRaycastHit 只對 terrainMesh 做
 * intersectObject），所以放大後也不會擋住格子點擊。
 *
 * 圖片載入前地面先用勢力色圓盤備援，絕不留空白；
 * 圖片載好後（cultureArtTick 變化）重建效果會換成正式圖。
 */

/** 城市看板底邊寬（世界單位，城市 Lv.1 時）；每升 1 級加寬 0.15。 */
export const CITY_BOARD_BASE_SIZE = 2.6;
export const CITY_BOARD_SIZE_PER_LEVEL = 0.15;
/** 點選城市時彈出立牌的放大倍率。 */
export const CITY_BOARD_SELECTED_ZOOM = 2.5;
/** 彈出立牌底部離地高度（世界單位）：底邊高出城牆，不被城牆遮住。 */
export const CITY_BOARD_BASE_LIFT = 0.7;
/** 城牆環半徑（世界單位）與高度。 */
export const CITY_WALL_RADIUS = 1.5;
export const CITY_WALL_HEIGHT = 0.5;
/** 地面文化圖圓盤直徑（世界單位）：收在城牆環內。 */
export const CITY_GROUND_ART_SIZE = 2.5;

/** 城市等級（1–5）對應的彈出立牌邊長；未選取時不彈出。 */
export function getCityBoardSize(cityScale: number, selected: boolean): number {
  const clamped = Math.max(1, Math.min(5, Math.floor(cityScale)));
  const size = CITY_BOARD_BASE_SIZE + CITY_BOARD_SIZE_PER_LEVEL * clamped;
  return selected ? size * CITY_BOARD_SELECTED_ZOOM : size;
}

/** 彈出立牌是否顯示：只有點選該城格子時才彈出。 */
export function shouldShowCityBoard(selected: boolean): boolean {
  return selected;
}

/** 彈出立牌中心離地高度：底邊＝地面＋BASE_LIFT。 */
export function getCityBoardCenterY(size: number): number {
  return size / 2 + CITY_BOARD_BASE_LIFT;
}

/** 名牌離地高度：永遠在彈出立牌頂端之上 0.7。 */
export function getCityBoardLabelY(size: number): number {
  return size + CITY_BOARD_BASE_LIFT + CITY_LABEL_CLEARANCE_ABOVE_BOARD;
}

/** 名牌與立牌頂端之間的固定淨空（世界單位）。 */
export const CITY_LABEL_CLEARANCE_ABOVE_BOARD = 0.7;
/**
 * 未選取時名牌的離地高度（世界單位）：城牆上方再抬高。
 * 取 3.1 是因為舊版鄰格設施立牌頂端約 2.55（底邊寬 2.2＋底邊離地
 * 0.35），名牌若只放 2.4 會被鄰格設施圖壓住（2026-12-21 截圖
 * 問題：和林名牌壓到農田圖）；3.1 留出 0.55 淨空。2026-12-21
 * 無縫修正後設施已改平鋪（頂端約 0.12），3.1 仍保留、淨空更大。
 */
export const CITY_LABEL_BASE_Y = 3.1;

/**
 * 名牌離地高度（世界單位）：點選時在放大立牌頂端之上固定淨空，
 * 立牌彈出跟著抬高、不壓圖；未選取時為 CITY_LABEL_BASE_Y。
 */
export function getCityLabelY(size: number, selected: boolean): number {
  return selected ? getCityBoardLabelY(size) : CITY_LABEL_BASE_Y;
}

/** 選取環相對立牌邊長的放大餘量（世界單位）：環剛好套住立牌外緣。 */
export const SELECTION_RING_MARGIN = 0.2;

/** 選取環邊長：立牌邊長＋餘量，套住整張立牌圖。 */
export function getSelectionRingSize(boardSize: number): number {
  return boardSize + SELECTION_RING_MARGIN;
}
export function isCitySelected(
  selectedHexKey: string | null,
  col: number,
  row: number,
): boolean {
  if (!selectedHexKey) return false;
  return selectedHexKey === hexKey(col, row);
}

/** 看板紋理快取鍵：文化＋勢力色。 */
export function getCityBoardTextureKey(culture: CultureId, factionColor: string): string {
  return `${culture}|${factionColor}`;
}

/**
 * 把文化圖畫成一張正方形看板畫布（800×800），不帶任何邊框。
 * img 為 null（圖片尚未載入）時畫勢力色圓＋城市名備援；
 * 無 document（node 測試環境）時回傳 null。
 *
 * 無縫原則（2026-12-21 實機回報：看板外圍的邊線看得到）：
 * 畫布上不畫任何邊框圓環——去背圖本身已是圓形羽化透明，
 * 任何描邊都會重新框出貼紙邊；選取提示改由獨立的選取環
 * Sprite（buildSelectionRingCanvas）另外掛上，只在點選時出現。
 * 地面文化徽章本來就是圓形裁切，不受影響。
 */
export function buildCityBoardCanvas(
  img: HTMLImageElement | null,
  factionColor: string,
  fallbackLabel: string,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const S = 800;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (img) {
    ctx.drawImage(img, 0, 0, S, S);
  } else {
    // 圖片尚未載入：勢力色圓＋城市名，絕不留空白。
    ctx.fillStyle = factionColor;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff6df';
    ctx.font = '700 110px "Noto Serif TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackLabel, S / 2, S / 2);
  }
  // 不畫邊框：邊框是 2026-12-21 實機截圖邊線的來源，見上方說明。
  return canvas;
}

/**
 * 選取環畫布（256×256，透明底＋一圈細環）：只在點選城市／設施
 * 立牌時，另外以 Sprite 掛在立牌外緣當作選取提示。環本身不帶
 * 圖片、不進紋理快取鍵，圖片紋理永遠無邊框；無 document 時回傳 null。
 */
export function buildSelectionRingCanvas(color: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
  ctx.stroke();
  return canvas;
}
