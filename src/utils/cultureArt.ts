import { CULTURE_ART } from '../data/assets';
import type { CultureId } from '../types/game';

/**
 * 文化圈 3D 貼圖載入與圓形徽章快取（Phase 3B-14）。
 *
 * - 2D 地圖（HexMapCanvas）用圓形裁切的徽章版；
 * - 3D 地圖（ThreeMapCanvas）的城市本體用整張圖做看板
 *   （見 src/utils/cityBoard.ts），不再掛小圓形徽章。
 * 兩邊共用同一份圖片快取；載入中或載入失敗時，回傳 null，
 * 呼叫端回退到備援畫面，絕不讓地圖空白或報錯。
 * - 測試環境（node，無 Image）下所有查詢皆回傳 null，不拋錯。
 */

type ArtStatus = 'loading' | 'ready' | 'failed';

interface ArtEntry {
  img: HTMLImageElement | null;
  status: ArtStatus;
}

const cache = new Map<CultureId, ArtEntry>();
const medallionCache = new Map<string, HTMLCanvasElement>();
const listeners = new Set<() => void>();

function hasImage(): boolean {
  return typeof Image !== 'undefined';
}

function notify(): void {
  listeners.forEach((fn) => fn());
}

/** 開始載入某文化圈的貼圖（已載入／載入中者不重複觸發）。 */
export function ensureCultureArt(culture: CultureId): void {
  if (!hasImage() || cache.has(culture)) return;
  const img = new Image();
  const entry: ArtEntry = { img, status: 'loading' };
  cache.set(culture, entry);
  img.onload = () => {
    entry.status = 'ready';
    notify();
  };
  img.onerror = () => {
    entry.status = 'failed';
    notify();
  };
  img.src = CULTURE_ART[culture];
}

/** 預載全部十三圈貼圖；任一張載入完成或失敗時呼叫 onChange（供畫面重繪）。 */
export function preloadCultureArt(onChange?: () => void): void {
  if (onChange) listeners.add(onChange);
  (Object.keys(CULTURE_ART) as CultureId[]).forEach((id) => ensureCultureArt(id));
}

/** 移除 preloadCultureArt 註冊的回呼（元件卸載時用）。 */
export function removeCultureArtListener(onChange: () => void): void {
  listeners.delete(onChange);
}

export function isCultureArtReady(culture: CultureId): boolean {
  return cache.get(culture)?.status === 'ready';
}

export function isCultureArtFailed(culture: CultureId): boolean {
  return cache.get(culture)?.status === 'failed';
}

/** 已載入完成的原始圖片；未完成或失敗時回傳 null（呼叫端用備援）。 */
export function getCultureArtImage(culture: CultureId): HTMLImageElement | null {
  const entry = cache.get(culture);
  if (!entry || entry.status !== 'ready' || !entry.img) return null;
  return entry.img;
}

/**
 * 圓形裁切的文化徽章（透明底 canvas，size 為邊長 px）。
 * 原圖是方形羊皮紙底圖，圓形裁切只取中央六角格建築本體，
 * 貼在地圖上不會帶出方形羊皮紙邊角。
 * 圖片未就緒時回傳 null。
 */
export function getCultureArtMedallion(culture: CultureId, size = 256): HTMLCanvasElement | null {
  const key = `${culture}|${size}`;
  const cached = medallionCache.get(key);
  if (cached) return cached;
  const img = getCultureArtImage(culture);
  if (!img || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.clip();
  // 中央六角格約佔畫面 88%，取中央 86% 區域放大填滿圓形
  const crop = img.naturalWidth * 0.07;
  const side = img.naturalWidth - crop * 2;
  ctx.drawImage(img, crop, crop, side, side, 0, 0, size, size);
  ctx.restore();
  medallionCache.set(key, canvas);
  return canvas;
}

/** 供測試／除錯：目前快取狀態一覽。 */
export function getCultureArtStatus(): Record<CultureId, ArtStatus | 'unstarted'> {
  const out = {} as Record<CultureId, ArtStatus | 'unstarted'>;
  (Object.keys(CULTURE_ART) as CultureId[]).forEach((id) => {
    out[id] = cache.get(id)?.status ?? 'unstarted';
  });
  return out;
}
