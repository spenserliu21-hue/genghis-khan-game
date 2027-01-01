import { describe, expect, it } from 'vitest';
import { UNIT_COSTS } from '../data/cultures';
import type { UnitType } from '../types/game';
import {
  UNIT_ICON_ART,
  UNIT_ICON_IDS,
  getUnitArtImage,
  getUnitIconId,
  isUnitArtReady,
} from '../utils/unitArt';

const unitWebpFiles = import.meta.glob('/public/assets/units/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

describe('unitArt (方案 C 戰棋底座雕像風 12 款單位圖示)', () => {
  it('has all 12 transparent WebP sprites installed in public/assets/units/', () => {
    const keys = Object.keys(unitWebpFiles);
    // 12 款戰棋雕像齊全；毒箭弓手的彩繪立繪（poison_archer.webp）是第 13 張，不計入雕像數
    for (const id of UNIT_ICON_IDS) {
      expect(UNIT_ICON_ART[id]).toBe(`/assets/units/${id}.webp`);
      expect(
        keys.some((k) => k.endsWith(`/units/${id}.webp`)),
        `缺少單位圖示 /assets/units/${id}.webp`
      ).toBe(true);
    }
  });

  it('maps every one of the 19 UnitTypes to a valid UnitIconId', () => {
    const types = Object.keys(UNIT_COSTS) as UnitType[];
    expect(types.length).toBe(19);
    for (const type of types) {
      const iconId = getUnitIconId(type);
      expect(UNIT_ICON_IDS).toContain(iconId);
    }
    expect(getUnitIconId('worker')).toBe('worker');
    expect(getUnitIconId('mongol_horse_archer')).toBe('horse_archer');
    expect(getUnitIconId('chinese_heavy_inf')).toBe('infantry');
    expect(getUnitIconId('european_pikeman')).toBe('infantry');
    expect(getUnitIconId('chinese_crossbow')).toBe('archer');
    expect(getUnitIconId('genoese_crossbow')).toBe('archer');
    expect(getUnitIconId('poison_archer')).toBe('archer');
    expect(getUnitIconId('kamakura_samurai')).toBe('samurai');
    expect(getUnitIconId('indian_war_elephant')).toBe('elephant');
    expect(getUnitIconId('desert_camel')).toBe('camel');
    expect(getUnitIconId('siege_trebuchet')).toBe('siege');
    expect(getUnitIconId('fire_bomb_squad')).toBe('siege');
    expect(getUnitIconId('warship')).toBe('warship');
    expect(getUnitIconId('assassin_corps')).toBe('assassin');
    expect(getUnitIconId('european_knight')).toBe('cavalry');
  });

  it('is safe in Node test environment without Image', () => {
    expect(isUnitArtReady('cavalry')).toBe(false);
    expect(getUnitArtImage('cavalry')).toBeNull();
  });
});
