import type { ImprovementType } from '../types/game';
import { hexKey } from './hex';

/**
 * 3D 地圖設施看板（設施圖設施本體）。
 *
 * 設施本體不再是程式拼裝的幾何模型，而是一面貼著該設施整張
 * 設施圖的看板（THREE.Sprite，永遠朝向鏡頭）＋小石座，坐在
 * 設施格子上。看板本身就是設施：從地圖上看，農田就是麥田圖、
 * 牧場就是綿羊圖，依此類推；設施名稱在點選後左側資訊面板看，
 * 地圖上不另掛名牌。
 *
 * 點選某設施格子時，整面看板放大 IMPROVEMENT_BOARD_SELECTED_ZOOM
 * 倍（同一張圖，不另彈第二張）；取消選取恢復原大小。
 * 看板是 Sprite，只掛在 improvementsGroup，從不進入拾取 raycast
 *（ThreeMapCanvas 的 getRaycastHit 只對 terrainMesh 做
 * intersectObject），所以放大後也不會擋住格子點擊。
 *
 * 圖片載入前先用擁有者勢力色＋設施名的備援畫布，絕不留空白；
 * 圖片載好後（improvementArtTick 變化）重建效果會換成正式圖。
 */

export type ImprovementArtType = Exclude<ImprovementType, 'none'>;

/** 看板底邊寬（世界單位）；設施比城市小一圈。 */
export const IMPROVEMENT_BOARD_BASE_SIZE = 2.2;
/** 點選設施時整體放大倍率（與城市立牌相同）。 */
export const IMPROVEMENT_BOARD_SELECTED_ZOOM = 2.5;
/** 看板底部離地高度（世界單位）：底邊略高於地面，避免貼進地形。 */
export const IMPROVEMENT_BOARD_BASE_LIFT = 0.35;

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

/** 看板紋理快取鍵：設施種類＋擁有者勢力色。 */
export function getImprovementBoardTextureKey(
  type: ImprovementArtType,
  ownerColor: string,
): string {
  return `${type}|${ownerColor}`;
}

/**
 * 把設施圖畫成一張帶擁有者勢力色邊框的正方形看板畫布（800×800）。
 * img 為 null（圖片尚未載入）時畫勢力色圓＋設施名備援；
 * 無 document（node 測試環境）時回傳 null。
 *
 * 邊框為圓形（非方形）：設施圖已去背為圓形羽化透明（風格 E，
 * scripts/deback-style-e.py），方形邊框會把去背的角落重新框成
 * 貼紙；圓形邊框與圓形圖片一致。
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
  // 擁有者勢力色圓形邊框＋內側暗線：歸屬一眼可見，圖片本身不染色。
  ctx.strokeStyle = ownerColor;
  ctx.lineWidth = 30;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(20, 14, 8, 0.55)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 34, 0, Math.PI * 2);
  ctx.stroke();
  return canvas;
}
