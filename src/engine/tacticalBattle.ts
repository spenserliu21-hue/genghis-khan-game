/**
 * Phase 3B — 獨立 15×11 六角格戰術戰場引擎（方案 B）。
 *
 * 純函式、不可變狀態：每個操作都回傳一份新的 TacticalBattle，
 * 不修改傳入的戰場。隨機性一律走戰場內建的種子 RNG（mulberry32），
 * 測試可用固定 seed 重現，UI 則傳入不同 seed。
 *
 * 座標沿用 src/utils/hex.ts 的 odd-r 座標系（getNeighbors / hexDistance），
 * 不另創座標系統。兵種數值（attack / defense / range / maxAp / siege）
 * 沿用 src/data/cultures.ts 的 UNIT_COSTS。
 */
import { UNIT_COSTS } from '../data/cultures';
import type { AptitudeGrade, UnitAptitudes, UnitType } from '../types/game';
import { getNeighbors, hexDistance, hexKey, offsetToCube } from '../utils/hex';
import {
  attackerTraitBonus,
  attackerTreasureBonus,
  defenderBonus,
  defenderHasFortifyTrait,
  duelWoundBonus,
  effectiveDuelCombat,
  extraMaxAp,
  extraRange,
  formatBonusSuffix,
  hasTrait,
  moveCostForUnit,
  routChance,
  siegeTraitBonus,
  supplyMoraleLoss,
  wallRepairPerRound,
  type BonusPart,
} from './tacticalBonuses';

export const TACTICAL_COLS = 15;
export const TACTICAL_ROWS = 11;
export const TACTICAL_MAX_ROUNDS = 12;

/** 攻城戰城防結構初始 HP（Phase 3B-26 戰報／攻城準備共用同一份數字）。 */
export const SIEGE_GATE_MAX_HP = 300;
export const SIEGE_TOWER_MAX_HP = 120;
export const SIEGE_WALL_MAX_HP = 200;

export type TacticalTerrain = 'plains' | 'steppe' | 'forest' | 'desert' | 'hills' | 'river';

export type TacticalStructure = 'wall' | 'gate' | 'tower';

export interface TacticalCell {
  col: number;
  row: number;
  terrain: TacticalTerrain;
  /** 高低差：丘陵為 1，其餘為 0。攻擊方高於守方 +15%，低於守方 -10%。 */
  elevation: number;
  structure?: TacticalStructure;
  structureHp?: number;
  structureMaxHp?: number;
  burning?: boolean;
  burningTurns?: number;
}

export type TacticalUnitCategory = 'cavalry' | 'archer' | 'infantry' | 'siege' | 'naval' | 'support';

export interface TacticalCommander {
  generalId?: string;
  generalName?: string;
  leadership: number;
  combat: number;
  aptitudes: UnitAptitudes;
}

export interface TacticalUnitInput extends TacticalCommander {
  id: string;
  name: string;
  type: UnitType;
  factionId: string;
  col: number;
  row: number;
  hp: number;
  maxHp?: number;
  morale?: number;
  facing?: number;
  isCommander?: boolean;
  /** 帶隊武將特技（Phase 3B-25）：未填視為無特技 */
  traits?: string[];
  treasureIds?: string[];
  /**
   * 歷史事件計時修正（Phase 3C-3）：所屬勢力生效中的修正，小數
   * （+0.10 表 +10%）。attack 只影響對部隊傷害、siegeAttack 只影響
   * 對城防結構傷害、defense 為正值時減傷（乘在受傷上）；三者分開、
   * 不互相疊加到對方；未填視為 0。
   */
  attackModifier?: number;
  siegeAttackModifier?: number;
  defenseModifier?: number;
}

export interface TacticalUnit extends TacticalCommander {
  id: string;
  name: string;
  type: UnitType;
  category: TacticalUnitCategory;
  factionId: string;
  col: number;
  row: number;
  hp: number;
  maxHp: number;
  morale: number;
  ap: number;
  maxAp: number;
  range: number;
  facing: number;
  isCommander: boolean;
  defending: boolean;
  retreated: boolean;
  /** 毒箭中毒：毒箭弓手命中後掛上，持續 2 回合，每回合結束損失最大兵力 3%。 */
  poisoned?: boolean;
  poisonTurns?: number;
  /** 本回合是否已執行過行動（移動或攻擊／指令，每回合僅限一次）。 */
  actedThisTurn: boolean;
  /** 帶隊武將特技（Phase 3B-25）：戰場加成見 tacticalBonuses */
  traits: string[];
  treasureIds: string[];
  /** 歷史事件計時修正（Phase 3C-3，見 TacticalUnitInput）：未填視為 0。 */
  attackModifier: number;
  siegeAttackModifier: number;
  defenseModifier: number;
}

export type TacticalBattleKind = 'field' | 'siege';
export type TacticalBattlePhase = 'ongoing' | 'attacker_won' | 'defender_won';
export type CaptiveChoice = 'recruit' | 'ransom' | 'release' | 'execute';

export interface TacticalBattle {
  kind: TacticalBattleKind;
  cols: number;
  rows: number;
  round: number;
  maxRounds: number;
  phase: TacticalBattlePhase;
  winnerFactionId: string | null;
  attackerFactionId: string;
  defenderFactionId: string;
  turnFactionId: string;
  cells: TacticalCell[][];
  units: Record<string, TacticalUnit>;
  /** 缺糧斷補給：該陣營單位每回合結束士氣 -5。 */
  lowSupplyAttacker: boolean;
  lowSupplyDefender: boolean;
  /** 伏兵方（TR-11 孫子兵法觸發時，見 gameEngine.getAmbushForEncounter；\n   * 為 null 表示本場無伏擊。顯示伏擊橫幅用）。 */
  ambushFactionId: string | null;
  /** 被俘的敵方主將單位 id 清單（按被俘順序；主將 HP 歸零、單挑被俘、
   * 燃燒格燒死主將時產生，待戰後結算）。 */
  capturedCommanderIds: string[];
  /** 城門被攻破的回合（未破為 null；Phase 3B-26 戰報「破門回合」用）。 */
  gateBreachedRound: number | null;
  /** 攻城攻擊（築梯／衝車／砲擊）成功使用的次數（Phase 3B-26 戰報用）。 */
  siegeAttackCount: number;
  seed: number;
  rngState: number;
  log: string[];
}

export interface TacticalResult {
  battle: TacticalBattle;
  ok: boolean;
  error?: string;
  damage?: number;
  events?: string[];
  /** 單挑結果（僅 duelCommanders 回傳）：平手／勝負／被俘，供 UI 特寫視窗直接顯示 */
  duel?: DuelOutcome;
}

/**
 * 單挑結果。平手時 winnerId／loserId 為 null、無勝負效果；
 * 敗方被俘時 capturedId 為敗方部隊 id（進俘虜池 capturedCommanderIds）。
 */
export interface DuelOutcome {
  tied: boolean;
  winnerId: string | null;
  loserId: string | null;
  capturedId: string | null;
  wound: number;
  /** 俘虜判定擲值（有勝負時才有；非戰死 15%／戰死 70%） */
  captureRoll: number | null;
  captureChance: number | null;
}

/** 單挑平手判定寬容值：分數為浮點數（武勇＋統率／2＋隨機 0–20），嚴格相等幾乎不可能發生，故分數差在 0.5 以內視為平手。 */
export const DUEL_TIE_EPSILON = 0.5;
/** 單挑敗方被俘機率：未達戰死條件（受傷後兵力仍剩）15%。 */
export const DUEL_CAPTURE_CHANCE_NONLETHAL = 0.15;
/** 單挑敗方被俘機率：戰死條件觸發（30% 傷害會把兵力扣到歸零）70%，被俘就不用死。 */
export const DUEL_CAPTURE_CHANCE_LETHAL = 0.7;

export interface CaptiveResult {
  battle: TacticalBattle;
  ok: boolean;
  error?: string;
  choice?: CaptiveChoice;
  gold?: number;
  loyalty?: number;
  moraleEffect?: number;
  note?: string;
}

export interface LootResult {
  battle: TacticalBattle;
  looted: boolean;
  treasureId: string | null;
  roll: number;
}

/* ------------------------------------------------------------------ */
/* RNG：mulberry32，可注入種子，測試不 flaky                           */
/* ------------------------------------------------------------------ */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextRandom(battle: TacticalBattle): [number, number] {
  const rand = mulberry32(battle.rngState);
  const value = rand();
  // 推進狀態：取下一個種子，避免重複呼叫得到同一值。
  const nextState = (battle.rngState * 1664525 + 1013904223) >>> 0;
  return [value, nextState];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function cloneBattle(battle: TacticalBattle): TacticalBattle {
  return {
    ...battle,
    cells: battle.cells.map((row) => row.map((c) => ({ ...c }))),
    units: Object.fromEntries(
      Object.entries(battle.units).map(([id, u]) => [
        id,
        { ...u, traits: [...u.traits], treasureIds: [...u.treasureIds] },
      ])
    ),
    // 俘虜池為清單：複製一份，避免新舊戰場共用同一陣列。
    capturedCommanderIds: [...battle.capturedCommanderIds],
    log: [...battle.log],
  };
}

/** 俘虜池加入：去重，按被俘順序排列；後發生的俘虜不再覆寫先前的。 */
function addCapturedCommander(battle: TacticalBattle, unitId: string): void {
  if (!battle.capturedCommanderIds.includes(unitId)) {
    battle.capturedCommanderIds.push(unitId);
  }
}

/* ------------------------------------------------------------------ */
/* 兵種分類與相剋表                                                     */
/* ------------------------------------------------------------------ */

export function unitCategory(type: UnitType): TacticalUnitCategory {
  switch (type) {
    case 'scout':
    case 'mongol_light_cav':
    case 'mongol_horse_archer':
    case 'kheshig_guard':
    case 'islamic_mamluk':
    case 'european_knight':
    case 'desert_camel':
      return 'cavalry';
    case 'chinese_crossbow':
    case 'genoese_crossbow':
    case 'poison_archer':
      return 'archer';
    case 'chinese_heavy_inf':
    case 'kamakura_samurai':
    case 'european_pikeman':
    case 'assassin_corps':
      return 'infantry';
    case 'fire_bomb_squad':
    case 'siege_trebuchet':
    case 'indian_war_elephant':
      return 'siege';
    case 'warship':
      return 'naval';
    case 'worker':
    default:
      return 'support';
  }
}

/** 長槍方陣：騎兵正面衝鋒會遭反傷的兵種。 */
export const PIKE_UNIT_TYPES: UnitType[] = ['european_pikeman', 'chinese_heavy_inf'];

const COUNTER_TABLE: Record<TacticalUnitCategory, Partial<Record<TacticalUnitCategory, number>>> = {
  cavalry: { archer: 1.3, infantry: 0.85, cavalry: 1.0, siege: 1.0, naval: 0.9, support: 1.1 },
  archer: { infantry: 1.25, cavalry: 0.9, archer: 1.0, siege: 1.0, naval: 0.9, support: 1.1 },
  infantry: { cavalry: 1.25, archer: 0.9, infantry: 1.0, siege: 1.0, naval: 0.9, support: 1.1 },
  siege: { infantry: 1.0, cavalry: 1.0, archer: 1.0, siege: 1.0, naval: 0.9, support: 1.1 },
  naval: { naval: 1.0, cavalry: 0.9, infantry: 0.9, archer: 0.9, siege: 0.9, support: 1.0 },
  support: { cavalry: 0.8, infantry: 0.8, archer: 0.8, siege: 0.8, naval: 0.8, support: 1.0 },
};

/** 兵種相剋倍率（含戰象／駱駝對騎兵的特效）。 */
export function counterMultiplier(attackerType: UnitType, defenderType: UnitType): number {
  // 印度重裝戰象：剋一切馬騎兵 +30%
  if (attackerType === 'indian_war_elephant' && unitCategory(defenderType) === 'cavalry') {
    return 1.3;
  }
  // 沙漠駱駝兵：驚馬特效，剋馬騎兵 +25%
  if (attackerType === 'desert_camel' && unitCategory(defenderType) === 'cavalry') {
    return 1.25;
  }
  const table = COUNTER_TABLE[unitCategory(attackerType)];
  return table[unitCategory(defenderType)] ?? 1.0;
}

export function aptitudeMultiplier(grade: AptitudeGrade): number {
  switch (grade) {
    case 'S':
      return 1.2;
    case 'A':
      return 1.05;
    case 'B':
      return 0.95;
    case 'C':
    default:
      return 0.85;
  }
}

function aptitudeForCategory(aptitudes: UnitAptitudes, category: TacticalUnitCategory): AptitudeGrade {
  switch (category) {
    case 'cavalry':
      return aptitudes.cavalry;
    case 'archer':
      return aptitudes.archery;
    case 'infantry':
      return aptitudes.infantry;
    case 'siege':
      return aptitudes.siege;
    case 'naval':
      return aptitudes.naval;
    case 'support':
    default:
      return aptitudes.infantry;
  }
}

const DEFAULT_APTITUDES: UnitAptitudes = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' };

/* ------------------------------------------------------------------ */
/* 棋盤生成                                                             */
/* ------------------------------------------------------------------ */

export function tacticalTerrainAt(terrain: TacticalTerrain): { elevation: number } {
  return { elevation: terrain === 'hills' ? 1 : 0 };
}

export function createTacticalBoard(
  kind: TacticalBattleKind,
  seed = 1,
  /** 城門初始 HP（Phase 3C-2 內應開門：買通的城下一次攻城為 200；
   * 未傳時為基準 SIEGE_GATE_MAX_HP = 300，基準不動）。 */
  gateHp: number = SIEGE_GATE_MAX_HP
): TacticalCell[][] {
  const rand = mulberry32(seed);
  const cells: TacticalCell[][] = [];
  for (let row = 0; row < TACTICAL_ROWS; row++) {
    const line: TacticalCell[] = [];
    for (let col = 0; col < TACTICAL_COLS; col++) {
      let terrain: TacticalTerrain = 'plains';
      // 野戰地形：以種子決定森林／丘陵／沙漠／草原的散佈，中央留一條渡河。
      const r = rand();
      if (col === 7 && row >= 2 && row <= 8) {
        terrain = 'river';
      } else if (r < 0.08) {
        terrain = 'forest';
      } else if (r < 0.14) {
        terrain = 'hills';
      } else if (r < 0.18) {
        terrain = 'desert';
      } else if (r < 0.3) {
        terrain = 'steppe';
      }
      line.push({
        col,
        row,
        terrain,
        elevation: tacticalTerrainAt(terrain).elevation,
      });
    }
    cells.push(line);
  }
  if (kind === 'siege') {
    // 攻城戰：城牆在 col=11（row 1..9），城門在正中 row=5，箭塔在兩端。
    for (let row = 1; row <= 9; row++) {
      const cell = cells[row][11];
      if (row === 5) {
        cell.structure = 'gate';
        cell.structureHp = gateHp;
        cell.structureMaxHp = gateHp;
      } else if (row === 1 || row === 9) {
        cell.structure = 'tower';
        cell.structureHp = SIEGE_TOWER_MAX_HP;
        cell.structureMaxHp = SIEGE_TOWER_MAX_HP;
      } else {
        cell.structure = 'wall';
        cell.structureHp = SIEGE_WALL_MAX_HP;
        cell.structureMaxHp = SIEGE_WALL_MAX_HP;
      }
      cell.terrain = 'plains';
      cell.elevation = 0;
    }
  }
  return cells;
}

export function getTacticalCell(battle: TacticalBattle, col: number, row: number): TacticalCell | null {
  if (col < 0 || col >= battle.cols || row < 0 || row >= battle.rows) return null;
  return battle.cells[row][col];
}

/* ------------------------------------------------------------------ */
/* 城防結構狀態（Phase 3B-26，戰鬥線第 7 項：攻城流程呈現）               */
/* ------------------------------------------------------------------ */

/** 城防破損階段：完好（>2/3）、受損（>1/3）、危殆（>0）、破損（0）。 */
export type SiegeStructureStage = 'intact' | 'damaged' | 'critical' | 'broken';

export const SIEGE_STAGE_LABELS: Record<SiegeStructureStage, string> = {
  intact: '完好',
  damaged: '受損',
  critical: '危殆',
  broken: '破損',
};

export interface SiegeStructureStatus {
  col: number;
  row: number;
  kind: TacticalStructure;
  /** 結構中文名：城門／箭塔／城牆 */
  label: string;
  hp: number;
  maxHp: number;
  stage: SiegeStructureStage;
}

export function siegeStructureStage(hp: number, maxHp: number): SiegeStructureStage {
  if (hp <= 0) return 'broken';
  const ratio = hp / Math.max(1, maxHp);
  if (ratio > 2 / 3) return 'intact';
  if (ratio > 1 / 3) return 'damaged';
  return 'critical';
}

/**
 * 攻城戰的城防結構狀態清單（城門 1、箭塔 2、城牆 6，按 row 排序）；
 * 野戰無城防結構，回傳空陣列。UI 的城防總覽、棋盤破損著色與
 * 完整戰報共用同一份狀態，不另算。
 */
export function getSiegeStructureStatus(battle: TacticalBattle): SiegeStructureStatus[] {
  const out: SiegeStructureStatus[] = [];
  for (const row of battle.cells) {
    for (const cell of row) {
      if (!cell.structure) continue;
      const maxHp = cell.structureMaxHp ?? 0;
      const hp = cell.structureHp ?? 0;
      out.push({
        col: cell.col,
        row: cell.row,
        kind: cell.structure,
        label: cell.structure === 'gate' ? '城門' : cell.structure === 'tower' ? '箭塔' : '城牆',
        hp,
        maxHp,
        stage: siegeStructureStage(hp, maxHp),
      });
    }
  }
  return out.sort((a, b) => a.row - b.row || a.col - b.col);
}

/** 移動消耗：平原／草原 1，森林／沙漠／丘陵／渡河 2；城牆／城門／箭塔不可通行。 */
export function getTacticalMoveCost(cell: TacticalCell): number {
  if (cell.structure) return Infinity;
  switch (cell.terrain) {
    case 'plains':
    case 'steppe':
      return 1;
    case 'forest':
    case 'desert':
    case 'hills':
    case 'river':
      return 2;
    default:
      return 1;
  }
}

function isOccupied(battle: TacticalBattle, col: number, row: number, ignoreId?: string): boolean {
  return Object.values(battle.units).some(
    (u) => u.id !== ignoreId && !u.retreated && u.hp > 0 && u.col === col && u.row === row
  );
}

/* ------------------------------------------------------------------ */
/* 開局                                                                 */
/* ------------------------------------------------------------------ */

export interface CreateTacticalBattleOptions {
  kind: TacticalBattleKind;
  attackerFactionId: string;
  defenderFactionId: string;
  attackerUnits: TacticalUnitInput[];
  defenderUnits: TacticalUnitInput[];
  seed?: number;
  lowSupplyAttacker?: boolean;
  lowSupplyDefender?: boolean;
  /** 伏兵方：首回合 AP +2、對方全軍士氣 -10。 */
  ambushFactionId?: string | null;
  /** 城門初始 HP（Phase 3C-2 內應開門：買通的城為 200；未傳為基準 300）。 */
  gateHp?: number;
}

function toTacticalUnit(input: TacticalUnitInput): TacticalUnit {
  const spec = UNIT_COSTS[input.type];
  const traits = input.traits ? [...input.traits] : [];
  const treasureIds = input.treasureIds ? [...input.treasureIds] : [];
  // Phase 3B-25：特技／寶物帶來的最大 AP 與射程加成（奔襲／汗血寶馬／
  // 羅盤各 +2 AP，可疊加；火器＋1 射程），其餘加成在傷害計算時計入。
  const maxAp = spec.maxAp + extraMaxAp(traits, treasureIds, input.type);
  return {
    id: input.id,
    name: input.name,
    type: input.type,
    category: unitCategory(input.type),
    factionId: input.factionId,
    generalId: input.generalId,
    generalName: input.generalName,
    leadership: clamp(input.leadership, 1, 100),
    combat: clamp(input.combat, 1, 100),
    aptitudes: input.aptitudes ?? DEFAULT_APTITUDES,
    col: input.col,
    row: input.row,
    hp: input.hp,
    maxHp: input.maxHp ?? input.hp,
    morale: clamp(input.morale ?? 80, 0, 100),
    ap: maxAp,
    maxAp,
    range: spec.range + extraRange(traits, input.type),
    facing: input.facing ?? 0,
    isCommander: input.isCommander ?? false,
    defending: false,
    retreated: false,
    poisoned: false,
    poisonTurns: 0,
    actedThisTurn: false,
    traits,
    treasureIds,
    attackModifier: input.attackModifier ?? 0,
    siegeAttackModifier: input.siegeAttackModifier ?? 0,
    defenseModifier: input.defenseModifier ?? 0,
  };
}

export function createTacticalBattle(options: CreateTacticalBattleOptions): TacticalBattle {
  const seed = options.seed ?? 1;
  const cells = createTacticalBoard(options.kind, seed, options.gateHp);
  const units: Record<string, TacticalUnit> = {};
  for (const input of [...options.attackerUnits, ...options.defenderUnits]) {
    units[input.id] = toTacticalUnit(input);
  }
  let battle: TacticalBattle = {
    kind: options.kind,
    cols: TACTICAL_COLS,
    rows: TACTICAL_ROWS,
    round: 1,
    maxRounds: TACTICAL_MAX_ROUNDS,
    phase: 'ongoing',
    winnerFactionId: null,
    attackerFactionId: options.attackerFactionId,
    defenderFactionId: options.defenderFactionId,
    turnFactionId: options.attackerFactionId,
    cells,
    units,
    lowSupplyAttacker: options.lowSupplyAttacker ?? false,
    lowSupplyDefender: options.lowSupplyDefender ?? false,
    ambushFactionId: options.ambushFactionId ?? null,
    capturedCommanderIds: [],
    gateBreachedRound: null,
    siegeAttackCount: 0,
    seed,
    rngState: seed >>> 0,
    log: [],
  };
  if (options.ambushFactionId) {
    battle = applyAmbush(battle, options.ambushFactionId);
  }
  return checkVictory(battle);
}

/** 伏兵：伏兵方先手、首回合 AP +2，對方全軍士氣 -10。 */
export function applyAmbush(battle: TacticalBattle, ambushFactionId: string): TacticalBattle {
  const next = cloneBattle(battle);
  next.turnFactionId = ambushFactionId;
  for (const u of Object.values(next.units)) {
    if (u.factionId === ambushFactionId) {
      u.ap = u.maxAp + 2;
    } else {
      u.morale = clamp(u.morale - 10, 0, 100);
    }
  }
  next.log = [...next.log, `伏兵發動：${ambushFactionId} 先手、首回合 AP +2，敵軍士氣 -10`];
  return next;
}

/* ------------------------------------------------------------------ */
/* 移動                                                                 */
/* ------------------------------------------------------------------ */

export function getReachableTacticalHexes(
  battle: TacticalBattle,
  unitId: string
): Map<string, number> {
  const unit = battle.units[unitId];
  const result = new Map<string, number>();
  if (!unit || unit.hp <= 0 || unit.retreated || unit.ap <= 0 || unit.actedThisTurn) return result;
  const startKey = hexKey(unit.col, unit.row);
  result.set(startKey, 0);
  const queue: Array<{ key: string; cost: number }> = [{ key: startKey, cost: 0 }];
  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    const best = result.get(current.key);
    if (best === undefined || current.cost > best) continue;
    const { col, row } = { col: Number(current.key.split(',')[0]), row: Number(current.key.split(',')[1]) };
    for (const n of getNeighbors(col, row, battle.cols, battle.rows)) {
      const cell = getTacticalCell(battle, n.col, n.row);
      if (!cell) continue;
      // 守方部隊可從完好城門出城迎戰（消耗 1 AP），避免近戰守軍卡在城內無法主動接敵。
      const isOwnGate =
        cell.structure === 'gate' && unit.factionId === battle.defenderFactionId;
      // Phase 3B-25：特技／寶物移動減免（奔襲丘陵、沙行／純血駒沙漠、
      // 水戰戰船渡河各 2→1），其餘按地形基礎消耗。
      const stepCost = isOwnGate ? 1 : moveCostForUnit(cell, unit, getTacticalMoveCost(cell));
      if (!Number.isFinite(stepCost)) continue;
      if (isOccupied(battle, n.col, n.row, unitId)) continue;
      const nextCost = current.cost + stepCost;
      if (nextCost > unit.ap) continue;
      const existing = result.get(hexKey(n.col, n.row));
      if (existing === undefined || nextCost < existing) {
        result.set(hexKey(n.col, n.row), nextCost);
        queue.push({ key: hexKey(n.col, n.row), cost: nextCost });
      }
    }
  }
  return result;
}

export function moveTacticalUnit(
  battle: TacticalBattle,
  unitId: string,
  col: number,
  row: number
): TacticalResult {
  const unit = battle.units[unitId];
  if (!unit) return { battle, ok: false, error: '找不到該單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (unit.hp <= 0 || unit.retreated) return { battle, ok: false, error: '該單位已無法行動' };
  if (unit.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  const reachable = getReachableTacticalHexes(battle, unitId);
  const cost = reachable.get(hexKey(col, row));
  if (cost === undefined) return { battle, ok: false, error: '目標格不在可達範圍內' };
  const next = cloneBattle(battle);
  const u = next.units[unitId];
  // 朝向：取移動方向最近的鄰格方向（0–5，依 getNeighbors 順序）。
  const neighbors = getNeighbors(unit.col, unit.row, battle.cols, battle.rows);
  const dir = neighbors.findIndex((n) => n.col === col && n.row === row);
  if (dir >= 0) u.facing = dir;
  u.col = col;
  u.row = row;
  u.ap = Math.max(0, u.ap - cost);
  u.actedThisTurn = true;
  next.log = [...next.log, `${u.name} 移動至 (${col},${row})，消耗 AP ${cost}`];
  return { battle: next, ok: true };
}

/* ------------------------------------------------------------------ */
/* 傷害計算                                                             */
/* ------------------------------------------------------------------ */

export interface DamageBreakdown {
  damage: number;
  baseAttack: number;
  counterMultiplier: number;
  aptitudeMultiplier: number;
  leadershipFactor: number;
  moraleFactor: number;
  elevationFactor: number;
  flankMultiplier: number;
  defendingMultiplier: number;
  /** 攻擊方特技倍率（Phase 3B-25）：無特技時為 1.00 */
  traitMultiplier: number;
  /** 攻擊方寶物倍率（Phase 3B-25）：無寶物效果時為 1.00 */
  treasureMultiplier: number;
  /** 守方減傷倍率（Phase 3B-25，特技＋寶物合併）：無減傷時為 1.00 */
  defenseMultiplier: number;
  /** 歷史事件攻擊修正倍率（Phase 3C-3）：1 + 攻擊方 attackModifier */
  eventAttackMultiplier: number;
  /** 歷史事件防禦修正倍率（Phase 3C-3）：1 - 守方 defenseModifier */
  eventDefenseMultiplier: number;
  /** 本次傷害實際生效的技能／寶物加成來源（供戰報與 UI 顯示） */
  bonusSources: BonusPart[];
}

/** 包抄判定：除攻擊方外，另有敵軍單位鄰接守方（兩側圍攻）。 */
export function isFlanked(battle: TacticalBattle, defenderId: string, attackerId: string): boolean {
  const defender = battle.units[defenderId];
  if (!defender) return false;
  const neighbors = getNeighbors(defender.col, defender.row, battle.cols, battle.rows);
  const adjacentEnemies = Object.values(battle.units).filter(
    (u) =>
      u.id !== attackerId &&
      u.factionId !== defender.factionId &&
      !u.retreated &&
      u.hp > 0 &&
      neighbors.some((n) => n.col === u.col && n.row === u.row)
  );
  return adjacentEnemies.length > 0;
}

export function calculateDamage(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string,
  opts: { kind?: 'melee' | 'ranged' | 'charge' | 'fire' | 'siege'; flanked?: boolean } = {}
): DamageBreakdown | null {
  const attacker = battle.units[attackerId];
  const defender = battle.units[defenderId];
  if (!attacker || !defender) return null;
  const spec = UNIT_COSTS[attacker.type];
  const kind = opts.kind ?? 'melee';
  const counter = counterMultiplier(attacker.type, defender.type);
  const aptitude = aptitudeMultiplier(aptitudeForCategory(attacker.aptitudes, attacker.category));
  const leadershipFactor = 0.8 + attacker.leadership / 250;
  const moraleFactor = 0.7 + (attacker.morale / 100) * 0.6;
  const attackerCell = getTacticalCell(battle, attacker.col, attacker.row);
  const defenderCell = getTacticalCell(battle, defender.col, defender.row);
  const elevationDiff = (attackerCell?.elevation ?? 0) - (defenderCell?.elevation ?? 0);
  const elevationFactor = elevationDiff > 0 ? 1.15 : elevationDiff < 0 ? 0.9 : 1.0;
  const flanked = opts.flanked ?? isFlanked(battle, defenderId, attackerId);
  const flankMultiplier = flanked ? 1.3 : 1.0;
  const defendingMultiplier = defender.defending ? 0.65 : 1.0;
  let kindMultiplier = 1.0;
  if (kind === 'charge') kindMultiplier = 1.25;
  if (kind === 'fire') kindMultiplier = 0.6;
  if (kind === 'siege') kindMultiplier = 1.0;
  // 戰船在水域（渡河格）作戰 +20%。
  const navalBonus =
    attacker.type === 'warship' && attackerCell?.terrain === 'river' ? 1.2 : 1.0;
  // 技能與寶物戰場加成（Phase 3B-25，見 tacticalBonuses）：
  // 攻擊方特技／寶物倍率與守方減傷倍率各自獨立、乘法疊加；
  // 無特技／無寶物時皆為 1.00，傷害與改動前完全一致。
  // 寶物四維加成已由 getEffectiveGeneralStats 流入統率／武勇，
  // 此處只計 effectSummary 的戰場效果，不重複計算。
  const traitBonus = attackerTraitBonus(battle, attacker, kind);
  const treasureBonus = attackerTreasureBonus(battle, attacker, defender, kind);
  const defenseBonus = defenderBonus(battle, defender);
  const bonusSources = [
    ...traitBonus.sources,
    ...treasureBonus.sources,
    ...defenseBonus.sources,
  ];
  // 歷史事件計時修正（Phase 3C-3）：攻擊方 attack 修正乘在傷害上、
  // 守方 defense 修正（正值減傷）乘在受傷上；兩者分開，不互相疊加
  // 到對方；siegeAttack 修正只影響 siegeAttack，不進此處。
  const eventAttackMultiplier = 1 + (attacker.attackModifier ?? 0);
  const eventDefenseMultiplier = 1 - (defender.defenseModifier ?? 0);
  const raw =
    spec.attack *
    0.12 *
    counter *
    aptitude *
    leadershipFactor *
    moraleFactor *
    elevationFactor *
    flankMultiplier *
    defendingMultiplier *
    kindMultiplier *
    navalBonus *
    traitBonus.multiplier *
    treasureBonus.multiplier *
    defenseBonus.multiplier *
    eventAttackMultiplier *
    eventDefenseMultiplier;
  return {
    damage: Math.max(1, Math.round(raw)),
    baseAttack: spec.attack,
    counterMultiplier: counter,
    aptitudeMultiplier: aptitude,
    leadershipFactor,
    moraleFactor,
    elevationFactor,
    flankMultiplier,
    defendingMultiplier,
    traitMultiplier: traitBonus.multiplier,
    treasureMultiplier: treasureBonus.multiplier,
    defenseMultiplier: defenseBonus.multiplier,
    eventAttackMultiplier,
    eventDefenseMultiplier,
    bonusSources,
  };
}

/**
 * 對戰術單位造成傷害（兵力扣減、兵力低於 30% 時士氣 -10、主將兵力歸零
 * 即被俘進俘虜池）。由 worldMapBattle.ts 的快速結算共用，避免另寫一份
 * 扣血邏輯；行為與戰術戰場指令（attackTacticalUnit 等）一致。
 */
export function applyDamageToUnit(
  battle: TacticalBattle,
  targetId: string,
  damage: number
): TacticalBattle {
  const next = cloneBattle(battle);
  const target = next.units[targetId];
  if (!target) return next;
  target.hp = Math.max(0, target.hp - damage);
  if (target.hp < target.maxHp * 0.3) {
    target.morale = clamp(target.morale - 10, 0, 100);
  }
  if (target.hp <= 0 && target.isCommander) {
    addCapturedCommander(next, targetId);
    next.log = [...next.log, `${target.name} 主將被俘`];
  }
  return next;
}

/**
 * 毒箭：毒箭弓手命中後目標中毒（士氣 -8，持續 2 回合，每回合結束損失最大兵力 3%）。
 * 由戰術戰場的近戰／遠程齊射與世界地圖快速結算共用；目標已陣亡或已不在場上時不掛毒。
 * 直接改寫傳入的戰場（呼叫端傳入的已是複製後的戰場）；回傳是否成功掛毒，供呼叫端寫戰報。
 */
export function applyPoisonOnHit(
  battle: TacticalBattle,
  attackerType: UnitType,
  defenderId: string
): boolean {
  if (attackerType !== 'poison_archer') return false;
  const target = battle.units[defenderId];
  if (!target || target.hp <= 0 || target.retreated) return false;
  target.poisoned = true;
  target.poisonTurns = 2;
  target.morale = clamp(target.morale - 8, 0, 100);
  return true;
}

function spendAp(battle: TacticalBattle, unitId: string, cost: number): TacticalBattle {
  const next = cloneBattle(battle);
  next.units[unitId].ap = Math.max(0, next.units[unitId].ap - cost);
  return next;
}

/* ------------------------------------------------------------------ */
/* 10 大戰術指令                                                         */
/* ------------------------------------------------------------------ */

/** 1. 正面進攻：鄰接格近戰，耗 AP 2。 */
export function attackTacticalUnit(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string,
  opts: { flanked?: boolean } = {}
): TacticalResult {
  const attacker = battle.units[attackerId];
  const defender = battle.units[defenderId];
  if (!attacker || !defender) return { battle, ok: false, error: '找不到攻守單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (attacker.hp <= 0 || attacker.retreated) return { battle, ok: false, error: '攻擊方已無法行動' };
  if (defender.hp <= 0 || defender.retreated) return { battle, ok: false, error: '守方已不在場上' };
  if (attacker.factionId === defender.factionId) return { battle, ok: false, error: '不可攻擊友軍' };
  if (attacker.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (attacker.ap < 2) return { battle, ok: false, error: 'AP 不足' };
  if (hexDistance(attacker, defender) > 1) return { battle, ok: false, error: '正面進攻需鄰接目標' };
  const breakdown = calculateDamage(battle, attackerId, defenderId, { kind: 'melee', flanked: opts.flanked });
  if (!breakdown) return { battle, ok: false, error: '傷害計算失敗' };
  let next = spendAp(battle, attackerId, 2);
  next.units[attackerId].actedThisTurn = true;
  next = applyDamageToUnit(next, defenderId, breakdown.damage);
  const poisoned = applyPoisonOnHit(next, attacker.type, defenderId);
  next.log = [...next.log, `${attacker.name} 正面進攻 ${defender.name}，造成 ${breakdown.damage} 傷害${formatBonusSuffix(breakdown.bonusSources)}`];
  if (poisoned) {
    next.log = [...next.log, `${defender.name} 中毒（士氣 -8，持續 2 回合）`];
  }
  return { battle: checkVictory(next), ok: true, damage: breakdown.damage, events: next.log.slice(-1) };
}

/** 2. 遠程齊射：射程內攻擊，耗 AP 2，傷害為近戰的 85%。 */
export function rangedVolley(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string
): TacticalResult {
  const attacker = battle.units[attackerId];
  const defender = battle.units[defenderId];
  if (!attacker || !defender) return { battle, ok: false, error: '找不到攻守單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (attacker.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (attacker.ap < 2) return { battle, ok: false, error: 'AP 不足' };
  const dist = hexDistance(attacker, defender);
  if (dist < 2 || dist > attacker.range) return { battle, ok: false, error: '目標不在射程內' };
  const breakdown = calculateDamage(battle, attackerId, defenderId, { kind: 'ranged' });
  if (!breakdown) return { battle, ok: false, error: '傷害計算失敗' };
  const damage = Math.max(1, Math.round(breakdown.damage * 0.85));
  let next = spendAp(battle, attackerId, 2);
  next.units[attackerId].actedThisTurn = true;
  next = applyDamageToUnit(next, defenderId, damage);
  const poisoned = applyPoisonOnHit(next, attacker.type, defenderId);
  next.log = [...next.log, `${attacker.name} 遠程齊射 ${defender.name}，造成 ${damage} 傷害${formatBonusSuffix(breakdown.bonusSources)}`];
  if (poisoned) {
    next.log = [...next.log, `${defender.name} 中毒（士氣 -8，持續 2 回合）`];
  }
  return { battle: checkVictory(next), ok: true, damage, events: next.log.slice(-1) };
}

/** 3. 騎兵衝鋒：直線 2–3 格突擊，耗 AP 3；撞長槍方陣遭反傷。 */
export function chargeAttack(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string
): TacticalResult {
  const attacker = battle.units[attackerId];
  const defender = battle.units[defenderId];
  if (!attacker || !defender) return { battle, ok: false, error: '找不到攻守單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (attacker.category !== 'cavalry') return { battle, ok: false, error: '只有騎兵可衝鋒' };
  if (attacker.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (attacker.ap < 3) return { battle, ok: false, error: 'AP 不足' };
  const dist = hexDistance(attacker, defender);
  if (dist < 2 || dist > 3) return { battle, ok: false, error: '衝鋒需直線 2–3 格' };
  // 直線判定：cube 座標差的三個分量其一為 0，即為六角格直線。
  const ac = offsetToCube(attacker.col, attacker.row);
  const dc = offsetToCube(defender.col, defender.row);
  const dq = dc.q - ac.q;
  const dr = dc.r - ac.r;
  const ds = dc.s - ac.s;
  if (dq !== 0 && dr !== 0 && ds !== 0) {
    return { battle, ok: false, error: '衝鋒需沿直線突擊' };
  }
  const breakdown = calculateDamage(battle, attackerId, defenderId, { kind: 'charge' });
  if (!breakdown) return { battle, ok: false, error: '傷害計算失敗' };
  let next = spendAp(battle, attackerId, 3);
  next.units[attackerId].actedThisTurn = true;
  const isPike = PIKE_UNIT_TYPES.includes(defender.type);
  let damage = breakdown.damage;
  let recoil = 0;
  if (isPike) {
    damage = Math.max(1, Math.round(damage * 0.8));
    recoil = Math.round(damage * 0.35);
  }
  next = applyDamageToUnit(next, defenderId, damage);
  if (recoil > 0) {
    next = applyDamageToUnit(next, attackerId, recoil);
    next.log = [...next.log, `${attacker.name} 衝鋒撞上長槍方陣，遭反傷 ${recoil}`];
  }
  // 突擊（Phase 3B-25）：騎兵衝鋒命中時額外削弱敵方士氣 -8。
  if (hasTrait(attacker, '突擊') && next.units[defenderId] && next.units[defenderId].hp > 0) {
    next.units[defenderId].morale = clamp(next.units[defenderId].morale - 8, 0, 100);
  }
  next.log = [...next.log, `${attacker.name} 騎兵衝鋒 ${defender.name}，造成 ${damage} 傷害${formatBonusSuffix(breakdown.bonusSources)}${hasTrait(attacker, '突擊') ? '（突擊：敵方士氣 -8）' : ''}`];
  return { battle: checkVictory(next), ok: true, damage, events: next.log.slice(-2) };
}

/** 4. 火攻／震天雷：射程 2 格內，目標格燃燒 2 回合，傷害 60% + 燃燒。 */
export function fireAttack(
  battle: TacticalBattle,
  attackerId: string,
  col: number,
  row: number
): TacticalResult {
  const attacker = battle.units[attackerId];
  if (!attacker) return { battle, ok: false, error: '找不到攻擊單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (attacker.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (attacker.ap < 2) return { battle, ok: false, error: 'AP 不足' };
  if (hexDistance(attacker, { col, row }) > 2) return { battle, ok: false, error: '火攻射程為 2 格' };
  const cell = getTacticalCell(battle, col, row);
  if (!cell) return { battle, ok: false, error: '目標格不存在' };
  let next = spendAp(battle, attackerId, 2);
  next.units[attackerId].actedThisTurn = true;
  next = igniteCell(next, col, row, 2);
  const target = Object.values(next.units).find(
    (u) => !u.retreated && u.hp > 0 && u.col === col && u.row === row
  );
  let damage = 0;
  let breakdownSources: BonusPart[] = [];
  if (target) {
    const breakdown = calculateDamage(next, attackerId, target.id, { kind: 'fire' });
    damage = breakdown ? breakdown.damage : 0;
    breakdownSources = breakdown ? breakdown.bonusSources : [];
    next = applyDamageToUnit(next, target.id, damage);
  }
  // 火器（Phase 3B-25）：火攻額外產生範圍濺射，目標格鄰接敵軍各受 50% 傷害。
  if (damage > 0 && hasTrait(attacker, '火器')) {
    const splashDamage = Math.max(1, Math.round(damage * 0.5));
    const neighbors = getNeighbors(col, row, next.cols, next.rows);
    const splashed = Object.values(next.units).filter(
      (u) =>
        u.id !== target?.id &&
        u.factionId !== attacker.factionId &&
        !u.retreated &&
        u.hp > 0 &&
        neighbors.some((n) => n.col === u.col && n.row === u.row)
    );
    for (const u of splashed) {
      next = applyDamageToUnit(next, u.id, splashDamage);
    }
    if (splashed.length > 0) {
      next.log = [
        ...next.log,
        `${attacker.name} 火器濺射：${splashed.length} 支鄰近敵軍各受 ${splashDamage} 傷害`,
      ];
    }
  }
  next.log = [...next.log, `${attacker.name} 火攻 (${col},${row})，該格燃燒 2 回合${damage > 0 ? `，造成 ${damage} 傷害${formatBonusSuffix(breakdownSources)}` : ''}`];
  return { battle: checkVictory(next), ok: true, damage, events: next.log.slice(-1) };
}

/** 點燃一格（燃燒格環境效果）。 */
export function igniteCell(battle: TacticalBattle, col: number, row: number, turns = 2): TacticalBattle {
  const next = cloneBattle(battle);
  const cell = getTacticalCell(next, col, row);
  if (!cell) return next;
  cell.burning = true;
  cell.burningTurns = turns;
  return next;
}

/** 5. 包抄夾擊：以 attackTacticalUnit 表達，flanked=true 時傷害 +30%。 */
export function flankAttack(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string
): TacticalResult {
  return attackTacticalUnit(battle, attackerId, defenderId, { flanked: true });
}

/** 6a. 築梯／衝車／砲擊：攻擊城牆／城門／箭塔結構，攻城兵種傷害 ×1.5。 */
export function siegeAttack(
  battle: TacticalBattle,
  attackerId: string,
  col: number,
  row: number
): TacticalResult {
  const attacker = battle.units[attackerId];
  if (!attacker) return { battle, ok: false, error: '找不到攻擊單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (attacker.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (attacker.ap < 2) return { battle, ok: false, error: 'AP 不足' };
  const cell = getTacticalCell(battle, col, row);
  if (!cell || !cell.structure || (cell.structureHp ?? 0) <= 0) {
    return { battle, ok: false, error: '目標不是可攻擊的城防結構' };
  }
  if (hexDistance(attacker, { col, row }) > attacker.range) {
    return { battle, ok: false, error: '目標不在射程內' };
  }
  const spec = UNIT_COSTS[attacker.type];
  const aptitude = aptitudeMultiplier(aptitudeForCategory(attacker.aptitudes, attacker.category));
  const siegeBonus = attacker.category === 'siege' ? 1.5 : 1.0;
  // 攻城特技（Phase 3B-25）：對城防與要塞設施傷害 +30%。
  const traitBonus = siegeTraitBonus(attacker);
  // 歷史事件計時修正（Phase 3C-3，EV-12 A 回回霹靂砲強化）：
  // siegeAttack 修正只影響對城防結構傷害；attack 修正不進此處。
  // 霹靂砲攻城基準值 150（UNIT_COSTS.siege）絕對不動，修正只乘在外面。
  const eventSiegeMultiplier = 1 + (attacker.siegeAttackModifier ?? 0);
  const damage = Math.max(
    1,
    Math.round(spec.siege * 0.5 * aptitude * siegeBonus * (0.8 + attacker.leadership / 250) * traitBonus.multiplier * eventSiegeMultiplier)
  );
  let next = spendAp(battle, attackerId, 2);
  next.units[attackerId].actedThisTurn = true;
  const targetCell = getTacticalCell(next, col, row)!;
  targetCell.structureHp = Math.max(0, (targetCell.structureHp ?? 0) - damage);
  // Phase 3B-26 戰報追蹤：攻城攻擊次數＋城門首次被攻破的回合（只記第一次）。
  next.siegeAttackCount += 1;
  if (
    targetCell.structure === 'gate' &&
    targetCell.structureHp <= 0 &&
    next.gateBreachedRound === null
  ) {
    next.gateBreachedRound = next.round;
  }
  next.log = [...next.log, `${attacker.name} 砲擊 ${cell.structure}，造成 ${damage} 城防傷害${formatBonusSuffix(traitBonus.sources)}`];
  if (targetCell.structure === 'gate' && targetCell.structureHp <= 0) {
    next.log = [...next.log, '城門被攻破'];
  }
  return { battle: checkVictory(next), ok: true, damage, events: next.log.slice(-1) };
}

/** 7. 防禦固守：本回合減傷 35%，耗 AP 1。 */
export function defendStance(battle: TacticalBattle, unitId: string): TacticalResult {
  const unit = battle.units[unitId];
  if (!unit) return { battle, ok: false, error: '找不到該單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (unit.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (unit.ap < 1) return { battle, ok: false, error: 'AP 不足' };
  let next = spendAp(battle, unitId, 1);
  next.units[unitId].actedThisTurn = true;
  next.units[unitId].defending = true;
  next.log = [...next.log, `${unit.name} 防禦固守，減傷 35%`];
  return { battle: next, ok: true };
}

/** 8. 鼓舞士氣：主將為 3 格內友軍士氣 +15，耗 AP 1。 */
export function rallyMorale(battle: TacticalBattle, unitId: string): TacticalResult {
  const unit = battle.units[unitId];
  if (!unit) return { battle, ok: false, error: '找不到該單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (!unit.isCommander) return { battle, ok: false, error: '只有主將可鼓舞士氣' };
  if (unit.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (unit.ap < 1) return { battle, ok: false, error: 'AP 不足' };
  let next = spendAp(battle, unitId, 1);
  next.units[unitId].actedThisTurn = true;
  let affected = 0;
  for (const u of Object.values(next.units)) {
    if (u.factionId === unit.factionId && !u.retreated && u.hp > 0 && hexDistance(u, unit) <= 3) {
      u.morale = clamp(u.morale + 15, 0, 100);
      affected++;
    }
  }
  next.log = [...next.log, `${unit.name} 鼓舞士氣，${affected} 支友軍士氣 +15`];
  return { battle: next, ok: true, events: next.log.slice(-1) };
}

/**
 * 9. 武將單挑：雙方主將鄰接時結算。
 * - 分數：有效武勇（無雙／背水低兵力／武士道各 +10，Phase 3B-25）＋統率／2
 *   ＋隨機 0–20（零和：一方擲多少，另一方就是 20 減去那個數）。
 * - 平手（分數差在 DUEL_TIE_EPSILON 以內）：雙方各自退出單挑，沒有勝負——士氣不變、
 *   不受傷；AP 照扣 2 點（單挑已經發生）。
 * - 勝負：勝方士氣 +25、敗方士氣 -25 且受傷扣最大兵力 30%
 *   （勝方有無雙／背水低兵力時 +25%、有月牙彎刀時 +20%，Phase 3B-25）。
 * - 被俘：敗方武將有機率被俘（種子 RNG 判定）：未達戰死條件 15%，戰死條件觸發
 *   （30% 傷害會把兵力扣到歸零）70%，被俘就不用死。被俘武將進俘虜池
 *   （capturedCommanderIds），戰後走既有四選一處置；其部隊變為無將之兵
 *   （isCommander 失效、主將限定指令不可再用），兵力按受傷扣，戰死條件觸發
 *   被俘時兵力扣到剩 1、不歸零。未被俘時維持舊規則：兵力歸零即按既有
 *   主將戰死判定（HP 歸零的主將進俘虜池待處置，見 applyDamageToUnit）。
 */
export function duelCommanders(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string
): TacticalResult {
  const attacker = battle.units[attackerId];
  const defender = battle.units[defenderId];
  if (!attacker || !defender) return { battle, ok: false, error: '找不到單挑武將' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (!attacker.isCommander || !defender.isCommander) {
    return { battle, ok: false, error: '單挑需雙方皆為主將' };
  }
  if (hexDistance(attacker, defender) > 1) return { battle, ok: false, error: '單挑需鄰接' };
  if (attacker.actedThisTurn) {
    return { battle, ok: false, error: '本回合已行動過（每回合僅能移動或攻擊一次）' };
  }
  if (attacker.ap < 2) return { battle, ok: false, error: 'AP 不足' };
  const [roll, nextState] = nextRandom(battle);
  // Phase 3B-25：單挑有效武勇（無雙／背水低兵力／武士道各 +10）。
  const attackerScore = effectiveDuelCombat(attacker) + attacker.leadership / 2 + roll * 20;
  const defenderScore = effectiveDuelCombat(defender) + defender.leadership / 2 + (1 - roll) * 20;
  let next = spendAp(battle, attackerId, 2);
  next.units[attackerId].actedThisTurn = true;
  next.rngState = nextState;
  // 平手：分數差在寬容值以內，雙方各自退出，沒有勝負、士氣與兵力不變。
  if (Math.abs(attackerScore - defenderScore) < DUEL_TIE_EPSILON) {
    next.log = [
      ...next.log,
      `${attacker.name} 與 ${defender.name} 單挑平手，雙方各自退回`,
    ];
    return {
      battle: next,
      ok: true,
      events: next.log.slice(-1),
      duel: {
        tied: true,
        winnerId: null,
        loserId: null,
        capturedId: null,
        wound: 0,
        captureRoll: null,
        captureChance: null,
      },
    };
  }
  const attackerWins = attackerScore > defenderScore;
  const winnerId = attackerWins ? attackerId : defenderId;
  const loserId = attackerWins ? defenderId : attackerId;
  const winner = next.units[winnerId];
  const loser = next.units[loserId];
  // Phase 3B-25：單挑受傷倍率（勝方無雙／背水低兵力 +25%、月牙彎刀 +20%，
  // 乘法疊加）；受傷以加成後數值判定是否觸發戰死條件。
  const woundBonus = duelWoundBonus(winner);
  const wound = Math.round(loser.maxHp * 0.3 * woundBonus.multiplier);
  const lethal = loser.hp - wound <= 0;
  const captureChance = lethal
    ? DUEL_CAPTURE_CHANCE_LETHAL
    : DUEL_CAPTURE_CHANCE_NONLETHAL;
  const [captureRoll, captureState] = nextRandom(next);
  next.rngState = captureState;
  const captured = captureRoll < captureChance;
  winner.morale = clamp(winner.morale + 25, 0, 100);
  loser.morale = clamp(loser.morale - 25, 0, 100);
  if (captured) {
    // 被俘：部隊變為無將之兵（isCommander 失效），兵力按受傷扣，
    // 戰死條件觸發時扣到剩 1、不歸零；只吃單挑敗北的士氣 -25，
    // 不另扣 applyDamageToUnit 的低兵力士氣 -10。武將進俘虜池。
    loser.hp = Math.max(1, loser.hp - wound);
    loser.isCommander = false;
    addCapturedCommander(next, loserId);
    next.log = [
      ...next.log,
      `${winner.name} 單挑獲勝，士氣 +25；${loser.name} 士氣 -25、受傷 ${wound}${formatBonusSuffix(woundBonus.sources)}`,
      lethal
        ? `${loser.name} 本應戰死，改為被俘！`
        : `${loser.name} 單挑戰敗被俘！`,
    ];
    return {
      battle: checkVictory(next),
      ok: true,
      events: next.log.slice(-2),
      duel: {
        tied: false,
        winnerId,
        loserId,
        capturedId: loserId,
        wound,
        captureRoll,
        captureChance,
      },
    };
  }
  next = applyDamageToUnit(next, loserId, wound);
  next.log = [
    ...next.log,
    `${winner.name} 單挑獲勝，士氣 +25；${loser.name} 士氣 -25、受傷 ${wound}${formatBonusSuffix(woundBonus.sources)}`,
  ];
  return {
    battle: checkVictory(next),
    ok: true,
    events: next.log.slice(-1),
    duel: {
      tied: false,
      winnerId,
      loserId,
      capturedId: null,
      wound,
      captureRoll,
      captureChance,
    },
  };
}

/** 10. 有序撤退：單位離場（retreated），不計入敗亡；主將撤退不觸發俘虜。 */
export function retreatUnit(battle: TacticalBattle, unitId: string): TacticalResult {
  const unit = battle.units[unitId];
  if (!unit) return { battle, ok: false, error: '找不到該單位' };
  if (battle.phase !== 'ongoing') return { battle, ok: false, error: '戰鬥已結束' };
  if (unit.hp <= 0) return { battle, ok: false, error: '該單位已無法行動' };
  const next = cloneBattle(battle);
  next.units[unitId].retreated = true;
  next.log = [...next.log, `${unit.name} 有序撤退，離開戰場`];
  return { battle: checkVictory(next), ok: true };
}

/* ------------------------------------------------------------------ */
/* 回合結束與勝利判定                                                   */
/* ------------------------------------------------------------------ */

export function checkVictory(battle: TacticalBattle): TacticalBattle {
  if (battle.phase !== 'ongoing') return battle;
  const next = cloneBattle(battle);
  const alive = (factionId: string) =>
    Object.values(next.units).filter(
      (u) => u.factionId === factionId && !u.retreated && u.hp > 0
    );
  const attackerAlive = alive(next.attackerFactionId);
  const defenderAlive = alive(next.defenderFactionId);
  const gateBroken =
    next.kind === 'siege' &&
    next.cells.flat().some((c) => c.structure === 'gate' && (c.structureHp ?? 1) <= 0);
  const defenderCommanderDead = Object.values(next.units).some(
    (u) => u.factionId === next.defenderFactionId && u.isCommander && u.hp <= 0
  );
  if (defenderAlive.length === 0 || gateBroken || defenderCommanderDead) {
    next.phase = 'attacker_won';
    next.winnerFactionId = next.attackerFactionId;
    next.log = [...next.log, '攻方獲勝'];
  } else if (attackerAlive.length === 0) {
    next.phase = 'defender_won';
    next.winnerFactionId = next.defenderFactionId;
    next.log = [...next.log, '守方獲勝'];
  } else if (next.round > next.maxRounds) {
    next.phase = 'defender_won';
    next.winnerFactionId = next.defenderFactionId;
    next.log = [...next.log, '回合上限已到，守方堅守獲勝'];
  }
  return next;
}

/** 回合結束：燃燒格傷害、缺糧士氣懲罰、AP 重置、固守解除、回合 +1。 */
export function endTacticalRound(battle: TacticalBattle): TacticalBattle {
  if (battle.phase !== 'ongoing') return battle;
  let next = cloneBattle(battle);
  // 燃燒格：格上單位每回合受 10 傷害，燃燒遞減。
  for (const row of next.cells) {
    for (const cell of row) {
      if (!cell.burning) continue;
      for (const u of Object.values(next.units)) {
        if (!u.retreated && u.hp > 0 && u.col === cell.col && u.row === cell.row) {
          u.hp = Math.max(0, u.hp - 10);
          if (u.hp <= 0 && u.isCommander) addCapturedCommander(next, u.id);
        }
      }
      cell.burningTurns = (cell.burningTurns ?? 1) - 1;
      if ((cell.burningTurns ?? 0) <= 0) {
        cell.burning = false;
        cell.burningTurns = 0;
      }
    }
  }
  // 毒箭：中毒部隊每回合結束損失最大兵力 3%，持續 2 回合；毒死主將同樣進俘虜池。
  for (const u of Object.values(next.units)) {
    if (u.retreated || u.hp <= 0 || !u.poisoned || (u.poisonTurns ?? 0) <= 0) continue;
    const poisonDamage = Math.max(1, Math.round(u.maxHp * 0.03));
    u.hp = Math.max(0, u.hp - poisonDamage);
    u.poisonTurns = (u.poisonTurns ?? 1) - 1;
    if ((u.poisonTurns ?? 0) <= 0) u.poisoned = false;
    next.log = [...next.log, `${u.name} 毒發，損失 ${poisonDamage} 兵力`];
    if (u.hp <= 0 && u.isCommander) addCapturedCommander(next, u.id);
  }
  // 缺糧斷補給：該陣營單位士氣 -5（鐵壁 -25%，改為 -4，Phase 3B-25）。
  for (const u of Object.values(next.units)) {
    if (u.retreated || u.hp <= 0) continue;
    const lowSupply =
      (u.factionId === next.attackerFactionId && next.lowSupplyAttacker) ||
      (u.factionId === next.defenderFactionId && next.lowSupplyDefender);
    if (lowSupply) u.morale = clamp(u.morale - supplyMoraleLoss(u), 0, 100);
  }
  // 士氣潰逃（Phase 3B-25）：士氣 ≤20 且兵力低於 50% 的部隊，回合結束時
  // 有機率潰逃離場（士氣 20 時 10%、士氣 0 時 30%；天命可汗光環內減半；
  // 忠魂／武士道／守城死守免疫）。判定走戰場種子 RNG，同一種子結果確定。
  for (const u of Object.values(next.units)) {
    if (u.retreated || u.hp <= 0) continue;
    const chance = routChance(next, u);
    if (chance <= 0) continue;
    const [roll, stateAfter] = nextRandom(next);
    next.rngState = stateAfter;
    if (roll < chance) {
      u.retreated = true;
      next.log = [...next.log, `${u.name} 士氣崩潰，潰逃離場`];
    }
  }
  // 築城：攻城戰中，守方有存活部隊的帶隊武將持有築城特技時，城牆
  // 每回合自動修復（每格最大 HP 的 10%，城牆 200 → +20，不超過上限；
  // 只修城牆格，城門與箭塔不修。Phase 3B-27，(b) 類第 1 項）。
  if (next.kind === 'siege' && defenderHasFortifyTrait(next)) {
    let repaired = 0;
    let repairedCells = 0;
    for (const row of next.cells) {
      for (const cell of row) {
        if (cell.structure !== 'wall') continue;
        const maxHp = cell.structureMaxHp ?? 0;
        const hp = cell.structureHp ?? 0;
        if (maxHp <= 0 || hp >= maxHp) continue;
        const amount = Math.min(wallRepairPerRound(maxHp), maxHp - hp);
        cell.structureHp = hp + amount;
        repaired += amount;
        repairedCells += 1;
      }
    }
    if (repaired > 0) {
      next.log = [...next.log, `城牆自動修復：築城特技修復 ${repaired} 點（${repairedCells} 格）`];
    }
  }
  next.round += 1;
  next.turnFactionId =
    next.turnFactionId === next.attackerFactionId ? next.defenderFactionId : next.attackerFactionId;
  for (const u of Object.values(next.units)) {
    if (!u.retreated && u.hp > 0) {
      u.ap = u.maxAp;
      u.defending = false;
      u.actedThisTurn = false;
    }
  }
  next.log = [...next.log, `第 ${next.round - 1} 回合結束`];
  return checkVictory(next);
}

/* ------------------------------------------------------------------ */
/* 戰後結算：俘虜四選一與寶物繳獲                                       */
/* ------------------------------------------------------------------ */

/** 俘獲敵方主將的處置：登庸／贖回／釋放／處決（逐位處置，僅移除該位俘虜）。 */
export function resolveCapturedCommander(
  battle: TacticalBattle,
  captiveUnitId: string,
  choice: CaptiveChoice
): CaptiveResult {
  if (!battle.capturedCommanderIds.includes(captiveUnitId)) {
    return { battle, ok: false, error: '該主將不在俘虜池' };
  }
  const captured = battle.units[captiveUnitId];
  if (!captured) return { battle, ok: false, error: '找不到被俘主將' };
  const next = cloneBattle(battle);
  next.capturedCommanderIds = next.capturedCommanderIds.filter((id) => id !== captiveUnitId);
  switch (choice) {
    case 'recruit':
      next.log = [...next.log, `${captured.name} 登庸入隊，忠誠 70`];
      return { battle: next, ok: true, choice, loyalty: 70, note: '登庸：主將加入我方，忠誠 70' };
    case 'ransom':
      next.log = [...next.log, `${captured.name} 贖回，得金 300`];
      return { battle: next, ok: true, choice, gold: 300, note: '贖回：得金 300' };
    case 'release':
      next.log = [...next.log, `${captured.name} 釋放，敵方士氣 -10`];
      return { battle: next, ok: true, choice, moraleEffect: -10, note: '釋放：敵方士氣 -10' };
    case 'execute':
      next.log = [...next.log, `${captured.name} 處決，我方士氣 +5、敵方士氣 -10`];
      return { battle: next, ok: true, choice, moraleEffect: 5, note: '處決：我方士氣 +5、敵方士氣 -10' };
    default:
      return { battle, ok: false, error: '未知的俘虜處置' };
  }
}

/**
 * 寶物繳獲：以俘虜池第一位（最早被俘）主將為繳獲來源，以種子 RNG 判定
 * （基礎機率 50%）。每場戰鬥只擲一次，後面的俘虜不另加擲骰次數。
 * 回傳新的 battle（RNG 狀態已推進）與是否繳獲。
 */
export function rollTreasureLoot(battle: TacticalBattle): LootResult {
  const capturedId = battle.capturedCommanderIds[0] ?? null;
  const captured = capturedId ? battle.units[capturedId] : undefined;
  const [roll, nextState] = nextRandom(battle);
  const next = cloneBattle(battle);
  next.rngState = nextState;
  if (!captured || captured.treasureIds.length === 0) {
    return { battle: next, looted: false, treasureId: null, roll };
  }
  if (roll < 0.5) {
    const treasureId = captured.treasureIds[0];
    next.log = [...next.log, `繳獲寶物 ${treasureId}`];
    return { battle: next, looted: true, treasureId, roll };
  }
  return { battle: next, looted: false, treasureId: null, roll };
}
