import type {
  BuildActionType,
  CultureId,
  CultureLevels,
  ImprovementType,
  Season,
  TerrainType,
} from '../types/game';

export interface CultureInfo {
  id: CultureId;
  name: string;
  shortName: string;
  badgeColor: string;
  architectureStyle: string;
  strengths: string;
  description: string;
  baseCultureLevels: CultureLevels;
  newCityNames: string[];
}

export const CULTURES: Record<CultureId, CultureInfo> = {
  mongol: {
    id: 'mongol',
    name: '蒙古遊牧文化圈',
    shortName: '蒙古',
    badgeColor: '#c98a2c',
    architectureStyle: '金帳斡耳朵',
    strengths: '牧畜、騎射戰術、草原機動',
    description: '馳騁歐亞草原的遊牧文明，擅長牧畜與長途奔襲，若能吸納中原農工與商業技術將所向披靡。',
    baseCultureLevels: {
      agriculture: 18,
      pasture: 72,
      commerce: 30,
      architecture: 24,
      tactics: 76,
      scholarship: 22,
    },
    newCityNames: ['撒里怯兒', '別失八里', '阿力麻里', '斡難河城', '土拉鎮', '巴爾虎'],
  },
  chinese: {
    id: 'chinese',
    name: '中華農耕文化圈',
    shortName: '中華',
    badgeColor: '#b53a2d',
    architectureStyle: '重簷城闕',
    strengths: '農耕水利、城防建築、學術文治',
    description: '擁有高度發達的農業、人口規模與手工業體系，城防堅固、財稅豐厚，是歐亞東方的核心文明。',
    baseCultureLevels: {
      agriculture: 78,
      pasture: 32,
      commerce: 68,
      architecture: 74,
      tactics: 58,
      scholarship: 76,
    },
    newCityNames: ['太原', '洛陽', '長安', '揚州', '泉州', '平陽', '幽州', '荊州'],
  },
  islamic: {
    id: 'islamic',
    name: '伊斯蘭商貿文化圈',
    shortName: '伊斯蘭',
    badgeColor: '#1f7a63',
    architectureStyle: '穹頂宣禮塔',
    strengths: '商隊貿易、天文學術、沙漠適應',
    description: '橫跨絲路中樞與兩河流域的商業學術巨擘，商業與學堂收益卓越，串聯東西方物資與文化。',
    baseCultureLevels: {
      agriculture: 50,
      pasture: 48,
      commerce: 80,
      architecture: 68,
      tactics: 62,
      scholarship: 78,
    },
    newCityNames: ['布哈拉', '內沙布爾', '赫拉特', '大馬士革', '設拉子', '梅爾夫'],
  },
  european: {
    id: 'european',
    name: '歐洲城堡文化圈',
    shortName: '歐洲',
    badgeColor: '#365e8d',
    architectureStyle: '石砌要塞',
    strengths: '石造建築、重裝戰術、地中海商港',
    description: '城邦與王國林立的西方文明，擁有堅固石造城塞與活躍的海洋貿易據點。',
    baseCultureLevels: {
      agriculture: 58,
      pasture: 46,
      commerce: 64,
      architecture: 76,
      tactics: 66,
      scholarship: 62,
    },
    newCityNames: ['羅馬', '維也納', '基輔', '倫敦', '里昂', '熱那亞'],
  },
};

export interface TerrainInfo {
  id: TerrainType;
  name: string;
  fillColor: string;
  strokeColor: string;
  baseMoveCost: number;
  passable: boolean;
  foodBonus: number;
  goldBonus: number;
  description: string;
}

export const TERRAINS: Record<TerrainType, TerrainInfo> = {
  ocean: {
    id: 'ocean',
    name: '海洋／大湖',
    fillColor: '#7b99a8',
    strokeColor: '#5e7d8d',
    baseMoveCost: Infinity,
    passable: false,
    foodBonus: 0,
    goldBonus: 0,
    description: '浩瀚水域，陸上部隊無法直接通行。',
  },
  plains: {
    id: 'plains',
    name: '肥沃平原',
    fillColor: '#b7c785',
    strokeColor: '#96a965',
    baseMoveCost: 1,
    passable: true,
    foodBonus: 25,
    goldBonus: 10,
    description: '最適合開墾農田、建立村落與市場的富饒土地。',
  },
  steppe: {
    id: 'steppe',
    name: '遼闊草原',
    fillColor: '#cbbd75',
    strokeColor: '#aa9c58',
    baseMoveCost: 1,
    passable: true,
    foodBonus: 15,
    goldBonus: 8,
    description: '遊牧民族的天然牧場，適合畜牧與騎兵快速機動。',
  },
  forest: {
    id: 'forest',
    name: '茂密森林',
    fillColor: '#7f9c6b',
    strokeColor: '#5f7b4d',
    baseMoveCost: 1.5,
    passable: true,
    foodBonus: 12,
    goldBonus: 12,
    description: '富含木材與獵物，可建立村落或修路改善通行。',
  },
  desert: {
    id: 'desert',
    name: '荒漠戈壁',
    fillColor: '#dec28d',
    strokeColor: '#bfa06b',
    baseMoveCost: 1.75,
    passable: true,
    foodBonus: 0,
    goldBonus: 10,
    description: '絲綢之路必經之地，修築街道能大幅降低行軍損耗。',
  },
  hills: {
    id: 'hills',
    name: '丘陵高地',
    fillColor: '#b89f78',
    strokeColor: '#977f59',
    baseMoveCost: 1.5,
    passable: true,
    foodBonus: 10,
    goldBonus: 16,
    description: '易守難攻的地形，適合放牧與修築城鎮防線。',
  },
  mountain: {
    id: 'mountain',
    name: '險峻山脈',
    fillColor: '#8d8173',
    strokeColor: '#6d6255',
    baseMoveCost: Infinity,
    passable: false,
    foodBonus: 0,
    goldBonus: 0,
    description: '天險屏障，阻隔大軍通行，僅能繞經戰略隘口。',
  },
  tundra: {
    id: 'tundra',
    name: '北境苔原',
    fillColor: '#c8cfcc',
    strokeColor: '#a2aba7',
    baseMoveCost: 2,
    passable: true,
    foodBonus: 5,
    goldBonus: 8,
    description: '寒冷的北方荒原，冬季行軍消耗極大，適合建立牧場。',
  },
};

export interface BuildActionDef {
  action: BuildActionType;
  label: string;
  goldCost: number;
  foodCost: number;
  apCost: number;
  allowedTerrains: TerrainType[];
  summary: string;
  consumesUnit?: boolean;
}

export const BUILD_ACTIONS: Record<BuildActionType, BuildActionDef> = {
  road: {
    action: 'road',
    label: '修築街道',
    goldCost: 60,
    foodCost: 20,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest', 'desert', 'hills', 'tundra'],
    summary: '使該格移動消耗降為 0.5；串聯都市後可增加每季商業與貿易收入。',
  },
  demolish_road: {
    action: 'demolish_road',
    label: '拆除街道',
    goldCost: 20,
    foodCost: 10,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest', 'desert', 'hills', 'tundra'],
    summary: '拆除該格街道，恢復原始地形移動消耗；可用於重整路網或切斷敵軍通道。',
  },
  farm: {
    action: 'farm',
    label: '開墾農田',
    goldCost: 100,
    foodCost: 30,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest'],
    summary: '提升鄰近都市農業與糧食產量（秋季收成再 +40%）。',
  },
  pasture: {
    action: 'pasture',
    label: '建設牧場',
    goldCost: 90,
    foodCost: 25,
    apCost: 1,
    allowedTerrains: ['steppe', 'plains', 'hills', 'tundra'],
    summary: '提升牧畜與騎兵徵召潛力，穩定產出糧食與皮革收入。',
  },
  village: {
    action: 'village',
    label: '建立村落',
    goldCost: 130,
    foodCost: 50,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest', 'hills'],
    summary: '同時增加領地人口成長、糧食與稅收，並擴張周邊領土。',
  },
  market: {
    action: 'market',
    label: '建造市場',
    goldCost: 160,
    foodCost: 20,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'desert', 'hills', 'forest'],
    summary: '顯著提升鄰近都市每季金錢稅收與商業文化。',
  },
  academy: {
    action: 'academy',
    label: '興建學堂',
    goldCost: 200,
    foodCost: 30,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'hills', 'forest'],
    summary: '提升附近都市治安民忠與學術／戰術文化成長。',
  },
  new_city: {
    action: 'new_city',
    label: '築造新都市',
    goldCost: 420,
    foodCost: 240,
    apCost: 2,
    allowedTerrains: ['plains', 'steppe', 'forest', 'hills', 'desert'],
    summary: '消耗此工作隊建立一座全新都市（須距離現有都市至少 3 格）。',
    consumesUnit: true,
  },
};

export const IMPROVEMENT_LABELS: Record<ImprovementType, string> = {
  none: '無建設',
  farm: '農田',
  pasture: '牧場',
  village: '村落',
  market: '市場',
  academy: '學堂',
};

export const SEASON_LABELS: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬',
};

export const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const UNIT_COSTS = {
  worker: {
    label: '工作隊',
    gold: 150,
    food: 100,
    maxAp: 4,
    strength: 30,
    description: '可於大地圖修築／拆除街道、開墾農田牧場、建村設市與築造新都市。',
  },
  scout: {
    label: '輕騎巡邏隊',
    gold: 180,
    food: 120,
    maxAp: 6,
    strength: 100,
    description: '機動力高，擅長長距離勘察歐亞地形與開拓無主邊境領土。',
  },
} as const;
