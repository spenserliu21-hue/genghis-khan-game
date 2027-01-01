import {
  CONSORT_DATABASE,
  CONSORT_DATABASE_BY_ID,
  type ConsortDatabaseEntry,
} from '../data/consortDatabase';
import type { ConsortTendency } from '../types/game';
import { assetUrl } from './assetPath';

const CONSORT_OVERRIDES_KEY = 'eurasia_conquest_consort_overrides_v1';

export interface ConsortOverride {
  portraitDataUrl?: string;
  name?: string;
  title?: string;
  tendency?: ConsortTendency;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadConsortOverrides(): Record<string, ConsortOverride> {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(CONSORT_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ConsortOverride>) : {};
  } catch {
    return {};
  }
}

function persistOverrides(map: Record<string, ConsortOverride>): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CONSORT_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // 忽略容量不足或無痕模式錯誤
  }
}

export function saveConsortOverride(
  consortId: string,
  patch: ConsortOverride
): Record<string, ConsortOverride> {
  const current = loadConsortOverrides();
  const merged: ConsortOverride = {
    ...(current[consortId] ?? {}),
    ...patch,
  };
  // 清除空字串欄位
  if (!merged.portraitDataUrl) delete merged.portraitDataUrl;
  if (!merged.name?.trim()) delete merged.name;
  else merged.name = merged.name.trim();
  if (!merged.title?.trim()) delete merged.title;
  else merged.title = merged.title.trim();

  const next = { ...current };
  if (Object.keys(merged).length === 0) {
    delete next[consortId];
  } else {
    next[consortId] = merged;
  }
  persistOverrides(next);
  return next;
}

export function clearConsortOverride(consortId: string): Record<string, ConsortOverride> {
  const current = loadConsortOverrides();
  if (!(consortId in current)) return current;
  const next = { ...current };
  delete next[consortId];
  persistOverrides(next);
  return next;
}

export function clearAllConsortOverrides(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(CONSORT_OVERRIDES_KEY);
  } catch {
    // ignore
  }
}

const CONSORT_DATABASE_BY_NAME = new Map<string, ConsortDatabaseEntry>(
  CONSORT_DATABASE.map((entry) => [entry.name, entry])
);

function findConsortDbEntry(
  consortId: string,
  fallbackName?: string
): ConsortDatabaseEntry | undefined {
  const byId = CONSORT_DATABASE_BY_ID.get(consortId);
  if (byId) return byId;
  if (fallbackName) return CONSORT_DATABASE_BY_NAME.get(fallbackName);
  return undefined;
}

/**
 * 解析后妃照片 URL：優先回傳使用者上傳更新的自訂照片，其次資料庫實體照片檔，最後回退傳入 URL。
 * 若舊存檔殘留非標準 id，會自動以姓名對應回 320 位后妃資料庫。
 */
export function resolveConsortPortraitUrl(
  consortId: string,
  fallbackUrl?: string,
  fallbackName?: string
): string {
  const overrides = loadConsortOverrides();
  const directOv = overrides[consortId];
  if (directOv?.portraitDataUrl) return directOv.portraitDataUrl;
  const entry = findConsortDbEntry(consortId, fallbackName);
  if (entry) {
    const entryOv = overrides[entry.id];
    if (entryOv?.portraitDataUrl) return entryOv.portraitDataUrl;
    if (entry.portraitUrl) return entry.portraitUrl;
  }
  return fallbackUrl ?? assetUrl('/assets/consorts/consort_001.svg');
}

export function resolveConsortDisplay<
  T extends {
    id: string;
    name: string;
    title?: string;
    portraitUrl?: string;
    tendency?: ConsortTendency;
  },
>(consort: T): T {
  const overrides = loadConsortOverrides();
  const entry = findConsortDbEntry(consort.id, consort.name);
  const ov = overrides[consort.id] ?? (entry ? overrides[entry.id] : undefined);
  return {
    ...consort,
    name: ov?.name ?? consort.name,
    title: ov?.title ?? consort.title ?? entry?.title,
    tendency: ov?.tendency ?? consort.tendency ?? entry?.tendency,
    portraitUrl: ov?.portraitDataUrl ?? entry?.portraitUrl ?? consort.portraitUrl,
  };
}

export type MergedConsortDatabaseEntry = ConsortDatabaseEntry & {
  hasCustomPhoto: boolean;
  hasCustomMeta: boolean;
};

export function getMergedConsortDatabase(): MergedConsortDatabaseEntry[] {
  const overrides = loadConsortOverrides();
  return CONSORT_DATABASE.map((entry) => {
    const ov = overrides[entry.id];
    return {
      ...entry,
      name: ov?.name ?? entry.name,
      title: ov?.title ?? entry.title,
      tendency: ov?.tendency ?? entry.tendency,
      portraitUrl: ov?.portraitDataUrl ?? entry.portraitUrl,
      hasCustomPhoto: Boolean(ov?.portraitDataUrl),
      hasCustomMeta: Boolean(ov?.name || ov?.title || ov?.tendency),
    };
  });
}

export function exportConsortOverridesJson(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      overrides: loadConsortOverrides(),
    },
    null,
    2
  );
}

export function importConsortOverridesJson(
  raw: string
): { ok: boolean; count: number; error?: string } {
  try {
    const parsed = JSON.parse(raw);
    const data = parsed?.overrides && typeof parsed.overrides === 'object'
      ? parsed.overrides
      : parsed;
    if (!data || typeof data !== 'object') {
      return { ok: false, count: 0, error: '檔案格式錯誤。' };
    }
    const next: Record<string, ConsortOverride> = {};
    let count = 0;
    for (const [id, ov] of Object.entries(data as Record<string, ConsortOverride>)) {
      if (!CONSORT_DATABASE_BY_ID.has(id) || !ov || typeof ov !== 'object') continue;
      next[id] = {
        ...(typeof ov.portraitDataUrl === 'string' && ov.portraitDataUrl.startsWith('data:image/')
          ? { portraitDataUrl: ov.portraitDataUrl }
          : {}),
        ...(typeof ov.name === 'string' && ov.name.trim() ? { name: ov.name.trim() } : {}),
        ...(typeof ov.title === 'string' && ov.title.trim() ? { title: ov.title.trim() } : {}),
        ...(typeof ov.tendency === 'string' ? { tendency: ov.tendency as ConsortTendency } : {}),
      };
      if (Object.keys(next[id]).length > 0) count++;
    }
    persistOverrides(next);
    return { ok: true, count };
  } catch {
    return { ok: false, count: 0, error: '無法解析 JSON 檔案。' };
  }
}

/**
 * 將使用者選擇的照片檔案縮放並轉為 JPEG Data URL，方便更新並儲存於本地資料庫。
 */
export function resizeImageFileToDataUrl(
  file: File,
  maxSize = 256
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('不支援的圖片格式'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('無法建立畫布'));
          return;
        }
        // 中央裁切為正方形
        const srcSize = Math.min(img.width, img.height);
        const sx = (img.width - srcSize) / 2;
        const sy = (img.height - srcSize) / 2;
        ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, maxSize, maxSize);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
