/**
 * Phase 3B-18 — 戰術戰場 UI 的會話層（戰鬥線第 2 項）。
 *
 * 純函式、無 DOM：負責世界地圖部隊 ⇄ 戰術戰場單位的轉換、
 * 指令可用性判斷與分派、戰鬥結果回寫遊戲狀態。React 元件
 * （TacticalBattleModal）只負責渲染與操作，不寫戰鬥邏輯。
 *
 * 戰力對應：戰術單位 HP ＝ 世界地圖部隊 strength（maxHp 亦同），
 * 戰後世界部隊 strength 即為戰術殘餘 HP；HP 歸零且未撤退者陣亡刪除。
 * 帶隊武將統率／武勇取 getEffectiveGeneralStats（含寶物加成）。
 * 帶隊傷害一律相同（分級制度已於 2026-12-21 由使用者決定移除，
 * 不再有傳奇／名將傷害加成）。
 */
import {
  collectBattleCapturedConsorts,
  type CapturedGeneralMeta,
} from './consortAcquisition';
import {
  attackTacticalUnit,
  chargeAttack,
  createTacticalBattle,
  defendStance,
  duelCommanders,
  endTacticalRound,
  fireAttack,
  flankAttack,
  getReachableTacticalHexes,
  getSiegeStructureStatus,
  moveTacticalUnit,
  rallyMorale,
  rangedVolley,
  resolveCapturedCommander,
  retreatUnit,
  rollTreasureLoot,
  siegeAttack,
  SIEGE_TOWER_MAX_HP,
  SIEGE_WALL_MAX_HP,
  SIEGE_STAGE_LABELS,
  unitCategory,
  type CaptiveChoice,
  type TacticalBattle,
  type TacticalBattleKind,
  type TacticalResult,
  type TacticalUnit,
  type TacticalUnitInput,
} from './tacticalBattle';
import { captureCity, consumeCitySabotage, disbandLeaderlessUnits, getAttackBlockReason, getEffectiveGeneralStats, getSiegeGateHp, reconcileCityScaleOnPopulationDrop } from './gameEngine';
import { getActiveFactionModifierValue } from './historicalEvents';
import { runAiFactionTurn } from './tacticalAI';
import { quickResolveBattle, type WorldMapPositions } from './worldMapBattle';
import type { GameState, General, LogEntry, Season, Unit } from '../types/game';
import { isLoyaltyExempt } from '../types/game';
import { hexDistance, offsetToCube } from '../utils/hex';
import type { SfxKind } from '../utils/sound';

/**
 * 戰術指令 → 戰鬥音效對照（Phase 3B-26，戰鬥線第 7 項）。
 * 音效本身見 src/utils/sound.ts（同一 Web Audio 合成，不另造系統）；
 * 玩家指令與 AI 步驟共用此對照，同一指令同一聲音。
 */
export function sfxForBattleCommand(commandId: TacticalCommandId): SfxKind {
  switch (commandId) {
    case 'melee':
    case 'flank':
      return 'battle_attack';
    case 'ranged':
      return 'battle_ranged';
    case 'charge':
      return 'battle_charge';
    case 'fire':
      return 'battle_fire';
    case 'siege':
      return 'battle_siege';
    case 'duel':
      return 'battle_duel';
    case 'retreat':
      return 'battle_move';
    case 'defend':
    case 'rally':
    default:
      return 'click';
  }
}

/* ------------------------------------------------------------------ */
/* 會話建立：世界部隊 → 戰術戰場                                        */
/* ------------------------------------------------------------------ */

export interface BattleSession {
  battle: TacticalBattle;
  /** 參與戰鬥的世界部隊 id（攻方／守方，與戰術單位 id 相同） */
  attackerUnitIds: string[];
  defenderUnitIds: string[];
  kind: TacticalBattleKind;
  /** 戰鬥發生地（攻城時為被攻都市 id；野戰時為 null） */
  targetCityId: string | null;
}

/** 戰鬥部隊（工作隊不參戰）。 */
export function isCombatUnit(unit: Unit): boolean {
  return unit.type !== 'worker';
}

/**
 * 找出可與該部隊開戰的敵方部隊：鄰接（六角格距離 ≤ 1）的敵方戰鬥部隊。
 * 工作隊不參戰、己方部隊不算、已不存在的部隊不算。
 */
export function findBattleOpponents(state: GameState, unitId: string): Unit[] {
  const unit = state.units[unitId];
  if (!unit || !isCombatUnit(unit)) return [];
  // Phase 3C-1：同盟／停戰期／附庸對象不可攻擊，不列為開戰對象。
  return Object.values(state.units).filter(
    (u) =>
      u.id !== unitId &&
      u.factionId !== unit.factionId &&
      isCombatUnit(u) &&
      hexDistance(unit, u) <= 1 &&
      getAttackBlockReason(state, unit.factionId, u.factionId) === null
  );
}

/**
 * 目標部隊所在格若為其所屬勢力的都市格 → 攻城戰（含城牆／城門／箭塔），
 * 否則為野戰。
 */
export function getBattleKindForTarget(state: GameState, targetUnit: Unit): TacticalBattleKind {
  const tile = state.tiles[`${targetUnit.col},${targetUnit.row}`];
  const cityId = tile?.cityId ?? null;
  if (cityId) {
    const city = state.cities[cityId];
    if (city && city.factionId === targetUnit.factionId) return 'siege';
  }
  return 'field';
}

/** 世界部隊轉戰術單位輸入：HP＝strength，帶隊武將數值含寶物加成。 */
export function toTacticalUnitInput(
  state: GameState,
  unit: Unit,
  col: number,
  row: number,
  isCommander: boolean
): TacticalUnitInput {
  const general: General | undefined = unit.generalId
    ? state.generals[unit.generalId]
    : undefined;
  const stats = general ? getEffectiveGeneralStats(state, general) : null;
  return {
    id: unit.id,
    name: unit.name,
    type: unit.type,
    factionId: unit.factionId,
    col,
    row,
    hp: unit.strength,
    maxHp: unit.strength,
    morale: 80,
    generalId: general?.id,
    generalName: general?.name,
    leadership: stats?.leadership ?? 50,
    combat: stats?.combat ?? 50,
    aptitudes: general?.aptitudes ?? {
      cavalry: 'B',
      archery: 'B',
      infantry: 'B',
      siege: 'B',
      naval: 'C',
    },
    isCommander,
    // Phase 3B-25：帶隊武將特技傳進戰術單位（戰場加成見 tacticalBonuses）。
    traits: general ? [...general.traits] : [],
    treasureIds: general ? [...(general.treasureIds ?? [])] : [],
    // Phase 3C-3：所屬勢力生效中的歷史事件修正（attack／siegeAttack／
    // defense 三者分開，見 tacticalBattle.calculateDamage／siegeAttack）。
    attackModifier: getActiveFactionModifierValue(state, unit.factionId, 'attack'),
    siegeAttackModifier: getActiveFactionModifierValue(state, unit.factionId, 'siegeAttack'),
    defenseModifier: getActiveFactionModifierValue(state, unit.factionId, 'defense'),
  };
}

const ATTACKER_ROWS = [2, 4, 6, 8, 3, 5, 7, 1, 9];
const DEFENDER_ROWS = [2, 4, 6, 8, 3, 5, 7, 1, 9];

/**
 * 由世界部隊建立一場戰術戰鬥。攻方列於左（col 1–2）、守方列於右
 * （野戰 col 12–13；攻城 col 12–13，城牆在 col 11）。
 * 每方第一支部隊為主將（isCommander），主將 HP 歸零即被俘。
 */
export function buildBattleFromWorldUnits(
  state: GameState,
  attackerIds: string[],
  defenderIds: string[],
  kind: TacticalBattleKind,
  seed = 1,
  ambushFactionId?: string | null,
  /** 城門初始 HP（Phase 3C-2 內應開門；未傳為基準 300）。 */
  gateHp?: number
): TacticalBattle {
  const attackerUnits: TacticalUnitInput[] = [];
  const defenderUnits: TacticalUnitInput[] = [];
  attackerIds.forEach((id, i) => {
    const unit = state.units[id];
    if (!unit) return;
    const col = i < 4 ? 1 : 2;
    const row = ATTACKER_ROWS[i] ?? 5;
    attackerUnits.push(toTacticalUnitInput(state, unit, col, row, i === 0));
  });
  defenderIds.forEach((id, i) => {
    const unit = state.units[id];
    if (!unit) return;
    const col = i < 4 ? 13 : 12;
    const row = DEFENDER_ROWS[i] ?? 5;
    defenderUnits.push(toTacticalUnitInput(state, unit, col, row, i === 0));
  });
  const attackerFactionId = state.units[attackerIds[0]]?.factionId ?? state.playerFactionId;
  const defenderFactionId = state.units[defenderIds[0]]?.factionId ?? '';
  const battle = createTacticalBattle({
    kind,
    attackerFactionId,
    defenderFactionId,
    attackerUnits,
    defenderUnits,
    seed,
    ambushFactionId: ambushFactionId ?? null,
    gateHp,
  });
  const prestigeMoraleDelta = (fid: string): number => {
    const p = state.factions[fid]?.prestige ?? 50;
    return p >= 80 ? 5 : p <= 20 ? -5 : 0;
  };
  const atkP = prestigeMoraleDelta(attackerFactionId);
  const defP = prestigeMoraleDelta(defenderFactionId);
  if (atkP !== 0 || defP !== 0) {
    for (const u of Object.values(battle.units)) {
      const d = u.factionId === attackerFactionId ? atkP : defP;
      if (d !== 0) {
        u.morale = Math.min(100, Math.max(10, u.morale + d));
      }
    }
  }
  return battle;
}

/**
 * 開戰會話：發起部隊＋其鄰接友軍戰鬥部隊（至多 4 支）為攻方，
 * 目標敵軍＋其鄰接同勢力戰鬥部隊（至多 4 支）為守方。
 * opts.forceKind／targetCityId（Phase 3B-19）：由大地圖點選敵城發起
 * 攻城時，守軍可能不在城格上（鄰接城格），此時須強制攻城戰並記下
 * 目標都市，否則按目標部隊所在格判定（在己方都市格上為攻城戰）。
 */
export function createBattleSession(
  state: GameState,
  attackerUnitId: string,
  targetUnitId: string,
  seed = 1,
  opts?: {
    forceKind?: TacticalBattleKind;
    targetCityId?: string | null;
    /** TR-11 孫子兵法伏擊方勢力 id（Phase 3B-27）：由遭遇觸發端
     * （getMoveEncounter／runAiTurn 待處理戰鬥）判定後傳入；手動
     * 「開戰」按鈕不傳，不觸發伏擊。 */
    ambushFactionId?: string | null;
  }
): BattleSession | { error: string } {
  const attacker = state.units[attackerUnitId];
  const target = state.units[targetUnitId];
  if (!attacker) return { error: '找不到發起部隊。' };
  if (!target) return { error: '找不到目標敵軍。' };
  if (!isCombatUnit(attacker) || !isCombatUnit(target)) {
    return { error: '工作隊不能開戰。' };
  }
  if (attacker.factionId === target.factionId) {
    return { error: '不可攻擊友軍。' };
  }
  if (hexDistance(attacker, target) > 1) {
    return { error: '目標敵軍不在鄰接格，無法開戰。' };
  }
  const attackerIds = [
    attackerUnitId,
    ...Object.values(state.units)
      .filter(
        (u) =>
          u.id !== attackerUnitId &&
          u.factionId === attacker.factionId &&
          isCombatUnit(u) &&
          hexDistance(attacker, u) <= 1
      )
      .map((u) => u.id),
  ].slice(0, 4);
  const defenderIds = [
    targetUnitId,
    ...Object.values(state.units)
      .filter(
        (u) =>
          u.id !== targetUnitId &&
          u.factionId === target.factionId &&
          isCombatUnit(u) &&
          hexDistance(target, u) <= 1
      )
      .map((u) => u.id),
  ].slice(0, 4);
  const kind = opts?.forceKind ?? getBattleKindForTarget(state, target);
  const tile = state.tiles[`${target.col},${target.row}`];
  const targetCityId =
    kind === 'siege' ? (opts?.targetCityId ?? tile?.cityId ?? null) : null;
  // Phase 3C-2 內應開門：目標城買通有效期內，本次攻城戰城門初始 HP 為 200
  // （基準 300 不動；標記由開戰入口呼叫 consumeCitySabotage 用掉後清除）。
  const gateHp = kind === 'siege' ? getSiegeGateHp(state, targetCityId) : undefined;
  const battle = buildBattleFromWorldUnits(
    state,
    attackerIds,
    defenderIds,
    kind,
    seed,
    opts?.ambushFactionId ?? null,
    gateHp
  );
  return { battle, attackerUnitIds: attackerIds, defenderUnitIds: defenderIds, kind, targetCityId };
}

/* ------------------------------------------------------------------ */
/* 攻城準備資訊（Phase 3B-26，戰鬥線第 7 項）                              */
/* ------------------------------------------------------------------ */

/**
 * 攻城戰開戰確認用的準備資訊（純函式、不改狀態）：
 * 城防結構取開戰時的初始值（城門 1 座／箭塔 2 座／城牆 6 格，與
 * 引擎 createTacticalBoard 的佈置一致）；參戰部隊與 createBattleSession
 * 同口徑（發起部隊＋鄰接友軍戰鬥部隊，至多 4 支），並列出其中的攻城兵種。
 * 發起部隊不存在或非戰鬥部隊時回傳 null。
 */
export interface SiegePrepInfo {
  gateHp: number;
  towerCount: number;
  towerHp: number;
  wallCount: number;
  wallHp: number;
  attackerCount: number;
  /** 參戰部隊中的攻城兵種（對城防傷害 ×1.5）名稱；無則為空陣列。 */
  siegeUnitNames: string[];
}

export function getSiegePrepInfo(
  state: GameState,
  attackerUnitId: string,
  /** 攻城目標都市（Phase 3C-2：傳入時城門 HP 讀內應買通狀態，未傳為基準 300）。 */
  targetCityId?: string | null
): SiegePrepInfo | null {
  const attacker = state.units[attackerUnitId];
  if (!attacker || !isCombatUnit(attacker)) return null;
  const force = [
    attacker,
    ...Object.values(state.units)
      .filter(
        (u) =>
          u.id !== attackerUnitId &&
          u.factionId === attacker.factionId &&
          isCombatUnit(u) &&
          hexDistance(attacker, u) <= 1
      ),
  ].slice(0, 4);
  return {
    gateHp: getSiegeGateHp(state, targetCityId ?? null),
    towerCount: 2,
    towerHp: SIEGE_TOWER_MAX_HP,
    wallCount: 6,
    wallHp: SIEGE_WALL_MAX_HP,
    attackerCount: force.length,
    siegeUnitNames: force
      .filter((u) => unitCategory(u.type) === 'siege')
      .map((u) => u.name),
  };
}

/* ------------------------------------------------------------------ */
/* 指令可用性與分派（UI 與測試共用）                                    */
/* ------------------------------------------------------------------ */

export type TacticalCommandId =
  | 'melee'
  | 'ranged'
  | 'charge'
  | 'fire'
  | 'flank'
  | 'siege'
  | 'defend'
  | 'rally'
  | 'duel'
  | 'retreat';

export type TacticalCommandTargetKind = 'enemy-unit' | 'hex' | 'structure' | 'self' | 'none';

export interface AvailableTacticalCommand {
  id: TacticalCommandId;
  label: string;
  apCost: number;
  available: boolean;
  reason?: string;
  targetKind: TacticalCommandTargetKind;
  /** 指令說明（Phase 3B-26）：寫清效果與目標選擇，指令選單直接顯示。 */
  description?: string;
}

/**
 * 10 項戰術指令的說明（與引擎規則一致，不另造數字）：
 * 攻城手段寫清三種打法與目標選擇（城門／箭塔／城牆）。
 */
export const COMMAND_DESCRIPTIONS: Record<TacticalCommandId, string> = {
  melee: '鄰接敵軍造成傷害；兵種相剋、統率與士氣影響傷害。',
  ranged: '對 2 格以上射程內的敵軍齊射；弓剋步兵。',
  charge: '沿直線 2–3 格衝鋒；撞上長槍方陣會受 35% 反傷。',
  fire: '點燃目標格 2 回合，格上單位每回合受 10 傷害。',
  flank: '由鄰接位置夾擊敵軍，傷害 +30%。',
  siege:
    '雲梯登城、衝車撞門、砲擊轟城：對城防結構造成傷害；攻城兵種 ×1.5、攻城特技 ×1.30；點選城門、箭塔或城牆為目標。',
  defend: '本回合減傷 35%。',
  rally: '主將為 3 格內友軍士氣 +15。',
  duel: '主將單挑：勝方士氣 +25，敗方受傷 30% 最大兵力；敗方可能被俘。',
  retreat: '有序撤退離場，不計入敗亡。',
};

/** 六角格直線判定（cube 座標三個分量其一為 0），與 chargeAttack 引擎一致。 */
export function isStraightLine(a: { col: number; row: number }, b: { col: number; row: number }): boolean {
  const ac = offsetToCube(a.col, a.row);
  const bc = offsetToCube(b.col, b.row);
  const dq = bc.q - ac.q;
  const dr = bc.r - ac.r;
  const ds = bc.s - ac.s;
  return dq === 0 || dr === 0 || ds === 0;
}

function aliveEnemies(battle: TacticalBattle, unitId: string) {
  const unit = battle.units[unitId];
  if (!unit) return [];
  return Object.values(battle.units).filter(
    (u) => u.factionId !== unit.factionId && !u.retreated && u.hp > 0
  );
}

/**
 * 該部隊可用的 10 項戰術指令與不可用的原因（不修改戰場）。
 * 未輪到該陣營行動時全部不可用。
 */
export function getAvailableCommands(
  battle: TacticalBattle,
  unitId: string
): AvailableTacticalCommand[] {
  const unit = battle.units[unitId];
  const unavailable = (reason: string): AvailableTacticalCommand[] =>
    COMMAND_DEFS.map((d) => ({
      ...d,
      available: false,
      reason,
      description: COMMAND_DESCRIPTIONS[d.id],
    }));
  if (!unit) return unavailable('找不到該單位');
  if (battle.phase !== 'ongoing') return unavailable('戰鬥已結束');
  if (unit.hp <= 0 || unit.retreated) return unavailable('該單位已無法行動');
  if (battle.turnFactionId !== unit.factionId) {
    return unavailable('未輪到該陣營行動');
  }
  if (unit.actedThisTurn) {
    return unavailable('本回合已行動過（每回合僅能移動或攻擊一次）');
  }
  const enemies = aliveEnemies(battle, unitId);
  const adjacentEnemies = enemies.filter((e) => hexDistance(unit, e) <= 1);
  const hasAdjacent = adjacentEnemies.length > 0;
  const rangedTargets = enemies.filter((e) => {
    const d = hexDistance(unit, e);
    return d >= 2 && d <= unit.range;
  });
  const chargeTargets = enemies.filter((e) => {
    const d = hexDistance(unit, e);
    return d >= 2 && d <= 3 && isStraightLine(unit, e);
  });
  const structuresInRange = battle.cells
    .flat()
    .filter(
      (c) =>
        c.structure &&
        (c.structureHp ?? 0) > 0 &&
        hexDistance(unit, { col: c.col, row: c.row }) <= unit.range
    );
  const adjacentEnemyCommander = adjacentEnemies.find((e) => e.isCommander);

  const defs: Array<AvailableTacticalCommand> = [
    {
      id: 'melee',
      label: '正面進攻',
      apCost: 2,
      available: hasAdjacent && unit.ap >= 2,
      reason: !hasAdjacent ? '需鄰接敵軍' : unit.ap < 2 ? 'AP 不足' : undefined,
      targetKind: 'enemy-unit',
    },
    {
      id: 'ranged',
      label: '遠程齊射',
      apCost: 2,
      available: rangedTargets.length > 0 && unit.ap >= 2,
      reason:
        unit.range < 2
          ? '射程不足（此兵種無法遠程齊射）'
          : rangedTargets.length === 0
            ? '射程內無敵軍（需 2 格以上）'
            : unit.ap < 2
              ? 'AP 不足'
              : undefined,
      targetKind: 'enemy-unit',
    },
    {
      id: 'charge',
      label: '騎兵衝鋒',
      apCost: 3,
      available:
        unitCategory(unit.type) === 'cavalry' && chargeTargets.length > 0 && unit.ap >= 3,
      reason:
        unitCategory(unit.type) !== 'cavalry'
          ? '只有騎兵可衝鋒'
          : chargeTargets.length === 0
            ? '需直線 2–3 格內的敵軍'
            : unit.ap < 3
              ? 'AP 不足'
              : undefined,
      targetKind: 'enemy-unit',
    },
    {
      id: 'fire',
      label: '火攻／震天雷',
      apCost: 2,
      available: unit.ap >= 2,
      reason: unit.ap < 2 ? 'AP 不足' : undefined,
      targetKind: 'hex',
    },
    {
      id: 'flank',
      label: '包抄夾擊',
      apCost: 2,
      available: hasAdjacent && unit.ap >= 2,
      reason: !hasAdjacent ? '需鄰接敵軍' : unit.ap < 2 ? 'AP 不足' : undefined,
      targetKind: 'enemy-unit',
    },
    {
      id: 'siege',
      label: '築梯／衝車／砲擊',
      apCost: 2,
      available: structuresInRange.length > 0 && unit.ap >= 2,
      reason:
        structuresInRange.length === 0
          ? '射程內無城防結構（城牆／城門／箭塔）'
          : unit.ap < 2
            ? 'AP 不足'
            : undefined,
      targetKind: 'structure',
    },
    {
      id: 'defend',
      label: '防禦固守',
      apCost: 1,
      available: unit.ap >= 1,
      reason: unit.ap < 1 ? 'AP 不足' : undefined,
      targetKind: 'self',
    },
    {
      id: 'rally',
      label: '鼓舞士氣',
      apCost: 1,
      available: unit.isCommander && unit.ap >= 1,
      reason: !unit.isCommander ? '只有主將可鼓舞士氣' : unit.ap < 1 ? 'AP 不足' : undefined,
      targetKind: 'self',
    },
    {
      id: 'duel',
      label: '武將單挑',
      apCost: 2,
      available:
        unit.isCommander && Boolean(adjacentEnemyCommander) && unit.ap >= 2,
      reason: !unit.isCommander
        ? '只有主將可單挑'
        : !adjacentEnemyCommander
          ? '需鄰接敵方主將'
          : unit.ap < 2
            ? 'AP 不足'
            : undefined,
      targetKind: 'enemy-unit',
    },
    {
      id: 'retreat',
      label: '有序撤退',
      apCost: 0,
      available: true,
      targetKind: 'self',
    },
  ];
  return defs.map((d) => ({ ...d, description: COMMAND_DESCRIPTIONS[d.id] }));
}

const COMMAND_DEFS: Array<
  Pick<AvailableTacticalCommand, 'id' | 'label' | 'apCost' | 'targetKind'>
> = [
  { id: 'melee', label: '正面進攻', apCost: 2, targetKind: 'enemy-unit' },
  { id: 'ranged', label: '遠程齊射', apCost: 2, targetKind: 'enemy-unit' },
  { id: 'charge', label: '騎兵衝鋒', apCost: 3, targetKind: 'enemy-unit' },
  { id: 'fire', label: '火攻／震天雷', apCost: 2, targetKind: 'hex' },
  { id: 'flank', label: '包抄夾擊', apCost: 2, targetKind: 'enemy-unit' },
  { id: 'siege', label: '築梯／衝車／砲擊', apCost: 2, targetKind: 'structure' },
  { id: 'defend', label: '防禦固守', apCost: 1, targetKind: 'self' },
  { id: 'rally', label: '鼓舞士氣', apCost: 1, targetKind: 'self' },
  { id: 'duel', label: '武將單挑', apCost: 2, targetKind: 'enemy-unit' },
  { id: 'retreat', label: '有序撤退', apCost: 0, targetKind: 'self' },
];

export interface TacticalCommandTarget {
  unitId?: string;
  col?: number;
  row?: number;
}

/** UI 的指令分派：按指令 id 呼叫對應的引擎函式，不改引擎傷害公式。 */
export function executeTacticalCommand(
  battle: TacticalBattle,
  commandId: TacticalCommandId,
  actorId: string,
  target?: TacticalCommandTarget
): TacticalResult {
  switch (commandId) {
    case 'melee':
      if (!target?.unitId) return { battle, ok: false, error: '請選擇攻擊目標' };
      return attackTacticalUnit(battle, actorId, target.unitId);
    case 'ranged':
      if (!target?.unitId) return { battle, ok: false, error: '請選擇齊射目標' };
      return rangedVolley(battle, actorId, target.unitId);
    case 'charge':
      if (!target?.unitId) return { battle, ok: false, error: '請選擇衝鋒目標' };
      return chargeAttack(battle, actorId, target.unitId);
    case 'fire':
      if (target?.col === undefined || target?.row === undefined) {
        return { battle, ok: false, error: '請選擇火攻目標格' };
      }
      return fireAttack(battle, actorId, target.col, target.row);
    case 'flank':
      if (!target?.unitId) return { battle, ok: false, error: '請選擇包抄目標' };
      return flankAttack(battle, actorId, target.unitId);
    case 'siege':
      if (target?.col === undefined || target?.row === undefined) {
        return { battle, ok: false, error: '請選擇攻城目標' };
      }
      return siegeAttack(battle, actorId, target.col, target.row);
    case 'defend':
      return defendStance(battle, actorId);
    case 'rally':
      return rallyMorale(battle, actorId);
    case 'duel':
      if (!target?.unitId) return { battle, ok: false, error: '請選擇單挑對手' };
      return duelCommanders(battle, actorId, target.unitId);
    case 'retreat':
      return retreatUnit(battle, actorId);
    default:
      return { battle, ok: false, error: '未知的戰術指令' };
  }
}

/** 移動分派（UI 點選可達格移動，與指令分開）。 */
export function executeTacticalMove(
  battle: TacticalBattle,
  unitId: string,
  col: number,
  row: number
): TacticalResult {
  return moveTacticalUnit(battle, unitId, col, row);
}

/** 結束回合：燃燒／缺糧結算、AP 重置、換邊，引擎 endTacticalRound。 */
export function executeEndTacticalRound(battle: TacticalBattle): TacticalBattle {
  return endTacticalRound(battle);
}

/** 供 UI 判斷某格是否為已選單位的可達格。 */
export function getReachableHexKeys(battle: TacticalBattle, unitId: string): Set<string> {
  const map = getReachableTacticalHexes(battle, unitId);
  return new Set(map.keys());
}

/* ------------------------------------------------------------------ */
/* 戰後結算回寫                                                         */
/* ------------------------------------------------------------------ */

export interface BattleWritebackOptions {
  /** 俘虜處置（勝方為玩家時由玩家逐位選擇，key 為戰術單位 id；
   * 勝方非玩家時自動釋放；未指定的俘虜預設釋放） */
  captiveChoices?: Record<string, CaptiveChoice>;
  /** 已繳獲的寶物 id（UI 以 rollTreasureLoot 擲出後傳入） */
  lootedTreasureId?: string | null;
  /** 勝方武將登庸／繳獲寶物落腳的都市（預設取勝方第一座都市） */
  winnerCityId?: string | null;
  /** 攻城目標都市（Phase 3B-19）：攻城戰攻方獲勝時改屬攻方 */
  siegeCityId?: string | null;
  /** 攻城發起部隊（Phase 3B-19）：攻城勝利後移入城格 */
  siegeAttackerUnitId?: string | null;
}

export interface BattleWritebackSummary {
  winnerFactionId: string | null;
  winnerName: string;
  killedUnitNames: string[];
  retreatedUnitNames: string[];
  survivorUpdates: Array<{ unitId: string; name: string; strength: number }>;
  /** 被俘武將姓名（按被俘順序） */
  captiveNames: string[];
  /** 每位俘虜的處置結果文字（與 captiveNames 一一對應） */
  captiveOutcomes: string[];
  lootedTreasureName: string | null;
  goldGained: number;
  /** 攻城勝利後改屬的都市名（Phase 3B-19；無攻陷時為 null） */
  capturedCityName: string | null;
  notes: string[];
}

function createLogEntry(
  year: number,
  season: Season,
  text: string,
  type: LogEntry['type'] = 'info'
): LogEntry {
  return {
    id: `tactical_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    year,
    season,
    text,
    type,
  };
}

/* ------------------------------------------------------------------ */
/* 戰後報告（Phase 3B-24，俘虜與戰利品 UI 的邏輯層）                      */
/* ------------------------------------------------------------------ */

/** 戰利品呈現資料（供結果畫面顯示，與回寫步驟 3 的歸屬邏輯一致）。 */
export interface LootDisplay {
  status: 'pending' | 'looted' | 'none';
  treasureId: string | null;
  treasureName: string | null;
  treasureGrade: string | null;
  treasureEffect: string | null;
  /** 歸屬：勝方主將姓名，或無主將時落腳的勝方都市名 */
  recipientName: string | null;
  recipientKind: 'general' | 'city' | null;
  /** 未繳獲的原因（status 為 none 時） */
  reason: string | null;
}

/** 戰後摘要（供結果畫面底部顯示，數字與回寫結果一致）。 */
export interface BattleSummary {
  winnerFactionId: string | null;
  winnerName: string;
  rounds: number;
  killedNames: string[];
  retreatedNames: string[];
  survivorNames: Array<{ name: string; hp: number }>;
  /** 敗方俘虜人數（勝方主將中途被俘、戰後救回者不在此列） */
  captiveCount: number;
  captiveNames: string[];
  /** 贖金總額：勝方為玩家時按玩家選擇的贖金數 ×300，否則為 0 */
  ransomGold: number;
  loot: LootDisplay;
}

/** 戰鬥中新增的俘虜（以前一場戰場狀態比對，處置後移出池者不算新增）。 */
export function getNewCaptives(
  prevBattle: TacticalBattle,
  nextBattle: TacticalBattle
): TacticalUnit[] {
  return nextBattle.capturedCommanderIds
    .filter((id) => !prevBattle.capturedCommanderIds.includes(id))
    .map((id) => nextBattle.units[id])
    .filter((u): u is TacticalUnit => Boolean(u));
}

/** 敗方俘虜（勝方主將中途被俘、戰後救回者不在此列）。 */
export function getLoserCaptives(battle: TacticalBattle): TacticalUnit[] {
  if (!battle.winnerFactionId) return [];
  return battle.capturedCommanderIds
    .map((id) => battle.units[id])
    .filter(
      (u): u is TacticalUnit =>
        Boolean(u) && u.factionId !== battle.winnerFactionId
    );
}

/**
 * 戰利品歸屬（與 applyBattleResultToState 步驟 3 一致）：
 * 勝方主將（isCommander 且有 generalId 的勝方部隊）優先，否則落腳勝方第一座都市。
 */
export function getLootRecipient(
  state: GameState,
  battle: TacticalBattle
): { kind: 'general' | 'city'; name: string } | null {
  const winnerId = battle.winnerFactionId;
  if (!winnerId) return null;
  const winnerCommander = Object.values(battle.units).find(
    (u) => u.factionId === winnerId && u.isCommander && u.generalId
  );
  if (winnerCommander) {
    return { kind: 'general', name: winnerCommander.generalName ?? winnerCommander.name };
  }
  const winnerCity = Object.values(state.cities).find((c) => c.factionId === winnerId);
  if (winnerCity) return { kind: 'city', name: winnerCity.name };
  return null;
}

/**
 * 戰利品呈現：loot 為 null 時尚未擲骰（pending）；有繳獲時給寶物名稱／
 * 品級／效果與歸屬；未繳獲時給原因（無俘虜可繳獲／俘虜身上無寶物／擲骰未中）。
 * 未繳獲的原因以 rollTreasureLoot 的繳獲來源（俘虜池第一位）為準。
 */
export function getLootDisplay(
  state: GameState,
  battle: TacticalBattle,
  loot: { looted: boolean; treasureId: string | null; roll: number } | null
): LootDisplay {
  const empty: LootDisplay = {
    status: 'pending',
    treasureId: null,
    treasureName: null,
    treasureGrade: null,
    treasureEffect: null,
    recipientName: null,
    recipientKind: null,
    reason: null,
  };
  if (!loot) return empty;
  if (loot.looted && loot.treasureId) {
    const treasure = state.treasures[loot.treasureId];
    const recipient = getLootRecipient(state, battle);
    return {
      status: 'looted',
      treasureId: loot.treasureId,
      treasureName: treasure?.name ?? loot.treasureId,
      treasureGrade: treasure?.grade ?? null,
      treasureEffect: treasure?.effectSummary ?? null,
      recipientName: recipient?.name ?? null,
      recipientKind: recipient?.kind ?? null,
      reason: null,
    };
  }
  const sourceId = battle.capturedCommanderIds[0] ?? null;
  const source = sourceId ? battle.units[sourceId] : undefined;
  let reason = '擲骰未中（繳獲機率 50%）';
  if (!source) reason = '本戰無俘虜可繳獲';
  else if (source.treasureIds.length === 0) reason = '俘虜身上無寶物';
  return { ...empty, status: 'none', reason };
}

/** 戰後摘要：勝負、陣亡／撤退／存活、俘虜人數、贖金總額、戰利品。 */
export function buildBattleSummary(
  state: GameState,
  battle: TacticalBattle,
  captiveChoices: Record<string, CaptiveChoice>,
  loot: { looted: boolean; treasureId: string | null; roll: number } | null
): BattleSummary {
  const winnerId = battle.winnerFactionId;
  const winnerName = winnerId
    ? (state.factions[winnerId]?.name ?? winnerId)
    : '無';
  const units = Object.values(battle.units);
  const loserCaptives = getLoserCaptives(battle);
  const playerWon = winnerId === state.playerFactionId;
  const ransomCount = playerWon
    ? loserCaptives.filter((u) => captiveChoices[u.id] === 'ransom').length
    : 0;
  return {
    winnerFactionId: winnerId,
    winnerName,
    rounds: battle.round,
    killedNames: units
      .filter((u) => u.hp <= 0 && !u.retreated)
      .map((u) => u.name),
    retreatedNames: units.filter((u) => u.retreated).map((u) => u.name),
    survivorNames: units
      .filter((u) => u.hp > 0 && !u.retreated)
      .map((u) => ({ name: u.name, hp: u.hp })),
    captiveCount: loserCaptives.length,
    captiveNames: loserCaptives.map((u) => u.generalName ?? u.name),
    ransomGold: ransomCount * 300,
    loot: getLootDisplay(state, battle, loot),
  };
}

/* ------------------------------------------------------------------ */
/* 完整戰報（Phase 3B-26，戰鬥線第 7 項：攻城流程／動畫音效／戰報）      */
/* ------------------------------------------------------------------ */

/** 單一陣營的損失統計：陣亡計全額兵力，存活／撤退計損失的兵力。 */
export interface FactionBattleLoss {
  factionId: string;
  factionName: string;
  killedNames: string[];
  retreatedNames: string[];
  survivorNames: Array<{ name: string; hp: number }>;
  /** 總損兵：陣亡 maxHp 全額 ＋ 存活／撤退（maxHp − hp） */
  damageTaken: number;
}

/** 完整戰報：結果畫面的戰報區塊與編年史寫入共用同一份文字。 */
export interface BattleReport {
  /** 標題行：種類／目標都市／勝方／回合／城門狀態／攻陷結果 */
  title: string;
  attackerLossLine: string;
  defenderLossLine: string;
  captiveLootLine: string;
  /** 攻城戰的城防狀態行（野戰為 null） */
  siegeLine: string | null;
  /** 依序排列的全部行（標題、攻方損失、守方損失、俘虜戰利品、城防） */
  lines: string[];
  attackerLoss: FactionBattleLoss;
  defenderLoss: FactionBattleLoss;
}

const CAPTIVE_CHOICE_LABELS: Record<CaptiveChoice, string> = {
  recruit: '登庸入隊（忠誠 70）',
  ransom: '贖回（得金 300）',
  release: '釋放',
  execute: '處決',
};

function factionBattleLoss(
  state: GameState,
  battle: TacticalBattle,
  factionId: string
): FactionBattleLoss {
  const units = Object.values(battle.units).filter((u) => u.factionId === factionId);
  const killed = units.filter((u) => u.hp <= 0 && !u.retreated);
  const retreated = units.filter((u) => u.retreated);
  const survivors = units.filter((u) => u.hp > 0 && !u.retreated);
  const damageTaken =
    killed.reduce((sum, u) => sum + u.maxHp, 0) +
    [...retreated, ...survivors].reduce((sum, u) => sum + (u.maxHp - u.hp), 0);
  return {
    factionId,
    factionName: state.factions[factionId]?.name ?? factionId,
    killedNames: killed.map((u) => u.name),
    retreatedNames: retreated.map((u) => u.name),
    survivorNames: survivors.map((u) => ({ name: u.name, hp: u.hp })),
    damageTaken,
  };
}

function lossLine(role: string, loss: FactionBattleLoss): string {
  const killedPart =
    loss.killedNames.length > 0
      ? `陣亡 ${loss.killedNames.length}（${loss.killedNames.join('、')}）`
      : '陣亡 0';
  return `${role}${loss.factionName}：${killedPart}、撤退 ${loss.retreatedNames.length}、存活 ${loss.survivorNames.length}，損兵 ${loss.damageTaken}`;
}

/**
 * 完整戰報（雙方損失、俘虜與處置、戰利品、攻城結果）。
 * 數字以戰場終局狀態計：maxHp 即開戰兵力（世界部隊 strength），
 * 故損兵＝maxHp − 殘餘 hp，陣亡計全額；與回寫結果一致。
 */
export function buildFullBattleReport(
  state: GameState,
  battle: TacticalBattle,
  captiveChoices: Record<string, CaptiveChoice>,
  loot: { looted: boolean; treasureId: string | null; roll: number } | null,
  opts?: { capturedCityName?: string | null; siegeCityName?: string | null }
): BattleReport {
  const winnerId = battle.winnerFactionId;
  const winnerName = winnerId
    ? (state.factions[winnerId]?.name ?? winnerId)
    : '無';
  const playerWon = winnerId === state.playerFactionId;
  const attackerLoss = factionBattleLoss(state, battle, battle.attackerFactionId);
  const defenderLoss = factionBattleLoss(state, battle, battle.defenderFactionId);
  const attackerLossLine = lossLine('攻方', attackerLoss);
  const defenderLossLine = lossLine('守方', defenderLoss);
  const loserCaptives = getLoserCaptives(battle);
  const summary = buildBattleSummary(state, battle, captiveChoices, loot);
  const captivePart =
    loserCaptives.length === 0
      ? '俘虜：無'
      : `俘虜 ${loserCaptives.length} 位：${loserCaptives
          .map((u) => {
            const name = u.generalName ?? u.name;
            if (!playerWon) return `${name}（由勝方處置，自動釋放）`;
            const choice = captiveChoices[u.id] ?? 'release';
            return `${name}（${CAPTIVE_CHOICE_LABELS[choice]}）`;
          })
          .join('、')}`;
  const lootPart =
    summary.loot.status === 'looted'
      ? `戰利品：繳獲寶物「${summary.loot.treasureName}」`
      : summary.loot.status === 'pending'
        ? '戰利品：結算中'
        : `戰利品：未繳獲（${summary.loot.reason ?? '無戰利品'}）`;
  const captiveLootLine = `${captivePart}；${lootPart}`;
  let siegeLine: string | null = null;
  // 未分勝負（回寫未結束的戰鬥時，測試用）不寫「無獲勝」。
  const resultPart = winnerId ? `${winnerName}獲勝` : '未分勝負';
  let title = `【戰報】${battle.kind === 'siege' ? `攻城戰${opts?.siegeCityName ? `「${opts.siegeCityName}」` : ''}` : '野戰'}：${resultPart}（第 ${battle.round} 回合`;
  if (battle.kind === 'siege') {
    const structures = getSiegeStructureStatus(battle);
    const gate = structures.find((s) => s.kind === 'gate');
    const towers = structures.filter((s) => s.kind === 'tower');
    const walls = structures.filter((s) => s.kind === 'wall');
    const wallHp = walls.reduce((sum, s) => sum + s.hp, 0);
    const wallMax = walls.reduce((sum, s) => sum + s.maxHp, 0);
    siegeLine =
      `城防：城門 ${gate ? `${gate.hp}／${gate.maxHp}（${SIEGE_STAGE_LABELS[gate.stage]}）` : '—'}` +
      `、箭塔 ${towers.map((t) => `${t.hp}／${t.maxHp}（${SIEGE_STAGE_LABELS[t.stage]}）`).join('、') || '—'}` +
      `、城牆合計 ${wallHp}／${wallMax}` +
      // Phase 3B-26 戰報追加：破門回合與攻城手段使用次數（引擎追蹤）。
      (battle.gateBreachedRound !== null ? `；城門於第 ${battle.gateBreachedRound} 回合攻破` : '') +
      (battle.siegeAttackCount > 0 ? `；攻城攻擊 ${battle.siegeAttackCount} 次` : '');
    const gatePart = gate
      ? gate.stage === 'broken'
        ? '城門已破'
        : `城門殘 ${gate.hp}／${gate.maxHp}`
      : '城門已破';
    const capturedPart = opts?.capturedCityName
      ? `，攻陷「${opts.capturedCityName}」`
      : battle.phase === 'attacker_won'
        ? ''
        : '，未攻陷';
    title += `，${gatePart}${capturedPart}`;
  }
  title += '）';
  const lines = [
    title,
    attackerLossLine,
    defenderLossLine,
    captiveLootLine,
    ...(siegeLine ? [siegeLine] : []),
  ];
  return {
    title,
    attackerLossLine,
    defenderLossLine,
    captiveLootLine,
    siegeLine,
    lines,
    attackerLoss,
    defenderLoss,
  };
}

/**
 * 戰鬥結果回寫遊戲狀態（至少俘虜與戰利品落地，部隊兵力按引擎結果回寫）：
 * - 存活部隊：strength ＝ 戰術殘餘 HP，AP 歸零（此戰已耗盡本季行動力）
 * - 陣亡部隊（HP 歸零且未撤退）：刪除
 * - 撤退部隊：保留，strength ＝ 殘餘 HP
 * - 俘虜：勝方為玩家時按玩家選擇處置（登庸／贖金／釋放／處決）；
 *   勝方非玩家時自動釋放（敵方處置不在本次範圍）
 * - 戰利品：繳獲的寶物由被俘武將轉給勝方主將（無主將武將時落腳勝方都市）
 * - 攻城戰（Phase 3B-19）：攻方獲勝時目標都市改屬攻方（captureCity，
 *   太守與駐軍武將下野在野），發起部隊移入城格；攻方敗北或野戰時
 *   都市不動
 */
export function applyBattleResultToState(
  state: GameState,
  battle: TacticalBattle,
  opts: BattleWritebackOptions = {}
): { state: GameState; summary: BattleWritebackSummary } {
  const summary: BattleWritebackSummary = {
    winnerFactionId: battle.winnerFactionId,
    winnerName: battle.winnerFactionId
      ? state.factions[battle.winnerFactionId]?.name ?? battle.winnerFactionId
      : '無',
    killedUnitNames: [],
    retreatedUnitNames: [],
    survivorUpdates: [],
    captiveNames: [],
    captiveOutcomes: [],
    lootedTreasureName: null,
    goldGained: 0,
    capturedCityName: null,
    notes: [],
  };
  let newUnits = { ...state.units };
  let newCaravans = { ...state.caravans };
  let newSupplyConvoys = { ...(state.supplyConvoys ?? {}) };
  let newRelations = { ...(state.relations ?? {}) };
  let newLockedEngagements = { ...(state.lockedEngagements ?? {}) };
  let newPendingCityCaptures = [...(state.pendingCityCaptures ?? [])];
  let newPendingConsortOffersFromCapture = [...(state.pendingConsortOffers ?? [])];
  let newGenerals = { ...state.generals };
  let newTreasures = { ...state.treasures };
  let newFactions = { ...state.factions };
  let newCities = { ...state.cities };
  let newTiles = { ...state.tiles };
  let newLogs = [...state.logs];
  // 單挑被俘的敗方部隊（Phase 3B-21）：戰後就地解散，不留無將之兵。
  // 俘虜池為清單：可能有多位單挑被俘者，逐位記錄。
  const duelCaptiveLoserIds: string[] = [];

  // 1. 部隊兵力回寫
  for (const tu of Object.values(battle.units)) {
    const worldUnit = newUnits[tu.id];
    if (!worldUnit) continue;
    if (tu.hp <= 0 && !tu.retreated) {
      delete newUnits[tu.id];
      summary.killedUnitNames.push(tu.name);
    } else {
      const strength = Math.max(1, tu.hp);
      // 單挑被俘（Phase 3B-20）：被俘武將的部隊存活下來（兵力剩 1 以上、
      // isCommander 已失效）。Phase 3B-21 起不再卸將留隊——戰後直接解散
      // （見本函式末尾的 disbandLeaderlessUnits），俘虜走既有四選一處置；
      // 勝方主將中途被俘、戰後由勝方救回者（非敗方俘虜）不在此列，部隊保留。
      if (
        battle.capturedCommanderIds.includes(tu.id) &&
        tu.hp > 0 &&
        battle.winnerFactionId !== null &&
        tu.factionId !== battle.winnerFactionId
      ) {
        duelCaptiveLoserIds.push(tu.id);
      }
      let updatedArmyCorps = worldUnit.armyCorps;
      if (worldUnit.armyCorps && worldUnit.armyCorps.divisions.length > 0) {
        const prevTotal = worldUnit.armyCorps.divisions.reduce((s, d) => s + Math.max(0, d.soldiers), 0);
        // L20：戰術戰場不追蹤傷兵，故由戰損推導新增傷兵——依大會戰陸戰死傷比
        // （亡 60%／傷 40%，grandBattle.ts 計），損失×40% 為新增傷兵總數，
        // 按兵力占比分攤到各部曲並累加到既有傷兵上（大會戰回寫是直接帶入戰場
        // 傷兵數；戰術戰場無傷兵欄位，故以累加推導）；士氣直接取戰場殘值。
        const lost = Math.max(0, worldUnit.strength - strength);
        const newWoundedTotal = Math.round(lost * 0.4);
        const shares = worldUnit.armyCorps.divisions.map((div) =>
          prevTotal > 0 ? Math.max(0, div.soldiers) / prevTotal : 1 / worldUnit.armyCorps!.divisions.length
        );
        const addedWounded = shares.map((share) => Math.round(newWoundedTotal * share));
        const scaledDivs = worldUnit.armyCorps.divisions.map((div, i) => ({
          ...div,
          soldiers: Math.round(strength * shares[i]),
          wounded: Math.max(0, (div.wounded ?? 0) + addedWounded[i]),
          morale: Math.max(0, Math.min(100, Math.round(tu.morale))),
        }));
        const diff = strength - scaledDivs.reduce((s, d) => s + d.soldiers, 0);
        const wDiff = newWoundedTotal - addedWounded.reduce((s, x) => s + x, 0);
        const cmdIdx = Math.max(0, scaledDivs.findIndex((d) => d.slot === 'commander'));
        scaledDivs[cmdIdx] = {
          ...scaledDivs[cmdIdx],
          soldiers: Math.max(1, scaledDivs[cmdIdx].soldiers + diff),
          wounded: Math.max(0, scaledDivs[cmdIdx].wounded + wDiff),
        };
        updatedArmyCorps = {
          ...worldUnit.armyCorps,
          divisions: scaledDivs,
        };
      }
      newUnits[tu.id] = {
        ...worldUnit,
        strength,
        ap: 0,
        ...(updatedArmyCorps ? { armyCorps: updatedArmyCorps } : {}),
      };
      summary.survivorUpdates.push({ unitId: tu.id, name: tu.name, strength });
      if (tu.retreated) summary.retreatedUnitNames.push(tu.name);
    }
  }

  // 2. 俘虜處置（只處置敗方主將：勝方主將若中途被俘、戰後由勝方救回，不處置；
  //    俘虜池為清單，按被俘順序逐位處置，每位可選不同處置）
  const winnerId = battle.winnerFactionId;
  const capturedUnits = battle.capturedCommanderIds
    .map((id) => battle.units[id])
    .filter((u): u is TacticalUnit => Boolean(u));
  const loserCaptives = capturedUnits.filter((u) => u.factionId !== winnerId);
  const rescuedCaptives = capturedUnits.filter((u) => u.factionId === winnerId);
  const winnerCityId =
    opts.winnerCityId ??
    Object.values(state.cities).find((c) => c.factionId === winnerId)?.id ??
    null;
  const playerWon = winnerId === state.playerFactionId;
  const capturedMetasForConsorts: CapturedGeneralMeta[] = [];
  for (const captured of loserCaptives) {
    const captiveGeneral = captured.generalId ? newGenerals[captured.generalId] : undefined;
    if (!captiveGeneral || !winnerId) continue;
    capturedMetasForConsorts.push({
      general: captiveGeneral,
      wasRuler: captiveGeneral.isRuler,
      originalFactionId: captiveGeneral.factionId,
    });
    summary.captiveNames.push(captiveGeneral.name);
    const choice: CaptiveChoice = playerWon
      ? (opts.captiveChoices?.[captured.id] ?? 'release')
      : 'release';
    if (playerWon) {
      // 引擎結算（登庸／贖金／釋放／處決的附帶效果說明文字）
      const resolved = resolveCapturedCommander(battle, captured.id, choice);
      if (resolved.ok) {
        if (choice === 'recruit') {
          newGenerals[captiveGeneral.id] = {
            ...captiveGeneral,
            status: 'active',
            factionId: winnerId,
            loyalty: 70,
            cityId: winnerCityId ?? captiveGeneral.cityId,
            // Phase 3C 使用者追加決定：被俘的君主／一門投降歸順即失去豁免
            // 身分，role 降為 general、清除 isRuler，忠誠 70（DEMOTED_LOYALTY）。
            role: isLoyaltyExempt(captiveGeneral) ? 'general' : captiveGeneral.role,
            isRuler: isLoyaltyExempt(captiveGeneral) ? false : captiveGeneral.isRuler,
          };
          summary.captiveOutcomes.push(`${captiveGeneral.name} 登庸入隊（忠誠 70）`);
        } else if (choice === 'ransom') {
          const faction = newFactions[winnerId];
          if (faction) {
            newFactions[winnerId] = { ...faction, gold: faction.gold + 300 };
            summary.goldGained += 300;
          }
          summary.captiveOutcomes.push(`${captiveGeneral.name} 贖回，得金 300`);
        } else if (choice === 'release') {
          summary.captiveOutcomes.push(`${captiveGeneral.name} 已釋放`);
        } else {
          newGenerals[captiveGeneral.id] = { ...captiveGeneral, status: 'deceased' };
          summary.captiveOutcomes.push(`${captiveGeneral.name} 已處決`);
        }
        if (resolved.note) summary.notes.push(resolved.note);
      }
    } else {
      // 勝方非玩家：敵方處置不在本次範圍，自動釋放
      summary.captiveOutcomes.push(`${captiveGeneral.name} 被敵方釋放`);
    }
  }
  if (!playerWon && loserCaptives.length > 0) {
    summary.notes.push('勝方非玩家，俘虜由敵方處置（本次自動釋放）');
  }
  for (const rescued of rescuedCaptives) {
    if (!winnerId) break;
    summary.notes.push(
      `${rescued.generalName ?? rescued.name}中途被俘，戰後由勝方救回，不另處置`
    );
  }

  // 3. 戰利品：由俘虜池第一位（最早被俘）主將轉給勝方主將。
  //    繳獲來源以 rollTreasureLoot 為準（俘虜池第一位）；此處只在有敗方
  //    俘虜持有該寶物時才轉移，勝方主將中途被俘的情形不轉移（沿用舊規則）。
  if (opts.lootedTreasureId && winnerId) {
    const treasure = newTreasures[opts.lootedTreasureId];
    const holder = loserCaptives.find((u) => {
      const g = u.generalId ? newGenerals[u.generalId] : undefined;
      return g?.treasureIds?.includes(opts.lootedTreasureId!);
    });
    if (treasure && holder?.generalId) {
      const winnerCommander = Object.values(battle.units).find(
        (u) => u.factionId === winnerId && u.isCommander && u.generalId
      );
      const holderId = winnerCommander?.generalId ?? null;
      newTreasures[opts.lootedTreasureId] = {
        ...treasure,
        ownerGeneralId: holderId,
        cityId: holderId ? null : winnerCityId,
      };
      // 從被俘武將身上移除
      const holderGeneral = newGenerals[holder.generalId];
      newGenerals[holder.generalId] = {
        ...holderGeneral,
        treasureIds: holderGeneral.treasureIds.filter((t) => t !== opts.lootedTreasureId),
      };
      summary.lootedTreasureName = treasure.name;
    }
  }

  // 4. 攻城勝利：目標都市改屬攻方（Phase 3B-19）。攻方敗北、野戰、
  //    或都市已屬勝方時不動。發起部隊若存活，移入城格。
  if (
    opts.siegeCityId &&
    battle.kind === 'siege' &&
    battle.phase === 'attacker_won' &&
    winnerId
  ) {
    const city = newCities[opts.siegeCityId];
    if (city && city.factionId !== winnerId) {
      const interim: GameState = {
        ...state,
        units: newUnits,
        caravans: newCaravans,
        supplyConvoys: newSupplyConvoys,
        relations: newRelations,
        lockedEngagements: newLockedEngagements,
        pendingCityCaptures: newPendingCityCaptures,
        pendingConsortOffers: newPendingConsortOffersFromCapture,
        generals: newGenerals,
        treasures: newTreasures,
        factions: newFactions,
        cities: newCities,
        tiles: newTiles,
        logs: newLogs,
      };
      const cap = captureCity(interim, opts.siegeCityId, winnerId);
      if (cap.ok) {
        newUnits = { ...cap.state.units };
        newCaravans = { ...cap.state.caravans };
        newSupplyConvoys = { ...(cap.state.supplyConvoys ?? {}) };
        newRelations = { ...(cap.state.relations ?? {}) };
        newLockedEngagements = { ...(cap.state.lockedEngagements ?? {}) };
        newPendingCityCaptures = [...(cap.state.pendingCityCaptures ?? [])];
        newPendingConsortOffersFromCapture = [...(cap.state.pendingConsortOffers ?? [])];
        newGenerals = { ...cap.state.generals };
        newTreasures = { ...cap.state.treasures };
        newFactions = { ...cap.state.factions };
        newCities = { ...cap.state.cities };
        newTiles = { ...cap.state.tiles };
        const winnerF = newFactions[winnerId];
        if (winnerF) {
          const cpGain = winnerF.culture !== city.culture ? 40 : 25;
          newFactions[winnerId] = {
            ...winnerF,
            culturePoints: (winnerF.culturePoints ?? 0) + cpGain,
          };
        }
        summary.capturedCityName = city.name;
        summary.notes.push(`攻陷「${city.name}」，都市改屬${summary.winnerName}`);
        const initiator =
          opts.siegeAttackerUnitId != null
            ? newUnits[opts.siegeAttackerUnitId]
            : undefined;
        if (initiator && initiator.factionId === winnerId) {
          newUnits[initiator.id] = { ...initiator, col: city.col, row: city.row };
        }
      }
    }
  } else if (opts.siegeCityId && newCities[opts.siegeCityId] && battle.phase !== 'attacker_won') {
    const city = newCities[opts.siegeCityId];
    const defLoss = battle.phase === 'defender_won' ? 8 : 12;
    const oldDef = city.defense;
    const newDef = Math.max(10, oldDef - defLoss);
    const popLossRatio = battle.phase === 'defender_won' ? 0.05 : 0.07;
    const minPop = Math.min(city.population, 5000);
    const nextPop = Math.max(minPop, Math.round(city.population * (1 - popLossRatio)));
    const popLoss = city.population - nextPop;
    if (newDef < oldDef || popLoss > 0) {
      newCities[city.id] = { ...city, defense: newDef, population: nextPop };
      summary.notes.push(
        `「${city.name}」守城受損，城防 -${oldDef - newDef}（剩 ${newDef}）、人口 -${popLoss.toLocaleString()}`
      );
      const rec = reconcileCityScaleOnPopulationDrop(
        { ...state, cities: newCities, tiles: newTiles, logs: newLogs },
        city.id
      );
      if (rec.downgraded) {
        newCities = { ...rec.state.cities };
        newTiles = { ...rec.state.tiles };
        newLogs = rec.state.logs;
        summary.notes.push(
          `「${city.name}」規模降至 Lv.${rec.newScale}${
            rec.demolishedCount > 0 ? `，外圈 ${rec.demolishedCount} 座設施荒廢拆除` : ''
          }`
        );
      }
    }
  } else if (!opts.siegeCityId) {
    // 城池附近發生野戰：戰火波及 3 格內都市，人口減少 2.5%
    const participantPos = Object.keys(battle.units)
      .map((id) => state.units[id])
      .find((u): u is Unit => Boolean(u));
    if (participantPos) {
      for (const c of Object.values(newCities)) {
        if (hexDistance(c, participantPos) > 3) continue;
        const minPop = Math.min(c.population, 5000);
        const nextPop = Math.max(minPop, Math.round(c.population * 0.975));
        const popLoss = c.population - nextPop;
        if (popLoss > 0) {
          newCities[c.id] = { ...c, population: nextPop };
          summary.notes.push(`戰火波及「${c.name}」，人口 -${popLoss.toLocaleString()}`);
          const rec = reconcileCityScaleOnPopulationDrop(
            { ...state, cities: newCities, tiles: newTiles, logs: newLogs },
            c.id
          );
          if (rec.downgraded) {
            newCities = { ...rec.state.cities };
            newTiles = { ...rec.state.tiles };
            newLogs = rec.state.logs;
            summary.notes.push(
              `「${c.name}」規模降至 Lv.${rec.newScale}${
                rec.demolishedCount > 0 ? `，外圈 ${rec.demolishedCount} 座設施荒廢拆除` : ''
              }`
            );
          }
        }
      }
    }
  }
  if (!summary.capturedCityName && winnerId && newFactions[winnerId]) {
    newFactions[winnerId] = {
      ...newFactions[winnerId],
      culturePoints: (newFactions[winnerId].culturePoints ?? 0) + 10,
    };
  }

  // 5. 編年史
  const outcomeText =
    battle.phase === 'attacker_won'
      ? `戰術戰場：${summary.winnerName}獲勝`
      : battle.phase === 'defender_won'
        ? `戰術戰場：${summary.winnerName}獲勝`
        : '戰術戰場結束';
  newLogs.unshift(
    createLogEntry(
      state.year,
      state.season,
      summary.killedUnitNames.length > 0
        ? `${outcomeText}，陣亡：${summary.killedUnitNames.join('、')}`
        : outcomeText,
      'info'
    )
  );
  for (const outcome of summary.captiveOutcomes) {
    newLogs.unshift(createLogEntry(state.year, state.season, outcome, 'info'));
  }
  // 贖金總額（Phase 3B-24）：逐位「贖回，得金 300」之外另記一筆總額，
  // 與結果畫面的戰後摘要一致。
  if (summary.goldGained > 0) {
    newLogs.unshift(
      createLogEntry(
        state.year,
        state.season,
        `此戰俘虜贖金共得金 ${summary.goldGained}`,
        'info'
      )
    );
  }
  if (summary.lootedTreasureName) {
    newLogs.unshift(
      createLogEntry(state.year, state.season, `繳獲寶物「${summary.lootedTreasureName}」`, 'info')
    );
  }
  if (summary.capturedCityName) {
    newLogs.unshift(
      createLogEntry(
        state.year,
        state.season,
        `攻陷「${summary.capturedCityName}」，都市改屬${summary.winnerName}`,
        'info'
      )
    );
  }

  // 完整戰報（Phase 3B-26）：標題、雙方損失、俘虜與戰利品，與結果畫面
  // 的戰報區塊同一份文字（buildFullBattleReport）。既有條目保留不動，
  // 戰報另寫三條；unshift 倒序寫入，使編年史中順序為標題 → 損失 → 俘虜戰利品。
  // 戰利品擲骰結果以回寫 opts 為準（lootedTreasureId 有值即繳獲）；
  // 未繳獲的原因由 getLootDisplay 按俘虜池第一位推斷（roll 不影響原因）。
  const effectiveChoices: Record<string, CaptiveChoice> = playerWon
    ? (opts.captiveChoices ?? {})
    : Object.fromEntries(loserCaptives.map((u) => [u.id, 'release' as CaptiveChoice]));
  const fullReport = buildFullBattleReport(
    state,
    battle,
    effectiveChoices,
    {
      looted: Boolean(opts.lootedTreasureId),
      treasureId: opts.lootedTreasureId ?? null,
      roll: 0,
    },
    {
      capturedCityName: summary.capturedCityName,
      siegeCityName: opts.siegeCityId
        ? (state.cities[opts.siegeCityId]?.name ?? null)
        : null,
    }
  );
  newLogs.unshift(
    createLogEntry(state.year, state.season, fullReport.captiveLootLine, 'info')
  );
  newLogs.unshift(
    createLogEntry(state.year, state.season, fullReport.defenderLossLine, 'info')
  );
  newLogs.unshift(
    createLogEntry(state.year, state.season, fullReport.attackerLossLine, 'info')
  );
  newLogs.unshift(
    createLogEntry(state.year, state.season, fullReport.title, 'milestone')
  );

  // 6. 單挑被俘的敗方部隊就地解散（Phase 3B-21）：帶隊武將在單挑中被俘，
  //    部隊不得留為無將之兵。只處理本場戰鬥的該支部隊，不全圖掃描；
  //    400 人口按統一解散規則加回出發城市（或最近自家城市）。
  let finalUnits = newUnits;
  let finalCities = newCities;
  let finalLogs = newLogs;
  if (duelCaptiveLoserIds.length > 0) {
    const loserNames = duelCaptiveLoserIds.map(
      (id) => battle.units[id]?.name ?? id
    );
    const assembled: GameState = {
      ...state,
      units: newUnits,
      generals: newGenerals,
      treasures: newTreasures,
      factions: newFactions,
      cities: newCities,
      tiles: newTiles,
      logs: newLogs,
    };
    const disbanded = disbandLeaderlessUnits(assembled, duelCaptiveLoserIds);
    finalUnits = disbanded.units;
    finalCities = disbanded.cities;
    finalLogs = disbanded.logs;
    summary.survivorUpdates = summary.survivorUpdates.filter(
      (s) => !duelCaptiveLoserIds.includes(s.unitId)
    );
    for (const loserName of loserNames) {
      summary.notes.push(`「${loserName}」帶隊武將被俘，部隊就地解散`);
    }
  }

  let finalPendingConsortOffers = [...newPendingConsortOffersFromCapture];
  let finalGeneralSpouses = { ...(state.generalSpouses ?? {}) };
  if (winnerId && capturedMetasForConsorts.length > 0) {
    const consortRes = collectBattleCapturedConsorts(
      {
        ...state,
        factions: newFactions,
        generals: newGenerals,
        generalSpouses: finalGeneralSpouses,
        pendingConsortOffers: finalPendingConsortOffers,
      },
      winnerId,
      capturedMetasForConsorts
    );
    newFactions = { ...consortRes.state.factions };
    finalGeneralSpouses = { ...(consortRes.state.generalSpouses ?? finalGeneralSpouses) };
    finalPendingConsortOffers = [...(consortRes.state.pendingConsortOffers ?? finalPendingConsortOffers)];
    for (const note of consortRes.notes) {
      summary.notes.push(note);
      finalLogs.unshift(createLogEntry(state.year, state.season, note, 'milestone'));
    }
  }

  return {
    state: {
      ...state,
      units: finalUnits,
      caravans: newCaravans,
      supplyConvoys: newSupplyConvoys,
      relations: newRelations,
      lockedEngagements: newLockedEngagements,
      pendingCityCaptures: newPendingCityCaptures,
      generals: newGenerals,
      treasures: newTreasures,
      factions: newFactions,
      cities: finalCities,
      tiles: newTiles,
      generalSpouses: finalGeneralSpouses,
      pendingConsortOffers: finalPendingConsortOffers,
      logs: finalLogs.slice(0, 75),
    },
    summary,
  };
}

/* ------------------------------------------------------------------ */
/* AI 對 AI 自動結算（Phase 3B-19）                                     */
/* ------------------------------------------------------------------ */

/**
 * 自動戰鬥：一律用 tacticalBattle.ts 的真引擎打完，不用簡化公式結算，
 * 保證與玩家手動打的傷害／士氣／俘虜規則一致。
 * 決策走 src/engine/tacticalAI.ts 的正式 AI（runAiFactionTurn，與
 * 戰術戰場 UI 的敵方回合同一套邏輯，不留兩套決策）：每支部隊每回合
 * 行動一次（撤退／單挑／攻城／相剋攻擊／鼓舞／火攻／移動／固守），
 * 行動完畢換邊。自動結算時不延遲、一次跑完。
 * 回合上限由引擎 checkVictory 保證（12 回合到即守方勝），迴圈另設
 * 48 次安全上限，不會無限迴圈。
 */
export function autoResolveBattle(battle: TacticalBattle): TacticalBattle {
  let current = battle;
  let guard = 0;
  while (current.phase === 'ongoing' && guard < 48) {
    guard++;
    current = runAiFactionTurn(current, current.turnFactionId);
  }
  return current;
}

export interface AiBattleResolution {
  state: GameState;
  battle: TacticalBattle | null;
  summary: BattleWritebackSummary | null;
  skippedReason?: string;
}

/**
 * 參戰部隊的世界地圖位置（供快速結算的包抄判定用；key 為部隊 id，
 * 取開戰時該部隊在世界地圖上的所在格）。
 */
function buildWorldPositions(state: GameState, unitIds: string[]): WorldMapPositions {
  const positions: WorldMapPositions = {};
  for (const id of unitIds) {
    const unit = state.units[id];
    if (unit) positions[id] = { col: unit.col, row: unit.row };
  }
  return positions;
}

/**
 * 結算一場待處理遭遇戰（AI 對 AI，由 App 在 endTurn 後呼叫；玩家參戰
 * 的待處理戰鬥不走此函式，改彈戰術戰場 UI）。
 * 流程：createBattleSession（攻城強制攻城戰＋目標都市）→ 結算
 * （分流，見下）→ rollTreasureLoot 擲寶物 → applyBattleResultToState
 * 回寫（含攻城勝利的都市歸屬），俘虜一律釋放（勝方非玩家，沿用第 2 項
 * 的自動釋放規則）。結算後清除 pendingBattle。會話建立失敗時亦清除
 * pendingBattle 並回傳原因，避免卡住。
 *
 * 結算分流（世界地圖戰鬥傷害結算，Phase 3B-13／3B-25「下一步」）：
 * - AI 對 AI 野戰 → 世界地圖快速結算 `quickResolveBattle`
 *  （`src/engine/worldMapBattle.ts`，與戰術戰場同一 `calculateDamage`
 *   乘法鏈，帶隊傷害一律相同；包抄按世界地圖位置判定）。
 * - 攻城戰（有城防結構與都市改屬）與玩家參戰（防禦性分支：App 正常
 *   不會把玩家參戰的待處理戰鬥送進來，改彈 UI）→ 維持整套戰術引擎
 *   `autoResolveBattle`（戰術 AI 決策、城防結構、單挑皆保留）。
 * 兩路之後的寶物擲骰與狀態回寫完全相同（俘虜四選一、都市改屬不變）。
 */
export function resolvePendingBattle(
  state: GameState,
  seedOverride?: number
): AiBattleResolution {
  const pending = state.pendingBattle;
  if (!pending) {
    return { state, battle: null, summary: null, skippedReason: '無待處理遭遇戰' };
  }
  const targetUnit = state.units[pending.targetUnitId];
  const session = createBattleSession(
    state,
    pending.attackerUnitId,
    pending.targetUnitId,
    seedOverride ?? pending.seed,
    {
      forceKind: pending.targetCityId ? 'siege' : undefined,
      targetCityId: pending.targetCityId ?? null,
      ambushFactionId: pending.ambush && targetUnit ? targetUnit.factionId : null,
    }
  );
  if ('error' in session) {
    return {
      state: { ...state, pendingBattle: null },
      battle: null,
      summary: null,
      skippedReason: session.error,
    };
  }
  // 結算分流：只有 AI 對 AI 野戰走快速結算；攻城戰與玩家參戰維持整套
  // 戰術引擎（理由見本函式檔頭註解）。世界位置取自開戰時的部隊所在格。
  const playerInvolved =
    session.attackerUnitIds.some(
      (id) => state.units[id]?.factionId === state.playerFactionId
    ) ||
    session.defenderUnitIds.some(
      (id) => state.units[id]?.factionId === state.playerFactionId
    );
  const useQuickResolve = session.kind === 'field' && !playerInvolved;
  const finalBattle = useQuickResolve
    ? quickResolveBattle(session.battle, seedOverride ?? pending.seed, {
        worldPositions: buildWorldPositions(state, [
          ...session.attackerUnitIds,
          ...session.defenderUnitIds,
        ]),
      }).battle
    : autoResolveBattle(session.battle);
  const loot = rollTreasureLoot(finalBattle);
  // 俘虜一律釋放（勝方非玩家）：逐位記入處置表。
  const captiveChoices: Record<string, CaptiveChoice> = {};
  for (const id of loot.battle.capturedCommanderIds) captiveChoices[id] = 'release';
  // Phase 3C-2 內應開門：攻城戰已開打，買通標記用掉後清除（只影響本次攻城）。
  const baseState =
    session.kind === 'siege'
      ? consumeCitySabotage(state, session.targetCityId)
      : state;
  const { state: next, summary } = applyBattleResultToState(baseState, loot.battle, {
    captiveChoices,
    lootedTreasureId: loot.looted ? loot.treasureId : null,
    siegeCityId: session.targetCityId,
    siegeAttackerUnitId: session.attackerUnitIds[0],
  });
  return {
    state: { ...next, pendingBattle: null },
    battle: loot.battle,
    summary,
  };
}
