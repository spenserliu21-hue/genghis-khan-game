import { IMPROVEMENT_ART, IMPROVEMENT_ART_STYLE_F } from '../data/assets';
import type { CultureId, ImprovementType, MapStyleId } from '../types/game';
import { assetUrl } from './assetPath';

/**
 * 設施 3D 貼圖載入快取（9 種可建設施）。
 *
 * 3D 地圖（ThreeMapCanvas）的設施本體用整張圖做看板
 *（見 src/utils/improvementBoard.ts）。與 cultureArt.ts 同一模式：
 * 兩邊共用同一份圖片快取；載入中或載入失敗時回傳 null，
 * 呼叫端回退到備援畫面，絕不讓地圖空白或報錯。
 * 測試環境（node，無 Image）下所有查詢皆回傳 null，不拋錯。
 *
 * 風格 F（2026-12-21 v9 追加）：設施圖按地圖風格切換。
 * variant 'scene'（預設，風格 A–E）用 IMPROVEMENT_ART（場景式設施圖）；
 * variant 'single'（風格 F）用 IMPROVEMENT_ART_STYLE_F（單棟大型
 * 建築圖；農田沿用共用的 farm.webp）。快取鍵包含 variant，
 * 兩組圖互不干擾；切換風格時設施同步 effect（已依賴 state.mapStyle）
 * 會重建看板，預載時兩組都預載、切換無等待。
 *
 * 按文化分版（2026-12-21 v9 完成 13 文化，2027-01-01 v10 補齊
 * 第 14 個西非圈）：風格 F 單棟圖按文化圈分 8 種設施 × 14 個文化＝112 張，
 * 路徑 `public/assets/improvements/f/<文化 id>/<設施>.webp`
 *（農田除外，永遠用共用麥田圖）；風格 D/G/H 用
 * `public/assets/improvements/d/<文化 id>/<設施>.webp`，9 種設施
 *（含農田）× 14 文化＝126 張。查圖邏輯：
 * `getImprovementArtPath(type, 'single', cultureId)` 會先指到該文化
 * 的專屬圖，載入失敗（檔案不存在）時 `ensureImprovementArt`
 * 自動退回通用版單棟圖；再失敗才回報 failed、呼叫端用備援畫布。
 * `getImprovementCultureId` 是唯一的農田排除規則集中處
 *（farm 在 'single' 版永遠不帶文化）。
 */

export type ImprovementArtType = Exclude<ImprovementType, 'none'>;

/** 設施圖版本：'scene' 場景式（A/B/C/E）、'single' 單棟建築（F）、'culture_d' 14×9 全文化單棟（D/G/H）。 */
export type ImprovementArtVariant = 'scene' | 'single' | 'culture_d';

type ArtStatus = 'loading' | 'ready' | 'failed';

interface ArtEntry {
  img: HTMLImageElement | null;
  status: ArtStatus;
}

const cache = new Map<string, ArtEntry>();
const listeners = new Set<() => void>();

function hasImage(): boolean {
  return typeof Image !== 'undefined';
}

function notify(): void {
  listeners.forEach((fn) => fn());
}

/** 地圖風格對應的設施圖版本：風格 D/G/H 用 14×9 全文化無縫單棟圖，風格 F 用單棟圖，其餘皆場景圖。 */
export function getImprovementArtVariant(styleId: MapStyleId): ImprovementArtVariant {
  if (styleId === 'style_d' || styleId === 'style_g' || styleId === 'style_h') return 'culture_d';
  return styleId === 'style_f' ? 'single' : 'scene';
}

/**
 * 該設施在該格文化圈下的文化 id（按文化分版擴充口）：
 * 風格 F（'single'）農田不列入按文化分版，永遠回傳 undefined；
 * 風格 D（'culture_d'）全 9 種設施（含農田）皆按文化分版。
 */
export function getImprovementCultureId(
  type: ImprovementArtType,
  cultureId?: CultureId,
  variant: ImprovementArtVariant = 'single',
): CultureId | undefined {
  if (variant !== 'culture_d' && type === 'farm') return undefined;
  return cultureId;
}

/** 風格 D 某文化圈的專屬無縫單棟圖路徑（14 文化 × 9 種設施＝126 張，含農田）。 */
export function getImprovementArtStyleDPath(
  type: ImprovementArtType,
  cultureId: CultureId = 'west_european',
): string {
  return assetUrl(`/assets/improvements/d/${cultureId}/${type}.webp`);
}

/** 風格 F 某文化圈的專屬單棟圖路徑（14 文化 × 8 種設施＝112 張）。 */
export function getImprovementArtCulturePath(
  type: ImprovementArtType,
  cultureId: CultureId,
): string {
  return assetUrl(`/assets/improvements/f/${cultureId}/${type}.webp`);
}

/**
 * 某設施在某版本的圖片路徑（純函式，供測試與除錯）。
 * 查圖順序：'scene' 版一律用場景圖；'culture_d' 版（風格 D）全 9 種
 * 設施（含農田）依文化指到 `/assets/improvements/d/<culture>/<type>.webp`；
 * 'single' 版（風格 F）有文化 id 時先指專屬圖，無文化 id 或農田用通用版。
 */
export function getImprovementArtPath(
  type: ImprovementArtType,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): string {
  if (variant === 'culture_d') {
    return getImprovementArtStyleDPath(type, cultureId ?? 'west_european');
  }
  if (variant === 'single') {
    const culture = getImprovementCultureId(type, cultureId, variant);
    if (culture) return getImprovementArtCulturePath(type, culture);
    return IMPROVEMENT_ART_STYLE_F[type];
  }
  return IMPROVEMENT_ART[type];
}

function cacheKey(
  type: ImprovementArtType,
  variant: ImprovementArtVariant,
  cultureId?: CultureId,
): string {
  const culture = getImprovementCultureId(type, cultureId, variant);
  return `${variant}:${culture ?? 'generic'}:${type}`;
}

/** 開始載入某設施的貼圖（已載入／載入中者不重複觸發）。 */
export function ensureImprovementArt(
  type: ImprovementArtType,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): void {
  if (!hasImage()) return;
  const key = cacheKey(type, variant, cultureId);
  if (cache.has(key)) return;
  const img = new Image();
  const entry: ArtEntry = { img, status: 'loading' };
  cache.set(key, entry);
  // 文化專屬圖不存在時退回預設／通用版（只重試一次）。
  const primaryPath = getImprovementArtPath(type, variant, cultureId);
  const fallbackPath =
    variant === 'culture_d'
      ? cultureId && cultureId !== 'west_european'
        ? getImprovementArtStyleDPath(type, 'west_european')
        : null
      : variant === 'single' && getImprovementCultureId(type, cultureId, variant)
        ? IMPROVEMENT_ART_STYLE_F[type]
        : null;
  let fallbackTried = false;
  img.onload = () => {
    entry.status = 'ready';
    notify();
  };
  img.onerror = () => {
    if (fallbackPath && !fallbackTried) {
      fallbackTried = true;
      img.src = fallbackPath;
      return;
    }
    entry.status = 'failed';
    notify();
  };
  img.src = primaryPath;
}

/** 預載全部 9 種設施貼圖；任一張載入完成或失敗時呼叫 onChange（供畫面重繪）。 */
export function preloadImprovementArt(
  onChange?: () => void,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): void {
  if (onChange) listeners.add(onChange);
  (Object.keys(IMPROVEMENT_ART) as ImprovementArtType[]).forEach((id) =>
    ensureImprovementArt(id, variant, cultureId),
  );
}

/** 移除 preloadImprovementArt 註冊的回呼（元件卸載時用）。 */
export function removeImprovementArtListener(onChange: () => void): void {
  listeners.delete(onChange);
}

export function isImprovementArtReady(
  type: ImprovementArtType,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): boolean {
  return cache.get(cacheKey(type, variant, cultureId))?.status === 'ready';
}

export function isImprovementArtFailed(
  type: ImprovementArtType,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): boolean {
  return cache.get(cacheKey(type, variant, cultureId))?.status === 'failed';
}

/** 已載入完成的原始圖片；未完成或失敗時回傳 null（呼叫端用備援）。 */
export function getImprovementArtImage(
  type: ImprovementArtType,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): HTMLImageElement | null {
  const entry = cache.get(cacheKey(type, variant, cultureId));
  if (!entry || entry.status !== 'ready' || !entry.img) return null;
  return entry.img;
}

/** 供測試／除錯：目前快取狀態一覽。 */
export function getImprovementArtStatus(
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): Record<ImprovementArtType, ArtStatus | 'unstarted'> {
  const out = {} as Record<ImprovementArtType, ArtStatus | 'unstarted'>;
  (Object.keys(IMPROVEMENT_ART) as ImprovementArtType[]).forEach((id) => {
    out[id] = cache.get(cacheKey(id, variant, cultureId))?.status ?? 'unstarted';
  });
  return out;
}
