/**
 * 王室傳承引擎（Phase 4，SPEC §2.4／§4.6）。
 *
 * 純函式、不可變狀態，與 historicalEvents／seasonalEncounters 同一模式：
 * 不依賴 gameEngine（避免循環引用；關係查詢等小 helper 在此自備一份），
 * 由 gameEngine.ts 在適當的時機呼叫（宴飲／導師／女兒冊封／聯姻為即時
 * 命令；導師扣費與結局檢查掛在 endTurn）。
 *
 * 本批補寫的數字（SPEC 原文未給者）皆標明「補的數字」，並已同步寫進
 * SPEC §2.4／§4.6：
 * - 宴飲懷孕機率 60%、妃子須為異文化圈、每勢力每季限 1 次
 * - 母方資質取妃子文化圈基礎等級（統←戰術、武←武器、智←學術、政←商業）
 * - 混血適性＝父方與母方文化適性逐項取高
 * - 導師每季四維各 +1、20% 機率習得導師特技
 * - AI 女兒自動選：智謀／武勇較高者 ≥78 走路線 A，否則走路線 B
 * - 外交聯姻嫁出公主：關係 +50（無公主版 +40）、雙方聲望 +5
 * - 結局定義：主要敵國＝除己方外全部開局勢力皆無都市；和平＝存活勢力
 *   皆為同盟／附庸且彼此無戰爭（另須至少 2 個其他存活勢力）；王室千秋
 *   核心文化圈＝自家文化圈都市佔該文化圈都市總數 ≥70%
 */
import { CUSTOM_PORTRAITS } from '../data/assets';
import { CONSORT_DATABASE } from '../data/consortDatabase';
import { CULTURES } from '../data/cultures';
import { NAME_POOLS } from '../data/generals400';
import type {
  AptitudeGrade,
  City,
  Consort,
  ConsortTendency,
  CultureId,
  EndingKind,
  GameState,
  General,
  GeneralGender,
  LogEntry,
  Princess,
  RegionTag,
  Season,
  UnitAptitudes,
} from '../types/game';
import { recordMarriageEncounter } from './seasonalEncounters';
import type { ActionResult } from './gameEngine';

/* ------------------------------------------------------------------ */
/* 常數（補的數字見檔頭說明）                                            */
/* ------------------------------------------------------------------ */

/** 後宮宴飲費用（SPEC §2.4.1 原有數字：金 100／季）。 */
export const BANQUET_COST = 100;
/** 宴飲懷孕機率（補的數字）：每場宴飲 60% 懷上子嗣，當場誕生。 */
export const BANQUET_CONCEPTION_CHANCE = 0.6;
/** 子嗣導師費用（SPEC §2.4.1 原有數字：金 60／季）。 */
export const MENTOR_COST_PER_SEASON = 60;
/** 導師每季四維提升（補的數字）：統／武／智／政各 +1（上限 100）。 */
export const MENTOR_STAT_GAIN = 1;
/** 導師特技習得機率（補的數字）：每季 20%，習得導師一項未擁有的特技
 *（子嗣特技上限 2 項，滿了不再習得）。 */
export const MENTOR_TRAIT_LEARN_CHANCE = 0.2;
/** 一門聯姻費用（SPEC §4.1 原有數字：金 180）。 */
export const ROYAL_MARRIAGE_COST = 180;
/** 一門聯姻的將領忠誠門檻（SPEC §2.4.1 原有數字：忠誠 ≥70）。 */
export const ROYAL_MARRIAGE_MIN_LOYALTY = 70;
/** 一門聯姻的統率加成（SPEC §2.4.1 原有數字：一門光環，統率 +3）。 */
export const ROYAL_MARRIAGE_LEADERSHIP_BONUS = 3;
/** AI 女兒自動選路線門檻（補的數字）：智謀／武勇較高者 ≥78 走路線 A
 *（登錄女武將），否則走路線 B（冊封公主待嫁）。 */
export const DAUGHTER_ROUTE_A_MIN_STAT = 78;
/** 成年年齡（SPEC §2.4.1 原有數字）：預設 15 歲；快速成長模式 6 歲。 */
export const DEBUT_AGE_NORMAL = 15;
export const DEBUT_AGE_FAST = 6;
/** 外交聯姻嫁出公主時的關係加成（補的數字）：+50，高於無公主版 +40。 */
export const DIPLOMACY_MARRIAGE_PRINCESS_VALUE = 50;
/** 外交聯姻嫁出公主時雙方聲望加成（補的數字）：各 +5。 */
export const DIPLOMACY_MARRIAGE_PRINCESS_PRESTIGE = 5;

/** 結局條件（SPEC §4.6 原有數字為 8 季；控制 16 城條件已於 2026-12-21 由
 * 使用者決定移除，霸王統一僅以滅亡所有主要敵國觸發）： */
export const ENDING_PEACE_SEASONS = 8;
/** 萬國來朝另須至少 2 個其他存活勢力（補的數字）：否則滅盡他國也會
 * 被誤判為和平（那應是霸王統一）。 */
export const ENDING_PEACE_MIN_OTHER_SURVIVORS = 2;

export const ENDING_ORDER: EndingKind[] = ['unification', 'tribute'];

export const ENDING_INFO: Record<EndingKind, { title: string; description: string }> = {
  unification: {
    title: '霸王統一',
    description:
      '鐵蹄所至，皆為王土。滅亡所有主要敵國，歐亞大陸盡歸一統。',
  },
  tribute: {
    title: '萬國來朝',
    description:
      '不戰而屈人之兵。所有存活勢力皆成為同盟或附庸，且歐亞和平維持 8 季，萬國來朝。',
  },
};

/* ------------------------------------------------------------------ */
/* 母系文化圈對照表（補的數字）                                          */
/* ------------------------------------------------------------------ */

/** 母方文化圈的兵種適性（補的數字）：混血子嗣的適性＝父方與母方文化
 * 適性逐項取高（SPEC §2.4.1「同時繼承雙文化圈適性加成」的對映）。 */
export const MOTHER_CULTURE_APTITUDES: Record<CultureId, UnitAptitudes> = {
  mongol: { cavalry: 'S', archery: 'A', infantry: 'B', siege: 'C', naval: 'C' },
  north_chinese: { cavalry: 'B', archery: 'B', infantry: 'A', siege: 'A', naval: 'C' },
  south_chinese: { cavalry: 'C', archery: 'B', infantry: 'B', siege: 'B', naval: 'A' },
  islamic: { cavalry: 'B', archery: 'A', infantry: 'B', siege: 'B', naval: 'C' },
  indian: { cavalry: 'C', archery: 'C', infantry: 'A', siege: 'B', naval: 'C' },
  japanese: { cavalry: 'B', archery: 'B', infantry: 'S', siege: 'B', naval: 'C' },
  southeast: { cavalry: 'C', archery: 'C', infantry: 'B', siege: 'C', naval: 'A' },
  west_european: { cavalry: 'B', archery: 'B', infantry: 'A', siege: 'A', naval: 'C' },
  east_european: { cavalry: 'B', archery: 'C', infantry: 'A', siege: 'B', naval: 'C' },
  byzantine: { cavalry: 'C', archery: 'B', infantry: 'B', siege: 'A', naval: 'C' },
  egyptian: { cavalry: 'B', archery: 'C', infantry: 'B', siege: 'B', naval: 'C' },
  north_european: { cavalry: 'B', archery: 'C', infantry: 'A', siege: 'B', naval: 'A' },
  korean: { cavalry: 'B', archery: 'A', infantry: 'A', siege: 'B', naval: 'C' },
  west_african: { cavalry: 'B', archery: 'A', infantry: 'B', siege: 'C', naval: 'C' },
};

/** 母方文化圈的特技池（補的數字）：子嗣出生時自母方文化圈抽 1 項特技。 */
export const MOTHER_CULTURE_TRAITS: Record<CultureId, string[]> = {
  mongol: ['奔襲', '神射'],
  north_chinese: ['名相', '築城'],
  south_chinese: ['善賈', '學者'],
  islamic: ['外交', '沙行'],
  indian: ['象兵踐踏', '學者'],
  japanese: ['武士道', '工匠'],
  southeast: ['水戰', '開拓'],
  west_european: ['鐵壁', '外交'],
  east_european: ['寒戰', '鐵壁'],
  byzantine: ['外交', '學者'],
  egyptian: ['沙行', '善賈'],
  north_european: ['水戰', '寒戰'],
  korean: ['神射', '工匠'],
  west_african: ['神射', '善賈'],
};

/** 文化圈 → 姓名庫地域標籤（妃子／子嗣取名用；拜占庭無獨立地域標籤，
 * 取東歐姓名池）。 */
export const CULTURE_REGION_TAGS: Record<CultureId, RegionTag> = {
  mongol: 'mongol',
  north_chinese: 'chinese',
  south_chinese: 'chinese',
  islamic: 'islamic',
  indian: 'indian',
  japanese: 'japanese',
  southeast: 'southeast_asia',
  west_european: 'west_europe',
  east_european: 'east_europe',
  byzantine: 'east_europe',
  egyptian: 'islamic',
  north_european: 'north_europe',
  korean: 'korean',
  west_african: 'west_africa',
};

const APTITUDE_RANK: Record<AptitudeGrade, number> = { C: 0, B: 1, A: 2, S: 3 };

/* ------------------------------------------------------------------ */
/* 小 helper（自備，不依賴 gameEngine，避免循環引用）                      */
/* ------------------------------------------------------------------ */

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) || 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

let royalLogSeq = 1;

function createRoyalLog(year: number, season: Season, text: string): LogEntry {
  return {
    id: `royal_${Date.now()}_${royalLogSeq++}`,
    year,
    season,
    text,
    type: 'milestone',
  };
}

function appendRoyalLog(logs: LogEntry[], year: number, season: Season, text: string): LogEntry[] {
  return [createRoyalLog(year, season, text), ...logs].slice(0, 75);
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/** 關係查詢（與 gameEngine.getRelation 同口徑的本地版，避免循環引用）。 */
function getRelationStatus(
  state: GameState,
  a: string,
  b: string
): { value: number; status: string; vassalOf?: string } {
  const key = [a, b].sort().join('|');
  const rel = state.relations?.[key];
  if (!rel) return { value: 0, status: 'neutral' };
  return rel;
}

export function getDebutAge(state: GameState): number {
  return state.growthMode === 'fast' ? DEBUT_AGE_FAST : DEBUT_AGE_NORMAL;
}

/** 該勢力的第一座都市（沿用既有「首都＝第一座持有都市」口徑）。 */
export function getFactionCapital(state: GameState, factionId: string): City | undefined {
  return Object.values(state.cities).find((c) => c.factionId === factionId);
}

export function getRulerGeneral(state: GameState, factionId: string): General | undefined {
  return Object.values(state.generals).find(
    (g) => g.factionId === factionId && g.isRuler && g.status === 'active'
  );
}

/** 該勢力尚未出生的王室子嗣（出生、成長中皆為 status 'unborn'）。 */
export function getRoyalChildren(state: GameState, factionId: string): General[] {
  return Object.values(state.generals).filter(
    (g) => g.isRoyalChild && g.status === 'unborn' && g.factionId === factionId
  );
}

export function getPrincesses(state: GameState, factionId: string): Princess[] {
  return state.factions[factionId]?.princesses ?? [];
}

/** 母方資質（補的數字）：妃子本人無武將數值，以其文化圈基礎等級對映——
 * 統率←戰術、武勇←武器、智謀←學術、政治←商業。 */
export function getMotherStats(culture: CultureId): {
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
} {
  const levels = CULTURES[culture]?.baseCultureLevels ?? CULTURES.mongol.baseCultureLevels;
  return {
    leadership: levels.tactics,
    combat: levels.weapons,
    intellect: levels.scholarship,
    politics: levels.commerce,
  };
}

/**
 * 子嗣遺傳公式（SPEC §2.4.1 原有公式）：
 * round(0.45 × 父方 + 0.35 × 母方資質 + 0.20 × 隨機波動[45–95])
 */
export function inheritStat(fatherStat: number, motherStat: number, roll: number): number {
  return clamp(Math.round(0.45 * fatherStat + 0.35 * motherStat + 0.2 * roll), 1, 100);
}

export function computeInheritedStats(
  father: General,
  motherCulture: CultureId,
  rng: () => number
): { leadership: number; combat: number; intellect: number; politics: number } {
  const mother = getMotherStats(motherCulture);
  return {
    leadership: inheritStat(father.leadership, mother.leadership, randRange(rng, 45, 95)),
    combat: inheritStat(father.combat, mother.combat, randRange(rng, 45, 95)),
    intellect: inheritStat(father.intellect, mother.intellect, randRange(rng, 45, 95)),
    politics: inheritStat(father.politics, mother.politics, randRange(rng, 45, 95)),
  };
}

/** 子嗣特技（補的數字）：50% 繼承父方一項特技，另自母方文化圈特技池
 * 抽 1 項；去重、上限 2 項。 */
export function pickChildTraits(
  father: General,
  motherCulture: CultureId,
  rng: () => number
): string[] {
  const traits: string[] = [];
  if (father.traits.length > 0 && rng() < 0.5) {
    traits.push(father.traits[Math.floor(rng() * father.traits.length)]);
  }
  const pool = MOTHER_CULTURE_TRAITS[motherCulture] ?? MOTHER_CULTURE_TRAITS.mongol;
  const pick = pool[Math.floor(rng() * pool.length)];
  if (pick && !traits.includes(pick)) traits.push(pick);
  if (traits.length === 0 && pool[0]) traits.push(pool[0]);
  return traits.slice(0, 2);
}

/** 混血適性（補的數字）：父方與母方文化適性逐項取高。 */
export function pickChildAptitudes(father: General, motherCulture: CultureId): UnitAptitudes {
  const mother = MOTHER_CULTURE_APTITUDES[motherCulture] ?? MOTHER_CULTURE_APTITUDES.mongol;
  const pick = (branch: keyof UnitAptitudes): AptitudeGrade =>
    APTITUDE_RANK[father.aptitudes[branch]] >= APTITUDE_RANK[mother[branch]]
      ? father.aptitudes[branch]
      : mother[branch];
  return {
    cavalry: pick('cavalry'),
    archery: pick('archery'),
    infantry: pick('infantry'),
    siege: pick('siege'),
    naval: pick('naval'),
  };
}

/** 自姓名庫取一不與現有武將重名的名字（最多試 20 次，否則取原名）。 */
function pickUniqueName(
  state: GameState,
  regionTag: RegionTag,
  gender: GeneralGender,
  rng: () => number
): string {
  const pool = NAME_POOLS[regionTag]?.[gender] ?? NAME_POOLS.chinese[gender] ?? ['新秀'];
  const taken = new Set(Object.values(state.generals).map((g) => g.name));
  for (let i = 0; i < 20; i++) {
    const name = pool[Math.floor(rng() * pool.length)] ?? '新秀';
    if (!taken.has(name)) return name;
  }
  return pool[Math.floor(rng() * pool.length)] ?? '新秀';
}

function pickPortraitUrl(regionTag: RegionTag, gender: GeneralGender, rng: () => number): string {
  const matching = CUSTOM_PORTRAITS.filter((p) => p.region === regionTag && p.gender === gender);
  const fallback = CUSTOM_PORTRAITS.filter((p) => p.gender === gender);
  const pool = matching.length > 0 ? matching : fallback;
  return pool[Math.floor(rng() * pool.length)]?.url ?? CUSTOM_PORTRAITS[0].url;
}

/**
 * 生成一名王室子嗣（出生即為真實武將，status 'unborn'、出生年為當年，
 * 滿成年年齡時由 processYearlyLifecycle 接手出仕／女兒雙路線）。
 * 壽命（補的數字）：出生年 + 55～75 年（與歷史武將生卒年約值口徑一致）。
 */
export function generateRoyalChild(
  state: GameState,
  factionId: string,
  father: General,
  motherCulture: CultureId,
  rng: () => number
): General {
  const faction = state.factions[factionId];
  const gender: GeneralGender = rng() < 0.5 ? 'male' : 'female';
  const regionTag = faction?.regionTag ?? father.regionTag;
  const stats = computeInheritedStats(father, motherCulture, rng);
  const traits = pickChildTraits(father, motherCulture, rng);
  const capital = getFactionCapital(state, factionId);
  const homeCityId = capital?.id ?? father.cityId;
  const baseId = `royal_${factionId}_${state.turn}`;
  let childId = baseId;
  let suffix = 2;
  while (state.generals[childId]) {
    childId = `${baseId}_${suffix++}`;
  }
  return {
    id: childId,
    name: pickUniqueName(state, regionTag, gender, rng),
    factionId,
    cityId: father.cityId && state.cities[father.cityId] ? father.cityId : homeCityId,
    homeCityId,
    regionTag,
    gender,
    birthYear: state.year,
    deathYear: state.year + 55 + randRange(rng, 0, 20),
    fatherId: father.id,
    role: 'royal',
    status: 'unborn',
    leadership: stats.leadership,
    combat: stats.combat,
    intellect: stats.intellect,
    politics: stats.politics,
    loyalty: 95,
    isRuler: false,
    title: gender === 'male' ? '王室王子' : '王室公主',
    aptitudes: pickChildAptitudes(father, motherCulture),
    traits,
    traitNote: `王室血脈（${CULTURES[motherCulture]?.shortName ?? motherCulture}混血）`,
    portraitUrl: pickPortraitUrl(regionTag, gender, rng),
    treasureIds: [],
    motherCulture,
    mentorGeneralId: null,
    isRoyalChild: true,
  };
}

/* ------------------------------------------------------------------ */
/* 後宮宴飲（SPEC §2.4.1 第 1 項）                                       */
/* ------------------------------------------------------------------ */

/**
 * @deprecated 舊版單回合後宮宴飲系統；現行遊戲統一使用 `banquetEngine.ts`（每回合限 1 次，含多輪互動與文化啟迪）。
 * 僅保留供既有測試相容，請勿於新功能呼叫。
 */
export function canHoldBanquet(
  state: GameState,
  factionId: string,
  motherCulture?: CultureId
): { allowed: boolean; reason?: string } {
  const faction = state.factions[factionId];
  if (!faction) return { allowed: false, reason: '找不到指定勢力。' };
  if ((faction.lastBanquetTurn ?? -1) === state.turn) {
    return { allowed: false, reason: '本季已舉辦過後宮宴飲，請待下一季。' };
  }
  if (faction.gold < BANQUET_COST) {
    return { allowed: false, reason: `資金不足（需 金${BANQUET_COST}）。` };
  }
  if (!getRulerGeneral(state, factionId)) {
    return { allowed: false, reason: '君主不在位，無法舉辦王室宴飲。' };
  }
  if (motherCulture && motherCulture === faction.culture) {
    return { allowed: false, reason: '妃子須為異文化圈，請選擇與本國不同的文化圈。' };
  }
  return { allowed: true };
}

/**
 * @deprecated 舊版單回合後宮宴飲系統；現行遊戲統一使用 `banquetEngine.ts`。
 */
export function holdBanquet(
  state: GameState,
  factionId: string,
  motherCulture: CultureId,
  seed?: number
): ActionResult & { consort?: Consort; child?: General } {
  const check = canHoldBanquet(state, factionId, motherCulture);
  if (!check.allowed) return { state, ok: false, error: check.reason };
  const faction = state.factions[factionId];
  const ruler = getRulerGeneral(state, factionId)!;
  const rng = seededRandom(seed ?? Date.now() + state.turn * 7919);
  const drawn = drawAvailableConsortFromDatabase(state, motherCulture, rng, {
    excludeCulture: faction.culture,
    source: 'banquet',
  });
  if (!drawn) {
    return {
      state,
      ok: false,
      error: `歐亞后妃資料庫（上限 ${CONSORT_DATABASE.length} 位）已全數登場，目前無可迎娶的新妃子。`,
    };
  }
  const consort: Consort = {
    ...drawn,
    culture: motherCulture,
    wedYear: state.year,
    childrenCount: 0,
    spouseGeneralId: ruler.id,
  };
  const conceived = rng() < BANQUET_CONCEPTION_CHANCE;
  let child: General | undefined;
  let logText: string;
  if (conceived) {
    child = generateRoyalChild(state, factionId, ruler, motherCulture, rng);
    consort.childrenCount = 1;
    logText = `「${faction.name}」後宮宴飲（金 ${BANQUET_COST}），迎娶${CULTURES[motherCulture]?.shortName ?? motherCulture}妃子「${consort.name}」，誕下${child.gender === 'male' ? '王子' : '公主'}「${child.name}」（統${child.leadership}/武${child.combat}/智${child.intellect}/政${child.politics}）！`;
  } else {
    logText = `「${faction.name}」後宮宴飲（金 ${BANQUET_COST}），迎娶${CULTURES[motherCulture]?.shortName ?? motherCulture}妃子「${consort.name}」，宴飲歡洽，尚未有喜訊。`;
  }
  const nextState: GameState = {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        gold: faction.gold - BANQUET_COST,
        lastBanquetTurn: state.turn,
        harem: [...(faction.harem ?? []), consort],
      },
    },
    generals: child ? { ...state.generals, [child.id]: child } : state.generals,
    logs: appendRoyalLog(state.logs, state.year, state.season, logText),
  };
  return { state: nextState, ok: true, consort, child };
}

/** 掃描當前世界狀態內已登場／已配對／待裁決的后妃資料庫 ID（上限 320）。 */
export function getUsedConsortDatabaseIds(state: GameState): Set<string> {
  const used = new Set<string>();
  for (const faction of Object.values(state.factions)) {
    for (const c of faction.harem ?? []) {
      used.add(c.id);
    }
  }
  for (const spouse of Object.values(state.generalSpouses ?? {})) {
    used.add(spouse.id);
  }
  for (const offer of state.pendingConsortOffers ?? []) {
    used.add(offer.consort.id);
  }
  for (const dismissedId of state.dismissedConsortIds ?? []) {
    used.add(dismissedId);
  }
  return used;
}

export function getRemainingConsortDatabaseCount(state: GameState): number {
  const used = getUsedConsortDatabaseIds(state);
  return CONSORT_DATABASE.filter((e) => !used.has(e.id)).length;
}

/**
 * 從 320 位后妃資料庫中抽取一位尚未登場的后妃。
 * 若 320 位已全部用盡，嚴格回傳 null（禁止無上限生成）。
 */
export function drawAvailableConsortFromDatabase(
  state: GameState,
  culture: CultureId,
  rng: () => number,
  opts?: {
    extraExcludedIds?: ReadonlySet<string>;
    excludeCulture?: CultureId;
    source?: Consort['source'];
  }
): Consort | null {
  const used = getUsedConsortDatabaseIds(state);
  const available = CONSORT_DATABASE.filter(
    (entry) =>
      !used.has(entry.id) &&
      !entry.eventOnly &&
      !(opts?.extraExcludedIds?.has(entry.id)) &&
      (!opts?.excludeCulture || entry.culture !== opts.excludeCulture)
  );
  if (available.length === 0) return null;

  const sameCulture = available.filter((e) => e.culture === culture);
  const pool = sameCulture.length > 0 ? sameCulture : available;
  const entry = pool[Math.floor(rng() * pool.length)] ?? pool[0];
  return {
    id: entry.id,
    name: entry.name,
    title: entry.title,
    culture: entry.culture,
    wedYear: state.year,
    childrenCount: 0,
    source: opts?.source ?? 'banquet',
    affection: entry.initialAffection,
    tendency: entry.tendency,
    portraitUrl: entry.portraitUrl,
  };
}

/** 文化圈對應的妃子偏好傾向池（相容保留）。 */
export const CULTURE_TENDENCY_POOLS: Record<CultureId, ConsortTendency[]> = {
  mongol: ['pasture', 'tactics', 'weapons'],
  north_chinese: ['architecture', 'scholarship', 'agriculture'],
  south_chinese: ['art', 'scholarship', 'agriculture'],
  islamic: ['scholarship', 'medicine', 'craft'],
  indian: ['art', 'medicine', 'agriculture'],
  japanese: ['art', 'weapons', 'craft'],
  southeast: ['navigation', 'agriculture', 'craft'],
  west_european: ['architecture', 'tactics', 'craft'],
  east_european: ['pasture', 'tactics', 'agriculture'],
  byzantine: ['architecture', 'scholarship', 'art'],
  egyptian: ['architecture', 'medicine', 'agriculture'],
  north_european: ['navigation', 'weapons', 'craft'],
  korean: ['scholarship', 'craft', 'medicine'],
  west_african: ['agriculture', 'craft', 'scholarship'],
};

/**
 * 自 320 位后妃資料庫建立一名新妃子資料；若資料庫已達上限則回傳 null。
 */
export function createConsortProfile(
  state: GameState,
  _factionId: string,
  culture: CultureId,
  rng: () => number,
  extraExcludedIds?: ReadonlySet<string>
): Consort | null {
  return drawAvailableConsortFromDatabase(state, culture, rng, {
    extraExcludedIds,
    source: 'banquet',
  });
}

/**
 * 回合結束檢查懷孕滿 18 回合的妃子：順利生產王室子嗣、解除懷孕休養狀態並記錄編年史。
 */
export function processConsortDeliveries(state: GameState): GameState {
  let working = state;
  let changed = false;

  for (const factionId of Object.keys(working.factions)) {
    const faction = working.factions[factionId];
    const harem = faction?.harem ?? [];
    if (harem.length === 0) continue;

    let factionChanged = false;
    let nextHarem = harem;
    let nextGenerals = working.generals;
    let nextLogs = working.logs;

    for (let i = 0; i < harem.length; i++) {
      const consort = harem[i];
      if (
        consort.pregnantUntilTurn === undefined ||
        working.turn < consort.pregnantUntilTurn
      ) {
        continue;
      }
      factionChanged = true;
      changed = true;
      const updatedConsort: Consort = { ...consort };
      delete updatedConsort.pregnantUntilTurn;
      delete updatedConsort.pregnancyFatherId;

      const father =
        (consort.pregnancyFatherId ? nextGenerals[consort.pregnancyFatherId] : undefined) ??
        getRulerGeneral(working, factionId);

      if (father) {
        const rng = seededRandom(hashString(`${working.turn}|birth|${factionId}|${consort.id}`));
        const child = generateRoyalChild(
          { ...working, generals: nextGenerals },
          factionId,
          father,
          consort.culture,
          rng
        );
        updatedConsort.childrenCount = (consort.childrenCount ?? 0) + 1;
        nextGenerals = { ...nextGenerals, [child.id]: child };
        nextLogs = appendRoyalLog(
          nextLogs,
          working.year,
          working.season,
          `喜訊！「${faction.name}」的${CULTURES[consort.culture]?.shortName ?? consort.culture}妃子「${consort.name}」平安生產，誕下${child.gender === 'male' ? '王子' : '公主'}「${child.name}」（統${child.leadership}/武${child.combat}/智${child.intellect}/政${child.politics}）！`
        );
      } else {
        nextLogs = appendRoyalLog(
          nextLogs,
          working.year,
          working.season,
          `「${faction.name}」的妃子「${consort.name}」已休養期滿，重新回歸後宮宴會名單。`
        );
      }

      if (nextHarem === harem) nextHarem = [...harem];
      nextHarem[i] = updatedConsort;
    }

    if (factionChanged) {
      working = {
        ...working,
        factions: {
          ...working.factions,
          [factionId]: {
            ...faction,
            harem: nextHarem,
          },
        },
        generals: nextGenerals,
        logs: nextLogs,
      };
    }
  }

  return changed ? working : state;
}

/* ------------------------------------------------------------------ */
/* 子嗣導師（SPEC §2.4.1 第 2 項）                                       */
/* ------------------------------------------------------------------ */

/** 指派導師：須為同勢力的現役武將（重臣；忙碌與否不佔用，授課不影響職務），
 * 子嗣須為未成年王室子嗣。費用每季金 60，於季末結算時扣除。 */
export function assignMentor(
  state: GameState,
  childId: string,
  mentorGeneralId: string
): ActionResult {
  const child = state.generals[childId];
  if (!child || !child.isRoyalChild) return { state, ok: false, error: '找不到指定的王室子嗣。' };
  if (child.status !== 'unborn') return { state, ok: false, error: '子嗣已成年出仕，無需導師。' };
  const mentor = state.generals[mentorGeneralId];
  if (!mentor || mentor.status !== 'active') return { state, ok: false, error: '導師須為現役武將。' };
  if (mentor.factionId !== child.factionId) return { state, ok: false, error: '導師須為同一勢力的武將。' };
  if (mentor.id === child.id) return { state, ok: false, error: '不能由子嗣本人擔任導師。' };
  return {
    state: {
      ...state,
      generals: { ...state.generals, [childId]: { ...child, mentorGeneralId: mentor.id } },
      logs: appendRoyalLog(
        state.logs,
        state.year,
        state.season,
        `「${child.name}」拜「${mentor.name}」為師（每季金 ${MENTOR_COST_PER_SEASON}），於宮中受教。`
      ),
    },
    ok: true,
  };
}

export function removeMentor(state: GameState, childId: string): ActionResult {
  const child = state.generals[childId];
  if (!child || !child.isRoyalChild) return { state, ok: false, error: '找不到指定的王室子嗣。' };
  if (!child.mentorGeneralId) return { state, ok: false, error: '該子嗣目前沒有導師。' };
  return {
    state: {
      ...state,
      generals: { ...state.generals, [childId]: { ...child, mentorGeneralId: null } },
    },
    ok: true,
  };
}

/**
 * 季末導師培養（endTurn 步驟 3h，季節推進後、按季末狀態收費）：
 * 每位有導師的未成年王室子嗣扣金 60，四維各 +1（上限 100），20% 機率
 * 習得導師一項未擁有的特技（特技上限 2 項）。導師死亡／離開本勢力或
 * 國庫不足時解除導師（國庫不足者只解除、不扣費）。
 */
export function applyMentorTraining(state: GameState): GameState {
  const children = Object.values(state.generals).filter(
    (g) => g.isRoyalChild && g.status === 'unborn' && g.mentorGeneralId
  );
  if (children.length === 0) return state;
  let generals = { ...state.generals };
  let factions = { ...state.factions };
  let logs = state.logs;
  for (const child of children) {
    const mentor = generals[child.mentorGeneralId!];
    const faction = factions[child.factionId ?? ''];
    const mentorGone =
      !mentor || mentor.status !== 'active' || mentor.factionId !== child.factionId;
    if (mentorGone) {
      generals[child.id] = { ...child, mentorGeneralId: null };
      if (child.factionId === state.playerFactionId) {
        logs = appendRoyalLog(
          logs,
          state.year,
          state.season,
          `「${child.name}」的導師已不在朝，授課中止。`
        );
      }
      continue;
    }
    if (!faction || faction.gold < MENTOR_COST_PER_SEASON) {
      generals[child.id] = { ...child, mentorGeneralId: null };
      if (child.factionId === state.playerFactionId) {
        logs = appendRoyalLog(
          logs,
          state.year,
          state.season,
          `國庫不足（需金 ${MENTOR_COST_PER_SEASON}），「${child.name}」的導師聘期中止。`
        );
      }
      continue;
    }
    factions[child.factionId!] = { ...faction, gold: faction.gold - MENTOR_COST_PER_SEASON };
    const rng = seededRandom(hashString(`${state.turn}|mentor|${child.id}`));
    let traits = [...child.traits];
    let learned: string | undefined;
    if (traits.length < 2) {
      const candidates = mentor.traits.filter((t) => !traits.includes(t));
      if (candidates.length > 0 && rng() < MENTOR_TRAIT_LEARN_CHANCE) {
        learned = candidates[Math.floor(rng() * candidates.length)];
        traits = [...traits, learned];
      }
    }
    generals[child.id] = {
      ...child,
      leadership: clamp(child.leadership + MENTOR_STAT_GAIN, 1, 100),
      combat: clamp(child.combat + MENTOR_STAT_GAIN, 1, 100),
      intellect: clamp(child.intellect + MENTOR_STAT_GAIN, 1, 100),
      politics: clamp(child.politics + MENTOR_STAT_GAIN, 1, 100),
      traits,
    };
    if (learned && child.factionId === state.playerFactionId) {
      logs = appendRoyalLog(
        logs,
        state.year,
        state.season,
        `「${child.name}」受導師「${mentor.name}」教誨，習得特技「${learned}」！`
      );
    }
  }
  return { ...state, generals, factions, logs };
}

/* ------------------------------------------------------------------ */
/* 女兒雙路線（SPEC §2.4.2）                                             */
/* ------------------------------------------------------------------ */

/** AI 女兒自動選路線（補的數字）：智謀／武勇較高者 ≥78 走路線 A，否則走 B。 */
export function decideDaughterRoute(child: General): 'A' | 'B' {
  return Math.max(child.intellect, child.combat) >= DAUGHTER_ROUTE_A_MIN_STAT ? 'A' : 'B';
}

export function resolveDaughterChoice(
  state: GameState,
  childId: string,
  route: 'A' | 'B'
): ActionResult & { route?: 'A' | 'B'; general?: General } {
  const child = state.generals[childId];
  if (!child || !child.isRoyalChild) return { state, ok: false, error: '找不到指定的王室子嗣。' };
  if (child.gender !== 'female') return { state, ok: false, error: '雙路線抉擇只適用於君主女兒。' };
  if (child.status !== 'unborn') return { state, ok: false, error: '該女兒已完成冊封。' };
  const factionId = child.factionId;
  if (!factionId || !state.factions[factionId]) {
    return { state, ok: false, error: '找不到所屬勢力。' };
  }
  const faction = state.factions[factionId];
  const capital = getFactionCapital(state, factionId);
  const cityId = capital?.id ?? child.homeCityId;

  let nextState: GameState;
  let logText: string;
  let general: General | undefined;
  if (route === 'A') {
    general = {
      ...child,
      status: 'active',
      role: 'royal',
      cityId,
      loyalty: 100,
      title: '一門女將',
      traitNote: `${child.traitNote ?? '王室血脈'}・登錄為一門女武將`,
      mentorGeneralId: null,
    };
    nextState = {
      ...state,
      generals: { ...state.generals, [childId]: general },
    };
    logText = `「${faction.name}」公主「${child.name}」年滿 ${getDebutAge(state)} 歲，登錄為一門女武將，派駐「${state.cities[cityId]?.name ?? '首都'}」，可統兵、任太守、參與內政外交！`;
  } else {
    const princess: Princess = {
      id: child.id,
      name: child.name,
      birthYear: child.birthYear,
      fatherId: child.fatherId ?? '',
      motherCulture: child.motherCulture ?? faction.culture,
      leadership: child.leadership,
      combat: child.combat,
      intellect: child.intellect,
      politics: child.politics,
      aptitudes: { ...child.aptitudes },
      traits: [...child.traits],
      portraitUrl: child.portraitUrl,
    };
    const nextGenerals = { ...state.generals };
    delete nextGenerals[childId];
    nextState = {
      ...state,
      generals: nextGenerals,
      factions: {
        ...state.factions,
        [factionId]: { ...faction, princesses: [...(faction.princesses ?? []), princess] },
      },
    };
    logText = `「${faction.name}」公主「${child.name}」年滿 ${getDebutAge(state)} 歲，冊封為待嫁公主，保留於王室後宮名單，可許配麾下將領或嫁往外國。`;
  }
  nextState = {
    ...nextState,
    logs: appendRoyalLog(nextState.logs, state.year, state.season, logText),
    pendingDaughterChoice:
      nextState.pendingDaughterChoice?.childId === childId
        ? null
        : nextState.pendingDaughterChoice ?? null,
  };
  // 同春多位女兒時鏈式接續：玩家選完一位，下一位同樣已到成年年齡的
  // 女兒立即成為新的待決冊封（不必等到下一年春季）。
  if (factionId === state.playerFactionId) {
    const nextDaughter = Object.values(nextState.generals)
      .filter(
        (g) =>
          g.isRoyalChild &&
          g.gender === 'female' &&
          g.status === 'unborn' &&
          g.factionId === factionId &&
          state.year - g.birthYear >= getDebutAge(state)
      )
      .sort((a, b) => a.birthYear - b.birthYear || a.id.localeCompare(b.id))[0];
    if (nextDaughter) {
      nextState = {
        ...nextState,
        pendingDaughterChoice: { childId: nextDaughter.id, factionId },
      };
    }
  }
  return { state: nextState, ok: true, route, general };
}

/* ------------------------------------------------------------------ */
/* 一門聯姻（SPEC §2.4.1 第 3 項＋§2.4.2 路線 B）                        */
/* ------------------------------------------------------------------ */

/** 可許配公主的將領：同勢力現役、忠誠 ≥70、尚未是一門／君主。 */
export function getMarriageCandidates(state: GameState, factionId: string): General[] {
  return Object.values(state.generals)
    .filter(
      (g) =>
        g.factionId === factionId &&
        g.status === 'active' &&
        g.loyalty >= ROYAL_MARRIAGE_MIN_LOYALTY &&
        g.role !== 'ruler' &&
        g.role !== 'royal'
    )
    .sort((a, b) => b.leadership - a.leadership);
}

export function marryPrincessToGeneral(
  state: GameState,
  factionId: string,
  princessId: string,
  generalId: string
): ActionResult & { general?: General } {
  const faction = state.factions[factionId];
  if (!faction) return { state, ok: false, error: '找不到指定勢力。' };
  const princess = (faction.princesses ?? []).find((p) => p.id === princessId);
  if (!princess) return { state, ok: false, error: '找不到指定的待嫁公主。' };
  const general = state.generals[generalId];
  if (!general || general.factionId !== factionId || general.status !== 'active') {
    return { state, ok: false, error: '將領須為本勢力的現役武將。' };
  }
  if (general.role === 'ruler' || general.role === 'royal') {
    return { state, ok: false, error: '君主與一門親族已是王室成員，無需再許配公主。' };
  }
  if (general.loyalty < ROYAL_MARRIAGE_MIN_LOYALTY) {
    return { state, ok: false, error: `許配對象忠誠須 ≥${ROYAL_MARRIAGE_MIN_LOYALTY}（目前 ${general.loyalty}）。` };
  }
  if (faction.gold < ROYAL_MARRIAGE_COST) {
    return { state, ok: false, error: `資金不足（需 金${ROYAL_MARRIAGE_COST}）。` };
  }
  const promoted: General = {
    ...general,
    role: 'royal',
    loyalty: 100,
    leadership: clamp(general.leadership + ROYAL_MARRIAGE_LEADERSHIP_BONUS, 1, 100),
  };
  const marriedSpouse: Consort = {
    id: `spouse_${princess.id}`,
    name: princess.name,
    title: '王室夫人',
    culture: princess.motherCulture,
    wedYear: state.year,
    childrenCount: 0,
    source: 'marriage',
    spouseGeneralId: general.id,
    fatherGeneralId: princess.fatherId || null,
    originFactionId: factionId,
    lineageRootId: princess.fatherId || null,
    affection: 30,
    tendency: 'art',
    portraitUrl: princess.portraitUrl,
  };
  let nextState: GameState = {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        gold: faction.gold - ROYAL_MARRIAGE_COST,
        princesses: (faction.princesses ?? []).filter((p) => p.id !== princessId),
      },
    },
    generals: { ...state.generals, [generalId]: promoted },
    generalSpouses: { ...(state.generalSpouses ?? {}), [generalId]: marriedSpouse },
    logs: appendRoyalLog(
      state.logs,
      state.year,
      state.season,
      `「${faction.name}」公主「${princess.name}」下嫁「${general.name}」，${general.name}晉升一門親族（忠誠固定 100、統率 +${ROYAL_MARRIAGE_LEADERSHIP_BONUS}「一門光環」）！`
    ),
  };
  // SE-12 王室大婚／慶典：上季王室聯姻成功，下季可能觸發慶典奇遇
  // （與外交聯姻同一計數口徑，見 seasonalEncounters.ts）。
  nextState = recordMarriageEncounter(nextState, factionId, factionId, state.turn);
  return { state: nextState, ok: true, general: promoted };
}

/* ------------------------------------------------------------------ */
/* 4 大結局（SPEC §4.6）                                                 */
/* ------------------------------------------------------------------ */

function countFactionCities(state: GameState, factionId: string): number {
  return Object.values(state.cities).filter((c) => c.factionId === factionId).length;
}

function isFactionAlive(state: GameState, factionId: string): boolean {
  return countFactionCities(state, factionId) > 0;
}

export function checkEnding(state: GameState, factionId: string, kind: EndingKind): boolean {
  const faction = state.factions[factionId];
  if (!faction) return false;
  switch (kind) {
    case 'unification': {
      // 滅亡所有主要敵國（補的定義：除己方外全部開局勢力皆無都市——
      // 滅亡＝持有都市數為 0）。控制 16 城條件已於 2026-12-21 由使用者
      // 決定移除，不再以都市數觸發。
      return Object.keys(state.factions).every(
        (fid) => fid === factionId || !isFactionAlive(state, fid)
      );
    }
    case 'tribute': {
      // 所有存活勢力成為同盟／附庸，維持歐亞和平 8 季（和平計數見
      // updatePeaceCounters：以本勢力為中心判定）。
      return (faction.peaceSeasons ?? 0) >= ENDING_PEACE_SEASONS;
    }
  }
}

/**
 * 和平季數計數（endTurn 季末呼叫）：以各勢力為中心，存活勢力（持有 ≥1 城）
 * 皆為同盟／附庸（附庸須以本勢力為宗主）且存活勢力彼此無戰爭時 +1，
 * 否則歸零；另須至少 2 個其他存活勢力，否則不計（避免滅盡他國誤判和平）。
 */
export function updatePeaceCounters(state: GameState): GameState {
  const survivors = Object.keys(state.factions).filter((fid) => isFactionAlive(state, fid));
  if (survivors.length === 0) return state;
  let factions = { ...state.factions };
  let changed = false;
  for (const fid of survivors) {
    const others = survivors.filter((o) => o !== fid);
    let peaceful = others.length >= ENDING_PEACE_MIN_OTHER_SURVIVORS;
    if (peaceful) {
      for (const other of others) {
        const rel = getRelationStatus(state, fid, other);
        const isAlly = rel.status === 'allied';
        const isMyVassal = rel.status === 'vassal' && rel.vassalOf === fid;
        if (!isAlly && !isMyVassal) {
          peaceful = false;
          break;
        }
      }
    }
    if (peaceful) {
      // 存活勢力彼此無戰爭
      for (let i = 0; i < survivors.length && peaceful; i++) {
        for (let j = i + 1; j < survivors.length; j++) {
          if (getRelationStatus(state, survivors[i], survivors[j]).status === 'war') {
            peaceful = false;
            break;
          }
        }
      }
    }
    const prev = factions[fid].peaceSeasons ?? 0;
    const next = peaceful ? prev + 1 : 0;
    if (next !== prev) {
      factions[fid] = { ...factions[fid], peaceSeasons: next };
      changed = true;
    }
  }
  return changed ? { ...state, factions } : state;
}

/** 季末結局檢查（endTurn 最後一步，僅檢查指定勢力——實戰為玩家勢力）：
 * 新達成的結局記入 endingsAchieved，首個新結局寫入 pendingEnding 待 App
 * 彈結局畫面；結局後遊戲可繼續進行。 */
export function checkEndings(
  state: GameState,
  factionId: string
): { state: GameState; newlyAchieved: EndingKind[] } {
  const achieved = [...(state.endingsAchieved ?? [])];
  const newly: EndingKind[] = [];
  for (const kind of ENDING_ORDER) {
    if (achieved.includes(kind)) continue;
    if (checkEnding(state, factionId, kind)) {
      achieved.push(kind);
      newly.push(kind);
    }
  }
  if (newly.length === 0) return { state, newlyAchieved: [] };
  const faction = state.factions[factionId];
  let logs = state.logs;
  for (const kind of newly) {
    logs = appendRoyalLog(
      logs,
      state.year,
      state.season,
      `「${faction?.name ?? factionId}」達成結局「${ENDING_INFO[kind].title}」！`
    );
  }
  return {
    state: {
      ...state,
      endingsAchieved: achieved,
      pendingEnding: state.pendingEnding ?? {
        kind: newly[0],
        year: state.year,
        season: state.season,
      },
      logs,
    },
    newlyAchieved: newly,
  };
}

/** 結局畫面關閉（繼續遊戲）：只清除待顯示結局，已達成紀錄保留。 */
export function dismissEnding(state: GameState): GameState {
  if (!state.pendingEnding) return state;
  return { ...state, pendingEnding: null };
}

export function getEndingInfo(kind: EndingKind): { title: string; description: string } {
  return ENDING_INFO[kind];
}
