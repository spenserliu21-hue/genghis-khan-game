import type { UnitType } from '../types/game';
import { assetUrl } from './assetPath';

/**
 * 3D 地圖單位代表圖（方案 C · 戰棋底座雕像風，12 款細分兵種＋勢力色外框底座）。
 *
 * - 12 張透明去背 512×512 WebP 存於 `public/assets/units/<id>.webp`（底座皆對齊底部 y=496）；
 * - 覆蓋全部 19 種 `UnitType`（工作隊＋18 種武裝部隊）與跨城 `Caravan`（商隊）；
 * - 圖片尚未載入完成或處於 Node 測試環境時，回傳 null，呼叫端安全回退到原有 3D 幾何模型，絕不留空白。
 * - 毒箭弓手暫用通用弓兵雕像（`archer`）；其彩繪立繪見 `public/assets/units/poison_archer.webp`，
 *   由文化典章節點卡片使用。
 */

export type UnitIconId =
  | 'cavalry'
  | 'horse_archer'
  | 'infantry'
  | 'archer'
  | 'samurai'
  | 'elephant'
  | 'camel'
  | 'siege'
  | 'warship'
  | 'assassin'
  | 'worker'
  | 'caravan';

export const UNIT_ICON_IDS: UnitIconId[] = [
  'cavalry',
  'horse_archer',
  'infantry',
  'archer',
  'samurai',
  'elephant',
  'camel',
  'siege',
  'warship',
  'assassin',
  'worker',
  'caravan',
];

export const UNIT_ICON_ART: Record<UnitIconId, string> = {
  cavalry: assetUrl('/assets/units/cavalry.webp'),
  horse_archer: assetUrl('/assets/units/horse_archer.webp'),
  infantry: assetUrl('/assets/units/infantry.webp'),
  archer: assetUrl('/assets/units/archer.webp'),
  samurai: assetUrl('/assets/units/samurai.webp'),
  elephant: assetUrl('/assets/units/elephant.webp'),
  camel: assetUrl('/assets/units/camel.webp'),
  siege: assetUrl('/assets/units/siege.webp'),
  warship: assetUrl('/assets/units/warship.webp'),
  assassin: assetUrl('/assets/units/assassin.webp'),
  worker: assetUrl('/assets/units/worker.webp'),
  caravan: assetUrl('/assets/units/caravan.webp'),
};

const UNIT_TYPE_TO_ICON: Record<UnitType, UnitIconId> = {
  worker: 'worker',
  scout: 'cavalry',
  mongol_light_cav: 'cavalry',
  mongol_horse_archer: 'horse_archer',
  kheshig_guard: 'cavalry',
  chinese_heavy_inf: 'infantry',
  chinese_crossbow: 'archer',
  fire_bomb_squad: 'siege',
  kamakura_samurai: 'samurai',
  indian_war_elephant: 'elephant',
  desert_camel: 'camel',
  islamic_mamluk: 'cavalry',
  poison_archer: 'archer',
  assassin_corps: 'assassin',
  european_pikeman: 'infantry',
  genoese_crossbow: 'archer',
  european_knight: 'cavalry',
  siege_trebuchet: 'siege',
  warship: 'warship',
};

/** 依兵種取得對應的方案 C 戰棋雕像圖 id。 */
export function getUnitIconId(type: UnitType): UnitIconId {
  return UNIT_TYPE_TO_ICON[type] ?? 'cavalry';
}

type ArtStatus = 'loading' | 'ready' | 'failed';

interface ArtEntry {
  img: HTMLImageElement | null;
  status: ArtStatus;
}

const cache = new Map<UnitIconId, ArtEntry>();
const listeners = new Set<() => void>();

function hasImage(): boolean {
  return typeof Image !== 'undefined';
}

function notify(): void {
  listeners.forEach((fn) => fn());
}

/** 開始載入單款單位代表圖（已載入／載入中不重複觸發）。 */
export function ensureUnitArt(iconId: UnitIconId): void {
  if (!hasImage() || cache.has(iconId)) return;
  const img = new Image();
  const entry: ArtEntry = { img, status: 'loading' };
  cache.set(iconId, entry);
  img.onload = () => {
    entry.status = 'ready';
    notify();
  };
  img.onerror = () => {
    entry.status = 'failed';
    notify();
  };
  img.src = UNIT_ICON_ART[iconId];
}

/** 預載全部 12 款單位代表圖；任一張完成或失敗時呼叫 onChange 觸發畫面重建。 */
export function preloadUnitArt(onChange?: () => void): void {
  if (onChange) listeners.add(onChange);
  UNIT_ICON_IDS.forEach((id) => ensureUnitArt(id));
}

export function removeUnitArtListener(onChange: () => void): void {
  listeners.delete(onChange);
}

export function isUnitArtReady(iconId: UnitIconId): boolean {
  return cache.get(iconId)?.status === 'ready';
}

export function getUnitArtImage(iconId: UnitIconId): HTMLImageElement | null {
  const entry = cache.get(iconId);
  if (!entry || entry.status !== 'ready' || !entry.img) return null;
  return entry.img;
}
