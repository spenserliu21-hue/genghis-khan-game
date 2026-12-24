import { describe, expect, it } from 'vitest';
import {
  CONSORT_DATABASE,
  CONSORT_DATABASE_LIMIT,
} from '../data/consortDatabase';

const consortPhotoFiles = import.meta.glob('/public/assets/consorts/consort_*.svg');
import { createBanquetSession } from '../engine/banquetEngine';
import { evaluateIslamicMerchantVisit } from '../engine/consortAcquisition';
import { createInitialGameState } from '../engine/gameEngine';
import {
  drawAvailableConsortFromDatabase,
  getRemainingConsortDatabaseCount,
  getRulerGeneral,
  getUsedConsortDatabaseIds,
  holdBanquet,
} from '../engine/royalFamily';
import type { Consort, GameState } from '../types/game';
import {
  clearConsortOverride,
  exportConsortOverridesJson,
  importConsortOverridesJson,
  resolveConsortDisplay,
  resolveConsortPortraitUrl,
  saveConsortOverride,
} from '../utils/consortPhotoStore';

function stateWithAll300Used(base: GameState): GameState {
  const allConsorts: Consort[] = CONSORT_DATABASE.map((e) => ({
    id: e.id,
    name: e.name,
    title: e.title,
    culture: e.culture,
    wedYear: 1206,
    childrenCount: 0,
    source: 'initial',
    affection: e.initialAffection,
    tendency: e.tendency,
    portraitUrl: e.portraitUrl,
  }));
  return {
    ...base,
    factions: {
      ...base.factions,
      mongol: {
        ...base.factions.mongol,
        gold: 50000,
        harem: allConsorts,
      },
    },
    generalSpouses: {},
    pendingConsortOffers: [],
  };
}

describe('歐亞后妃資料庫（上限 300 位・實體照片檔・可更新）', () => {
  it('1. 資料庫固定 300 位、ID 與姓名皆唯一、涵蓋 13 文化圈且 300 張實體照片檔皆存在於磁碟', () => {
    expect(CONSORT_DATABASE_LIMIT).toBe(300);
    expect(CONSORT_DATABASE).toHaveLength(300);

    const ids = new Set<string>();
    const names = new Set<string>();
    const cultures = new Set<string>();
    const photoKeys = Object.keys(consortPhotoFiles);
    expect(photoKeys).toHaveLength(300);

    for (let i = 0; i < CONSORT_DATABASE.length; i++) {
      const entry = CONSORT_DATABASE[i];
      const expectedPad = String(i + 1).padStart(3, '0');
      expect(entry.id).toBe(`CONSORT-${expectedPad}`);
      expect(entry.photoFile).toBe(`consort_${expectedPad}.svg`);
      expect(entry.portraitUrl).toBe(`/assets/consorts/consort_${expectedPad}.svg`);
      expect(ids.has(entry.id)).toBe(false);
      expect(names.has(entry.name)).toBe(false);
      ids.add(entry.id);
      names.add(entry.name);
      cultures.add(entry.culture);

      expect(
        photoKeys.some((k) => k.endsWith(`/consorts/${entry.photoFile}`)),
        `缺少后妃照片檔 ${entry.photoFile}`
      ).toBe(true);
    }

    expect(cultures.size).toBe(13);
  });

  it('2. 開局所有皇后／妃子與名將配偶皆取自資料庫且全圖 ID 無重複', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const seen = new Set<string>();
    const dbIds = new Set(CONSORT_DATABASE.map((e) => e.id));

    for (const faction of Object.values(state.factions)) {
      for (const c of faction.harem ?? []) {
        expect(dbIds.has(c.id)).toBe(true);
        expect(seen.has(c.id)).toBe(false);
        seen.add(c.id);
      }
    }
    for (const spouse of Object.values(state.generalSpouses ?? {})) {
      expect(dbIds.has(spouse.id)).toBe(true);
      expect(seen.has(spouse.id)).toBe(false);
      seen.add(spouse.id);
    }

    expect(getUsedConsortDatabaseIds(state).size).toBe(seen.size);
    expect(getRemainingConsortDatabaseCount(state)).toBe(300 - seen.size);
  });

  it('3. 嚴格執行 300 位上限：全數登場後禁止無上限新增', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const full = stateWithAll300Used(base);
    expect(getRemainingConsortDatabaseCount(full)).toBe(0);

    // 抽妃函式回傳 null
    expect(drawAvailableConsortFromDatabase(full, 'south_chinese', () => 0.5)).toBeNull();

    // 後宮宴飲拒絕新增
    const banquetRes = holdBanquet(full, 'mongol', 'south_chinese', 77);
    expect(banquetRes.ok).toBe(false);
    expect(banquetRes.error).toContain('300');

    // 城市宴會廳迎請新妃拒絕
    const ruler = getRulerGeneral(full, 'mongol')!;
    const hallRes = createBanquetSession(
      full,
      ruler.cityId,
      {
        generalIds: [],
        consortIds: [],
        newConsortCultures: ['japanese'],
      },
      99
    );
    expect(hallRes.ok).toBe(false);
    if (!hallRes.ok) expect(hallRes.error).toContain('300');

    // 伊斯蘭商人造訪不會超越 300 上限
    let afterMerchant: GameState = {
      ...full,
      factions: {
        ...full.factions,
        mongol: { ...full.factions.mongol, gold: 2000, prestige: 60 },
      },
    };
    for (let seed = 1; seed <= 40; seed++) {
      afterMerchant = evaluateIslamicMerchantVisit(afterMerchant, seed);
    }
    expect(afterMerchant.pendingConsortOffers).toHaveLength(0);
  });

  it('4. 照片與資料覆寫模組（更新、查詢、還原、匯出／匯入）正常運作', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const mem = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
      },
    };

    try {
      const samplePhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
      saveConsortOverride('CONSORT-001', {
        portraitDataUrl: samplePhoto,
        name: '孛兒帖·改',
        title: '元太祖大皇后',
        tendency: 'art',
      });
      expect(resolveConsortPortraitUrl('CONSORT-001')).toBe(samplePhoto);
      const disp = resolveConsortDisplay({
        id: 'CONSORT-001',
        name: '孛兒帖',
        title: '大皇后',
        tendency: 'pasture' as const,
      });
      expect(disp.name).toBe('孛兒帖·改');
      expect(disp.title).toBe('元太祖大皇后');
      expect(disp.tendency).toBe('art');

      const exported = exportConsortOverridesJson();
      clearConsortOverride('CONSORT-001');
      expect(resolveConsortPortraitUrl('CONSORT-001')).toBe('/assets/consorts/consort_001.svg');

      const imported = importConsortOverridesJson(exported);
      expect(imported.ok).toBe(true);
      expect(imported.count).toBe(1);
      expect(resolveConsortPortraitUrl('CONSORT-001')).toBe(samplePhoto);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
