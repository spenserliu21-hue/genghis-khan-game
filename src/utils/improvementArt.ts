import { IMPROVEMENT_ART } from '../data/assets';
import type { ImprovementType } from '../types/game';

/**
 * 設施 3D 貼圖載入快取（9 種可建設施）。
 *
 * 3D 地圖（ThreeMapCanvas）的設施本體用整張圖做看板
 *（見 src/utils/improvementBoard.ts）。與 cultureArt.ts 同一模式：
 * 兩邊共用同一份圖片快取；載入中或載入失敗時回傳 null，
 * 呼叫端回退到備援畫面，絕不讓地圖空白或報錯。
 * 測試環境（node，無 Image）下所有查詢皆回傳 null，不拋錯。
 */

export type ImprovementArtType = Exclude<ImprovementType, 'none'>;

type ArtStatus = 'loading' | 'ready' | 'failed';

interface ArtEntry {
  img: HTMLImageElement | null;
  status: ArtStatus;
}

const cache = new Map<ImprovementArtType, ArtEntry>();
const listeners = new Set<() => void>();

function hasImage(): boolean {
  return typeof Image !== 'undefined';
}

function notify(): void {
  listeners.forEach((fn) => fn());
}

/** 開始載入某設施的貼圖（已載入／載入中者不重複觸發）。 */
export function ensureImprovementArt(type: ImprovementArtType): void {
  if (!hasImage() || cache.has(type)) return;
  const img = new Image();
  const entry: ArtEntry = { img, status: 'loading' };
  cache.set(type, entry);
  img.onload = () => {
    entry.status = 'ready';
    notify();
  };
  img.onerror = () => {
    entry.status = 'failed';
    notify();
  };
  img.src = IMPROVEMENT_ART[type];
}

/** 預載全部 9 種設施貼圖；任一張載入完成或失敗時呼叫 onChange（供畫面重繪）。 */
export function preloadImprovementArt(onChange?: () => void): void {
  if (onChange) listeners.add(onChange);
  (Object.keys(IMPROVEMENT_ART) as ImprovementArtType[]).forEach((id) =>
    ensureImprovementArt(id),
  );
}

/** 移除 preloadImprovementArt 註冊的回呼（元件卸載時用）。 */
export function removeImprovementArtListener(onChange: () => void): void {
  listeners.delete(onChange);
}

export function isImprovementArtReady(type: ImprovementArtType): boolean {
  return cache.get(type)?.status === 'ready';
}

export function isImprovementArtFailed(type: ImprovementArtType): boolean {
  return cache.get(type)?.status === 'failed';
}

/** 已載入完成的原始圖片；未完成或失敗時回傳 null（呼叫端用備援）。 */
export function getImprovementArtImage(type: ImprovementArtType): HTMLImageElement | null {
  const entry = cache.get(type);
  if (!entry || entry.status !== 'ready' || !entry.img) return null;
  return entry.img;
}

/** 供測試／除錯：目前快取狀態一覽。 */
export function getImprovementArtStatus(): Record<ImprovementArtType, ArtStatus | 'unstarted'> {
  const out = {} as Record<ImprovementArtType, ArtStatus | 'unstarted'>;
  (Object.keys(IMPROVEMENT_ART) as ImprovementArtType[]).forEach((id) => {
    out[id] = cache.get(id)?.status ?? 'unstarted';
  });
  return out;
}
