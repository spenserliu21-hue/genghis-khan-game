import type { CultureId, ImprovementType } from '../types/game';
import { hexKey } from './hex';
import type { ImprovementArtVariant } from './improvementArt';

/**
 * 3D 地圖設施本體（設施圖平鋪地面）。
 *
 * 設施本體不再是程式拼裝的幾何模型，也不再是朝向鏡頭的立牌，
 * 而是一張設施圖平貼在格子地面上（與地同一平面，像城市地面文
 * 化圖一樣）。從地圖上看，農田就是麥田圖、牧場就是綿羊圖，依此
 * 類推；設施名稱在點選後左側資訊面板看，地圖上不另掛名牌。
 * 平鋪沒有立牌邊緣，圖的地面和腳下的地形是同一平面，去背羽化
 * 後的邊緣直接融進地形（2026-12-21 無縫修正）。
 *
 * 點選某設施格子時，整張圖才以立牌形式彈出放大
 * IMPROVEMENT_BOARD_SELECTED_ZOOM 倍（同一張圖，不另生第二張）
 * ＋一圈細選取環；取消選取時立牌與選取環收起，只留地面圖。
 * 立牌是 Sprite，永遠朝向鏡頭；只掛在 improvementsGroup，從不
 * 進入拾取 raycast（ThreeMapCanvas 的 getRaycastHit 只對
 * terrainMesh 做 intersectObject），所以放大後也不會擋住格子點擊。
 *
 * 圖片載入前先用擁有者勢力色＋設施名的備援畫布，絕不留空白；
 * 圖片載好後（improvementArtTick 變化）重建效果會換成正式圖。
 */

export type ImprovementArtType = Exclude<ImprovementType, 'none'>;

/** 看板底邊寬（世界單位）；設施比城市小一圈。平鋪地面圖與彈出立牌共用此寬。 */
export const IMPROVEMENT_BOARD_BASE_SIZE = 2.2;
/** 點選設施時整體放大倍率（與城市立牌相同）。 */
export const IMPROVEMENT_BOARD_SELECTED_ZOOM = 2.5;
/** 彈出立牌底部離地高度（世界單位）：底邊略高於地面，避免貼進地形。 */
export const IMPROVEMENT_BOARD_BASE_LIFT = 0.35;
/** 平鋪地面圖離地高度（世界單位）：剛好浮在地形之上、不被地形起伏吃掉邊緣。 */
export const IMPROVEMENT_GROUND_LIFT = 0.12;

/** 平鋪地面圖的離地 Y：地形中心高度＋LIFT。 */
export function getImprovementGroundY(wy: number): number {
  return wy + IMPROVEMENT_GROUND_LIFT;
}

/** 點選／未選取時的看板邊長。 */
export function getImprovementBoardSize(selected: boolean): number {
  return selected
    ? IMPROVEMENT_BOARD_BASE_SIZE * IMPROVEMENT_BOARD_SELECTED_ZOOM
    : IMPROVEMENT_BOARD_BASE_SIZE;
}

/** 看板中心離地高度：底邊＝地面＋BASE_LIFT。 */
export function getImprovementBoardCenterY(size: number): number {
  return size / 2 + IMPROVEMENT_BOARD_BASE_LIFT;
}

/** 該設施是否被點選（selectedHexKey 對上該設施格子）。 */
export function isImprovementSelected(
  selectedHexKey: string | null,
  col: number,
  row: number,
): boolean {
  if (!selectedHexKey) return false;
  return selectedHexKey === hexKey(col, row);
}

/**
 * 看板紋理快取鍵：設施種類＋擁有者勢力色；'single' 版本（風格 F）
 * 另加前綴與場景版區分，'scene'（預設）維持舊鍵格式不變；
 * 有文化 id 時再加文化段（按文化分版擴充口），同一設施在不同
 * 文化圈有各自的快取紋理，農田不帶文化（呼叫端已用
 * getImprovementCultureId 排除）。
 */
export function getImprovementBoardTextureKey(
  type: ImprovementArtType,
  ownerColor: string,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): string {
  if (variant === 'scene') return `${type}|${ownerColor}`;
  return cultureId
    ? `${variant}|${cultureId}|${type}|${ownerColor}`
    : `${variant}|${type}|${ownerColor}`;
}

/**
 * 把設施圖畫成一張正方形看板畫布（800×800），不帶任何邊框。
 * img 為 null（圖片尚未載入）時畫勢力色圓＋設施名備援；
 * 無 document（node 測試環境）時回傳 null。
 *
 * 無縫原則（2026-12-21 實機回報：看板外圍的邊線看得到）：
 * 畫布上不畫任何邊框圓環——去背圖本身已是圓形羽化透明，
 * 任何描邊都會重新框出貼紙邊；選取提示改由獨立的選取環
 * Sprite（cityBoard.ts 的 buildSelectionRingCanvas）另外掛上，
 * 只在點選時出現。
 */
export function buildImprovementBoardCanvas(
  img: HTMLImageElement | null,
  ownerColor: string,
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
    // 圖片尚未載入：勢力色圓＋設施名，絕不留空白。
    ctx.fillStyle = ownerColor;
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
