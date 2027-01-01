import { describe, expect, it } from 'vitest';
import { MAP_STYLE_ORDER, MAP_STYLES } from '../data/assets';
import { TERRAINS } from '../data/cultures';
import { createInitialGameState } from '../engine/gameEngine';
import { getNeighbors, hexKey } from '../utils/hex';
import {
  getImprovementArtPath,
  getImprovementArtStyleDPath,
  getImprovementArtVariant,
  getImprovementCultureId,
} from '../utils/improvementArt';

const styleDFiles = import.meta.glob('/public/assets/improvements/d/*/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const mapPngFiles = import.meta.glob('/public/assets/maps/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

const CULTURES_14 = [
  'mongol',
  'north_chinese',
  'south_chinese',
  'islamic',
  'indian',
  'japanese',
  'southeast',
  'west_european',
  'east_european',
  'byzantine',
  'egyptian',
  'north_european',
  'korean',
  'west_african',
] as const;

const BUILDINGS_9 = [
  'farm',
  'pasture',
  'village',
  'market',
  'academy',
  'caravanserai',
  'irrigation_canal',
  'horse_breeding',
  'citadel',
] as const;

describe('地圖 4 升級、12 城座標修正與 20 位現役武將駐城防呆', () => {
  it('42 座都市全數位於可通行陸地，且 12 座修正城座標正確、相鄰陸地 ≥ 2', () => {
    const state = createInitialGameState('mongol', 'style_d');
    const cities = Object.values(state.cities);
    expect(cities).toHaveLength(42);

    for (const city of cities) {
      const tile = state.tiles[hexKey(city.col, city.row)];
      expect(tile, `${city.id} 缺少地塊`).toBeDefined();
      expect(
        TERRAINS[tile.terrain].passable,
        `${city.id}(${city.name}) 落在不可通行地形 ${tile.terrain}`
      ).toBe(true);
      const landNeighbors = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).filter(
        (n) => {
          const nt = state.tiles[hexKey(n.col, n.row)];
          return nt && TERRAINS[nt.terrain].passable;
        }
      );
      expect(landNeighbors.length).toBeGreaterThanOrEqual(2);
    }

    const expected: Record<string, [number, number]> = {
      london: [25, 39],
      bergen: [36, 26],
      copenhagen: [40, 33],
      stockholm: [47, 25],
      venice: [45, 48],
      rome: [46, 53],
      pyongyang: [202, 56],
      gyeongju: [206, 61],
      cairo: [72, 71],
      baghdad: [88, 63],
      thanglong: [175, 79],
      angkor: [173, 85],
    };
    for (const [id, [col, row]] of Object.entries(expected)) {
      expect(state.cities[id].col).toBe(col);
      expect(state.cities[id].row).toBe(row);
    }
  });

  it('開局所有現役武將的駐城皆屬於其所屬勢力（零他國寄住）', () => {
    const state = createInitialGameState('mongol', 'style_d');
    const wrong = Object.values(state.generals).filter(
      (g) =>
        g.status === 'active' &&
        g.factionId &&
        (!state.cities[g.cityId] || state.cities[g.cityId].factionId !== g.factionId)
    );
    expect(wrong.map((g) => `${g.name}(${g.factionId}@${g.cityId})`)).toEqual([]);

    // 抽驗先前錯配的關鍵武將
    const byName = (name: string) => Object.values(state.generals).find((g) => g.name === name)!;
    expect(byName('薩迦·班智達').cityId).toBe('tbilisi');
    expect(byName('塔瑪爾女王').cityId).toBe('tbilisi');
    expect(byName('嚴實').cityId).toBe('karakorum');
    expect(byName('張柔').cityId).toBe('karakorum');
  });

  it('風格 D 註冊 4096×2048 貼圖與 14×9（含農田）共 126 張文化專屬無縫單棟 WebP', () => {
    expect(MAP_STYLES.style_d.texturePath).toBe('/assets/maps/eurasia_style_d.jpg');
    expect(MAP_STYLES.style_d.shortName).toBe('D 13區');
    expect(MAP_STYLES.style_d.reliefScale).toBe(1.0);
    expect(getImprovementArtVariant('style_d')).toBe('culture_d');

    // style_d 全 9 種設施（含 farm）皆按文化分版
    expect(getImprovementCultureId('farm', 'mongol', 'culture_d')).toBe('mongol');
    expect(getImprovementArtPath('farm', 'culture_d', 'mongol')).toBe(
      '/assets/improvements/d/mongol/farm.webp'
    );
    expect(getImprovementArtStyleDPath('citadel', 'japanese')).toBe(
      '/assets/improvements/d/japanese/citadel.webp'
    );

    const keys = Object.keys(styleDFiles);
    expect(keys).toHaveLength(126);
    for (const c of CULTURES_14) {
      for (const b of BUILDINGS_9) {
        expect(
          keys.some((k) => k.endsWith(`/improvements/d/${c}/${b}.webp`)),
          `缺少風格 D 建築圖：/assets/improvements/d/${c}/${b}.webp`
        ).toBe(true);
      }
    }
  });

  it('風格 G（256色像素）與風格 H（256色復古色帶）註冊於第 7、8 順位且 PNG 檔存在', () => {
    expect(MAP_STYLE_ORDER[6]).toBe('style_g');
    expect(MAP_STYLE_ORDER[7]).toBe('style_h');
    expect(MAP_STYLES.style_g.shortName).toBe('G 像素');
    expect(MAP_STYLES.style_g.texturePath).toBe('/assets/maps/eurasia_style_g.png');
    expect(MAP_STYLES.style_h.shortName).toBe('H 色帶');
    expect(MAP_STYLES.style_h.texturePath).toBe('/assets/maps/eurasia_style_h.png');
    expect(getImprovementArtVariant('style_g')).toBe('culture_d');
    expect(getImprovementArtVariant('style_h')).toBe('culture_d');

    const pngKeys = Object.keys(mapPngFiles);
    expect(pngKeys.some((k) => k.endsWith('/maps/eurasia_style_g.png'))).toBe(true);
    expect(pngKeys.some((k) => k.endsWith('/maps/eurasia_style_h.png'))).toBe(true);
  });
});
