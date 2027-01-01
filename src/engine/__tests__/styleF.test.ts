import { describe, expect, it } from 'vitest';
import {
  IMPROVEMENT_ART,
  IMPROVEMENT_ART_STYLE_F,
  MAP_STYLES,
  MAP_STYLE_ORDER,
} from '../../data/assets';
import { getImprovementBoardTextureKey } from '../../utils/improvementBoard';
import {
  getImprovementArtCulturePath,
  getImprovementArtPath,
  getImprovementArtVariant,
  getImprovementCultureId,
} from '../../utils/improvementArt';

// 測試環境不用 node:fs（專案未裝 @types/node，tsc 會報錯），
// 改用 Vite 的 import.meta.glob 驗證 public/ 下的圖檔確實存在。
const styleFFiles = import.meta.glob('/public/assets/improvements/f/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

// 按文化分版 112 張圖（14 文化 × 8 種設施）；去背 alpha 由
// scripts/deback-style-f-culture.py（13 文化）與
// scripts/deback-west-african.py（西非圈）逐張印出驗收（角落 0、中央 255）。
const styleFCultureFiles = import.meta.glob('/public/assets/improvements/f/*/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const CULTURE_IDS = [
  'mongol',
  'north_chinese',
  'south_chinese',
  'islamic',
  'west_european',
  'east_european',
  'byzantine',
  'egyptian',
  'indian',
  'japanese',
  'southeast',
  'north_european',
  'korean',
  'west_african',
] as const;

const SINGLE_TYPES = [
  'pasture',
  'village',
  'market',
  'academy',
  'caravanserai',
  'irrigation_canal',
  'horse_breeding',
  'citadel',
] as const;

describe('風格 F · 單棟建築繪畫地形（第 6 種大地圖風格）', () => {
  it('registers style_f in MAP_STYLES and MAP_STYLE_ORDER (A–H total 8 styles)', () => {
    expect(MAP_STYLE_ORDER).toEqual([
      'style_a',
      'style_b',
      'style_c',
      'style_d',
      'style_e',
      'style_f',
      'style_g',
      'style_h',
    ]);
    expect(Object.keys(MAP_STYLES)).toHaveLength(8);
    const def = MAP_STYLES.style_f;
    expect(def.shortName).toBe('F 單棟');
    expect(def.reliefScale).toBe(1.0);
    // 地形底圖沿用風格 E 的 13 區合成總貼圖，只換設施貼圖。
    expect(def.texturePath).toBe(MAP_STYLES.style_e.texturePath);
    expect(def.texturePath).toBe('/assets/maps/eurasia_style_e.jpg');
  });

  it('keeps scene-style IMPROVEMENT_ART for styles A–E (9 types)', () => {
    expect(Object.keys(IMPROVEMENT_ART)).toHaveLength(9);
    expect(IMPROVEMENT_ART.pasture).toBe('/assets/improvements/pasture.webp');
    expect(IMPROVEMENT_ART.citadel).toBe('/assets/improvements/citadel.webp');
  });

  it('has a style-F art entry for all 9 types; farm reuses the shared wheat field', () => {
    expect(Object.keys(IMPROVEMENT_ART_STYLE_F)).toHaveLength(9);
    expect(IMPROVEMENT_ART_STYLE_F.farm).toBe('/assets/improvements/farm.webp');
    for (const type of SINGLE_TYPES) {
      expect(IMPROVEMENT_ART_STYLE_F[type]).toBe(`/assets/improvements/f/${type}.webp`);
    }
  });

  it('has all 8 single-building images on disk', () => {
    const keys = Object.keys(styleFFiles);
    expect(keys).toHaveLength(8);
    for (const type of SINGLE_TYPES) {
      expect(
        keys.some((k) => k.endsWith(`/improvements/f/${type}.webp`)),
        `${type} 缺少風格 F 單棟圖 /assets/improvements/f/${type}.webp`,
      ).toBe(true);
    }
  });

  it('resolves the facility art variant from the map style', () => {
    expect(getImprovementArtVariant('style_f')).toBe('single');
    expect(getImprovementArtVariant('style_d')).toBe('culture_d');
    expect(getImprovementArtVariant('style_g')).toBe('culture_d');
    expect(getImprovementArtVariant('style_h')).toBe('culture_d');
    for (const id of ['style_a', 'style_b', 'style_c', 'style_e'] as const) {
      expect(getImprovementArtVariant(id)).toBe('scene');
    }
  });

  it('resolves the facility art path per variant; farm is shared', () => {
    expect(getImprovementArtPath('pasture', 'single')).toBe(
      '/assets/improvements/f/pasture.webp',
    );
    expect(getImprovementArtPath('pasture', 'scene')).toBe('/assets/improvements/pasture.webp');
    expect(getImprovementArtPath('pasture')).toBe('/assets/improvements/pasture.webp');
    expect(getImprovementArtPath('farm', 'single')).toBe('/assets/improvements/farm.webp');
    expect(getImprovementArtPath('farm', 'scene')).toBe('/assets/improvements/farm.webp');
  });

  it('keeps the scene texture key format and separates the single variant key', () => {
    expect(getImprovementBoardTextureKey('farm', '#c98a2c')).toBe('farm|#c98a2c');
    expect(getImprovementBoardTextureKey('farm', '#c98a2c', 'scene')).toBe('farm|#c98a2c');
    expect(getImprovementBoardTextureKey('farm', '#c98a2c', 'single')).toBe(
      'single|farm|#c98a2c',
    );
    expect(getImprovementBoardTextureKey('pasture', '#c98a2c', 'single')).not.toBe(
      getImprovementBoardTextureKey('pasture', '#c98a2c', 'scene'),
    );
  });

  it('resolves the per-culture single-building path (extension hook, no culture art yet)', () => {
    expect(getImprovementArtCulturePath('pasture', 'mongol')).toBe(
      '/assets/improvements/f/mongol/pasture.webp',
    );
    expect(getImprovementArtCulturePath('citadel', 'egyptian')).toBe(
      '/assets/improvements/f/egyptian/citadel.webp',
    );
    // 有文化 id 時先指專屬圖（檔案不存在時載入器自動退回通用版）。
    expect(getImprovementArtPath('pasture', 'single', 'mongol')).toBe(
      '/assets/improvements/f/mongol/pasture.webp',
    );
    expect(getImprovementArtPath('pasture', 'single')).toBe(
      '/assets/improvements/f/pasture.webp',
    );
    // 場景版不受文化影響。
    expect(getImprovementArtPath('pasture', 'scene', 'mongol')).toBe(
      '/assets/improvements/pasture.webp',
    );
  });

  it('excludes farm from per-culture versioning (shared wheat field only)', () => {
    expect(getImprovementCultureId('farm', 'mongol')).toBeUndefined();
    expect(getImprovementCultureId('farm')).toBeUndefined();
    expect(getImprovementCultureId('pasture', 'mongol')).toBe('mongol');
    expect(getImprovementCultureId('pasture')).toBeUndefined();
    expect(getImprovementArtPath('farm', 'single', 'mongol')).toBe(
      '/assets/improvements/farm.webp',
    );
    // 農田的看板鍵不帶文化段（呼叫端已用 getImprovementCultureId 排除）。
    expect(getImprovementBoardTextureKey('farm', '#c98a2c', 'single', undefined)).toBe(
      'single|farm|#c98a2c',
    );
  });

  it('separates the board texture key per culture in the single variant', () => {
    expect(getImprovementBoardTextureKey('pasture', '#c98a2c', 'single', 'mongol')).toBe(
      'single|mongol|pasture|#c98a2c',
    );
    expect(getImprovementBoardTextureKey('pasture', '#c98a2c', 'single', 'egyptian')).toBe(
      'single|egyptian|pasture|#c98a2c',
    );
    expect(getImprovementBoardTextureKey('pasture', '#c98a2c', 'single', 'mongol')).not.toBe(
      getImprovementBoardTextureKey('pasture', '#c98a2c', 'single', 'egyptian'),
    );
    // 場景版的鍵不受文化影響。
    expect(getImprovementBoardTextureKey('pasture', '#c98a2c', 'scene', 'mongol')).toBe(
      'pasture|#c98a2c',
    );
  });
});

describe('風格 F · 按文化分版（14 文化 × 8 種設施＝112 張）', () => {
  it('has all 112 culture-specific images on disk (14 cultures × 8 types)', () => {
    const keys = Object.keys(styleFCultureFiles);
    expect(keys).toHaveLength(112);
    for (const culture of CULTURE_IDS) {
      for (const type of SINGLE_TYPES) {
        expect(
          keys.some((k) => k.endsWith(`/improvements/f/${culture}/${type}.webp`)),
          `${culture}/${type} 缺少文化專屬圖`,
        ).toBe(true);
      }
    }
  });

  it('has no farm image in any culture directory (farm is shared only)', () => {
    const keys = Object.keys(styleFCultureFiles);
    expect(keys.some((k) => k.endsWith('/farm.webp'))).toBe(false);
    expect(keys.some((k) => k.includes('/f/farm/'))).toBe(false);
  });

  it('resolves the per-culture path for every culture; generic stays the fallback', () => {
    for (const culture of CULTURE_IDS) {
      expect(getImprovementArtCulturePath('market', culture)).toBe(
        `/assets/improvements/f/${culture}/market.webp`,
      );
      expect(getImprovementArtPath('market', 'single', culture)).toBe(
        `/assets/improvements/f/${culture}/market.webp`,
      );
      // 農田在任何文化下都走共用麥田圖。
      expect(getImprovementArtPath('farm', 'single', culture)).toBe(
        '/assets/improvements/farm.webp',
      );
    }
    // 沒有文化 id 時用通用版單棟圖（載入器退回的目標）。
    expect(getImprovementArtPath('market', 'single')).toBe(
      '/assets/improvements/f/market.webp',
    );
  });

  it('keeps the generic single-building images as the fallback set', () => {
    const keys = Object.keys(styleFFiles);
    expect(keys).toHaveLength(8);
    for (const type of SINGLE_TYPES) {
      expect(keys.some((k) => k.endsWith(`/improvements/f/${type}.webp`))).toBe(true);
    }
  });

  it('resolves West African art to its own dedicated images (v10, no longer the Islamic stand-in)', () => {
    expect(getImprovementArtCulturePath('market', 'west_african')).toBe(
      '/assets/improvements/f/west_african/market.webp',
    );
    expect(getImprovementArtPath('market', 'single', 'west_african')).toBe(
      '/assets/improvements/f/west_african/market.webp',
    );
    expect(getImprovementArtPath('market', 'culture_d', 'west_african')).toBe(
      '/assets/improvements/d/west_african/market.webp',
    );
    expect(getImprovementArtPath('farm', 'culture_d', 'west_african')).toBe(
      '/assets/improvements/d/west_african/farm.webp',
    );
    expect(getImprovementCultureId('market', 'west_african', 'single')).toBe('west_african');
    expect(getImprovementCultureId('farm', 'west_african', 'culture_d')).toBe('west_african');
  });
});
