import { EVENT_ART } from '../data/assets';
import { HISTORICAL_EVENTS } from '../engine/historicalEvents';
import { SEASONAL_ENCOUNTERS } from '../engine/seasonalEncounters';

/**
 * 事件劇場共用資料（Phase 3C 劇場）。
 *
 * 單一來源：名稱與敘述取自事件資料表本身（`HISTORICAL_EVENTS`／
 * `SEASONAL_ENCOUNTERS`），圖片取自 `EVENT_ART`（src/data/assets.ts）。
 * 遊戲內事件視窗（EventChoiceModal／EncounterChoiceModal）與標題畫面
 * 事件劇場瀏覽器（EventTheatreModal）皆用這裡的函式，不另立清單，
 * 兩邊永遠同步。以下皆為純函式，不依賴 GameState。
 */

export type TheatreCategory = 'historical' | 'encounter';

export interface TheatreEntry {
  id: string;
  name: string;
  category: TheatreCategory;
  categoryLabel: string;
  narrative: string;
  image: string;
}

export const THEATRE_CATEGORY_LABELS: Record<TheatreCategory, string> = {
  historical: '歷史事件',
  encounter: '季節奇遇',
};

/** 某事件的配圖路徑；無對應時回傳 undefined（呼叫端不顯示圖片）。 */
export function getEventArtImage(id: string): string | undefined {
  return EVENT_ART[id];
}

/** 全部 34 則劇場條目：22 條歷史事件在前，12 類季節奇遇在後。 */
export function buildTheatreEntries(): TheatreEntry[] {
  const historical: TheatreEntry[] = HISTORICAL_EVENTS.map((e) => ({
    id: e.id,
    name: e.name,
    category: 'historical' as const,
    categoryLabel: THEATRE_CATEGORY_LABELS.historical,
    narrative: e.narrative,
    image: EVENT_ART[e.id] ?? '',
  }));
  const encounters: TheatreEntry[] = SEASONAL_ENCOUNTERS.map((e) => ({
    id: e.id,
    name: e.name,
    category: 'encounter' as const,
    categoryLabel: THEATRE_CATEGORY_LABELS.encounter,
    narrative: e.narrative,
    image: EVENT_ART[e.id] ?? '',
  }));
  return [...historical, ...encounters];
}

/** 依 id 取單則劇場條目；無此 id 時回傳 undefined。 */
export function getTheatreEntry(id: string): TheatreEntry | undefined {
  return buildTheatreEntries().find((e) => e.id === id);
}
