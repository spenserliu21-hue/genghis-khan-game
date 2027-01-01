import { describe, expect, it } from 'vitest';
import { CULTURES } from '../../data/cultures';
import type { City } from '../../types/game';
import { getCultureAt, getNearestCity } from '../../utils/cultureMap';
import { createInitialGameState } from '../gameEngine';

describe('Phase 3B-11: Culture circles divided on the map (Voronoi by nearest city)', () => {
  it('returns the culture of the nearest city for any tile (deterministic, repeatable)', () => {
    const state = createInitialGameState('mongol');
    // 臨安附近 → 華南；哈拉和林附近 → 蒙古；開羅附近 → 埃及；巴黎附近 → 西歐
    expect(getCultureAt(state.cities, 196, 68)).toBe('south_chinese');
    expect(getCultureAt(state.cities, 166, 36)).toBe('mongol');
    expect(getCultureAt(state.cities, 69, 71)).toBe('egyptian');
    expect(getCultureAt(state.cities, 28, 45)).toBe('west_european');
    // 同一格重複查詢結果一致（確定性）
    expect(getCultureAt(state.cities, 196, 68)).toBe(
      getCultureAt(state.cities, 196, 68),
    );
    // 不同開局實例對同一格的判定一致
    const other = createInitialGameState('song');
    expect(other.cities.linan).toBeDefined();
    expect(getCultureAt(other.cities, 196, 68)).toBe('south_chinese');
    expect(getCultureAt(other.cities, 166, 36)).toBe('mongol');
    // getNearestCity 回傳最近的都市本身
    expect(getNearestCity(state.cities, 196, 68)?.id).toBe('linan');
    expect(getNearestCity(state.cities, 166, 36)?.id).toBe('karakorum');
  });

  it('breaks ties by city id (lexicographically smallest) with a deterministic result', () => {
    // 合成都市：(10,10) 與 (12,10) 到 (11,10) 皆為 1 格，平手
    const cities: Record<string, City> = {
      bbb: {
        id: 'bbb',
        name: '乙城',
        col: 12,
        row: 10,
        culture: 'islamic',
      } as unknown as City,
      aaa: {
        id: 'aaa',
        name: '甲城',
        col: 10,
        row: 10,
        culture: 'mongol',
      } as unknown as City,
    };
    // 插入順序是 bbb 在前，id 字典序最小的 aaa 仍勝出
    expect(getCultureAt(cities, 11, 10)).toBe('mongol');
    expect(getNearestCity(cities, 11, 10)?.id).toBe('aaa');
    // 反過來：id 較小的那座改掛伊斯蘭，平手結果跟著 id 走
    const swapped: Record<string, City> = {
      bbb: { ...cities.bbb, culture: 'mongol' } as unknown as City,
      aaa: { ...cities.aaa, culture: 'islamic' } as unknown as City,
    };
    expect(getCultureAt(swapped, 11, 10)).toBe('islamic');
  });

  it('covers every tile on the full map with a valid culture circle', () => {
    const state = createInitialGameState('mongol');
    const seen = new Set<string>();
    for (let row = 0; row < state.mapRows; row++) {
      for (let col = 0; col < state.mapCols; col++) {
        const culture = getCultureAt(state.cities, col, row);
        expect(CULTURES[culture]).toBeTruthy();
        seen.add(culture);
      }
    }
    // 全地圖 14 個文化圈都有格子歸屬（無文化圈被劃分掉）
    expect(seen.size).toBe(14);
  });

  it('falls back to mongol when there are no cities at all', () => {
    expect(getCultureAt({}, 100, 50)).toBe('mongol');
    expect(getNearestCity({}, 100, 50)).toBeUndefined();
  });
});
