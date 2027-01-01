/**
 * Phase W2 — 「一軍六部」軍團編制引擎。
 *
 * 結構：1 主帥（必填）＋ 0～1 隨軍軍師（選配）＋ 0～4 部曲將領（前／左／右／後，選配）。
 * 嚴禁無名偏將／副官補位；單部曲兵力上限 1,000–5,500（依統率計算，主帥 +10%）。
 * 大地圖移動力採木桶效應（取最慢部曲 AP），支援水軍護航／配發運兵船渡海與 7–9 月颱風季風險。
 */
import { CULTURAL_UNIT_ORDER, UNIT_COSTS } from '../data/cultures';
import {
  STARTER_CULTURE_NODES_BY_CULTURE,
  UNIT_TO_CULTURE_NODE,
} from '../data/cultureTree';
import type {
  ArmyCorps,
  ArmyDivision,
  ArmyDivisionEquipped,
  ArmySlotRole,
  ArmySynergy,
  City,
  GameState,
  General,
  LogEntry,
  Season,
  Unit,
  UnitType,
} from '../types/game';
import { getNeighbors, hexKey } from '../utils/hex';
import { getFactionCultureBonuses, isUnitUnlockedForFaction } from './cultureTree';
import type { ActionResult } from './gameEngine';
import { ensureCityWarehouse, isPortOrRiverCity } from './militaryLogistics';

export const ARMY_SLOT_LABELS: Record<ArmySlotRole, string> = {
  commander: '中軍主帥',
  vanguard: '前部先鋒',
  left: '左翼部曲',
  right: '右翼部曲',
  rear: '後部支援',
};

export const SUB_DIVISION_SLOTS: Array<Exclude<ArmySlotRole, 'commander'>> = [
  'vanguard',
  'left',
  'right',
  'rear',
];

/** 半月制（15 天）軍團部曲移動力，軍團行軍速度取最慢部曲（木桶效應）。 */
export const ARMY_HALF_MONTH_AP: Record<UnitType, number> = {
  worker: 4,
  scout: 5,
  mongol_light_cav: 6,
  mongol_horse_archer: 6,
  kheshig_guard: 6,
  chinese_heavy_inf: 4,
  chinese_crossbow: 4,
  fire_bomb_squad: 3,
  kamakura_samurai: 4,
  indian_war_elephant: 4,
  desert_camel: 5,
  islamic_mamluk: 5,
  poison_archer: 4,
  assassin_corps: 5,
  european_pikeman: 4,
  genoese_crossbow: 4,
  european_knight: 5,
  siege_trebuchet: 3,
  warship: 6,
};

/** 歷史名組合羈絆表（以武將姓名比對，同軍團同時命中 ≥2 人觸發）。 */
const HISTORICAL_COMBO_GROUPS: Array<{ label: string; names: string[]; bonusPct: number }> = [
  { label: '蒙古四傑', names: ['木華黎', '博爾朮', '博爾忽', '赤老溫'], bonusPct: 25 },
  { label: '蒙古四駿', names: ['哲別', '速不台', '者勒蔑', '忽必來'], bonusPct: 25 },
  { label: '成吉思諸子', names: ['朮赤', '察合台', '窩闊台', '拖雷'], bonusPct: 20 },
  { label: '大金名將', names: ['蒲鮮萬奴', '完顏陳和尚', '完顏合達', '完顏撒合'], bonusPct: 20 },
  { label: '南宋忠義', names: ['孟珙', '畢再遇', '余玠', '王堅', '辛棄疾'], bonusPct: 20 },
  { label: '鎌倉宿老', names: ['北條義時', '北條時政', '北條泰時', '和田義盛', '三浦義村'], bonusPct: 20 },
  { label: '花剌子模', names: ['札蘭丁', '帖木兒滅里', '摩訶末'], bonusPct: 20 },
  { label: '西歐騎士', names: ['腓力二世', '理查', '鮑德溫'], bonusPct: 18 },
];

let corpsSeq = 1;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function makeLog(
  year: number,
  season: Season,
  text: string,
  type: LogEntry['type'] = 'info'
): LogEntry {
  return {
    id: `w2log_${Date.now()}_${corpsSeq++}`,
    year,
    season,
    text,
    type,
  };
}

function appendLog(logs: LogEntry[], entry: LogEntry): LogEntry[] {
  return [entry, ...logs].slice(0, 120);
}

function effectiveStats(state: GameState, gen: General) {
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

function isGeneralBusyLocal(state: GameState, generalId: string): boolean {
  for (const c of Object.values(state.cities)) {
    if (c.governorGeneralId === generalId) return true;
    if (c.constructionJob?.generalId === generalId) return true;
    if (c.researchJob?.generalId === generalId) return true;
    for (const j of Object.values(c.militaryJobs ?? {})) {
      if (j?.generalId === generalId) return true;
    }
  }
  for (const f of Object.values(state.factions)) {
    if (f.advisorGeneralId === generalId) return true;
  }
  for (const u of Object.values(state.units)) {
    if (u.generalId === generalId) return true;
    if (u.armyCorps) {
      if (u.armyCorps.commanderId === generalId) return true;
      if (u.armyCorps.strategistId === generalId) return true;
      if (u.armyCorps.divisions.some((d) => d.generalId === generalId)) return true;
    }
  }
  for (const cv of Object.values(state.supplyConvoys ?? {})) {
    if (cv.generalId === generalId) return true;
  }
  return false;
}

export function meetsUnitUnlock(
  city: City,
  unitType: UnitType,
  state?: GameState
): boolean {
  if (state) {
    return isUnitUnlockedForFaction(state, city.factionId, unitType);
  }
  if (unitType === 'worker' || unitType === 'scout') return true;
  const nodeId = UNIT_TO_CULTURE_NODE[unitType];
  if (!nodeId) return true;
  const starters = STARTER_CULTURE_NODES_BY_CULTURE[city.culture] ?? [];
  return starters.includes(nodeId);
}

/** 單部曲最大可統兵數（1,000–5,000，主帥享 +10% 上限最高 5,500）。 */
export function getDivisionMaxSoldiers(
  state: GameState,
  generalId: string,
  isCommander: boolean
): number {
  const gen = state.generals[generalId];
  if (!gen) return 1000;
  const eff = effectiveStats(state, gen);
  const base = clamp(Math.round((eff.leadership * 55) / 100) * 100, 1000, 5000);
  if (isCommander) {
    return clamp(Math.round((base * 1.1) / 100) * 100, 1100, 5500);
  }
  return base;
}

/** 依兵種與兵力計算所需配發的倉庫軍備數量。 */
export function calcDivisionEquipmentCost(
  unitType: UnitType,
  soldiers: number
): ArmyDivisionEquipped {
  const n = Math.max(0, Math.floor(soldiers));
  if (n === 0) return { horses: 0, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 };

  switch (unitType) {
    case 'mongol_light_cav':
    case 'kheshig_guard':
    case 'desert_camel':
    case 'islamic_mamluk':
    case 'european_knight':
      return { horses: n, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 };
    case 'mongol_horse_archer':
      return { horses: n, elephants: 0, bows: n, siegeEngines: 0, warships: 0 };
    case 'chinese_crossbow':
    case 'genoese_crossbow':
    case 'poison_archer':
      return { horses: 0, elephants: 0, bows: n, siegeEngines: 0, warships: 0 };
    case 'fire_bomb_squad':
      return {
        horses: 0,
        elephants: 0,
        bows: Math.ceil(n * 0.5),
        siegeEngines: Math.max(2, Math.ceil((n / 1000) * 4)),
        warships: 0,
      };
    case 'indian_war_elephant':
      return {
        horses: 0,
        elephants: Math.max(50, Math.ceil(n / 10)),
        bows: 0,
        siegeEngines: 0,
        warships: 0,
      };
    case 'siege_trebuchet':
      return {
        horses: 0,
        elephants: 0,
        bows: 0,
        siegeEngines: Math.max(5, Math.ceil((n / 1000) * 8)),
        warships: 0,
      };
    case 'warship':
      return {
        horses: 0,
        elephants: 0,
        bows: 0,
        siegeEngines: 0,
        warships: Math.max(5, Math.ceil((n / 1000) * 10)),
      };
    default:
      return { horses: 0, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 };
  }
}

/** 計算陸軍部曲跨海渡運所需運兵船（每 1,000 名陸軍需 5 艘戰艦）。 */
export function calcTransportShipsNeeded(
  divisions: Array<{ unitType: UnitType; soldiers: number }>
): number {
  const landSoldiers = divisions
    .filter((d) => d.unitType !== 'warship')
    .reduce((sum, d) => sum + Math.max(0, d.soldiers), 0);
  if (landSoldiers <= 0) return 0;
  return Math.ceil(landSoldiers / 200);
}

/** 計算隨軍軍師帶來的 CP 上限、回復速度與已解鎖奇謀清單。 */
export function getArmyStrategistCp(
  state: GameState,
  strategistId?: string | null
): {
  cpMax: number;
  cpRegen: number;
  unlockedTactics: string[];
  counterChancePct: number;
} {
  if (!strategistId || !state.generals[strategistId]) {
    return {
      cpMax: 3,
      cpRegen: 1,
      unlockedTactics: ['鼓舞重整', '急行軍'],
      counterChancePct: 0,
    };
  }
  const gen = state.generals[strategistId];
  const eff = effectiveStats(state, gen);
  const cpMax = Math.min(9, 4 + Math.floor(eff.intellect / 20));
  const cpRegen = eff.intellect >= 80 ? 3 : 2;
  const unlocked = ['鼓舞重整', '急行軍', '連攜齊攻', '火攻焚林', '強行接舷', '火船連環', '借風'];
  if (eff.intellect >= 70) unlocked.push('疑兵混亂');
  if (eff.intellect >= 80 || gen.traits.includes('奇謀')) unlocked.push('誘敵伏擊');
  if (eff.intellect >= 85) unlocked.push('改變風向');
  const counterBonus = gen.factionId
    ? getFactionCultureBonuses(state, gen.factionId).strategistCounterBonus
    : 0;
  return {
    cpMax,
    cpRegen,
    unlockedTactics: unlocked,
    counterChancePct: clamp(Math.round(eff.intellect * 0.55) + counterBonus, 20, 65),
  };
}

/** 偵測同軍團武將之間的羈絆與相性（父子／兄弟、一門、歷史名組合、同鄉老同僚）。 */
export function detectArmySynergies(
  state: GameState,
  generalIds: string[]
): ArmySynergy[] {
  const uniqueIds = Array.from(new Set(generalIds.filter((id) => Boolean(state.generals[id]))));
  if (uniqueIds.length < 2) return [];
  const gens = uniqueIds.map((id) => state.generals[id]!);
  const synergies: ArmySynergy[] = [];

  // 1. 父子／兄弟
  const familyPairSet = new Set<string>();
  for (let i = 0; i < gens.length; i++) {
    for (let j = i + 1; j < gens.length; j++) {
      const a = gens[i];
      const b = gens[j];
      const isParentChild = a.fatherId === b.id || b.fatherId === a.id;
      const isBrothers = Boolean(a.fatherId && b.fatherId && a.fatherId === b.fatherId);
      if (isParentChild || isBrothers) {
        familyPairSet.add(a.id);
        familyPairSet.add(b.id);
      }
    }
  }
  if (familyPairSet.size >= 2) {
    synergies.push({
      kind: 'family',
      label: '父子／兄弟連攜',
      generalIds: Array.from(familyPairSet),
      bonusPct: 20,
    });
  }

  // 2. 一門王室
  const royals = gens.filter((g) => Boolean(g.isRuler) || g.role === 'royal');
  if (royals.length >= 2) {
    synergies.push({
      kind: 'royal',
      label: '黃金一門',
      generalIds: royals.map((g) => g.id),
      bonusPct: 15,
    });
  }

  // 3. 歷史名組合
  for (const combo of HISTORICAL_COMBO_GROUPS) {
    const matched = gens.filter((g) => combo.names.includes(g.name));
    if (matched.length >= 2) {
      synergies.push({
        kind: 'historical',
        label: combo.label,
        generalIds: matched.map((g) => g.id),
        bonusPct: combo.bonusPct,
      });
    }
  }

  // 4. 化敵為友（不打不相識）
  for (let i = 0; i < gens.length; i++) {
    for (let j = i + 1; j < gens.length; j++) {
      const a = gens[i];
      const b = gens[j];
      const isReconciled =
        a.nemeses?.some((n) => n.targetGeneralId === b.id && n.reconciled) ||
        b.nemeses?.some((n) => n.targetGeneralId === a.id && n.reconciled);
      if (isReconciled) {
        synergies.push({
          kind: 'reconciled',
          label: '不打不相識',
          generalIds: [a.id, b.id],
          bonusPct: 18,
        });
      }
    }
  }

  // 5. 同鄉老同僚（僅當尚未形成歷史組合時取人數最多 1 組）
  if (!synergies.some((s) => s.kind === 'historical')) {
    const byHome = new Map<string, General[]>();
    for (const g of gens) {
      const list = byHome.get(g.homeCityId) ?? [];
      list.push(g);
      byHome.set(g.homeCityId, list);
    }
    let bestGroup: General[] = [];
    for (const list of byHome.values()) {
      if (list.length > bestGroup.length) bestGroup = list;
    }
    if (bestGroup.length >= 2) {
      synergies.push({
        kind: 'comrade',
        label: '舊部同僚',
        generalIds: bestGroup.map((g) => g.id),
        bonusPct: 15,
      });
    }
  }

  return synergies;
}

export interface ArmyDivisionDraft {
  slot: Exclude<ArmySlotRole, 'commander'>;
  generalId: string;
  unitType: UnitType;
  soldiers: number;
}

export interface ArmyFormationDraft {
  cityId: string;
  name?: string;
  commander: {
    generalId: string;
    unitType: UnitType;
    soldiers: number;
  };
  strategistId?: string | null;
  divisions: ArmyDivisionDraft[];
  equipTransportShips?: boolean;
  /** 緊急守城編組（由城內倉庫常備兵直接出城迎戰，免收額外出征金糧） */
  freeGarrisonCost?: boolean;
}

export interface ArmyFormationPreview {
  allowed: boolean;
  reason?: string;
  totalSoldiers: number;
  equipmentCost: ArmyDivisionEquipped & { transportShips: number };
  goldCost: number;
  foodCost: number;
  maxAp: number;
  bottleneckUnitType: UnitType;
  canCrossOcean: boolean;
  cp: ReturnType<typeof getArmyStrategistCp>;
  synergies: ArmySynergy[];
  allGeneralIds: string[];
}

export function previewArmyFormation(
  state: GameState,
  draft: ArmyFormationDraft
): ArmyFormationPreview {
  const emptyEquip = { horses: 0, elephants: 0, bows: 0, siegeEngines: 0, warships: 0, transportShips: 0 };
  const deny = (reason: string): ArmyFormationPreview => ({
    allowed: false,
    reason,
    totalSoldiers: 0,
    equipmentCost: emptyEquip,
    goldCost: 0,
    foodCost: 0,
    maxAp: 0,
    bottleneckUnitType: draft.commander.unitType,
    canCrossOcean: false,
    cp: getArmyStrategistCp(state, draft.strategistId),
    synergies: [],
    allGeneralIds: [],
  });

  const city = state.cities[draft.cityId];
  if (!city) return deny('找不到出發都市。');
  const faction = state.factions[city.factionId];
  if (!faction) return deny('找不到勢力。');
  if (!draft.commander.generalId) return deny('必須指派 1 名中軍主帥（嚴禁無名偏將）。');
  if (draft.divisions.length > 4) return deny('軍團副部曲最多 4 部（前／左／右／後）。');

  const allDivs = [
    { slot: 'commander' as ArmySlotRole, ...draft.commander },
    ...draft.divisions,
  ];
  const allGeneralIds = [
    ...allDivs.map((d) => d.generalId),
    ...(draft.strategistId ? [draft.strategistId] : []),
  ];

  const seen = new Set<string>();
  for (const gid of allGeneralIds) {
    if (!gid) return deny('所有編制槽位皆須指派具名武將，嚴禁無名副官。');
    if (seen.has(gid)) return deny('同一名武將不可重複編入多個槽位。');
    seen.add(gid);
    const g = state.generals[gid];
    if (!g || g.status !== 'active' || g.factionId !== city.factionId || g.cityId !== city.id) {
      return deny(`武將「${g?.name ?? gid}」並非駐紮於「${city.name}」的現役武將。`);
    }
    if (isGeneralBusyLocal(state, gid)) {
      return deny(`武將「${g.name}」已有職務在身，無法編入軍團。`);
    }
  }

  const isPort = isPortOrRiverCity(state, city.id);
  const equipmentCost = { ...emptyEquip };
  let totalSoldiers = 0;
  let minAp = Infinity;
  let bottleneckUnitType: UnitType = draft.commander.unitType;

  for (const d of allDivs) {
    if (d.unitType === 'worker') return deny('工作隊不可編入戰鬥軍團。');
    if (d.unitType === 'warship' && !isPort) return deny('非臨海／臨大河港口都市不可編組水軍戰艦。');
    if (!meetsUnitUnlock(city, d.unitType, state)) {
      return deny(`「${city.name}」尚未解鎖兵種【${UNIT_COSTS[d.unitType].label}】。`);
    }
    const maxS = getDivisionMaxSoldiers(state, d.generalId, d.slot === 'commander');
    if (d.soldiers < 1000 || d.soldiers > maxS) {
      const gName = state.generals[d.generalId]?.name ?? d.generalId;
      return deny(`「${gName}」部曲兵力須介於 1,000–${maxS.toLocaleString()} 人。`);
    }
    totalSoldiers += d.soldiers;
    const eq = calcDivisionEquipmentCost(d.unitType, d.soldiers);
    equipmentCost.horses += eq.horses;
    equipmentCost.elephants += eq.elephants;
    equipmentCost.bows += eq.bows;
    equipmentCost.siegeEngines += eq.siegeEngines;
    equipmentCost.warships += eq.warships;

    const ap = ARMY_HALF_MONTH_AP[d.unitType] ?? 4;
    if (ap < minAp) {
      minAp = ap;
      bottleneckUnitType = d.unitType;
    }
  }

  const allNaval = allDivs.every((d) => d.unitType === 'warship');
  if (draft.equipTransportShips && !allNaval) {
    if (!isPort) return deny('僅限港口都市配發運兵船渡海。');
    equipmentCost.transportShips = calcTransportShipsNeeded(allDivs);
  }
  const canCrossOcean = allNaval || equipmentCost.transportShips > 0;

  const commander = state.generals[draft.commander.generalId]!;
  let maxAp = Number.isFinite(minAp) ? minAp : 4;
  if (commander.traits.includes('奔襲') || (commander.treasureIds ?? []).includes('TR-07')) {
    maxAp += 1;
  }

  const wh = ensureCityWarehouse(city);
  const goldCost = draft.freeGarrisonCost
    ? 0
    : Math.round(totalSoldiers * 0.05) + allDivs.length * 40;
  const foodCost = draft.freeGarrisonCost
    ? 0
    : Math.round(totalSoldiers * 0.08);
  const cp = getArmyStrategistCp(state, draft.strategistId);
  const synergies = detectArmySynergies(state, allGeneralIds);

  const missing: string[] = [];
  if (wh.soldiers < totalSoldiers) missing.push(`常備兵(缺${totalSoldiers - wh.soldiers})`);
  if (wh.horses < equipmentCost.horses) missing.push(`戰馬(缺${equipmentCost.horses - wh.horses})`);
  if (wh.elephants < equipmentCost.elephants) missing.push(`戰象(缺${equipmentCost.elephants - wh.elephants})`);
  if (wh.bows < equipmentCost.bows) missing.push(`弓弩(缺${equipmentCost.bows - wh.bows})`);
  if (wh.siegeEngines < equipmentCost.siegeEngines) missing.push(`攻城器械(缺${equipmentCost.siegeEngines - wh.siegeEngines})`);
  const totalShipsNeed = equipmentCost.warships + equipmentCost.transportShips;
  if (wh.warships < totalShipsNeed) missing.push(`戰艦(缺${totalShipsNeed - wh.warships})`);
  if (faction.gold < goldCost) missing.push(`金(缺${goldCost - faction.gold})`);
  if (faction.food < foodCost) missing.push(`糧(缺${foodCost - faction.food})`);

  if (missing.length > 0) {
    return {
      allowed: false,
      reason: `倉庫或國庫不足：${missing.join('、')}`,
      totalSoldiers,
      equipmentCost,
      goldCost,
      foodCost,
      maxAp,
      bottleneckUnitType,
      canCrossOcean,
      cp,
      synergies,
      allGeneralIds,
    };
  }

  return {
    allowed: true,
    totalSoldiers,
    equipmentCost,
    goldCost,
    foodCost,
    maxAp,
    bottleneckUnitType,
    canCrossOcean,
    cp,
    synergies,
    allGeneralIds,
  };
}

/** 編組「一軍六部」軍團並自城市倉庫扣除兵力與軍備、出征至大地圖。 */
export function formArmyCorps(
  state: GameState,
  draft: ArmyFormationDraft
): ActionResult & { unitId?: string } {
  const pv = previewArmyFormation(state, draft);
  if (!pv.allowed) return { state, ok: false, error: pv.reason ?? '無法編組軍團。' };

  const city = state.cities[draft.cityId]!;
  const faction = state.factions[city.factionId]!;
  if (!draft.freeGarrisonCost && faction.food <= 0) {
    return { state, ok: false, error: '國庫斷糧，無法組建新軍團！' };
  }
  const wh = ensureCityWarehouse(city);
  const totalShipsNeed = pv.equipmentCost.warships + pv.equipmentCost.transportShips;

  const nextWh = {
    ...wh,
    soldiers: wh.soldiers - pv.totalSoldiers,
    horses: wh.horses - pv.equipmentCost.horses,
    elephants: wh.elephants - pv.equipmentCost.elephants,
    bows: wh.bows - pv.equipmentCost.bows,
    siegeEngines: wh.siegeEngines - pv.equipmentCost.siegeEngines,
    warships: wh.warships - totalShipsNeed,
  };

  const allDrafts = [
    { slot: 'commander' as ArmySlotRole, ...draft.commander },
    ...draft.divisions,
  ];
  const divisions: ArmyDivision[] = allDrafts.map((d) => ({
    slot: d.slot,
    generalId: d.generalId,
    unitType: d.unitType,
    soldiers: d.soldiers,
    maxSoldiers: getDivisionMaxSoldiers(state, d.generalId, d.slot === 'commander'),
    wounded: 0,
    morale: 85,
    equipped: calcDivisionEquipmentCost(d.unitType, d.soldiers),
  }));

  const armyCorps: ArmyCorps = {
    commanderId: draft.commander.generalId,
    strategistId: draft.strategistId ?? null,
    divisions,
    transportShips: pv.equipmentCost.transportShips,
    synergies: pv.synergies,
    cpMax: pv.cp.cpMax,
    cpRegen: pv.cp.cpRegen,
    bottleneckUnitType: pv.bottleneckUnitType,
  };

  // 若純艦隊，優先放至鄰接海洋格
  let spawnCol = city.col;
  let spawnRow = city.row;
  const allNaval = divisions.every((d) => d.unitType === 'warship');
  if (allNaval) {
    const adjOcean = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).find(
      (n) => state.tiles[hexKey(n.col, n.row)]?.terrain === 'ocean'
    );
    if (adjOcean) {
      spawnCol = adjOcean.col;
      spawnRow = adjOcean.row;
    }
  }

  const commander = state.generals[draft.commander.generalId]!;
  const unitId = `corps_${state.turn}_${corpsSeq++}`;
  const unit: Unit = {
    id: unitId,
    name: draft.name?.trim() || `${commander.name}軍團`,
    type: draft.commander.unitType,
    factionId: faction.id,
    generalId: commander.id,
    homeCityId: city.id,
    col: spawnCol,
    row: spawnRow,
    ap: pv.maxAp,
    maxAp: pv.maxAp,
    strength: pv.totalSoldiers,
    armyCorps,
    canCrossOcean: pv.canCrossOcean,
    isSeaTransporting:
      state.tiles[hexKey(spawnCol, spawnRow)]?.terrain === 'ocean' && !allNaval,
  };

  const synNote =
    pv.synergies.length > 0 ? `｜羈絆：${pv.synergies.map((s) => s.label).join('・')}` : '';

  return {
    ok: true,
    unitId,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - pv.goldCost,
          food: faction.food - pv.foodCost,
        },
      },
      cities: {
        ...state.cities,
        [city.id]: { ...city, warehouse: nextWh },
      },
      units: {
        ...state.units,
        [unitId]: unit,
      },
      logs: appendLog(
        state.logs,
        makeLog(
          state.year,
          state.season,
          `「${faction.name}」於「${city.name}」編組【${unit.name}】（1主帥＋${draft.strategistId ? '1軍師＋' : ''}${draft.divisions.length}部曲，總兵力 ${pv.totalSoldiers.toLocaleString()} 人，AP ${pv.maxAp}${pv.canCrossOcean ? '，可渡海' : ''}${synNote}）。`,
          'milestone'
        )
      ),
    },
  };
}

/** 軍團進城或解散時，將全體武將調入目標城，剩餘兵力與軍備全數歸還倉庫。 */
export function returnArmyCorpsToCity(
  state: GameState,
  unit: Unit,
  targetCityId: string
): {
  cities: GameState['cities'];
  generals: GameState['generals'];
  returnedNames: string[];
  returnedSoldiers: number;
} {
  const corps = unit.armyCorps;
  const city = state.cities[targetCityId];
  const nextCities = { ...state.cities };
  const nextGenerals = { ...state.generals };
  const returnedNames: string[] = [];
  if (!corps || !city) {
    return { cities: nextCities, generals: nextGenerals, returnedNames, returnedSoldiers: 0 };
  }

  const memberIds = Array.from(
    new Set([
      corps.commanderId,
      ...(corps.strategistId ? [corps.strategistId] : []),
      ...corps.divisions.map((d) => d.generalId),
    ])
  );
  for (const gid of memberIds) {
    const g = nextGenerals[gid];
    if (g && g.status === 'active' && g.factionId === unit.factionId) {
      nextGenerals[gid] = { ...g, cityId: targetCityId };
      returnedNames.push(g.name);
    }
  }

  const wh = ensureCityWarehouse(city);
  let soldiers = 0;
  let horses = 0;
  let elephants = 0;
  let bows = 0;
  let siegeEngines = 0;
  let warships = corps.transportShips ?? 0;
  for (const d of corps.divisions) {
    soldiers += d.soldiers;
    horses += d.equipped.horses;
    elephants += d.equipped.elephants;
    bows += d.equipped.bows;
    siegeEngines += d.equipped.siegeEngines;
    warships += d.equipped.warships;
  }

  nextCities[targetCityId] = {
    ...city,
    warehouse: {
      ...wh,
      soldiers: wh.soldiers + soldiers,
      horses: wh.horses + horses,
      elephants: wh.elephants + elephants,
      bows: wh.bows + bows,
      siegeEngines: wh.siegeEngines + siegeEngines,
      warships: wh.warships + warships,
    },
  };

  return { cities: nextCities, generals: nextGenerals, returnedNames, returnedSoldiers: soldiers };
}

/**
 * 每回合軍團維護：
 * - 同步海面運兵船狀態（isSeaTransporting）
 * - 7–9 月颱風季遠洋風暴損耗風險（水戰特技或 A/S 適性大幅減免）
 * - 成員亡故／離職時移除或自動遞補主帥
 */
export function processArmyCorpsTurnMaintenance(
  state: GameState,
  seedOffset = 0
): GameState {
  let nextUnits = { ...state.units };
  let nextLogs = state.logs;
  let changed = false;
  const month = state.month ?? 1;
  const isTyphoonSeason = month >= 7 && month <= 9;

  for (const unit of Object.values(state.units)) {
    if (!unit.armyCorps) continue;
    const corps = unit.armyCorps;
    const tile = state.tiles[hexKey(unit.col, unit.row)];
    const onOcean = tile?.terrain === 'ocean';

    // 過濾離隊／亡故成員
    let divs = corps.divisions.filter((d) => {
      const g = state.generals[d.generalId];
      return g && g.status === 'active' && g.factionId === unit.factionId;
    });
    let strategistId = corps.strategistId ?? null;
    if (strategistId) {
      const sg = state.generals[strategistId];
      if (!sg || sg.status !== 'active' || sg.factionId !== unit.factionId) strategistId = null;
    }

    if (divs.length === 0) {
      // 全軍無將，交由 disbandLeaderlessUnits 處理
      nextUnits[unit.id] = { ...unit, generalId: undefined, armyCorps: undefined };
      changed = true;
      continue;
    }

    let commanderId = corps.commanderId;
    let commanderDiv = divs.find((d) => d.generalId === commanderId);
    if (!commanderDiv) {
      commanderDiv = [...divs].sort((a, b) => {
        const ga = state.generals[a.generalId]?.leadership ?? 0;
        const gb = state.generals[b.generalId]?.leadership ?? 0;
        return gb - ga;
      })[0];
      commanderId = commanderDiv.generalId;
      divs = divs.map((d) =>
        d.generalId === commanderId ? { ...d, slot: 'commander' } : d
      );
      changed = true;
    }

    let transportShips = corps.transportShips;
    const hasLandDiv = divs.some((d) => d.unitType !== 'warship');
    const isSeaTransporting = onOcean && hasLandDiv;

    // 7–9 月颱風季海上風險
    if (onOcean && isTyphoonSeason) {
      const hasNavalExpert = divs.some((d) => {
        const g = state.generals[d.generalId];
        return g && (g.traits.includes('水戰') || g.aptitudes.naval === 'S' || g.aptitudes.naval === 'A');
      });
      const risk = hasNavalExpert ? 0.03 : 0.12;
      const hash = Math.abs(
        state.turn * 997 +
          seedOffset * 131 +
          unit.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 17, 0)
      );
      const roll = ((hash * 1664525 + 1013904223) >>> 0) / 4294967296;
      if (roll < risk) {
        divs = divs.map((d) => ({
          ...d,
          soldiers: Math.max(100, Math.round(d.soldiers * 0.92)),
          morale: Math.max(20, d.morale - 8),
        }));
        transportShips = Math.max(0, Math.round(transportShips * 0.9));
        nextLogs = appendLog(
          nextLogs,
          makeLog(
            state.year,
            state.season,
            `海上暴風！軍團「${unit.name}」於颱風季航行遇險，損耗 8% 兵力與部分船隻！`,
            'info'
          )
        );
        changed = true;
      }
    }

    const totalSoldiers = divs.reduce((s, d) => s + d.soldiers, 0);
    const allIds = [
      ...divs.map((d) => d.generalId),
      ...(strategistId ? [strategistId] : []),
    ];
    const cp = getArmyStrategistCp(state, strategistId);
    const synergies = detectArmySynergies(state, allIds);
    const minAp = Math.min(...divs.map((d) => ARMY_HALF_MONTH_AP[d.unitType] ?? 4));
    const bottleneckUnitType =
      divs.find((d) => (ARMY_HALF_MONTH_AP[d.unitType] ?? 4) === minAp)?.unitType ?? unit.type;

    const updatedUnit: Unit = {
      ...unit,
      generalId: commanderId,
      type: commanderDiv.unitType,
      strength: totalSoldiers,
      isSeaTransporting,
      armyCorps: {
        commanderId,
        strategistId,
        divisions: divs,
        transportShips,
        synergies,
        cpMax: cp.cpMax,
        cpRegen: cp.cpRegen,
        bottleneckUnitType,
      },
    };
    if (
      updatedUnit.isSeaTransporting !== unit.isSeaTransporting ||
      updatedUnit.strength !== unit.strength ||
      updatedUnit.generalId !== unit.generalId ||
      divs.length !== corps.divisions.length ||
      strategistId !== corps.strategistId
    ) {
      nextUnits[unit.id] = updatedUnit;
      changed = true;
    }
  }

  if (!changed) return state;
  return { ...state, units: nextUnits, logs: nextLogs };
}

/** 工作隊配發運兵船所需戰艦數（固定 1 艘，與軍團運兵船共用港口倉庫戰艦庫存）。 */
export const WORKER_TRANSPORT_SHIPS = 1;

/**
 * 工作隊於港口都市配發運兵船渡海（讓島上能建新城）。
 * 規則：僅工作隊、僅位於港口都市格上、未配發者；耗該城倉庫戰艦 1 艘（與軍團運兵船同一庫存），
 * 配發後工作隊得 canCrossOcean，可進海洋格；船隻於配發時即耗用，不歸還。
 */
export function issueWorkerTransportShips(state: GameState, workerId: string): ActionResult {
  const unit = state.units[workerId];
  if (!unit) return { state, ok: false, error: '找不到指定工作隊。' };
  if (unit.type !== 'worker') return { state, ok: false, error: '僅工作隊可配發運兵船渡海。' };
  if (unit.canCrossOcean) return { state, ok: false, error: '此工作隊已配發運兵船，可渡海。' };
  const tile = state.tiles[hexKey(unit.col, unit.row)];
  const city = tile?.cityId ? state.cities[tile.cityId] : undefined;
  if (!city) return { state, ok: false, error: '須位於都市格上才能配發運兵船。' };
  if (city.factionId !== unit.factionId) return { state, ok: false, error: '僅可在己方港口都市配發運兵船。' };
  if (!isPortOrRiverCity(state, city.id)) return { state, ok: false, error: '僅限港口都市配發運兵船渡海。' };
  const wh = ensureCityWarehouse(city);
  if (wh.warships < WORKER_TRANSPORT_SHIPS) {
    return { state, ok: false, error: '港口倉庫戰艦不足（需 1 艘）。' };
  }
  const nextWh = { ...wh, warships: wh.warships - WORKER_TRANSPORT_SHIPS };
  const factionName = state.factions[unit.factionId]?.name ?? '';
  return {
    ok: true,
    state: {
      ...state,
      cities: { ...state.cities, [city.id]: { ...city, warehouse: nextWh } },
      units: { ...state.units, [unit.id]: { ...unit, canCrossOcean: true } },
      logs: appendLog(
        state.logs,
        makeLog(
          state.year,
          state.season,
          `「${factionName}」於「${city.name}」為工作隊「${unit.name}」配發運兵船 1 艘，可渡海。`,
          'milestone'
        )
      ),
    },
  };
}

/**
 * 每回合工作隊海上風險：7–9 月颱風季，配發運兵船的工作隊位於海洋格時，
 * 每回合 12% 機率葬身大海（帶隊武將具水戰特技或水戰適性 S／A 時降為 3%，與軍團同一口徑）。
 * 工作隊無兵力可損，遇險即整隊滅失（船隻隨之沉沒）；不在颱風季或不在海上時無風險。
 * 決定性雜湊（turn＋unit.id）與軍團同一寫法，測試可重現。
 */
export function processWorkerSeaRisk(state: GameState, seedOffset = 0): GameState {
  const month = state.month ?? 1;
  if (month < 7 || month > 9) return state;
  let nextUnits = { ...state.units };
  let nextLogs = state.logs;
  let changed = false;
  for (const unit of Object.values(state.units)) {
    if (unit.type !== 'worker' || !unit.canCrossOcean) continue;
    const tile = state.tiles[hexKey(unit.col, unit.row)];
    if (tile?.terrain !== 'ocean') continue;
    const gen = unit.generalId ? state.generals[unit.generalId] : undefined;
    const hasNavalExpert = Boolean(
      gen && (gen.traits.includes('水戰') || gen.aptitudes.naval === 'S' || gen.aptitudes.naval === 'A')
    );
    const risk = hasNavalExpert ? 0.03 : 0.12;
    const hash = Math.abs(
      state.turn * 997 +
        seedOffset * 131 +
        unit.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 17, 0)
    );
    const roll = ((hash * 1664525 + 1013904223) >>> 0) / 4294967296;
    if (roll < risk) {
      delete nextUnits[unit.id];
      nextLogs = appendLog(
        nextLogs,
        makeLog(state.year, state.season, `海上暴風！工作隊「${unit.name}」於颱風季航行遇險，葬身大海！`, 'info')
      );
      changed = true;
    }
  }
  if (!changed) return state;
  return { ...state, units: nextUnits, logs: nextLogs };
}

/** AI 自動組建正規軍團（1 主帥＋選配軍師＋1～2 部曲）。 */

/** 依勢力城市規模計算 AI 低糧煞車門檻（小國最低 800，每城 500）。 */
export function getAiFoodMinThreshold(state: GameState, factionId: string): number {
  const cityCount = Object.values(state.cities).filter((c) => c.factionId === factionId).length;
  return Math.max(800, cityCount * 500);
}

export function tryFormAiArmyCorps(
  state: GameState,
  factionId: string,
  cityId: string
): GameState {
  const city = state.cities[cityId];
  const faction = state.factions[factionId];
  if (!city || !faction || city.factionId !== factionId) return state;
  const wh = ensureCityWarehouse(city);
  const foodMin = getAiFoodMinThreshold(state, factionId);
  if (wh.soldiers < 3000 || faction.gold < 400 || faction.food <= 0 || faction.food < foodMin) return state;

  const idles = Object.values(state.generals)
    .filter(
      (g) =>
        g.status === 'active' &&
        g.factionId === factionId &&
        g.cityId === cityId &&
        !isGeneralBusyLocal(state, g.id)
    )
    .sort((a, b) => b.leadership - a.leadership);
  if (idles.length < 2) return state;

  const rem = {
    soldiers: wh.soldiers,
    horses: wh.horses,
    bows: wh.bows,
    elephants: wh.elephants,
    siegeEngines: wh.siegeEngines,
  };
  const unlocked = CULTURAL_UNIT_ORDER.filter(
    (t) => t !== 'worker' && t !== 'scout' && t !== 'warship' && meetsUnitUnlock(city, t, state)
  );
  const canAffordType = (t: UnitType, soldiers: number): boolean => {
    const eq = calcDivisionEquipmentCost(t, soldiers);
    return (
      rem.horses >= eq.horses &&
      rem.bows >= eq.bows &&
      rem.elephants >= eq.elephants &&
      rem.siegeEngines >= eq.siegeEngines
    );
  };
  const reserveCost = (t: UnitType, soldiers: number) => {
    const eq = calcDivisionEquipmentCost(t, soldiers);
    rem.soldiers -= soldiers;
    rem.horses -= eq.horses;
    rem.bows -= eq.bows;
    rem.elephants -= eq.elephants;
    rem.siegeEngines -= eq.siegeEngines;
  };
  const pickAffordableType = (
    soldiers: number,
    preferCavalry: boolean,
    preferSiege = false
  ): UnitType | null => {
    if (preferSiege && unlocked.includes('siege_trebuchet') && canAffordType('siege_trebuchet', soldiers)) {
      return 'siege_trebuchet';
    }
    const ordered = preferCavalry
      ? ['mongol_light_cav', 'islamic_mamluk', 'european_knight', 'chinese_heavy_inf', 'kamakura_samurai', 'european_pikeman']
      : ['chinese_heavy_inf', 'kamakura_samurai', 'european_pikeman', 'chinese_crossbow', 'mongol_light_cav'];
    for (const t of [...ordered, ...unlocked] as UnitType[]) {
      if (!unlocked.includes(t)) continue;
      if (canAffordType(t, soldiers)) return t;
    }
    return null;
  };

  const cmd = idles[0];
  let cmdSoldiers = Math.min(3500, getDivisionMaxSoldiers(state, cmd.id, true), Math.floor(rem.soldiers * 0.45));
  if (cmdSoldiers < 1000) return state;
  let cmdType = pickAffordableType(cmdSoldiers, city.culture === 'mongol' || city.culture === 'islamic');
  if (!cmdType) {
    cmdSoldiers = 1000;
    cmdType = pickAffordableType(cmdSoldiers, city.culture === 'mongol' || city.culture === 'islamic');
  }
  if (!cmdType) return state;
  reserveCost(cmdType, cmdSoldiers);

  const used = new Set<string>([cmd.id]);
  let strategistId: string | null = null;
  if (idles.length >= 3) {
    const bestInt = [...idles]
      .filter((g) => !used.has(g.id))
      .sort((a, b) => b.intellect - a.intellect)[0];
    if (bestInt && bestInt.intellect >= 65) {
      strategistId = bestInt.id;
      used.add(bestInt.id);
    }
  }

  const slots: Array<'vanguard' | 'left' | 'rear'> = ['vanguard', 'left', 'rear'];
  const divisions: Array<{
    slot: 'vanguard' | 'left' | 'rear';
    generalId: string;
    unitType: UnitType;
    soldiers: number;
  }> = [];

  for (const slot of slots) {
    if (rem.soldiers < 1000) break;
    const subGen = idles.find((g) => !used.has(g.id));
    if (!subGen) break;
    let subSoldiers = Math.min(2500, getDivisionMaxSoldiers(state, subGen.id, false), rem.soldiers);
    if (subSoldiers < 1000) break;
    const preferSiege = slot === 'rear' && rem.siegeEngines >= 8;
    let subType = pickAffordableType(subSoldiers, false, preferSiege);
    if (!subType) {
      subSoldiers = 1000;
      subType = pickAffordableType(subSoldiers, false, preferSiege);
    }
    if (!subType) continue;
    reserveCost(subType, subSoldiers);
    used.add(subGen.id);
    divisions.push({ slot, generalId: subGen.id, unitType: subType, soldiers: subSoldiers });
  }

  const res = formArmyCorps(state, {
    cityId,
    commander: { generalId: cmd.id, unitType: cmdType, soldiers: cmdSoldiers },
    strategistId,
    divisions,
  });
  return res.ok ? res.state : state;
}
