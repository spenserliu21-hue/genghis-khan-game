import type { GrandBattleMode, GrandTerrain } from '../engine/grandBattle';
import { assetUrl } from './assetPath';

export type BattlefieldSceneId =
  | 'siege_large'
  | 'siege_small'
  | 'field'
  | 'river_ford'
  | 'naval_sea'
  | 'naval_landing';

export type BattlefieldTextureId =
  | 'plains'
  | 'hill'
  | 'highland'
  | 'forest'
  | 'marsh'
  | 'beach'
  | 'river'
  | 'ocean'
  | 'shoal'
  | 'moat'
  | 'courtyard'
  | 'stone';

export type BattlefieldPropId =
  | 'forest_grove'
  | 'highland_crag'
  | 'bridge'
  | 'wall'
  | 'gate'
  | 'tower'
  | 'granary'
  | 'keep'
  | 'breached_rubble';

/** 路線 B：6 張 1600×900 電影級 Style 1 寫實戰場大圖 */
export const BATTLEFIELD_SCENES: Record<BattlefieldSceneId, string> = {
  siege_large: assetUrl('/assets/battlefield/scenes/siege_large.webp'),
  siege_small: assetUrl('/assets/battlefield/scenes/siege_small.webp'),
  field: assetUrl('/assets/battlefield/scenes/field.webp'),
  river_ford: assetUrl('/assets/battlefield/scenes/river_ford.webp'),
  naval_sea: assetUrl('/assets/battlefield/scenes/naval_sea.webp'),
  naval_landing: assetUrl('/assets/battlefield/scenes/naval_landing.webp'),
};

/** 依戰場模式與城市規模取得對應的電影級底圖 URL */
export function getBattlefieldSceneUrl(mode: GrandBattleMode, cityScale = 3): string {
  switch (mode) {
    case 'siege':
      return cityScale <= 2 ? BATTLEFIELD_SCENES.siege_small : BATTLEFIELD_SCENES.siege_large;
    case 'river_ford':
      return BATTLEFIELD_SCENES.river_ford;
    case 'naval_sea':
      return BATTLEFIELD_SCENES.naval_sea;
    case 'naval_landing':
      return BATTLEFIELD_SCENES.naval_landing;
    case 'field':
    default:
      return BATTLEFIELD_SCENES.field;
  }
}

/** Style 1：日光黃金時刻寫實風 — 12 張無縫地形材質貼圖 */
export const BATTLEFIELD_TEXTURES: Record<BattlefieldTextureId, string> = {
  plains: assetUrl('/assets/battlefield/textures/plains.webp'),
  hill: assetUrl('/assets/battlefield/textures/hill.webp'),
  highland: assetUrl('/assets/battlefield/textures/highland.webp'),
  forest: assetUrl('/assets/battlefield/textures/forest.webp'),
  marsh: assetUrl('/assets/battlefield/textures/marsh.webp'),
  beach: assetUrl('/assets/battlefield/textures/beach.webp'),
  river: assetUrl('/assets/battlefield/textures/river.webp'),
  ocean: assetUrl('/assets/battlefield/textures/ocean.webp'),
  shoal: assetUrl('/assets/battlefield/textures/shoal.webp'),
  moat: assetUrl('/assets/battlefield/textures/moat.webp'),
  courtyard: assetUrl('/assets/battlefield/textures/courtyard.webp'),
  stone: assetUrl('/assets/battlefield/textures/stone.webp'),
};

/** Style 1：日光黃金時刻寫實風 — 9 張 2.5D 斜俯視去背物件圖 */
export const BATTLEFIELD_PROPS: Record<BattlefieldPropId, string> = {
  forest_grove: assetUrl('/assets/battlefield/props/forest_grove.webp'),
  highland_crag: assetUrl('/assets/battlefield/props/highland_crag.webp'),
  bridge: assetUrl('/assets/battlefield/props/bridge.webp'),
  wall: assetUrl('/assets/battlefield/props/wall.webp'),
  gate: assetUrl('/assets/battlefield/props/gate.webp'),
  tower: assetUrl('/assets/battlefield/props/tower.webp'),
  granary: assetUrl('/assets/battlefield/props/granary.webp'),
  keep: assetUrl('/assets/battlefield/props/keep.webp'),
  breached_rubble: assetUrl('/assets/battlefield/props/breached_rubble.webp'),
};

/** 20 種戰場地形對應的無縫紋理貼圖 */
export const TERRAIN_TO_TEXTURE: Record<GrandTerrain, BattlefieldTextureId> = {
  plains: 'plains',
  hill: 'hill',
  highland: 'highland',
  forest: 'forest',
  marsh: 'marsh',
  river: 'river',
  ford: 'shoal',
  bridge: 'river',
  moat: 'moat',
  wall: 'stone',
  gate: 'courtyard',
  tower: 'stone',
  granary: 'courtyard',
  keep: 'courtyard',
  courtyard: 'courtyard',
  ocean: 'ocean',
  shoal: 'shoal',
  reef: 'ocean',
  island: 'hill',
  beach: 'beach',
};

/** 日光黃金時刻寫實風：六角柱三面側牆受光色（左面暖金受光、正面溫潤本色、右面通透陰影） */
export const GOLDEN_HOUR_SIDE_COLORS: Record<GrandTerrain, [string, string, string]> = {
  plains: ['#7d8e4b', '#627239', '#4d5b2d'],
  hill: ['#9c8d52', '#7e7140', '#635831'],
  highland: ['#b0915c', '#8e7347', '#705a36'],
  forest: ['#546c38', '#40532b', '#314021'],
  marsh: ['#5a6f59', '#455745', '#354435'],
  river: ['#3b7da3', '#2d6385', '#224c68'],
  ford: ['#5697ad', '#427b8f', '#326070'],
  bridge: ['#997a49', '#7a6139', '#5e4a2b'],
  moat: ['#326f8f', '#255672', '#1b4259'],
  wall: ['#9c907b', '#7f7462', '#645b4d'],
  gate: ['#947754', '#765e41', '#5c4932'],
  tower: ['#8e8270', '#736859', '#5a5145'],
  granary: ['#a38c5e', '#84704a', '#685839'],
  keep: ['#ad9870', '#8d7b58', '#6f6144'],
  courtyard: ['#b39f78', '#928160', '#73654b'],
  ocean: ['#265c87', '#1d486c', '#153653'],
  shoal: ['#4594a8', '#347788', '#275c6a'],
  reef: ['#3d5361', '#2f414d', '#23323b'],
  island: ['#888a4f', '#6d703e', '#565830'],
  beach: ['#c9ae72', '#a68e5a', '#857146'],
};
