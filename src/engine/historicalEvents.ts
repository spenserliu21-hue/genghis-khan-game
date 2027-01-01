/**
 * Phase 3C-3 — 歷史大事件 22 條（引擎＋資料表）。
 *
 * 純函式、不可變狀態：每個效果函式都回傳一份新的 GameState。
 * 效果文字取自 docs/PHASE3_4_SPEC.md §1.2 原文；效果文字對映到遊戲
 * 欄位的方式是本批補的（見 SPEC §1.2 備註與 §1.2.1 對映通則），
 * 以下程式碼的對映邏輯與 SPEC 備註一一對應。
 *
 * 觸發流程：`endTurn` 在季末結算後、季節推進前呼叫
 * `evaluateHistoricalEvents`（以當前年份／季節判定）；每勢力每季
 * 最多觸發 1 條；玩家所屬勢力的事件寫入 `GameState.pendingEvent`
 * （沿用 pendingBattle 模式，App 用 effect 消費、彈選擇視窗，玩家
 * 選分支後才由 `applyEventChoice` 套用效果）；AI 勢力當場以種子
 * RNG 選分支（50/50）並套用，寫編年史。已觸發者記入
 * `triggeredEvents`，不重複觸發。
 *
 * 循環引用說明：本檔呼叫 gameEngine 的 recruitUnit／getRelation／
 * applyAttackDeclaration／captureCity 等函式，而 gameEngine 的
 * endTurn 呼叫本檔的 evaluateHistoricalEvents——兩邊皆只在函式
 * 內部使用對方的繫結（模組頂層不呼叫），ESM 循環引用安全。
 */
import { getConsortDatabaseEntry } from '../data/consortDatabase';
import { TERRAINS, UNIT_COSTS } from '../data/cultures';
import type {
  City,
  Consort,
  FactionModifier,
  FactionModifierKind,
  FactionRelation,
  GameState,
  General,
  LogEntry,
  Season,
  Treasure,
  Unit,
  UnitType,
} from '../types/game';
import { clampGeneralLoyalty, DEMOTED_LOYALTY, isLoyaltyExempt } from '../types/game';
import { hexDistance, hexKey, getNeighbors } from '../utils/hex';
import { TURNS_PER_SEASON } from '../utils/calendar';
import { getDomainLevel, grantFactionCulturePoints } from './cultureTree';
import {
  applyAttackDeclaration,
  captureCity,
  findIdleGeneralsAtCity,
  getRecruitStrength,
  getRelation,
  isGeneralBusy,
  recruitUnit,
} from './gameEngine';
import { canClaimConsortForRuler } from './consortAcquisition';
import { getUsedConsortDatabaseIds } from './royalFamily';

/**
 * 透過歷史事件將指定資料庫 ID 的后妃納入勢力後宮（source: 'event'）。
 * 若已登場、君主不在位或受血緣／婚姻倫常限制，則不重複加入並回傳說明。
 */
export function enrollEventConsort(
  state: GameState,
  factionId: string,
  consortDbId: string,
  opts?: { title?: string; affection?: number }
): { state: GameState; enrolled: boolean; note: string } {
  const entry = getConsortDatabaseEntry(consortDbId);
  if (!entry) {
    return { state, enrolled: false, note: `找不到后妃資料庫條目 ${consortDbId}` };
  }
  const faction = state.factions[factionId];
  const ruler = getRulerGeneral(state, factionId);
  if (!faction || !ruler) {
    return { state, enrolled: false, note: '君主不在位，無法納妃' };
  }
  if (getUsedConsortDatabaseIds(state).has(consortDbId)) {
    return { state, enrolled: false, note: `「${entry.name}」已登場，未重複納入` };
  }
  const consort: Consort = {
    id: entry.id,
    name: entry.name,
    title: opts?.title ?? entry.title,
    culture: entry.culture,
    wedYear: state.year,
    childrenCount: 0,
    source: 'event',
    spouseGeneralId: ruler.id,
    originFactionId: null,
    affection: opts?.affection ?? 65,
    tendency: entry.tendency,
    portraitUrl: entry.portraitUrl,
  };
  const check = canClaimConsortForRuler(state, factionId, consort);
  if (!check.allowed) {
    return {
      state,
      enrolled: false,
      note: check.reason ?? `無法納入「${entry.name}」`,
    };
  }
  const nextState = patchFaction(state, factionId, {
    harem: [...(faction.harem ?? []), consort],
  });
  return {
    state: nextState,
    enrolled: true,
    note: `史實名妃「${consort.name}」（${consort.id}，好感 ${consort.affection}%）納入後宮`,
  };
}

/* ------------------------------------------------------------------ */
/* 常數（補的數字，見 SPEC §1.2 備註）                                  */
/* ------------------------------------------------------------------ */

/** EV-18 黑死病：條件達成後每季觸發機率 10%（SPEC 原文只寫「低機率」）。 */
export const BLACK_DEATH_CHANCE = 0.1;
/** EV-12 襄陽圍困：須連續圍困 ≥ 3 季才可觸發。 */
export const XIANGYANG_SIEGE_SEASONS_REQUIRED = 3;
/** EV-14 艦隊逼近日本列島：戰船距鎌倉／京都 ≤ 8 格視為逼近。 */
export const JAPAN_APPROACH_DISTANCE = 8;
/** EV-07 速不台／哲別進基輔周邊：帶隊部隊距基輔 ≤ 3 格。 */
export const KYIV_APPROACH_DISTANCE = 3;
/** EV-10 東方軍團抵達基輔以西：蒙古戰鬥部隊在基輔以西 ≤ 15 格內。 */
export const WEST_OF_KYIV_DISTANCE = 15;
/** 預設聲望（開局／舊存檔遷移皆為 50）。 */
export const DEFAULT_PRESTIGE = 50;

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

/** FNV-1a 字串雜湊（供事件種子衍生）。 */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 事件擲骰種子：由回合數＋勢力＋事件 id 衍生，同一局同一時間線結果
 * 可重現；測試可傳 seedOverride 覆寫。
 */
export function deriveEventSeed(
  state: GameState,
  factionId: string,
  eventId: string,
  seedOverride?: number
): number {
  if (seedOverride !== undefined) return seedOverride;
  return hashString(`${state.turn}|${factionId}|${eventId}`);
}

function rngFor(
  state: GameState,
  factionId: string,
  eventId: string,
  seedOverride?: number
): () => number {
  return seededRandom(deriveEventSeed(state, factionId, eventId, seedOverride));
}

/* ------------------------------------------------------------------ */
/* 查詢 helper                                                           */
/* ------------------------------------------------------------------ */

export function getFactionCities(state: GameState, factionId: string): City[] {
  return Object.values(state.cities).filter((c) => c.factionId === factionId);
}

export function getFactionActiveGenerals(state: GameState, factionId: string): General[] {
  return Object.values(state.generals).filter(
    (g) => g.factionId === factionId && g.status === 'active'
  );
}

export function getRulerGeneral(state: GameState, factionId: string): General | undefined {
  return Object.values(state.generals).find(
    (g) => g.factionId === factionId && g.isRuler && g.status === 'active'
  );
}

/** 勢力「首都」：該勢力第一座都市（CITY_SEEDS 順序，即都城在前）。 */
export function getCapitalCity(state: GameState, factionId: string): City | undefined {
  return getFactionCities(state, factionId)[0];
}

/** 該勢力統率最高的現役武將（EV-03 A 執行武將口徑）。 */
export function getMaxLeadershipGeneral(
  state: GameState,
  factionId: string
): General | undefined {
  const generals = getFactionActiveGenerals(state, factionId);
  if (generals.length === 0) return undefined;
  return generals.reduce((best, g) => (g.leadership > best.leadership ? g : best));
}

export function getGeneralByName(state: GameState, name: string): General | undefined {
  return Object.values(state.generals).find((g) => g.name === name);
}

/**
 * v10：歷史事件使武將離隊（「索索叛亂」等事件用；事件本體為第二階段）。
 * 寫法借用 gameEngine.ts 城市陷落／搜尋段：status → 'wandering'、
 * factionId → null、role → 'wandering'；君主／一門離隊時忠誠按
 * DEMOTED_LOYALTY（70）處理、其餘保留原忠誠；所帶部隊解除帶隊
 * （unit.generalId 可為空，工作隊帶隊武將沒了時依既有規則就地解散）；
 * 寶物留在武將身上（與陷落歸入城庫不同：叛將帶著裝備出走）。
 * 離隊者為其勢力君主時一併卸下君主身分（isRuler → false）。
 * 回傳 ok=false 時 state 不變。
 */
export function makeGeneralLeaveFaction(
  state: GameState,
  generalId: string
): { state: GameState; ok: boolean; note: string } {
  const gen = state.generals[generalId];
  if (!gen) return { state, ok: false, note: '找不到該武將。' };
  if (gen.status !== 'active' || !gen.factionId) {
    return { state, ok: false, note: `「${gen.name}」並非現役武將，無法離隊。` };
  }
  const oldFactionName = state.factions[gen.factionId]?.name ?? gen.factionId;
  const newGenerals = {
    ...state.generals,
    [gen.id]: {
      ...gen,
      status: 'wandering' as const,
      factionId: null,
      role: 'wandering' as const,
      isRuler: false,
      loyalty: isLoyaltyExempt(gen) ? DEMOTED_LOYALTY : gen.loyalty,
    },
  };
  let newUnits = state.units;
  let detached = false;
  for (const unit of Object.values(state.units)) {
    if (unit.generalId === gen.id) {
      newUnits = { ...newUnits, [unit.id]: { ...unit, generalId: undefined } };
      detached = true;
    }
  }
  const note = `「${gen.name}」脫離「${oldFactionName}」，成為在野武將${detached ? '（所帶部隊解除帶隊）' : ''}。`;
  return { state: { ...state, generals: newGenerals, units: newUnits }, ok: true, note };
}

/** 戰鬥部隊（工作隊不參戰，與 tacticalBattleSession.isCombatUnit 同口徑）。 */
export function isCombatUnit(unit: Unit): boolean {
  return unit.type !== 'worker';
}

/**
 * 圍困／兵臨城下／抵達的統一口徑（補的定義，見 SPEC §1.2.1）：
 * 該勢力任一戰鬥部隊位於目標都市鄰接格或該都市格上。
 */
export function isBesieging(state: GameState, factionId: string, cityId: string): boolean {
  const city = state.cities[cityId];
  if (!city || city.factionId === factionId) return false;
  return Object.values(state.units).some(
    (u) =>
      u.factionId === factionId && isCombatUnit(u) && hexDistance(u, city) <= 1
  );
}

/** 圍困某城的勢力（按勢力列舉順序取第一個；無人圍困時為 null）。 */
export function besiegerOf(state: GameState, cityId: string): string | null {
  for (const faction of Object.values(state.factions)) {
    if (isBesieging(state, faction.id, cityId)) return faction.id;
  }
  return null;
}

export function isAtWar(state: GameState, a: string, b: string): boolean {
  return getRelation(state, a, b).status === 'war';
}

/** 跨文化商隊數（商隊往返兩端都市文化圈不同者；EV-18 口徑）。 */
export function countCrossCultureCaravans(state: GameState): number {
  let count = 0;
  for (const caravan of Object.values(state.caravans)) {
    const home = state.cities[caravan.homeCityId];
    const target = state.cities[caravan.targetCityId];
    if (home && target && home.culture !== target.culture) count++;
  }
  return count;
}

export function countFactionCrossCultureCaravans(
  state: GameState,
  factionId: string
): number {
  let count = 0;
  for (const caravan of Object.values(state.caravans)) {
    if (caravan.factionId !== factionId) continue;
    const home = state.cities[caravan.homeCityId];
    const target = state.cities[caravan.targetCityId];
    if (home && target && home.culture !== target.culture) count++;
  }
  return count;
}

function createEventLog(year: number, season: Season, text: string): LogEntry {
  return {
    id: `event_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    year,
    season,
    text,
    type: 'milestone',
  };
}

function appendLog(state: GameState, text: string): GameState {
  return {
    ...state,
    logs: [createEventLog(state.year, state.season, text), ...state.logs].slice(0, 75),
  };
}

/* ------------------------------------------------------------------ */
/* 聲望與計時修正                                                         */
/* ------------------------------------------------------------------ */

/** 聲望（缺欄位時視為預設 50，舊存檔相容）。 */
export function getFactionPrestige(state: GameState, factionId: string): number {
  return state.factions[factionId]?.prestige ?? DEFAULT_PRESTIGE;
}

/** 某勢力某類修正的生效中總和（到期者不計；永久修正恆生效）。 */
export function getActiveFactionModifierValue(
  state: GameState,
  factionId: string,
  kind: FactionModifierKind
): number {
  const faction = state.factions[factionId];
  if (!faction?.modifiers) return 0;
  let sum = 0;
  for (const m of faction.modifiers) {
    if (m.kind !== kind) continue;
    if (m.untilTurn !== null && state.turn >= m.untilTurn) continue;
    sum += m.value;
  }
  return sum;
}

/** 清除已到期的計時修正與民忠減半標記（endTurn 季末呼叫）。 */
export function pruneExpiredFactionModifiers(state: GameState): GameState {
  let changed = false;
  const factions = { ...state.factions };
  for (const faction of Object.values(factions)) {
    const kept = (faction.modifiers ?? []).filter(
      (m) => m.untilTurn === null || state.turn < m.untilTurn
    );
    const halvedExpired =
      faction.loyaltyRecoveryHalvedUntilTurn !== undefined &&
      state.turn >= faction.loyaltyRecoveryHalvedUntilTurn;
    if (kept.length !== (faction.modifiers ?? []).length || halvedExpired) {
      changed = true;
      factions[faction.id] = {
        ...faction,
        modifiers: kept,
        ...(halvedExpired
          ? { loyaltyRecoveryHalvedUntilTurn: undefined }
          : {}),
      };
    }
  }
  return changed ? { ...state, factions } : state;
}

/* ------------------------------------------------------------------ */
/* 效果套用小 helper（皆回傳新 state）                                    */
/* ------------------------------------------------------------------ */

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

function patchCity(
  state: GameState,
  cityId: string,
  patch: Partial<City>
): GameState {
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

function patchUnit(
  state: GameState,
  unitId: string,
  patch: Partial<Unit>
): GameState {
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

function adjustPrestige(state: GameState, factionId: string, delta: number): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return patchFaction(state, factionId, {
    prestige: clamp((faction.prestige ?? DEFAULT_PRESTIGE) + delta, 0, 100),
  });
}

function addModifier(
  state: GameState,
  factionId: string,
  modifier: FactionModifier
): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return patchFaction(state, factionId, {
    modifiers: [...(faction.modifiers ?? []), modifier],
  });
}

/** 勢力文化點獎勵 helper（取代舊 8 軸增減）。 */
function grantEventCp(state: GameState, factionId: string, amount: number): GameState {
  return grantFactionCulturePoints(state, factionId, amount);
}

/** 民忠增減（0–100 夾限）。 */
function adjustCityLoyalty(state: GameState, cityId: string, delta: number): GameState {
  const city = state.cities[cityId];
  if (!city) return state;
  return patchCity(state, cityId, { loyalty: clamp(city.loyalty + delta, 0, 100) });
}

function adjustAllCitiesLoyalty(
  state: GameState,
  factionId: string,
  delta: number
): GameState {
  let s = state;
  for (const city of getFactionCities(s, factionId)) {
    s = adjustCityLoyalty(s, city.id, delta);
  }
  return s;
}

/** 該勢力全部現役武將忠誠增減（0–100 夾限；君主／一門固定 100）。 */
function adjustAllGeneralsLoyalty(
  state: GameState,
  factionId: string,
  delta: number
): GameState {
  let s = state;
  for (const general of getFactionActiveGenerals(s, factionId)) {
    s = patchGeneral(s, general.id, { loyalty: clampGeneralLoyalty(general, general.loyalty + delta) });
  }
  return s;
}

function adjustCityDefense(state: GameState, cityId: string, delta: number): GameState {
  const city = state.cities[cityId];
  if (!city) return state;
  return patchCity(state, cityId, { defense: clamp(city.defense + delta, 0, 100) });
}

function adjustCityScale(state: GameState, cityId: string, delta: number): GameState {
  const city = state.cities[cityId];
  if (!city) return state;
  return patchCity(state, cityId, { scale: clamp(city.scale + delta, 1, 5) });
}

/** 人口百分比增減（下限 1000）。 */
function adjustCityPopulationPct(
  state: GameState,
  cityId: string,
  pct: number
): GameState {
  const city = state.cities[cityId];
  if (!city) return state;
  return patchCity(state, cityId, {
    population: Math.max(1000, Math.round(city.population * (1 + pct))),
  });
}

function adjustAllCitiesPopulationPct(
  state: GameState,
  factionId: string,
  pct: number
): GameState {
  let s = state;
  for (const city of getFactionCities(s, factionId)) {
    s = adjustCityPopulationPct(s, city.id, pct);
  }
  return s;
}

/** 關係值增減（-100～100 夾限；不動 status）。 */
function adjustRelationValue(
  state: GameState,
  a: string,
  b: string,
  delta: number
): GameState {
  if (a === b) return state;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const prev = getRelation(state, a, b);
  const next: FactionRelation = {
    ...prev,
    value: clamp(prev.value + delta, -100, 100),
  };
  return { ...state, relations: { ...(state.relations ?? {}), [key]: next } };
}

/** 停戰：關係改 truce、truceUntilTurn = turn + N（沿用議和停戰口徑）。 */
function setTruce(
  state: GameState,
  a: string,
  b: string,
  turns: number,
  valueDelta = 0
): GameState {
  if (a === b) return state;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const prev = getRelation(state, a, b);
  const next: FactionRelation = {
    ...prev,
    status: 'truce',
    value: clamp(prev.value + valueDelta, -100, 100),
    truceUntilTurn: state.turn + turns,
    jointWarTarget: null,
  };
  return { ...state, relations: { ...(state.relations ?? {}), [key]: next } };
}

/** 同盟延長（補的口徑）：已同盟則關係 +20；未同盟則建立同盟（同盟本身無到期日）。 */
function extendAlliance(state: GameState, a: string, b: string): GameState {
  if (a === b) return state;
  const rel = getRelation(state, a, b);
  if (rel.status === 'allied') return adjustRelationValue(state, a, b, 20);
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const next: FactionRelation = {
    ...rel,
    status: 'allied',
    value: clamp(rel.value + 10, -100, 100),
  };
  return { ...state, relations: { ...(state.relations ?? {}), [key]: next } };
}

/** 毀盟（EV-09 B，SPEC 事件效果優先）：關係 -80、同盟解除回 neutral，
 * 不走宣戰背盟懲罰口徑（3C-1 已註明兩者並存）。 */
function breakAlliance(state: GameState, a: string, b: string): GameState {
  if (a === b) return state;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const prev = getRelation(state, a, b);
  const next: FactionRelation = {
    ...prev,
    status: 'neutral',
    value: clamp(prev.value - 80, -100, 100),
    truceUntilTurn: undefined,
    jointWarTarget: null,
  };
  return { ...state, relations: { ...(state.relations ?? {}), [key]: next } };
}

/** 交戰（事件用本地版：不走 applyAttackDeclaration 的守門，事件效果優先）。 */
function setWar(state: GameState, a: string, b: string, valueDelta: number): GameState {
  if (a === b) return state;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const prev = getRelation(state, a, b);
  const next: FactionRelation = {
    ...prev,
    status: 'war',
    value: clamp(prev.value + valueDelta, -100, 100),
    truceUntilTurn: undefined,
    jointWarTarget: null,
  };
  return { ...state, relations: { ...(state.relations ?? {}), [key]: next } };
}

/**
 * 寶物授予（補的口徑）：先查 TREASURES 是否有該物品——有則轉移所有權
 * 給事件勢力（君主持有；若君主已有寶物則入首都城庫，即 cityId 指向
 * 首都、ownerGeneralId 為 null）；無則新增一筆寶物紀錄（id 用 TR-29
 * 起順延，原 28 件不動）。
 * newTreasure 傳入時（事件追加寶物，如 TR-29 騎士聖徽）直接以該筆建檔。
 */
export function grantTreasureToFaction(
  state: GameState,
  factionId: string,
  treasureId: string,
  newTreasure?: Treasure
): { state: GameState; note: string } {
  const ruler = getRulerGeneral(state, factionId);
  const capital = getCapitalCity(state, factionId);
  const existing = state.treasures[treasureId] ?? newTreasure;
  if (!existing) return { state, note: `寶物「${treasureId}」不存在，未授予` };
  const treasure: Treasure = { ...existing, id: treasureId };
  let s = state;
  // 自前任持有者身上移除（與戰後繳獲同一規則）。
  if (treasure.ownerGeneralId && s.generals[treasure.ownerGeneralId]) {
    const prev = s.generals[treasure.ownerGeneralId];
    s = patchGeneral(s, prev.id, {
      treasureIds: (prev.treasureIds ?? []).filter((t) => t !== treasureId),
    });
  }
  const rulerHasTreasure =
    ruler && (ruler.treasureIds ?? []).length > 0;
  if (ruler && !rulerHasTreasure) {
    s = patchGeneral(s, ruler.id, {
      treasureIds: [...(ruler.treasureIds ?? []), treasureId],
    });
    treasure.ownerGeneralId = ruler.id;
    treasure.cityId = null;
    s = {
      ...s,
      treasures: { ...s.treasures, [treasureId]: treasure },
    };
    return { state: s, note: `獲寶物「${treasure.name}」（由君主${ruler.name}持有）` };
  }
  treasure.ownerGeneralId = null;
  treasure.cityId = capital?.id ?? null;
  s = {
    ...s,
    treasures: { ...s.treasures, [treasureId]: treasure },
  };
  return {
    state: s,
    note: `獲寶物「${treasure.name}」（入${capital ? `「${capital.name}」` : '首都'}城庫）`,
  };
}

/**
 * 免費部隊（補的口徑）：先用 recruitUnit 免費招募（招募後退回金／糧）；
 * recruitUnit 會因國庫不足或文化解鎖未達而拒絕——事件獎勵不應因此
 * 落空，拒絕時改以同等規則直接編組（同兵種、同帶隊武將、同扣 400
 * 人口，不扣金／糧、不受文化解鎖限制）。帶隊武將取該城一名閒置
 * 武將，無閒置武將時取君主，君主亦不可用時寫編年史並跳過，絕不
 * 產生無將部隊。
 */
export function recruitFreeUnit(
  state: GameState,
  factionId: string,
  cityId: string,
  unitType: UnitType
): { state: GameState; ok: boolean; note: string } {
  const city = state.cities[cityId];
  const spec = UNIT_COSTS[unitType];
  if (!city || city.factionId !== factionId || !spec) {
    return { state, ok: false, note: '部隊未能成軍（都市不屬此勢力）' };
  }
  // 帶隊武將：該城閒置武將優先（統率最高者），其次為駐紮該城的君主。
  const idle = findIdleGeneralsAtCity(state, cityId).filter(
    (g) => g.factionId === factionId
  );
  let leader = idle.sort((a, b) => b.leadership - a.leadership)[0];
  if (!leader) {
    const ruler = getRulerGeneral(state, factionId);
    if (
      ruler &&
      ruler.cityId === cityId &&
      !isGeneralBusy(state, ruler.id)
    ) {
      leader = ruler;
    }
  }
  if (!leader) {
    return {
      state: appendLog(
        state,
        `「${state.factions[factionId]?.name ?? factionId}」無人可帶隊，${spec.label}未能成軍。`
      ),
      ok: false,
      note: '無人可帶隊，部隊未能成軍',
    };
  }
  const beforeGold = state.factions[factionId]?.gold ?? 0;
  const beforeFood = state.factions[factionId]?.food ?? 0;
  const recruited = recruitUnit(state, cityId, unitType, leader.id);
  if (recruited.ok) {
    // 免費：退回招募扣的金／糧；事件贈兵不改動玩家的地圖選取。
    const after = recruited.state.factions[factionId];
    const refunded: GameState = {
      ...recruited.state,
      selectedHexKey: state.selectedHexKey,
      selectedUnitId: state.selectedUnitId,
      factions: {
        ...recruited.state.factions,
        ...(after
          ? {
              [factionId]: {
                ...after,
                gold: beforeGold,
                food: beforeFood,
              },
            }
          : {}),
      },
    };
    return {
      state: refunded,
      ok: true,
      note: `免費獲 1 支「${spec.label}」（帶隊：${leader.name}）`,
    };
  }
  // recruitUnit 拒絕（國庫不足／文化解鎖未達／人口不足等）：以同等規則
  // 直接編組，不扣金／糧、不受文化解鎖限制，仍扣 400 人口。
  if (city.population < 1400) {
    return { state, ok: false, note: `${spec.label}未能成軍（都市人口不足）` };
  }
  const occupiedKeys = new Set(
    Object.values(state.units).map((u) => hexKey(u.col, u.row))
  );
  let spawn = { col: city.col, row: city.row };
  if (occupiedKeys.has(hexKey(city.col, city.row))) {
    const emptyNeighbor = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).find(
      (n) => {
        const nk = hexKey(n.col, n.row);
        const nt = state.tiles[nk];
        return nt && TERRAINS[nt.terrain].passable && !occupiedKeys.has(nk);
      }
    );
    if (!emptyNeighbor) {
      return { state, ok: false, note: `${spec.label}未能成軍（都市周邊空地已滿）` };
    }
    spawn = emptyNeighbor;
  }
  const unitIdBase = `unit_event_${state.turn}_${city.id}_${unitType}`;
  const unitId = Object.prototype.hasOwnProperty.call(state.units, unitIdBase)
    ? `${unitIdBase}_${Object.keys(state.units).length}`
    : unitIdBase;
  const newUnit: Unit = {
    id: unitId,
    name: `${city.name}${spec.label}`,
    type: unitType,
    factionId,
    generalId: leader.id,
    homeCityId: city.id,
    col: spawn.col,
    row: spawn.row,
    ap: spec.maxAp,
    maxAp: spec.maxAp,
    strength: getRecruitStrength(state, unitType, leader.id),
  };
  const next: GameState = {
    ...state,
    cities: {
      ...state.cities,
      [city.id]: {
        ...city,
        population: Math.max(1000, city.population - 400),
      },
    },
    units: { ...state.units, [unitId]: newUnit },
  };
  return {
    state: next,
    ok: true,
    note: `免費獲 1 支「${spec.label}」（帶隊：${leader.name}）`,
  };
}

/** 該勢力全部戰鬥部隊 strength × 比率（取整，下限 1）。 */
function scaleAllCombatStrength(
  state: GameState,
  factionId: string,
  ratio: number
): GameState {
  let s = state;
  for (const unit of Object.values(s.units)) {
    if (unit.factionId !== factionId || !isCombatUnit(unit)) continue;
    s = patchUnit(s, unit.id, {
      strength: Math.max(1, Math.floor(unit.strength * ratio)),
    });
  }
  return s;
}

/** 該勢力全部戰船 strength × 比率（取整，下限 1）。 */
function scaleAllWarshipStrength(
  state: GameState,
  factionId: string,
  ratio: number
): GameState {
  let s = state;
  for (const unit of Object.values(s.units)) {
    if (unit.factionId !== factionId || unit.type !== 'warship') continue;
    s = patchUnit(s, unit.id, {
      strength: Math.max(1, Math.floor(unit.strength * ratio)),
    });
  }
  return s;
}

/** 雙方戰鬥部隊總兵力（EV-03 B 勝者判定用）。 */
function totalCombatStrength(state: GameState, factionId: string): number {
  return Object.values(state.units)
    .filter((u) => u.factionId === factionId && isCombatUnit(u))
    .reduce((sum, u) => sum + u.strength, 0);
}

/* ------------------------------------------------------------------ */
/* 事件定義（效果文字為 SPEC §1.2 原文；對映方式為本批補的，見備註）     */
/* ------------------------------------------------------------------ */

export type EventBranchId = 'A' | 'B';

export interface HistoricalEventBranch {
  id: EventBranchId;
  label: string;
  /** SPEC 原文效果，逐條列出（UI 直接顯示）。 */
  effectText: string[];
  /** 分支可用條件：執行武將（該勢力統率最高現役武將）統率須 ≥ 此值。 */
  requiresLeadership?: number;
}

export interface HistoricalEventDef {
  id: string;
  name: string;
  /** 敘述文字（本批撰寫，SPEC 原文無敘述）。 */
  narrative: string;
  branches: [HistoricalEventBranch, HistoricalEventBranch];
  /** 觸發條件（讀 state：年份、季節、持有都市、交戰狀態、商隊數等）。 */
  condition: (state: GameState, factionId: string) => boolean;
  /**
   * 額外機率判定（條件成立後才擲）：回傳 true 才觸發。
   * EV-18 黑死病用（每季 10%）；其餘事件無此項，條件成立即觸發。
   */
  chance?: (state: GameState, factionId: string, rng: () => number) => boolean;
  /** 分支效果（回傳新 state 與效果說明，供編年史記錄）。 */
  apply: (
    state: GameState,
    factionId: string,
    branch: EventBranchId,
    rng: () => number
  ) => { state: GameState; notes: string[] };
}

const inYears = (state: GameState, from: number, to: number): boolean =>
  state.year >= from && state.year <= to;

/** 歐洲軍隊口徑（EV-22，補的）：所屬勢力文化圈為西歐／東歐／北歐者。 */
const EUROPEAN_CULTURES = ['west_european', 'east_european', 'north_european'];

function europeanThreatFactionId(state: GameState, cityId: string): string | null {
  const city = state.cities[cityId];
  if (!city) return null;
  for (const unit of Object.values(state.units)) {
    if (!isCombatUnit(unit) || unit.factionId === city.factionId) continue;
    const faction = state.factions[unit.factionId];
    if (!faction || !EUROPEAN_CULTURES.includes(faction.culture)) continue;
    if (hexDistance(unit, city) <= 1) return unit.factionId;
  }
  return null;
}

export const HISTORICAL_EVENTS_PART1: HistoricalEventDef[] = [
  {
    id: 'EV-01',
    name: '斡難河大會',
    narrative:
      '1206 年春，斡難河畔旌旗林立，各部酋長齊聚，共推鐵木真為成吉思汗，蒙古諸部自此一統。',
    branches: [
      {
        id: 'A',
        label: '廣納各部英豪',
        effectText: ['蒙古全武將忠誠 +8', '金 +300'],
      },
      {
        id: 'B',
        label: '重整萬戶軍制',
        effectText: ['蒙古初始部隊 AP +1', '勢力文化點 +20'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'mongol' && state.year === 1206 && state.season === 'spring',
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        let s = adjustAllGeneralsLoyalty(state, factionId, 8);
        s = adjustFactionResource(s, factionId, 300, 0);
        return { state: s, notes: ['全武將忠誠 +8', '金 +300'] };
      }
      // B：初始部隊 AP +1——開局當下既有部隊 maxAp 與 ap 各 +1（補的口徑）；
      // 戰術文化 +4 折算為勢力文化點 +20。
      let s = state;
      for (const unit of Object.values(s.units)) {
        if (unit.factionId !== factionId) continue;
        s = patchUnit(s, unit.id, { maxAp: unit.maxAp + 1, ap: unit.ap + 1 });
      }
      s = grantEventCp(s, factionId, 20);
      return { state: s, notes: ['既有部隊 AP +1', '勢力文化點 +20'] };
    },
  },
  {
    id: 'EV-02',
    name: '頒布《大札撒》',
    narrative:
      '成吉思汗頒布《大札撒》，以成文法度統御草原：商旅受保護，軍律亦更嚴明。',
    branches: [
      {
        id: 'A',
        label: '嚴明法度重商',
        effectText: ['商隊利潤 +15%', '全城治安 +10', '勢力文化點 +25'],
      },
      {
        id: 'B',
        label: '強化遊牧軍律',
        effectText: ['騎兵戰力 +8%', '低稅以外民忠回復減半（8 季）'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'mongol' &&
      inYears(state, 1207, 1209) &&
      getFactionCities(state, factionId).length >= 2,
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 商隊利潤 +15%：永久 caravanProfit 修正；治安無獨立欄位，
        // 折算為全城民忠 +10（補的口徑）；商業 +5 折算為勢力文化點 +25。
        let s = addModifier(state, factionId, {
          kind: 'caravanProfit',
          value: 0.15,
          untilTurn: null,
          source: 'EV-02',
        });
        s = adjustAllCitiesLoyalty(s, factionId, 10);
        s = grantEventCp(s, factionId, 25);
        return { state: s, notes: ['商隊利潤 +15%（永久）', '全城民忠 +10', '勢力文化點 +25'] };
      }
      // B：騎兵戰力 +8% 折算為全軍攻擊 +8%（永久，補的口徑）；
      // 民忠回復減半 8 季：稅率非低稅時民忠正向回復減半。
      let s = addModifier(state, factionId, {
        kind: 'attack',
        value: 0.08,
        untilTurn: null,
        source: 'EV-02',
      });
      s = patchFaction(s, factionId, {
        loyaltyRecoveryHalvedUntilTurn: state.turn + 8 * TURNS_PER_SEASON,
      });
      return {
        state: s,
        notes: ['全軍攻擊 +8%（永久）', '低稅以外民忠回復減半（8 季）'],
      };
    },
  },
  {
    id: 'EV-03',
    name: '野狐嶺之戰',
    narrative:
      '1211 年，蒙古大軍壓境，金軍主力集結於野狐嶺。居庸關一線，是奇襲還是正面會戰？',
    branches: [
      {
        id: 'A',
        label: '奇襲居庸關（統率 ≥ 90）',
        effectText: ['蒙古士氣 +20', '金軍野戰防禦 -20%（4 季）'],
        requiresLeadership: 90,
      },
      {
        id: 'B',
        label: '正面會戰',
        effectText: ['雙方損耗戰，勝者獲金 200 與勢力文化點 +30'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'mongol' && state.year === 1211 && isAtWar(state, 'mongol', 'jin'),
    apply: (state, factionId, branch, rng) => {
      if (branch === 'A') {
        // 士氣 +20 折算為攻擊 +10%（2:1，4 季，與金軍防禦懲罰同期限，補的口徑）。
        let s = addModifier(state, factionId, {
          kind: 'attack',
          value: 0.1,
          untilTurn: state.turn + 4 * TURNS_PER_SEASON,
          source: 'EV-03',
        });
        s = addModifier(s, 'jin', {
          kind: 'defense',
          value: -0.2,
          untilTurn: state.turn + 4 * TURNS_PER_SEASON,
          source: 'EV-03',
        });
        return {
          state: s,
          notes: ['蒙古攻擊 +10%（4 季）', '金軍野戰防禦 -20%（4 季）'],
        };
      }
      // B：勝者以雙方戰鬥部隊總兵力判定（高者勝；平手以種子 RNG 決定，
      // 補的口徑）；勝者得金 200 與勢力文化點 +30，敗者無額外效果。
      const mongolStrength = totalCombatStrength(state, 'mongol');
      const jinStrength = totalCombatStrength(state, 'jin');
      const mongolWins =
        mongolStrength > jinStrength ||
        (mongolStrength === jinStrength && rng() < 0.5);
      const winnerId = mongolWins ? 'mongol' : 'jin';
      let s = adjustFactionResource(state, winnerId, 200, 0);
      s = grantEventCp(s, winnerId, 30);
      return {
        state: s,
        notes: [
          `正面會戰：${s.factions[winnerId]?.name ?? winnerId}獲勝（總兵力 ${mongolWins ? mongolStrength : jinStrength} 對 ${mongolWins ? jinStrength : mongolStrength}），得金 200、勢力文化點 +30`,
        ],
      };
    },
  },
  {
    id: 'EV-04',
    name: '金廷遷都汴京',
    narrative:
      '中都告急，金廷上下爭論不休：是南遷汴京、憑黃河固守，還是死守中都？',
    branches: [
      {
        id: 'A',
        label: '遷都南守黃河',
        effectText: ['金君主與寶物移至汴京', '汴京城防 +15', '糧 +500'],
      },
      {
        id: 'B',
        label: '死守中都',
        effectText: ['蒲鮮萬奴忠誠 -15', '中都駐軍士氣 +20'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'jin' || !inYears(state, 1214, 1216)) return false;
      const zhongdu = state.cities['zhongdu'];
      if (!zhongdu) return false;
      // 金失守中都，或非金戰鬥部隊兵臨中都城下。
      if (zhongdu.factionId !== 'jin') return true;
      return Object.values(state.units).some(
        (u) =>
          u.factionId !== 'jin' &&
          isCombatUnit(u) &&
          hexDistance(u, zhongdu) <= 1
      );
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 遷都：君主武將與其身上寶物移至汴京（改 cityId／寶物 cityId）；
        // 沒有首都欄位，不另設（補的口徑）。汴京若已非金所有，改遷至
        // 金國第一座都市，城防與糧食獎勵落於該城。
        const targetCity =
          state.cities['bianjing']?.factionId === factionId
            ? state.cities['bianjing']
            : getCapitalCity(state, factionId);
        if (!targetCity) return { state, notes: ['金國已無都市，遷都未能實行'] };
        let s = state;
        const ruler = getRulerGeneral(s, factionId);
        if (ruler) {
          s = patchGeneral(s, ruler.id, { cityId: targetCity.id });
          for (const tid of ruler.treasureIds ?? []) {
            const treasure = s.treasures[tid];
            if (treasure) {
              s = {
                ...s,
                treasures: {
                  ...s.treasures,
                  [tid]: { ...treasure, cityId: targetCity.id },
                },
              };
            }
          }
        }
        s = adjustCityDefense(s, targetCity.id, 15);
        s = adjustFactionResource(s, factionId, 0, 500);
        return {
          state: s,
          notes: [
            `君主遷至「${targetCity.name}」`,
            `「${targetCity.name}」城防 +15`,
            '糧 +500',
          ],
        };
      }
      // B：蒲鮮萬奴忠誠 -15；中都駐軍士氣 +20 折算為金軍攻擊 +10%（4 季，補的口徑）。
      let s = state;
      const wannu =
        s.generals['puxianwannu'] ?? getGeneralByName(s, '蒲鮮萬奴');
      if (wannu && wannu.factionId === factionId && wannu.status === 'active') {
        s = patchGeneral(s, wannu.id, {
          loyalty: clampGeneralLoyalty(wannu, wannu.loyalty - 15),
        });
      }
      s = addModifier(s, factionId, {
        kind: 'attack',
        value: 0.1,
        untilTurn: state.turn + 4 * TURNS_PER_SEASON,
        source: 'EV-04',
      });
      return {
        state: s,
        notes: ['蒲鮮萬奴忠誠 -15', '中都駐軍士氣高昂，金軍攻擊 +10%（4 季）'],
      };
    },
  },
  {
    id: 'EV-05',
    name: '訛答剌商隊事件',
    narrative:
      '蒙古商隊抵達花剌子模邊境重鎮訛答剌，竟遭守將扣押屠戮。成吉思汗聞訊震怒。',
    branches: [
      {
        id: 'A',
        label: '興師西征討罪',
        effectText: ['蒙古對花剌子模宣戰', '全軍攻擊 +10%（12 季）'],
      },
      {
        id: 'B',
        label: '要求賠償和解',
        effectText: ['花剌子模可選賠金 600 或拒絕（聲望 -15）'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'mongol' || !inYears(state, 1218, 1220)) return false;
      return Object.values(state.caravans).some((c) => {
        if (c.factionId !== 'mongol') return false;
        const target = state.cities[c.targetCityId];
        return target?.factionId === 'khwarazm';
      });
    },
    apply: (state, factionId, branch, rng) => {
      if (branch === 'A') {
        // 宣戰走既有 applyAttackDeclaration（中立自動宣戰 war、-30）；
        // 若守門擋下（同盟／停戰期），改以事件本地交戰結算（事件效果優先）。
        const declared = applyAttackDeclaration(state, factionId, 'khwarazm');
        let s = declared.declared
          ? declared.state
          : setWar(state, factionId, 'khwarazm', -30);
        s = addModifier(s, factionId, {
          kind: 'attack',
          value: 0.1,
          untilTurn: state.turn + 12 * TURNS_PER_SEASON,
          source: 'EV-05',
        });
        return {
          state: s,
          notes: ['蒙古對花剌子模宣戰', '全軍攻擊 +10%（12 季）'],
        };
      }
      // B：花剌子模的抉擇由種子 RNG 決定（50% 賠金／50% 拒絕，補的口徑）；
      // 國庫不足 600 時只能拒絕（聲望 -15）。
      const khwarazm = state.factions['khwarazm'];
      if (!khwarazm) return { state, notes: ['花剌子模已不存在，賠償無從談起'] };
      if (rng() < 0.5 && khwarazm.gold >= 600) {
        let s = adjustFactionResource(state, 'khwarazm', -600, 0);
        s = adjustFactionResource(s, factionId, 600, 0);
        return { state: s, notes: ['花剌子模賠金 600，蒙古得金 600'] };
      }
      const s = adjustPrestige(state, 'khwarazm', -15);
      return { state: s, notes: ['花剌子模拒絕賠償，聲望 -15'] };
    },
  },
  {
    id: 'EV-06',
    name: '丘處機西行論道',
    narrative:
      '丘處機應召西行，於大雪山論道三日，勸成吉思汗止殺愛民。全真之道，自此播於草原。',
    branches: [
      {
        id: 'A',
        label: '虛心問道止殺',
        effectText: ['全城民忠 +10', '勢力文化點 +40', '攻城屠戮懲罰降低'],
      },
      {
        id: 'B',
        label: '禮遇送返中原',
        effectText: ['獲得「全真養生秘卷」寶物', '金 +200'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'mongol' || !inYears(state, 1220, 1223)) return false;
      return getFactionCities(state, factionId).some(
        (c) => c.culture === 'north_chinese' || c.culture === 'south_chinese'
      );
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 攻城屠戮懲罰無此系統，折算為全城民忠再 +5（補的口徑），
        // 故民忠合計 +15；學術 +8 折算為勢力文化點 +40。
        let s = adjustAllCitiesLoyalty(state, factionId, 10);
        s = grantEventCp(s, factionId, 40);
        s = adjustAllCitiesLoyalty(s, factionId, 5);
        return {
          state: s,
          notes: ['全城民忠 +10', '勢力文化點 +40', '攻城屠戮懲罰降低（折算全城民忠 +5）'],
        };
      }
      const granted = grantTreasureToFaction(state, factionId, 'TR-16');
      let s = adjustFactionResource(granted.state, factionId, 200, 0);
      return { state: s, notes: [granted.note, '金 +200'] };
    },
  },
  {
    id: 'EV-07',
    name: '迦勒迦河遠征',
    narrative:
      '速不台與哲別率精騎遠征至迦勒迦河，羅斯諸侯聯軍列陣以待。誘敵深入，還是直搗基輔？',
    branches: [
      {
        id: 'A',
        label: '假退誘敵包抄',
        effectText: ['羅斯諸侯軍士氣 -25', '勢力文化點 +40'],
      },
      {
        id: 'B',
        label: '直接強攻基輔',
        effectText: ['攻城加快但自身兵力損耗 +15%'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'mongol' || !inYears(state, 1222, 1224)) return false;
      const kiev = state.cities['kiev'];
      if (!kiev) return false;
      return Object.values(state.units).some(
        (u) =>
          u.factionId === 'mongol' &&
          isCombatUnit(u) &&
          (u.generalId === 'subutai' || u.generalId === 'jebe') &&
          hexDistance(u, kiev) <= KYIV_APPROACH_DISTANCE
      );
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 羅斯諸侯軍士氣 -25 折算為東歐勢力攻擊 -12.5%（2:1，4 季，補的口徑）；
        // 蒙古戰術 +8 折算為勢力文化點 +40。
        let s = addModifier(state, 'east_europe', {
          kind: 'attack',
          value: -0.125,
          untilTurn: state.turn + 4 * TURNS_PER_SEASON,
          source: 'EV-07',
        });
        s = grantEventCp(s, factionId, 40);
        return { state: s, notes: ['羅斯諸侯軍攻擊 -12.5%（4 季）', '勢力文化點 +40'] };
      }
      // B：自身全部戰鬥部隊 strength ×0.85（取整，下限 1，補的口徑）；
      // 「攻城加快」無對應系統，僅以兵力損耗呈現。
      const s = scaleAllCombatStrength(state, factionId, 0.85);
      return { state: s, notes: ['蒙古全部戰鬥部隊兵力損耗 15%'] };
    },
  },
  {
    id: 'EV-08',
    name: '西夏末路',
    narrative:
      '蒙古大軍圍困興慶，西夏王室已無退路。招降保全生靈，還是強攻取城？',
    branches: [
      {
        id: 'A',
        label: '招降西夏王室',
        effectText: ['若同意則西夏全城併入且保存人口'],
      },
      {
        id: 'B',
        label: '強攻興慶城',
        effectText: ['攻陷獲金 +800', '玉石寶物', '城規模 -1'],
      },
    ],
    condition: (state, factionId) =>
      inYears(state, 1225, 1227) && besiegerOf(state, 'xingqing') === factionId,
    apply: (state, factionId, branch, rng) => {
      if (branch === 'A') {
        // 西夏是否同意由種子 RNG 決定（50%，補的口徑）；同意則西夏
        // 全部都市併入事件勢力（人口不變），西夏現役武將、部隊與商隊
        // 一併歸順（帶隊武將不變，故部隊不致無將解散）。
        if (rng() >= 0.5) {
          return { state, notes: ['西夏王室拒絕招降，興慶仍在圍困之中'] };
        }
        const xiaCities = getFactionCities(state, 'xia');
        if (xiaCities.length === 0) {
          return { state, notes: ['西夏已無都市可併入'] };
        }
        let s = state;
        for (const city of xiaCities) {
          s = patchCity(s, city.id, { factionId, governorGeneralId: city.governorGeneralId });
        }
        // 全圖所有西夏腹地色塊一併改屬事件勢力（與 captureCity 滅國清理一致）
        const nextTiles = { ...s.tiles };
        for (const [k, tile] of Object.entries(nextTiles)) {
          if (tile.ownerFactionId === 'xia') {
            nextTiles[k] = { ...tile, ownerFactionId: factionId };
          }
        }
        s = { ...s, tiles: nextTiles };
        // 西夏現役武將歸順；原君主降為一般武將，避免接收勢力出現雙君主
        for (const general of Object.values(s.generals)) {
          if (general.factionId === 'xia' && general.status === 'active') {
            s = patchGeneral(s, general.id, {
              factionId,
              isRuler: false,
              role: general.role === 'ruler' ? 'general' : general.role,
            });
          }
        }
        for (const unit of Object.values(s.units)) {
          if (unit.factionId === 'xia') {
            s = patchUnit(s, unit.id, { factionId });
          }
        }
        for (const caravan of Object.values(s.caravans)) {
          if (caravan.factionId === 'xia') {
            s = {
              ...s,
              caravans: {
                ...s.caravans,
                [caravan.id]: { ...caravan, factionId },
              },
            };
          }
        }
        // 清理西夏殘留輸送隊與鎖定交戰
        const nextSupplyConvoys = Object.fromEntries(
          Object.entries(s.supplyConvoys ?? {}).filter(([, cv]) => cv.factionId !== 'xia')
        );
        const nextLockedEngagements = Object.fromEntries(
          Object.entries(s.lockedEngagements ?? {}).filter(
            ([, eng]) => eng.attackerFactionId !== 'xia' && eng.defenderFactionId !== 'xia'
          )
        );
        // 繳獲半數國庫並歸零西夏、標記已滅亡（對齊 captureCity 分支 B）
        const nextFactions = { ...s.factions };
        const xiaFaction = nextFactions['xia'];
        const receiver = nextFactions[factionId];
        if (xiaFaction && receiver) {
          const lootGold = Math.round(xiaFaction.gold * 0.5);
          const lootFood = Math.round(xiaFaction.food * 0.5);
          nextFactions['xia'] = {
            ...xiaFaction,
            gold: 0,
            food: 0,
            rulerName: '（已滅亡）',
            advisorGeneralId: null,
            modifiers: [],
            princesses: [],
            peaceSeasons: 0,
          };
          nextFactions[factionId] = {
            ...receiver,
            gold: receiver.gold + lootGold,
            food: receiver.food + lootFood,
          };
        }
        // 清除所有與西夏相關的外交關係
        const nextRelations = { ...(s.relations ?? {}) };
        for (const key of Object.keys(nextRelations)) {
          const [a, b] = key.split('|');
          if (a === 'xia' || b === 'xia') {
            nextRelations[key] = { value: 0, status: 'neutral' };
          }
        }
        s = {
          ...s,
          factions: nextFactions,
          relations: nextRelations,
          supplyConvoys: nextSupplyConvoys,
          lockedEngagements: nextLockedEngagements,
        };
        return {
          state: s,
          notes: [
            `西夏同意歸順，${xiaCities.length} 座都市併入（人口保存），西夏將士一併歸順並繳獲半數國庫`,
          ],
        };
      }
      // B：攻陷興慶（走 captureCity：太守與駐軍下野在野），規模 -1，
      // 金 +800，玉石寶物為 TR-24 和田白玉佛雕（補的對映）。
      const cap = captureCity(state, 'xingqing', factionId);
      if (!cap.ok) return { state, notes: [`強攻興慶未能得手：${cap.error ?? ''}`] };
      let s = adjustCityScale(cap.state, 'xingqing', -1);
      s = adjustFactionResource(s, factionId, 800, 0);
      const granted = grantTreasureToFaction(s, factionId, 'TR-24');
      return {
        state: granted.state,
        notes: ['攻陷「興慶」，城規模 -1', '金 +800', granted.note],
      };
    },
  },
  {
    id: 'EV-09',
    name: '三峰山聯宋滅金',
    narrative:
      '蒙宋聯軍於三峰山大破金軍，金國覆滅只在旦夕。河南之地，是共分還是獨佔？',
    branches: [
      {
        id: 'A',
        label: '履行盟約共分河南',
        effectText: ['蒙宋同盟延長 12 季', '宋得金 +500'],
      },
      {
        id: 'B',
        label: '獨佔中原毀盟',
        effectText: ['蒙宋關係 -80', '蒙古獨佔中原都市'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'mongol' &&
      inYears(state, 1230, 1234) &&
      isAtWar(state, 'mongol', 'jin') &&
      isAtWar(state, 'song', 'jin'),
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 同盟延長：已同盟則關係 +20，未同盟則建立同盟（補的口徑）。
        let s = extendAlliance(state, factionId, 'song');
        s = adjustFactionResource(s, 'song', 500, 0);
        return { state: s, notes: ['蒙宋同盟延長（關係加固）', '宋得金 +500'] };
      }
      // B：蒙宋關係 -80、同盟解除回 neutral（事件效果優先，不走背盟
      // 懲罰口徑）；獨佔中原都市＝金國當時持有的全部都市轉歸蒙古
      // （走 captureCity：太守與駐軍下野在野，補的口徑）。
      let s = breakAlliance(state, factionId, 'song');
      const jinCities = getFactionCities(s, 'jin');
      for (const city of jinCities) {
        const cap = captureCity(s, city.id, factionId);
        if (cap.ok) s = cap.state;
      }
      return {
        state: s,
        notes: [
          '蒙宋關係 -80，同盟解除',
          jinCities.length > 0
            ? `蒙古獨佔中原：金國 ${jinCities.length} 座都市改屬蒙古`
            : '金國已無都市可佔',
        ],
      };
    },
  },
  {
    id: 'EV-10',
    name: '萊格尼察西征',
    narrative:
      '蒙古鐵騎越過基輔，兵鋒直指歐陸。萊格尼察一戰之後，是雙路包圍，還是掠奪而還？',
    branches: [
      {
        id: 'A',
        label: '雙路鉗形包圍歐陸',
        effectText: ['西歐／東歐各城民忠 -10', '勢力文化點 +30'],
      },
      {
        id: 'B',
        label: '掠奪後撤軍休整',
        effectText: ['掠得金 +900', '寶物「杜蘭朵聖劍」'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'mongol' || !inYears(state, 1238, 1242)) return false;
      const kiev = state.cities['kiev'];
      if (!kiev) return false;
      return Object.values(state.units).some(
        (u) =>
          u.factionId === 'mongol' &&
          isCombatUnit(u) &&
          u.col < kiev.col &&
          hexDistance(u, kiev) <= WEST_OF_KYIV_DISTANCE
      );
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 西歐／東歐各城＝文化圈為西歐或東歐的都市（不論所屬勢力，補的口徑）。
        let s = state;
        for (const city of Object.values(s.cities)) {
          if (city.culture === 'west_european' || city.culture === 'east_european') {
            s = adjustCityLoyalty(s, city.id, -10);
          }
        }
        s = grantEventCp(s, factionId, 30);
        return { state: s, notes: ['西歐／東歐各城民忠 -10', '勢力文化點 +30'] };
      }
      let s = adjustFactionResource(state, factionId, 900, 0);
      const granted = grantTreasureToFaction(s, factionId, 'TR-03');
      return { state: granted.state, notes: ['掠得金 +900', granted.note] };
    },
  },
  {
    id: 'EV-11',
    name: '巴格達陷落',
    narrative:
      '旭烈兀大軍兵臨巴格達，智慧宮藏書與學者命運懸於一線。是保護學者，還是劫掠府庫？',
    branches: [
      {
        id: 'A',
        label: '保護智慧宮學者',
        effectText: ['勢力文化點 +75', '獲「撒馬爾罕天文星盤」', '學者投效'],
      },
      {
        id: 'B',
        label: '劫掠府庫',
        effectText: ['獲金 +1500', '巴格達規模 -2'],
      },
    ],
    condition: (state, factionId) =>
      inYears(state, 1254, 1259) && besiegerOf(state, 'baghdad') === factionId,
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 學術 +15 折算為勢力文化點 +75；學者投效：智謀最高
        // 的在野武將來投（無在野武將時僅記一筆，補的口徑）。
        let s = grantEventCp(state, factionId, 75);
        const granted = grantTreasureToFaction(s, factionId, 'TR-12');
        s = granted.state;
        const notes = ['勢力文化點 +75', granted.note];
        const wandering = Object.values(s.generals)
          .filter((g) => g.status === 'wandering')
          .sort((a, b) => b.intellect - a.intellect)[0];
        if (wandering) {
          s = patchGeneral(s, wandering.id, {
            status: 'active',
            factionId,
            cityId: 'baghdad',
          });
          notes.push(`學者「${wandering.name}」投效`);
        } else {
          notes.push('無在野學者可投效');
        }
        return { state: s, notes };
      }
      let s = adjustFactionResource(state, factionId, 1500, 0);
      s = adjustCityScale(s, 'baghdad', -2);
      return {
        state: s,
        notes: ['獲金 +1500', '「巴格達」規模 -2（智慧宮焚毀）'],
      };
    },
  },
  {
    id: 'EV-12',
    name: '襄陽與回回霹靂砲',
    narrative:
      '襄陽圍困已久，城堅難下。西域匠師獻上回回砲圖紙——是延攬匠師造砲，還是築浮橋長期圍困？',
    branches: [
      {
        id: 'A',
        label: '延攬西域匠師造砲',
        effectText: ['解鎖「回回霹靂砲」強化，攻城力 +35%'],
      },
      {
        id: 'B',
        label: '築鎖江浮橋長期圍困',
        effectText: ['襄陽補給中斷，士氣每季 -12'],
      },
    ],
    condition: (state, factionId) => {
      if (!inYears(state, 1265, 1274)) return false;
      if (besiegerOf(state, 'xiangyang') !== factionId) return false;
      const key = `siege:xiangyang:${factionId}`;
      return (state.eventCounters?.[key] ?? 0) >= XIANGYANG_SIEGE_SEASONS_REQUIRED;
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 攻城力 +35% 以 siegeAttack 永久修正實作，霹靂砲攻城基準值
        // 150 絕對不動；當時尚未能招募霹靂砲者，修正照樣存著，招募後即生效。
        const s = addModifier(state, factionId, {
          kind: 'siegeAttack',
          value: 0.35,
          untilTurn: null,
          source: 'EV-12',
        });
        return { state: s, notes: ['回回霹靂砲強化：攻城力 +35%（永久）'] };
      }
      // B：襄陽補給中斷、守軍士氣每季 -12——無世界地圖士氣欄位，
      // 折算為襄陽所屬勢力野戰防禦 -12%（4 季，補的期限）。
      const xiangyang = state.cities['xiangyang'];
      if (!xiangyang) return { state, notes: ['襄陽已不存在，圍困無從談起'] };
      const s = addModifier(state, xiangyang.factionId, {
        kind: 'defense',
        value: -0.12,
        untilTurn: state.turn + 4 * TURNS_PER_SEASON,
        source: 'EV-12',
      });
      return {
        state: s,
        notes: ['襄陽補給中斷，守軍野戰防禦 -12%（4 季）'],
      };
    },
  },
];

export const HISTORICAL_EVENTS_PART2: HistoricalEventDef[] = [
  {
    id: 'EV-13',
    name: '馬可波羅東遊',
    narrative:
      '威尼斯商人馬可波羅東遊歸來，帶回東方見聞與絲路商情。冊封他為客卿，還是護送他返歐互市？',
    branches: [
      {
        id: 'A',
        label: '冊封客卿巡察歐亞',
        effectText: ['獲「馬可波羅遊記」寶物', '商隊收益 +12%'],
      },
      {
        id: 'B',
        label: '護送返歐互市',
        effectText: ['東西方文化交流各 +6', '金 +450'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'europe' || !inYears(state, 1271, 1276)) return false;
      // 威尼斯與東方有商隊：任一威尼斯商隊的目的都市在東方
      // （文化圈非西歐／北歐，補的口徑）。
      return Object.values(state.caravans).some((c) => {
        if (c.factionId !== 'europe') return false;
        const target = state.cities[c.targetCityId];
        return (
          target &&
          target.culture !== 'west_european' &&
          target.culture !== 'north_european'
        );
      });
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        let s = state;
        const granted = grantTreasureToFaction(s, factionId, 'TR-13');
        s = granted.state;
        s = addModifier(s, factionId, {
          kind: 'caravanProfit',
          value: 0.12,
          untilTurn: null,
          source: 'EV-13',
        });
        return { state: s, notes: [granted.note, '商隊收益 +12%（永久）'] };
      }
      // B：東西方文化交流各 +6——折算為該勢力全部都市商業 +6、
      // 學術 +6（補的口徑）。
      let s = grantEventCp(state, factionId, 60);
      s = adjustFactionResource(s, factionId, 450, 0);
      return { state: s, notes: ['勢力文化點 +60', '金 +450'] };
    },
  },
  {
    id: 'EV-14',
    name: '東征日本與神風',
    narrative:
      '東征艦隊逼近日本列島，海上颱風將至。是避颱風擇港登陸，還是強行夜渡決戰？',
    branches: [
      {
        id: 'A',
        label: '避颱風擇港登陸',
        effectText: ['艦隊減損降至 15%', '但延遲 2 季'],
      },
      {
        id: 'B',
        label: '強行夜渡決戰',
        effectText: ['50% 奇襲大勝獲名刀', '50% 遇神風損半'],
      },
    ],
    condition: (state, factionId) => {
      if (!inYears(state, 1274, 1281)) return false;
      // 艦隊逼近日本列島：該勢力任一戰船距鎌倉或京都 ≤ 8 格。
      const kamakura = state.cities['kamakura'];
      const kyoto = state.cities['kyoto'];
      if (!kamakura && !kyoto) return false;
      return Object.values(state.units).some((u) => {
        if (u.factionId !== factionId || u.type !== 'warship') return false;
        return (
          (kamakura && hexDistance(u, kamakura) <= JAPAN_APPROACH_DISTANCE) ||
          (kyoto && hexDistance(u, kyoto) <= JAPAN_APPROACH_DISTANCE)
        );
      });
    },
    apply: (state, factionId, branch, rng) => {
      if (branch === 'A') {
        // 無艦隊損耗系統：折算為該勢力全部戰船 strength 只扣 15%
        // （一次性）；「延遲 2 季」無艦隊調度系統承接，不另實作（補的口徑）。
        const s = scaleAllWarshipStrength(state, factionId, 0.85);
        return { state: s, notes: ['艦隊避颱風登陸，戰船兵力僅損 15%'] };
      }
      if (rng() < 0.5) {
        // 大勝獲名刀：名刀為 TR-28 童子切安綱名刀（補的對映）。
        const granted = grantTreasureToFaction(state, factionId, 'TR-28');
        return {
          state: granted.state,
          notes: ['奇襲大勝！', granted.note],
        };
      }
      const s = scaleAllWarshipStrength(state, factionId, 0.5);
      return { state: s, notes: ['夜渡遇神風，戰船兵力損半'] };
    },
  },
  {
    id: 'EV-15',
    name: '札蘭丁反擊戰',
    narrative:
      '花剌子模存亡之際，札蘭丁渡過印度河重整旗鼓。是移駐拉合爾邊境再戰，還是於帕爾旺背水一決？',
    branches: [
      {
        id: 'A',
        label: '渡印度河重整旗鼓',
        effectText: ['移駐拉合爾邊境獲 1 支馬穆魯克精騎'],
      },
      {
        id: 'B',
        label: '帕爾旺背水決戰',
        effectText: ['札蘭丁武勇 +10', '己方免潰敗（4 季）'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'khwarazm' &&
      inYears(state, 1221, 1225) &&
      isAtWar(state, 'khwarazm', 'mongol') &&
      getFactionCities(state, factionId).length >= 1 &&
      getFactionCities(state, factionId).length <= 3,
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 移駐拉合爾邊境：君主移駐拉合爾（若拉合爾為花剌子模所有），
        // 免費馬穆魯克重騎於拉合爾招募；拉合爾非花剌子模所有時，
        // 於君主所在都市招募（補的口徑）。
        let s = state;
        const lahore = s.cities['lahore'];
        const ruler = getRulerGeneral(s, factionId);
        let recruitCityId: string | undefined;
        if (lahore?.factionId === factionId) {
          if (ruler) s = patchGeneral(s, ruler.id, { cityId: 'lahore' });
          recruitCityId = 'lahore';
        } else {
          recruitCityId = ruler?.cityId;
        }
        if (!recruitCityId || !s.cities[recruitCityId]) {
          return { state: s, notes: ['無可招募馬穆魯克精騎的都市'] };
        }
        const recruited = recruitFreeUnit(s, factionId, recruitCityId, 'islamic_mamluk');
        const notes = [
          ...(lahore?.factionId === factionId ? ['君主移駐拉合爾邊境'] : []),
          recruited.note,
        ];
        return { state: recruited.state, notes };
      }
      // B：札蘭丁武勇 +10（永久）；己方免潰敗無此系統，折算為野戰
      // 防禦 +10%（4 季，補的口徑）。武勇 +10 只認所屬勢力，不認
      // status：札蘭丁開局為未成年（unborn），1214 年滿 15 歲出仕；
      // 若其父已故他可能為在野（wandering），武勇仍應計入其數值。
      let s = state;
      const jalal = s.generals['jalal'] ?? getGeneralByName(s, '札蘭丁');
      if (jalal && jalal.factionId === factionId) {
        s = patchGeneral(s, jalal.id, { combat: jalal.combat + 10 });
      }
      s = addModifier(s, factionId, {
        kind: 'defense',
        value: 0.1,
        untilTurn: state.turn + 4 * TURNS_PER_SEASON,
        source: 'EV-15',
      });
      return {
        state: s,
        notes: ['札蘭丁武勇 +10', '己方免潰敗（折算野戰防禦 +10%，4 季）'],
      };
    },
  },
  {
    id: 'EV-16',
    name: '第四／五次十字軍',
    narrative:
      '教宗號召十字軍東征，威尼斯船隊待價而沽。是出資組建艦隊遠征，還是專注內政貿易？',
    branches: [
      {
        id: 'A',
        label: '威尼斯出資船隊',
        effectText: ['西歐獲 1 支免費戰船艦隊', '與「騎士聖徽」'],
      },
      {
        id: 'B',
        label: '專注內政貿易拒戰',
        effectText: ['勢力文化點 +40', '金 +400'],
      },
    ],
    condition: (state, factionId) => {
      if (factionId !== 'europe' || !inYears(state, 1208, 1221)) return false;
      const cairoOwner = state.cities['cairo']?.factionId;
      const constantinopleOwner = state.cities['constantinople']?.factionId;
      return (
        (cairoOwner !== undefined && isAtWar(state, 'europe', cairoOwner)) ||
        (constantinopleOwner !== undefined &&
          isAtWar(state, 'europe', constantinopleOwner))
      );
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 免費戰船於威尼斯招募（威尼斯非西歐所有時於首都招募，補的口徑）；
        // 騎士聖徽為事件追加寶物 TR-29（原 28 件無此物）。
        const venice = state.cities['venice'];
        const recruitCityId =
          venice?.factionId === factionId
            ? 'venice'
            : getCapitalCity(state, factionId)?.id;
        let s = state;
        const notes: string[] = [];
        if (recruitCityId) {
          const recruited = recruitFreeUnit(s, factionId, recruitCityId, 'warship');
          s = recruited.state;
          notes.push(recruited.note);
        }
        const granted = grantTreasureToFaction(s, factionId, 'TR-29', {
          id: 'TR-29',
          name: '騎士聖徽',
          category: '聖物',
          grade: 'A',
          statBonus: { leadership: 4, combat: 5 },
          effectSummary: '十字軍／騎士部隊攻防 +8%',
          loyaltyBonus: 18,
          ownerGeneralId: null,
          cityId: 'venice',
        });
        notes.push(granted.note);
        return { state: granted.state, notes };
      }
      // B：勢力文化點 +40、金 +400。
      let s = grantEventCp(state, factionId, 40);
      s = adjustFactionResource(s, factionId, 400, 0);
      return {
        state: s,
        notes: [
          '勢力文化點 +40',
          '金 +400',
        ],
      };
    },
  },
  {
    id: 'EV-17',
    name: '威尼斯與熱那亞商戰',
    narrative:
      '威尼斯商業稱霸地中海，壟斷香料貿易的野心與開放港口的共榮之議，在元老院激辯不休。',
    branches: [
      {
        id: 'A',
        label: '壟斷地中海香料',
        effectText: ['西歐商隊利潤 +20%', '外交摩擦提高'],
      },
      {
        id: 'B',
        label: '開放港口共榮',
        effectText: ['歐亞各國勢力文化點 +40'],
      },
    ],
    condition: (state, factionId) => {
      // 威尼斯商業 ≥ 85；事件勢力為威尼斯所屬勢力（無年份限制，SPEC 原文如此）。
      const venice = state.cities['venice'];
      if (!venice || venice.factionId !== factionId) return false;
      return getDomainLevel(state, factionId, 'trade_scholar') >= 3 || venice.scale >= 4;
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 外交摩擦提高：與所有其他勢力關係 -5（補的口徑）。
        let s = addModifier(state, factionId, {
          kind: 'caravanProfit',
          value: 0.2,
          untilTurn: null,
          source: 'EV-17',
        });
        for (const other of Object.values(s.factions)) {
          if (other.id === factionId) continue;
          s = adjustRelationValue(s, factionId, other.id, -5);
        }
        return { state: s, notes: ['西歐商隊利潤 +20%（永久）', '與各國關係 -5'] };
      }
      // B：歐亞商路全線——所有存活勢力各獲勢力文化點 +40。
      let s = state;
      const aliveFactions = new Set(Object.values(s.cities).map((c) => c.factionId));
      for (const fid of aliveFactions) {
        s = grantEventCp(s, fid, 40);
      }
      return { state: s, notes: ['歐亞各國勢力文化點 +40'] };
    },
  },
  {
    id: 'EV-18',
    name: '歐亞黑死病檢疫',
    narrative:
      '跨洲商隊絡繹不絕，疫病亦隨商路蔓延。封閉關隘檢疫，還是開設醫館、維持商貿？',
    branches: [
      {
        id: 'A',
        label: '封閉關隘檢疫',
        effectText: ['商隊停擺 4 季', '人口僅損 3%'],
      },
      {
        id: 'B',
        label: '醫館救治維持商貿',
        effectText: ['商路暢通', '人口損 12%，勢力文化點 +50'],
      },
    ],
    condition: (state, factionId) => {
      if (state.year < 1265) return false;
      if (countCrossCultureCaravans(state) < 8) return false;
      // 事件勢力為跨洲商隊最多的勢力（平手取勢力 id 字典序第一，補的口徑）。
      const counts = Object.values(state.factions).map((f) => ({
        id: f.id,
        count: countFactionCrossCultureCaravans(state, f.id),
      }));
      counts.sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
      return counts[0]?.id === factionId && (counts[0]?.count ?? 0) > 0;
    },
    chance: (_state, _factionId, rng) => rng() < BLACK_DEATH_CHANCE,
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 商隊停擺 4 季：無商隊停擺系統，折算為該勢力商隊利潤 -100%
        // （4 季，商隊仍行走但無利潤，補的口徑）；人口僅損 3%。
        let s = addModifier(state, factionId, {
          kind: 'caravanProfit',
          value: -1.0,
          untilTurn: state.turn + 4 * TURNS_PER_SEASON,
          source: 'EV-18',
        });
        s = adjustAllCitiesPopulationPct(s, factionId, -0.03);
        return { state: s, notes: ['商隊停擺 4 季（利潤歸零）', '人口僅損 3%'] };
      }
      let s = adjustAllCitiesPopulationPct(state, factionId, -0.12);
      s = grantEventCp(s, factionId, 50);
      return { state: s, notes: ['人口損 12%', '勢力文化點 +50'] };
    },
  },
  {
    id: 'EV-19',
    name: '承久之亂與幕府集權',
    narrative:
      '承久之亂後，鎌倉幕府威望日隆。北條義時揮軍平亂、集權於幕府，還是與朝廷議和共治？',
    branches: [
      {
        id: 'A',
        label: '北條義時揮軍平亂',
        effectText: ['幕府全將領忠誠 +10', '鎌倉／京都城防 +12'],
      },
      {
        id: 'B',
        label: '朝幕議和共治',
        effectText: ['勢力文化點 +60', '民忠 +8'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'kamakura' &&
      inYears(state, 1219, 1223) &&
      state.cities['kyoto']?.factionId === 'kamakura' &&
      state.cities['kamakura']?.factionId === 'kamakura',
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        let s = adjustAllGeneralsLoyalty(state, factionId, 10);
        s = adjustCityDefense(s, 'kamakura', 12);
        s = adjustCityDefense(s, 'kyoto', 12);
        return {
          state: s,
          notes: ['幕府全將領忠誠 +10', '鎌倉／京都城防 +12'],
        };
      }
      // B：日本學術與工藝 +6 折算為勢力文化點 +60、民忠 +8（補的口徑）。
      let s = grantEventCp(state, factionId, 60);
      s = adjustAllCitiesLoyalty(s, factionId, 8);
      return { state: s, notes: ['勢力文化點 +60', '民忠 +8'] };
    },
  },
  {
    id: 'EV-20',
    name: '高麗江華島抗蒙遷都',
    narrative:
      '蒙古大軍壓境，高麗朝野爭論：遷據江華島憑海堅守，還是遣使納貢議和？',
    branches: [
      {
        id: 'A',
        label: '遷據江華島堅守',
        effectText: ['開城水軍與守城防禦 +30%', '但田稅減收 20%'],
      },
      {
        id: 'B',
        label: '遣使納貢議和',
        effectText: ['立即停戰 12 季', '獲「千年高麗人蔘」贈禮外交 +25'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'goryeo' &&
      inYears(state, 1231, 1236) &&
      (isAtWar(state, 'goryeo', 'mongol') || isAtWar(state, 'goryeo', 'jin')),
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        // 開城水軍與守城防禦 +30%：開城城防 +30（0–100 夾限；開城非
        // 高麗所有時改加首都城防 +30，補的口徑）；田稅減收 20% 為
        // taxIncome -20%（8 季，補的期限），於歲入結算時計入。
        const kaesong = state.cities['kaesong'];
        const targetCityId =
          kaesong?.factionId === factionId
            ? 'kaesong'
            : getCapitalCity(state, factionId)?.id;
        let s = state;
        if (targetCityId) s = adjustCityDefense(s, targetCityId, 30);
        s = addModifier(s, factionId, {
          kind: 'taxIncome',
          value: -0.2,
          untilTurn: state.turn + 8 * TURNS_PER_SEASON,
          source: 'EV-20',
        });
        return {
          state: s,
          notes: [
            `「${s.cities[targetCityId ?? '']?.name ?? '首都'}」城防 +30`,
            '田稅減收 20%（8 季）',
          ],
        };
      }
      // B：與當時交戰中的蒙古／金立即停戰 12 季；獲贈千年高麗人蔘
      // （TR-25）；外交 +25 為與停戰對象關係 +25（補的口徑）。
      const enemies = (['mongol', 'jin'] as const).filter((e) =>
        isAtWar(state, factionId, e)
      );
      let s = state;
      for (const enemy of enemies) {
        s = setTruce(s, factionId, enemy, 12, 25);
      }
      const granted = grantTreasureToFaction(s, factionId, 'TR-25');
      return {
        state: granted.state,
        notes: [
          enemies.length > 0
            ? `與${enemies.map((e) => s.factions[e]?.name ?? e).join('、')}停戰 12 季，關係 +25`
            : '當時已無交戰對象，無停戰可言',
          granted.note,
        ],
      };
    },
  },
  {
    id: 'EV-21',
    name: '德里蘇丹建國與戰象防線',
    narrative:
      '德里蘇丹國立國未久，北有蒙古鐵騎、南有印度洋商路。是整編重裝戰象固守，還是開放香料貿易生財？',
    branches: [
      {
        id: 'A',
        label: '整編印度重裝戰象',
        effectText: ['免費獲 1 支「印度重裝戰象」部隊', '勢力文化點 +25'],
      },
      {
        id: 'B',
        label: '開放印度洋香料貿易',
        effectText: ['金 +500', '與伊斯蘭商路利潤 +20%'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'delhi' &&
      inYears(state, 1206, 1215) &&
      state.cities['delhi']?.factionId === 'delhi' &&
      state.cities['lahore']?.factionId === 'delhi',
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        const recruited = recruitFreeUnit(state, factionId, 'delhi', 'indian_war_elephant');
        const s = grantEventCp(recruited.state, factionId, 25);
        return { state: s, notes: [recruited.note, '勢力文化點 +25'] };
      }
      // B：與伊斯蘭商路利潤 +20%——無分商路利潤系統，折算為該勢力
      // 商隊利潤 +20%（永久，補的口徑）。
      let s = adjustFactionResource(state, factionId, 500, 0);
      s = addModifier(s, factionId, {
        kind: 'caravanProfit',
        value: 0.2,
        untilTurn: null,
        source: 'EV-21',
      });
      return { state: s, notes: ['金 +500', '商隊利潤 +20%（永久）'] };
    },
  },
  {
    id: 'EV-22',
    name: '薩拉丁遺澤與埃及防務',
    narrative:
      '歐洲軍隊逼近開羅，薩拉丁舊臣紛紛請命。是築造尼羅河水寨防線，還是由舊臣出面外交周旋？',
    branches: [
      {
        id: 'A',
        label: '築造尼羅河水寨防線',
        effectText: ['開羅城防 +15', '招募 1 支免費駱駝兵'],
      },
      {
        id: 'B',
        label: '薩拉丁舊臣外交周旋',
        effectText: ['與歐洲停戰 8 季', '獲得寶物「薩拉丁聖刃」'],
      },
    ],
    condition: (state, factionId) => {
      if (!inYears(state, 1218, 1229)) return false;
      if (state.cities['cairo']?.factionId !== factionId) return false;
      return europeanThreatFactionId(state, 'cairo') !== null;
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        let s = adjustCityDefense(state, 'cairo', 15);
        const recruited = recruitFreeUnit(s, factionId, 'cairo', 'desert_camel');
        return { state: recruited.state, notes: ['開羅城防 +15', recruited.note] };
      }
      // B：與威脅開羅的歐洲勢力停戰 8 季；獲薩拉丁聖刃（TR-27）。
      const threat = europeanThreatFactionId(state, 'cairo');
      let s = state;
      const notes: string[] = [];
      if (threat) {
        s = setTruce(s, factionId, threat, 8, 0);
        notes.push(`與「${s.factions[threat]?.name ?? threat}」停戰 8 季`);
      } else {
        notes.push('歐洲軍隊已退，無停戰對象');
      }
      const granted = grantTreasureToFaction(s, factionId, 'TR-27');
      notes.push(granted.note);
      return { state: granted.state, notes };
    },
  },
  {
    id: 'EV-23',
    name: '逃亡的王妃・忽蘭',
    narrative:
      '蔑兒乞部於草原戰火中敗退，族中素有「漠北絕色」之稱的貴女忽蘭隨父答亦兒兀孫逃離亂軍，千里來投蒙古大帳以求保全族人。忽蘭明敏端莊、胸懷膽識，諸將皆嘆其風采。',
    branches: [
      {
        id: 'A',
        label: '納忽蘭為大妃，優禮蔑兒乞降眾',
        effectText: [
          '史實名妃「忽蘭」（CONSORT-002，好感 65%・傾向戰術）納入後宮',
          '聲望 +5；全體現役武將忠誠 +3',
        ],
      },
      {
        id: 'B',
        label: '禮賜金帛、安撫歸附部眾',
        effectText: [
          '婉拒納妃改行懷柔：首都人口 +1,500、民忠 +8',
          '國庫金 +200',
        ],
      },
    ],
    condition: (state, factionId) => {
      if (!inYears(state, 1206, 1212)) return false;
      if (state.year === 1206 && state.season === 'spring') return false;
      if (factionId !== 'mongol') return false;
      if (!getRulerGeneral(state, factionId)) return false;
      return !getUsedConsortDatabaseIds(state).has('CONSORT-002');
    },
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        const res = enrollEventConsort(state, factionId, 'CONSORT-002', {
          title: '大妃',
          affection: 65,
        });
        let s = adjustPrestige(res.state, factionId, 5);
        s = adjustAllGeneralsLoyalty(s, factionId, 3);
        return { state: s, notes: [res.note, '聲望 +5', '全體現役武將忠誠 +3'] };
      }
      const capital = getCapitalCity(state, factionId);
      let s = adjustFactionResource(state, factionId, 200, 0);
      const notes = ['國庫金 +200'];
      if (capital) {
        s = patchCity(s, capital.id, { population: capital.population + 1500 });
        s = adjustCityLoyalty(s, capital.id, 8);
        notes.unshift(`「${capital.name}」人口 +1,500、民忠 +8`);
      }
      return { state: s, notes };
    },
  },
  {
    id: 'EV-24',
    name: '庫魯坎·富加集會',
    narrative:
      '1236 年春，庫魯坎平原。松迪亞塔召集曼登諸王與各氏族首領，於金合歡樹下會盟。griot 當眾誦出諸王共議的約法——人皆生而自由、商路共用、氏族各守其分，諸王共尊松迪亞塔為曼登共主。歌聲傳遍草原：馬里帝國，自今日始。',
    branches: [
      {
        id: 'A',
        label: '頒布約法，諸王共尊',
        effectText: ['聲望 +15', '勢力文化點 +40', '全城民忠 +5', '金 +200（諸邦朝貢）'],
      },
      {
        id: 'B',
        label: '廣結氏族，商路大開',
        effectText: ['聲望 +10', '勢力文化點 +30', '商隊利潤 +15%（8 季）'],
      },
    ],
    condition: (state, factionId) =>
      factionId === 'mali' &&
      state.year === 1236 &&
      state.season === 'spring' &&
      state.generals['gen_640']?.status === 'active' &&
      state.generals['gen_640']?.isRuler === true,
    apply: (state, factionId, branch) => {
      if (branch === 'A') {
        let s = adjustPrestige(state, factionId, 15);
        s = grantEventCp(s, factionId, 40);
        s = adjustAllCitiesLoyalty(s, factionId, 5);
        s = adjustFactionResource(s, factionId, 200, 0);
        return { state: s, notes: ['聲望 +15', '勢力文化點 +40', '全城民忠 +5', '金 +200（諸邦朝貢）'] };
      }
      // B：廣結氏族——商隊利潤 +15%（8 季，EV-02 A 口徑）。
      let s = adjustPrestige(state, factionId, 10);
      s = grantEventCp(s, factionId, 30);
      s = addModifier(s, factionId, {
        kind: 'caravanProfit',
        value: 0.15,
        untilTurn: state.turn + 8 * TURNS_PER_SEASON,
        source: 'EV-24',
      });
      return { state: s, notes: ['聲望 +10', '勢力文化點 +30', '商隊利潤 +15%（8 季）'] };
    },
  },
];

/** 24 條事件全表（EV-01～EV-24，依編號排序）。 */
export const HISTORICAL_EVENTS: HistoricalEventDef[] = [
  ...HISTORICAL_EVENTS_PART1,
  ...HISTORICAL_EVENTS_PART2,
];

export function getHistoricalEvent(eventId: string): HistoricalEventDef | undefined {
  return HISTORICAL_EVENTS.find((e) => e.id === eventId);
}

/* ------------------------------------------------------------------ */
/* 分支可用性、評估與玩家選擇 */
/* ------------------------------------------------------------------ */

/**
* 分支可用性：目前僅 EV-03 A 有條件——執行武將取該勢力統率最高現役
* 武將，統率 < 90 時該分支停用（UI 顯示原因）。
*/
export function getEventBranchAvailability(
state: GameState,
factionId: string,
event: HistoricalEventDef
): Record<EventBranchId, { available: boolean; reason?: string}> {
const out: Record<EventBranchId, { available: boolean; reason?: string}> = {
A: { available: true},
B: { available: true},
};
for (const branch of event.branches) {
if (branch.requiresLeadership === undefined) continue;
const best = getMaxLeadershipGeneral(state, factionId);
if (!best || best.leadership < branch.requiresLeadership) {
out[branch.id] = {
available: false,
reason: `須統率 ≥ ${branch.requiresLeadership}（現最高統率 ${best?.leadership?? 0}${best? `，${best.name}`: '，無現役武將'}）`,
};
}
}
return out;
}

/**
* 襄陽圍困計數（EV-12）：每季評估時更新——該勢力當季圍困襄陽則
* 計數 +1，否則歸零；連續 ≥ 3 季才可觸發。
*/
export function updateSiegeCounters(state: GameState): GameState {
const counters = {...(state.eventCounters?? {})};
let changed = false;
for (const faction of Object.values(state.factions)) {
const key = `siege:xiangyang:${faction.id}`;
const next = isBesieging(state, faction.id, 'xiangyang')
? (counters[key]?? 0) + 1
: 0;
if ((counters[key]?? 0)!== next) {
counters[key] = next;
changed = true;
}
}
return changed? {...state, eventCounters: counters}: state;
}

/**
* 季末事件評估（endTurn 在季末結算後、季節推進前呼叫，以當前年份／
* 季節判定）：每勢力每季最多觸發 1 條（按事件編號順序取第一條符合
* 者）；玩家所屬勢力的事件寫入 pendingEvent 等候玩家選擇，AI 勢力
* 當場以種子 RNG 選分支（可用分支中 50/50）並套用。已觸發者記入
* triggeredEvents，不重複觸發。
*/
export function evaluateHistoricalEvents(
state: GameState,
seedOverride?: number
): GameState {
let s = updateSiegeCounters(state);
const triggered = new Set(s.triggeredEvents?? []);
for (const faction of Object.values(s.factions)) {
if (getFactionCities(s, faction.id).length === 0) continue;
const event = HISTORICAL_EVENTS.find((e) => {
if (triggered.has(e.id)) return false;
if (!e.condition(s, faction.id)) return false;
if (e.chance) {
return e.chance(s, faction.id, rngFor(s, faction.id, e.id, seedOverride));
}
return true;
});
if (!event) continue;
triggered.add(event.id);
s = {...s, triggeredEvents: [...triggered]};
if (faction.id === s.playerFactionId) {
s = {
...s,
pendingEvent: { eventId: event.id, factionId: faction.id},
};
s = appendLog(
s,
`「${faction.name}」發生「${event.name}」，等候君主決斷。`
);
continue;
}
const rng = rngFor(s, faction.id, event.id, seedOverride);
const avail = getEventBranchAvailability(s, faction.id, event);
const options = (['A', 'B'] as const).filter((b) => avail[b].available);
const branch = options.length === 0? 'A': options[Math.floor(rng() * options.length)];
const res = applyEventBranch(s, faction.id, event, branch, rng);
s = res.state;
}
return s;
}

/** 套用單一事件分支並寫編年史（玩家與 AI 共用同一入口）。 */
export function applyEventBranch(
state: GameState,
factionId: string,
event: HistoricalEventDef,
branch: EventBranchId,
rng: () => number
): { state: GameState; notes: string[]} {
const branchDef = event.branches.find((b) => b.id === branch)?? event.branches[0];
const res = event.apply(state, factionId, branch, rng);
const factionName = state.factions[factionId]?.name?? factionId;
const logged = appendLog(
res.state,
`${event.name}（${factionName}）：選擇「${branchDef.label}」——${res.notes.join('；')}`
);
return { state: logged, notes: res.notes};
}

/**
* 玩家選擇分支（App 的事件視窗呼叫）：須與 pendingEvent 相符且分支
* 可用；套用效果後清除 pendingEvent。
*/
export function applyEventChoice(
state: GameState,
eventId: string,
factionId: string,
branch: EventBranchId,
seedOverride?: number
): { state: GameState; ok: boolean; error?: string; notes?: string[]} {
const event = getHistoricalEvent(eventId);
if (!event) return { state, ok: false, error: '找不到該事件。'};
if (
state.pendingEvent?.eventId!== eventId ||
state.pendingEvent?.factionId!== factionId
) {
return { state, ok: false, error: '該事件不在待決狀態。'};
}
const avail = getEventBranchAvailability(state, factionId, event);
if (!avail[branch].available) {
return { state, ok: false, error: avail[branch].reason?? '該分支不可用。'};
}
const rng = rngFor(state, factionId, eventId, seedOverride);
const res = applyEventBranch(state, factionId, event, branch, rng);
return {
state: {...res.state, pendingEvent: null},
ok: true,
notes: res.notes,
};
}
