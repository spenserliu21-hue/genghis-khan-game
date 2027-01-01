/**
 * 城市指令「宴會」互動引擎（經典《成吉思汗 IV》風格）。
 *
 * - 每勢力每回合限辦 1 次（綁在 faction.lastBanquetTurn，讓位給新君主也無法同回合再辦）。
 * - 席位上限 8 人；將軍 100 金/人、妃子 500 金/人。
 * - 君主體力固定 20 點（不受四維影響）：
 *   - 與妃子說話：2 點（最多 10 次）
 *   - 聽妃子說話：1 點（最多 20 次）
 *   - 送妃子禮物：2 點（最多 10 次）
 *   - 跟將軍說話：2 點（最多 10 次）
 * - 與妃子互動有機率觸發「後宮題庫（149 題）」考題，聽說話機率最高；答對好感度瞬間全滿 100%。
 * - 全是將軍則直接回大地圖；有妃子好感度滿 100 則進入「夜晚寢宮模式」，懷孕後 3 回合不出現於宴會名單。
 */
import { CONSORT_DATABASE_LIMIT } from '../data/consortDatabase';
import { CULTURES } from '../data/cultures';
import {
  buildQuizOptions,
  pickBanquetQuizQuestion,
  type BanquetQuizOption,
} from '../data/haremQuiz';
import type {
  Consort,
  ConsortTendency,
  CultureId,
  GameState,
  General,
  LogEntry,
  Season,
} from '../types/game';
import { clampGeneralLoyalty, isLoyaltyExempt } from '../types/game';
import { createConsortProfile, getRulerGeneral } from './royalFamily';
import { getFactionUnlockedNodes } from './cultureTree';

export const BANQUET_MAX_SEATS = 8;
export const BANQUET_GENERAL_COST = 100;
export const BANQUET_CONSORT_COST = 500;
export const BANQUET_MAX_STAMINA = 20;
export const BANQUET_PREGNANCY_COOLDOWN_TURNS = 18;
export const BANQUET_BEDCHAMBER_CONCEPTION_CHANCE = 0.8;

export type BanquetActionType =
  | 'talk_consort'
  | 'listen_consort'
  | 'gift_consort'
  | 'talk_general';

export const BANQUET_ACTION_COSTS: Record<BanquetActionType, number> = {
  talk_consort: 2,
  listen_consort: 1,
  gift_consort: 2,
  talk_general: 2,
};

export const BANQUET_ACTION_LABELS: Record<BanquetActionType, string> = {
  talk_consort: '與妃子說話',
  listen_consort: '聽妃子說話',
  gift_consort: '送妃子禮物',
  talk_general: '跟將軍說話',
};

/** 觸發後宮考題機率（聽說話最高）。 */
export const BANQUET_QUIZ_TRIGGER_CHANCE: Record<
  Exclude<BanquetActionType, 'talk_general'>,
  number
> = {
  listen_consort: 0.25,
  talk_consort: 0.15,
  gift_consort: 0.12,
};

export interface TendencyMeta {
  label: string;
  preferredAction: 'talk_consort' | 'listen_consort' | 'gift_consort' | 'streak';
  hint: string;
}

export const TENDENCY_META: Record<ConsortTendency, TendencyMeta> = {
  architecture: {
    label: '建築',
    preferredAction: 'talk_consort',
    hint: '偏好「與妃子說話」',
  },
  tactics: {
    label: '戰術',
    preferredAction: 'talk_consort',
    hint: '偏好「與妃子說話」',
  },
  scholarship: {
    label: '學術',
    preferredAction: 'listen_consort',
    hint: '偏好「聽妃子說話」',
  },
  art: {
    label: '藝術',
    preferredAction: 'listen_consort',
    hint: '偏好「聽妃子說話」',
  },
  medicine: {
    label: '醫術',
    preferredAction: 'listen_consort',
    hint: '偏好「聽妃子說話」',
  },
  weapons: {
    label: '武器',
    preferredAction: 'gift_consort',
    hint: '偏好「送妃子禮物」',
  },
  craft: {
    label: '工藝',
    preferredAction: 'gift_consort',
    hint: '偏好「送妃子禮物」',
  },
  navigation: {
    label: '航海',
    preferredAction: 'gift_consort',
    hint: '偏好「送妃子禮物」',
  },
  agriculture: {
    label: '農耕',
    preferredAction: 'streak',
    hint: '連續同類互動增幅顯著',
  },
  pasture: {
    label: '畜牧',
    preferredAction: 'streak',
    hint: '連續同類互動增幅顯著',
  },
};

export interface CultureBanquetTheme {
  hallTitle: string;
  attireLabel: string;
  bandName: string;
  instruments: string[];
  accentColor: string;
  bgGradient: string;
  notes: number[];
}

export const CULTURE_BANQUET_THEMES: Record<CultureId, CultureBanquetTheme> = {
  mongol: {
    hallTitle: '草原金帳夜宴',
    attireLabel: '蒙古裘袍與金冠飾帶',
    bandName: '馬頭琴呼麥樂團',
    instruments: ['馬頭琴', '呼麥', '皮鼓'],
    accentColor: '#e6b85c',
    bgGradient: 'linear-gradient(135deg, #2b1d12 0%, #4b3118 55%, #1d150e 100%)',
    notes: [293.66, 329.63, 440, 523.25],
  },
  north_chinese: {
    hallTitle: '紫禁雅樂華宴',
    attireLabel: '織錦曲裾與玉冠華服',
    bandName: '宮廷編鐘雅樂坊',
    instruments: ['編鐘', '古琴', '排簫'],
    accentColor: '#f0b86e',
    bgGradient: 'linear-gradient(135deg, #3a1414 0%, #592018 55%, #23110f 100%)',
    notes: [261.63, 293.66, 329.63, 392.0],
  },
  south_chinese: {
    hallTitle: '江南絲竹水宴',
    attireLabel: '蘇繡羅衫與翠鈿步搖',
    bandName: '臨安絲竹樂坊',
    instruments: ['琵琶', '古箏', '洞簫'],
    accentColor: '#8ad4b8',
    bgGradient: 'linear-gradient(135deg, #132c28 0%, #1d443d 55%, #101f1d 100%)',
    notes: [329.63, 392.0, 440.0, 523.25],
  },
  islamic: {
    hallTitle: '星月琉璃宮宴',
    attireLabel: '錦繡長袍與纏頭金飾',
    bandName: '巴格達烏德琴樂團',
    instruments: ['烏德琴', '奈伊笛', '手鼓'],
    accentColor: '#56c2b7',
    bgGradient: 'linear-gradient(135deg, #0f2531 0%, #1c4452 55%, #0d1820 100%)',
    notes: [293.66, 349.23, 392.0, 466.16],
  },
  indian: {
    hallTitle: '孔雀金殿盛宴',
    attireLabel: '金邊紗麗與寶石瓔珞',
    bandName: '德里錫塔琴樂隊',
    instruments: ['錫塔琴', '塔布拉鼓', '薩朗吉'],
    accentColor: '#f29f4b',
    bgGradient: 'linear-gradient(135deg, #3b1c26 0%, #632d22 55%, #241219 100%)',
    notes: [261.63, 311.13, 392.0, 493.88],
  },
  japanese: {
    hallTitle: '幽玄雅樂花宴',
    attireLabel: '十二單衣與烏帽子狩衣',
    bandName: '鎌倉雅樂奏樂眾',
    instruments: ['十三絃箏', '尺八', '和太鼓'],
    accentColor: '#f08a8a',
    bgGradient: 'linear-gradient(135deg, #2d1b28 0%, #4d2633 55%, #1d141b 100%)',
    notes: [293.66, 329.63, 440.0, 493.88],
  },
  southeast: {
    hallTitle: '椰林金塔夜宴',
    attireLabel: '金絲筒裙與蘭花冠飾',
    bandName: '南海甘美蘭樂團',
    instruments: ['甘美蘭銅琴', '竹笛', '雙面鼓'],
    accentColor: '#d9c359',
    bgGradient: 'linear-gradient(135deg, #1b2e19 0%, #374a1e 55%, #141f12 100%)',
    notes: [261.63, 293.66, 349.23, 440.0],
  },
  west_european: {
    hallTitle: '城堡豎琴騎士宴',
    attireLabel: '天鵝絨長袍與王冠披風',
    bandName: '吟遊詩人宮廷樂團',
    instruments: ['豎琴', '魯特琴', '長笛'],
    accentColor: '#8cb4f0',
    bgGradient: 'linear-gradient(135deg, #182338 0%, #2b3859 55%, #121826 100%)',
    notes: [261.63, 329.63, 392.0, 523.25],
  },
  east_european: {
    hallTitle: '金頂宮廷冬宴',
    attireLabel: '貂毛長襖與彩繡禮袍',
    bandName: '東歐巴拉萊卡樂團',
    instruments: ['三角琴', '風琴', '鈴鼓'],
    accentColor: '#e08e79',
    bgGradient: 'linear-gradient(135deg, #2b1a24 0%, #4c2730 55%, #1b1118 100%)',
    notes: [220.0, 261.63, 329.63, 440.0],
  },
  byzantine: {
    hallTitle: '紫袍聖殿帝王宴',
    attireLabel: '帝王紫袍與馬賽克金冠',
    bandName: '君士坦丁堡聖樂團',
    instruments: ['里拉琴', '管風琴', '銅鈸'],
    accentColor: '#d6a4f0',
    bgGradient: 'linear-gradient(135deg, #2a183a 0%, #4a285c 55%, #1a1024 100%)',
    notes: [246.94, 293.66, 369.99, 493.88],
  },
  egyptian: {
    hallTitle: '尼羅河黃金星宴',
    attireLabel: '亞麻金飾袍與青金石冠',
    bandName: '開羅莎草豎琴樂隊',
    instruments: ['埃及豎琴', '雙管笛', '叉鈴'],
    accentColor: '#e8c458',
    bgGradient: 'linear-gradient(135deg, #2e2412 0%, #523e1a 55%, #1c160c 100%)',
    notes: [293.66, 311.13, 392.0, 440.0],
  },
  north_european: {
    hallTitle: '北境長屋英雄宴',
    attireLabel: '毛皮肩披與銀紋鎖子禮服',
    bandName: '維京號角吟唱團',
    instruments: ['號角', '里拉古琴', '戰鼓'],
    accentColor: '#90c8e8',
    bgGradient: 'linear-gradient(135deg, #162630 0%, #243e4f 55%, #101920 100%)',
    notes: [220.0, 293.66, 329.63, 392.0],
  },
  korean: {
    hallTitle: '青瓷漢宮雅宴',
    attireLabel: '彩緞韓服與玉簪禮冠',
    bandName: '高麗伽耶琴樂坊',
    instruments: ['伽耶琴', '大笒', '長鼓'],
    accentColor: '#7ec9b8',
    bgGradient: 'linear-gradient(135deg, #172a2e 0%, #24454c 55%, #111d20 100%)',
    notes: [293.66, 349.23, 440.0, 523.25],
  },
  west_african: {
    hallTitle: '尼日河金鹽夜宴',
    attireLabel: '靛藍織錦長袍與金飾',
    bandName: '曼登科拉鼓 griot 樂團',
    instruments: ['科拉琴', '巴拉風', '談談鼓'],
    accentColor: '#7ec98a',
    bgGradient: 'linear-gradient(135deg, #12241a 0%, #234d2e 55%, #0e1a12 100%)',
    notes: [293.66, 329.63, 392.0, 466.16],
  },
};

export interface BanquetGuest {
  id: string;
  kind: 'general' | 'consort';
  name: string;
  portraitUrl?: string;
  culture?: CultureId;
  tendency?: ConsortTendency;
  loyalty?: number;
  affection?: number;
  isLoyaltyExempt?: boolean;
  /** 本場宴會連續同類互動次數（影響婉轉型／農耕／畜牧妃子好感增幅）。 */
  streakAction: Exclude<BanquetActionType, 'talk_general'> | null;
  streakCount: number;
  interactionCount: number;
}

export interface PendingBanquetQuiz {
  questionId: string;
  consortId: string;
  consortName: string;
  consortPortraitUrl?: string;
  question: string;
  options: BanquetQuizOption[];
}

export interface CultureInspirationEvent {
  consortName: string;
  amount: number;
  story: string;
}

export const CULTURE_INSPIRATION_STORIES: Record<CultureId, string[]> = {
  mongol: [
    '妃子談及草原長生天祭儀與複合角弓製作秘法，眾臣大受啟發。',
    '席間聊起斡耳朵驛站遞信之法，啟發勢力改良軍驛與騎射編制。',
  ],
  north_chinese: [
    '妃子論及中原四時農曆與城防磚石築法，為朝堂帶來珍貴見解。',
    '妃子細述神臂弩機括與冶鐵工藝，引得軍匠連連記錄。',
  ],
  south_chinese: [
    '妃子描繪江南水鄉圩田與活字印刷之利，眾人豁然開朗。',
    '席間吟詠瓷窯火候與海舶羅盤航海術，拓展了工巧視野。',
  ],
  islamic: [
    '妃子提及星盤天文與代數學算理，激發隨行學者的無限靈感。',
    '妃子細數大馬士革鋼鍛造與絲路驛站帳法，令人讚嘆不已。',
  ],
  indian: [
    '妃子講述馴象護甲與吠陀醫典草藥之學，開啟全新視野。',
    '席間介紹香料保存與十進位算術，令書記官驚為天人。',
  ],
  japanese: [
    '妃子細談玉鋼摺疊鍛刀法與堅毅武家禮法，眾將肅然起敬。',
    '席間分享和紙屏風與精巧木構技藝，啟發建築匠師。',
  ],
  southeast: [
    '妃子述及季風航海曆與雙熟稻作灌溉法，使農政大有所獲。',
    '妃子分享象隊調度與沉香藥理，令百官耳目一新。',
  ],
  west_european: [
    '妃子描繪哥德石拱穹頂與板甲關節工藝，啟發城防與重騎改良。',
    '席間談起大學講學制度與海商保險契約，令人獲益良多。',
  ],
  east_european: [
    '妃子論及嚴冬毛皮貿易與木石複合堡壘築法，切合邊疆之需。',
    '席間講述羅斯河道舟運網絡，拓展了內陸商貿思維。',
  ],
  byzantine: [
    '妃子低語紫宮藏書閣的希臘火配方與外交密函之道，珍貴無比。',
    '席間談及雙重城牆維護與金幣信用體系，令重臣讚嘆。',
  ],
  egyptian: [
    '妃子闡述尼羅河汎濫測水與馬穆魯克精騎操練之法。',
    '席間分享紙莎草典籍保存與香料煉製工藝，令人受益匪淺。',
  ],
  north_european: [
    '妃子講述北大西洋長船龍骨構造與星象辨位航海術。',
    '席間分享鱈魚醃製軍糧與寒地禦寒之法，大幅提升遠征思考。',
  ],
  korean: [
    '妃子談及高麗青瓷釉藥秘技與金屬活字鑄造之學，眾臣驚艷。',
    '席間論述山城防禦與人蔘醫理，為朝廷添增厚實學識。',
  ],
  west_african: [
    '妃子唱起松迪亞塔史詩與金鹽商隊的傳說，griot 的歌聲令滿座動容。',
    '席間談及可樂果貿易與毒箭製法，拓展了南國商路與狩獵見識。',
  ],
};

export interface BanquetSession {
  factionId: string;
  cityId: string;
  cityName: string;
  cityCulture: CultureId;
  rulerId: string;
  rulerName: string;
  turn: number;
  stamina: number;
  maxStamina: number;
  guests: BanquetGuest[];
  phase: 'banquet' | 'bedchamber' | 'finished';
  pendingQuiz: PendingBanquetQuiz | null;
  usedQuizIds: string[];
  bedchamberCandidateIds: string[];
  bedchamberOutcome: {
    consortId: string;
    consortName: string;
    conceived: boolean;
  } | null;
  logs: string[];
  rngState: number;
  affinitySeed: number;
  totalCost: number;
  /** Sprint 3：本場宴會由妃子啟迪獲得的勢力文化點（每場宴會最多觸發 1 次） */
  culturePointsEarned?: number;
  cultureInspirationTriggered?: boolean;
  /**
   * M1：本場宴會談話啟迪是否已擲過骰（成功與否皆記）。談話啟迪每場只擲
   * 1 次，否則多次談話會把名義機率洗成實質近 100%。
   */
  cultureInspirationTalkRolled?: boolean;
  lastCultureInspiration?: CultureInspirationEvent | null;
  /** 建立會話時勢力已解鎖的文化節點數（供啟迪機率遞減計算） */
  unlockedCultureCount?: number;
}

/** 宴會文化啟迪機率（隨已解鎖文化節點數遞減：開局高、中後期漸降）。 */
export function getBanquetInspirationChance(
  unlockedCount: number,
  kind: 'talk' | 'quiz',
  isCrossCulture: boolean,
  affection: number
): number {
  let base: number;
  if (unlockedCount <= 6) {
    base = kind === 'quiz' ? 0.8 : 0.35;
  } else if (unlockedCount <= 13) {
    base = kind === 'quiz' ? 0.5 : 0.2;
  } else if (unlockedCount <= 20) {
    base = kind === 'quiz' ? 0.25 : 0.1;
  } else {
    base = kind === 'quiz' ? 0.12 : 0.05;
  }
  if (isCrossCulture) base *= 1.15;
  if (affection >= 60) base += 0.05;
  return Math.min(0.9, Math.round(base * 1000) / 1000);
}

function nextRandom(session: BanquetSession): [number, number] {
  let a = (session.rngState + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  const nextState = (session.rngState * 1664525 + 1013904223) >>> 0;
  return [value, nextState];
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function makeRng(seed: number): () => number {
  let s = (seed >>> 0) || 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

let banquetLogSeq = 1;

function appendBanquetChronicle(
  logs: LogEntry[],
  year: number,
  season: Season,
  text: string
): LogEntry[] {
  return [
    {
      id: `banquet_${Date.now()}_${banquetLogSeq++}`,
      year,
      season,
      text,
      type: 'milestone' as const,
    },
    ...logs,
  ].slice(0, 120);
}

/**
 * 檢查是否可在指定城市舉辦宴會：
 * - 每勢力每回合限 1 次（綁在 faction.lastBanquetTurn，讓位給新君主也無法再辦）。
 * - 君主須在位且駐紮於該城市。
 */
export function canStartCityBanquet(
  state: GameState,
  cityId: string
): { allowed: boolean; reason?: string; rulerCityId?: string } {
  const city = state.cities[cityId];
  if (!city) return { allowed: false, reason: '找不到指定城市。' };
  const factionId = state.playerFactionId;
  const faction = state.factions[factionId];
  if (!faction) return { allowed: false, reason: '找不到玩家勢力。' };
  if (city.factionId !== factionId) return { allowed: false, reason: '只能在我方城市舉辦宴會。' };
  if ((faction.lastBanquetTurn ?? -1) === state.turn) {
    return {
      allowed: false,
      reason: '本勢力本回合已舉辦過宴會（即使讓位給新君主也無法同一回合再辦）。',
    };
  }
  const ruler = getRulerGeneral(state, factionId);
  if (!ruler) return { allowed: false, reason: '君主不在位，無法舉辦宴會。' };
  if (ruler.cityId !== cityId) {
    const rulerCity = state.cities[ruler.cityId];
    return {
      allowed: false,
      reason: `君主「${ruler.name}」目前駐於「${rulerCity?.name ?? '他城'}」，請至君主所在城市舉辦宴會。`,
      rulerCityId: ruler.cityId,
    };
  }
  return { allowed: true };
}

export function getBanquetCandidates(
  state: GameState,
  cityId: string
): {
  generals: General[];
  availableConsorts: Consort[];
  pregnantConsorts: Array<{ consort: Consort; remainingTurns: number }>;
} {
  const factionId = state.playerFactionId;
  const faction = state.factions[factionId];
  const ruler = getRulerGeneral(state, factionId);
  const generals = Object.values(state.generals)
    .filter(
      (g) =>
        g.factionId === factionId &&
        g.status === 'active' &&
        g.cityId === cityId &&
        g.id !== ruler?.id &&
        !isLoyaltyExempt(g)
    )
    .sort((a, b) => a.loyalty - b.loyalty || a.name.localeCompare(b.name));

  const availableConsorts: Consort[] = [];
  const pregnantConsorts: Array<{ consort: Consort; remainingTurns: number }> = [];

  for (const consort of faction?.harem ?? []) {
    if (
      consort.pregnantUntilTurn !== undefined &&
      state.turn < consort.pregnantUntilTurn
    ) {
      pregnantConsorts.push({
        consort,
        remainingTurns: consort.pregnantUntilTurn - state.turn,
      });
    } else {
      availableConsorts.push(consort);
    }
  }

  return { generals, availableConsorts, pregnantConsorts };
}

export function calculateBanquetCost(generalCount: number, consortCount: number): number {
  return Math.max(0, generalCount) * BANQUET_GENERAL_COST + Math.max(0, consortCount) * BANQUET_CONSORT_COST;
}

export interface BanquetInviteInput {
  generalIds: string[];
  consortIds: string[];
  /** 直接於宴會中迎請入宮的新異文化妃子清單（每人 500 金） */
  newConsortCultures?: CultureId[];
}

export function createBanquetSession(
  state: GameState,
  cityId: string,
  invite: BanquetInviteInput,
  seed?: number
): { ok: true; state: GameState; session: BanquetSession } | { ok: false; state: GameState; error: string } {
  const check = canStartCityBanquet(state, cityId);
  if (!check.allowed) {
    return { ok: false, state, error: check.reason ?? '目前無法舉辦宴會。' };
  }

  const city = state.cities[cityId]!;
  const factionId = state.playerFactionId;
  const faction = state.factions[factionId]!;
  const ruler = getRulerGeneral(state, factionId)!;

  const uniqueGeneralIds = [...new Set(invite.generalIds)];
  const uniqueConsortIds = [...new Set(invite.consortIds)];
  const newCultures = invite.newConsortCultures ?? [];

  const totalSeats = uniqueGeneralIds.length + uniqueConsortIds.length + newCultures.length;
  if (totalSeats === 0) {
    return { ok: false, state, error: '請至少邀請 1 位將軍或妃子入席。' };
  }
  if (totalSeats > BANQUET_MAX_SEATS) {
    return { ok: false, state, error: `宴會席位上限為 ${BANQUET_MAX_SEATS} 人。` };
  }

  const existingConsortsMap = new Map((faction.harem ?? []).map((c) => [c.id, c]));
  const invitedGenerals: General[] = [];
  for (const gid of uniqueGeneralIds) {
    const g = state.generals[gid];
    if (!g || g.factionId !== factionId || g.status !== 'active' || g.id === ruler.id) {
      return { ok: false, state, error: '邀請名單包含無效的將軍。' };
    }
    if (isLoyaltyExempt(g)) {
      return {
        ok: false,
        state,
        error: `「${g.name}」為一門王室（忠誠固定 100），無須邀請入宴拉攏。`,
      };
    }
    invitedGenerals.push(g);
  }

  const invitedConsorts: Consort[] = [];
  for (const cid of uniqueConsortIds) {
    const c = existingConsortsMap.get(cid);
    if (!c) return { ok: false, state, error: '邀請名單包含不存在的妃子。' };
    if (c.pregnantUntilTurn !== undefined && state.turn < c.pregnantUntilTurn) {
      return { ok: false, state, error: `「${c.name}」懷孕休養中，目前無法出席宴會。` };
    }
    invitedConsorts.push(c);
  }

  const totalCost = calculateBanquetCost(
    invitedGenerals.length,
    invitedConsorts.length + newCultures.length
  );
  if (faction.gold < totalCost) {
    return {
      ok: false,
      state,
      error: `國庫資金不足（需要金 ${totalCost}，目前金 ${faction.gold}）。`,
    };
  }

  const initSeed = seed ?? hashSeed(`${state.turn}|banquet|${factionId}|${cityId}|${Date.now()}`);
  const rng = makeRng(initSeed);

  let workingState: GameState = state;
  const createdConsorts: Consort[] = [];
  let workingHarem = [...(faction.harem ?? [])];
  const drawnIds = new Set<string>();

  for (let i = 0; i < newCultures.length; i++) {
    const culture = newCultures[i];
    const consort = createConsortProfile(workingState, factionId, culture, rng, drawnIds);
    if (!consort) {
      return {
        ok: false,
        state,
        error: `歐亞后妃資料庫（上限 ${CONSORT_DATABASE_LIMIT} 位）已全數登場，無法再迎請新妃。`,
      };
    }
    drawnIds.add(consort.id);
    const taggedConsort: Consort = {
      ...consort,
      source: 'islamic_merchant',
      spouseGeneralId: ruler.id,
    };
    createdConsorts.push(taggedConsort);
    workingHarem.push(taggedConsort);
    workingState = {
      ...workingState,
      factions: {
        ...workingState.factions,
        [factionId]: {
          ...workingState.factions[factionId],
          harem: workingHarem,
        },
      },
    };
  }

  const allConsorts = [...invitedConsorts, ...createdConsorts];
  const guests: BanquetGuest[] = [
    ...allConsorts.map((c) => ({
      id: c.id,
      kind: 'consort' as const,
      name: c.name,
      portraitUrl: c.portraitUrl,
      culture: c.culture,
      tendency: c.tendency ?? 'scholarship',
      affection: Math.max(0, Math.min(100, c.affection ?? 20)),
      streakAction: null,
      streakCount: 0,
      interactionCount: 0,
    })),
    ...invitedGenerals.map((g) => ({
      id: g.id,
      kind: 'general' as const,
      name: g.name,
      portraitUrl: g.portraitUrl,
      loyalty: g.loyalty,
      isLoyaltyExempt: isLoyaltyExempt(g),
      streakAction: null,
      streakCount: 0,
      interactionCount: 0,
    })),
  ];

  const theme = CULTURE_BANQUET_THEMES[city.culture] ?? CULTURE_BANQUET_THEMES.mongol;
  const updatedState: GameState = {
    ...workingState,
    factions: {
      ...workingState.factions,
      [factionId]: {
        ...workingState.factions[factionId],
        gold: faction.gold - totalCost,
        lastBanquetTurn: state.turn,
        harem: workingHarem,
      },
    },
    logs: appendBanquetChronicle(
      workingState.logs,
      state.year,
      state.season,
      `「${faction.name}」於「${city.name}」舉辦${theme.hallTitle}（入席 ${guests.length} 人，耗費金 ${totalCost}）。`
    ),
  };

  const session: BanquetSession = {
    factionId,
    cityId,
    cityName: city.name,
    cityCulture: city.culture,
    rulerId: ruler.id,
    rulerName: ruler.name,
    turn: state.turn,
    stamina: BANQUET_MAX_STAMINA,
    maxStamina: BANQUET_MAX_STAMINA,
    guests,
    phase: 'banquet',
    pendingQuiz: null,
    usedQuizIds: [],
    bedchamberCandidateIds: [],
    bedchamberOutcome: null,
    logs: [
      `「${theme.hallTitle}」開場！${theme.bandName}奏起迎賓曲，共 ${guests.length} 位賓客入席。`,
    ],
    rngState: (initSeed ^ 0x9e3779b9) >>> 0 || 1,
    affinitySeed: state.banquetAffinitySeed ?? 1,
    totalCost,
    culturePointsEarned: 0,
    cultureInspirationTriggered: false,
    cultureInspirationTalkRolled: false,
    lastCultureInspiration: null,
    unlockedCultureCount: getFactionUnlockedNodes(state, faction.id).size,
  };

  return { ok: true, state: updatedState, session };
}

/**
 * 計算妃子單次互動好感度增幅：
 * - 依據文化傾向偏好（建築／戰術→說話；學術／藝術／醫術→聽說話；武器／工藝／航海→送禮）。
 * - 中國文化圈（華北／華南）較婉轉內斂，前幾次較溫和，連續同類互動會逐漸放大增幅。
 * - 農耕／畜牧傾向需要連續同類互動才會大幅拉升好感。
 * - 乘上依 `affinitySeed` 衍生的開局微調係數，使每次開新局都會重設增幅節奏。
 */
export function computeConsortAffectionGain(
  guest: BanquetGuest,
  action: Exclude<BanquetActionType, 'talk_general'>,
  affinitySeed: number,
  nextStreakCount: number,
  roll: number
): { delta: number; reaction: string } {
  const tendency: ConsortTendency = guest.tendency ?? 'scholarship';
  const meta = TENDENCY_META[tendency];
  const culture = guest.culture ?? 'mongol';
  const isChinese = culture === 'north_chinese' || culture === 'south_chinese';

  // 開新局重設的微調係數（0.90 ~ 1.15）
  const seedFactor =
    0.9 + ((hashSeed(`${affinitySeed}|${guest.id}|${culture}`) % 26) / 100);

  let base = action === 'listen_consort' ? 9 : action === 'gift_consort' ? 14 : 11;
  let reaction = `${guest.name}欣然回應，談笑甚歡。`;

  if (meta.preferredAction === action) {
    base += 8;
    reaction = `${guest.name}對您的心意深表欣喜（投合「${meta.label}」傾向）。`;
  } else if (meta.preferredAction === 'streak') {
    if (nextStreakCount === 1) {
      base = Math.round(base * 0.7);
      reaction = `${guest.name}神情內斂，似乎期待您多花點心思陪伴。`;
    } else if (nextStreakCount === 2) {
      base = Math.round(base * 1.15);
      reaction = `${guest.name}漸漸卸下心防，眼神流露柔情。`;
    } else {
      base = Math.round(base * (1.55 + Math.min(3, nextStreakCount - 3) * 0.15));
      reaction = `${guest.name}深深感動於您的持續誠意（連續 ${nextStreakCount} 次）。`;
    }
  } else {
    base = Math.max(4, Math.round(base * 0.75));
  }

  // 中國文化圈婉轉內斂：首次較保守，連續同類刺激後增幅遞增
  if (isChinese) {
    if (nextStreakCount === 1) {
      base = Math.max(4, Math.round(base * 0.8));
      reaction = `${guest.name}含蓄微笑，舉止優雅而婉轉。`;
    } else if (nextStreakCount >= 2) {
      const ramp = Math.min(0.65, (nextStreakCount - 1) * 0.22);
      base = Math.round(base * (1 + ramp));
      reaction = `${guest.name}見您再三傾心相待，終於展露真心笑靨（連續 ${nextStreakCount} 次）。`;
    }
  }

  const variance = Math.round((roll - 0.5) * 4);
  const delta = Math.max(3, Math.round(base * seedFactor) + variance);
  return { delta, reaction };
}

export function performBanquetAction(
  session: BanquetSession,
  action: BanquetActionType,
  targetId: string
): {
  ok: boolean;
  session: BanquetSession;
  error?: string;
  quizTriggered?: boolean;
  delta?: number;
  reaction?: string;
} {
  if (session.phase !== 'banquet') {
    return { ok: false, session, error: '目前不在宴會互動階段。' };
  }
  if (session.pendingQuiz) {
    return { ok: false, session, error: '請先回答妃子的考題。' };
  }
  const cost = BANQUET_ACTION_COSTS[action];
  if (session.stamina < cost) {
    return { ok: false, session, error: `體力不足（需要 ${cost} 點，剩餘 ${session.stamina} 點）。` };
  }

  const idx = session.guests.findIndex((g) => g.id === targetId);
  if (idx < 0) return { ok: false, session, error: '找不到該席位賓客。' };
  const target = session.guests[idx];

  if (action === 'talk_general') {
    if (target.kind !== 'general') {
      return { ok: false, session, error: '此指令僅適用於將軍。' };
    }
    const [roll, nextRng] = nextRandom(session);
    const delta = 4 + Math.floor(roll * 4); // +4 ~ +7
    const before = target.loyalty ?? 80;
    const after = target.isLoyaltyExempt ? 100 : Math.min(100, before + delta);
    const realDelta = after - before;
    const updatedGuest: BanquetGuest = {
      ...target,
      loyalty: after,
      interactionCount: target.interactionCount + 1,
    };
    const nextGuests = [...session.guests];
    nextGuests[idx] = updatedGuest;
    const line = target.isLoyaltyExempt
      ? `與「${target.name}」暢談軍略，主從情誼更為篤定（一門忠誠 100）。`
      : `與「${target.name}」把酒言歡，忠誠度 +${realDelta}（${after}/100）。`;
    return {
      ok: true,
      delta: realDelta,
      reaction: line,
      session: {
        ...session,
        stamina: session.stamina - cost,
        guests: nextGuests,
        rngState: nextRng,
        logs: [line, ...session.logs].slice(0, 30),
      },
    };
  }

  if (target.kind !== 'consort') {
    return { ok: false, session, error: '此指令僅適用於妃子。' };
  }

  const before = target.affection ?? 20;
  const nextStreakCount = target.streakAction === action ? target.streakCount + 1 : 1;
  const [roll, rngAfterGain] = nextRandom(session);
  const { delta, reaction } = computeConsortAffectionGain(
    target,
    action,
    session.affinitySeed,
    nextStreakCount,
    roll
  );
  const after = Math.min(100, before + delta);
  const updatedGuest: BanquetGuest = {
    ...target,
    affection: after,
    streakAction: action,
    streakCount: nextStreakCount,
    interactionCount: target.interactionCount + 1,
  };
  const nextGuests = [...session.guests];
  nextGuests[idx] = updatedGuest;

  let nextSession: BanquetSession = {
    ...session,
    stamina: session.stamina - cost,
    guests: nextGuests,
    rngState: rngAfterGain,
    logs: [
      `${BANQUET_ACTION_LABELS[action]} → ${reaction}（好感 +${after - before} → ${after}%）`,
      ...session.logs,
    ].slice(0, 30),
  };

  // Sprint 3：妃子談吐文化啟迪事件（每場宴會談話只擲 1 次，M1；異文化機率與點數更高）
  if (
    !nextSession.cultureInspirationTalkRolled &&
    (action === 'talk_consort' || action === 'listen_consort')
  ) {
    const consortCulture = target.culture ?? session.cityCulture;
    const isCross = consortCulture !== session.cityCulture;
    const chance = getBanquetInspirationChance(
      nextSession.unlockedCultureCount ?? 2,
      'talk',
      isCross,
      after
    );
    const [inspRoll, rngAfterInsp] = nextRandom(nextSession);
    // M1：不論中獎與否皆記已擲，本場後續談話不再重擲。
    nextSession = { ...nextSession, rngState: rngAfterInsp, cultureInspirationTalkRolled: true };
    if (inspRoll < chance) {
      const [amtRoll, rngAfterAmt] = nextRandom(nextSession);
      const amount = isCross
        ? 18 + Math.floor(amtRoll * 8)
        : 10 + Math.floor(amtRoll * 6);
      const pool = CULTURE_INSPIRATION_STORIES[consortCulture] ?? CULTURE_INSPIRATION_STORIES.mongol;
      const story = pool[Math.floor(amtRoll * pool.length) % pool.length];
      nextSession = {
        ...nextSession,
        rngState: rngAfterAmt,
        cultureInspirationTriggered: true,
        culturePointsEarned: (nextSession.culturePointsEarned ?? 0) + amount,
        lastCultureInspiration: {
          consortName: target.name,
          amount,
          story,
        },
        logs: [
          `✨ 文化啟迪！「${target.name}」${story}（勢力文化點 +${amount}）`,
          ...nextSession.logs,
        ].slice(0, 30),
      };
    }
  }

  // 若好感度未滿 100，則有機率觸發後宮題庫考題（聽說話機率最高）
  if (before < 100 && after < 100) {
    const [quizRoll, rngAfterQuiz] = nextRandom(nextSession);
    nextSession = { ...nextSession, rngState: rngAfterQuiz };
    if (quizRoll < BANQUET_QUIZ_TRIGGER_CHANCE[action]) {
      const usedSet = new Set(nextSession.usedQuizIds);
      const q = pickBanquetQuizQuestion(makeRng(nextSession.rngState), usedSet);
      const [optSeedRoll, rngAfterOpt] = nextRandom(nextSession);
      const options = buildQuizOptions(q, makeRng(Math.floor(optSeedRoll * 1e9) || 1));
      const quiz: PendingBanquetQuiz = {
        questionId: q.id,
        consortId: target.id,
        consortName: target.name,
        consortPortraitUrl: target.portraitUrl,
        question: q.question,
        options,
      };
      nextSession = {
        ...nextSession,
        rngState: rngAfterOpt,
        usedQuizIds: [...nextSession.usedQuizIds, q.id],
        pendingQuiz: quiz,
        logs: [
          `「${target.name}」突然笑盈盈地出了一道考題（#${q.id}）！答對即可好感瞬間全滿！`,
          ...nextSession.logs,
        ].slice(0, 30),
      };
      return {
        ok: true,
        quizTriggered: true,
        delta: after - before,
        reaction,
        session: nextSession,
      };
    }
  }

  return {
    ok: true,
    quizTriggered: false,
    delta: after - before,
    reaction,
    session: nextSession,
  };
}

export function answerBanquetQuiz(
  session: BanquetSession,
  optionIndex: number
): {
  ok: boolean;
  session: BanquetSession;
  correct?: boolean;
  correctAnswer?: string;
  error?: string;
} {
  const quiz = session.pendingQuiz;
  if (!quiz) return { ok: false, session, error: '目前沒有待回答的考題。' };
  const chosen = quiz.options[optionIndex];
  if (!chosen) return { ok: false, session, error: '選項無效。' };

  const correctOpt = quiz.options.find((o) => o.isCorrect);
  const nextGuests = [...session.guests];
  const idx = nextGuests.findIndex((g) => g.id === quiz.consortId);
  let logLine: string;

  let nextInspiration = session.lastCultureInspiration ?? null;
  let nextTriggered = Boolean(session.cultureInspirationTriggered);
  let nextCpEarned = session.culturePointsEarned ?? 0;
  let extraInspLog: string | null = null;

  let nextRng = session.rngState;
  if (chosen.isCorrect && idx >= 0) {
    nextGuests[idx] = { ...nextGuests[idx], affection: 100 };
    logLine = `答對「${quiz.consortName}」的考題（#${quiz.questionId}）！她的好感度瞬間全滿（100%）！`;
    if (!nextTriggered) {
      const consortCulture = nextGuests[idx].culture ?? session.cityCulture;
      const isCross = consortCulture !== session.cityCulture;
      const inspChance = getBanquetInspirationChance(
        session.unlockedCultureCount ?? 2,
        'quiz',
        isCross,
        100
      );
      const [inspRoll, rngAfterInsp] = nextRandom({ ...session, rngState: nextRng });
      nextRng = rngAfterInsp;
      if (inspRoll < inspChance) {
        const [storyRoll, rngAfterStory] = nextRandom({ ...session, rngState: nextRng });
        nextRng = rngAfterStory;
        const amount = isCross ? 25 : 15;
        const pool = CULTURE_INSPIRATION_STORIES[consortCulture] ?? CULTURE_INSPIRATION_STORIES.mongol;
        const story = pool[Math.floor(storyRoll * pool.length) % pool.length];
        nextTriggered = true;
        nextCpEarned += amount;
        nextInspiration = { consortName: quiz.consortName, amount, story };
        extraInspLog = `✨ 文化啟迪！答對考題贏得「${quiz.consortName}」傾囊相授：${story}（勢力文化點 +${amount}）`;
      }
    }
  } else {
    logLine = `答錯了「${quiz.consortName}」的考題（#${quiz.questionId}），正解為「${correctOpt?.text ?? ''}」。`;
  }

  return {
    ok: true,
    correct: chosen.isCorrect,
    correctAnswer: correctOpt?.text ?? '',
    session: {
      ...session,
      rngState: nextRng,
      guests: nextGuests,
      pendingQuiz: null,
      cultureInspirationTriggered: nextTriggered,
      culturePointsEarned: nextCpEarned,
      lastCultureInspiration: nextInspiration,
      logs: [
        ...(extraInspLog ? [extraInspLog] : []),
        logLine,
        ...session.logs,
      ].slice(0, 30),
    },
  };
}

/**
 * 結束宴會廳互動：
 * - 若參加者全是將軍 → 直接結束回大地圖。
 * - 若有妃子出席且至少一位好感度滿 100 → 進入夜晚寢宮模式。
 * - 其餘情況 → 直接結束回大地圖。
 */
export function finishBanquetHall(session: BanquetSession): BanquetSession {
  const consortGuests = session.guests.filter((g) => g.kind === 'consort');
  const fullAffectionIds = consortGuests
    .filter((g) => (g.affection ?? 0) >= 100)
    .map((g) => g.id);

  if (consortGuests.length > 0 && fullAffectionIds.length > 0) {
    return {
      ...session,
      pendingQuiz: null,
      phase: 'bedchamber',
      bedchamberCandidateIds: fullAffectionIds,
      logs: [
        `宴會散席，夜色低垂，好感度滿盈的妃子正於寢宮等候君主臨幸。`,
        ...session.logs,
      ].slice(0, 30),
    };
  }

  return {
    ...session,
    pendingQuiz: null,
    phase: 'finished',
    logs: ['宴會圓滿結束，賓客各自辭別。', ...session.logs].slice(0, 30),
  };
}

export function resolveBedchamberNight(
  session: BanquetSession,
  consortId: string
): { ok: boolean; session: BanquetSession; conceived?: boolean; error?: string } {
  if (session.phase !== 'bedchamber') {
    return { ok: false, session, error: '目前不在夜晚寢宮階段。' };
  }
  if (!session.bedchamberCandidateIds.includes(consortId)) {
    return { ok: false, session, error: '該妃子不在今晚寢宮候選名單內。' };
  }
  const guest = session.guests.find((g) => g.id === consortId && g.kind === 'consort');
  if (!guest) return { ok: false, session, error: '找不到指定妃子。' };

  const [roll, nextRng] = nextRandom(session);
  const conceived = roll < BANQUET_BEDCHAMBER_CONCEPTION_CHANCE;
  const line = conceived
    ? `良宵佳期！「${guest.name}」喜懷龍嗣，將於 ${BANQUET_PREGNANCY_COOLDOWN_TURNS} 回合後臨盆（期間不出席宴會）。`
    : `與「${guest.name}」共度溫馨一夜，情意綿長，尚待下回喜訊。`;

  return {
    ok: true,
    conceived,
    session: {
      ...session,
      rngState: nextRng,
      phase: 'finished',
      bedchamberOutcome: {
        consortId: guest.id,
        consortName: guest.name,
        conceived,
      },
      logs: [line, ...session.logs].slice(0, 30),
    },
  };
}

/**
 * 將宴會與夜晚寢宮的結果正式回寫進 GameState：
 * - 更新出席將軍的忠誠度
 * - 更新出席妃子的好感度
 * - 若有懷孕，設定預產期 pregnantUntilTurn = turn + 3 與父方 rulerId
 */
export function commitBanquetToGameState(
  state: GameState,
  session: BanquetSession
): GameState {
  const factionId = session.factionId;
  const faction = state.factions[factionId];
  if (!faction) return state;

  const nextGenerals = { ...state.generals };
  for (const guest of session.guests) {
    if (guest.kind !== 'general') continue;
    const g = nextGenerals[guest.id];
    if (!g) continue;
    nextGenerals[guest.id] = {
      ...g,
      loyalty: clampGeneralLoyalty(g, guest.loyalty ?? g.loyalty),
    };
  }

  const nextHarem = (faction.harem ?? []).map((consort) => {
    const guest = session.guests.find((g) => g.kind === 'consort' && g.id === consort.id);
    if (!guest) return consort;
    if (session.bedchamberOutcome?.consortId === consort.id) {
      if (session.bedchamberOutcome.conceived) {
        return {
          ...consort,
          affection: 30,
          pregnantUntilTurn: state.turn + BANQUET_PREGNANCY_COOLDOWN_TURNS,
          pregnancyFatherId: session.rulerId,
        };
      }
      return {
        ...consort,
        affection: 60,
      };
    }
    return {
      ...consort,
      affection: guest.affection ?? consort.affection ?? 20,
    };
  });

  const outcome = session.bedchamberOutcome;
  const cpEarned = Math.max(0, Math.round(session.culturePointsEarned ?? 0));
  const cpSuffix = cpEarned > 0 ? `（文化啟迪 +${cpEarned} 文化點）` : '';
  const logText = outcome
    ? outcome.conceived
      ? `「${session.cityName}」宴會圓滿落幕，夜幸妃子「${outcome.consortName}」喜傳有孕，將於 ${BANQUET_PREGNANCY_COOLDOWN_TURNS} 回合後臨盆！${cpSuffix}`
      : `「${session.cityName}」宴會落幕，君主夜幸「${outcome.consortName}」，情誼更深。${cpSuffix}`
    : `「${session.cityName}」宴會結束（${CULTURES[session.cityCulture]?.shortName ?? session.cityCulture}風），眾賓客滿意而歸。${cpSuffix}`;

  return {
    ...state,
    generals: nextGenerals,
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        harem: nextHarem,
        culturePoints: (faction.culturePoints ?? 0) + cpEarned,
      },
    },
    logs: appendBanquetChronicle(state.logs, state.year, state.season, logText),
  };
}
