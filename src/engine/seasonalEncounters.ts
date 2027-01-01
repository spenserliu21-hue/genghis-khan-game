/**
 * Phase 3C-4 — 季節奇遇 13 類（引擎＋資料表）。
 *
 * 純函式、不可變狀態：每個效果函式都回傳一份新的 GameState。
 * 效果摘要取自 docs/PHASE3_4_SPEC.md §1.3 原文；效果摘要對映到遊戲
 * 欄位的方式是本批補的（見 SPEC §1.3 與 §1.3.1 對映備註），以下
 * 程式碼的對映邏輯與 SPEC 備註一一對應。
 *
 * 觸發流程：`endTurn` 在歷史事件評估（3d/3e）之後、季節推進之前呼叫
 * `evaluateSeasonalEncounters`（以當前年份／季節判定）；每座都市每季
 * 最多觸發 1 類、每勢力每季最多觸發 3 類（補的上限，避免刷屏）。
 * 條件型（SE-01／02／07／08，另 SE-12 以觸發來源為條件）符合即觸發，
 * 機率型走種子 RNG（不用 `Math.random`）；玩家所屬勢力的選擇型奇遇
 * （SE-03／SE-09／SE-13）寫入 `GameState.pendingEncounter`（沿用 pendingEvent
 * 模式，App 用 effect 消費、彈選擇視窗，玩家選分支後才由
 * `applyEncounterChoice` 套用效果）；AI 勢力（或玩家已有待決奇遇時）
 * 的選擇型奇遇當場按既定規則選分支並套用、寫編年史。奇遇可重複發生，
 * 不記入 `triggeredEvents`。
 *
 * 例外觸發點：SE-10 古墓寶物出土不在季末評估內，改在工作隊完成一處
 * 建設時由 `buildImprovement` 呼叫 `maybeTriggerTombTreasure` 擲骰
 * （8%，補的數字與觸發點）。
 *
 * 循環引用說明：本檔呼叫 gameEngine 的 calculateCityPreview 與
 * historicalEvents 的寶物授予／查詢 helper，而 gameEngine 的 endTurn／
 * buildImprovement／performDiplomacy／processYearlyLifecycle 呼叫本檔
 * 的評估／記錄函式——兩邊皆只在函式內部使用對方的繫結（模組頂層不
 * 呼叫），ESM 循環引用安全（與 historicalEvents 同模式）。
 */
import { CULTURES, IMPROVEMENT_LABELS } from '../data/cultures';
import { CULTURE_AXIS_ORDER } from '../data/trade';
import { grantFactionCulturePoints } from './cultureTree';
import type {
  Caravan,
  City,
  CultureAxis,
  CultureId,
  FactionModifierKind,
  GameState,
  General,
  ImprovementType,
  LogEntry,
  Season,
  Treasure,
  Unit,
} from '../types/game';
import { clampGeneralLoyalty } from '../types/game';
import { getNeighbors, hexDistance, hexKey } from '../utils/hex';
import { TURNS_PER_SEASON } from '../utils/calendar';
import { calculateCityPreview } from './gameEngine';
import {
  getCapitalCity,
  getFactionActiveGenerals,
  getFactionCities,
  grantTreasureToFaction,
} from './historicalEvents';

/* ------------------------------------------------------------------ */
/* 常數（補的數字與機率，見 SPEC §1.3.1）                               */
/* ------------------------------------------------------------------ */

/** 每座都市每季最多觸發 1 類奇遇（補的上限，避免刷屏）。 */
export const ENCOUNTER_PER_CITY_PER_SEASON = 1;
/** 每勢力每季最多觸發 3 類奇遇（補的上限，避免刷屏）。 */
export const ENCOUNTER_PER_FACTION_PER_SEASON = 3;
/** SE-03 絲路商隊遇劫：條件成立後每季觸發機率（補的數字）。 */
export const SE03_ROBBERY_CHANCE = 0.25;
/** SE-04 異國工匠投效：條件成立後每季觸發機率（補的數字）。 */
export const SE04_CRAFTSMAN_CHANCE = 0.25;
/** SE-05 汗血名馬獻貢：條件成立後每季觸發機率（補的數字）。 */
export const SE05_HORSE_CHANCE = 0.25;
/** SE-06 名醫學者過訪：條件成立後每季觸發機率（補的數字）。 */
export const SE06_SCHOLAR_CHANCE = 0.25;
/** SE-09 海盜侵擾商港：條件成立後每季觸發機率（補的數字）。 */
export const SE09_PIRATE_CHANCE = 0.25;
/** SE-10 古墓寶物出土：工作隊完成一處建設時觸發機率（補的數字）。 */
export const SE10_TOMB_CHANCE = 0.08;
/** SE-11 祥瑞奇兆：民忠 ≥90 的都市每季觸發機率（補的數字）。 */
export const SE11_AUSPICIOUS_CHANCE = 0.15;
/** SE-04 獲贈特產（變賣金 +200）的機率（補的數字）。 */
export const SE04_GIFT_CHANCE = 0.3;
/** SE-03 貨物價值定義（補的）：商隊至今累計利潤 totalGoldEarned ＋ 150。 */
export const SE03_CARGO_BASE_VALUE = 150;
/** SE-03 B 僱傭護衛費用（SPEC 原有）。 */
export const SE03_ESCORT_COST = 80;
/** SE-03 AI 選分支規則（補的）：國庫 ≥500 時選 B（僱傭護衛），否則選 A。 */
export const SE03_AI_ESCORT_GOLD = 500;
/** SE-09 A 海盜勒索下限（2027-01-01 扣金事件批：改按國庫比例後，國庫少時至少扣 150）。 */
export const SE09_RAID_MIN = 150;
/** SE-09 A 海盜勒索比例（2027-01-01 扣金事件批：國庫 10%，不設上限）。 */
export const SE09_RAID_PCT = 0.1;
/** SE-09 B 清剿獲金（SPEC 原有）。 */
export const SE09_CLEAR_REWARD = 300;
/** SE-13 城市大火：每季觸發機率（2027-01-01 扣金事件批，比海盜 25% 低，因更痛）。 */
export const SE13_FIRE_CHANCE = 0.12;
/** SE-13 A 撥款救災比例（2027-01-01 扣金事件批：國庫 10%，不設上限）。 */
export const SE13_FIRE_PCT = 0.1;
/** SE-13 A 撥款救災下限（2027-01-01 扣金事件批：國庫少時至少扣 150，與 SE-09 同口徑）。 */
export const SE13_FIRE_MIN = 150;
/** SE-13 觸發條件：都市規模 ≥2（2027-01-01 扣金事件批）。 */
export const SE13_FIRE_MIN_SCALE = 2;
/** SE-13 A 撥款救災：人口 −2%（少量，設施保住）。 */
export const SE13_FIRE_RELIEF_POP_LOSS = -0.02;
/** SE-13 B 放任火勢：人口 −8%（與 SE-07 同量級）。 */
export const SE13_FIRE_UNCHECKED_POP_LOSS = -0.08;
/** SE-13 AI 選分支：國庫 ≥2000 選 A（撥款救災），否則選 B（補的規則）。 */
export const SE13_AI_RELIEF_GOLD = 2000;
/** SE-12 王室大婚／慶典費用（SPEC 原有）；國庫不足時不觸發。 */
export const SE12_CELEBRATION_COST = 150;
/** SE-05 汗血寶馬已有主時的備選收益（SPEC 原有）。 */
export const SE05_FALLBACK_GOLD = 200;
/** SE-10 全數寶物皆有主時的替代收益（補的規則）。 */
export const SE10_FALLBACK_GOLD = 300;
/** SE-04 獲贈特產變賣收益（補的數字）。 */
export const SE04_GIFT_GOLD = 200;
/** SE-06 高齡將領定義（補的）：年齡 ≥60 歲。 */
export const SE06_ELDER_AGE = 60;
/** SE-08 邊境疫病人口下限（沿用人口百分比增減共通口徑）。 */
export const SE08_POPULATION_MIN = 1000;
/** SE-07 重稅民變人口下限（SPEC 原有數字為 -8%，下限 1000 為共通口徑）。 */
export const SE07_POPULATION_MIN = 1000;
/** 汗血寶馬寶物 id（SE-05）。 */
export const BLOOD_HORSE_TREASURE_ID = 'TR-07';
/** SE-09 具名沿海都市（SPEC 原有四城）。 */
export const COASTAL_CITY_IDS = ['linan', 'venice', 'kamakura', 'kaesong'];
/** 蒙古勢力 id（SE-05「蒙古勢力」指此勢力本身，非蒙古文化圈）。 */
export const MONGOL_FACTION_ID = 'mongol';

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/** 與 gameEngine 的 seededRandom 同源（LCG）：同一種子結果可重現。 */
function seededRandom(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) || 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** FNV-1a 字串雜湊（供奇遇種子衍生）。 */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 奇遇擲骰種子：由回合數＋勢力＋奇遇 id＋目標 id 衍生，同一局同一時間線
 * 結果可重現；測試可傳 seedOverride 覆寫（此時全部擲骰共用同一種子首擲，
 * 與 evaluateHistoricalEvents 同模式）。
 */
export function deriveEncounterSeed(
  state: GameState,
  factionId: string,
  encounterId: string,
  targetId?: string,
  seedOverride?: number
): number {
  if (seedOverride !== undefined) return seedOverride;
  return hashString(`${state.turn}|${factionId}|${encounterId}|${targetId ?? ''}`);
}

function rngFor(
  state: GameState,
  factionId: string,
  encounterId: string,
  targetId: string | undefined,
  seedOverride?: number
): () => number {
  return seededRandom(
    deriveEncounterSeed(state, factionId, encounterId, targetId, seedOverride)
  );
}

/**
 * SE-10 擲骰種子：由回合數＋勢力＋工作隊＋建設格衍生；同一工作隊在同一
 * 回合於同一格建設時結果相同，換格／換季即不同。測試可傳 seedOverride。
 */
export function deriveTombSeed(
  state: GameState,
  factionId: string,
  unit: Pick<Unit, 'id' | 'col' | 'row'>,
  seedOverride?: number
): number {
  if (seedOverride !== undefined) return seedOverride;
  return hashString(
    `${state.turn}|${factionId}|SE-10|${unit.id}|${unit.col},${unit.row}`
  );
}

/* ------------------------------------------------------------------ */
/* 奇遇觸發來源記錄（SE-12 用，見 SPEC §1.3.1）                         */
/* ------------------------------------------------------------------ */

/** 王室聯姻成功記錄 key：`marriage:<factionId>` → 成功當季的回合數。 */
export function marriageCounterKey(factionId: string): string {
  return `marriage:${factionId}`;
}

/** 王子出仕記錄 key：`royalDebut:<factionId>` → 出仕當季的回合數。 */
export function royalDebutCounterKey(factionId: string): string {
  return `royalDebut:${factionId}`;
}

/**
 * 記錄王室聯姻成功（performDiplomacy 聯姻成功時呼叫）：雙方勢力皆記一筆，
 * 下季可能觸發 SE-12 王室大婚／慶典。
 */
export function recordMarriageEncounter(
  state: GameState,
  factionA: string,
  factionB: string,
  turn: number
): GameState {
  const counters = { ...(state.encounterCounters ?? {}) };
  counters[marriageCounterKey(factionA)] = turn;
  counters[marriageCounterKey(factionB)] = turn;
  return { ...state, encounterCounters: counters };
}

/* ------------------------------------------------------------------ */
/* 查詢 helper                                                           */
/* ------------------------------------------------------------------ */

/**
 * 都市領土（補的口徑，見 SPEC §1.3.1）：以都市為中心、半徑＝都市規模
 *（`city.scale`，1–5 格）的地塊；數法與既有設施計算一致（掃描半徑內
 * 地塊，見 calculateCityPreview 的半徑 2 掃描），唯半徑取都市規模而非 2。
 */
export function getCityTerritoryTiles(state: GameState, city: City): HexTileLike[] {
  const radius = city.scale;
  const out: HexTileLike[] = [];
  const minRow = Math.max(0, city.row - radius);
  const maxRow = Math.min(state.mapRows - 1, city.row + radius);
  const minCol = Math.max(0, city.col - radius);
  const maxCol = Math.min(state.mapCols - 1, city.col + radius);
  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const tile = state.tiles[hexKey(c, r)];
      if (!tile) continue;
      if (hexDistance({ col: city.col, row: city.row }, { col: c, row: r }) > radius) continue;
      out.push(tile);
    }
  }
  return out;
}

/** 領土內某種設施的數量（只計無主或屬該都市勢力的地塊，與既有數法一致）。 */
export function countTerritoryImprovement(
  state: GameState,
  city: City,
  improvement: ImprovementType
): number {
  let count = 0;
  for (const tile of getCityTerritoryTiles(state, city)) {
    if (tile.improvement !== improvement) continue;
    if (tile.ownerFactionId && tile.ownerFactionId !== city.factionId) continue;
    count++;
  }
  return count;
}

/** 領土內是否有某種設施（SE-05 皇家牧馬場／SE-06 學堂用）。 */
export function hasTerritoryImprovement(
  state: GameState,
  city: City,
  improvement: ImprovementType
): boolean {
  return countTerritoryImprovement(state, city, improvement) > 0;
}

/**
 * 領土內可被摧毀的設施地塊（SE-07 用）：非都市格、有設施、屬該都市勢力。
 * 道路是獨立旗標，拆除設施時保留（只把 improvement 改回 none）。
 */
export function getTerritoryFacilityTiles(state: GameState, city: City): HexTileLike[] {
  return getCityTerritoryTiles(state, city).filter(
    (t) =>
      !t.cityId && t.improvement !== 'none' && t.ownerFactionId === city.factionId
  );
}

/** 沿海都市（補的定義）：SPEC 具名四城，或任一鄰接格為海洋。 */
export function isCoastalCity(state: GameState, city: City): boolean {
  if (COASTAL_CITY_IDS.includes(city.id)) return true;
  for (const n of getNeighbors(city.col, city.row, state.mapCols, state.mapRows)) {
    if (state.tiles[hexKey(n.col, n.row)]?.terrain === 'ocean') return true;
  }
  return false;
}

/** 該勢力的戰船（SE-09 B 清剿用）。 */
export function getFactionWarships(state: GameState, factionId: string): Unit[] {
  return Object.values(state.units).filter(
    (u) => u.factionId === factionId && u.type === 'warship'
  );
}

/**
 * 文化圈的主軸（補的定義，見 SPEC §1.3.1）：該文化圈基礎文化等級最高的軸；
 * `strengths` 為自由文字、非軸資料，故以基礎等級最高軸為「第一特長軸」，
 * 平手時取 CULTURE_AXIS_ORDER 在前者。
 */
/**
 * @deprecated 舊 8 軸文化已由勢力文化典章取代；僅保留供相容測試。
 */
export function getCulturePrimaryAxis(cultureId: CultureId): CultureAxis {
  const levels =
    CULTURES[cultureId]?.baseCultureLevels ?? CULTURES.mongol.baseCultureLevels;
  let best: CultureAxis = CULTURE_AXIS_ORDER[0];
  for (const axis of CULTURE_AXIS_ORDER) {
    if ((levels[axis] ?? 0) > (levels[best] ?? 0)) best = axis;
  }
  return best;
}

/** 尚無主的寶物（補的定義）：無武將持有者（ownerGeneralId 為 null）；
 * 在城庫者（cityId 有值）亦算無主，沿用 EV-14 B 授予口徑。 */
export function getUnownedTreasures(state: GameState): Treasure[] {
  return Object.values(state.treasures).filter((t) => t.ownerGeneralId == null);
}

/** 目標顯示名（都市名／商隊名／勢力級無目標時為空字串）。 */
function targetDisplayName(state: GameState, targetId?: string): string {
  if (!targetId) return '';
  return (
    state.cities[targetId]?.name ??
    state.caravans[targetId]?.name ??
    ''
  );
}

/* ------------------------------------------------------------------ */
/* 效果套用小 helper（皆回傳新 state）                                    */
/* ------------------------------------------------------------------ */

function createEncounterLog(year: number, season: Season, text: string): LogEntry {
  return {
    id: `encounter_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    year,
    season,
    text,
    type: 'milestone',
  };
}

function appendLog(state: GameState, text: string): GameState {
  return {
    ...state,
    logs: [createEncounterLog(state.year, state.season, text), ...state.logs].slice(0, 75),
  };
}

function patchFaction(
  state: GameState,
  factionId: string,
  patch: Partial<GameState['factions'][string]>
): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return {
    ...state,
    factions: { ...state.factions, [factionId]: { ...faction, ...patch } },
  };
}

function patchCity(state: GameState, cityId: string, patch: Partial<City>): GameState {
  const city = state.cities[cityId];
  if (!city) return state;
  return { ...state, cities: { ...state.cities, [cityId]: { ...city, ...patch } } };
}

function patchGeneral(
  state: GameState,
  generalId: string,
  patch: Partial<General>
): GameState {
  const general = state.generals[generalId];
  if (!general) return state;
  return {
    ...state,
    generals: { ...state.generals, [generalId]: { ...general, ...patch } },
  };
}

function patchUnit(state: GameState, unitId: string, patch: Partial<Unit>): GameState {
  const unit = state.units[unitId];
  if (!unit) return state;
  return { ...state, units: { ...state.units, [unitId]: { ...unit, ...patch } } };
}

/** 金／糧增減（不扣到負數）。 */
function adjustFactionResource(
  state: GameState,
  factionId: string,
  goldDelta: number,
  foodDelta: number
): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return patchFaction(state, factionId, {
    gold: Math.max(0, faction.gold + goldDelta),
    food: Math.max(0, faction.food + foodDelta),
  });
}

/** 聲望增減（0–100 夾限）。 */
function adjustPrestige(state: GameState, factionId: string, delta: number): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return patchFaction(state, factionId, {
    prestige: clamp((faction.prestige ?? 50) + delta, 0, 100),
  });
}

/** 新增一筆計時修正。 */
function addModifier(
  state: GameState,
  factionId: string,
  kind: FactionModifierKind,
  value: number,
  untilTurn: number | null,
  source: string
): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return patchFaction(state, factionId, {
    modifiers: [
      ...(faction.modifiers ?? []),
      { kind, value, untilTurn, source },
    ],
  });
}

/** 單城文化軸 helper 已由 grantFactionCulturePoints 取代。 */

/** 單城人口百分比增減（下限 1000，沿用 adjustCityPopulationPct 口徑）。 */
function adjustCityPopulationPct(
  state: GameState,
  cityId: string,
  pct: number,
  minPopulation = 1000
): { state: GameState; newPopulation: number } {
  const city = state.cities[cityId];
  if (!city) return { state, newPopulation: 0 };
  const newPopulation = Math.max(
    minPopulation,
    Math.round(city.population * (1 + pct))
  );
  return { state: patchCity(state, cityId, { population: newPopulation }), newPopulation };
}

/** 該勢力全部現役武將忠誠增減（0–100 夾限；君主／一門固定 100）。 */
function adjustAllGeneralsLoyalty(
  state: GameState,
  factionId: string,
  delta: number
): GameState {
  let s = state;
  for (const g of getFactionActiveGenerals(s, factionId)) {
    s = patchGeneral(s, g.id, { loyalty: clampGeneralLoyalty(g, g.loyalty + delta) });
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* 奇遇定義（效果文字取自 SPEC §1.3 原文；對映方式為本批補的）           */
/* ------------------------------------------------------------------ */

export type EncounterBranchId = 'A' | 'B';

export interface SeasonalEncounterBranch {
  id: EncounterBranchId;
  label: string;
  /** 分支效果逐條列出（UI 直接顯示；動態數字由函式即時算出）。 */
  effectText: (state: GameState, factionId: string, targetId?: string) => string[];
  /** 分支可用條件：國庫須 ≥ 此值（不足時分支停用並顯示原因）。 */
  requiresGold?: number;
  /** 分支可用條件：須擁有至少 1 支戰船（SE-09 B）。 */
  requiresWarship?: boolean;
}

/** 觸發條件的額外上下文（評估流程傳入）。 */
export interface EncounterConditionCtx {
  /** 本季已觸發 SE-02／SE-08 的都市（SE-01「非荒災」判定用）。 */
  disasterCities?: Set<string>;
}

export interface SeasonalEncounterDef {
  id: string;
  name: string;
  /** 敘述文字（本批撰寫，SPEC 原文無敘述）。 */
  narrative: string;
  /** 目標種類：city（逐城評估）、caravan（逐商隊評估）、faction（逐勢力評估）。 */
  targetKind: 'city' | 'caravan' | 'faction';
  /**
   * 評估時機：'seasonal' 為季末評估（evaluateSeasonalEncounters），
   * 'build' 為建設完成觸發（SE-10，由 buildImprovement 呼叫
   * maybeTriggerTombTreasure，不進季末評估）。
   */
  evaluation: 'seasonal' | 'build';
  /** 是否需玩家選擇（SE-03／SE-09）。 */
  choice: boolean;
  branches?: [SeasonalEncounterBranch, SeasonalEncounterBranch];
  /** 觸發條件（讀 state：年份、季節、持有都市、商隊位置等）。 */
  condition: (
    state: GameState,
    factionId: string,
    targetId?: string,
    ctx?: EncounterConditionCtx
  ) => boolean;
  /**
   * 額外機率判定（條件成立後才擲）：回傳 true 才觸發。
   * 條件型（SE-01／02／07／08／12）無此項，條件成立即觸發。
   */
  chance?: (
    state: GameState,
    factionId: string,
    targetId: string | undefined,
    rng: () => number
  ) => boolean;
  /** 分支效果（回傳新 state 與效果說明，供編年史記錄）。 */
  apply: (
    state: GameState,
    factionId: string,
    targetId: string | undefined,
    branch: EncounterBranchId | null,
    rng: () => number
  ) => { state: GameState; notes: string[] };
}

/** SE-03 A 損失額（補的定義）：貨物價值（totalGoldEarned＋150）的 35% 取整。 */
function calcRobberyLoss(caravan: Caravan): number {
  return Math.round((caravan.totalGoldEarned + SE03_CARGO_BASE_VALUE) * 0.35);
}

/** SE-09 A 勒索額（2027-01-01 扣金事件批）：國庫 10% 取整，下限 150。 */
export function calcPirateRansom(state: GameState, factionId: string): number {
  const gold = state.factions[factionId]?.gold ?? 0;
  return Math.max(Math.floor(gold * SE09_RAID_PCT), SE09_RAID_MIN);
}

/** SE-13 A 撥款救災額（2027-01-01 扣金事件批）：國庫 10% 取整，下限 150。 */
export function calcFireReliefCost(state: GameState, factionId: string): number {
  const gold = state.factions[factionId]?.gold ?? 0;
  return Math.max(Math.floor(gold * SE13_FIRE_PCT), SE13_FIRE_MIN);
}

export const SEASONAL_ENCOUNTERS: SeasonalEncounterDef[] = [
  {
    id: 'SE-01',
    name: '五穀豐登',
    narrative:
      '秋高氣爽，田野金黃。本城農田豐收在望，百姓歡欣鼓舞，糧倉可望大豐收。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId, ctx) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      if (state.season !== 'autumn') return false;
      // 「非荒災」：該城本季無 SE-02／SE-08 觸發（評估流程以 disasterCities 傳入）。
      if (ctx?.disasterCities?.has(city.id)) return false;
      return countTerritoryImprovement(state, city, 'farm') >= 3;
    },
    apply: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      const preview = calculateCityPreview(state, city.id);
      const bonus = Math.round(preview.foodIncome * 0.35);
      let s = adjustFactionResource(state, factionId, 0, bonus);
      s = patchCity(s, city.id, { loyalty: clamp(city.loyalty + 5, 0, 100) });
      s = addModifier(s, factionId, 'foodPrice', -0.2, state.turn + 6, 'SE-01');
      return { state: s, notes: [`糧 +${bonus}、民忠 +5`, '糧價 -20%（1 季）'] };
    },
  },
  {
    id: 'SE-02',
    name: '草原白災',
    narrative:
      '寒流自北境南下，草原覆上厚雪。牧草枯竭、人馬難行，野外部隊寸步難行。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      if (state.season !== 'winter') return false;
      const tile = state.tiles[hexKey(city.col, city.row)];
      return tile?.terrain === 'steppe' || tile?.terrain === 'tundra';
    },
    apply: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      const preview = calculateCityPreview(state, city.id);
      const loss = Math.round(preview.foodIncome * 0.3);
      let s = adjustFactionResource(state, factionId, 0, -loss);
      s = addModifier(s, factionId, 'foodPrice', 0.35, state.turn + 6, 'SE-02');
      return { state: s, notes: [`糧 -${loss}、野外部隊 AP -1`, '糧價 +35%（1 季）'] };
    },
  },
  {
    id: 'SE-03',
    name: '絲路商隊遇劫',
    narrative:
      '商隊行經荒漠山道，忽見塵煙四起——一夥馬賊攔路，意圖劫掠貨物！',
    targetKind: 'caravan',
    evaluation: 'seasonal',
    choice: true,
    branches: [
      {
        id: 'A',
        label: '損失貨物 35%',
        effectText: (state, _factionId, targetId) => {
          const caravan = targetId ? state.caravans[targetId] : undefined;
          const loss = caravan ? calcRobberyLoss(caravan) : 0;
          return [`損失該趟貨物 35%（金 -${loss}）`];
        },
      },
      {
        id: 'B',
        label: '花金 80 僱傭護衛',
        effectText: () => ['花金 80 僱傭護衛，貨物無損'],
        requiresGold: SE03_ESCORT_COST,
      },
    ],
    condition: (state, factionId, targetId) => {
      const caravan = targetId ? state.caravans[targetId] : undefined;
      if (!caravan || caravan.factionId !== factionId) return false;
      const tile = state.tiles[hexKey(caravan.col, caravan.row)];
      if (!tile) return false;
      // 無主荒漠／山道格；「無護衛」恆成立（尚無商隊護衛系統，見 SPEC §1.3.1）。
      return (
        tile.ownerFactionId == null &&
        (tile.terrain === 'desert' || tile.terrain === 'mountain')
      );
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE03_ROBBERY_CHANCE,
    apply: (state, factionId, targetId, branch) => {
      const caravan = targetId ? state.caravans[targetId] : undefined;
      if (!caravan) return { state, notes: ['商隊已不存在，奇遇未生效'] };
      if (branch === 'B') {
        const s = adjustFactionResource(state, factionId, -SE03_ESCORT_COST, 0);
        return { state: s, notes: [`花金 ${SE03_ESCORT_COST} 僱傭護衛，貨物無損`] };
      }
      const loss = calcRobberyLoss(caravan);
      const s = adjustFactionResource(state, factionId, -loss, 0);
      return { state: s, notes: [`損失該趟貨物 35%（金 -${loss}）`] };
    },
  },
  {
    id: 'SE-04',
    name: '異國工匠投效',
    narrative:
      '一隊異國工匠隨商隊而來，見本城百業待興，願留下來傳授技藝。',
    targetKind: 'caravan',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const caravan = targetId ? state.caravans[targetId] : undefined;
      if (!caravan || caravan.factionId !== factionId) return false;
      if (caravan.tripsCompleted < 3) return false;
      const home = state.cities[caravan.homeCityId];
      const target = state.cities[caravan.targetCityId];
      if (!home || !target) return false;
      return home.culture !== target.culture;
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE04_CRAFTSMAN_CHANCE,
    apply: (state, factionId, targetId, _branch, rng) => {
      const caravan = targetId ? state.caravans[targetId] : undefined;
      const home = caravan ? state.cities[caravan.homeCityId] : undefined;
      if (!caravan || !home) return { state, notes: ['商隊或出發城不存在，奇遇未生效'] };
      let s = grantFactionCulturePoints(state, factionId, 35);
      const notes = ['勢力文化點 +35'];
      if (rng() < SE04_GIFT_CHANCE) {
        s = adjustFactionResource(s, factionId, SE04_GIFT_GOLD, 0);
        notes.push(`獲贈特產變賣（金 +${SE04_GIFT_GOLD}）`);
      }
      return { state: s, notes };
    },
  },
  {
    id: 'SE-05',
    name: '汗血名馬獻貢',
    narrative:
      '西域使者牽來一匹汗血名馬，毛色如火、日行千里，特來獻貢。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      if (state.season !== 'spring') return false;
      if (factionId === MONGOL_FACTION_ID) return true;
      return hasTerritoryImprovement(state, city, 'horse_breeding');
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE05_HORSE_CHANCE,
    apply: (state, factionId) => {
      const treasure = state.treasures[BLOOD_HORSE_TREASURE_ID];
      if (!treasure || treasure.ownerGeneralId) {
        const s = adjustFactionResource(state, factionId, SE05_FALLBACK_GOLD, 0);
        return {
          state: s,
          notes: [`汗血寶馬已有主，改獲良駒收益（金 +${SE05_FALLBACK_GOLD}）`],
        };
      }
      const granted = grantTreasureToFaction(state, factionId, BLOOD_HORSE_TREASURE_ID);
      return { state: granted.state, notes: [granted.note] };
    },
  },
  {
    id: 'SE-06',
    name: '名醫學者過訪',
    narrative:
      '一位白髮名醫與幾位學者路過本城，願小住數日，講學問診。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      return hasTerritoryImprovement(state, city, 'academy');
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE06_SCHOLAR_CHANCE,
    apply: (state, factionId, targetId, _branch, rng) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      let s = patchCity(state, city.id, {
        loyalty: clamp(city.loyalty + 6, 0, 100),
      });
      s = grantFactionCulturePoints(s, factionId, 20);
      const notes = ['民忠 +6、勢力文化點 +20'];
      const elders = Object.values(s.generals).filter(
        (g) =>
          g.factionId === factionId &&
          g.status === 'active' &&
          g.cityId === city.id &&
          state.year - g.birthYear >= SE06_ELDER_AGE
      );
      for (const g of elders) {
        const extra = rng() < 0.5 ? 1 : 2;
        s = patchGeneral(s, g.id, { deathYear: g.deathYear + extra });
        notes.push(`「${g.name}」壽命 +${extra} 年`);
      }
      if (elders.length > 0 && state.lifespanMode === 'immortal') {
        notes.push('（架空長壽模式下死亡年本就無效，上述延壽僅作紀錄）');
      }
      return { state: s, notes };
    },
  },
  {
    id: 'SE-07',
    name: '重稅民變',
    narrative:
      '重稅之下民怨沸騰，百姓聚集街頭，憤而搗毀官府設施！',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      return city.loyalty < 45 && city.taxRate === 'high';
    },
    apply: (state, _factionId, targetId, _branch, rng) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      const { state: s0, newPopulation } = adjustCityPopulationPct(
        state,
        city.id,
        -0.08,
        SE07_POPULATION_MIN
      );
      let s = s0;
      const curCityDef = s.cities[city.id]?.defense ?? city.defense;
      const nextDef = Math.max(10, curCityDef - 10);
      if (nextDef < curCityDef && s.cities[city.id]) {
        s = {
          ...s,
          cities: {
            ...s.cities,
            [city.id]: { ...s.cities[city.id], defense: nextDef },
          },
        };
      }
      const notes = [
        `人口 -8%（${city.population}→${newPopulation}）`,
        ...(nextDef < curCityDef ? [`城防 -${curCityDef - nextDef}（${curCityDef}→${nextDef}）`] : []),
      ];
      const candidates = getTerritoryFacilityTiles(s, city);
      if (candidates.length > 0) {
        const picked = candidates[Math.floor(rng() * candidates.length)];
        const label = IMPROVEMENT_LABELS[picked.improvement];
        s = {
          ...s,
          tiles: {
            ...s.tiles,
            [hexKey(picked.col, picked.row)]: { ...picked, improvement: 'none' },
          },
        };
        notes.push(`${label}受損（已拆除，道路保留）`);
      } else {
        notes.push('領土內無設施可毀');
      }
      s = addModifier(s, city.factionId, 'foodPrice', 0.2, state.turn + 6, 'SE-07');
      notes.push('糧價 +20%（1 季）');
      return { state: s, notes };
    },
  },
  {
    id: 'SE-08',
    name: '邊境疫病',
    narrative:
      '盛夏暑熱，城內疫病流行，百姓染病者眾，學堂亦被迫停課。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      return state.season === 'summer' && city.population >= 35000;
    },
    apply: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      const { state: s0, newPopulation } = adjustCityPopulationPct(
        state,
        city.id,
        -0.05,
        SE08_POPULATION_MIN
      );
      // 糧食消耗 +15%（2 季）：foodIncome 計時修正（untilTurn = turn + 2 * TURNS_PER_SEASON，
      // 半月制 1 季 = 6 回合，共 12 回合）；學堂減半以此修正的存在與否為準（見 endTurn 步驟 3）。
      let s = addModifier(
        s0,
        factionId,
        'foodIncome',
        -0.15,
        state.turn + 2 * TURNS_PER_SEASON,
        'SE-08'
      );
      s = addModifier(s, factionId, 'foodPrice', 0.25, state.turn + TURNS_PER_SEASON, 'SE-08');
      return {
        state: s,
        notes: [
          `人口 -5%（${city.population}→${newPopulation}）`,
          '糧食消耗 +15%（2 季）、學堂減半（2 季）',
          '糧價 +25%（1 季）',
        ],
      };
    },
  },
  {
    id: 'SE-09',
    name: '海盜侵擾商港',
    narrative:
      '海盜船逼近商港，劫掠往來商船，港口人心惶惶。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: true,
    branches: [
      {
        id: 'A',
        label: '付贖金求和（國庫 10%，至少 150）',
        effectText: (state, factionId) => [
          `金 -${calcPirateRansom(state, factionId)}，海盜退去`,
        ],
      },
      {
        id: 'B',
        label: '派艦隊清剿獲金 +300',
        effectText: () => ['派艦隊清剿，獲金 +300（戰船兵力 -10%）'],
        requiresWarship: true,
      },
    ],
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      return isCoastalCity(state, city);
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE09_PIRATE_CHANCE,
    apply: (state, factionId, targetId, branch) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      if (branch === 'B') {
        const ships = getFactionWarships(state, factionId);
        if (ships.length === 0) {
          return { state, notes: ['無戰船可派，清剿未成'] };
        }
        const ship = ships[0];
        let s = adjustFactionResource(state, factionId, SE09_CLEAR_REWARD, 0);
        s = patchUnit(s, ship.id, {
          strength: Math.max(1, Math.floor(ship.strength * 0.9)),
        });
        return {
          state: s,
          notes: [`派艦隊清剿獲金 +${SE09_CLEAR_REWARD}（「${ship.name}」兵力 -10%）`],
        };
      }
      const cost = calcPirateRansom(state, factionId);
      const s = adjustFactionResource(state, factionId, -cost, 0);
      return { state: s, notes: [`金 -${cost}（海盜退去）`] };
    },
  },
  {
    id: 'SE-10',
    name: '古墓寶物出土',
    narrative:
      '工作隊開墾時掘開一座古墓，墓中寶光隱現——一件歐亞寶物重見天日！',
    targetKind: 'faction',
    evaluation: 'build',
    choice: false,
    // 觸發點在 buildImprovement（建設完成），條件即「完成了一處建設」。
    condition: () => true,
    chance: (_state, _factionId, _targetId, rng) => rng() < SE10_TOMB_CHANCE,
    apply: (state, factionId, _targetId, _branch, rng) => {
      const unowned = getUnownedTreasures(state);
      if (unowned.length === 0) {
        const s = adjustFactionResource(state, factionId, SE10_FALLBACK_GOLD, 0);
        return {
          state: s,
          notes: [`寶物皆已有主，改獲金 +${SE10_FALLBACK_GOLD}`],
        };
      }
      const picked = unowned[Math.floor(rng() * unowned.length)];
      const capital = getCapitalCity(state, factionId);
      // 入首都城庫（不經君主持有）：ownerGeneralId null、cityId 指首都。
      const s = {
        ...state,
        treasures: {
          ...state.treasures,
          [picked.id]: { ...picked, ownerGeneralId: null, cityId: capital?.id ?? null },
        },
      };
      return {
        state: s,
        notes: [
          `獲寶物「${picked.name}」（入${capital ? `「${capital.name}」` : '首都'}城庫）`,
        ],
      };
    },
  },
  {
    id: 'SE-11',
    name: '祥瑞奇兆',
    narrative:
      '城中忽現五彩祥雲，百姓奔走相告，皆言此乃上天庇佑之兆。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      return city.loyalty >= 90;
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE11_AUSPICIOUS_CHANCE,
    apply: (state, factionId) => {
      let s = adjustPrestige(state, factionId, 10);
      s = adjustAllGeneralsLoyalty(s, factionId, 3);
      return { state: s, notes: ['聲望 +10、所有將領忠誠 +3'] };
    },
  },
  {
    id: 'SE-12',
    name: '王室大婚／慶典',
    narrative:
      '王室大婚，舉國歡慶。各城張燈結綵，百姓同沾喜氣。',
    targetKind: 'faction',
    evaluation: 'seasonal',
    choice: false,
    condition: (state, factionId) => {
      const counters = state.encounterCounters ?? {};
      const debutThisSeason =
        counters[royalDebutCounterKey(factionId)] === state.turn;
      const marriageLastSeason =
        counters[marriageCounterKey(factionId)] === state.turn - 1;
      if (!debutThisSeason && !marriageLastSeason) return false;
      const faction = state.factions[factionId];
      if (!faction || getFactionCities(state, factionId).length === 0) return false;
      return faction.gold >= SE12_CELEBRATION_COST;
    },
    apply: (state, factionId) => {
      const faction = state.factions[factionId];
      if (!faction || faction.gold < SE12_CELEBRATION_COST) {
        return { state, notes: ['國庫不足，慶典未舉行'] };
      }
      let s = adjustFactionResource(state, factionId, -SE12_CELEBRATION_COST, 0);
      for (const city of getFactionCities(s, factionId)) {
        s = patchCity(s, city.id, {
          loyalty: clamp(city.loyalty + 8, 0, 100),
        });
      }
      s = grantFactionCulturePoints(s, factionId, 25);
      return {
        state: s,
        notes: [
          `金 -${SE12_CELEBRATION_COST}、全城民忠 +8、勢力文化點 +25`,
        ],
      };
    },
  },
  {
    id: 'SE-13',
    name: '城市大火',
    narrative:
      '深夜城中忽起大火，火借風勢蔓延，木構房舍接連起火，百姓攜家帶口奔逃，救火水龍四處奔忙。',
    targetKind: 'city',
    evaluation: 'seasonal',
    choice: true,
    branches: [
      {
        id: 'A',
        label: '撥款救災（國庫 10%，至少 150）',
        effectText: (state, factionId) => {
          const cost = calcFireReliefCost(state, factionId);
          return [`金 -${cost}（救災與財損），設施保住`, '人口 -2%'];
        },
      },
      {
        id: 'B',
        label: '不撥款／放任火勢',
        effectText: () => ['不花錢，隨機拆除該城一座設施、人口 -8%'],
      },
    ],
    condition: (state, factionId, targetId) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city || city.factionId !== factionId) return false;
      return city.scale >= SE13_FIRE_MIN_SCALE;
    },
    chance: (_state, _factionId, _targetId, rng) => rng() < SE13_FIRE_CHANCE,
    apply: (state, factionId, targetId, branch, rng) => {
      const city = targetId ? state.cities[targetId] : undefined;
      if (!city) return { state, notes: ['都市不存在，奇遇未生效'] };
      if (branch === 'A') {
        const cost = calcFireReliefCost(state, factionId);
        const { state: s0, newPopulation } = adjustCityPopulationPct(
          state,
          city.id,
          SE13_FIRE_RELIEF_POP_LOSS,
          SE07_POPULATION_MIN
        );
        const s = adjustFactionResource(s0, factionId, -cost, 0);
        return {
          state: s,
          notes: [
            `金 -${cost}（救災與財損），設施保住`,
            `人口 -2%（${city.population}→${newPopulation}）`,
          ],
        };
      }
      // B：放任火勢——隨機拆除領土內一座設施（道路保留，沿用 SE-07 口徑）＋人口 −8%。
      const { state: s0, newPopulation } = adjustCityPopulationPct(
        state,
        city.id,
        SE13_FIRE_UNCHECKED_POP_LOSS,
        SE07_POPULATION_MIN
      );
      let s = s0;
      const notes = [`人口 -8%（${city.population}→${newPopulation}）`];
      const candidates = getTerritoryFacilityTiles(s, city);
      if (candidates.length > 0) {
        const picked = candidates[Math.floor(rng() * candidates.length)];
        const label = IMPROVEMENT_LABELS[picked.improvement];
        s = {
          ...s,
          tiles: {
            ...s.tiles,
            [hexKey(picked.col, picked.row)]: { ...picked, improvement: 'none' },
          },
        };
        notes.push(`${label}焚毀（已拆除，道路保留）`);
      } else {
        notes.push('領土內無設施可毀');
      }
      return { state: s, notes };
    },
  },
];

export function getSeasonalEncounter(encounterId: string): SeasonalEncounterDef | undefined {
  return SEASONAL_ENCOUNTERS.find((e) => e.id === encounterId);
}

/* ------------------------------------------------------------------ */
/* 分支可用性、評估與玩家選擇                                           */
/* ------------------------------------------------------------------ */

/**
 * 分支可用性：SE-03 B 須國庫 ≥80；SE-09 B 須擁有至少 1 支戰船。
 * 其餘分支恆可用（A 的金損扣到 0 為止）。
 */
export function getEncounterBranchAvailability(
  state: GameState,
  factionId: string,
  encounter: SeasonalEncounterDef
): Record<EncounterBranchId, { available: boolean; reason?: string }> {
  const out: Record<EncounterBranchId, { available: boolean; reason?: string }> = {
    A: { available: true },
    B: { available: true },
  };
  for (const branch of encounter.branches ?? []) {
    if (branch.requiresGold !== undefined) {
      const gold = state.factions[factionId]?.gold ?? 0;
      if (gold < branch.requiresGold) {
        out[branch.id] = {
          available: false,
          reason: `國庫不足（需金 ${branch.requiresGold}，現有 ${gold}）`,
        };
      }
    }
    if (branch.requiresWarship) {
      if (getFactionWarships(state, factionId).length === 0) {
        out[branch.id] = {
          available: false,
          reason: '須擁有至少 1 支戰船（目前無戰船）',
        };
      }
    }
  }
  return out;
}

/** AI 選擇型奇遇的分支規則（補的）：SE-03 金 ≥500 選 B 否則選 A；SE-09 有戰船選 B 否則選 A；SE-13 金 ≥2000 選 A（撥款救災）否則選 B。 */
function chooseAiBranch(
  state: GameState,
  factionId: string,
  encounter: SeasonalEncounterDef
): EncounterBranchId {
  if (encounter.id === 'SE-03') {
    return (state.factions[factionId]?.gold ?? 0) >= SE03_AI_ESCORT_GOLD ? 'B' : 'A';
  }
  if (encounter.id === 'SE-09') {
    return getFactionWarships(state, factionId).length > 0 ? 'B' : 'A';
  }
  if (encounter.id === 'SE-13') {
    return (state.factions[factionId]?.gold ?? 0) >= SE13_AI_RELIEF_GOLD ? 'A' : 'B';
  }
  return 'A';
}

/** 套用單一奇遇分支並寫編年史（選擇型奇遇的玩家與 AI 共用同一入口）。 */
export function applyEncounterBranch(
  state: GameState,
  factionId: string,
  encounter: SeasonalEncounterDef,
  targetId: string | undefined,
  branch: EncounterBranchId,
  rng: () => number
): { state: GameState; notes: string[] } {
  const branchDef = encounter.branches?.find((b) => b.id === branch);
  const res = encounter.apply(state, factionId, targetId, branch, rng);
  const factionName = state.factions[factionId]?.name ?? factionId;
  const targetName = targetDisplayName(state, targetId);
  const logged = appendLog(
    res.state,
    `${encounter.name}（${factionName}${targetName ? `・${targetName}` : ''}）：選擇「${branchDef?.label ?? branch}」——${res.notes.join('；')}`
  );
  return { state: logged, notes: res.notes };
}

interface FiredEncounter {
  encounterId: string;
  factionId: string;
  cityId?: string;
  caravanId?: string;
  notes: string[];
}

const CITY_ENCOUNTER_IDS = ['SE-01', 'SE-02', 'SE-05', 'SE-06', 'SE-07', 'SE-08', 'SE-09', 'SE-11', 'SE-13'];
const CARAVAN_ENCOUNTER_IDS = ['SE-03', 'SE-04'];

/**
 * 季末奇遇評估（endTurn 在歷史事件評估之後、季節推進前呼叫，以當前年份／
 * 季節判定）：每座都市每季最多觸發 1 類、每勢力每季最多觸發 3 類。
 * 順序：先勢力級 SE-12，再逐城（SE 編號順），最後逐商隊（SE-03、SE-04；
 * SE-04 計入出發城的每城額度）。玩家所屬勢力的選擇型奇遇寫入
 * pendingEncounter 等候玩家選擇（同季只排一則，其餘當場按 AI 規則選分支
 * 套用）；AI 勢力當場按既定規則選分支並套用。非選擇型奇遇直接套用，
 * 季末合併為一條奇遇摘要（沿用在野流動摘要模式）。
 *
 * 回傳 whiteDisasterFactions：本季觸發 SE-02 的勢力——其野外部隊 AP -1
 * 須於 endTurn 步驟 5（AP 回滿）之後扣除，否則會被回滿覆蓋。
 */
export function evaluateSeasonalEncounters(
  state: GameState,
  seedOverride?: number
): { state: GameState; whiteDisasterFactions: string[] } {
  let s = state;
  const fired: FiredEncounter[] = [];
  const whiteDisasterFactions: string[] = [];
  const usedCities = new Set<string>();
  const usedCaravans = new Set<string>();
  const disasterCities = new Set<string>();
  const factionCounts = new Map<string, number>();
  let pendingQueued = false;
  const pendingAlready = s.pendingEncounter != null;

  const countFor = (fid: string): number => factionCounts.get(fid) ?? 0;
  const bump = (fid: string): void => {
    factionCounts.set(fid, countFor(fid) + 1);
  };
  const ctx: EncounterConditionCtx = { disasterCities };

  for (const faction of Object.values(s.factions)) {
    const cities = getFactionCities(s, faction.id);
    if (cities.length === 0) continue;

    // (a) 勢力級 SE-12 王室大婚／慶典（先評估，計入每勢力 3 類額度）。
    const se12 = getSeasonalEncounter('SE-12')!;
    if (countFor(faction.id) < ENCOUNTER_PER_FACTION_PER_SEASON && se12.condition(s, faction.id)) {
      const rng = rngFor(s, faction.id, 'SE-12', undefined, seedOverride);
      const res = se12.apply(s, faction.id, undefined, null, rng);
      s = res.state;
      bump(faction.id);
      fired.push({ encounterId: 'SE-12', factionId: faction.id, notes: res.notes });
    }

    // (b) 逐城：每城取第一個符合者（SE 編號順）。
    const cityEncounters = CITY_ENCOUNTER_IDS.map(
      (id) => getSeasonalEncounter(id)!
    );
    for (const city of cities) {
      if (countFor(faction.id) >= ENCOUNTER_PER_FACTION_PER_SEASON) break;
      if (usedCities.has(city.id)) continue;
      for (const enc of cityEncounters) {
        if (usedCities.has(city.id)) break;
        if (countFor(faction.id) >= ENCOUNTER_PER_FACTION_PER_SEASON) break;
        if (!enc.condition(s, faction.id, city.id, ctx)) continue;
        const rng = rngFor(s, faction.id, enc.id, city.id, seedOverride);
        if (enc.chance && !enc.chance(s, faction.id, city.id, rng)) continue;
        if (enc.choice) {
          if (faction.id === s.playerFactionId && !pendingAlready && !pendingQueued) {
            s = {
              ...s,
              pendingEncounter: { encounterId: enc.id, factionId: faction.id, cityId: city.id },
            };
            s = appendLog(
              s,
              `「${faction.name}」發生「${enc.name}」（${city.name}），等候君主決斷。`
            );
            pendingQueued = true;
            usedCities.add(city.id);
            bump(faction.id);
          } else {
            const branch = chooseAiBranch(s, faction.id, enc);
            const res = applyEncounterBranch(s, faction.id, enc, city.id, branch, rng);
            s = res.state;
            usedCities.add(city.id);
            bump(faction.id);
          }
        } else {
          const res = enc.apply(s, faction.id, city.id, null, rng);
          s = res.state;
          usedCities.add(city.id);
          bump(faction.id);
          fired.push({
            encounterId: enc.id,
            factionId: faction.id,
            cityId: city.id,
            notes: res.notes,
          });
          if (enc.id === 'SE-02') {
            disasterCities.add(city.id);
            whiteDisasterFactions.push(faction.id);
          }
          if (enc.id === 'SE-08') disasterCities.add(city.id);
        }
      }
    }

    // (c) 逐商隊：每支商隊取第一個符合者（SE-03、SE-04）。
    const caravanEncounters = CARAVAN_ENCOUNTER_IDS.map(
      (id) => getSeasonalEncounter(id)!
    );
    for (const caravan of Object.values(s.caravans).filter(
      (c) => c.factionId === faction.id
    )) {
      if (countFor(faction.id) >= ENCOUNTER_PER_FACTION_PER_SEASON) break;
      if (usedCaravans.has(caravan.id)) continue;
      for (const enc of caravanEncounters) {
        if (usedCaravans.has(caravan.id)) break;
        if (countFor(faction.id) >= ENCOUNTER_PER_FACTION_PER_SEASON) break;
        // SE-04 效果落在出發城，計入該城的每城 1 類額度。
        if (enc.id === 'SE-04' && usedCities.has(caravan.homeCityId)) continue;
        if (!enc.condition(s, faction.id, caravan.id, ctx)) continue;
        const rng = rngFor(s, faction.id, enc.id, caravan.id, seedOverride);
        if (enc.chance && !enc.chance(s, faction.id, caravan.id, rng)) continue;
        if (enc.choice) {
          if (faction.id === s.playerFactionId && !pendingAlready && !pendingQueued) {
            s = {
              ...s,
              pendingEncounter: {
                encounterId: enc.id,
                factionId: faction.id,
                caravanId: caravan.id,
              },
            };
            s = appendLog(
              s,
              `「${faction.name}」發生「${enc.name}」（${caravan.name}），等候君主決斷。`
            );
            pendingQueued = true;
            usedCaravans.add(caravan.id);
            bump(faction.id);
          } else {
            const branch = chooseAiBranch(s, faction.id, enc);
            const res = applyEncounterBranch(s, faction.id, enc, caravan.id, branch, rng);
            s = res.state;
            usedCaravans.add(caravan.id);
            bump(faction.id);
          }
        } else {
          const res = enc.apply(s, faction.id, caravan.id, null, rng);
          s = res.state;
          usedCaravans.add(caravan.id);
          bump(faction.id);
          if (enc.id === 'SE-04') usedCities.add(caravan.homeCityId);
          fired.push({
            encounterId: enc.id,
            factionId: faction.id,
            caravanId: caravan.id,
            notes: res.notes,
          });
        }
      }
    }
  }

  // 季末合併一條奇遇摘要（沿用在野流動摘要模式）：只收非選擇型奇遇；
  // 選擇型奇遇另有逐條紀錄（AI 當場選分支／玩家決斷後）。
  if (fired.length > 0) {
    const sorted = [...fired].sort((a, b) => {
      const aPlayer = a.factionId === s.playerFactionId ? 0 : 1;
      const bPlayer = b.factionId === s.playerFactionId ? 0 : 1;
      return aPlayer - bPlayer;
    });
    const shown = sorted.slice(0, 6);
    const parts = shown.map((f) => {
      const name = getSeasonalEncounter(f.encounterId)?.name ?? f.encounterId;
      const target = targetDisplayName(s, f.cityId ?? f.caravanId);
      return target
        ? `${name}（${target}，${f.notes.join('、')}）`
        : `${name}（${f.notes.join('、')}）`;
    });
    const summary =
      fired.length > shown.length
        ? `季節奇遇：${parts.join('、')}等共 ${fired.length} 則。`
        : `季節奇遇：${parts.join('、')}。`;
    s = appendLog(s, summary);
  }

  return { state: s, whiteDisasterFactions };
}

/**
 * 玩家選擇分支（App 的奇遇視窗呼叫）：須與 pendingEncounter 相符且分支
 * 可用；套用效果後清除 pendingEncounter。目標已不存在時（損毀存檔等），
 * 奇遇直接失效並清除待決，不卡住視窗。
 */
export function applyEncounterChoice(
  state: GameState,
  encounterId: string,
  factionId: string,
  branch: EncounterBranchId,
  seedOverride?: number
): { state: GameState; ok: boolean; error?: string; notes?: string[] } {
  const encounter = getSeasonalEncounter(encounterId);
  if (!encounter || !encounter.choice) {
    return { state, ok: false, error: '找不到該奇遇。' };
  }
  if (
    state.pendingEncounter?.encounterId !== encounterId ||
    state.pendingEncounter?.factionId !== factionId
  ) {
    return { state, ok: false, error: '該奇遇目前不在待決狀態。' };
  }
  const targetId =
    state.pendingEncounter.cityId ?? state.pendingEncounter.caravanId;
  const targetExists =
    !targetId ||
    Boolean(state.cities[targetId] ?? state.caravans[targetId]);
  if (!targetExists) {
    const cleared = appendLog(
      { ...state, pendingEncounter: null },
      `${encounter.name}：目標已不存在，奇遇未生效。`
    );
    return {
      state: cleared,
      ok: true,
      notes: ['目標已不存在，奇遇未生效'],
    };
  }
  const avail = getEncounterBranchAvailability(state, factionId, encounter);
  if (!avail[branch].available) {
    return {
      state,
      ok: false,
      error: avail[branch].reason ?? '該選項不可用。',
    };
  }
  const rng = rngFor(state, factionId, encounterId, targetId, seedOverride);
  const res = applyEncounterBranch(state, factionId, encounter, targetId, branch, rng);
  return {
    state: { ...res.state, pendingEncounter: null },
    ok: true,
    notes: res.notes,
  };
}

/* ------------------------------------------------------------------ */
/* SE-02 野外 AP 扣減（endTurn 步驟 5a）                                 */
/* ------------------------------------------------------------------ */

/** 部隊是否位於自家都市格上（在該格者不扣 AP）。 */
function isOnOwnCityTile(state: GameState, unit: Unit): boolean {
  return Object.values(state.cities).some(
    (c) => c.factionId === unit.factionId && c.col === unit.col && c.row === unit.row
  );
}

/**
 * 草原白災野外 AP -1（立即扣，扣到 0 為止）：本季觸發 SE-02 的勢力，
 * 其非自家都市格上的部隊 AP 各 -1。須於 endTurn 步驟 5（AP 回滿）之後
 * 呼叫，否則會被回滿覆蓋。
 */
export function applyWhiteDisasterApPenalty(
  state: GameState,
  factionIds: string[]
): GameState {
  if (factionIds.length === 0) return state;
  const targets = new Set(factionIds);
  let changed = false;
  const units = { ...state.units };
  for (const unit of Object.values(state.units)) {
    if (!targets.has(unit.factionId)) continue;
    if (unit.ap <= 0) continue;
    if (isOnOwnCityTile(state, unit)) continue;
    units[unit.id] = { ...unit, ap: unit.ap - 1 };
    changed = true;
  }
  return changed ? { ...state, units } : state;
}

/* ------------------------------------------------------------------ */
/* SE-10 古墓寶物出土（建設完成觸發，buildImprovement 呼叫）              */
/* ------------------------------------------------------------------ */

/**
 * 工作隊完成一處建設時擲骰（8%）：命中時隨機授予一件尚無主的 B～S 級寶物
 * （入首都城庫）；全數寶物皆有主時改獲金 +300。命中與否、抽中哪件皆走
 * 種子 RNG；拆除街道不算建設完成，不呼叫本函式。
 */
export function maybeTriggerTombTreasure(
  state: GameState,
  factionId: string,
  unit: Pick<Unit, 'id' | 'col' | 'row'>,
  seedOverride?: number
): { state: GameState; triggered: boolean; note?: string } {
  const def = getSeasonalEncounter('SE-10')!;
  const rng = seededRandom(deriveTombSeed(state, factionId, unit, seedOverride));
  if (def.chance && !def.chance(state, factionId, undefined, rng)) {
    return { state, triggered: false };
  }
  const res = def.apply(state, factionId, undefined, null, rng);
  const factionName = state.factions[factionId]?.name ?? factionId;
  const logged = appendLog(
    res.state,
    `${def.name}（${factionName}）：${res.notes.join('；')}`
  );
  return { state: logged, triggered: true, note: res.notes.join('；') };
}

// 供型別檢查的內部輔助（HexTile 的精簡視圖，僅取本檔用到的欄位）。
type HexTileLike = Pick<
  import('../types/game').HexTile,
  'col' | 'row' | 'terrain' | 'hasRoad' | 'improvement' | 'ownerFactionId' | 'cityId'
>;
