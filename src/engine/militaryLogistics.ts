/**
 * Phase W1 — 城市倉庫、六線武將指派軍務、市集商貿與同勢力輜重運兵輸送引擎。
 *
 * 純函式、不可變狀態。涵蓋：
 * 1. 城市倉庫（常備兵／戰馬／戰象／弓弩／攻城器械／戰艦＋28 種特產）
 * 2. 六線軍務（徵兵、徵馬、徵戰象單回合即時；造弓 2-4 回合、造攻城兵器／造船 3-6 回合）
 * 3. 自動續辦與委任城市自動配額
 * 4. 城市市集買賣（軍糧、5 種軍備、28 種特產；嚴禁寶物買賣）
 * 5. 同勢力輜重運兵輸送隊（陸路沿街道／港口海運、定期補給線、敵軍攔截劫奪 60%）
 */
import { CULTURES } from '../data/cultures';
import { SPECIALTIES } from '../data/trade';
import type {
  City,
  CityMarketStock,
  CityWarehouse,
  CultureId,
  GameState,
  General,
  LogEntry,
  MilitaryAutoQuota,
  MilitaryJobKind,
  MilitaryOrderKind,
  MilitaryProductionJob,
  MilitaryStockKind,
  Season,
  SpecialtyId,
  SupplyCargo,
  SupplyConvoy,
} from '../types/game';
import { findBestPath, getNeighbors, hexDistance, hexKey } from '../utils/hex';
import { getFactionCultureBonuses, grantFactionCulturePoints } from './cultureTree';
import type { ActionResult } from './gameEngine';

export const MILITARY_STOCK_LABELS: Record<MilitaryStockKind, string> = {
  soldiers: '常備兵',
  horses: '戰馬',
  elephants: '戰象',
  bows: '弓弩',
  siegeEngines: '攻城器械',
  warships: '戰艦',
};

export const MILITARY_ORDER_LABELS: Record<MilitaryOrderKind, string> = {
  conscript: '徵兵',
  horses: '徵馬',
  elephants: '徵戰象',
  bows: '造弓',
  siegeEngines: '造攻城兵器',
  warships: '造船',
};

export const MILITARY_ORDER_UNITS: Record<MilitaryOrderKind, string> = {
  conscript: '人',
  horses: '匹',
  elephants: '頭',
  bows: '張',
  siegeEngines: '台',
  warships: '艘',
};

export const ORDER_TO_STOCK_KEY: Record<MilitaryOrderKind, MilitaryStockKind> = {
  conscript: 'soldiers',
  horses: 'horses',
  elephants: 'elephants',
  bows: 'bows',
  siegeEngines: 'siegeEngines',
  warships: 'warships',
};

export const ELEPHANT_CULTURES: ReadonlySet<CultureId> = new Set<CultureId>([
  'indian',
  'southeast',
]);

export const CONVOY_RAID_LOOT_RATIO = 0.6;

let logisticsSeq = 1;

function makeLog(
  year: number,
  season: Season,
  text: string,
  type: LogEntry['type'] = 'info'
): LogEntry {
  return {
    id: `w1log_${Date.now()}_${logisticsSeq++}`,
    year,
    season,
    text,
    type,
  };
}

function appendLog(logs: LogEntry[], entry: LogEntry): LogEntry[] {
  return [entry, ...logs].slice(0, 120);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isHostileForRaid(state: GameState, a: string, b: string): boolean {
  if (a === b) return false;
  const key = [a, b].sort().join('|');
  const rel = state.relations?.[key];
  if (!rel) return true;
  if (rel.status === 'allied' || rel.status === 'truce' || rel.status === 'vassal') {
    return false;
  }
  return true;
}

function isGeneralAssignedElsewhere(
  state: GameState,
  generalId: string,
  ignoreJob?: { cityId: string; kind: MilitaryJobKind }
): boolean {
  for (const city of Object.values(state.cities)) {
    if (city.governorGeneralId === generalId) return true;
    if (city.constructionJob?.generalId === generalId) return true;
    if (city.researchJob?.generalId === generalId) return true;
    for (const [k, job] of Object.entries(city.militaryJobs ?? {})) {
      if (!job || job.generalId !== generalId) continue;
      if (ignoreJob && city.id === ignoreJob.cityId && k === ignoreJob.kind) continue;
      return true;
    }
  }
  for (const f of Object.values(state.factions)) {
    if (f.advisorGeneralId === generalId) return true;
  }
  for (const u of Object.values(state.units)) {
    if (u.generalId === generalId) return true;
  }
  for (const cv of Object.values(state.supplyConvoys ?? {})) {
    if (cv.generalId === generalId) return true;
  }
  return false;
}

function hasTrait(gen: General, trait: string): boolean {
  return gen.traits.includes(trait);
}

function getEffectiveStatsLocal(state: GameState, gen: General) {
  let leadership = gen.leadership;
  let combat = gen.combat;
  let intellect = gen.intellect;
  let politics = gen.politics;
  for (const tid of gen.treasureIds ?? []) {
    const t = state.treasures[tid];
    if (!t) continue;
    leadership += t.statBonus.leadership ?? 0;
    combat += t.statBonus.combat ?? 0;
    intellect += t.statBonus.intellect ?? 0;
    politics += t.statBonus.politics ?? 0;
  }
  return {
    leadership: clamp(leadership, 1, 120),
    combat: clamp(combat, 1, 120),
    intellect: clamp(intellect, 1, 120),
    politics: clamp(politics, 1, 120),
  };
}

function isCityNearTiles(
  state: GameState,
  city: City,
  predicate: (tile: GameState['tiles'][string]) => boolean,
  radius = 2
): number {
  let count = 0;
  for (let r = Math.max(0, city.row - radius); r <= Math.min(state.mapRows - 1, city.row + radius); r++) {
    for (let c = Math.max(0, city.col - radius); c <= Math.min(state.mapCols - 1, city.col + radius); c++) {
      const t = state.tiles[hexKey(c, r)];
      if (!t) continue;
      if (hexDistance(city, t) <= radius && predicate(t)) count++;
    }
  }
  return count;
}

/* ------------------------------------------------------------------ */
/* 1. 城市倉庫與港口判定                                                */
/* ------------------------------------------------------------------ */

export function createInitialCityWarehouse(city: City): CityWarehouse {
  const s = Math.max(1, city.scale);
  const isPastoral =
    city.culture === 'mongol' || city.culture === 'islamic' || city.culture === 'egyptian';
  const isElephant = ELEPHANT_CULTURES.has(city.culture);
  const isMaritime =
    city.culture === 'japanese' ||
    city.culture === 'korean' ||
    city.culture === 'southeast' ||
    city.culture === 'north_european' ||
    city.culture === 'south_chinese' ||
    city.culture === 'byzantine';
  return {
    soldiers: Math.min(
      Math.floor(city.population * 0.18),
      Math.max(2500, Math.round((city.population * 0.025) / 100) * 100)
    ),
    horses: Math.round(s * (isPastoral ? 1200 : 500)),
    elephants: isElephant ? s * 40 : 0,
    bows: Math.round(s * 900),
    siegeEngines: s >= 3 ? s * 3 : 0,
    warships: isMaritime ? s * 5 : 0,
    specialties: city.specialtyId ? { [city.specialtyId]: 2 } : {},
  };
}

export function ensureCityWarehouse(city: City): CityWarehouse {
  if (!city.warehouse) return createInitialCityWarehouse(city);
  return {
    soldiers: Math.max(0, Math.floor(city.warehouse.soldiers ?? 0)),
    horses: Math.max(0, Math.floor(city.warehouse.horses ?? 0)),
    elephants: Math.max(0, Math.floor(city.warehouse.elephants ?? 0)),
    bows: Math.max(0, Math.floor(city.warehouse.bows ?? 0)),
    siegeEngines: Math.max(0, Math.floor(city.warehouse.siegeEngines ?? 0)),
    warships: Math.max(0, Math.floor(city.warehouse.warships ?? 0)),
    specialties: { ...(city.warehouse.specialties ?? {}) },
  };
}

export function isPortOrRiverCity(state: GameState, cityId: string): boolean {
  const city = state.cities[cityId];
  if (!city) return false;
  const center = state.tiles[hexKey(city.col, city.row)];
  if (center?.hasRiver) return true;
  for (const n of getNeighbors(city.col, city.row, state.mapCols, state.mapRows)) {
    const t = state.tiles[hexKey(n.col, n.row)];
    if (t && (t.terrain === 'ocean' || t.hasRiver)) return true;
  }
  return false;
}

export function hasWarehouseSpecialty(
  city: City,
  ids: SpecialtyId[]
): SpecialtyId | null {
  const specs = ensureCityWarehouse(city).specialties;
  for (const id of ids) {
    if ((specs[id] ?? 0) > 0) return id;
  }
  return null;
}

export function consumeWarehouseSpecialty(
  wh: CityWarehouse,
  id: SpecialtyId | null
): CityWarehouse {
  if (!id) return wh;
  const cur = wh.specialties[id] ?? 0;
  if (cur <= 0) return wh;
  const next = { ...wh.specialties };
  if (cur === 1) delete next[id];
  else next[id] = cur - 1;
  return { ...wh, specialties: next };
}

/* ------------------------------------------------------------------ */
/* 2. 六線武將指派軍務                                                 */
/* ------------------------------------------------------------------ */

export interface MilitaryOrderPreview {
  allowed: boolean;
  reason?: string;
  kind: MilitaryOrderKind;
  isJob: boolean;
  goldCost: number;
  foodCost: number;
  expectedOutput: number;
  durationTurns: number;
  loyaltyDelta: number;
  capLabel: string;
  bonusNote?: string;
  consumedSpecialty?: SpecialtyId | null;
}

export function isJobKind(kind: MilitaryOrderKind): kind is MilitaryJobKind {
  return kind === 'bows' || kind === 'siegeEngines' || kind === 'warships';
}

export function previewMilitaryOrder(
  state: GameState,
  cityId: string,
  kind: MilitaryOrderKind,
  generalId: string
): MilitaryOrderPreview {
  const city = state.cities[cityId];
  const baseDeny = (reason: string): MilitaryOrderPreview => ({
    allowed: false,
    reason,
    kind,
    isJob: isJobKind(kind),
    goldCost: 0,
    foodCost: 0,
    expectedOutput: 0,
    durationTurns: isJobKind(kind) ? 3 : 0,
    loyaltyDelta: 0,
    capLabel: '',
  });

  if (!city) return baseDeny('找不到指定都市。');
  const faction = state.factions[city.factionId];
  if (!faction) return baseDeny('找不到勢力。');
  const gen = state.generals[generalId];
  if (
    !gen ||
    gen.status !== 'active' ||
    gen.factionId !== city.factionId ||
    gen.cityId !== cityId
  ) {
    return baseDeny('必須指派駐紮於該城的現役閒置武將。');
  }
  if (isGeneralAssignedElsewhere(state, generalId)) {
    return baseDeny(`「${gen.name}」目前已有職務（太守／軍師／帶隊／督造／押運）。`);
  }

  const wh = ensureCityWarehouse(city);
  const stats = getEffectiveStatsLocal(state, gen);
  const cultureBonuses = getFactionCultureBonuses(state, city.factionId);

  if (kind === 'conscript') {
    if (city.militaryDoneThisTurn?.conscript) return baseDeny('本回合已完成徵兵。');
    const standingRatio = cultureBonuses.standingArmyRatio;
    const maxCap = Math.max(5000, Math.floor(city.population * standingRatio));
    const room = maxCap - wh.soldiers;
    if (room <= 0) {
      return baseDeny(
        `常備兵已達人口 ${Math.round(standingRatio * 100)}% 上限（${maxCap.toLocaleString()} 人）。`
      );
    }
    const singleMax = Math.min(12000, Math.max(1000, Math.floor(city.population * 0.02)));
    const ability = stats.leadership * 0.6 + stats.politics * 0.4;
    const rawOut = Math.round(singleMax * clamp(0.45 + ability / 140, 0.45, 1.05));
    const expectedOutput = Math.min(room, singleMax, Math.max(200, Math.round(rawOut / 50) * 50));
    const goldCost = Math.max(40, Math.round(expectedOutput * 0.04 * cultureBonuses.conscriptCostMult));
    const foodCost = Math.max(60, Math.round(expectedOutput * 0.06 * cultureBonuses.conscriptCostMult));
    const ratio = (wh.soldiers + expectedOutput) / maxCap;
    let loyaltyDelta = ratio > 0.85 ? -4 : ratio > 0.6 ? -2 : -1;
    if (faction.food >= foodCost * 4) {
      loyaltyDelta = Math.min(-1, Math.ceil(loyaltyDelta / 2));
    }
    if (faction.gold < goldCost || faction.food < foodCost) {
      return {
        ...baseDeny(`資源不足（需金 ${goldCost}、糧 ${foodCost}）`),
        goldCost,
        foodCost,
        expectedOutput,
        loyaltyDelta,
        capLabel: `${wh.soldiers.toLocaleString()} / ${maxCap.toLocaleString()} 人`,
      };
    }
    return {
      allowed: true,
      kind,
      isJob: false,
      goldCost,
      foodCost,
      expectedOutput,
      durationTurns: 0,
      loyaltyDelta,
      capLabel: `${wh.soldiers.toLocaleString()} / ${maxCap.toLocaleString()} 人`,
      bonusNote: `統率×0.6＋政治×0.4（${Math.round(ability)}）`,
    };
  }

  if (kind === 'horses') {
    if (city.militaryDoneThisTurn?.horses) return baseDeny('本回合已完成徵馬。');
    const pastureCount = isCityNearTiles(
      state,
      city,
      (t) =>
        t.ownerFactionId === city.factionId &&
        (t.improvement === 'pasture' || t.improvement === 'horse_breeding'),
      city.scale <= 2 ? 2 : city.scale <= 4 ? 3 : 4
    );
    const hasHorseSpec = hasWarehouseSpecialty(city, ['warhorses', 'arabian_steed']);
    const ability =
      stats.leadership +
      stats.politics +
      (hasTrait(gen, '奔襲') || hasTrait(gen, '突擊') ? 20 : 0);
    const baseCap =
      450 +
      city.scale * 160 +
      pastureCount * 280 +
      (city.culture === 'mongol' || city.culture === 'islamic' ? 300 : 0);
    const capMult = (hasHorseSpec ? 1.4 : 1.0) * cultureBonuses.horseCapMult;
    const expectedOutput = Math.round(
      (baseCap * capMult * clamp(0.55 + ability / 260, 0.55, 1.2)) / 20
    ) * 20;
    const goldCost = Math.round(expectedOutput * (hasHorseSpec ? 0.16 : 0.2));
    const foodCost = Math.round(expectedOutput * 0.1);
    if (faction.gold < goldCost || faction.food < foodCost) {
      return {
        ...baseDeny(`資源不足（需金 ${goldCost}、糧 ${foodCost}）`),
        goldCost,
        foodCost,
        expectedOutput,
        consumedSpecialty: hasHorseSpec,
      };
    }
    return {
      allowed: true,
      kind,
      isJob: false,
      goldCost,
      foodCost,
      expectedOutput,
      durationTurns: 0,
      loyaltyDelta: 0,
      capLabel: `目前 ${wh.horses.toLocaleString()} 匹`,
      bonusNote: hasHorseSpec
        ? `消耗「${SPECIALTIES[hasHorseSpec].name}」：產量 +40%、費用 -20%`
        : pastureCount > 0
          ? `周邊牧場 ×${pastureCount}`
          : undefined,
      consumedSpecialty: hasHorseSpec,
    };
  }

  if (kind === 'elephants') {
    if (city.militaryDoneThisTurn?.elephants) return baseDeny('本回合已完成徵戰象。');
    const hasIvory = hasWarehouseSpecialty(city, ['southeast_ivory']);
    const cultureOk =
      cultureBonuses.canRecruitElephantsGlobal ||
      ELEPHANT_CULTURES.has(city.culture);
    if (!cultureOk && !hasIvory) {
      return baseDeny(
        '需解鎖「馴象牧場」文化典章，或為印度／東南亞文化圈／持有「東南亞象牙」。'
      );
    }
    const ability =
      stats.leadership + stats.politics + (hasTrait(gen, '象兵踐踏') ? 25 : 0);
    const rawOut = clamp(Math.round(30 + ability * 0.42), 30, 120);
    const expectedOutput = Math.round(rawOut * (hasIvory ? 1.3 : 1));
    const goldCost = Math.round(expectedOutput * 3.5);
    const foodCost = Math.round(expectedOutput * 2.5);
    if (faction.gold < goldCost || faction.food < foodCost) {
      return {
        ...baseDeny(`資源不足（需金 ${goldCost}、糧 ${foodCost}）`),
        goldCost,
        foodCost,
        expectedOutput,
        consumedSpecialty: hasIvory,
      };
    }
    return {
      allowed: true,
      kind,
      isJob: false,
      goldCost,
      foodCost,
      expectedOutput,
      durationTurns: 0,
      loyaltyDelta: 0,
      capLabel: `目前 ${wh.elephants.toLocaleString()} 頭`,
      bonusNote: hasIvory
        ? `消耗「${SPECIALTIES[hasIvory].name}」：解鎖馴養並產量 +30%`
        : '每 1,000 名戰象部隊需 100 頭戰象',
      consumedSpecialty: hasIvory,
    };
  }

  if (kind === 'bows') {
    if (city.militaryJobs?.bows) return baseDeny('造弓工坊正在督造中，完工前不可再執行。');
    const spec = hasWarehouseSpecialty(city, [
      'iron_weapons',
      'damascus_steel',
      'japanese_katana',
      'silk_porcelain',
    ]);
    const ability =
      stats.politics +
      stats.intellect +
      (hasTrait(gen, '工匠') || hasTrait(gen, '神射') ? 20 : 0);
    let durationTurns = ability >= 165 ? 2 : ability >= 130 ? 3 : 4;
    if (spec) durationTurns = Math.max(2, durationTurns - 1);
    if (cultureBonuses.militaryJobTurnReduction > 0) {
      durationTurns = Math.max(1, durationTurns - cultureBonuses.militaryJobTurnReduction);
    }
    const cultureMult =
      (1.0 + (city.scale - 1) * 0.08) * cultureBonuses.craftOutputMult;
    const expectedOutput =
      Math.round(((1500 + ability * 8) * cultureMult * (spec ? 1.25 : 1)) / 50) * 50;
    const goldCost = 220;
    const foodCost = 80;
    if (faction.gold < goldCost || faction.food < foodCost) {
      return {
        ...baseDeny(`資源不足（需金 ${goldCost}、糧 ${foodCost}）`),
        goldCost,
        foodCost,
        expectedOutput,
        durationTurns,
        consumedSpecialty: spec,
      };
    }
    return {
      allowed: true,
      kind,
      isJob: true,
      goldCost,
      foodCost,
      expectedOutput,
      durationTurns,
      loyaltyDelta: 0,
      capLabel: `目前 ${wh.bows.toLocaleString()} 張`,
      bonusNote: spec
        ? `消耗「${SPECIALTIES[spec].name}」：工期 -1、產量 +25%`
        : `工期 ${durationTurns} 回合（督造期間鎖定武將）`,
      consumedSpecialty: spec,
    };
  }

  if (kind === 'siegeEngines') {
    if (city.militaryJobs?.siegeEngines)
      return baseDeny('攻城器械工坊正在督造中，完工前不可再執行。');
    const spec = hasWarehouseSpecialty(city, ['iron_weapons', 'damascus_steel', 'japanese_katana']);
    const ability =
      stats.intellect +
      stats.politics +
      (hasTrait(gen, '工匠') || hasTrait(gen, '攻城') ? 25 : 0);
    let durationTurns = ability >= 170 ? 3 : ability >= 145 ? 4 : ability >= 120 ? 5 : 6;
    if (spec) durationTurns = Math.max(3, durationTurns - 1);
    if (cultureBonuses.militaryJobTurnReduction > 0) {
      durationTurns = Math.max(1, durationTurns - cultureBonuses.militaryJobTurnReduction);
    }
    const cultureMult =
      (1.0 + (city.scale - 1) * 0.08) * cultureBonuses.craftOutputMult;
    const expectedOutput = Math.max(
      10,
      Math.round((10 + ability * 0.08) * cultureMult * (spec ? 1.25 : 1))
    );
    const goldCost = 360;
    const foodCost = 120;
    if (faction.gold < goldCost || faction.food < foodCost) {
      return {
        ...baseDeny(`資源不足（需金 ${goldCost}、糧 ${foodCost}）`),
        goldCost,
        foodCost,
        expectedOutput,
        durationTurns,
        consumedSpecialty: spec,
      };
    }
    return {
      allowed: true,
      kind,
      isJob: true,
      goldCost,
      foodCost,
      expectedOutput,
      durationTurns,
      loyaltyDelta: 0,
      capLabel: `目前 ${wh.siegeEngines.toLocaleString()} 台`,
      bonusNote: spec
        ? `消耗「${SPECIALTIES[spec].name}」：工期 -1、產量 +25%`
        : `工期 ${durationTurns} 回合（每千攻城兵需 5–10 台）`,
      consumedSpecialty: spec,
    };
  }

  // warships
  if (city.militaryJobs?.warships) return baseDeny('造船廠正在督造中，完工前不可再執行。');
  if (!isPortOrRiverCity(state, cityId)) {
    return baseDeny('僅限臨海或臨大河的港口都市建造戰艦。');
  }
  const spec = hasWarehouseSpecialty(city, [
    'japanese_lacquer',
    'venetian_glass',
    'furs_dairy',
  ]);
  const ability =
    stats.politics +
    stats.intellect +
    (hasTrait(gen, '水戰') || hasTrait(gen, '工匠') ? 25 : 0);
  let durationTurns = ability >= 170 ? 3 : ability >= 145 ? 4 : ability >= 120 ? 5 : 6;
  if (spec) durationTurns = Math.max(3, durationTurns - 1);
  if (cultureBonuses.militaryJobTurnReduction > 0) {
    durationTurns = Math.max(1, durationTurns - cultureBonuses.militaryJobTurnReduction);
  }
  const cultureMult =
    (1.0 + (city.scale - 1) * 0.08) * cultureBonuses.craftOutputMult;
  const expectedOutput = Math.max(
    8,
    Math.round((8 + ability * 0.065) * cultureMult * (spec ? 1.25 : 1))
  );
  const goldCost = 340;
  const foodCost = 100;
  if (faction.gold < goldCost || faction.food < foodCost) {
    return {
      ...baseDeny(`資源不足（需金 ${goldCost}、糧 ${foodCost}）`),
      goldCost,
      foodCost,
      expectedOutput,
      durationTurns,
      consumedSpecialty: spec,
    };
  }
  return {
    allowed: true,
    kind,
    isJob: true,
    goldCost,
    foodCost,
    expectedOutput,
    durationTurns,
    loyaltyDelta: 0,
    capLabel: `目前 ${wh.warships.toLocaleString()} 艘`,
    bonusNote: spec
      ? `消耗「${SPECIALTIES[spec].name}」：工期 -1、產量 +25%`
      : `工期 ${durationTurns} 回合（每千水軍需 10 艘戰艦）`,
    consumedSpecialty: spec,
  };
}

export function executeMilitaryOrder(
  state: GameState,
  cityId: string,
  kind: MilitaryOrderKind,
  generalId: string,
  options?: { autoRepeat?: boolean; targetStock?: number; isRepeatJob?: boolean }
): ActionResult {
  const preview = previewMilitaryOrder(state, cityId, kind, generalId);
  if (!preview.allowed) {
    return { state, ok: false, error: preview.reason ?? '無法執行軍務。' };
  }
  const city = state.cities[cityId]!;
  const faction = state.factions[city.factionId]!;
  const gen = state.generals[generalId]!;
  let nextWh = consumeWarehouseSpecialty(
    ensureCityWarehouse(city),
    preview.consumedSpecialty ?? null
  );

  const nextFaction = {
    ...faction,
    gold: faction.gold - preview.goldCost,
    food: faction.food - preview.foodCost,
  };

  if (isJobKind(kind)) {
    const job: MilitaryProductionJob = {
      kind,
      generalId,
      totalTurns: preview.durationTurns,
      remainingTurns: preview.durationTurns,
      expectedOutput: preview.expectedOutput,
      autoRepeat: Boolean(options?.autoRepeat),
      targetStock: options?.targetStock,
      isRepeatJob: Boolean(options?.isRepeatJob),
    };
    const nextCity: City = {
      ...city,
      warehouse: nextWh,
      militaryJobs: {
        ...(city.militaryJobs ?? {}),
        [kind]: job,
      },
    };
    return {
      ok: true,
      state: {
        ...state,
        factions: { ...state.factions, [faction.id]: nextFaction },
        cities: { ...state.cities, [city.id]: nextCity },
        logs: appendLog(
          state.logs,
          makeLog(
            state.year,
            state.season,
            `「${city.name}」指派「${gen.name}」督造【${MILITARY_ORDER_LABELS[kind]}】（預計 ${preview.durationTurns} 回合後產出 ${preview.expectedOutput.toLocaleString()} ${MILITARY_ORDER_UNITS[kind]}）。`,
            'build'
          )
        ),
      },
    };
  }

  const stockKey = ORDER_TO_STOCK_KEY[kind];
  nextWh = {
    ...nextWh,
    [stockKey]: nextWh[stockKey] + preview.expectedOutput,
  };
  const nextCity: City = {
    ...city,
    loyalty: clamp(city.loyalty + preview.loyaltyDelta, 20, 100),
    warehouse: nextWh,
    militaryDoneThisTurn: {
      ...(city.militaryDoneThisTurn ?? {}),
      [kind]: true,
    },
  };
  return {
    ok: true,
    state: {
      ...state,
      factions: { ...state.factions, [faction.id]: nextFaction },
      cities: { ...state.cities, [city.id]: nextCity },
      logs: appendLog(
        state.logs,
        makeLog(
          state.year,
          state.season,
          `「${city.name}」由「${gen.name}」執行【${MILITARY_ORDER_LABELS[kind]}】：獲得 ${preview.expectedOutput.toLocaleString()} ${MILITARY_ORDER_UNITS[kind]}（金 -${preview.goldCost}、糧 -${preview.foodCost}）。`,
          'build'
        )
      ),
    },
  };
}

export function cancelMilitaryJob(
  state: GameState,
  cityId: string,
  kind: MilitaryJobKind
): ActionResult {
  const city = state.cities[cityId];
  const job = city?.militaryJobs?.[kind];
  if (!city || !job) return { state, ok: false, error: '找不到進行中的督造任務。' };
  const faction = state.factions[city.factionId];
  const refund = kind === 'bows' ? 88 : kind === 'siegeEngines' ? 144 : 136;
  const nextJobs = { ...(city.militaryJobs ?? {}) };
  delete nextJobs[kind];
  return {
    ok: true,
    state: {
      ...state,
      factions: faction
        ? { ...state.factions, [faction.id]: { ...faction, gold: faction.gold + refund } }
        : state.factions,
      cities: { ...state.cities, [city.id]: { ...city, militaryJobs: nextJobs } },
      logs: appendLog(
        state.logs,
        makeLog(
          state.year,
          state.season,
          `「${city.name}」已中止【${MILITARY_ORDER_LABELS[kind]}】督造（退還金 ${refund}，武將恢復閒置）。`,
          'info'
        )
      ),
    },
  };
}

export function setCityMilitaryAutoQuota(
  state: GameState,
  cityId: string,
  quota: MilitaryAutoQuota
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [cityId]: { ...city, militaryAutoQuota: quota },
      },
    },
  };
}

/** 每回合結算：推進督造工期、完工入庫、自動續辦／委任配額、重置單回合軍務旗標。 */
export function advanceMilitaryProductionTurn(state: GameState): GameState {
  let working = state;
  const newCities = { ...state.cities };
  let newLogs = state.logs;

  for (const city of Object.values(state.cities)) {
    const wh = ensureCityWarehouse(city);
    const jobs = { ...(city.militaryJobs ?? {}) };
    const jobsToRepeat: Array<{ kind: MilitaryJobKind; generalId: string; targetStock?: number }> = [];
    let whChanged = !city.warehouse;
    let jobsChanged = false;

    for (const kind of ['bows', 'siegeEngines', 'warships'] as MilitaryJobKind[]) {
      const job = jobs[kind];
      if (!job) continue;
      const gen = working.generals[job.generalId];
      if (!gen || gen.status !== 'active' || gen.factionId !== city.factionId || gen.cityId !== city.id) {
        delete jobs[kind];
        jobsChanged = true;
        newLogs = appendLog(
          newLogs,
          makeLog(
            state.year,
            state.season,
            `「${city.name}」【${MILITARY_ORDER_LABELS[kind]}】因督造武將離去而中斷。`,
            'info'
          )
        );
        continue;
      }

      const nextRem = job.remainingTurns - 1;
      if (nextRem <= 0) {
        const stockKey = ORDER_TO_STOCK_KEY[kind];
        wh[stockKey] = wh[stockKey] + job.expectedOutput;
        whChanged = true;
        delete jobs[kind];
        jobsChanged = true;
        // H3：僅「重複產生件」不發 CP；下單時勾選自動重複的首件仍發 CP。
        const isRepeat = Boolean(job.isRepeatJob);
        const cpReward = isRepeat ? 0 : kind === 'bows' ? 6 : kind === 'warships' ? 8 : 10;
        const prevF = working.factions[city.factionId];
        if (prevF && cpReward > 0) {
          working = grantFactionCulturePoints(working, city.factionId, cpReward);
        }
        const cpNote = cpReward > 0 ? `（勢力文化點 +${cpReward}）` : '';
        newLogs = appendLog(
          newLogs,
          makeLog(
            state.year,
            state.season,
            `「${city.name}」【${MILITARY_ORDER_LABELS[kind]}】完工！「${gen.name}」督造產出 ${job.expectedOutput.toLocaleString()} ${MILITARY_ORDER_UNITS[kind]} 入庫${cpNote}。`,
            'milestone'
          )
        );
        if (job.autoRepeat) {
          const curStock = wh[stockKey];
          if (job.targetStock === undefined || curStock < job.targetStock) {
            jobsToRepeat.push({ kind, generalId: job.generalId, targetStock: job.targetStock });
          }
        }
      } else {
        jobs[kind] = { ...job, remainingTurns: nextRem };
        jobsChanged = true;
      }
    }

    newCities[city.id] = {
      ...city,
      warehouse: whChanged ? wh : city.warehouse,
      militaryJobs: jobsChanged ? jobs : city.militaryJobs,
      militaryDoneThisTurn: {},
    };

    if (jobsToRepeat.length > 0) {
      working = { ...working, cities: newCities, logs: newLogs };
      for (const rep of jobsToRepeat) {
        const res = executeMilitaryOrder(working, city.id, rep.kind, rep.generalId, {
          autoRepeat: true,
          targetStock: rep.targetStock,
          isRepeatJob: true,
        });
        if (res.ok) {
          working = res.state;
          newCities[city.id] = working.cities[city.id];
          newLogs = working.logs;
        }
      }
    }
  }

  working = { ...working, cities: newCities, logs: newLogs };

  // 自動配額（已啟用 militaryAutoQuota 的己方城市）
  for (const city of Object.values(working.cities)) {
    const q = city.militaryAutoQuota;
    if (!q?.enabled) continue;
    const wh = ensureCityWarehouse(city);
    const findIdle = () =>
      Object.values(working.generals).find(
        (g) =>
          g.status === 'active' &&
          g.factionId === city.factionId &&
          g.cityId === city.id &&
          !isGeneralAssignedElsewhere(working, g.id)
      );

    const tryOrder = (kind: MilitaryOrderKind, target: number) => {
      const stockKey = ORDER_TO_STOCK_KEY[kind];
      if (wh[stockKey] >= target) return;
      const idle = findIdle();
      if (!idle) return;
      const res = executeMilitaryOrder(working, city.id, kind, idle.id);
      if (res.ok) working = res.state;
    };

    tryOrder('conscript', q.targetSoldiers);
    tryOrder('horses', q.targetHorses);
    tryOrder('elephants', q.targetElephants);
    tryOrder('bows', q.targetBows);
    tryOrder('siegeEngines', q.targetSiegeEngines);
    tryOrder('warships', q.targetWarships);
  }

  return working;
}

/* ------------------------------------------------------------------ */
/* 3. 城市市集商貿（軍糧／5 種軍備／28 種特產；嚴禁寶物買賣）            */
/* ------------------------------------------------------------------ */

export interface MarketItemEntry {
  kind: 'food' | 'horses' | 'elephants' | 'bows' | 'siegeEngines' | 'warships' | 'specialty';
  specialtyId?: SpecialtyId;
  label: string;
  unit: string;
  stock: number;
  buyPrice: number;
  sellPrice: number;
  available: boolean;
  reason?: string;
}

export const SEASON_FOOD_PRICE: Record<Season, number> = {
  spring: 1.15,
  summer: 1.1,
  autumn: 0.72,
  winter: 1.32,
};

export const BASE_FOOD_BUY_PRICE = 0.45;
export const BASE_FOOD_SELL_PRICE = 0.32;

const SEASON_FOOD_PRICE_LABELS: Record<Season, string> = {
  spring: '春荒青黃不接',
  summer: '夏季平穩',
  autumn: '秋收新穀',
  winter: '寒冬運糧',
};

const FOOD_PRICE_SOURCE_LABELS: Record<string, string> = {
  'SE-01': '五穀豐登',
  'SE-02': '草原白災',
  'SE-07': '重稅民變',
  'SE-08': '邊境疫病',
};

export interface GrainPriceFactor {
  label: string;
  multiplier: number;
}

export interface CityGrainPriceInfo {
  buyPrice: number;
  sellPrice: number;
  totalMultiplier: number;
  factors: GrainPriceFactor[];
}

/**
 * L15：糧價基底乘數（季節 × 天災／豐收 × 勢力事件 × 戰亂），不含供需浮動。
 * 供需浮動只取決於當季累計淨量，與戰亂掃描無關；分段計價每段重算整張
 * 價目表會對全軍做一次 O(部隊數) 掃描，故基底只算一次、每段只重算供需。
 */
function getCityGrainBaseMultiplier(
  state: GameState,
  cityId: string
): { base: number; factors: GrainPriceFactor[] } {
  const city = state.cities[cityId];
  const seasonMult = SEASON_FOOD_PRICE[state.season];
  const factors: GrainPriceFactor[] = [
    { label: SEASON_FOOD_PRICE_LABELS[state.season], multiplier: seasonMult },
  ];

  // 1. 全歐亞季節糧市天災／豐收事件
  const grainEvent = state.market?.grainEvent;
  const grainEventMult = grainEvent ? grainEvent.priceMultiplier : 1;
  if (grainEvent) {
    factors.push({ label: grainEvent.title, multiplier: grainEvent.priceMultiplier });
  }

  // 2. 勢力級災情／事件（依 source 去重，同來源取絕對值最大者）
  let eventModSum = 0;
  if (city) {
    const faction = state.factions[city.factionId];
    const dedup = new Map<string, number>();
    for (const m of faction?.modifiers ?? []) {
      if (m.kind !== 'foodPrice') continue;
      if (m.untilTurn !== null && state.turn >= m.untilTurn) continue;
      const prev = dedup.get(m.source);
      if (prev === undefined || Math.abs(m.value) > Math.abs(prev)) {
        dedup.set(m.source, m.value);
      }
    }
    for (const [source, val] of dedup.entries()) {
      eventModSum += val;
      factors.push({
        label: FOOD_PRICE_SOURCE_LABELS[source] ?? source,
        multiplier: Math.round((1 + val) * 100) / 100,
      });
    }
  }
  const eventModMult = Math.max(0.6, Math.min(2.0, 1 + eventModSum));

  // 3. 戰亂／圍城行情
  let warMult = 1;
  if (city) {
    const myFactionId = city.factionId;
    const isAtWarWith = (otherFactionId: string): boolean => {
      if (otherFactionId === myFactionId) return false;
      const key = [myFactionId, otherFactionId].sort().join('|');
      return state.relations?.[key]?.status === 'war';
    };
    const enemyNearby = Object.values(state.units).some(
      (u) =>
        u.type !== 'worker' &&
        u.strength > 0 &&
        isAtWarWith(u.factionId) &&
        hexDistance({ col: u.col, row: u.row }, { col: city.col, row: city.row }) <= 3
    );
    if (enemyNearby) {
      warMult = 1.25;
      factors.push({ label: '敵軍壓境搶糧', multiplier: 1.25 });
    } else {
      const aliveFactions = new Set(Object.values(state.cities).map((c) => c.factionId));
      const factionAtWar = Object.values(state.factions).some(
        (f) => f.id !== myFactionId && aliveFactions.has(f.id) && isAtWarWith(f.id)
      );
      if (factionAtWar) {
        warMult = 1.12;
        factors.push({ label: '戰時軍需徵糧', multiplier: 1.12 });
      }
    }
  }

  return { base: seasonMult * grainEventMult * eventModMult * warMult, factors };
}

/** 供需浮動乘數（單城當季累計淨量每 1,000 石 ±8%，夾 0.72–1.45）。 */
function supplyDemandMultiplier(netBought: number): number {
  return clamp(Math.round((1 + (netBought / 1000) * 0.08) * 100) / 100, 0.72, 1.45);
}

/** 由總乘數算買／賣單價（與 getCityGrainPriceInfo 同一口徑）。 */
function grainPricesFromMultiplier(totalMultiplier: number): { buyPrice: number; sellPrice: number } {
  const buyPrice = Math.max(0.1, Math.round(BASE_FOOD_BUY_PRICE * totalMultiplier * 100) / 100);
  const sellPrice = Math.max(
    0.06,
    Math.min(
      Math.round((buyPrice - 0.04) * 100) / 100,
      Math.round(BASE_FOOD_SELL_PRICE * totalMultiplier * 100) / 100
    )
  );
  return { buyPrice, sellPrice };
}

export function getCityGrainPriceInfo(
  state: GameState,
  cityId: string,
  /**
   * 當季累計淨買量覆寫（H2 分段計價用）：分段估算時以每段起點的累計淨量
   * 計價，而非市集存檔的目前淨量；未傳時讀市集現況。
   */
  netBoughtOverride?: number
): CityGrainPriceInfo {
  const city = state.cities[cityId];
  const { base, factors } = getCityGrainBaseMultiplier(state, cityId);

  // 4. 單城當季供需浮動（買越多價越高、賣越多價越低）
  const netBought =
    netBoughtOverride ??
    (city && city.marketStock?.seasonKey === currentSeasonKey(state)
      ? (city.marketStock.foodNetBought ?? 0)
      : 0);
  const supplyDemandMult = supplyDemandMultiplier(netBought);
  if (Math.abs(supplyDemandMult - 1) >= 0.02) {
    factors.push({
      label: supplyDemandMult > 1 ? '本城搶購抬價' : '本城拋售壓價',
      multiplier: supplyDemandMult,
    });
  }

  const totalMultiplier =
    Math.round(Math.max(0.45, Math.min(2.6, base * supplyDemandMult)) * 100) / 100;
  const { buyPrice, sellPrice } = grainPricesFromMultiplier(totalMultiplier);

  return { buyPrice, sellPrice, totalMultiplier, factors };
}

export interface SegmentedFoodTradeSegment {
  qty: number;
  unitPrice: number;
  total: number;
}

export interface SegmentedFoodTradeEstimate {
  action: 'buy' | 'sell';
  qty: number;
  total: number;
  avgUnitPrice: number;
  segments: SegmentedFoodTradeSegment[];
}

/**
 * 分段計價估算（H2：秋買冬賣套利，使用者決定 2027-01-01）：
 * 單筆糧食買賣按 1,000 石分段，每段結算後供需浮動立即反映在下一段；
 * 分段以當季累計淨量對齊（非每筆交易重設），跨季重設不變；
 * 買賣皆適用；僅糧食有供需浮動，其他品項價格固定、不分段。
 * 段內單價取該段起點累計淨量的市價，每段四捨五入取整。
 */
export function estimateSegmentedFoodTrade(
  state: GameState,
  cityId: string,
  action: 'buy' | 'sell',
  qty: number
): SegmentedFoodTradeEstimate {
  const city = state.cities[cityId];
  const startNet =
    city && city.marketStock?.seasonKey === currentSeasonKey(state)
      ? (city.marketStock.foodNetBought ?? 0)
      : 0;
  const segments: SegmentedFoodTradeSegment[] = [];
  let remaining = Math.max(0, Math.floor(qty));
  let runningNet = startNet;
  // L15：基底乘數（季節／事件／戰亂）整筆只算一次——每段只差供需浮動，
  // 不必每段重掃全軍算戰亂行情。
  const { base } = getCityGrainBaseMultiplier(state, cityId);
  while (remaining > 0) {
    // 下一個 1,000 石整數邊界：買入向上、賣出向下，與當季累計淨量對齊。
    const nextBoundary =
      action === 'buy'
        ? (Math.floor(runningNet / 1000) + 1) * 1000
        : Math.floor((runningNet - 1) / 1000) * 1000;
    const chunk = Math.min(remaining, Math.abs(nextBoundary - runningNet));
    if (chunk <= 0) break;
    const totalMultiplier =
      Math.round(Math.max(0.45, Math.min(2.6, base * supplyDemandMultiplier(runningNet))) * 100) / 100;
    const { buyPrice, sellPrice } = grainPricesFromMultiplier(totalMultiplier);
    const unitPrice = action === 'buy' ? buyPrice : sellPrice;
    segments.push({ qty: chunk, unitPrice, total: Math.round(unitPrice * chunk) });
    runningNet += action === 'buy' ? chunk : -chunk;
    remaining -= chunk;
  }
  const total = segments.reduce((s, seg) => s + seg.total, 0);
  const cleanQty = Math.max(0, Math.floor(qty));
  return {
    action,
    qty: cleanQty,
    total,
    avgUnitPrice: cleanQty > 0 ? Math.round((total / cleanQty) * 100) / 100 : 0,
    segments,
  };
}

function currentSeasonKey(state: GameState): string {
  return `${state.year}_${state.season}`;
}

function getLinkedCultures(state: GameState, city: City): Set<CultureId> {
  const cultures = new Set<CultureId>([city.culture]);
  for (const cv of Object.values(state.caravans)) {
    if (cv.factionId !== city.factionId) continue;
    const other =
      cv.homeCityId === city.id
        ? state.cities[cv.targetCityId]
        : cv.targetCityId === city.id
          ? state.cities[cv.homeCityId]
          : undefined;
    if (other) cultures.add(other.culture);
  }
  for (const other of Object.values(state.cities)) {
    if (other.id === city.id) continue;
    if (other.factionId === city.factionId) cultures.add(other.culture);
  }
  return cultures;
}

export function ensureCityMarketStock(state: GameState, cityId: string): CityMarketStock {
  const city = state.cities[cityId]!;
  const sk = currentSeasonKey(state);
  if (city.marketStock && city.marketStock.seasonKey === sk) {
    return city.marketStock;
  }
  const linked = getLinkedCultures(state, city);
  const isPort = isPortOrRiverCity(state, cityId);
  const hasElephantLink = linked.has('indian') || linked.has('southeast');
  const s = Math.max(1, city.scale);
  const specialties: Partial<Record<SpecialtyId, number>> = {
    [city.specialtyId]: 3 + s,
  };
  if (linked.has('mongol')) {
    specialties.warhorses = 2 + Math.floor(s / 2);
    specialties.steppe_dairy = 2;
  }
  if (linked.has('north_chinese') || linked.has('islamic')) {
    specialties.iron_weapons = 2;
    specialties.damascus_steel = linked.has('islamic') ? 2 : 1;
    if (linked.has('islamic')) specialties.arabian_steed = 2;
  }
  if (linked.has('south_chinese')) {
    specialties.silk_porcelain = 2;
    specialties.jingdezhen_porcelain = 2;
  }
  if (hasElephantLink) {
    specialties.southeast_ivory = 2;
    specialties.southeast_agarwood = 2;
    specialties.indian_gems = 2;
  }
  if (linked.has('korean')) specialties.korean_celadon = 2;
  if (linked.has('japanese')) {
    specialties.japanese_lacquer = 2;
    specialties.japanese_katana = 2;
  }
  if (linked.has('west_european') || linked.has('byzantine')) {
    specialties.venetian_glass = 2;
    specialties.european_wool = 2;
  }
  if (linked.has('egyptian') || linked.has('islamic')) {
    specialties.nile_linen = 2;
  }
  if (linked.has('north_european')) {
    specialties.norwegian_cod = 2;
  }
  if (linked.has('east_european') || linked.has('byzantine')) {
    specialties.caucasian_wine = 2;
  }

  // Sprint 3：道路連通的野外特產自動入市集（輕量 BFS ≤ 15 格，不引進循環依賴）
  {
    const startKey = hexKey(city.col, city.row);
    const visited = new Set<string>([startKey]);
    const queue: Array<{ col: number; row: number; dist: number }> = [
      { col: city.col, row: city.row, dist: 0 },
    ];
    for (let head = 0; head < queue.length && visited.size < 250; head++) {
      const cur = queue[head];
      if (cur.dist >= 15) continue;
      for (const nb of getNeighbors(cur.col, cur.row, state.mapCols, state.mapRows)) {
        const nk = hexKey(nb.col, nb.row);
        if (visited.has(nk)) continue;
        const nt = state.tiles[nk];
        if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') continue;
        if (nt.ownerFactionId && nt.ownerFactionId !== city.factionId) continue;
        if (!nt.hasRoad && !nt.cityId) continue;
        visited.add(nk);
        if (nt.resourceSpecialtyId && !nt.cityId && nt.hasRoad) {
          specialties[nt.resourceSpecialtyId] = Math.max(
            specialties[nt.resourceSpecialtyId] ?? 0,
            2
          );
        }
        queue.push({ col: nb.col, row: nb.row, dist: cur.dist + 1 });
      }
    }
  }

  return {
    seasonKey: sk,
    food: Math.max(200, Math.round((800 + s * 350) * (state.market?.grainEvent?.stockMultiplier ?? 1))),
    horses: (linked.has('mongol') || linked.has('islamic') ? 900 : 400) + s * 120,
    elephants: hasElephantLink ? 60 + s * 15 : 0,
    bows: 600 + s * 220,
    siegeEngines: s >= 2 ? 6 + s * 2 : 0,
    warships: isPort ? 4 + s * 2 : 0,
    specialties,
  };
}

export function getCityMarketCatalog(state: GameState, cityId: string): MarketItemEntry[] {
  const city = state.cities[cityId];
  if (!city) return [];
  const stock = ensureCityMarketStock(state, cityId);
  const grainInfo = getCityGrainPriceInfo(state, cityId);
  const isPort = isPortOrRiverCity(state, cityId);

  const items: MarketItemEntry[] = [
    {
      kind: 'food',
      label: '軍糧',
      unit: '石',
      stock: stock.food,
      buyPrice: grainInfo.buyPrice,
      sellPrice: grainInfo.sellPrice,
      available: stock.food > 0,
    },
    {
      kind: 'horses',
      label: '戰馬',
      unit: '匹',
      stock: stock.horses,
      buyPrice: city.culture === 'mongol' ? 0.35 : 0.55,
      sellPrice: 0.24,
      available: stock.horses > 0,
    },
    {
      kind: 'elephants',
      label: '戰象',
      unit: '頭',
      stock: stock.elephants,
      buyPrice: ELEPHANT_CULTURES.has(city.culture) ? 6 : 11,
      sellPrice: 4,
      available: stock.elephants > 0,
      reason: stock.elephants <= 0 ? '須連結印度／東南亞商路方可購得戰象' : undefined,
    },
    {
      kind: 'bows',
      label: '弓弩',
      unit: '張',
      stock: stock.bows,
      buyPrice: 0.32,
      sellPrice: 0.16,
      available: stock.bows > 0,
    },
    {
      kind: 'siegeEngines',
      label: '攻城器械',
      unit: '台',
      stock: stock.siegeEngines,
      buyPrice: 55,
      sellPrice: 28,
      available: stock.siegeEngines > 0,
      reason: stock.siegeEngines <= 0 ? '需規模 Lv.2 以上市場' : undefined,
    },
    {
      kind: 'warships',
      label: '戰艦',
      unit: '艘',
      stock: stock.warships,
      buyPrice: 70,
      sellPrice: 35,
      available: isPort && stock.warships > 0,
      reason: !isPort ? '僅限臨海／臨大河港口城' : undefined,
    },
  ];

  for (const [sid, qty] of Object.entries(stock.specialties) as Array<[SpecialtyId, number]>) {
    const info = SPECIALTIES[sid];
    if (!info) continue;
    items.push({
      kind: 'specialty',
      specialtyId: sid,
      label: info.name,
      unit: '批',
      stock: qty,
      buyPrice: sid === city.specialtyId ? 90 : 140,
      sellPrice: sid === city.specialtyId ? 55 : 95,
      available: qty > 0,
    });
  }

  return items;
}

export function tradeCityMarket(
  state: GameState,
  cityId: string,
  params: {
    action: 'buy' | 'sell';
    kind: MarketItemEntry['kind'];
    specialtyId?: SpecialtyId;
    quantity: number;
  }
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到勢力。' };
  const qty = Math.floor(params.quantity);
  if (qty <= 0) return { state, ok: false, error: '交易數量必須大於 0。' };

  const catalog = getCityMarketCatalog(state, cityId);
  const entry = catalog.find(
    (e) =>
      e.kind === params.kind &&
      (params.kind !== 'specialty' || e.specialtyId === params.specialtyId)
  );
  if (!entry) return { state, ok: false, error: '市集無此品項（寶物不參與買賣）。' };

  const stock = { ...ensureCityMarketStock(state, cityId), specialties: { ...ensureCityMarketStock(state, cityId).specialties } };
  const wh = ensureCityWarehouse(city);
  let nextGold = faction.gold;
  let nextFood = faction.food;

  if (params.action === 'buy') {
    if (!entry.available || entry.stock < qty) {
      return { state, ok: false, error: `${entry.label}市場存貨不足（餘 ${entry.stock} ${entry.unit}）。` };
    }
    // H2：糧食按 1,000 石分段計價（每段結算後浮動立即反映在下一段）；
    // 其他品項價格固定，維持整筆計價。
    const foodEstimate =
      params.kind === 'food' ? estimateSegmentedFoodTrade(state, cityId, 'buy', qty) : null;
    const cost = foodEstimate ? foodEstimate.total : Math.ceil(entry.buyPrice * qty);
    if (nextGold < cost) return { state, ok: false, error: `國庫資金不足（需金 ${cost}）。` };
    nextGold -= cost;
    if (params.kind === 'food') {
      nextFood += qty;
      stock.food -= qty;
      stock.foodNetBought = (stock.foodNetBought ?? 0) + qty;
    } else if (params.kind === 'specialty' && params.specialtyId) {
      wh.specialties[params.specialtyId] = (wh.specialties[params.specialtyId] ?? 0) + qty;
      stock.specialties[params.specialtyId] = Math.max(0, (stock.specialties[params.specialtyId] ?? 0) - qty);
    } else if (params.kind !== 'specialty') {
      wh[params.kind] += qty;
      stock[params.kind] -= qty;
    }
    return {
      ok: true,
      state: {
        ...state,
        factions: { ...state.factions, [faction.id]: { ...faction, gold: nextGold, food: nextFood } },
        cities: { ...state.cities, [cityId]: { ...city, warehouse: wh, marketStock: stock } },
        logs: appendLog(
          state.logs,
          makeLog(
            state.year,
            state.season,
            `「${city.name}」市集購入 ${entry.label} ×${qty} ${entry.unit}（金 -${cost}${foodEstimate && foodEstimate.segments.length > 1 ? `，分段均價 ${foodEstimate.avgUnitPrice} 金/石` : ''}）。`,
            'trade'
          )
        ),
      },
    };
  }

  // sell（H2：糧食賣出亦分段計價；先估價再扣量，估價不足 1 金直接拒絕）
  const foodSellEstimate =
    params.kind === 'food' ? estimateSegmentedFoodTrade(state, cityId, 'sell', qty) : null;
  if (params.kind === 'food') {
    if (nextFood < qty) return { state, ok: false, error: '國庫軍糧不足。' };
    nextFood -= qty;
    stock.food += qty;
    stock.foodNetBought = (stock.foodNetBought ?? 0) - qty;
  } else if (params.kind === 'specialty' && params.specialtyId) {
    const owned = wh.specialties[params.specialtyId] ?? 0;
    if (owned < qty) return { state, ok: false, error: `倉庫「${entry.label}」數量不足。` };
    if (owned === qty) delete wh.specialties[params.specialtyId];
    else wh.specialties[params.specialtyId] = owned - qty;
    stock.specialties[params.specialtyId] = (stock.specialties[params.specialtyId] ?? 0) + qty;
  } else if (params.kind !== 'specialty') {
    if (wh[params.kind] < qty) return { state, ok: false, error: `倉庫「${entry.label}」數量不足。` };
    wh[params.kind] -= qty;
    stock[params.kind] += qty;
  }
  const revenue = foodSellEstimate ? foodSellEstimate.total : Math.floor(entry.sellPrice * qty);
  if (revenue <= 0) {
    return { state, ok: false, error: '賣出數量過少，不足以換得 1 金。' };
  }
  nextGold += revenue;
  return {
    ok: true,
    state: {
      ...state,
      factions: { ...state.factions, [faction.id]: { ...faction, gold: nextGold, food: nextFood } },
      cities: { ...state.cities, [cityId]: { ...city, warehouse: wh, marketStock: stock } },
      logs: appendLog(
        state.logs,
        makeLog(
          state.year,
          state.season,
          `「${city.name}」市集售出 ${entry.label} ×${qty} ${entry.unit}（金 +${revenue}${foodSellEstimate && foodSellEstimate.segments.length > 1 ? `，分段均價 ${foodSellEstimate.avgUnitPrice} 金/石` : ''}）。`,
          'trade'
        )
      ),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 4. 同勢力輜重運兵輸送隊                                              */
/* ------------------------------------------------------------------ */

export function getConvoyCapacity(state: GameState, generalId: string): number {
  const gen = state.generals[generalId];
  if (!gen) return 0;
  const stats = getEffectiveStatsLocal(state, gen);
  return Math.max(1500, Math.round((stats.leadership + stats.politics) * 55));
}

export function getCargoWeight(cargo: SupplyCargo): number {
  const specCount = Object.values(cargo.specialties ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  return (
    cargo.soldiers +
    cargo.horses +
    cargo.elephants * 10 +
    cargo.bows +
    cargo.siegeEngines * 80 +
    cargo.warships * 120 +
    Math.round(cargo.food * 0.5) +
    Math.round(cargo.gold * 0.25) +
    specCount * 200
  );
}

export function hasAnyCargo(cargo: SupplyCargo): boolean {
  return (
    cargo.gold > 0 ||
    cargo.food > 0 ||
    cargo.soldiers > 0 ||
    cargo.horses > 0 ||
    cargo.elephants > 0 ||
    cargo.bows > 0 ||
    cargo.siegeEngines > 0 ||
    cargo.warships > 0 ||
    Object.values(cargo.specialties ?? {}).some((v) => (v ?? 0) > 0)
  );
}

export function dispatchSupplyConvoy(
  state: GameState,
  params: {
    originCityId: string;
    targetCityId: string;
    generalId: string;
    cargo: SupplyCargo;
    afterArrival: 'stay' | 'return';
    recurring?: boolean;
  }
): ActionResult {
  const origin = state.cities[params.originCityId];
  const target = state.cities[params.targetCityId];
  if (!origin || !target) return { state, ok: false, error: '找不到出發或目標都市。' };
  if (origin.id === target.id) return { state, ok: false, error: '目標都市不能與出發城相同。' };
  if (origin.factionId !== target.factionId) {
    return { state, ok: false, error: '僅能輸送至同勢力所屬都市。' };
  }
  const faction = state.factions[origin.factionId];
  const gen = state.generals[params.generalId];
  if (
    !faction ||
    !gen ||
    gen.status !== 'active' ||
    gen.factionId !== origin.factionId ||
    gen.cityId !== origin.id
  ) {
    return { state, ok: false, error: '須指派駐紮於出發城的閒置武將押運。' };
  }
  if (isGeneralAssignedElsewhere(state, gen.id)) {
    return { state, ok: false, error: `「${gen.name}」目前已有其他職務，無法押運。` };
  }
  if (!hasAnyCargo(params.cargo)) {
    return { state, ok: false, error: '請至少裝載一項物資。' };
  }

  const wh = ensureCityWarehouse(origin);
  const c = params.cargo;
  if (faction.gold < c.gold || faction.food < c.food) {
    return { state, ok: false, error: '國庫金錢或軍糧不足。' };
  }
  if (
    wh.soldiers < c.soldiers ||
    wh.horses < c.horses ||
    wh.elephants < c.elephants ||
    wh.bows < c.bows ||
    wh.siegeEngines < c.siegeEngines ||
    wh.warships < c.warships
  ) {
    return { state, ok: false, error: '出發城倉庫軍備不足。' };
  }
  for (const [sid, qty] of Object.entries(c.specialties ?? {}) as Array<[SpecialtyId, number]>) {
    if ((qty ?? 0) > (wh.specialties[sid] ?? 0)) {
      return { state, ok: false, error: `倉庫特產「${SPECIALTIES[sid]?.name ?? sid}」不足。` };
    }
  }

  const capacity = getConvoyCapacity(state, gen.id);
  const weight = getCargoWeight(c);
  if (weight > capacity) {
    return {
      state,
      ok: false,
      error: `超過「${gen.name}」押運上限（${weight.toLocaleString()} / ${capacity.toLocaleString()}）。`,
    };
  }

  const isNaval = c.warships > 0 && isPortOrRiverCity(state, origin.id) && isPortOrRiverCity(state, target.id);
  const path = findBestPath(
    state,
    { col: origin.col, row: origin.row },
    { col: target.col, row: target.row }
  );
  if (!path || path.length === 0) {
    return { state, ok: false, error: '找不到可行軍的輸送路線。' };
  }

  const nextWh: CityWarehouse = {
    soldiers: wh.soldiers - c.soldiers,
    horses: wh.horses - c.horses,
    elephants: wh.elephants - c.elephants,
    bows: wh.bows - c.bows,
    siegeEngines: wh.siegeEngines - c.siegeEngines,
    warships: wh.warships - c.warships,
    specialties: { ...wh.specialties },
  };
  for (const [sid, qty] of Object.entries(c.specialties ?? {}) as Array<[SpecialtyId, number]>) {
    const rem = (nextWh.specialties[sid] ?? 0) - (qty ?? 0);
    if (rem <= 0) delete nextWh.specialties[sid];
    else nextWh.specialties[sid] = rem;
  }

  const speed = c.siegeEngines > 0 ? 3 : c.soldiers > 0 || c.elephants > 0 ? 4 : 6;
  const convoyId = `convoy_${state.turn}_${logisticsSeq++}`;
  const convoy: SupplyConvoy = {
    id: convoyId,
    name: `${origin.name}→${target.name} 輜重隊`,
    factionId: faction.id,
    generalId: gen.id,
    originCityId: origin.id,
    targetCityId: target.id,
    col: origin.col,
    row: origin.row,
    direction: 'outbound',
    afterArrival: params.recurring ? 'return' : params.afterArrival,
    recurring: Boolean(params.recurring),
    recurringTemplate: params.recurring ? { ...c, specialties: { ...(c.specialties ?? {}) } } : undefined,
    cargo: { ...c, specialties: { ...(c.specialties ?? {}) } },
    path,
    pathIndex: 0,
    speed,
    isNaval,
  };

  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: { ...faction, gold: faction.gold - c.gold, food: faction.food - c.food },
      },
      cities: {
        ...state.cities,
        [origin.id]: { ...origin, warehouse: nextWh },
      },
      supplyConvoys: {
        ...(state.supplyConvoys ?? {}),
        [convoyId]: convoy,
      },
      logs: appendLog(
        state.logs,
        makeLog(
          state.year,
          state.season,
          `「${gen.name}」率領輜重隊自「${origin.name}」啟程運往「${target.name}」（速度 ${speed}，路線 ${path.length} 格）。`,
          'trade'
        )
      ),
    },
  };
}

function findNearestOwnCity(
  state: GameState,
  factionId: string,
  pos: { col: number; row: number }
): City | undefined {
  let best: City | undefined;
  let bestDist = Infinity;
  for (const c of Object.values(state.cities)) {
    if (c.factionId !== factionId) continue;
    const d = hexDistance(pos, c);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function depositCargoToCity(
  state: GameState,
  cityId: string,
  cargo: SupplyCargo,
  expectedFactionId?: string
): GameState {
  const city = state.cities[cityId];
  if (!city) return state;
  if (expectedFactionId && city.factionId !== expectedFactionId) return state;
  const faction = state.factions[city.factionId];
  const wh = ensureCityWarehouse(city);
  const nextSpecs = { ...wh.specialties };
  for (const [sid, qty] of Object.entries(cargo.specialties ?? {}) as Array<[SpecialtyId, number]>) {
    if ((qty ?? 0) > 0) nextSpecs[sid] = (nextSpecs[sid] ?? 0) + (qty ?? 0);
  }
  const nextWh: CityWarehouse = {
    soldiers: wh.soldiers + cargo.soldiers,
    horses: wh.horses + cargo.horses,
    elephants: wh.elephants + cargo.elephants,
    bows: wh.bows + cargo.bows,
    siegeEngines: wh.siegeEngines + cargo.siegeEngines,
    warships: wh.warships + cargo.warships,
    specialties: nextSpecs,
  };
  return {
    ...state,
    factions: faction
      ? {
          ...state.factions,
          [faction.id]: {
            ...faction,
            gold: faction.gold + cargo.gold,
            food: faction.food + cargo.food,
          },
        }
      : state.factions,
    cities: {
      ...state.cities,
      [cityId]: { ...city, warehouse: nextWh },
    },
  };
}

export function cancelSupplyConvoy(state: GameState, convoyId: string): ActionResult {
  const convoy = state.supplyConvoys?.[convoyId];
  if (!convoy) return { state, ok: false, error: '找不到指定的輸送隊。' };
  const returnCity =
    state.cities[convoy.originCityId]?.factionId === convoy.factionId
      ? state.cities[convoy.originCityId]
      : Object.values(state.cities).find((c) => c.factionId === convoy.factionId);
  let nextState = state;
  if (returnCity) {
    nextState = depositCargoToCity(nextState, returnCity.id, convoy.cargo);
    if (nextState.generals[convoy.generalId]) {
      nextState = {
        ...nextState,
        generals: {
          ...nextState.generals,
          [convoy.generalId]: {
            ...nextState.generals[convoy.generalId],
            cityId: returnCity.id,
          },
        },
      };
    }
  }
  const nextConvoys = { ...(nextState.supplyConvoys ?? {}) };
  delete nextConvoys[convoyId];
  return {
    ok: true,
    state: {
      ...nextState,
      supplyConvoys: nextConvoys,
      logs: appendLog(
        nextState.logs,
        makeLog(state.year, state.season, `已撤銷「${convoy.name}」，物資與押運武將已返還。`, 'info')
      ),
    },
  };
}

export function interceptSupplyConvoy(
  state: GameState,
  attackerUnitId: string,
  convoyId: string
): ActionResult {
  const attacker = state.units[attackerUnitId];
  const convoy = state.supplyConvoys?.[convoyId];
  if (!attacker || !convoy) return { state, ok: false, error: '找不到部隊或輸送隊。' };
  if (attacker.type === 'worker' || !isHostileForRaid(state, attacker.factionId, convoy.factionId)) {
    return { state, ok: false, error: '無法攔截此輸送隊。' };
  }

  const c = convoy.cargo;
  const lootSpecs: Partial<Record<SpecialtyId, number>> = {};
  for (const [sid, qty] of Object.entries(c.specialties ?? {}) as Array<[SpecialtyId, number]>) {
    const lootQty = Math.floor((qty ?? 0) * CONVOY_RAID_LOOT_RATIO);
    if (lootQty > 0) lootSpecs[sid] = lootQty;
  }
  const lootCargo: SupplyCargo = {
    gold: Math.floor(c.gold * CONVOY_RAID_LOOT_RATIO),
    food: Math.floor(c.food * CONVOY_RAID_LOOT_RATIO),
    soldiers: 0,
    horses: Math.floor(c.horses * CONVOY_RAID_LOOT_RATIO),
    elephants: Math.floor(c.elephants * CONVOY_RAID_LOOT_RATIO),
    bows: Math.floor(c.bows * CONVOY_RAID_LOOT_RATIO),
    siegeEngines: Math.floor(c.siegeEngines * CONVOY_RAID_LOOT_RATIO),
    warships: Math.floor(c.warships * CONVOY_RAID_LOOT_RATIO),
    specialties: lootSpecs,
  };

  const attackerHome =
    state.cities[attacker.homeCityId]?.factionId === attacker.factionId
      ? state.cities[attacker.homeCityId]
      : Object.values(state.cities).find((ct) => ct.factionId === attacker.factionId);

  let nextState = attackerHome ? depositCargoToCity(state, attackerHome.id, lootCargo) : state;

  // 押運武將逃回己方城
  const ownerFallback =
    nextState.cities[convoy.originCityId]?.factionId === convoy.factionId
      ? nextState.cities[convoy.originCityId]
      : Object.values(nextState.cities).find((ct) => ct.factionId === convoy.factionId);
  if (ownerFallback && nextState.generals[convoy.generalId]) {
    nextState = {
      ...nextState,
      generals: {
        ...nextState.generals,
        [convoy.generalId]: {
          ...nextState.generals[convoy.generalId],
          cityId: ownerFallback.id,
        },
      },
    };
  }

  const nextConvoys = { ...(nextState.supplyConvoys ?? {}) };
  delete nextConvoys[convoyId];

  const attackerFactionName = nextState.factions[attacker.factionId]?.name ?? attacker.factionId;
  return {
    ok: true,
    state: {
      ...nextState,
      supplyConvoys: nextConvoys,
      logs: appendLog(
        nextState.logs,
        makeLog(
          nextState.year,
          nextState.season,
          `奇襲劫糧！「${attackerFactionName}」部隊攔截了「${convoy.name}」，劫奪 60% 輜重（金 +${lootCargo.gold}、糧 +${lootCargo.food}、馬 +${lootCargo.horses}、弓 +${lootCargo.bows}、械 +${lootCargo.siegeEngines}）！`,
          'milestone'
        )
      ),
    },
  };
}

const EMPTY_CARGO: SupplyCargo = {
  gold: 0,
  food: 0,
  soldiers: 0,
  horses: 0,
  elephants: 0,
  bows: 0,
  siegeEngines: 0,
  warships: 0,
  specialties: {},
};

export function advanceSupplyConvoys(state: GameState): GameState {
  const convoys = state.supplyConvoys ?? {};
  const ids = Object.keys(convoys);
  if (ids.length === 0) return state;

  let working = state;
  for (const cid of ids) {
    const cv = working.supplyConvoys?.[cid];
    if (!cv) continue;

    // 目標城淪陷 → 自動轉向回最近己方城
    const activeTargetId =
      cv.direction === 'outbound' ? cv.targetCityId : cv.originCityId;
    const activeTarget = working.cities[activeTargetId];
    let cur = cv;
    if (!activeTarget || activeTarget.factionId !== cv.factionId) {
      const safeCity = findNearestOwnCity(working, cv.factionId, cv);
      if (!safeCity) {
        const nextConvoys = { ...(working.supplyConvoys ?? {}) };
        delete nextConvoys[cid];
        const fallbackAny = Object.values(working.cities)[0];
        const g = working.generals[cv.generalId];
        working = {
          ...working,
          supplyConvoys: nextConvoys,
          generals:
            g && g.status !== 'deceased'
              ? {
                  ...working.generals,
                  [g.id]: {
                    ...g,
                    factionId: null,
                    status: 'wandering',
                    role: 'wandering',
                    isRuler: false,
                    cityId: fallbackAny?.id ?? g.cityId,
                  },
                }
              : working.generals,
          logs: appendLog(
            working.logs,
            makeLog(working.year, working.season, `「${cv.name}」所屬勢力已覆滅，在途物資散佚。`, 'info')
          ),
        };
        continue;
      }
      const reroute = findBestPath(
        working,
        { col: cv.col, row: cv.row },
        { col: safeCity.col, row: safeCity.row }
      );
      if (reroute.length > 0) {
        cur = {
          ...cv,
          direction: 'returning',
          originCityId: safeCity.id,
          path: reroute,
          pathIndex: 0,
        };
        working = {
          ...working,
          supplyConvoys: { ...(working.supplyConvoys ?? {}), [cid]: cur },
          logs: appendLog(
            working.logs,
            makeLog(working.year, working.season, `「${cv.name}」目標城已易主，自動改道返往「${safeCity.name}」。`, 'info')
          ),
        };
      } else {
        // H8：無安全折返路徑時，不沿舊路送往敵城，直接退還物資至安全城並召回武將。
        const nextConvoys = { ...(working.supplyConvoys ?? {}) };
        delete nextConvoys[cid];
        working = { ...working, supplyConvoys: nextConvoys };
        if (hasAnyCargo(cv.cargo)) {
          working = depositCargoToCity(working, safeCity.id, cv.cargo, cv.factionId);
        }
        if (working.generals[cv.generalId]) {
          working = {
            ...working,
            generals: {
              ...working.generals,
              [cv.generalId]: { ...working.generals[cv.generalId], cityId: safeCity.id },
            },
          };
        }
        working = {
          ...working,
          logs: appendLog(
            working.logs,
            makeLog(working.year, working.season, `「${cv.name}」目標城已易主且無替代陸路，物資已直接退回「${safeCity.name}」。`, 'info')
          ),
        };
        continue;
      }
    }

    // 推進移動
    let idx = cur.pathIndex;
    const speedMult = getFactionCultureBonuses(working, cur.factionId).convoySpeedMult;
    let budget = cur.speed * speedMult;
    while (budget > 0 && idx < cur.path.length - 1) {
      const nextStep = cur.path[idx + 1];
      const tile = working.tiles[hexKey(nextStep.col, nextStep.row)];
      const stepCost = tile?.hasRoad ? 0.5 : 1;
      budget -= stepCost;
      idx++;
    }
    const pos = cur.path[idx] ?? { col: cur.col, row: cur.row };

    // 尚未抵達
    if (idx < cur.path.length - 1) {
      working = {
        ...working,
        supplyConvoys: {
          ...(working.supplyConvoys ?? {}),
          [cid]: { ...cur, col: pos.col, row: pos.row, pathIndex: idx },
        },
      };
      continue;
    }

    // 已抵達目的地
    if (cur.direction === 'outbound') {
      const destCity = working.cities[cur.targetCityId];
      if (!destCity || destCity.factionId !== cur.factionId) {
        // H8 防線：絕不把物資卸進敵方城市
        const safeCity = findNearestOwnCity(working, cur.factionId, cur);
        const nextConvoys = { ...(working.supplyConvoys ?? {}) };
        delete nextConvoys[cid];
        working = { ...working, supplyConvoys: nextConvoys };
        if (safeCity && hasAnyCargo(cur.cargo)) {
          working = depositCargoToCity(working, safeCity.id, cur.cargo, cur.factionId);
        }
        if (safeCity && working.generals[cur.generalId]) {
          working = {
            ...working,
            generals: {
              ...working.generals,
              [cur.generalId]: { ...working.generals[cur.generalId], cityId: safeCity.id },
            },
          };
        } else if (!safeCity) {
          const fallbackAny = Object.values(working.cities)[0];
          const g = working.generals[cur.generalId];
          working = {
            ...working,
            generals:
              g && g.status !== 'deceased'
                ? {
                    ...working.generals,
                    [g.id]: {
                      ...g,
                      factionId: null,
                      status: 'wandering',
                      role: 'wandering',
                      isRuler: false,
                      cityId: fallbackAny?.id ?? g.cityId,
                    },
                  }
                : working.generals,
            logs: appendLog(
              working.logs,
              makeLog(working.year, working.season, `「${cur.name}」抵達時勢力已覆滅，物資散佚。`, 'info')
            ),
          };
        }
        continue;
      }
      working = depositCargoToCity(working, cur.targetCityId, cur.cargo, cur.factionId);
      const tName = working.cities[cur.targetCityId]?.name ?? cur.targetCityId;
      working = {
        ...working,
        logs: appendLog(
          working.logs,
          makeLog(working.year, working.season, `「${cur.name}」順利抵達「${tName}」，物資已卸貨入庫！`, 'trade')
        ),
      };

      if (cur.afterArrival === 'return') {
        const retPath = [...cur.path].reverse();
        working = {
          ...working,
          supplyConvoys: {
            ...(working.supplyConvoys ?? {}),
            [cid]: {
              ...cur,
              direction: 'returning',
              cargo: { ...EMPTY_CARGO, specialties: {} },
              col: pos.col,
              row: pos.row,
              path: retPath,
              pathIndex: 0,
            },
          },
        };
      } else {
        // 押運武將留駐目標城
        const nextGen = working.generals[cur.generalId];
        const nextConvoys = { ...(working.supplyConvoys ?? {}) };
        delete nextConvoys[cid];
        working = {
          ...working,
          generals: nextGen
            ? {
                ...working.generals,
                [cur.generalId]: { ...nextGen, cityId: cur.targetCityId },
              }
            : working.generals,
          supplyConvoys: nextConvoys,
        };
      }
    } else {
      // returning 已回到出發城（若為易主折返，先把貨物退回己方安全城再解散車隊）
      const nextConvoys = { ...(working.supplyConvoys ?? {}) };
      delete nextConvoys[cid];
      working = { ...working, supplyConvoys: nextConvoys };
      const returnCity = working.cities[cur.originCityId];
      if (returnCity && returnCity.factionId === cur.factionId && hasAnyCargo(cur.cargo)) {
        working = depositCargoToCity(working, cur.originCityId, cur.cargo, cur.factionId);
        working = {
          ...working,
          logs: appendLog(
            working.logs,
            makeLog(working.year, working.season, `「${cur.name}」安全折返「${returnCity.name}」，所載物資已完整退回倉庫。`, 'trade')
          ),
        };
      }
      if (working.generals[cur.generalId]) {
        working = {
          ...working,
          generals: {
            ...working.generals,
            [cur.generalId]: { ...working.generals[cur.generalId], cityId: cur.originCityId },
          },
        };
      }
      if (cur.recurring && cur.recurringTemplate) {
        const redispatch = dispatchSupplyConvoy(working, {
          originCityId: cur.originCityId,
          targetCityId: cur.targetCityId,
          generalId: cur.generalId,
          cargo: cur.recurringTemplate,
          afterArrival: 'return',
          recurring: true,
        });
        if (redispatch.ok) working = redispatch.state;
      }
    }
  }
  return working;
}

export function getCityCultureShortLabel(culture: CultureId): string {
  return CULTURES[culture]?.shortName ?? culture;
}
