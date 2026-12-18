import type {
  CultureAxis,
  CultureId,
  CultureLevels,
  ImprovementType,
  SpecialtyId,
} from '../types/game';

export const CULTURE_AXIS_ORDER: CultureAxis[] = [
  'agriculture',
  'pasture',
  'weapons',
  'tactics',
  'commerce',
  'architecture',
  'scholarship',
  'craft',
];

export const CULTURE_AXIS_LABELS: Record<CultureAxis, string> = {
  agriculture: '農耕',
  pasture: '牧畜',
  weapons: '武器',
  tactics: '戰術',
  commerce: '商業',
  architecture: '建築',
  scholarship: '學術',
  craft: '工藝',
};

export interface SpecialtyDef {
  id: SpecialtyId;
  name: string;
  culture: CultureId;
  baseValue: number;
  cultureBoosts: CultureAxis[];
  description: string;
}

export const SPECIALTIES: Record<SpecialtyId, SpecialtyDef> = {
  warhorses: {
    id: 'warhorses',
    name: '良駒戰馬',
    culture: 'mongol',
    baseValue: 150,
    cultureBoosts: ['pasture', 'tactics'],
    description: '蒙古草原馳名天下的駿馬，深受中原與西域各國爭購。',
  },
  furs_dairy: {
    id: 'furs_dairy',
    name: '毛皮乳酪',
    culture: 'mongol',
    baseValue: 115,
    cultureBoosts: ['pasture', 'craft'],
    description: '北境珍貴裘皮與耐儲乾酪，冬季行商極為搶手。',
  },
  iron_weapons: {
    id: 'iron_weapons',
    name: '精鐵兵器',
    culture: 'chinese',
    baseValue: 165,
    cultureBoosts: ['weapons', 'craft'],
    description: '燕雲重鎮冶煉的精良鐵甲與刀劍，提升軍械工藝。',
  },
  fen_liquor_iron: {
    id: 'fen_liquor_iron',
    name: '汾酒鐵礦',
    culture: 'chinese',
    baseValue: 135,
    cultureBoosts: ['weapons', 'agriculture'],
    description: '晉地佳釀與優質生鐵，兼具軍需與商路價值。',
  },
  central_brocade: {
    id: 'central_brocade',
    name: '中原錦緞',
    culture: 'chinese',
    baseValue: 175,
    cultureBoosts: ['craft', 'commerce'],
    description: '汴梁織造坊精工紡織的華麗錦緞，沿絲路遠銷西方。',
  },
  shu_tea: {
    id: 'shu_tea',
    name: '蜀錦茶葉',
    culture: 'chinese',
    baseValue: 170,
    cultureBoosts: ['agriculture', 'craft'],
    description: '天府之國盛產的名茶與蜀錦，是茶馬古道核心貨品。',
  },
  grain_herbs: {
    id: 'grain_herbs',
    name: '糧米藥材',
    culture: 'chinese',
    baseValue: 130,
    cultureBoosts: ['agriculture', 'scholarship'],
    description: '江漢平原精米與珍稀藥材，兼顧民生與醫藥知識。',
  },
  silk_porcelain: {
    id: 'silk_porcelain',
    name: '絲綢瓷器',
    culture: 'chinese',
    baseValue: 220,
    cultureBoosts: ['craft', 'commerce', 'agriculture'],
    description: '江南極品青瓷與湖絲，全歐亞價值最高的奢侈貿易品之一。',
  },
  salt_cashmere: {
    id: 'salt_cashmere',
    name: '鹽礦羊絨',
    culture: 'chinese',
    baseValue: 140,
    cultureBoosts: ['pasture', 'commerce'],
    description: '賀蘭山麓優質池鹽與細軟羊絨，河西商隊必備貨源。',
  },
  jade_scrolls: {
    id: 'jade_scrolls',
    name: '玉石經卷',
    culture: 'chinese',
    baseValue: 160,
    cultureBoosts: ['scholarship', 'commerce'],
    description: '絲路咽喉流轉的和田美玉與多語佛道典籍。',
  },
  samarkand_paper: {
    id: 'samarkand_paper',
    name: '撒馬爾罕紙',
    culture: 'islamic',
    baseValue: 190,
    cultureBoosts: ['scholarship', 'craft', 'commerce'],
    description: '中亞名聞遐邇的精細紙張與天文手稿，帶動學術工藝傳播。',
  },
  carpets_books: {
    id: 'carpets_books',
    name: '地毯藏書',
    culture: 'islamic',
    baseValue: 170,
    cultureBoosts: ['craft', 'scholarship'],
    description: '布哈拉手工波斯掛毯與星象哲學抄本。',
  },
  damascus_steel: {
    id: 'damascus_steel',
    name: '大馬士革鋼',
    culture: 'islamic',
    baseValue: 210,
    cultureBoosts: ['weapons', 'craft', 'tactics'],
    description: '閃耀水波花紋的傳奇鋼刃，各國武將夢寐以求的神兵材料。',
  },
  spices_cotton: {
    id: 'spices_cotton',
    name: '香料棉花',
    culture: 'islamic',
    baseValue: 185,
    cultureBoosts: ['commerce', 'agriculture'],
    description: '紅海轉運的珍稀東方香料與尼羅河長絨棉。',
  },
  wine_wool: {
    id: 'wine_wool',
    name: '葡萄酒毛織',
    culture: 'european',
    baseValue: 165,
    cultureBoosts: ['agriculture', 'craft'],
    description: '西歐法蘭西醇厚葡萄酒與精美絨布。',
  },
  venetian_glass: {
    id: 'venetian_glass',
    name: '威尼斯玻璃',
    culture: 'european',
    baseValue: 205,
    cultureBoosts: ['craft', 'commerce', 'scholarship'],
    description: '晶瑩剔透的穆拉諾玻璃器皿與遠洋航貿帳簿。',
  },
  marble_relics: {
    id: 'marble_relics',
    name: '大理石聖器',
    culture: 'european',
    baseValue: 175,
    cultureBoosts: ['architecture', 'scholarship'],
    description: '亞平寧精雕石材與古典建築測繪圖卷。',
  },
  imperial_purple: {
    id: 'imperial_purple',
    name: '紫袍金器',
    culture: 'european',
    baseValue: 200,
    cultureBoosts: ['architecture', 'commerce', 'weapons'],
    description: '東羅馬帝都傳承千年的皇家紫綢、金飾與攻城工程術。',
  },
  amber_honey: {
    id: 'amber_honey',
    name: '琥珀蜂蜜',
    culture: 'european',
    baseValue: 145,
    cultureBoosts: ['commerce', 'pasture'],
    description: '北方森林與波羅的海沿岸匯聚的琥珀原石與蜂蠟。',
  },
  frontier_goods: {
    id: 'frontier_goods',
    name: '開拓物資',
    culture: 'mongol',
    baseValue: 95,
    cultureBoosts: ['commerce'],
    description: '新興開拓都市所產的皮革、木材與基礎手工業品。',
  },
};

export const CARAVAN_COST = {
  gold: 160,
  food: 80,
  maxPerFaction: 6,
  baseSpeed: 5,
} as const;

export type SpecialImprovementType = Extract<
  ImprovementType,
  'caravanserai' | 'irrigation_canal' | 'horse_breeding' | 'citadel'
>;

export interface SpecialBuildingUnlockDef {
  id: SpecialImprovementType;
  label: string;
  requirements: Partial<CultureLevels>;
  effectSummary: string;
}

export const SPECIAL_BUILDING_UNLOCKS: Record<SpecialImprovementType, SpecialBuildingUnlockDef> = {
  caravanserai: {
    id: 'caravanserai',
    label: '絲路驛站',
    requirements: { commerce: 60 },
    effectSummary: '兼具道路功能（移動 0.5）與商隊加速補給，鄰近都市每季金 +75、商路收益 +15%。',
  },
  irrigation_canal: {
    id: 'irrigation_canal',
    label: '大運河水利',
    requirements: { agriculture: 65 },
    effectSummary: '鄰近都市每季糧 +95（受季節影響）且大幅提升人口成長與農業文化。',
  },
  horse_breeding: {
    id: 'horse_breeding',
    label: '皇家牧馬場',
    requirements: { pasture: 65 },
    effectSummary: '鄰近都市每季糧 +60、金 +45，培育良駒並累積牧畜與戰術文化。',
  },
  citadel: {
    id: 'citadel',
    label: '石造要塞',
    requirements: { architecture: 65 },
    effectSummary: '鞏固邊境治安，鄰近都市每季金 +25、民忠穩定提升並增長建築文化。',
  },
};
