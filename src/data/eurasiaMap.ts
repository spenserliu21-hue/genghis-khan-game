import type {
  Caravan,
  City,
  CultureId,
  Faction,
  General,
  HexTile,
  SpecialtyId,
  TerrainType,
  Unit,
} from '../types/game';
import { getNeighbors, hexDistance, hexKey, parseHexKey } from '../utils/hex';
import { CULTURES } from './cultures';
import { resolveRegionalSpecialty, SPECIALTIES } from './trade';

export const MAP_COLS = 240;
export const MAP_ROWS = 100;

function hashNoise(col: number, row: number): number {
  let n = col * 374761393 + row * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Continuous deterministic value noise in [0, 1] for smooth coastlines & mountain relief.
 */
function valueNoise2D(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smoothstep(x - xi);
  const yf = smoothstep(y - yi);

  const n00 = hashNoise(xi, yi);
  const n10 = hashNoise(xi + 1, yi);
  const n01 = hashNoise(xi, yi + 1);
  const n11 = hashNoise(xi + 1, yi + 1);

  const nx0 = n00 + (n10 - n00) * xf;
  const nx1 = n01 + (n11 - n01) * xf;
  return nx0 + (nx1 - nx0) * yf;
}

/**
 * Multi-octave fractional Brownian motion in [-1, 1].
 */
export function fbm2D(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += (valueNoise2D(x * freq, y * freq) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

function inEllipse(
  u: number,
  v: number,
  cu: number,
  cv: number,
  ru: number,
  rv: number
): boolean {
  const dx = (u - cu) / ru;
  const dy = (v - cv) / rv;
  return dx * dx + dy * dy <= 1;
}

/**
 * Continuous elevation helper in [-1.0, +1.0] for 3D terrain mesh displacement and shading.
 */
export function getElevationAt(col: number, row: number, terrain: TerrainType): number {
  const u = col / Math.max(1, MAP_COLS - 1);
  const v = row / Math.max(1, MAP_ROWS - 1);
  const macro = fbm2D(u * 14 + 3.1, v * 7 + 1.7, 4);
  const detail = fbm2D(u * 38 + 11.4, v * 19 + 5.2, 3);

  switch (terrain) {
    case 'ocean':
      return Math.max(-1.0, Math.min(-0.18, -0.58 + macro * 0.25 + detail * 0.08));
    case 'plains':
      return 0.08 + macro * 0.07 + detail * 0.03;
    case 'steppe':
      return 0.14 + macro * 0.08 + detail * 0.035;
    case 'forest':
      return 0.18 + macro * 0.09 + detail * 0.05;
    case 'desert':
      return 0.16 + macro * 0.11 + detail * 0.06;
    case 'tundra':
      return 0.12 + macro * 0.08 + detail * 0.04;
    case 'hills':
      return 0.38 + Math.abs(macro) * 0.16 + detail * 0.07;
    case 'mountain': {
      // Extra lofty peaks for Himalayas, Tibetan Plateau, Pamir & Alps
      const himalayaBoost = inEllipse(u, v, 0.63, 0.56, 0.09, 0.07) ? 0.22 : 0;
      const pamirBoost = inEllipse(u, v, 0.56, 0.44, 0.05, 0.05) ? 0.14 : 0;
      return Math.min(1.0, 0.66 + himalayaBoost + pamirBoost + Math.abs(macro) * 0.18 + Math.abs(detail) * 0.12);
    }
  }
}

/**
 * Deterministic 240x100 Eurasian continent terrain generator using normalized (u, v)
 * coordinates and multi-octave fbm noise for organic coastlines and dramatic mountain chains.
 */
function generateEurasiaTerrain(cols: number, rows: number): Record<string, TerrainType> {
  const terrains: Record<string, TerrainType> = {};

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1);
      const v = row / (rows - 1);

      const coastNoise = fbm2D(u * 13 + 1.2, v * 7.5 + 2.4, 4);
      const jitterU = coastNoise * 0.018;
      const jitterV = fbm2D(u * 15 + 8.3, v * 8.5 + 4.1, 3) * 0.022;
      const uj = u + jitterU;
      const vj = v + jitterV;

      let isLand = false;

      // --- 1. Base Eurasia landmass ---
      // Northern Eurasia / Siberia / Steppe core
      if (uj >= 0.095 && uj <= 0.905 && vj >= 0.055 && vj <= 0.48) {
        isLand = true;
      }
      // Western Europe (France, Germany, Low Countries)
      if (inEllipse(uj, vj, 0.14, 0.30, 0.078, 0.128)) {
        isLand = true;
      }
      // Iberia peninsula
      if (inEllipse(uj, vj, 0.09, 0.405, 0.039, 0.064)) {
        isLand = true;
      }
      // British Isles
      if (inEllipse(uj, vj, 0.09, 0.238, 0.025, 0.056)) {
        isLand = true;
      }
      // Scandinavia
      if (inEllipse(uj, vj, 0.21, 0.145, 0.052, 0.096)) {
        isLand = true;
      }
      // Italy boot
      if (uj >= 0.178 && uj <= 0.214 && vj >= 0.375 && vj <= 0.525) {
        isLand = true;
      }
      // Balkans / Anatolia
      if (uj >= 0.235 && uj <= 0.395 && vj >= 0.355 && vj <= 0.56) {
        isLand = true;
      }
      // North Africa / Egypt / Levant
      if (uj >= 0.055 && uj <= 0.315 && vj >= 0.60 && vj <= 0.875) {
        isLand = true;
      }
      // Arabian Peninsula & Mesopotamia
      if (uj >= 0.318 && uj <= 0.468 && vj >= 0.515 && vj <= 0.83) {
        isLand = true;
      }
      // Persia & Central Asia
      if (uj >= 0.395 && uj <= 0.655 && vj >= 0.395 && vj <= 0.645) {
        isLand = true;
      }
      // Indian Subcontinent
      if (inEllipse(uj, vj, 0.59, 0.72, 0.065, 0.168)) {
        isLand = true;
      }
      // Sri Lanka
      if (inEllipse(u, v, 0.618, 0.885, 0.012, 0.024)) {
        isLand = true;
      }
      // China & East Asia
      if (uj >= 0.635 && uj <= 0.875 && vj >= 0.30 && vj <= 0.685) {
        isLand = true;
      }
      // Indochina
      if (uj >= 0.688 && uj <= 0.795 && vj >= 0.655 && vj <= 0.845) {
        isLand = true;
      }
      // Korean Peninsula
      if (uj >= 0.858 && uj <= 0.892 && vj >= 0.335 && vj <= 0.465) {
        isLand = true;
      }
      // Japanese Archipelago
      if (
        (uj >= 0.916 && uj <= 0.946 && vj >= 0.33 && vj <= 0.485) ||
        (uj >= 0.904 && uj <= 0.922 && vj >= 0.435 && vj <= 0.495)
      ) {
        isLand = true;
      }
      // Taiwan
      if (inEllipse(u, v, 0.892, 0.635, 0.008, 0.022)) {
        isLand = true;
      }

      // --- 2. Carve Seas, Gulfs & Inland Waters ---
      // North Sea / Baltic gap
      if (inEllipse(uj, vj, 0.15, 0.18, 0.033, 0.042)) {
        isLand = false;
      }
      if (uj >= 0.118 && uj <= 0.136 && vj >= 0.195 && vj <= 0.268) {
        isLand = false; // English Channel
      }
      // Mediterranean Sea
      if (inEllipse(uj, vj, 0.18, 0.545, 0.116, 0.066) && !(uj >= 0.18 && uj <= 0.206 && vj <= 0.505)) {
        isLand = false;
      }
      if (inEllipse(uj, vj, 0.292, 0.562, 0.05, 0.047)) {
        isLand = false;
      }
      // Black Sea
      if (inEllipse(uj, vj, 0.34, 0.422, 0.043, 0.047)) {
        isLand = false;
      }
      // Caspian Sea
      if (inEllipse(uj, vj, 0.44, 0.445, 0.022, 0.092)) {
        isLand = false;
      }
      // Aral Sea (subtle inland sea)
      if (inEllipse(u, v, 0.485, 0.38, 0.011, 0.022)) {
        isLand = false;
      }
      // Red Sea
      if (uj >= 0.312 && uj <= 0.338 && vj >= 0.655 && vj <= 0.845 && vj - uj * 2.0 >= 0.02) {
        isLand = false;
      }
      // Persian Gulf
      if (inEllipse(uj, vj, 0.442, 0.682, 0.034, 0.044)) {
        isLand = false;
      }
      // Yellow Sea / East China Sea
      if (uj >= 0.836 && uj <= 0.864 && vj >= 0.375 && vj <= 0.468) {
        isLand = false;
      }
      if (u >= 0.875 && v >= 0.50) {
        isLand = false;
      }
      // Edge oceans
      if (v >= 0.915 || v <= 0.025 || u <= 0.02 || u >= 0.975) {
        isLand = false;
      }

      if (!isLand) {
        terrains[hexKey(col, row)] = 'ocean';
        continue;
      }

      // --- 3. Assign Biomes with Multi-octave Noise ---
      const bioNoise = fbm2D(u * 22 + 5.7, v * 11 + 9.2, 3);
      const n = hashNoise(col + 17, row + 31);
      let terrain: TerrainType = 'plains';

      if (v <= 0.13 + bioNoise * 0.025) {
        terrain = 'tundra';
      } else if (v <= 0.225 + bioNoise * 0.02 && u <= 0.86) {
        terrain = bioNoise > -0.22 ? 'forest' : 'steppe';
      } else if (u >= 0.26 && u <= 0.795 && v >= 0.20 && v <= 0.365) {
        // Great Eurasian Steppe
        if (u >= 0.402 && u <= 0.432 && v <= 0.305) {
          // Ural Mountains with passes
          terrain = bioNoise > 0.1 ? 'mountain' : 'hills';
        } else {
          terrain = bioNoise > 0.34 ? 'hills' : bioNoise > 0.14 ? 'plains' : 'steppe';
        }
      } else if (u <= 0.285 && v >= 0.24 && v <= 0.505) {
        // Europe
        terrain = bioNoise > 0.22 ? 'forest' : bioNoise < -0.24 ? 'hills' : 'plains';
      } else if (v >= 0.60 && u <= 0.475) {
        // Sahara & Arabian Desert
        terrain = bioNoise > 0.36 ? 'hills' : 'desert';
      } else if (u >= 0.46 && u <= 0.565 && v >= 0.42 && v <= 0.565) {
        // Central Asian desert / steppe
        terrain = bioNoise > -0.05 ? 'desert' : 'steppe';
      } else if (u >= 0.57 && u <= 0.735 && v >= 0.34 && v <= 0.465) {
        // Taklamakan & Gobi
        terrain = bioNoise > -0.12 ? 'desert' : 'steppe';
      } else if (u >= 0.525 && u <= 0.655 && v >= 0.60 && v <= 0.89) {
        // India
        terrain = bioNoise > 0.25 ? 'forest' : bioNoise < -0.22 ? 'hills' : 'plains';
      } else if (u >= 0.69 && u <= 0.89 && v >= 0.34 && v <= 0.84) {
        // China & Indochina
        if (v >= 0.68) {
          terrain = bioNoise > -0.15 ? 'forest' : 'plains';
        } else {
          terrain = bioNoise > 0.28 ? 'hills' : bioNoise > 0.06 ? 'forest' : 'plains';
        }
      } else {
        terrain = n > 0.62 ? 'hills' : 'plains';
      }

      // --- 4. Iconic Mountain Ranges (with navigable historic passes) ---
      // Pyrenees
      if (u >= 0.088 && u <= 0.125 && v >= 0.368 && v <= 0.392) {
        terrain = 'mountain';
      }
      // Alps (leave Brenner / western passes near u=0.185)
      if (u >= 0.15 && u <= 0.224 && v >= 0.342 && v <= 0.376 && !(u >= 0.178 && u <= 0.19)) {
        terrain = 'mountain';
      }
      // Carpathians
      if (u >= 0.242 && u <= 0.285 && v >= 0.315 && v <= 0.365 && bioNoise > -0.05) {
        terrain = 'mountain';
      }
      // Caucasus (leave Darial pass near u=0.39)
      if (u >= 0.372 && u <= 0.415 && v >= 0.44 && v <= 0.468 && !(u >= 0.386 && u <= 0.396)) {
        terrain = 'mountain';
      }
      // Zagros (Persia)
      if (u >= 0.415 && u <= 0.47 && v >= 0.565 && v <= 0.62 && Math.abs((v - 0.565) - (u - 0.415) * 1.0) < 0.022 && !(u >= 0.436 && u <= 0.448)) {
        terrain = 'mountain';
      }
      // Altai (Mongolia western barrier)
      if (u >= 0.59 && u <= 0.665 && v >= 0.24 && v <= 0.275 && bioNoise > -0.05) {
        terrain = 'mountain';
      }
      // Pamir / Tianshan (leave Silk Road pass along v = 0.395..0.435)
      if (u >= 0.54 && u <= 0.608 && ((v >= 0.365 && v <= 0.388) || (v >= 0.445 && v <= 0.478))) {
        terrain = 'mountain';
      }
      // Himalayas & Tibetan Plateau
      if (u >= 0.558 && u <= 0.705 && v >= 0.50 && v <= 0.61) {
        if (v >= 0.52 && v <= 0.59 && !(u >= 0.625 && u <= 0.638 && v >= 0.535 && v <= 0.56)) {
          terrain = 'mountain';
        } else {
          terrain = 'hills';
        }
      }
      // Sichuan / Qinling hills
      if (u >= 0.70 && u <= 0.765 && v >= 0.50 && v <= 0.535) {
        terrain = 'hills';
      }

      // --- 5. Fertile River Valleys & Silk Road Oases ---
      // Nile valley
      if (u >= 0.285 && u <= 0.305 && v >= 0.615 && v <= 0.76) {
        terrain = 'plains';
      }
      // Mesopotamia
      if (u >= 0.378 && u <= 0.418 && v >= 0.555 && v <= 0.635) {
        terrain = 'plains';
      }
      // Transoxiana (Samarkand / Bukhara)
      if (u >= 0.472 && u <= 0.528 && v >= 0.42 && v <= 0.472) {
        terrain = 'plains';
      }
      // Hexi Corridor oasis strip
      if (u >= 0.605 && u <= 0.65 && v >= 0.38 && v <= 0.425) {
        terrain = 'steppe';
      }

      terrains[hexKey(col, row)] = terrain;
    }
  }

  return terrains;
}

export interface FactionSeed {
  id: string;
  name: string;
  rulerName: string;
  culture: CultureId;
  color: string;
  accentColor: string;
  gold: number;
  food: number;
  description: string;
}

export const FACTION_SEEDS: FactionSeed[] = [
  {
    id: 'mongol',
    name: '蒙古帝國',
    rulerName: '鐵木真',
    culture: 'mongol',
    color: '#c98a2c',
    accentColor: '#f3d18a',
    gold: 1050,
    food: 1300,
    description: '1206 年鐵木真於斡難河畔統一各部稱成吉思汗，雄踞草原，蓄勢席捲歐亞。',
  },
  {
    id: 'jin',
    name: '大金帝國',
    rulerName: '完顏璟',
    culture: 'chinese',
    color: '#8f4785',
    accentColor: '#e4b7de',
    gold: 1200,
    food: 1500,
    description: '統治華北與中原的強大王朝，兼具女真騎兵底蘊與中原雄厚財賦。',
  },
  {
    id: 'song',
    name: '南宋',
    rulerName: '趙擴',
    culture: 'chinese',
    color: '#b83b2e',
    accentColor: '#f5b3aa',
    gold: 1450,
    food: 1750,
    description: '坐擁江南富庶農商之地，人口稠密、商業與學術冠絕東方，但需強化邊防。',
  },
  {
    id: 'xia',
    name: '西夏',
    rulerName: '李安全',
    culture: 'chinese',
    color: '#5f7e43',
    accentColor: '#c4dea8',
    gold: 900,
    food: 1050,
    description: '扼守河西走廊與絲路咽喉，東西商旅必經之地，戰略地位極為關鍵。',
  },
  {
    id: 'khwarazm',
    name: '花剌子模',
    rulerName: '摩訶末',
    culture: 'islamic',
    color: '#1d7a63',
    accentColor: '#98e2cd',
    gold: 1400,
    food: 1350,
    description: '掌控中亞與兩河流域的伊斯蘭大帝國，商貿繁盛、學府林立、都市富裕。',
  },
  {
    id: 'europe',
    name: '西歐聯邦',
    rulerName: '腓力二世',
    culture: 'european',
    color: '#345e8e',
    accentColor: '#a8ccf5',
    gold: 1350,
    food: 1400,
    description: '以法蘭西王國與地中海要港為核心的西方勢力，城塞堅固、商路暢通。',
  },
];

interface CitySeed {
  id: string;
  name: string;
  col: number;
  row: number;
  factionId: string;
  culture: CultureId;
  scale: number;
  population: number;
  agriculture: number;
  pastoral: number;
  commerce: number;
  defense: number;
  specialtyId: SpecialtyId;
}

export const CITY_SEEDS: CitySeed[] = [
  // Mongol Empire (Mongolian Steppe)
  {
    id: 'karakorum',
    name: '哈拉和林',
    col: 166,
    row: 26,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 3,
    population: 18500,
    agriculture: 28,
    pastoral: 84,
    commerce: 46,
    defense: 55,
    specialtyId: 'warhorses',
  },
  {
    id: 'kerulen',
    name: '克魯倫',
    col: 185,
    row: 24,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 2,
    population: 13000,
    agriculture: 24,
    pastoral: 80,
    commerce: 36,
    defense: 48,
    specialtyId: 'furs_dairy',
  },

  // Jin Dynasty (North China)
  {
    id: 'zhongdu',
    name: '中都',
    col: 192,
    row: 36,
    factionId: 'jin',
    culture: 'chinese',
    scale: 4,
    population: 35000,
    agriculture: 70,
    pastoral: 50,
    commerce: 68,
    defense: 75,
    specialtyId: 'iron_weapons',
  },
  {
    id: 'taiyuan',
    name: '太原',
    col: 182,
    row: 40,
    factionId: 'jin',
    culture: 'chinese',
    scale: 3,
    population: 24000,
    agriculture: 64,
    pastoral: 46,
    commerce: 60,
    defense: 78,
    specialtyId: 'fen_liquor_iron',
  },
  {
    id: 'bianjing',
    name: '汴京',
    col: 192,
    row: 46,
    factionId: 'jin',
    culture: 'chinese',
    scale: 4,
    population: 37000,
    agriculture: 78,
    pastoral: 36,
    commerce: 72,
    defense: 68,
    specialtyId: 'central_brocade',
  },

  // Southern Song (Central & South China)
  {
    id: 'chengdu',
    name: '成都',
    col: 170,
    row: 58,
    factionId: 'song',
    culture: 'chinese',
    scale: 3,
    population: 29500,
    agriculture: 80,
    pastoral: 30,
    commerce: 66,
    defense: 72,
    specialtyId: 'shu_tea',
  },
  {
    id: 'xiangyang',
    name: '襄陽',
    col: 187,
    row: 56,
    factionId: 'song',
    culture: 'chinese',
    scale: 3,
    population: 26500,
    agriculture: 72,
    pastoral: 28,
    commerce: 62,
    defense: 82,
    specialtyId: 'grain_herbs',
  },
  {
    id: 'linan',
    name: '臨安',
    col: 206,
    row: 58,
    factionId: 'song',
    culture: 'chinese',
    scale: 5,
    population: 49000,
    agriculture: 85,
    pastoral: 24,
    commerce: 88,
    defense: 70,
    specialtyId: 'silk_porcelain',
  },

  // Western Xia (Hexi Corridor)
  {
    id: 'xingqing',
    name: '興慶',
    col: 170,
    row: 40,
    factionId: 'xia',
    culture: 'chinese',
    scale: 3,
    population: 19500,
    agriculture: 55,
    pastoral: 64,
    commerce: 58,
    defense: 68,
    specialtyId: 'salt_cashmere',
  },
  {
    id: 'dunhuang',
    name: '敦煌',
    col: 149,
    row: 40,
    factionId: 'xia',
    culture: 'chinese',
    scale: 2,
    population: 14000,
    agriculture: 38,
    pastoral: 52,
    commerce: 76,
    defense: 58,
    specialtyId: 'jade_scrolls',
  },

  // Khwarazmian Empire (Central Asia & Middle East)
  {
    id: 'samarkand',
    name: '撒馬爾罕',
    col: 122,
    row: 44,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 4,
    population: 34000,
    agriculture: 58,
    pastoral: 56,
    commerce: 86,
    defense: 72,
    specialtyId: 'samarkand_paper',
  },
  {
    id: 'bukhara',
    name: '布哈拉',
    col: 115,
    row: 46,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 3,
    population: 26000,
    agriculture: 52,
    pastoral: 50,
    commerce: 80,
    defense: 64,
    specialtyId: 'carpets_books',
  },
  {
    id: 'baghdad',
    name: '巴格達',
    col: 94,
    row: 58,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 4,
    population: 39000,
    agriculture: 64,
    pastoral: 46,
    commerce: 84,
    defense: 70,
    specialtyId: 'damascus_steel',
  },
  {
    id: 'cairo',
    name: '開羅',
    col: 70,
    row: 64,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 3,
    population: 31000,
    agriculture: 68,
    pastoral: 40,
    commerce: 78,
    defense: 66,
    specialtyId: 'spices_cotton',
  },

  // Europe & Eastern Europe
  {
    id: 'paris',
    name: '巴黎',
    col: 31,
    row: 30,
    factionId: 'europe',
    culture: 'european',
    scale: 4,
    population: 33000,
    agriculture: 72,
    pastoral: 48,
    commerce: 74,
    defense: 76,
    specialtyId: 'wine_wool',
  },
  {
    id: 'venice',
    name: '威尼斯',
    col: 48,
    row: 40,
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 25500,
    agriculture: 52,
    pastoral: 36,
    commerce: 86,
    defense: 72,
    specialtyId: 'venetian_glass',
  },
  {
    id: 'rome',
    name: '羅馬',
    col: 46,
    row: 48,
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 24000,
    agriculture: 60,
    pastoral: 42,
    commerce: 70,
    defense: 74,
    specialtyId: 'marble_relics',
  },
  {
    id: 'constantinople',
    name: '君士坦丁堡',
    col: 72,
    row: 46,
    factionId: 'europe',
    culture: 'european',
    scale: 4,
    population: 36000,
    agriculture: 60,
    pastoral: 44,
    commerce: 82,
    defense: 86,
    specialtyId: 'imperial_purple',
  },
  {
    id: 'kiev',
    name: '基輔',
    col: 74,
    row: 28,
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 22000,
    agriculture: 64,
    pastoral: 54,
    commerce: 66,
    defense: 68,
    specialtyId: 'amber_honey',
  },
];

interface GeneralSeed {
  id: string;
  name: string;
  factionId: string;
  cityId: string;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  loyalty: number;
  isRuler: boolean;
  title: string;
}

export const GENERAL_SEEDS: GeneralSeed[] = [
  // Mongol
  { id: 'genghis', name: '鐵木真', factionId: 'mongol', cityId: 'karakorum', leadership: 99, combat: 92, intellect: 90, politics: 88, loyalty: 100, isRuler: true, title: '成吉思汗' },
  { id: 'subutai', name: '速不台', factionId: 'mongol', cityId: 'karakorum', leadership: 97, combat: 90, intellect: 91, politics: 70, loyalty: 98, isRuler: false, title: '大那顏' },
  { id: 'jebe', name: '哲別', factionId: 'mongol', cityId: 'kerulen', leadership: 93, combat: 94, intellect: 82, politics: 62, loyalty: 96, isRuler: false, title: '神射手' },
  { id: 'muqali', name: '木華黎', factionId: 'mongol', cityId: 'kerulen', leadership: 92, combat: 86, intellect: 84, politics: 80, loyalty: 97, isRuler: false, title: '太師國王' },

  // Jin
  { id: 'wanyanjing', name: '完顏璟', factionId: 'jin', cityId: 'zhongdu', leadership: 78, combat: 72, intellect: 82, politics: 84, loyalty: 100, isRuler: true, title: '金章宗' },
  { id: 'wanyancs', name: '完顏陳和尚', factionId: 'jin', cityId: 'taiyuan', leadership: 91, combat: 92, intellect: 80, politics: 68, loyalty: 96, isRuler: false, title: '忠孝軍統帥' },
  { id: 'puxianwannu', name: '蒲鮮萬奴', factionId: 'jin', cityId: 'bianjing', leadership: 82, combat: 84, intellect: 75, politics: 74, loyalty: 82, isRuler: false, title: '宣撫使' },

  // Song
  { id: 'zhaokuo', name: '趙擴', factionId: 'song', cityId: 'linan', leadership: 62, combat: 54, intellect: 68, politics: 72, loyalty: 100, isRuler: true, title: '宋寧宗' },
  { id: 'xinqiji', name: '辛棄疾', factionId: 'song', cityId: 'xiangyang', leadership: 88, combat: 85, intellect: 90, politics: 86, loyalty: 96, isRuler: false, title: '龍圖閣待制' },
  { id: 'yuelin', name: '孟宗政', factionId: 'song', cityId: 'chengdu', leadership: 86, combat: 84, intellect: 80, politics: 76, loyalty: 94, isRuler: false, title: '荊鄂統制' },

  // Xia
  { id: 'lianquan', name: '李安全', factionId: 'xia', cityId: 'xingqing', leadership: 76, combat: 74, intellect: 77, politics: 78, loyalty: 100, isRuler: true, title: '夏襄宗' },
  { id: 'weimingleg', name: '嵬名令公', factionId: 'xia', cityId: 'dunhuang', leadership: 84, combat: 82, intellect: 79, politics: 75, loyalty: 92, isRuler: false, title: '河西守將' },

  // Khwarazm
  { id: 'muhammad', name: '摩訶末', factionId: 'khwarazm', cityId: 'samarkand', leadership: 84, combat: 80, intellect: 78, politics: 82, loyalty: 100, isRuler: true, title: '沙阿蘇丹' },
  { id: 'khujandi', name: '法赫爾丁', factionId: 'khwarazm', cityId: 'bukhara', leadership: 78, combat: 74, intellect: 88, politics: 86, loyalty: 90, isRuler: false, title: '布哈拉長官' },
  { id: 'jalal', name: '札蘭丁', factionId: 'khwarazm', cityId: 'baghdad', leadership: 93, combat: 94, intellect: 84, politics: 76, loyalty: 95, isRuler: false, title: '皇儲名將' },
  { id: 'temurmalik', name: '帖木兒滅里', factionId: 'khwarazm', cityId: 'cairo', leadership: 87, combat: 89, intellect: 80, politics: 72, loyalty: 93, isRuler: false, title: '守備總督' },

  // Europe
  { id: 'philip2', name: '腓力二世', factionId: 'europe', cityId: 'paris', leadership: 87, combat: 79, intellect: 88, politics: 91, loyalty: 100, isRuler: true, title: '法蘭西國王' },
  { id: 'dandolo', name: '丹多洛', factionId: 'europe', cityId: 'venice', leadership: 80, combat: 68, intellect: 92, politics: 93, loyalty: 91, isRuler: false, title: '威尼斯總督' },
  { id: 'innocent', name: '奧諾里烏斯', factionId: 'europe', cityId: 'rome', leadership: 72, combat: 58, intellect: 88, politics: 90, loyalty: 92, isRuler: false, title: '羅馬執政官' },
  { id: 'baldwin', name: '鮑德溫', factionId: 'europe', cityId: 'constantinople', leadership: 84, combat: 86, intellect: 77, politics: 76, loyalty: 90, isRuler: false, title: '拉丁騎士團長' },
  { id: 'mstislav', name: '姆斯季斯拉夫', factionId: 'europe', cityId: 'kiev', leadership: 86, combat: 85, intellect: 76, politics: 74, loyalty: 90, isRuler: false, title: '羅斯公爵' },
];

const STARTER_ROAD_LINKS: Array<[string, string]> = [
  ['karakorum', 'kerulen'],
  ['zhongdu', 'taiyuan'],
  ['taiyuan', 'bianjing'],
  ['linan', 'xiangyang'],
  ['xiangyang', 'chengdu'],
  ['xingqing', 'dunhuang'],
  ['samarkand', 'bukhara'],
  ['paris', 'venice'],
  ['venice', 'rome'],
];

function connectStarterRoad(
  tiles: Record<string, HexTile>,
  from: { col: number; row: number },
  to: { col: number; row: number },
  cols: number,
  rows: number
) {
  const startKey = hexKey(from.col, from.row);
  const endKey = hexKey(to.col, to.row);
  const parent = new Map<string, string | null>([[startKey, null]]);
  const queue: string[] = [startKey];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === endKey) break;
    const { col, row } = parseHexKey(cur);
    const neighbors = getNeighbors(col, row, cols, rows);
    neighbors.sort((a, b) => hexDistance(a, to) - hexDistance(b, to));
    for (const n of neighbors) {
      const nk = hexKey(n.col, n.row);
      if (parent.has(nk)) continue;
      const nt = tiles[nk];
      if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') continue;
      parent.set(nk, cur);
      queue.push(nk);
    }
  }

  if (!parent.has(endKey)) return;
  let cursor: string | null = endKey;
  while (cursor) {
    const tile = tiles[cursor];
    if (tile) tile.hasRoad = true;
    cursor = parent.get(cursor) ?? null;
  }
}

export interface RiverDef {
  id: string;
  name: string;
  points: Array<{ col: number; row: number }>;
}

export const EURASIA_RIVERS: RiverDef[] = [
  {
    id: 'yellow_river',
    name: '黃河',
    points: [
      { col: 161, row: 40 },
      { col: 170, row: 40 },
      { col: 180, row: 40 },
      { col: 190, row: 44 },
      { col: 202, row: 42 },
    ],
  },
  {
    id: 'yangtze',
    name: '長江',
    points: [
      { col: 165, row: 56 },
      { col: 170, row: 58 },
      { col: 180, row: 58 },
      { col: 187, row: 56 },
      { col: 199, row: 56 },
      { col: 209, row: 56 },
    ],
  },
  {
    id: 'onon_kerulen',
    name: '斡難－克魯倫河',
    points: [
      { col: 163, row: 24 },
      { col: 173, row: 24 },
      { col: 185, row: 24 },
      { col: 197, row: 22 },
    ],
  },
  {
    id: 'tigris_euphrates',
    name: '兩河流域',
    points: [
      { col: 86, row: 50 },
      { col: 91, row: 54 },
      { col: 94, row: 58 },
      { col: 101, row: 64 },
      { col: 104, row: 66 },
    ],
  },
  {
    id: 'nile',
    name: '尼羅河',
    points: [
      { col: 70, row: 82 },
      { col: 70, row: 74 },
      { col: 70, row: 68 },
      { col: 70, row: 64 },
      { col: 70, row: 60 },
    ],
  },
  {
    id: 'danube',
    name: '多瑙河',
    points: [
      { col: 46, row: 32 },
      { col: 55, row: 34 },
      { col: 62, row: 38 },
      { col: 70, row: 40 },
      { col: 74, row: 42 },
    ],
  },
  {
    id: 'dnieper',
    name: '第聶伯河',
    points: [
      { col: 72, row: 20 },
      { col: 74, row: 28 },
      { col: 79, row: 36 },
      { col: 82, row: 40 },
    ],
  },
  {
    id: 'volga',
    name: '伏爾加河',
    points: [
      { col: 101, row: 22 },
      { col: 103, row: 30 },
      { col: 106, row: 36 },
    ],
  },
  {
    id: 'amu_darya',
    name: '阿姆河',
    points: [
      { col: 132, row: 48 },
      { col: 124, row: 46 },
      { col: 118, row: 44 },
      { col: 116, row: 39 },
    ],
  },
  {
    id: 'indus',
    name: '印度河',
    points: [
      { col: 135, row: 58 },
      { col: 133, row: 66 },
      { col: 131, row: 74 },
      { col: 130, row: 81 },
    ],
  },
  {
    id: 'ganges',
    name: '恆河',
    points: [
      { col: 134, row: 62 },
      { col: 142, row: 66 },
      { col: 149, row: 70 },
      { col: 154, row: 74 },
    ],
  },
];

export function buildEurasiaWorld(playerFactionId: string): {
  tiles: Record<string, HexTile>;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  generals: Record<string, General>;
  units: Record<string, Unit>;
  caravans: Record<string, Caravan>;
} {
  const terrainMap = generateEurasiaTerrain(MAP_COLS, MAP_ROWS);
  const tiles: Record<string, HexTile> = {};

  for (let row = 0; row < MAP_ROWS; row++) {
    for (let col = 0; col < MAP_COLS; col++) {
      const key = hexKey(col, row);
      tiles[key] = {
        col,
        row,
        terrain: terrainMap[key] ?? 'ocean',
        hasRoad: false,
        improvement: 'none',
        ownerFactionId: null,
        cityId: null,
        hasRiver: false,
      };
    }
  }

  // Mark tiles along Eurasian major river courses
  for (const river of EURASIA_RIVERS) {
    for (let i = 0; i < river.points.length - 1; i++) {
      const a = river.points[i];
      const b = river.points[i + 1];
      const steps = Math.max(Math.abs(b.col - a.col), Math.abs(b.row - a.row), 1) * 2;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const c = Math.round(a.col + (b.col - a.col) * t);
        const r = Math.round(a.row + (b.row - a.row) * t);
        const tile = tiles[hexKey(c, r)];
        if (tile && tile.terrain !== 'ocean' && tile.terrain !== 'mountain') {
          tile.hasRiver = true;
        }
      }
    }
  }

  const factions: Record<string, Faction> = {};
  for (const seed of FACTION_SEEDS) {
    factions[seed.id] = {
      ...seed,
      isPlayer: seed.id === playerFactionId,
    };
  }

  const cities: Record<string, City> = {};
  for (const seed of CITY_SEEDS) {
    const key = hexKey(seed.col, seed.row);
    const tile = tiles[key];
    if (!tile) continue;

    // Guarantee city hex is valid land
    if (tile.terrain === 'ocean' || tile.terrain === 'mountain') {
      tile.terrain = 'plains';
    }
    const specDef = SPECIALTIES[seed.specialtyId];
    tile.cityId = seed.id;
    tile.hasRoad = true;
    tile.ownerFactionId = seed.factionId;
    tile.specialty = specDef.name;

    const cultureInfo = CULTURES[seed.culture];
    cities[seed.id] = {
      id: seed.id,
      name: seed.name,
      col: seed.col,
      row: seed.row,
      factionId: seed.factionId,
      culture: seed.culture,
      scale: seed.scale,
      population: seed.population,
      gold: Math.round(seed.scale * 160),
      food: Math.round(seed.scale * 220),
      loyalty: 82,
      agriculture: seed.agriculture,
      pastoral: seed.pastoral,
      commerce: seed.commerce,
      defense: seed.defense,
      taxRate: 'normal',
      specialtyId: seed.specialtyId,
      specialty: specDef.name,
      cultureLevels: { ...cultureInfo.baseCultureLevels },
      investedThisTurn: false,
    };

    // Ensure at least 2 passable neighbors around coastal/mountain-edge cities
    const neighbors = getNeighbors(seed.col, seed.row, MAP_COLS, MAP_ROWS);
    let passableNeighbors = neighbors.filter((n) => {
      const nt = tiles[hexKey(n.col, n.row)];
      return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain';
    });
    if (passableNeighbors.length < 2) {
      for (const n of neighbors) {
        const nt = tiles[hexKey(n.col, n.row)];
        if (nt && (nt.terrain === 'ocean' || nt.terrain === 'mountain')) {
          nt.terrain = 'plains';
          passableNeighbors = neighbors.filter((nb) => {
            const nbt = tiles[hexKey(nb.col, nb.row)];
            return nbt && nbt.terrain !== 'ocean' && nbt.terrain !== 'mountain';
          });
          if (passableNeighbors.length >= 2) break;
        }
      }
    }

    // Expanded claim territory around city (radius 3 for scale >= 4, radius 2 otherwise)
    const claimRadius = seed.scale >= 4 ? 3 : 2;
    for (
      let r = Math.max(0, seed.row - claimRadius);
      r <= Math.min(MAP_ROWS - 1, seed.row + claimRadius);
      r++
    ) {
      for (
        let c = Math.max(0, seed.col - claimRadius);
        c <= Math.min(MAP_COLS - 1, seed.col + claimRadius);
        c++
      ) {
        if (hexDistance({ col: seed.col, row: seed.row }, { col: c, row: r }) > claimRadius) {
          continue;
        }
        const nt = tiles[hexKey(c, r)];
        if (nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain' && !nt.ownerFactionId) {
          nt.ownerFactionId = seed.factionId;
        }
      }
    }

    // Seed 1-2 initial improvements adjacent to city
    let seededPrimary = false;
    let seededSecondary = false;
    for (const n of neighbors) {
      const nt = tiles[hexKey(n.col, n.row)];
      if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') continue;
      if (!nt.cityId && nt.improvement === 'none') {
        if (!seededPrimary) {
          if (
            seed.culture === 'mongol' &&
            (nt.terrain === 'steppe' || nt.terrain === 'plains' || nt.terrain === 'hills')
          ) {
            nt.improvement = 'pasture';
            seededPrimary = true;
          } else if (
            nt.terrain === 'plains' ||
            nt.terrain === 'steppe' ||
            nt.terrain === 'forest'
          ) {
            nt.improvement = 'farm';
            seededPrimary = true;
          } else if (nt.terrain === 'desert' || nt.terrain === 'hills') {
            nt.improvement = 'market';
            seededPrimary = true;
          }
        } else if (!seededSecondary && seed.scale >= 4) {
          if (nt.terrain === 'plains' || nt.terrain === 'steppe' || nt.terrain === 'hills') {
            nt.improvement = 'village';
            seededSecondary = true;
          }
        }
      }
    }
  }

  // Seed ~65 well-spaced wild regional specialty resource nodes across 240x100 Eurasia
  const seededResources: Array<{ col: number; row: number }> = [];
  const prioritySpots: Array<[number, number]> = [
    [223, 42], // Japan (japanese_lacquer)
    [209, 40], // Korea (korean_ginseng)
    [142, 72], // India (indian_spices_gems)
    [178, 74], // Indochina (southeast_ivory)
    [94, 72],  // Arabia (arabian_frankincense)
    [113, 56], // Persia (persian_turquoise)
    [22, 40],  // Iberia (iberian_olive_silver)
    [53, 14],  // Scandinavia / Baltic (amber_honey)
    [132, 12], // Siberia (siberian_sable)
    [175, 12], // Eastern Siberia (siberian_sable)
    [67, 32],  // Pontic Steppe
    [115, 28], // Kazakh Steppe
    [163, 30], // Near Karakorum (wild horses)
    [202, 56], // Near Linan (silk)
    [173, 56], // Near Chengdu (tea)
    [34, 28],  // Near Paris (wine/wool)
    [122, 46], // Within 2 hexes of Samarkand -> resolves to persian_turquoise
  ];

  const tryPlaceResource = (col: number, row: number) => {
    const t = tiles[hexKey(col, row)];
    if (!t || t.terrain === 'ocean' || t.terrain === 'mountain' || t.cityId || t.resourceSpecialtyId) {
      return false;
    }
    const resId = resolveRegionalSpecialty(col, row, t.terrain, MAP_COLS, MAP_ROWS);
    t.resourceSpecialtyId = resId;
    t.specialty = SPECIALTIES[resId].name;
    seededResources.push({ col, row });
    return true;
  };

  for (const [col, row] of prioritySpots) {
    if (!tryPlaceResource(col, row)) {
      const nb = getNeighbors(col, row, MAP_COLS, MAP_ROWS).find((n) => {
        const nt = tiles[hexKey(n.col, n.row)];
        return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain' && !nt.cityId;
      });
      if (nb) tryPlaceResource(nb.col, nb.row);
    }
  }

  for (let row = 6; row < MAP_ROWS - 12; row += 4) {
    for (let col = 12; col < MAP_COLS - 10; col += 6) {
      if (seededResources.length >= 65) break;
      const noise = hashNoise(col * 3 + 5, row * 7 + 11);
      if (noise < 0.34) continue;
      const tooClose = seededResources.some(
        (p) => hexDistance(p, { col, row }) < 10
      );
      if (tooClose) continue;
      tryPlaceResource(col, row);
    }
  }

  // Connect intra-faction starter road networks
  for (const [fromId, toId] of STARTER_ROAD_LINKS) {
    const fromCity = cities[fromId];
    const toCity = cities[toId];
    if (fromCity && toCity) {
      connectStarterRoad(tiles, fromCity, toCity, MAP_COLS, MAP_ROWS);
    }
  }

  const generals: Record<string, General> = {};
  for (const g of GENERAL_SEEDS) {
    generals[g.id] = { ...g };
  }

  // Create starting Work Corps & Scout unit at each faction's capital (first city)
  const units: Record<string, Unit> = {};
  let unitCounter = 1;
  for (const faction of Object.values(factions)) {
    const factionCities = Object.values(cities).filter((c) => c.factionId === faction.id);
    const capital = factionCities[0];
    if (!capital) continue;

    const workerId = `unit_${unitCounter++}`;
    units[workerId] = {
      id: workerId,
      name: `${faction.name.slice(0, 2)}第一工作隊`,
      type: 'worker',
      factionId: faction.id,
      col: capital.col,
      row: capital.row,
      ap: 6,
      maxAp: 6,
      strength: 30,
    };

    const secondCity = factionCities[1];
    const scoutTarget = secondCity
      ? { col: secondCity.col, row: secondCity.row }
      : getNeighbors(capital.col, capital.row, MAP_COLS, MAP_ROWS).find((n) => {
          const nt = tiles[hexKey(n.col, n.row)];
          return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain';
        }) ?? { col: capital.col, row: capital.row };

    const scoutId = `unit_${unitCounter++}`;
    units[scoutId] = {
      id: scoutId,
      name: `${faction.name.slice(0, 2)}巡邏騎兵`,
      type: 'scout',
      factionId: faction.id,
      col: scoutTarget.col,
      row: scoutTarget.row,
      ap: 9,
      maxAp: 9,
      strength: 100,
    };
  }

  return { tiles, factions, cities, generals, units, caravans: {} };
}
