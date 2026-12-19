import { CULTURES, SEASON_LABELS } from '../data/cultures';
import { createMarketState, SPECIALTIES } from '../data/trade';
import type { City, GameState } from '../types/game';

export interface SaveSlotMeta {
  slotId: string;
  label: string;
  savedAt: string;
  factionName: string;
  year: number;
  seasonLabel: string;
  cityCount: number;
}

const STORAGE_PREFIX = 'eurasia_conquest_save_v1_';
export const AUTO_SAVE_SLOT = 'auto';
export const MANUAL_SLOTS = ['slot1', 'slot2', 'slot3'] as const;

interface StoredPayload {
  meta: SaveSlotMeta;
  state: GameState;
}

function buildMeta(slotId: string, label: string, state: GameState): SaveSlotMeta {
  const faction = state.factions[state.playerFactionId];
  const cityCount = Object.values(state.cities).filter(
    (c) => c.factionId === state.playerFactionId
  ).length;
  return {
    slotId,
    label,
    savedAt: new Date().toLocaleString('zh-TW'),
    factionName: faction?.name ?? '未知勢力',
    year: state.year,
    seasonLabel: SEASON_LABELS[state.season],
    cityCount,
  };
}

export function migrateGameState(raw: GameState): GameState {
  const cities: Record<string, City> = {};
  for (const [id, city] of Object.entries(raw.cities)) {
    const baseLevels = CULTURES[city.culture]?.baseCultureLevels ?? CULTURES.mongol.baseCultureLevels;
    const specialtyId =
      city.specialtyId && SPECIALTIES[city.specialtyId] ? city.specialtyId : 'frontier_goods';
    cities[id] = {
      ...city,
      specialtyId,
      specialty: city.specialty ?? SPECIALTIES[specialtyId].name,
      cultureLevels: {
        ...baseLevels,
        ...city.cultureLevels,
        weapons: city.cultureLevels?.weapons ?? baseLevels.weapons,
        craft: city.cultureLevels?.craft ?? baseLevels.craft,
      },
    };
  }
  return {
    ...raw,
    version: Math.max(3, raw.version ?? 1),
    mapStyle: raw.mapStyle ?? 'style_a',
    cities,
    caravans: raw.caravans ?? {},
    market: raw.market ?? createMarketState(raw.season, raw.turn),
  };
}
export function saveGameToSlot(slotId: string, label: string, state: GameState): boolean {
  try {
    const payload: StoredPayload = {
      meta: buildMeta(slotId, label, state),
      state,
    };
    localStorage.setItem(`${STORAGE_PREFIX}${slotId}`, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadGameFromSlot(slotId: string): GameState | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${slotId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPayload;
    if (!isValidGameState(parsed?.state)) return null;
    return migrateGameState(parsed.state);
  } catch {
    return null;
  }
}

export function listSaveSlots(): Array<{ slotId: string; defaultLabel: string; meta: SaveSlotMeta | null }> {
  const defs = [
    { slotId: AUTO_SAVE_SLOT, defaultLabel: '自動存檔（每季更新）' },
    { slotId: 'slot1', defaultLabel: '存檔槽 1' },
    { slotId: 'slot2', defaultLabel: '存檔槽 2' },
    { slotId: 'slot3', defaultLabel: '存檔槽 3' },
  ];

  return defs.map(({ slotId, defaultLabel }) => {
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${slotId}`);
      if (!raw) return { slotId, defaultLabel, meta: null };
      const parsed = JSON.parse(raw) as StoredPayload;
      return {
        slotId,
        defaultLabel,
        meta: parsed?.meta ?? null,
      };
    } catch {
      return { slotId, defaultLabel, meta: null };
    }
  });
}

export function deleteSaveSlot(slotId: string): void {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${slotId}`);
  } catch {
    // Ignore storage unavailability
  }
}

export function exportSaveToJson(state: GameState): string {
  return JSON.stringify(
    {
      meta: buildMeta('export', '匯出存檔', state),
      state,
    },
    null,
    2
  );
}

export function importSaveFromJson(jsonText: string): GameState | null {
  try {
    const parsed = JSON.parse(jsonText) as { state?: unknown };
    const candidate = parsed?.state ?? parsed;
    if (!isValidGameState(candidate)) return null;
    return migrateGameState(candidate as GameState);
  } catch {
    return null;
  }
}

export function isValidGameState(candidate: unknown): candidate is GameState {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<GameState>;
  return (
    typeof s.version === 'number' &&
    typeof s.year === 'number' &&
    typeof s.season === 'string' &&
    typeof s.mapCols === 'number' &&
    typeof s.mapRows === 'number' &&
    !!s.tiles &&
    !!s.factions &&
    !!s.cities &&
    !!s.units &&
    typeof s.playerFactionId === 'string'
  );
}
