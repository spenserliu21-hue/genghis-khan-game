import { describe, expect, it } from 'vitest';
import { CUSTOM_PORTRAITS, RULER_PORTRAITS } from '../data/assets';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import { createInitialGameState } from '../engine/gameEngine';
import { migrateGameState } from '../utils/storage';
import type { GrandTerrain } from '../engine/grandBattle';
import {
  BATTLEFIELD_PROPS,
  BATTLEFIELD_SCENES,
  BATTLEFIELD_TEXTURES,
  getBattlefieldSceneUrl,
  GOLDEN_HOUR_SIDE_COLORS,
  TERRAIN_TO_TEXTURE,
} from '../utils/battlefieldArt';

const bfSceneFiles = import.meta.glob('/public/assets/battlefield/scenes/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const bfTextureFiles = import.meta.glob('/public/assets/battlefield/textures/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const bfPropFiles = import.meta.glob('/public/assets/battlefield/props/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const customPortraitFiles = import.meta.glob('/public/assets/portraits/custom/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});

const rulerPortraitFiles = import.meta.glob('/public/assets/portraits/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});

const ALL_GRAND_TERRAINS: GrandTerrain[] = [
  'plains',
  'hill',
  'highland',
  'forest',
  'marsh',
  'river',
  'ford',
  'bridge',
  'moat',
  'wall',
  'gate',
  'tower',
  'granary',
  'keep',
  'courtyard',
  'ocean',
  'shoal',
  'reef',
  'island',
  'beach',
];

describe('Style 1 battlefield art assets', () => {
  it('contains all 12 texture webp files in public/assets/battlefield/textures/', () => {
    const keys = Object.keys(bfTextureFiles);
    expect(keys).toHaveLength(12);
    for (const [id, url] of Object.entries(BATTLEFIELD_TEXTURES)) {
      expect(url).toBe(`/assets/battlefield/textures/${id}.webp`);
      expect(
        keys.some((k) => k.endsWith(url)),
        `missing texture ${id}: ${url}`
      ).toBe(true);
    }
  });

  it('contains all 9 prop webp files in public/assets/battlefield/props/', () => {
    const keys = Object.keys(bfPropFiles);
    expect(keys).toHaveLength(9);
    for (const [id, url] of Object.entries(BATTLEFIELD_PROPS)) {
      expect(url).toBe(`/assets/battlefield/props/${id}.webp`);
      expect(
        keys.some((k) => k.endsWith(url)),
        `missing prop ${id}: ${url}`
      ).toBe(true);
    }
  });

  it('maps every GrandTerrain to a valid texture and 3 side wall colors', () => {
    for (const t of ALL_GRAND_TERRAINS) {
      const texId = TERRAIN_TO_TEXTURE[t];
      expect(BATTLEFIELD_TEXTURES[texId], `invalid texture map for ${t}`).toBeTruthy();
      expect(GOLDEN_HOUR_SIDE_COLORS[t], `missing side colors for ${t}`).toHaveLength(3);
    }
  });

  it('contains all 6 Route-B cinematic scene backdrops and maps every battle mode', () => {
    const keys = Object.keys(bfSceneFiles);
    expect(keys).toHaveLength(6);
    for (const [id, url] of Object.entries(BATTLEFIELD_SCENES)) {
      expect(url).toBe(`/assets/battlefield/scenes/${id}.webp`);
      expect(keys.some((k) => k.endsWith(url)), `missing scene ${id}: ${url}`).toBe(true);
    }
    expect(getBattlefieldSceneUrl('siege', 2)).toBe(BATTLEFIELD_SCENES.siege_small);
    expect(getBattlefieldSceneUrl('siege', 4)).toBe(BATTLEFIELD_SCENES.siege_large);
    expect(getBattlefieldSceneUrl('field')).toBe(BATTLEFIELD_SCENES.field);
    expect(getBattlefieldSceneUrl('river_ford')).toBe(BATTLEFIELD_SCENES.river_ford);
    expect(getBattlefieldSceneUrl('naval_sea')).toBe(BATTLEFIELD_SCENES.naval_sea);
    expect(getBattlefieldSceneUrl('naval_landing')).toBe(BATTLEFIELD_SCENES.naval_landing);
  });
});

describe('Full 676-general realistic oil-painting portraits', () => {
  it('upgrades all 43 CUSTOM_PORTRAITS and 15 RULER_PORTRAITS to existing JPG files', () => {
    const customKeys = Object.keys(customPortraitFiles);
    const rulerKeys = Object.keys(rulerPortraitFiles);
    expect(CUSTOM_PORTRAITS).toHaveLength(43);
    expect(customKeys).toHaveLength(43);
    for (const p of CUSTOM_PORTRAITS) {
      expect(p.url.endsWith('.jpg'), `${p.id} should be jpg: ${p.url}`).toBe(true);
      expect(
        customKeys.some((k) => k.endsWith(p.url)),
        `missing custom portrait ${p.id}: ${p.url}`
      ).toBe(true);
    }

    const factions = Object.entries(RULER_PORTRAITS);
    expect(factions).toHaveLength(15);
    // 君主頭像 15 項、磁碟上 15 張（含穆瓦希德／馬里專屬頭像）
    expect(rulerKeys).toHaveLength(15);
    for (const [fid, url] of factions) {
      expect(url.endsWith('.jpg'), `faction ${fid} should be jpg: ${url}`).toBe(true);
      expect(
        rulerKeys.some((k) => k.endsWith(url)),
        `missing ruler portrait ${fid}: ${url}`
      ).toBe(true);
    }
  });

  it('uses dedicated West African portraits (custom_36..43) and Almohad/Mali ruler portraits with zero stand-ins', () => {
    const westAfricanCustom = CUSTOM_PORTRAITS.filter((p) => p.region === 'west_africa');
    expect(westAfricanCustom).toHaveLength(8);
    expect(westAfricanCustom.filter((p) => p.gender === 'male')).toHaveLength(6);
    expect(westAfricanCustom.filter((p) => p.gender === 'female')).toHaveLength(2);
    const allowedUrls = new Set(westAfricanCustom.map((p) => p.url));

    const sundiata = HISTORICAL_GENERALS_400.find((g) => g.name === '松迪亞塔·凱塔')!;
    const nasir = HISTORICAL_GENERALS_400.find((g) => g.name === '穆罕默德·納賽爾')!;
    expect(sundiata.portraitUrl).toBe('/assets/portraits/mali.jpg');
    expect(nasir.portraitUrl).toBe('/assets/portraits/almohad.jpg');

    const waNonRulers = HISTORICAL_GENERALS_400.filter((g) => g.regionTag === 'west_africa' && !g.isRuler);
    expect(waNonRulers).toHaveLength(36);
    for (const g of waNonRulers) {
      expect(allowedUrls.has(g.portraitUrl), `${g.name} still uses stand-in: ${g.portraitUrl}`).toBe(true);
    }
  });

  it('points all 676 historical generals to existing JPG portraits (zero SVG left)', () => {
    const allPortraitKeys = [...Object.keys(customPortraitFiles), ...Object.keys(rulerPortraitFiles)];
    expect(HISTORICAL_GENERALS_400).toHaveLength(676);
    for (const g of HISTORICAL_GENERALS_400) {
      expect(g.portraitUrl.endsWith('.jpg'), `${g.name} still uses non-jpg: ${g.portraitUrl}`).toBe(true);
      expect(
        allPortraitKeys.some((k) => k.endsWith(g.portraitUrl)),
        `missing portrait for ${g.name}: ${g.portraitUrl}`
      ).toBe(true);
    }
  });

  it('has ZERO gender mismatches between general.gender and CUSTOM_PORTRAITS metadata across all 676 generals', () => {
    const byUrl = new Map(CUSTOM_PORTRAITS.map((p) => [p.url, p]));
    const mismatches: string[] = [];
    for (const g of HISTORICAL_GENERALS_400) {
      const meta = byUrl.get(g.portraitUrl);
      if (meta && meta.gender !== g.gender) {
        mismatches.push(`${g.id} ${g.name} (${g.gender}) -> ${meta.id} (${meta.gender})`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('repairs gender-mismatched legacy portraits during migrateGameState', () => {
    const base = createInitialGameState('mongol');
    // v10：改按姓名查找（gen_NNN 編號會因名冊插入而位移；舊 gen_599＝帖木格斡赤斤、舊 gen_570＝羅太后）
    const temugeId = Object.values(base.generals).find((g) => g.name === '帖木格斡赤斤')!.id;
    const luoId = Object.values(base.generals).find((g) => g.name === '羅太后')!.id;
    const legacy = {
      ...base,
      generals: {
        ...base.generals,
        [temugeId]: {
          ...base.generals[temugeId],
          portraitUrl: '/assets/portraits/custom/custom_21.svg',
        },
        [luoId]: {
          ...base.generals[luoId],
          portraitUrl: '/assets/portraits/custom/custom_26.svg',
        },
      },
    };
    const migrated = migrateGameState(legacy);
    const byUrl = new Map(CUSTOM_PORTRAITS.map((p) => [p.url, p]));
    expect(byUrl.get(migrated.generals[temugeId].portraitUrl)?.gender).toBe('male');
    expect(byUrl.get(migrated.generals[temugeId].portraitUrl)?.region).toBe('mongol');
    expect(byUrl.get(migrated.generals[luoId].portraitUrl)?.gender).toBe('female');
    expect(byUrl.get(migrated.generals[luoId].portraitUrl)?.region).toBe('chinese');
  });

  it('upgrades legacy Almohad/Mali ruler and West African general stand-in portraits during migrateGameState', () => {
    const base = createInitialGameState('mali');
    const sundiataId = Object.values(base.generals).find((g) => g.name === '松迪亞塔·凱塔')!.id;
    const nasirId = Object.values(base.generals).find((g) => g.name === '穆罕默德·納賽爾')!.id;
    const dankaId = Object.values(base.generals).find((g) => g.name === '丹卡蘭·圖曼')!.id;
    const legacy = {
      ...base,
      factions: {
        ...base.factions,
        mali: { ...base.factions.mali, rulerPortraitUrl: '/assets/portraits/delhi.jpg' },
        almohad: { ...base.factions.almohad, rulerPortraitUrl: '/assets/portraits/khwarazm.jpg' },
      },
      generals: {
        ...base.generals,
        [sundiataId]: { ...base.generals[sundiataId], portraitUrl: '/assets/portraits/delhi.jpg' },
        [nasirId]: { ...base.generals[nasirId], portraitUrl: '/assets/portraits/khwarazm.jpg' },
        [dankaId]: { ...base.generals[dankaId], portraitUrl: '/assets/portraits/custom/custom_17.jpg' },
      },
    };
    const migrated = migrateGameState(legacy);
    expect(migrated.factions.mali.rulerPortraitUrl).toBe('/assets/portraits/mali.jpg');
    expect(migrated.factions.almohad.rulerPortraitUrl).toBe('/assets/portraits/almohad.jpg');
    expect(migrated.generals[sundiataId].portraitUrl).toBe('/assets/portraits/mali.jpg');
    expect(migrated.generals[nasirId].portraitUrl).toBe('/assets/portraits/almohad.jpg');
    const byUrl = new Map(CUSTOM_PORTRAITS.map((p) => [p.url, p]));
    expect(byUrl.get(migrated.generals[dankaId].portraitUrl)?.region).toBe('west_africa');
  });
});
