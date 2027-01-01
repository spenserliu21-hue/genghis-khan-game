import type { CultureId } from '../types/game';
import { assetUrl } from './assetPath';

/** 全部 14 文化圈與寢宮之 16:9 寫實宴會場景靜態圖路徑（1280×720 WebP）。
 * 目前已產出 9 大核心場景（蒙古、華北、華南、伊斯蘭、印度、日本、西歐、西非、寢宮），
 * 其餘 6 文化圈共用最相近的核心場景圖，待日後補圖時可直接替換對應路徑。 */
export const BANQUET_SCENE_URLS: Record<CultureId, string> = {
  mongol: assetUrl('/assets/banquet/scenes/mongol.webp'),
  north_chinese: assetUrl('/assets/banquet/scenes/north_chinese.webp'),
  south_chinese: assetUrl('/assets/banquet/scenes/south_chinese.webp'),
  islamic: assetUrl('/assets/banquet/scenes/islamic.webp'),
  indian: assetUrl('/assets/banquet/scenes/indian.webp'),
  japanese: assetUrl('/assets/banquet/scenes/japanese.webp'),
  southeast: assetUrl('/assets/banquet/scenes/indian.webp'),
  west_european: assetUrl('/assets/banquet/scenes/west_european.webp'),
  east_european: assetUrl('/assets/banquet/scenes/west_european.webp'),
  byzantine: assetUrl('/assets/banquet/scenes/islamic.webp'),
  egyptian: assetUrl('/assets/banquet/scenes/islamic.webp'),
  north_european: assetUrl('/assets/banquet/scenes/west_european.webp'),
  korean: assetUrl('/assets/banquet/scenes/north_chinese.webp'),
  // v11: 西非圈專屬場景（泥磚宮殿夜宴、griot 史詩）。
  west_african: assetUrl('/assets/banquet/scenes/west_african.webp'),
};

export const BANQUET_BEDCHAMBER_SCENE_URL = assetUrl('/assets/banquet/scenes/bedchamber.webp');

/** 場景底圖載入失敗時的相近核心文化回退表。 */
export const BANQUET_SCENE_FALLBACK_CULTURE: Record<CultureId, CultureId> = {
  mongol: 'mongol',
  north_chinese: 'north_chinese',
  south_chinese: 'south_chinese',
  islamic: 'islamic',
  indian: 'indian',
  japanese: 'japanese',
  southeast: 'indian',
  west_european: 'west_european',
  east_european: 'west_european',
  byzantine: 'islamic',
  egyptian: 'islamic',
  north_european: 'west_european',
  korean: 'north_chinese',
  west_african: 'west_african',
};

export function getBanquetSceneImageUrl(culture: CultureId): string {
  return BANQUET_SCENE_URLS[culture] ?? BANQUET_SCENE_URLS.mongol;
}

export function getBanquetSceneVideoCandidates(culture: CultureId | 'bedchamber'): string[] {
  return [
    assetUrl(`/assets/banquet/videos/${culture}.mp4`),
    assetUrl(`/assets/banquet/videos/${culture}.webm`),
  ];
}

export type ConsortVideoState = 'idle' | 'talk' | 'blush';

/**
 * 方案 C：后妃影片槽候選順序
 * 1. /assets/consorts/videos/${consortId}_${state}.mp4|.webm
 * 2. /assets/consorts/videos/${consortId}.mp4|.webm
 * 3. (若有提供姓名) /assets/consorts/videos/${consortName}_${state}.mp4|.webm 與 ${consortName}.mp4|.webm
 */
export function getConsortVideoCandidates(
  consortId: string,
  state: ConsortVideoState,
  consortName?: string
): string[] {
  const candidates: string[] = [
    assetUrl(`/assets/consorts/videos/${consortId}_${state}.mp4`),
    assetUrl(`/assets/consorts/videos/${consortId}_${state}.webm`),
    assetUrl(`/assets/consorts/videos/${consortId}.mp4`),
    assetUrl(`/assets/consorts/videos/${consortId}.webm`),
  ];
  const trimmedName = consortName?.trim();
  if (trimmedName) {
    candidates.push(
      assetUrl(`/assets/consorts/videos/${trimmedName}_${state}.mp4`),
      assetUrl(`/assets/consorts/videos/${trimmedName}_${state}.webm`),
      assetUrl(`/assets/consorts/videos/${trimmedName}.mp4`),
      assetUrl(`/assets/consorts/videos/${trimmedName}.webm`)
    );
  }
  return candidates;
}

const videoAvailabilityCache = new Map<string, boolean>();

/** 供測試重設快取用 */
export function clearBanquetVideoProbeCache(): void {
  videoAvailabilityCache.clear();
}

/**
 * 探測候選影片清單中第一個實際可用的影片 URL。
 * 同時檢查 `res.ok` 與 `Content-Type` 以 `video/` 開頭，
 * 避免 Vite SPA fallback 對不存在路徑回傳 200 `text/html` 造成壞掉的 `<video>`。
 */
export async function probeFirstAvailableVideoUrl(candidates: string[]): Promise<string | null> {
  if (typeof fetch !== 'function' || candidates.length === 0) return null;

  for (const url of candidates) {
    const cached = videoAvailabilityCache.get(url);
    if (cached === true) return url;
    if (cached === false) continue;

    try {
      const res = await fetch(url, { method: 'HEAD' });
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      const valid = res.ok && contentType.startsWith('video/');
      videoAvailabilityCache.set(url, valid);
      if (valid) return url;
    } catch {
      videoAvailabilityCache.set(url, false);
    }
  }
  return null;
}
