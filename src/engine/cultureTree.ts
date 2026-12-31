/**
 * 勢力級文化點與 27 節點解鎖樹引擎（純函式，僅依賴 types 與 data/cultureTree）。
 */
import {
  AI_CULTURE_PRIORITY_BY_CULTURE,
  BUILDING_TO_CULTURE_NODE,
  CULTURE_DOMAIN_ORDER,
  CULTURE_NODES,
  CULTURE_NODE_ORDER,
  INITIAL_CULTURE_POINTS,
  STARTER_CULTURE_NODES_BY_CULTURE,
  UNIT_TO_CULTURE_NODE,
  domainCountToLevel,
} from '../data/cultureTree';
import type {
  CultureDomainId,
  CultureNodeId,
  GameState,
  ImprovementType,
  LogEntry,
  UnitType,
} from '../types/game';

export interface FactionCultureBonuses {
  agriLv: 1 | 2 | 3 | 4 | 5;
  warLv: 1 | 2 | 3 | 4 | 5;
  craftLv: 1 | 2 | 3 | 4 | 5;
  tradeLv: 1 | 2 | 3 | 4 | 5;
  /** 糧產倍率（每階 +5%，輪耕水利法額外 +10%） */
  foodMult: number;
  /** 人口成長倍率（輪耕水利法 +15%） */
  popGrowthMult: number;
  /** 徵馬上限倍率（每階 +10%） */
  horseCapMult: number;
  /** 開戰士氣加成（每階 +3） */
  startMoraleBonus: number;
  /** 戰術傷害倍率（每階 +4%） */
  tacticDamageMult: number;
  /** 軍工產量倍率（每階 +8%） */
  craftOutputMult: number;
  /** 守城牆門耐久倍率（每階 +6%） */
  siegeWallHpMult: number;
  /** 軍工督造縮短回合數（精煉鍛造 -1） */
  militaryJobTurnReduction: number;
  /** 修繕城防效果倍率（城防匠師 ×1.4） */
  repairDefenseMult: number;
  /** 商隊利潤倍率（每階 +6%） */
  caravanProfitMult: number;
  /** 傷兵半月康復率加值百分比（每階 +2%） */
  woundedRecoveryBonusPct: number;
  /** 商隊上限加值（商會總行 +1） */
  extraCaravanCap: number;
  /** 都市常備兵上限比例（常備軍制 0.22，預設 0.18） */
  standingArmyRatio: number;
  /** 興學研鑽 CP 倍率（歐亞太學 ×1.25） */
  researchYieldMult: number;
  /** 隨軍軍師看破率加值（歐亞太學 +8%） */
  strategistCounterBonus: number;
  /** 是否解鎖全城徵戰象（馴象牧場） */
  canRecruitElephantsGlobal: boolean;
}

let cultureSeq = 1;

function makeCultureLog(state: GameState, text: string, type: LogEntry['type'] = 'milestone'): LogEntry {
  return {
    id: `cul_${Date.now()}_${cultureSeq++}`,
    year: state.year,
    season: state.season,
    month: state.month,
    halfMonth: state.halfMonth,
    text,
    type,
  };
}

export function getFactionCulturePoints(state: GameState, factionId: string): number {
  return Math.max(0, Math.round(state.factions[factionId]?.culturePoints ?? 0));
}

export function getFactionUnlockedNodes(state: GameState, factionId: string): Set<CultureNodeId> {
  const faction = state.factions[factionId];
  if (!faction) return new Set();
  if (Array.isArray(faction.unlockedCultureNodes)) {
    return new Set(faction.unlockedCultureNodes);
  }
  const starter = STARTER_CULTURE_NODES_BY_CULTURE[faction.culture] ?? [];
  return new Set(starter);
}

export function hasCultureNode(state: GameState, factionId: string, nodeId: CultureNodeId): boolean {
  return getFactionUnlockedNodes(state, factionId).has(nodeId);
}

export function getDomainNodes(domain: CultureDomainId): CultureNodeId[] {
  return CULTURE_NODE_ORDER.filter((id) => CULTURE_NODES[id].domain === domain);
}

export function getDomainUnlockedCount(
  state: GameState,
  factionId: string,
  domain: CultureDomainId
): number {
  const unlocked = getFactionUnlockedNodes(state, factionId);
  let count = 0;
  for (const id of CULTURE_NODE_ORDER) {
    if (CULTURE_NODES[id].domain === domain && unlocked.has(id)) count++;
  }
  return count;
}

export function getDomainLevel(
  state: GameState,
  factionId: string,
  domain: CultureDomainId
): 1 | 2 | 3 | 4 | 5 {
  return domainCountToLevel(getDomainUnlockedCount(state, factionId, domain));
}

export function getFactionCultureBonuses(
  state: GameState,
  factionId: string
): FactionCultureBonuses {
  const unlocked = getFactionUnlockedNodes(state, factionId);
  const countByDomain: Record<CultureDomainId, number> = {
    agri_pasture: 0,
    war_tactics: 0,
    craft_fort: 0,
    trade_scholar: 0,
  };
  for (const id of unlocked) {
    const def = CULTURE_NODES[id];
    if (def) countByDomain[def.domain] += 1;
  }
  const agriLv = domainCountToLevel(countByDomain.agri_pasture);
  const warLv = domainCountToLevel(countByDomain.war_tactics);
  const craftLv = domainCountToLevel(countByDomain.craft_fort);
  const tradeLv = domainCountToLevel(countByDomain.trade_scholar);

  return {
    agriLv,
    warLv,
    craftLv,
    tradeLv,
    foodMult: 1 + (agriLv - 1) * 0.05 + (unlocked.has('crop_rotation') ? 0.1 : 0),
    popGrowthMult: unlocked.has('crop_rotation') ? 1.15 : 1,
    horseCapMult: 1 + (agriLv - 1) * 0.1,
    startMoraleBonus: (warLv - 1) * 3,
    tacticDamageMult: 1 + (warLv - 1) * 0.04,
    craftOutputMult: 1 + (craftLv - 1) * 0.08,
    siegeWallHpMult: 1 + (craftLv - 1) * 0.06,
    militaryJobTurnReduction: unlocked.has('iron_forging') ? 1 : 0,
    repairDefenseMult: unlocked.has('master_mason') ? 1.4 : 1,
    caravanProfitMult: 1 + (tradeLv - 1) * 0.06,
    woundedRecoveryBonusPct: (tradeLv - 1) * 2,
    extraCaravanCap: unlocked.has('merchant_guild') ? 1 : 0,
    standingArmyRatio: unlocked.has('standing_army') ? 0.22 : 0.18,
    researchYieldMult: unlocked.has('eurasian_academy') ? 1.25 : 1,
    strategistCounterBonus: unlocked.has('eurasian_academy') ? 8 : 0,
    canRecruitElephantsGlobal: unlocked.has('elephant_taming'),
  };
}

export function canUnlockCultureNode(
  state: GameState,
  factionId: string,
  nodeId: CultureNodeId
): { ok: boolean; reason?: string } {
  const faction = state.factions[factionId];
  if (!faction) return { ok: false, reason: '找不到勢力' };
  const def = CULTURE_NODES[nodeId];
  if (!def) return { ok: false, reason: '未知文化節點' };

  const unlocked = getFactionUnlockedNodes(state, factionId);
  if (unlocked.has(nodeId)) return { ok: false, reason: '已解鎖此項典章' };

  if (def.tier === 'ultimate') {
    const lv = getDomainLevel(state, factionId, def.domain);
    if (lv < 3) {
      return { ok: false, reason: '需先於本領域解鎖 2 項（達 Lv.3）' };
    }
  }

  const cp = getFactionCulturePoints(state, factionId);
  if (cp < def.cost) {
    return { ok: false, reason: `文化點不足（尚差 ${def.cost - cp} 點）` };
  }

  return { ok: true };
}

export function hasAnyAffordableCultureNode(state: GameState, factionId: string): boolean {
  for (const id of CULTURE_NODE_ORDER) {
    if (canUnlockCultureNode(state, factionId, id).ok) return true;
  }
  return false;
}

export function unlockCultureNode(
  state: GameState,
  factionId: string,
  nodeId: CultureNodeId
): { ok: boolean; state: GameState; message: string; error?: string } {
  const check = canUnlockCultureNode(state, factionId, nodeId);
  if (!check.ok) {
    return { ok: false, state, message: check.reason ?? '無法解鎖', error: check.reason };
  }
  const faction = state.factions[factionId];
  const def = CULTURE_NODES[nodeId];
  const unlocked = Array.from(getFactionUnlockedNodes(state, factionId));
  unlocked.push(nodeId);
  const nextCp = Math.max(0, (faction.culturePoints ?? 0) - def.cost);

  const prevLv = getDomainLevel(state, factionId, def.domain);
  const nextLv = domainCountToLevel(
    unlocked.filter((id) => CULTURE_NODES[id].domain === def.domain).length
  );
  const lvSuffix = nextLv > prevLv ? `，領域晉升為 Lv.${nextLv}！` : '。';
  const message = `「${faction.name}」解鎖文化典章【${def.name}】（耗費 ${def.cost} 文化點）${lvSuffix}`;

  const nextState: GameState = {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        culturePoints: nextCp,
        unlockedCultureNodes: unlocked,
      },
    },
    logs: [makeCultureLog(state, message, 'milestone'), ...state.logs].slice(0, 120),
  };
  return { ok: true, state: nextState, message };
}

export function grantFactionCulturePoints(
  state: GameState,
  factionId: string,
  amount: number,
  logText?: string
): GameState {
  const delta = Math.round(amount);
  if (delta <= 0) return state;
  const faction = state.factions[factionId];
  if (!faction) return state;
  return {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        culturePoints: Math.max(0, (faction.culturePoints ?? 0) + delta),
      },
    },
    logs: logText
      ? [makeCultureLog(state, logText, 'info'), ...state.logs].slice(0, 120)
      : state.logs,
  };
}

export function isUnitUnlockedForFaction(
  state: GameState,
  factionId: string,
  unitType: UnitType
): boolean {
  if (unitType === 'worker' || unitType === 'scout') return true;
  const nodeId = UNIT_TO_CULTURE_NODE[unitType];
  if (!nodeId) return true;
  return hasCultureNode(state, factionId, nodeId);
}

export function isBuildingUnlockedForFaction(
  state: GameState,
  factionId: string,
  building: ImprovementType
): boolean {
  const nodeId = BUILDING_TO_CULTURE_NODE[building];
  if (!nodeId) return true;
  return hasCultureNode(state, factionId, nodeId);
}

export function tryAiUnlockCultureNode(state: GameState, factionId: string): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  const cp = faction.culturePoints ?? 0;
  if (cp < 60) return state;

  const preferred = AI_CULTURE_PRIORITY_BY_CULTURE[faction.culture] ?? [];
  for (const id of preferred) {
    if (canUnlockCultureNode(state, factionId, id).ok) {
      return unlockCultureNode(state, factionId, id).state;
    }
  }

  // 次優：解鎖最便宜的可負擔節點，優先補齊 Lv.3
  const affordable = CULTURE_NODE_ORDER.filter((id) => canUnlockCultureNode(state, factionId, id).ok).sort(
    (a, b) => CULTURE_NODES[a].cost - CULTURE_NODES[b].cost
  );
  if (affordable.length > 0) {
    return unlockCultureNode(state, factionId, affordable[0]).state;
  }
  return state;
}

/** 舊存檔遷移：依勢力文化圈與既有都市最高 8 軸文化值推導已解鎖節點 */
export function buildMigratedCultureNodes(
  factionCulture: GameState['factions'][string]['culture'],
  factionCities: Array<{ cultureLevels: Partial<Record<keyof GameState['cities'][string]['cultureLevels'], number>> }>
): CultureNodeId[] {
  const set = new Set<CultureNodeId>(STARTER_CULTURE_NODES_BY_CULTURE[factionCulture] ?? []);
  for (const nodeId of CULTURE_NODE_ORDER) {
    const req = CULTURE_NODES[nodeId].legacyReq;
    if (!req) continue;
    const metByAnyCity = factionCities.some((c) =>
      Object.entries(req).every(([axis, need]) => {
        const cur = c.cultureLevels?.[axis as keyof typeof c.cultureLevels] ?? 0;
        return typeof need === 'number' && cur >= need;
      })
    );
    if (metByAnyCity) set.add(nodeId);
  }
  return Array.from(set);
}

export { CULTURE_DOMAIN_ORDER, INITIAL_CULTURE_POINTS };
