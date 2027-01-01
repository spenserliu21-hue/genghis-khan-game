/**
 * 勢力級文化解鎖樹定義（29 節點、四大領域、全勢力開放自由解鎖）。
 * 定價：基礎 80 CP × 7、特色 150 CP × 16、終極 260 CP × 6（合計 4,520 CP）。
 * 開局起手（甲案）：每一文化圈開局即贈 1 項基礎＋1 項招牌特色節點（價值 230 CP）與 40 初始 CP；
 * 馬里另加毒箭弓手（西非特色，開局自帶的第三個起手）。
 */
import type {
  CultureDomainId,
  CultureId,
  CultureLevels,
  CultureNodeId,
  CultureNodeTier,
  ImprovementType,
  UnitType,
} from '../types/game';
import { assetUrl } from '../utils/assetPath';

export interface CultureDomainDef {
  id: CultureDomainId;
  name: string;
  shortName: string;
  accentColor: string;
  glowColor: string;
  glyph: string;
  description: string;
  tierPassiveSummary: string;
  tierPassives: Array<{
    level: 1 | 2 | 3 | 4 | 5;
    unlockCountNeeded: number;
    label: string;
  }>;
}

export interface CultureNodeDef {
  id: CultureNodeId;
  domain: CultureDomainId;
  tier: CultureNodeTier;
  cost: number;
  name: string;
  shortDesc: string;
  effectText: string;
  iconGlyph: string;
  artPath?: string;
  unlocksUnit?: UnitType;
  unlocksBuilding?: Exclude<ImprovementType, 'none'>;
  /** 舊存檔遷移用：若舊版都市文化軸曾達標則自動解鎖。 */
  legacyReq?: Partial<CultureLevels>;
}

export const INITIAL_CULTURE_POINTS = 40;

export const CULTURE_DOMAIN_ORDER: CultureDomainId[] = [
  'agri_pasture',
  'war_tactics',
  'craft_fort',
  'trade_scholar',
];

export const CULTURE_TIER_LABELS: Record<CultureNodeTier, string> = {
  basic: '基礎典章',
  featured: '特色精粹',
  ultimate: '終極奧義',
};

export const CULTURE_TIER_COSTS: Record<CultureNodeTier, number> = {
  basic: 80,
  featured: 150,
  ultimate: 260,
};

/** 領域等級門檻：已解鎖項數 → Lv.1..Lv.5 */
export function domainCountToLevel(unlockedCount: number): 1 | 2 | 3 | 4 | 5 {
  if (unlockedCount >= 6) return 5;
  if (unlockedCount >= 4) return 4;
  if (unlockedCount >= 2) return 3;
  if (unlockedCount >= 1) return 2;
  return 1;
}

export const CULTURE_DOMAINS: Record<CultureDomainId, CultureDomainDef> = {
  agri_pasture: {
    id: 'agri_pasture',
    name: '農牧民生',
    shortName: '農牧',
    accentColor: '#7fb85c',
    glowColor: 'rgba(127, 184, 92, 0.35)',
    glyph: '🌾',
    description: '耕牧蓄養、水利灌溉與戰象馴化，築牢帝國糧草與坐騎根基。',
    tierPassiveSummary: '每階：全勢力糧產 +5%、徵馬上限 +10%',
    tierPassives: [
      { level: 1, unlockCountNeeded: 0, label: '起步' },
      { level: 2, unlockCountNeeded: 1, label: '糧產 +5% · 徵馬 +10%' },
      { level: 3, unlockCountNeeded: 2, label: '糧產 +10% · 徵馬 +20%（開啟終極）' },
      { level: 4, unlockCountNeeded: 4, label: '糧產 +15% · 徵馬 +30%' },
      { level: 5, unlockCountNeeded: 6, label: '糧產 +20% · 徵馬 +40%' },
    ],
  },
  war_tactics: {
    id: 'war_tactics',
    name: '軍武戰術',
    shortName: '軍武',
    accentColor: '#d96b43',
    glowColor: 'rgba(217, 107, 67, 0.35)',
    glyph: '⚔️',
    description: '囊括歐亞四大傳奇騎兵、精銳武士與長槍弩陣，鍛造百戰雄師。',
    tierPassiveSummary: '每階：開戰士氣 +3、計謀戰術傷害 +4%',
    tierPassives: [
      { level: 1, unlockCountNeeded: 0, label: '起步' },
      { level: 2, unlockCountNeeded: 1, label: '士氣 +3 · 戰術 +4%' },
      { level: 3, unlockCountNeeded: 2, label: '士氣 +6 · 戰術 +8%（開啟終極）' },
      { level: 4, unlockCountNeeded: 4, label: '士氣 +9 · 戰術 +12%' },
      { level: 5, unlockCountNeeded: 6, label: '士氣 +12 · 戰術 +16%' },
    ],
  },
  craft_fort: {
    id: 'craft_fort',
    name: '工巧築城',
    shortName: '工巧',
    accentColor: '#c9a64b',
    glowColor: 'rgba(201, 166, 75, 0.35)',
    glyph: '🏰',
    description: '冶鐵鍛造、重型攻城兵器、遠洋戰艦與堅固城防體系。',
    tierPassiveSummary: '每階：弓／械／艦產量 +8%、守城牆門耐久 +6%',
    tierPassives: [
      { level: 1, unlockCountNeeded: 0, label: '起步' },
      { level: 2, unlockCountNeeded: 1, label: '軍工 +8% · 城牆 +6%' },
      { level: 3, unlockCountNeeded: 2, label: '軍工 +16% · 城牆 +12%（開啟終極）' },
      { level: 4, unlockCountNeeded: 4, label: '軍工 +24% · 城牆 +18%' },
      { level: 5, unlockCountNeeded: 6, label: '軍工 +32% · 城牆 +24%' },
    ],
  },
  trade_scholar: {
    id: 'trade_scholar',
    name: '商貿學術',
    shortName: '商學',
    accentColor: '#56a8c7',
    glowColor: 'rgba(86, 168, 199, 0.35)',
    glyph: '📜',
    description: '橫跨絲路的商隊貿易、諜報秘傳與太學制度，廣納天下英才與財富。',
    tierPassiveSummary: '每階：商隊利潤 +6%、傷兵半月康復率 +2%',
    tierPassives: [
      { level: 1, unlockCountNeeded: 0, label: '起步' },
      { level: 2, unlockCountNeeded: 1, label: '商利 +6% · 康復 +2%' },
      { level: 3, unlockCountNeeded: 2, label: '商利 +12% · 康復 +4%（開啟終極）' },
      { level: 4, unlockCountNeeded: 4, label: '商利 +18% · 康復 +6%' },
      { level: 5, unlockCountNeeded: 6, label: '商利 +24% · 康復 +8%' },
    ],
  },
};

export const CULTURE_NODES: Record<CultureNodeId, CultureNodeDef> = {
  // ===== 農牧民生 (6) =====
  mongol_light_cav_node: {
    id: 'mongol_light_cav_node',
    domain: 'agri_pasture',
    tier: 'basic',
    cost: 80,
    name: '草原輕騎兵',
    shortDesc: '開放編組草原輕騎兵',
    effectText: '全勢力都市可編組「草原輕騎兵」（高機動偵察與迂迴突襲）。',
    iconGlyph: '騎',
    artPath: assetUrl('/assets/units/cavalry.webp'),
    unlocksUnit: 'mongol_light_cav',
    legacyReq: { pasture: 45 },
  },
  desert_camel_node: {
    id: 'desert_camel_node',
    domain: 'agri_pasture',
    tier: 'basic',
    cost: 80,
    name: '沙漠駱駝兵',
    shortDesc: '開放編組沙漠駱駝兵',
    effectText: '全勢力都市可編組「沙漠駱駝兵」（剋馬騎兵 +25%，荒漠免懲罰）。',
    iconGlyph: '駝',
    artPath: assetUrl('/assets/units/camel.webp'),
    unlocksUnit: 'desert_camel',
    legacyReq: { commerce: 50, pasture: 40 },
  },
  irrigation_canal_node: {
    id: 'irrigation_canal_node',
    domain: 'agri_pasture',
    tier: 'featured',
    cost: 150,
    name: '大運河水利',
    shortDesc: '解鎖特殊建築「大運河水利」',
    effectText: '都市可興建大運河水利（可原地升級農田，大幅提升糧產）。',
    iconGlyph: '渠',
    artPath: assetUrl('/assets/improvements/irrigation_canal.webp'),
    unlocksBuilding: 'irrigation_canal',
    legacyReq: { agriculture: 60, architecture: 45 },
  },
  horse_breeding_node: {
    id: 'horse_breeding_node',
    domain: 'agri_pasture',
    tier: 'featured',
    cost: 150,
    name: '皇家牧馬場',
    shortDesc: '解鎖特殊建築「皇家牧馬場」',
    effectText: '都市可興建皇家牧馬場（可原地升級牧場，兼具糧產與財稅）。',
    iconGlyph: '駿',
    artPath: assetUrl('/assets/improvements/horse_breeding.webp'),
    unlocksBuilding: 'horse_breeding',
    legacyReq: { pasture: 60, tactics: 45 },
  },
  elephant_taming: {
    id: 'elephant_taming',
    domain: 'agri_pasture',
    tier: 'featured',
    cost: 150,
    name: '馴象牧場',
    shortDesc: '全勢力都市皆可徵集戰象',
    effectText: '突破地域限制，全勢力任何都市皆可執行「徵戰象」軍務。',
    iconGlyph: '象',
    artPath: assetUrl('/assets/units/elephant.webp'),
    legacyReq: { pasture: 60, architecture: 55 },
  },
  crop_rotation: {
    id: 'crop_rotation',
    domain: 'agri_pasture',
    tier: 'ultimate',
    cost: 260,
    name: '輪耕水利法',
    shortDesc: '人口成長 +15%、糧產 +10%',
    effectText: '全勢力都市人口自然成長額外 +15%，糧食收成額外 +10%。',
    iconGlyph: '豐',
    artPath: assetUrl('/assets/improvements/farm.webp'),
    legacyReq: { agriculture: 80, scholarship: 70 },
  },

  // ===== 軍武戰術 (10) =====
  chinese_heavy_inf_node: {
    id: 'chinese_heavy_inf_node',
    domain: 'war_tactics',
    tier: 'basic',
    cost: 80,
    name: '重裝步兵',
    shortDesc: '開放編組中原重裝步兵',
    effectText: '全勢力都市可編組「重裝步兵」（反衝鋒 +20%，守城堅固）。',
    iconGlyph: '盾',
    artPath: assetUrl('/assets/units/infantry.webp'),
    unlocksUnit: 'chinese_heavy_inf',
    legacyReq: { weapons: 45 },
  },
  european_pikeman_node: {
    id: 'european_pikeman_node',
    domain: 'war_tactics',
    tier: 'basic',
    cost: 80,
    name: '西歐長槍方陣',
    shortDesc: '開放編組西歐長槍方陣',
    effectText: '全勢力都市可編組「西歐長槍方陣」（正面反騎兵衝鋒 +35%）。',
    iconGlyph: '槍',
    artPath: assetUrl('/assets/units/infantry.webp'),
    unlocksUnit: 'european_pikeman',
    legacyReq: { architecture: 45, tactics: 45 },
  },
  mongol_horse_archer_node: {
    id: 'mongol_horse_archer_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '蒙古弓騎兵',
    shortDesc: '開放編組蒙古弓騎兵',
    effectText: '全勢力都市可編組「蒙古弓騎兵」（奔馳齊射，機動力冠絕草原）。',
    iconGlyph: '弓',
    artPath: assetUrl('/assets/units/horse_archer.webp'),
    unlocksUnit: 'mongol_horse_archer',
    legacyReq: { pasture: 60, tactics: 60 },
  },
  kamakura_samurai_node: {
    id: 'kamakura_samurai_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '鎌倉武士精銳',
    shortDesc: '開放編組鎌倉武士精銳',
    effectText: '全勢力都市可編組「鎌倉武士精銳」（單挑加成、高士氣不易潰散）。',
    iconGlyph: '侍',
    artPath: assetUrl('/assets/units/samurai.webp'),
    unlocksUnit: 'kamakura_samurai',
    legacyReq: { weapons: 60, tactics: 60 },
  },
  islamic_mamluk_node: {
    id: 'islamic_mamluk_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '馬穆魯克重騎',
    shortDesc: '開放編組馬穆魯克重騎',
    effectText: '全勢力都市可編組「馬穆魯克重騎」（彎刀衝鋒與騎射兼備的全地形精銳）。',
    iconGlyph: '穆',
    artPath: assetUrl('/assets/units/cavalry.webp'),
    unlocksUnit: 'islamic_mamluk',
    legacyReq: { commerce: 65, pasture: 55, weapons: 55 },
  },
  poison_archer_node: {
    id: 'poison_archer_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '毒箭弓手',
    shortDesc: '開放編組毒箭弓手',
    effectText:
      '全勢力都市可編組「毒箭弓手」（西非特色：箭簇塗毒，命中後目標中毒，士氣 -8；中毒部隊每回合結束損失最大兵力 3%，持續 2 回合；森林行軍免除移動懲罰）。馬里開局自帶。',
    iconGlyph: '毒',
    artPath: assetUrl('/assets/units/poison_archer.webp'),
    unlocksUnit: 'poison_archer',
    legacyReq: { tactics: 55, weapons: 50 },
  },
  european_knight_node: {
    id: 'european_knight_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '西歐重裝騎士',
    shortDesc: '開放編組西歐重裝騎士',
    effectText: '全勢力都市可編組「西歐重裝騎士」（全身板甲衝鋒，突破力最強）。',
    iconGlyph: '騎',
    artPath: assetUrl('/assets/units/cavalry.webp'),
    unlocksUnit: 'european_knight',
    legacyReq: { architecture: 60, weapons: 65, tactics: 60 },
  },
  chinese_crossbow_node: {
    id: 'chinese_crossbow_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '神臂連弩兵',
    shortDesc: '開放編組神臂連弩兵',
    effectText: '全勢力都市可編組「神臂連弩兵」（對重裝無視 25% 防禦）。',
    iconGlyph: '弩',
    artPath: assetUrl('/assets/units/archer.webp'),
    unlocksUnit: 'chinese_crossbow',
    legacyReq: { weapons: 60, craft: 65 },
  },
  genoese_crossbow_node: {
    id: 'genoese_crossbow_node',
    domain: 'war_tactics',
    tier: 'featured',
    cost: 150,
    name: '熱那亞弩手',
    shortDesc: '開放編組熱那亞弩手',
    effectText: '全勢力都市可編組「熱那亞弩手」（大盾掩體，遠程減傷 30%）。',
    iconGlyph: '盾',
    artPath: assetUrl('/assets/units/archer.webp'),
    unlocksUnit: 'genoese_crossbow',
    legacyReq: { commerce: 60, craft: 55 },
  },
  kheshig_guard_node: {
    id: 'kheshig_guard_node',
    domain: 'war_tactics',
    tier: 'ultimate',
    cost: 260,
    name: '怯薛親衛重騎',
    shortDesc: '開放編組怯薛親衛重騎',
    effectText: '全勢力都市可編組終極騎兵「怯薛親衛重騎」（攻守兼備、威震四方）。',
    iconGlyph: '怯',
    artPath: assetUrl('/assets/units/cavalry.webp'),
    unlocksUnit: 'kheshig_guard',
    legacyReq: { tactics: 75, pasture: 70, weapons: 65 },
  },
  indian_war_elephant_node: {
    id: 'indian_war_elephant_node',
    domain: 'war_tactics',
    tier: 'ultimate',
    cost: 260,
    name: '印度重裝戰象',
    shortDesc: '開放編組印度重裝戰象',
    effectText: '全勢力都市可編組終極巨獸「印度重裝戰象」（踐踏騎兵、撞毀城門）。',
    iconGlyph: '象',
    artPath: assetUrl('/assets/units/elephant.webp'),
    unlocksUnit: 'indian_war_elephant',
    legacyReq: { pasture: 60, architecture: 55, tactics: 55 },
  },

  // ===== 工巧築城 (6) =====
  iron_forging: {
    id: 'iron_forging',
    domain: 'craft_fort',
    tier: 'basic',
    cost: 80,
    name: '精煉鍛造',
    shortDesc: '軍工督造工期 -1 回合',
    effectText: '全勢力造弓、造攻城兵器與造船工期固定縮短 1 回合（最低 1 回合）。',
    iconGlyph: '鍛',
  },
  citadel_node: {
    id: 'citadel_node',
    domain: 'craft_fort',
    tier: 'featured',
    cost: 150,
    name: '石造要塞',
    shortDesc: '解鎖特殊建築「石造要塞」',
    effectText: '都市腹地可興建石造要塞，強化邊境防衛並貢獻財稅。',
    iconGlyph: '堡',
    artPath: assetUrl('/assets/improvements/citadel.webp'),
    unlocksBuilding: 'citadel',
    legacyReq: { architecture: 65 },
  },
  siege_trebuchet_node: {
    id: 'siege_trebuchet_node',
    domain: 'craft_fort',
    tier: 'featured',
    cost: 150,
    name: '回回霹靂砲',
    shortDesc: '開放編組回回霹靂砲',
    effectText: '全勢力都市可編組「回回霹靂砲」（射程 3 格，破城威力最強）。',
    iconGlyph: '砲',
    artPath: assetUrl('/assets/units/siege.webp'),
    unlocksUnit: 'siege_trebuchet',
    legacyReq: { architecture: 65, weapons: 65, craft: 60 },
  },
  warship_node: {
    id: 'warship_node',
    domain: 'craft_fort',
    tier: 'featured',
    cost: 150,
    name: '遠洋戰船艦隊',
    shortDesc: '開放編組遠洋戰船艦隊',
    effectText: '全勢力港口都市可編組「遠洋戰船艦隊」（跨海遠征與護航渡海）。',
    iconGlyph: '艦',
    artPath: assetUrl('/assets/units/warship.webp'),
    unlocksUnit: 'warship',
    legacyReq: { commerce: 65, architecture: 60 },
  },
  master_mason: {
    id: 'master_mason',
    domain: 'craft_fort',
    tier: 'featured',
    cost: 150,
    name: '城防匠師',
    shortDesc: '修繕城防效果 +40%',
    effectText: '全勢力執行「修繕城防」完工後回復城防值額外提升 40%。',
    iconGlyph: '築',
    artPath: assetUrl('/assets/improvements/citadel.webp'),
  },
  fire_bomb_squad_node: {
    id: 'fire_bomb_squad_node',
    domain: 'craft_fort',
    tier: 'ultimate',
    cost: 260,
    name: '火藥震天雷隊',
    shortDesc: '開放編組火藥震天雷隊',
    effectText: '全勢力都市可編組終極火器「火藥震天雷隊」（範圍震懾與攻城重創）。',
    iconGlyph: '雷',
    artPath: assetUrl('/assets/units/siege.webp'),
    unlocksUnit: 'fire_bomb_squad',
    legacyReq: { craft: 75, weapons: 70, scholarship: 65 },
  },

  // ===== 商貿學術 (6) =====
  merchant_guild: {
    id: 'merchant_guild',
    domain: 'trade_scholar',
    tier: 'basic',
    cost: 80,
    name: '商會總行',
    shortDesc: '勢力商隊上限 +1',
    effectText: '勢力同時派出的貿易商隊上限永久 +1，擴大歐亞絲路收益。',
    iconGlyph: '商',
    artPath: assetUrl('/assets/units/caravan.webp'),
  },
  postal_relay: {
    id: 'postal_relay',
    domain: 'trade_scholar',
    tier: 'basic',
    cost: 80,
    name: '驛傳站制',
    shortDesc: '商隊速度 +15%、輸送隊 +20%',
    effectText: '設立跨歐亞官方驛站，商隊行進速度 +15%，國內輜重輸送隊速度 +20%。',
    iconGlyph: '郵',
    artPath: assetUrl('/assets/improvements/caravanserai.webp'),
  },
  caravanserai_node: {
    id: 'caravanserai_node',
    domain: 'trade_scholar',
    tier: 'featured',
    cost: 150,
    name: '絲路驛站',
    shortDesc: '解鎖特殊建築「絲路驛站」',
    effectText: '都市可興建絲路驛站（可原地升級市場，大幅增加金錢收入）。',
    iconGlyph: '驛',
    artPath: assetUrl('/assets/improvements/caravanserai.webp'),
    unlocksBuilding: 'caravanserai',
    legacyReq: { commerce: 60, architecture: 45 },
  },
  assassin_corps_node: {
    id: 'assassin_corps_node',
    domain: 'trade_scholar',
    tier: 'featured',
    cost: 150,
    name: '阿薩辛刺客隊',
    shortDesc: '開放編組阿薩辛刺客隊',
    effectText: '全勢力都市可編組「阿薩辛刺客隊」（隱匿行軍，謀略與襲擊精銳）。',
    iconGlyph: '刺',
    artPath: assetUrl('/assets/units/assassin.webp'),
    unlocksUnit: 'assassin_corps',
    legacyReq: { scholarship: 70, commerce: 70 },
  },
  eurasian_academy: {
    id: 'eurasian_academy',
    domain: 'trade_scholar',
    tier: 'ultimate',
    cost: 260,
    name: '歐亞太學',
    shortDesc: '研鑽產出 +25%、軍師看破 +8%',
    effectText: '學堂「興學研鑽」文化點產出 +25%，且隨軍軍師看破率 +8%。',
    iconGlyph: '學',
    artPath: assetUrl('/assets/improvements/academy.webp'),
    legacyReq: { scholarship: 80 },
  },
  standing_army: {
    id: 'standing_army',
    domain: 'trade_scholar',
    tier: 'ultimate',
    cost: 260,
    name: '常備軍制',
    shortDesc: '常備兵維持費 -25%、徵兵成本 -15%',
    effectText: '嚴守 18% 常備兵上限，透過常設軍屯制度使倉庫常備兵維持費 -25%，都市徵兵金糧成本 -15%。',
    iconGlyph: '制',
  },
};

export const CULTURE_NODE_ORDER: CultureNodeId[] = [
  // 農牧民生
  'mongol_light_cav_node',
  'desert_camel_node',
  'irrigation_canal_node',
  'horse_breeding_node',
  'elephant_taming',
  'crop_rotation',
  // 軍武戰術
  'chinese_heavy_inf_node',
  'european_pikeman_node',
  'mongol_horse_archer_node',
  'kamakura_samurai_node',
  'islamic_mamluk_node',
  'poison_archer_node',
  'european_knight_node',
  'chinese_crossbow_node',
  'genoese_crossbow_node',
  'kheshig_guard_node',
  'indian_war_elephant_node',
  // 工巧築城
  'iron_forging',
  'citadel_node',
  'siege_trebuchet_node',
  'warship_node',
  'master_mason',
  'fire_bomb_squad_node',
  // 商貿學術
  'merchant_guild',
  'postal_relay',
  'caravanserai_node',
  'assassin_corps_node',
  'eurasian_academy',
  'standing_army',
];

export const UNIT_TO_CULTURE_NODE: Partial<Record<UnitType, CultureNodeId>> = {};
export const BUILDING_TO_CULTURE_NODE: Partial<Record<ImprovementType, CultureNodeId>> = {};

for (const id of CULTURE_NODE_ORDER) {
  const def = CULTURE_NODES[id];
  if (def.unlocksUnit) UNIT_TO_CULTURE_NODE[def.unlocksUnit] = id;
  if (def.unlocksBuilding) BUILDING_TO_CULTURE_NODE[def.unlocksBuilding] = id;
}

/** 開局起手甲案：每文化圈贈 1 基礎 + 1 招牌特色（分屬不同領域，皆從 Lv.2 起步） */
export const STARTER_CULTURE_NODES_BY_CULTURE: Record<CultureId, CultureNodeId[]> = {
  mongol: ['mongol_light_cav_node', 'mongol_horse_archer_node'],
  north_chinese: ['iron_forging', 'chinese_crossbow_node'],
  south_chinese: ['chinese_heavy_inf_node', 'irrigation_canal_node'],
  islamic: ['desert_camel_node', 'islamic_mamluk_node'],
  egyptian: ['desert_camel_node', 'islamic_mamluk_node'],
  west_european: ['iron_forging', 'european_knight_node'],
  east_european: ['european_pikeman_node', 'citadel_node'],
  north_european: ['european_pikeman_node', 'warship_node'],
  byzantine: ['iron_forging', 'caravanserai_node'],
  indian: ['merchant_guild', 'elephant_taming'],
  japanese: ['iron_forging', 'kamakura_samurai_node'],
  southeast: ['merchant_guild', 'elephant_taming'],
  korean: ['postal_relay', 'chinese_crossbow_node'],
  // v10: 西非圈起手為商業＋農耕（不同領域），另加毒箭弓手為第三個起手——
  // 馬里是唯一開局零戰鬥兵種的勢力，毒箭弓手補上這個缺口；節點本身全勢力皆可解鎖。
  west_african: ['merchant_guild', 'crop_rotation', 'poison_archer_node'],
};

export const AI_CULTURE_PRIORITY_BY_CULTURE: Record<CultureId, CultureNodeId[]> = {
  mongol: ['horse_breeding_node', 'iron_forging', 'kheshig_guard_node', 'siege_trebuchet_node', 'merchant_guild'],
  north_chinese: ['irrigation_canal_node', 'iron_forging', 'citadel_node', 'fire_bomb_squad_node', 'standing_army'],
  south_chinese: ['merchant_guild', 'warship_node', 'chinese_crossbow_node', 'eurasian_academy', 'crop_rotation'],
  islamic: ['caravanserai_node', 'merchant_guild', 'siege_trebuchet_node', 'eurasian_academy', 'assassin_corps_node'],
  egyptian: ['caravanserai_node', 'irrigation_canal_node', 'merchant_guild', 'warship_node', 'crop_rotation'],
  west_european: ['citadel_node', 'master_mason', 'genoese_crossbow_node', 'iron_forging', 'standing_army'],
  east_european: ['iron_forging', 'master_mason', 'mongol_horse_archer_node', 'merchant_guild', 'standing_army'],
  north_european: ['merchant_guild', 'iron_forging', 'european_knight_node', 'master_mason', 'standing_army'],
  byzantine: ['master_mason', 'warship_node', 'citadel_node', 'eurasian_academy', 'fire_bomb_squad_node'],
  indian: ['irrigation_canal_node', 'indian_war_elephant_node', 'merchant_guild', 'crop_rotation', 'caravanserai_node'],
  japanese: ['warship_node', 'master_mason', 'merchant_guild', 'chinese_crossbow_node', 'standing_army'],
  southeast: ['irrigation_canal_node', 'warship_node', 'indian_war_elephant_node', 'crop_rotation', 'caravanserai_node'],
  korean: ['warship_node', 'master_mason', 'iron_forging', 'eurasian_academy', 'fire_bomb_squad_node'],
  west_african: ['poison_archer_node', 'merchant_guild', 'caravanserai_node', 'crop_rotation', 'irrigation_canal_node', 'eurasian_academy'],
};
