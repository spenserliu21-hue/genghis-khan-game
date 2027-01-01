/**
 * Phase W3 — 21×15 2.5D 獨立戰場引擎（攻城／水戰／軍師 CP 奇謀／雙軌士氣物理）。
 *
 * 純函式、不可變狀態、種子 RNG（mulberry32，絕不使用 Math.random）。
 * 與舊版 15×11 tacticalBattle.ts 完全獨立並存，確保既有 857 項測試不受影響。
 */
import { UNIT_COSTS } from '../data/cultures';
import type {
  AcquiredTraitId,
  AptitudeGrade,
  GameState,
  General,
  LockedBattleCellScar,
  LockedEngagement,
  LogEntry,
  NemesisKind,
  Season,
  Unit,
  UnitAptitudes,
  UnitType,
} from '../types/game';
import { DEMOTED_LOYALTY } from '../types/game';
import { getNeighbors, hexDistance, hexKey, offsetToCube } from '../utils/hex';
import {
  captureCity,
  consumeCitySabotage,
  getEffectiveGeneralStats,
  occupyCapturedCity,
  reconcileCityScaleOnPopulationDrop,
} from './gameEngine';
import { ensureCityWarehouse } from './militaryLogistics';
import { getFactionCultureBonuses, grantFactionCulturePoints } from './cultureTree';
import { getActiveFactionModifierValue } from './historicalEvents';
import { wallRepairPerRound } from './tacticalBonuses';
import {
  applyBattleMasteryToState,
  NEMESIS_KIND_LABELS,
  recordBattleClashRivalry,
  recordGeneralExecutionFeud,
  reconcileNemesisOnRecruit,
  type GeneralBattleContribution,
} from './warProgression';

export const GRAND_COLS = 21;
export const GRAND_ROWS = 15;
export const GRAND_MAX_ROUNDS = 15;
export const GRAND_MAX_ACTIVE_PER_SIDE = 10;
export const GRAND_BASE_DAMAGE = 800;
export const REINFORCEMENT_DELAY_PER_HEX = 3;

export type GrandBattleMode =
  | 'field'
  | 'siege'
  | 'naval_sea'
  | 'naval_landing'
  | 'river_ford';

export type CompassDir = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export const COMPASS_DIRS: CompassDir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export const COMPASS_LABELS: Record<CompassDir, string> = {
  N: '北',
  NE: '東北',
  E: '東',
  SE: '東南',
  S: '南',
  SW: '西南',
  W: '西',
  NW: '西北',
};

export const COMPASS_VECTORS: Record<CompassDir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  NE: { dx: 1, dy: -1 },
  E: { dx: 1, dy: 0 },
  SE: { dx: 1, dy: 1 },
  S: { dx: 0, dy: 1 },
  SW: { dx: -1, dy: 1 },
  W: { dx: -1, dy: 0 },
  NW: { dx: -1, dy: -1 },
};

export const GRAND_MODE_LABELS: Record<GrandBattleMode, string> = {
  field: '野戰會戰',
  siege: '環形攻城戰',
  naval_sea: '海上艦隊戰',
  naval_landing: '搶灘登陸戰',
  river_ford: '渡河攻防戰',
};

export type GrandTerrain =
  | 'plains'
  | 'hill'
  | 'highland'
  | 'forest'
  | 'marsh'
  | 'river'
  | 'ford'
  | 'bridge'
  | 'moat'
  | 'wall'
  | 'gate'
  | 'tower'
  | 'granary'
  | 'keep'
  | 'courtyard'
  | 'ocean'
  | 'shoal'
  | 'reef'
  | 'island'
  | 'beach';

export type GrandElevation = -1 | 0 | 1 | 2;

export interface GrandCell {
  col: number;
  row: number;
  terrain: GrandTerrain;
  elevation: GrandElevation;
  structureHp: number;
  structureMaxHp: number;
  breached?: boolean;
  ownerFactionId?: string;
  fireTurns: number;
}

export type GrandUnitCategory =
  | 'cavalry'
  | 'infantry'
  | 'archer'
  | 'siege'
  | 'elephant'
  | 'naval';

export type MoraleTier = 'high' | 'normal' | 'shaken' | 'critical' | 'routed';

export const MORALE_TIER_LABELS: Record<MoraleTier, string> = {
  high: '高昂',
  normal: '正常',
  shaken: '動搖',
  critical: '危殆',
  routed: '潰散',
};

export type GrandAttackKind =
  | 'melee'
  | 'ranged'
  | 'charge'
  | 'ram'
  | 'boarding'
  | 'fire'
  | 'ambush';

export interface GrandUnit {
  id: string;
  sourceUnitId: string;
  divisionSlot: string | null;
  factionId: string;
  generalId: string | null;
  name: string;
  generalName: string;
  unitType: UnitType;
  category: GrandUnitCategory;
  isCommander: boolean;
  col: number;
  row: number;
  /** 0..5 指向 6 個六角格方位，用於正面/側翼/背刺判定 */
  facing: 0 | 1 | 2 | 3 | 4 | 5;
  soldiers: number;
  maxSoldiers: number;
  wounded: number;
  morale: number;
  maxMorale: number;
  leadership: number;
  combat: number;
  intellect: number;
  aptitude: AptitudeGrade;
  ap: number;
  maxAp: number;
  acted: boolean;
  movedHexes: number;
  confusedTurns: number;
  synergyBuff: boolean;
  chainRoutedThisRound: boolean;
  routed: boolean;
  escaped: boolean;
  onWall: boolean;
  synergies: string[];
  acquiredTraits?: AcquiredTraitId[];
  traits?: string[];
}

export type GrandCaptiveChoice = 'recruit' | 'ransom' | 'release' | 'execute';

export interface GrandBattleCaptive {
  unitId: string;
  generalId: string;
  generalName: string;
  factionId: string;
  source: 'duel' | 'wiped';
}

export interface GrandReinforcement {
  unit: Omit<GrandUnit, 'col' | 'row'>;
  arriveRound: number;
  entryDir: CompassDir;
  sourceUnitName: string;
}

export interface StrategistState {
  generalId: string | null;
  name: string | null;
  intellect: number;
  cp: number;
  maxCp: number;
  cpRegen: number;
  counterChance: number;
}

export type GrandTacticId =
  | 'rally'
  | 'forced_march'
  | 'coordinated_strike'
  | 'fire_attack'
  | 'confuse'
  | 'ambush_lure'
  | 'fire_ship'
  | 'borrow_wind'
  | 'boarding_assault';

export interface GrandTacticDef {
  id: GrandTacticId;
  name: string;
  cost: number;
  minInt: number;
  navalOnly: boolean;
  offensive: boolean;
  targetType: 'ally' | 'enemy' | 'cell' | 'self' | 'wind';
  description: string;
}

export const GRAND_TACTICS: Record<GrandTacticId, GrandTacticDef> = {
  rally: {
    id: 'rally',
    name: '鼓舞重整',
    cost: 2,
    minInt: 0,
    navalOnly: false,
    offensive: false,
    targetType: 'ally',
    description: '回復目標友軍士氣 +25 並解除動搖／潰散或混亂',
  },
  forced_march: {
    id: 'forced_march',
    name: '急行軍',
    cost: 2,
    minInt: 0,
    navalOnly: false,
    offensive: false,
    targetType: 'ally',
    description: '目標友軍本回合 AP +2，便於包抄或奇襲',
  },
  coordinated_strike: {
    id: 'coordinated_strike',
    name: '連攜齊攻',
    cost: 2,
    minInt: 0,
    navalOnly: false,
    offensive: false,
    targetType: 'ally',
    description: '目標友軍獲得連攜強化（下次攻擊傷害 +25%）',
  },
  fire_attack: {
    id: 'fire_attack',
    name: '火攻焚林',
    cost: 3,
    minInt: 0,
    navalOnly: false,
    offensive: true,
    targetType: 'cell',
    description: '點燃目標地格 3 回合，造成 90/10 死傷與 -15 士氣',
  },
  confuse: {
    id: 'confuse',
    name: '疑兵混亂',
    cost: 3,
    minInt: 70,
    navalOnly: false,
    offensive: true,
    targetType: 'enemy',
    description: '需智謀 ≥70；使敵軍混亂 1 回合無法反擊、士氣 -12',
  },
  ambush_lure: {
    id: 'ambush_lure',
    name: '誘敵伏擊',
    cost: 4,
    minInt: 80,
    navalOnly: false,
    offensive: true,
    targetType: 'enemy',
    description: '需智謀 ≥80；奇謀重創目標 90/10 死傷與 -22 士氣',
  },
  fire_ship: {
    id: 'fire_ship',
    name: '火船連環',
    cost: 3,
    minInt: 0,
    navalOnly: true,
    offensive: true,
    targetType: 'enemy',
    description: '水戰限定；引燃敵艦與水域並順風蔓延火勢',
  },
  borrow_wind: {
    id: 'borrow_wind',
    name: '借風轉舵',
    cost: 2,
    minInt: 85,
    navalOnly: true,
    offensive: false,
    targetType: 'wind',
    description: '需智謀 ≥85；順轉本戰場風向為指定方位',
  },
  boarding_assault: {
    id: 'boarding_assault',
    name: '強行接舷',
    cost: 2,
    minInt: 0,
    navalOnly: true,
    offensive: false,
    targetType: 'ally',
    description: '水戰限定；友軍本回合獲得接舷突襲 +25% 傷害與 +1 AP',
  },
};

export interface PreviewArmyEntry {
  unitId: string;
  name: string;
  generalName: string;
  soldiers: number;
  divisionCount: number;
  distance: number;
  arriveRound: number;
  entryDir: CompassDir;
  isPrimary: boolean;
  hasSiege: boolean;
  hasNaval: boolean;
}

export interface EngagementPreview {
  attackerUnitId: string;
  targetUnitId: string;
  targetCityId: string | null;
  cityName: string | null;
  cityScale: number | null;
  mode: GrandBattleMode;
  centerCol: number;
  centerRow: number;
  attackerFactionId: string;
  defenderFactionId: string;
  attackerFactionName: string;
  defenderFactionName: string;
  windDir: CompassDir;
  weatherLabel: string;
  attackerUnits: PreviewArmyEntry[];
  defenderUnits: PreviewArmyEntry[];
  estimatedWinPct: number;
  canForceRetreat: boolean;
  forceRetreatReason?: string;
  siegeSummary?: {
    wallHp: number;
    gateHp: number;
    gateCount: number;
    towerCount: number;
    hasMoat: boolean;
    hasInnerRing: boolean;
    sabotageOpenedGate: boolean;
  };
  ambushFactionId: string | null;
  willAutoDeclareWar: boolean;
}

export interface GrandBattleStats {
  attackerInitial: number;
  defenderInitial: number;
  attackerKIA: number;
  defenderKIA: number;
  attackerWounded: number;
  defenderWounded: number;
}

export interface FatedPair {
  attackerUnitId: string;
  defenderUnitId: string;
  genAId: string;
  genBId: string;
  genAName: string;
  genBName: string;
  kind: NemesisKind;
  label: string;
}

export interface GrandBattleState {
  seed: number;
  rngState: number;
  mode: GrandBattleMode;
  targetCityId: string | null;
  cityScale: number;
  cityName: string | null;
  centerCol?: number;
  centerRow?: number;
  attackerFactionId: string;
  defenderFactionId: string;
  activeFactionId: string;
  round: number;
  maxRounds: number;
  windDir: CompassDir;
  windShiftRound: number;
  cells: GrandCell[][];
  units: Record<string, GrandUnit>;
  reinforcements: GrandReinforcement[];
  strategist: Record<string, StrategistState>;
  granaryBurned: boolean;
  sabotageOpenedGate: boolean;
  phase: 'ongoing' | 'victory' | 'stalemate';
  winnerFactionId: string | null;
  endReason: string | null;
  stats: GrandBattleStats;
  log: string[];
  lockedEngagementId?: string | null;
  fatedPairs?: FatedPair[];
  contributions?: Record<string, GeneralBattleContribution>;
  isAutoResolved?: boolean;
  capturedGenerals?: GrandBattleCaptive[];
  tacticDamageMult?: Record<string, number>;
  /**
   * 勢力生效中的計時攻防修正快照（開戰時取 `faction.modifiers`，與
   * `tacticDamageMult` 同口徑）：「興文振武」全軍攻防 +6% 等事件類修正
   * 皆由此進大會戰（H1）。戰術戰鬥由 `tacticalBattleSession` 逐單位傳入，
   * 大會戰無 `state` 可讀，故開戰時快照；大會戰回合不推進遊戲回合，
   * 快照在整場戰鬥期間有效。
   */
  factionAttackModifier?: Record<string, number>;
  factionDefenseModifier?: Record<string, number>;
}

export interface GrandDamageResult {
  damage: number;
  kia: number;
  wounded: number;
  moraleHit: number;
  counterMult: number;
  facingMult: number;
  facingLabel: '正面' | '側翼' | '背刺';
  elevMult: number;
  synergyMult: number;
  frontage: number;
  atkPower: number;
  defPower: number;
}

export interface GrandBattleSummary {
  winnerFactionId: string | null;
  winnerName: string;
  phase: 'victory' | 'stalemate';
  endReason: string;
  attackerKIA: number;
  defenderKIA: number;
  attackerWounded: number;
  defenderWounded: number;
  destroyedUnitNames: string[];
  capturedCityName: string | null;
  capturedGeneralNames: string[];
  stalemateLocked?: boolean;
  forcedRetreatUnitNames?: string[];
  absorbedWounded?: number;
  masteryNotes?: string[];
  nemesisNotes?: string[];
  captiveOutcomes?: string[];
  goldGained?: number;
}

/* ------------------------------------------------------------------ */
/* RNG 與基礎工具                                                      */
/* ------------------------------------------------------------------ */

function mulberry32Next(rngState: number): { value: number; nextState: number } {
  let t = (rngState + 0x6d2b79f5) >>> 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function inBounds(col: number, row: number): boolean {
  return col >= 0 && col < GRAND_COLS && row >= 0 && row < GRAND_ROWS;
}

function getCell(battle: GrandBattleState, col: number, row: number): GrandCell | undefined {
  if (!inBounds(col, row)) return undefined;
  return battle.cells[row]?.[col];
}

function pushLog(battle: GrandBattleState, line: string): string[] {
  return [line, ...battle.log].slice(0, 80);
}

/** 6 方向 cube 近似角度 → facing index (0..5) */
const FACING_VECTORS: Array<{ dq: number; dr: number; ds: number }> = [
  { dq: 1, dr: 0, ds: -1 },   // 0: E
  { dq: 1, dr: -1, ds: 0 },   // 1: NE
  { dq: 0, dr: -1, ds: 1 },   // 2: NW
  { dq: -1, dr: 0, ds: 1 },   // 3: W
  { dq: -1, dr: 1, ds: 0 },   // 4: SW
  { dq: 0, dr: 1, ds: -1 },   // 5: SE
];

export function computeFacingToward(
  from: { col: number; row: number },
  to: { col: number; row: number }
): 0 | 1 | 2 | 3 | 4 | 5 {
  const a = offsetToCube(from.col, from.row);
  const b = offsetToCube(to.col, to.row);
  const dq = b.q - a.q;
  const dr = b.r - a.r;
  const ds = b.s - a.s;
  if (dq === 0 && dr === 0 && ds === 0) return 0;
  let best = 0;
  let bestDot = -Infinity;
  for (let i = 0; i < FACING_VECTORS.length; i++) {
    const v = FACING_VECTORS[i];
    const dot = dq * v.dq + dr * v.dr + ds * v.ds;
    if (dot > bestDot) {
      bestDot = dot;
      best = i;
    }
  }
  return best as 0 | 1 | 2 | 3 | 4 | 5;
}

export function getGrandUnitCategory(unitType: UnitType): GrandUnitCategory {
  if (unitType === 'warship') return 'naval';
  if (unitType === 'siege_trebuchet' || unitType === 'fire_bomb_squad') return 'siege';
  if (unitType === 'indian_war_elephant') return 'elephant';
  if (
    unitType === 'mongol_horse_archer' ||
    unitType === 'chinese_crossbow' ||
    unitType === 'genoese_crossbow' ||
    unitType === 'poison_archer'
  ) {
    return 'archer';
  }
  if (
    unitType === 'mongol_light_cav' ||
    unitType === 'kheshig_guard' ||
    unitType === 'desert_camel' ||
    unitType === 'islamic_mamluk' ||
    unitType === 'european_knight' ||
    unitType === 'scout'
  ) {
    return 'cavalry';
  }
  return 'infantry';
}

export function getAptitudeForCategory(
  gen: General | undefined,
  category: GrandUnitCategory
): AptitudeGrade {
  if (!gen?.aptitudes) return 'B';
  switch (category) {
    case 'cavalry':
    case 'elephant':
      return gen.aptitudes.cavalry ?? 'B';
    case 'archer':
      return gen.aptitudes.archery ?? 'B';
    case 'siege':
      return gen.aptitudes.siege ?? 'B';
    case 'naval':
      return gen.aptitudes.naval ?? 'B';
    case 'infantry':
    default:
      return gen.aptitudes.infantry ?? 'B';
  }
}

export function getAptitudeMultiplier(apt: AptitudeGrade): number {
  switch (apt) {
    case 'S':
      return 1.15;
    case 'A':
      return 1.05;
    case 'B':
      return 0.95;
    case 'C':
    default:
      return 0.85;
  }
}

export function getMoraleTier(morale: number): MoraleTier {
  if (morale <= 0) return 'routed';
  if (morale < 20) return 'critical';
  if (morale < 50) return 'shaken';
  if (morale <= 100) return 'normal';
  return 'high';
}

export function getMoraleMultiplier(morale: number): number {
  const tier = getMoraleTier(morale);
  switch (tier) {
    case 'high':
      return 1.15;
    case 'normal':
      return 1.0;
    case 'shaken':
      return 0.8;
    case 'critical':
      return 0.65;
    case 'routed':
    default:
      return 0.4;
  }
}

export function getCounterMultiplier(
  atkCat: GrandUnitCategory,
  defCat: GrandUnitCategory
): number {
  if (atkCat === 'cavalry' && (defCat === 'archer' || defCat === 'siege')) return 1.3;
  if (atkCat === 'archer' && (defCat === 'infantry' || defCat === 'elephant')) return 1.3;
  if (atkCat === 'infantry' && defCat === 'cavalry') return 1.3;
  if (atkCat === 'elephant' && (defCat === 'infantry' || defCat === 'cavalry')) return 1.3;
  if (atkCat === 'cavalry' && defCat === 'infantry') return 0.75;
  if (atkCat === 'archer' && defCat === 'cavalry') return 0.75;
  if (atkCat === 'siege' && defCat === 'cavalry') return 0.75;
  return 1.0;
}

export function getFacingMultiplier(
  attacker: { col: number; row: number },
  defender: { col: number; row: number; facing: 0 | 1 | 2 | 3 | 4 | 5 }
): { mult: number; label: '正面' | '側翼' | '背刺'; shock: number } {
  const fromDefToAtk = computeFacingToward(defender, attacker);
  const diff = Math.abs(fromDefToAtk - defender.facing);
  const circular = Math.min(diff, 6 - diff);
  if (circular <= 1) return { mult: 1.0, label: '正面', shock: 0 };
  if (circular === 2) return { mult: 1.25, label: '側翼', shock: 5 };
  return { mult: 1.5, label: '背刺', shock: 12 };
}

function getUnitBaseRange(category: GrandUnitCategory): number {
  if (category === 'siege') return 4;
  if (category === 'archer') return 2;
  if (category === 'naval') return 2;
  return 1;
}

function getUnitBaseAp(unitType: UnitType, category: GrandUnitCategory): number {
  const raw = UNIT_COSTS[unitType]?.maxAp;
  if (typeof raw === 'number' && raw >= 2) return clamp(raw, 3, 6);
  switch (category) {
    case 'cavalry':
      return 5;
    case 'naval':
      return 5;
    case 'archer':
      return 4;
    case 'elephant':
      return 4;
    case 'siege':
      return 3;
    case 'infantry':
    default:
      return 4;
  }
}

export function isWaterTerrain(terrain: GrandTerrain): boolean {
  return terrain === 'ocean' || terrain === 'shoal' || terrain === 'reef' || terrain === 'river' || terrain === 'moat';
}

export function isStructureTerrain(terrain: GrandTerrain): boolean {
  return terrain === 'wall' || terrain === 'gate' || terrain === 'tower' || terrain === 'granary';
}

export function isNavalMode(mode: GrandBattleMode): boolean {
  return mode === 'naval_sea' || mode === 'naval_landing' || mode === 'river_ford';
}

function terrainDefenseBonus(terrain: GrandTerrain): number {
  switch (terrain) {
    case 'wall':
    case 'tower':
      return 1.35;
    case 'keep':
      return 1.3;
    case 'highland':
    case 'hill':
    case 'forest':
    case 'island':
      return 1.15;
    case 'courtyard':
    case 'beach':
      return 1.05;
    case 'marsh':
    case 'moat':
    case 'river':
    case 'shoal':
      return 0.88;
    default:
      return 1.0;
  }
}

function offsetToCompass(dc: number, dr: number): CompassDir {
  if (dc === 0 && dr === 0) return 'W';
  const angle = Math.atan2(dr, dc) * (180 / Math.PI); // -180..180, E=0, S=90
  if (angle >= -22.5 && angle < 22.5) return 'E';
  if (angle >= 22.5 && angle < 67.5) return 'SE';
  if (angle >= 67.5 && angle < 112.5) return 'S';
  if (angle >= 112.5 && angle < 157.5) return 'SW';
  if (angle >= -67.5 && angle < -22.5) return 'NE';
  if (angle >= -112.5 && angle < -67.5) return 'N';
  if (angle >= -157.5 && angle < -112.5) return 'NW';
  return 'W';
}

function isCombatWorldUnit(u: Unit): boolean {
  return u.type !== 'worker' && u.strength > 0;
}

function totalWorldUnitSoldiers(u: Unit): number {
  if (u.armyCorps && u.armyCorps.divisions.length > 0) {
    return u.armyCorps.divisions.reduce((sum, d) => sum + Math.max(0, d.soldiers), 0);
  }
  return Math.max(0, Math.round(u.strength));
}

function isSabotagedCity(state: GameState, cityId: string | null): boolean {
  if (!cityId) return false;
  const city = state.cities[cityId];
  return Boolean(city?.sabotagedUntilTurn && city.sabotagedUntilTurn >= state.turn);
}

/* ------------------------------------------------------------------ */
/* 戰區吸附與戰前預覽                                                  */
/* ------------------------------------------------------------------ */

export function buildEngagementPreview(
  state: GameState,
  attackerUnitId: string,
  targetUnitId: string,
  opts?: {
    targetCityId?: string | null;
    ambushFactionId?: string | null;
    willAutoDeclareWar?: boolean;
    seed?: number;
  }
): EngagementPreview | null {
  const atk = state.units[attackerUnitId];
  const def = state.units[targetUnitId];
  if (!atk || !def) return null;

  const centerCol = def.col;
  const centerRow = def.row;
  const centerTile = state.tiles[hexKey(centerCol, centerRow)];
  const atkTile = state.tiles[hexKey(atk.col, atk.row)];

  const cityId =
    opts?.targetCityId !== undefined
      ? opts.targetCityId
      : centerTile?.cityId && state.cities[centerTile.cityId]?.factionId === def.factionId
        ? centerTile.cityId
        : null;
  const city = cityId ? state.cities[cityId] : undefined;

  let mode: GrandBattleMode = 'field';
  if (city && city.factionId === def.factionId) {
    mode = 'siege';
  } else if (
    centerTile?.terrain === 'ocean' ||
    (atk.type === 'warship' && def.type === 'warship')
  ) {
    mode = 'naval_sea';
  } else if (atkTile?.terrain === 'ocean' || atk.isSeaTransporting) {
    mode = 'naval_landing';
  } else if (centerTile?.hasRiver) {
    mode = 'river_ford';
  }

  const windSeed = (opts?.seed ?? state.turn * 97 + centerCol * 13 + centerRow * 31) >>> 0;
  const windRoll = mulberry32Next(windSeed);
  const windDir = COMPASS_DIRS[Math.floor(windRoll.value * COMPASS_DIRS.length) % COMPASS_DIRS.length];
  const weatherLabel =
    mode === 'naval_sea' || mode === 'naval_landing'
      ? `海風・${COMPASS_LABELS[windDir]}風`
      : mode === 'river_ford'
        ? `水氣・${COMPASS_LABELS[windDir]}風`
        : state.season === 'winter'
          ? '寒風晴朗'
          : state.season === 'autumn'
            ? '秋高氣爽'
            : state.season === 'summer'
              ? '盛夏微風'
              : '春風拂野';

  const attackerUnits: PreviewArmyEntry[] = [];
  const defenderUnits: PreviewArmyEntry[] = [];

  for (const u of Object.values(state.units)) {
    if (!isCombatWorldUnit(u)) continue;
    const dist = hexDistance({ col: u.col, row: u.row }, { col: centerCol, row: centerRow });
    if (dist > 2) continue;

    const isPrimary = u.id === atk.id || u.id === def.id;
    const arriveRound = isPrimary || dist <= 1 ? 1 : 1 + REINFORCEMENT_DELAY_PER_HEX;
    const entryDir =
      u.id === atk.id && dist === 0
        ? 'W'
        : u.id === def.id && dist === 0
          ? 'E'
          : offsetToCompass(u.col - centerCol, u.row - centerRow);

    const divs = u.armyCorps?.divisions ?? [];
    const hasSiege =
      divs.length > 0
        ? divs.some((d) => getGrandUnitCategory(d.unitType) === 'siege')
        : getGrandUnitCategory(u.type) === 'siege';
    const hasNaval =
      divs.length > 0
        ? divs.some((d) => getGrandUnitCategory(d.unitType) === 'naval')
        : getGrandUnitCategory(u.type) === 'naval';
    const leaderGen = u.generalId ? state.generals[u.generalId] : undefined;

    const entry: PreviewArmyEntry = {
      unitId: u.id,
      name: u.name,
      generalName: leaderGen?.name ?? '無主將',
      soldiers: totalWorldUnitSoldiers(u),
      divisionCount: Math.max(1, divs.length),
      distance: dist,
      arriveRound,
      entryDir,
      isPrimary,
      hasSiege,
      hasNaval,
    };

    if (u.factionId === atk.factionId) attackerUnits.push(entry);
    else if (u.factionId === def.factionId) defenderUnits.push(entry);
  }

  attackerUnits.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.arriveRound - b.arriveRound);
  defenderUnits.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.arriveRound - b.arriveRound);

  const atkPower = attackerUnits.reduce(
    (s, e) => s + e.soldiers * (e.arriveRound === 1 ? 1.0 : 0.72) * (mode === 'siege' && e.hasSiege ? 1.25 : 1.0),
    0
  );
  const defPower = defenderUnits.reduce(
    (s, e) => s + e.soldiers * (e.arriveRound === 1 ? 1.0 : 0.72),
    0
  ) * (mode === 'siege' ? 1.15 + (city?.scale ?? 1) * 0.06 : 1.0);

  const estimatedWinPct = clamp(
    Math.round((atkPower / Math.max(1, atkPower + defPower)) * 100),
    5,
    95
  );

  // 包圍檢查：鄰接敵軍 ≥ 4 或無可退地格時無法強行撤退
  const adjEnemies = Object.values(state.units).filter(
    (u) =>
      u.factionId !== atk.factionId &&
      isCombatWorldUnit(u) &&
      hexDistance({ col: u.col, row: u.row }, { col: atk.col, row: atk.row }) === 1
  ).length;
  const retreatTile = findForceRetreatTile(state, atk, def);
  const canForceRetreat = adjEnemies < 4 && retreatTile !== null;
  const forceRetreatReason =
    adjEnemies >= 4
      ? '已遭四面合圍，無法突圍撤退'
      : retreatTile === null
        ? '周圍無可撤退的通行地格'
        : undefined;

  let siegeSummary: EngagementPreview['siegeSummary'];
  if (mode === 'siege' && city) {
    const scale = city.scale ?? 1;
    const defWallMult = getFactionCultureBonuses(state, city.factionId).siegeWallHpMult;
    const wallHp = Math.round((1200 + city.defense * 10) * defWallMult);
    const gateHp = Math.round((1500 + city.defense * 15) * defWallMult);
    const sab = isSabotagedCity(state, city.id);
    siegeSummary = {
      wallHp,
      gateHp,
      gateCount: scale <= 2 ? 2 : scale <= 4 ? 4 : 6,
      towerCount: scale <= 2 ? 2 : scale <= 4 ? 4 : 6,
      hasMoat: scale >= 3,
      hasInnerRing: scale >= 5,
      sabotageOpenedGate: sab,
    };
  }

  return {
    attackerUnitId: atk.id,
    targetUnitId: def.id,
    targetCityId: city?.id ?? null,
    cityName: city?.name ?? null,
    cityScale: city?.scale ?? null,
    mode,
    centerCol,
    centerRow,
    attackerFactionId: atk.factionId,
    defenderFactionId: def.factionId,
    attackerFactionName: state.factions[atk.factionId]?.name ?? atk.factionId,
    defenderFactionName: state.factions[def.factionId]?.name ?? def.factionId,
    windDir,
    weatherLabel,
    attackerUnits,
    defenderUnits,
    estimatedWinPct,
    canForceRetreat,
    forceRetreatReason,
    siegeSummary,
    ambushFactionId: opts?.ambushFactionId ?? null,
    willAutoDeclareWar: Boolean(opts?.willAutoDeclareWar),
  };
}

function findForceRetreatTile(
  state: GameState,
  atk: Unit,
  def: Unit
): { col: number; row: number } | null {
  const occupied = new Set(
    Object.values(state.units).map((u) => hexKey(u.col, u.row))
  );
  const candidates = getNeighbors(atk.col, atk.row, state.mapCols, state.mapRows)
    .filter((n) => {
      const k = hexKey(n.col, n.row);
      const t = state.tiles[k];
      if (!t || occupied.has(k)) return false;
      if (t.terrain === 'mountain') return false;
      if (t.terrain === 'ocean' && atk.type !== 'warship' && !atk.canCrossOcean) return false;
      if (t.cityId && state.cities[t.cityId]?.factionId !== atk.factionId) return false;
      return true;
    })
    .sort((a, b) => hexDistance(b, def) - hexDistance(a, def));

  if (candidates.length === 0) return null;
  const first = candidates[0];
  // 盡可能再多拉開 1 格
  const secondCandidates = getNeighbors(first.col, first.row, state.mapCols, state.mapRows)
    .filter((n) => {
      const k = hexKey(n.col, n.row);
      const t = state.tiles[k];
      if (!t || occupied.has(k)) return false;
      if (t.terrain === 'mountain') return false;
      if (t.terrain === 'ocean' && atk.type !== 'warship' && !atk.canCrossOcean) return false;
      if (t.cityId && state.cities[t.cityId]?.factionId !== atk.factionId) return false;
      return hexDistance(n, def) > hexDistance(first, def);
    })
    .sort((a, b) => hexDistance(b, def) - hexDistance(a, def));
  return secondCandidates[0] ?? first;
}

export function forceRetreatFromEngagement(
  state: GameState,
  attackerUnitId: string,
  targetUnitId: string
): { ok: boolean; state: GameState; message: string } {
  const atk = state.units[attackerUnitId];
  const def = state.units[targetUnitId];
  if (!atk || !def) {
    return { ok: false, state, message: '找不到交戰部隊。' };
  }
  const dest = findForceRetreatTile(state, atk, def);
  if (!dest) {
    return { ok: false, state, message: '周圍已無退路，無法強行撤退！' };
  }
  const faction = state.factions[atk.factionId];
  const foodLoss = faction ? Math.min(Math.round(faction.food * 0.15), 2000) : 0;

  const updatedUnit: Unit = {
    ...atk,
    col: dest.col,
    row: dest.row,
    ap: 0,
    armyCorps: atk.armyCorps
      ? {
          ...atk.armyCorps,
          divisions: atk.armyCorps.divisions.map((d) => ({
            ...d,
            morale: Math.max(15, d.morale - 15),
          })),
        }
      : undefined,
  };

  const logEntry: LogEntry = {
    id: `w3_retreat_${Date.now()}_${atk.id}`,
    year: state.year,
    season: state.season,
    text: `「${atk.name}」棄輜重強行撤離戰場（糧 -${foodLoss}、士氣 -15）。`,
    type: 'milestone',
  };

  return {
    ok: true,
    message: logEntry.text,
    state: {
      ...state,
      units: { ...state.units, [atk.id]: updatedUnit },
      factions: faction
        ? {
            ...state.factions,
            [atk.factionId]: {
              ...faction,
              food: Math.max(0, faction.food - foodLoss),
            },
          }
        : state.factions,
      pendingBattle: null,
      logs: [logEntry, ...state.logs].slice(0, 120),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 21×15 棋盤生成器（野戰 / 渡河 / 環形攻城 / 海戰 / 登陸）             */
/* ------------------------------------------------------------------ */

function makeBlankCells(terrain: GrandTerrain, elevation: GrandElevation = 0): GrandCell[][] {
  return Array.from({ length: GRAND_ROWS }, (_, row) =>
    Array.from({ length: GRAND_COLS }, (_, col) => ({
      col,
      row,
      terrain,
      elevation,
      structureHp: 0,
      structureMaxHp: 0,
      fireTurns: 0,
    }))
  );
}

function setCell(
  cells: GrandCell[][],
  col: number,
  row: number,
  patch: Partial<GrandCell>
): void {
  if (!inBounds(col, row)) return;
  cells[row][col] = { ...cells[row][col], ...patch };
}

function generateGrandCells(
  mode: GrandBattleMode,
  cityScale: number,
  cityDefense: number,
  defenderFactionId: string,
  sabotageOpenedGate: boolean,
  seed: number,
  wallHpMult = 1
): GrandCell[][] {
  let rng = seed >>> 0;
  const rand = () => {
    const r = mulberry32Next(rng);
    rng = r.nextState;
    return r.value;
  };

  if (mode === 'siege') {
    const cells = makeBlankCells('plains', 0);
    const wallHp = Math.round((1200 + cityDefense * 10) * wallHpMult);
    const gateHp = Math.round((1500 + cityDefense * 15) * wallHpMult);
    const towerHp = Math.round((900 + cityDefense * 8) * wallHpMult);
    const granaryHp = 800;

    // 外圍樹林點綴
    for (let r = 0; r < GRAND_ROWS; r++) {
      for (let c = 0; c < GRAND_COLS; c++) {
        if ((c <= 3 || c >= 17) && rand() < 0.18) {
          setCell(cells, c, r, { terrain: 'forest', elevation: 0 });
        }
      }
    }

    const paintRing = (
      c1: number,
      r1: number,
      c2: number,
      r2: number,
      gates: Array<{ col: number; row: number }>,
      towers: Array<{ col: number; row: number }>,
      withMoat: boolean
    ) => {
      // 城內校場
      for (let r = r1 + 1; r < r2; r++) {
        for (let c = c1 + 1; c < c2; c++) {
          setCell(cells, c, r, { terrain: 'courtyard', elevation: 0, ownerFactionId: defenderFactionId });
        }
      }
      // 護城河（可選）
      if (withMoat) {
        for (let c = c1 - 1; c <= c2 + 1; c++) {
          setCell(cells, c, r1 - 1, { terrain: 'moat', elevation: -1 });
          setCell(cells, c, r2 + 1, { terrain: 'moat', elevation: -1 });
        }
        for (let r = r1 - 1; r <= r2 + 1; r++) {
          setCell(cells, c1 - 1, r, { terrain: 'moat', elevation: -1 });
          setCell(cells, c2 + 1, r, { terrain: 'moat', elevation: -1 });
        }
      }
      // 城牆外框
      for (let c = c1; c <= c2; c++) {
        setCell(cells, c, r1, {
          terrain: 'wall',
          elevation: 2,
          structureHp: wallHp,
          structureMaxHp: wallHp,
          ownerFactionId: defenderFactionId,
        });
        setCell(cells, c, r2, {
          terrain: 'wall',
          elevation: 2,
          structureHp: wallHp,
          structureMaxHp: wallHp,
          ownerFactionId: defenderFactionId,
        });
      }
      for (let r = r1; r <= r2; r++) {
        setCell(cells, c1, r, {
          terrain: 'wall',
          elevation: 2,
          structureHp: wallHp,
          structureMaxHp: wallHp,
          ownerFactionId: defenderFactionId,
        });
        setCell(cells, c2, r, {
          terrain: 'wall',
          elevation: 2,
          structureHp: wallHp,
          structureMaxHp: wallHp,
          ownerFactionId: defenderFactionId,
        });
      }
      // 城門（護城河上對應位置架橋）
      for (const g of gates) {
        setCell(cells, g.col, g.row, {
          terrain: 'gate',
          elevation: 1,
          structureHp: gateHp,
          structureMaxHp: gateHp,
          ownerFactionId: defenderFactionId,
        });
        if (withMoat) {
          const bc = g.col === c1 ? c1 - 1 : g.col === c2 ? c2 + 1 : g.col;
          const br = g.row === r1 ? r1 - 1 : g.row === r2 ? r2 + 1 : g.row;
          setCell(cells, bc, br, { terrain: 'bridge', elevation: 0 });
        }
      }
      // 箭塔
      for (const t of towers) {
        setCell(cells, t.col, t.row, {
          terrain: 'tower',
          elevation: 2,
          structureHp: towerHp,
          structureMaxHp: towerHp,
          ownerFactionId: defenderFactionId,
        });
      }
    };

    if (cityScale <= 2) {
      paintRing(
        7,
        4,
        13,
        10,
        [
          { col: 7, row: 7 },
          { col: 13, row: 7 },
        ],
        [
          { col: 7, row: 4 },
          { col: 13, row: 10 },
        ],
        false
      );
      if (sabotageOpenedGate) {
        setCell(cells, 7, 7, { structureHp: 0, breached: true });
      }
    } else if (cityScale <= 4) {
      paintRing(
        6,
        3,
        14,
        11,
        [
          { col: 10, row: 3 },
          { col: 10, row: 11 },
          { col: 6, row: 7 },
          { col: 14, row: 7 },
        ],
        [
          { col: 6, row: 3 },
          { col: 14, row: 3 },
          { col: 6, row: 11 },
          { col: 14, row: 11 },
        ],
        true
      );
      setCell(cells, 9, 6, {
        terrain: 'granary',
        elevation: 1,
        structureHp: granaryHp,
        structureMaxHp: granaryHp,
        ownerFactionId: defenderFactionId,
      });
      if (sabotageOpenedGate) {
        setCell(cells, 6, 7, { structureHp: 0, breached: true });
      }
    } else {
      // Lv.5 雙環帝都
      paintRing(
        5,
        2,
        15,
        12,
        [
          { col: 10, row: 2 },
          { col: 10, row: 12 },
          { col: 5, row: 7 },
          { col: 15, row: 7 },
        ],
        [
          { col: 5, row: 2 },
          { col: 15, row: 2 },
          { col: 5, row: 12 },
          { col: 15, row: 12 },
        ],
        true
      );
      paintRing(
        8,
        5,
        12,
        9,
        [
          { col: 8, row: 7 },
          { col: 12, row: 7 },
        ],
        [
          { col: 8, row: 5 },
          { col: 12, row: 9 },
        ],
        false
      );
      setCell(cells, 9, 7, {
        terrain: 'granary',
        elevation: 1,
        structureHp: granaryHp,
        structureMaxHp: granaryHp,
        ownerFactionId: defenderFactionId,
      });
      if (sabotageOpenedGate) {
        setCell(cells, 5, 7, { structureHp: 0, breached: true });
      }
    }

    // 中央本丸（Keep）
    setCell(cells, 10, 7, {
      terrain: 'keep',
      elevation: 1,
      structureHp: 0,
      structureMaxHp: 0,
      ownerFactionId: defenderFactionId,
    });
    return cells;
  }

  if (mode === 'naval_sea') {
    const cells = makeBlankCells('ocean', 0);
    // 兩座小島與淺灘暗礁
    const islands = [
      { col: 6, row: 4 },
      { col: 14, row: 10 },
    ];
    for (const isl of islands) {
      setCell(cells, isl.col, isl.row, { terrain: 'island', elevation: 1 });
      for (const n of getNeighbors(isl.col, isl.row, GRAND_COLS, GRAND_ROWS)) {
        if (rand() < 0.6) setCell(cells, n.col, n.row, { terrain: 'shoal', elevation: 0 });
      }
    }
    for (let r = 1; r < GRAND_ROWS - 1; r++) {
      for (let c = 3; c < GRAND_COLS - 3; c++) {
        if (cells[r][c].terrain !== 'ocean') continue;
        const p = rand();
        if (p < 0.04) setCell(cells, c, r, { terrain: 'reef', elevation: 0 });
        else if (p < 0.11) setCell(cells, c, r, { terrain: 'shoal', elevation: 0 });
      }
    }
    return cells;
  }

  if (mode === 'naval_landing') {
    const cells = makeBlankCells('plains', 0);
    for (let r = 0; r < GRAND_ROWS; r++) {
      for (let c = 0; c < GRAND_COLS; c++) {
        if (c <= 7) {
          setCell(cells, c, r, {
            terrain: rand() < 0.06 && c >= 3 ? 'shoal' : 'ocean',
            elevation: 0,
          });
        } else if (c === 8) {
          setCell(cells, c, r, { terrain: 'shoal', elevation: 0 });
        } else if (c === 9 || c === 10) {
          setCell(cells, c, r, { terrain: 'beach', elevation: 0 });
        } else if (c >= 12 && c <= 14 && (r % 3 === 1 || rand() < 0.25)) {
          setCell(cells, c, r, { terrain: 'hill', elevation: 1 });
        } else if (c >= 15 && rand() < 0.2) {
          setCell(cells, c, r, { terrain: 'forest', elevation: 0 });
        }
      }
    }
    // 兩座岸防箭塔
    for (const row of [4, 10]) {
      setCell(cells, 11, row, {
        terrain: 'tower',
        elevation: 2,
        structureHp: 750 + cityDefense * 6,
        structureMaxHp: 750 + cityDefense * 6,
        ownerFactionId: defenderFactionId,
      });
    }
    return cells;
  }

  if (mode === 'river_ford') {
    const cells = makeBlankCells('plains', 0);
    for (let r = 0; r < GRAND_ROWS; r++) {
      for (let c = 0; c < GRAND_COLS; c++) {
        if (c >= 9 && c <= 11) {
          const isFordRow = r === 3 || r === 7 || r === 11;
          if (isFordRow) {
            setCell(cells, c, r, { terrain: c === 10 ? 'bridge' : 'ford', elevation: 0 });
          } else {
            setCell(cells, c, r, { terrain: 'river', elevation: -1 });
          }
        } else if (rand() < 0.14) {
          setCell(cells, c, r, { terrain: 'forest', elevation: 0 });
        } else if (rand() < 0.08) {
          setCell(cells, c, r, { terrain: 'hill', elevation: 1 });
        }
      }
    }
    return cells;
  }

  // 野戰（field）：平原 + 中央高地/丘陵/樹林/沼澤
  const cells = makeBlankCells('plains', 0);
  setCell(cells, 10, 7, { terrain: 'highland', elevation: 2 });
  for (const n of getNeighbors(10, 7, GRAND_COLS, GRAND_ROWS)) {
    setCell(cells, n.col, n.row, { terrain: 'hill', elevation: 1 });
  }
  for (let r = 1; r < GRAND_ROWS - 1; r++) {
    for (let c = 2; c < GRAND_COLS - 2; c++) {
      if (cells[r][c].terrain !== 'plains') continue;
      const p = rand();
      if (p < 0.14) setCell(cells, c, r, { terrain: 'forest', elevation: 0 });
      else if (p < 0.2) setCell(cells, c, r, { terrain: 'hill', elevation: 1 });
      else if (p < 0.24) setCell(cells, c, r, { terrain: 'marsh', elevation: -1 });
    }
  }
  return cells;
}

function getEdgeCandidates(dir: CompassDir): Array<{ col: number; row: number }> {
  const pts: Array<{ col: number; row: number }> = [];
  const push = (col: number, row: number) => {
    if (inBounds(col, row)) pts.push({ col, row });
  };
  switch (dir) {
    case 'N':
      for (let r = 0; r <= 2; r++) for (let c = 6; c <= 14; c++) push(c, r);
      break;
    case 'S':
      for (let r = GRAND_ROWS - 1; r >= GRAND_ROWS - 3; r--) for (let c = 6; c <= 14; c++) push(c, r);
      break;
    case 'W':
      for (let c = 0; c <= 2; c++) for (let r = 3; r <= 11; r++) push(c, r);
      break;
    case 'E':
      for (let c = GRAND_COLS - 1; c >= GRAND_COLS - 3; c--) for (let r = 3; r <= 11; r++) push(c, r);
      break;
    case 'NW':
      for (let r = 0; r <= 4; r++) for (let c = 0; c <= 5; c++) push(c, r);
      break;
    case 'NE':
      for (let r = 0; r <= 4; r++) for (let c = GRAND_COLS - 6; c < GRAND_COLS; c++) push(c, r);
      break;
    case 'SW':
      for (let r = GRAND_ROWS - 5; r < GRAND_ROWS; r++) for (let c = 0; c <= 5; c++) push(c, r);
      break;
    case 'SE':
      for (let r = GRAND_ROWS - 5; r < GRAND_ROWS; r++) for (let c = GRAND_COLS - 6; c < GRAND_COLS; c++) push(c, r);
      break;
  }
  return pts;
}

function isSpawnPassable(
  cells: GrandCell[][],
  col: number,
  row: number,
  unitCategory: GrandUnitCategory,
  mode: GrandBattleMode
): boolean {
  const cell = cells[row]?.[col];
  if (!cell) return false;
  if (cell.terrain === 'reef') return false;
  if (isStructureTerrain(cell.terrain) && !cell.breached && cell.terrain !== 'granary') return false;
  if (mode === 'naval_sea') return cell.terrain === 'ocean' || cell.terrain === 'shoal';
  if (unitCategory === 'naval') {
    return cell.terrain === 'ocean' || cell.terrain === 'shoal' || cell.terrain === 'river';
  }
  return cell.terrain !== 'ocean' && cell.terrain !== 'moat' && cell.terrain !== 'river';
}

function findOpenSpawn(
  battle: Pick<GrandBattleState, 'cells' | 'units' | 'mode'>,
  preferred: Array<{ col: number; row: number }>,
  category: GrandUnitCategory
): { col: number; row: number } | null {
  const occupied = new Set(
    Object.values(battle.units)
      .filter((u) => u.soldiers > 0 && !u.escaped)
      .map((u) => hexKey(u.col, u.row))
  );
  for (const p of preferred) {
    if (!inBounds(p.col, p.row)) continue;
    if (occupied.has(hexKey(p.col, p.row))) continue;
    if (isSpawnPassable(battle.cells, p.col, p.row, category, battle.mode)) return p;
  }
  // 備援掃描全圖
  for (let r = 0; r < GRAND_ROWS; r++) {
    for (let c = 0; c < GRAND_COLS; c++) {
      if (occupied.has(hexKey(c, r))) continue;
      if (isSpawnPassable(battle.cells, c, r, category, battle.mode)) return { col: c, row: r };
    }
  }
  return null;
}

function expandWorldUnitToGrand(
  state: GameState,
  u: Unit,
  isPrimarySideUnit: boolean
): Omit<GrandUnit, 'col' | 'row'>[] {
  const syms = u.armyCorps?.synergies?.map((s) => s.label) ?? [];
  if (u.armyCorps && u.armyCorps.divisions.length > 0) {
    return u.armyCorps.divisions
      .filter((d) => d.soldiers > 0)
      .map((d) => {
        const gen = state.generals[d.generalId];
        const eff = gen ? getEffectiveGeneralStats(state, gen) : { leadership: 65, combat: 65, intellect: 60 };
        const category = getGrandUnitCategory(d.unitType);
        const maxAp = getUnitBaseAp(d.unitType, category);
        const morale = clamp(d.morale ?? 100, 1, 120);
        return {
          id: `${u.id}__${d.slot}`,
          sourceUnitId: u.id,
          divisionSlot: d.slot,
          factionId: u.factionId,
          generalId: d.generalId,
          name: `${gen?.name ?? u.name}・${UNIT_COSTS[d.unitType]?.label ?? d.unitType}`,
          generalName: gen?.name ?? '偏將',
          unitType: d.unitType,
          category,
          isCommander: isPrimarySideUnit && d.slot === 'commander',
          facing: 0,
          soldiers: Math.round(d.soldiers),
          maxSoldiers: Math.max(Math.round(d.maxSoldiers), Math.round(d.soldiers)),
          wounded: Math.round(d.wounded ?? 0),
          morale,
          maxMorale: 120,
          leadership: eff.leadership,
          combat: eff.combat,
          intellect: eff.intellect,
          aptitude: getAptitudeForCategory(gen, category),
          ap: maxAp,
          maxAp,
          acted: false,
          movedHexes: 0,
          confusedTurns: 0,
          synergyBuff: false,
          chainRoutedThisRound: false,
          routed: false,
          escaped: false,
          onWall: false,
          synergies: syms,
          acquiredTraits: gen?.combatMastery?.acquiredTraits ? [...gen.combatMastery.acquiredTraits] : [],
          traits: gen?.traits ? [...gen.traits] : [],
        };
      });
  }

  // 舊式單一部隊相容
  const gen = u.generalId ? state.generals[u.generalId] : undefined;
  const eff = gen ? getEffectiveGeneralStats(state, gen) : { leadership: 65, combat: 65, intellect: 60 };
  const category = getGrandUnitCategory(u.type);
  const maxAp = getUnitBaseAp(u.type, category);
  const soldiers = Math.max(100, Math.round(u.strength));
  return [
    {
      id: u.id,
      sourceUnitId: u.id,
      divisionSlot: null,
      factionId: u.factionId,
      generalId: u.generalId ?? null,
      name: u.name,
      generalName: gen?.name ?? u.name,
      unitType: u.type,
      category,
      isCommander: isPrimarySideUnit,
      facing: 0,
      soldiers,
      maxSoldiers: Math.max(soldiers, 1000),
      wounded: 0,
      morale: 100,
      maxMorale: 120,
      leadership: eff.leadership,
      combat: eff.combat,
      intellect: eff.intellect,
      aptitude: getAptitudeForCategory(gen, category),
      ap: maxAp,
      maxAp,
      acted: false,
      movedHexes: 0,
      confusedTurns: 0,
      synergyBuff: false,
      chainRoutedThisRound: false,
      routed: false,
      escaped: false,
      onWall: false,
      synergies: syms,
      acquiredTraits: gen?.combatMastery?.acquiredTraits ? [...gen.combatMastery.acquiredTraits] : [],
      traits: gen?.traits ? [...gen.traits] : [],
    },
  ];
}

function buildStrategistState(state: GameState, entries: PreviewArmyEntry[]): StrategistState {
  let bestGen: General | undefined;
  let bestInt = -1;
  for (const e of entries) {
    const u = state.units[e.unitId];
    if (!u) continue;
    const stratId = u.armyCorps?.strategistId;
    if (stratId && state.generals[stratId]) {
      const eff = getEffectiveGeneralStats(state, state.generals[stratId]);
      if (eff.intellect > bestInt) {
        bestInt = eff.intellect;
        bestGen = state.generals[stratId];
      }
    }
  }
  if (!bestGen) {
    return {
      generalId: null,
      name: null,
      intellect: 50,
      cp: 2,
      maxCp: 2,
      cpRegen: 1,
      counterChance: 0,
    };
  }
  const maxCp = 4 + Math.floor(bestInt / 20);
  return {
    generalId: bestGen.id,
    name: bestGen.name,
    intellect: bestInt,
    cp: maxCp,
    maxCp,
    cpRegen: bestInt >= 85 ? 3 : 2,
    counterChance: clamp(20 + Math.floor((bestInt - 50) * 0.7), 20, 55),
  };
}

export function createGrandBattle(
  state: GameState,
  preview: EngagementPreview,
  seed: number
): GrandBattleState {
  const city = preview.targetCityId ? state.cities[preview.targetCityId] : undefined;
  const cityScale = city?.scale ?? 1;
  const cityDefense = city?.defense ?? 40;
  const sabotageOpenedGate = Boolean(preview.siegeSummary?.sabotageOpenedGate);

  const defBonuses = getFactionCultureBonuses(state, preview.defenderFactionId);
  const atkBonuses = getFactionCultureBonuses(state, preview.attackerFactionId);
  const cells = generateGrandCells(
    preview.mode,
    cityScale,
    cityDefense,
    preview.defenderFactionId,
    sabotageOpenedGate,
    seed,
    defBonuses.siegeWallHpMult
  );

  const units: Record<string, GrandUnit> = {};
  const reinforcements: GrandReinforcement[] = [];

  const placeSide = (entries: PreviewArmyEntry[], side: 'attacker' | 'defender') => {
    let activeCount = 0;
    for (const e of entries) {
      const wu = state.units[e.unitId];
      if (!wu) continue;
      const expanded = expandWorldUnitToGrand(state, wu, e.isPrimary);
      for (const rawUnit of expanded) {
        const ambushHit =
          preview.ambushFactionId &&
          preview.ambushFactionId !== rawUnit.factionId
            ? 10
            : 0;
        const prestigeMorale = (fid: string): number => {
          const p = state.factions[fid]?.prestige ?? 50;
          return p >= 80 ? 5 : p <= 20 ? -5 : 0;
        };
        const moraleBonus =
          (rawUnit.factionId === preview.attackerFactionId
            ? atkBonuses.startMoraleBonus
            : defBonuses.startMoraleBonus) + prestigeMorale(rawUnit.factionId);
        const unitWithAmbush = {
          ...rawUnit,
          morale: Math.min(rawUnit.maxMorale, Math.max(10, rawUnit.morale + moraleBonus - ambushHit)),
        };
        if (e.arriveRound <= 1 && activeCount < GRAND_MAX_ACTIVE_PER_SIDE) {
          let preferred = getEdgeCandidates(e.entryDir);
          if (side === 'defender' && preview.mode === 'siege') {
            // 攻城守軍優先部署於城內校場與本丸附近
            preferred = [
              { col: 10, row: 7 },
              { col: 9, row: 7 },
              { col: 11, row: 7 },
              { col: 10, row: 6 },
              { col: 10, row: 8 },
              { col: 9, row: 6 },
              { col: 11, row: 6 },
              { col: 9, row: 8 },
              { col: 11, row: 8 },
              { col: 8, row: 6 },
              { col: 12, row: 6 },
              { col: 8, row: 8 },
              { col: 12, row: 8 },
            ];
          } else if (side === 'defender' && preview.mode === 'naval_landing') {
            preferred = getEdgeCandidates('E').map((p) => ({ col: clamp(p.col - 6, 11, 18), row: p.row }));
          }
          const pos = findOpenSpawn({ cells, units, mode: preview.mode }, preferred, unitWithAmbush.category);
          if (pos) {
            units[unitWithAmbush.id] = {
              ...unitWithAmbush,
              col: pos.col,
              row: pos.row,
              facing: side === 'attacker' ? 0 : 3,
            };
            activeCount++;
            continue;
          }
        }
        reinforcements.push({
          unit: {
            ...unitWithAmbush,
            facing: side === 'attacker' ? 0 : 3,
          },
          arriveRound: Math.max(1, e.arriveRound),
          entryDir: e.entryDir,
          sourceUnitName: e.name,
        });
      }
    }
  };

  placeSide(preview.attackerUnits, 'attacker');
  placeSide(preview.defenderUnits, 'defender');

  const countSideInitial = (factionId: string) =>
    Object.values(units)
      .filter((u) => u.factionId === factionId)
      .reduce((s, u) => s + u.soldiers, 0) +
    reinforcements
      .filter((r) => r.unit.factionId === factionId)
      .reduce((s, r) => s + r.unit.soldiers, 0);

  const activeFactionId =
    preview.ambushFactionId === preview.defenderFactionId
      ? preview.defenderFactionId
      : preview.attackerFactionId;

  const log: string[] = [
    `開戰！【${GRAND_MODE_LABELS[preview.mode]}】${preview.attackerFactionName} 對決 ${preview.defenderFactionName}（風向：${COMPASS_LABELS[preview.windDir]}風）。`,
  ];
  if (sabotageOpenedGate) log.push('內應開門生效！西側外城門於第 1 回合敞開。');
  if (preview.ambushFactionId) log.push('伏擊觸發！遭伏方全軍初期士氣 -10。');

  // Phase W4：延續上一階段對峙戰場殘跡（城牆殘血／破門／焦土／燒毀糧倉）
  let matchedLock: LockedEngagement | undefined;
  let granaryBurned = false;
  for (const eng of Object.values(state.lockedEngagements ?? {})) {
    const cityMatch = preview.targetCityId && eng.targetCityId === preview.targetCityId;
    const coordMatch = eng.centerCol === preview.centerCol && eng.centerRow === preview.centerRow;
    if (cityMatch || coordMatch) {
      matchedLock = eng;
      break;
    }
  }
  if (matchedLock) {
    granaryBurned = matchedLock.granaryBurned;
    for (const [k, scar] of Object.entries(matchedLock.damagedCells)) {
      const [c, r] = k.split(',').map(Number);
      const cell = cells[r]?.[c];
      if (!cell) continue;
      cells[r][c] = {
        ...cell,
        structureHp: Math.min(cell.structureHp, scar.structureHp),
        breached: Boolean(cell.breached || scar.breached),
        fireTurns: scar.scorched ? 1 : cell.fireTurns,
      };
    }
    log.push(`延續上一階段對峙戰場殘跡（第 ${matchedLock.stage + 1} 階段，城防破損／焦土保留）！`);
  }

  // Phase W4：偵測雙方宿敵配對並套用開場士氣加成
  const fatedPairs: FatedPair[] = [];
  const allUnits = Object.values(units);
  for (const atkU of allUnits.filter((u) => u.factionId === preview.attackerFactionId)) {
    if (!atkU.generalId) continue;
    const genA = state.generals[atkU.generalId];
    if (!genA?.nemeses?.length) continue;
    for (const defU of allUnits.filter((u) => u.factionId === preview.defenderFactionId)) {
      if (!defU.generalId) continue;
      const genB = state.generals[defU.generalId];
      if (!genB) continue;
      const recA = genA.nemeses.find((n) => n.targetGeneralId === genB.id && !n.reconciled);
      const recB = genB.nemeses?.find((n) => n.targetGeneralId === genA.id && !n.reconciled);
      const hit = recA ?? recB;
      if (!hit) continue;
      fatedPairs.push({
        attackerUnitId: atkU.id,
        defenderUnitId: defU.id,
        genAId: genA.id,
        genBId: genB.id,
        genAName: genA.name,
        genBName: genB.name,
        kind: hit.kind,
        label: NEMESIS_KIND_LABELS[hit.kind],
      });
      const bonus = hit.kind === 'blood_feud' || hit.kind === 'consort_theft' || hit.kind === 'cross_gen' ? 10 : 8;
      units[atkU.id] = { ...units[atkU.id], morale: clamp(units[atkU.id].morale + bonus, 0, units[atkU.id].maxMorale) };
      units[defU.id] = { ...units[defU.id], morale: clamp(units[defU.id].morale + bonus, 0, units[defU.id].maxMorale) };
      log.push(`宿命對決！【${NEMESIS_KIND_LABELS[hit.kind]}】${genA.name} ⇄ ${genB.name}（士氣 +${bonus}）。`);
    }
  }

  return {
    seed: seed >>> 0,
    rngState: seed >>> 0,
    mode: preview.mode,
    targetCityId: preview.targetCityId,
    cityScale,
    cityName: preview.cityName,
    centerCol: preview.centerCol,
    centerRow: preview.centerRow,
    attackerFactionId: preview.attackerFactionId,
    defenderFactionId: preview.defenderFactionId,
    activeFactionId,
    round: 1,
    maxRounds: GRAND_MAX_ROUNDS,
    windDir: preview.windDir,
    windShiftRound: 6,
    cells,
    units,
    reinforcements,
    strategist: {
      [preview.attackerFactionId]: buildStrategistState(state, preview.attackerUnits),
      [preview.defenderFactionId]: buildStrategistState(state, preview.defenderUnits),
    },
    tacticDamageMult: {
      [preview.attackerFactionId]: atkBonuses.tacticDamageMult,
      [preview.defenderFactionId]: defBonuses.tacticDamageMult,
    },
    factionAttackModifier: {
      [preview.attackerFactionId]: getActiveFactionModifierValue(state, preview.attackerFactionId, 'attack'),
      [preview.defenderFactionId]: getActiveFactionModifierValue(state, preview.defenderFactionId, 'attack'),
    },
    factionDefenseModifier: {
      [preview.attackerFactionId]: getActiveFactionModifierValue(state, preview.attackerFactionId, 'defense'),
      [preview.defenderFactionId]: getActiveFactionModifierValue(state, preview.defenderFactionId, 'defense'),
    },
    granaryBurned,
    sabotageOpenedGate,
    phase: 'ongoing',
    winnerFactionId: null,
    endReason: null,
    stats: {
      attackerInitial: countSideInitial(preview.attackerFactionId),
      defenderInitial: countSideInitial(preview.defenderFactionId),
      attackerKIA: 0,
      defenderKIA: 0,
      attackerWounded: 0,
      defenderWounded: 0,
    },
    log,
    lockedEngagementId: matchedLock?.id ?? null,
    fatedPairs,
    contributions: {},
    capturedGenerals: [],
  };
}

/* ------------------------------------------------------------------ */
/* 雙軌士氣與物理傷害核心（BASE_DAMAGE = 800）                          */
/* ------------------------------------------------------------------ */

function isSynergyAdjacent(battle: GrandBattleState, unit: GrandUnit): boolean {
  if (unit.synergyBuff) return true;
  if (unit.synergies.length === 0) return false;
  return Object.values(battle.units).some(
    (ally) =>
      ally.id !== unit.id &&
      ally.factionId === unit.factionId &&
      ally.soldiers > 0 &&
      !ally.routed &&
      !ally.escaped &&
      ally.sourceUnitId === unit.sourceUnitId &&
      hexDistance(ally, unit) === 1
  );
}

export function calculateGrandDamage(
  battle: GrandBattleState,
  attackerId: string,
  defenderId: string,
  opts?: { kind?: GrandAttackKind; deterministicMid?: boolean }
): { result: GrandDamageResult; nextRngState: number } | null {
  const atk = battle.units[attackerId];
  const def = battle.units[defenderId];
  if (!atk || !def || atk.soldiers <= 0 || def.soldiers <= 0) return null;

  const kind: GrandAttackKind =
    opts?.kind ?? (atk.category === 'archer' || atk.category === 'siege' ? 'ranged' : 'melee');
  const atkSpec = UNIT_COSTS[atk.unitType];
  const defSpec = UNIT_COSTS[def.unitType];
  const baseAtk = atkSpec?.attack ?? 30;
  const baseDef = defSpec?.defense ?? 25;

  const atkCell = getCell(battle, atk.col, atk.row);
  const defCell = getCell(battle, def.col, def.row);
  const atkElev = atkCell?.elevation ?? 0;
  const defElev = defCell?.elevation ?? 0;

  const atkPower =
    baseAtk *
    (1 + (atk.leadership * 0.6 + atk.combat * 0.4) / 100) *
    getAptitudeMultiplier(atk.aptitude) *
    getMoraleMultiplier(atk.morale);

  const defPower =
    baseDef *
    (1 + (def.leadership * 0.8 + def.intellect * 0.2) / 100) *
    getAptitudeMultiplier(def.aptitude) *
    getMoraleMultiplier(def.morale) *
    terrainDefenseBonus(defCell?.terrain ?? 'plains');

  const frontage = Math.sqrt(Math.max(100, atk.soldiers) / 1000);
  const ratio = atkPower / Math.max(1, atkPower + defPower * 1.2);
  const counterMult = getCounterMultiplier(atk.category, def.category);
  const facing = getFacingMultiplier(atk, def);
  const elevDiff = atkElev - defElev;
  const elevMult = elevDiff > 0 ? 1 + elevDiff * 0.1 : elevDiff < 0 ? 0.85 : 1.0;

  let synergyMult = isSynergyAdjacent(battle, atk) ? 1.15 : 1.0;
  if (atk.synergyBuff) synergyMult *= 1.15;
  if (kind === 'charge' && atk.movedHexes >= 3) synergyMult *= 1.18;
  if (kind === 'ram' || kind === 'boarding') synergyMult *= 1.2;
  if (kind === 'ranged') synergyMult *= 0.92;
  if (kind === 'ambush') synergyMult *= 1.3;

  // Phase W4：後天實戰特性加成
  const atkTraits = atk.acquiredTraits ?? [];
  const defTraits = def.acquiredTraits ?? [];
  if (kind === 'charge' && atkTraits.includes('thunder_charge')) synergyMult *= 1.2;
  else if (kind === 'charge' && atkTraits.includes('rush_cav')) synergyMult *= 1.1;
  if (kind === 'melee' && atkTraits.includes('peerless')) synergyMult *= 1.16;
  else if (kind === 'melee' && atkTraits.includes('valiant')) synergyMult *= 1.08;
  if (isNavalMode(battle.mode) && atkTraits.includes('admiral')) synergyMult *= 1.22;
  else if (isNavalMode(battle.mode) && atkTraits.includes('wave_rider')) synergyMult *= 1.12;
  if (defTraits.includes('immovable')) synergyMult *= 0.82;
  else if (defTraits.includes('fortify')) synergyMult *= 0.9;

  // Phase W4：宿敵仇恨加成
  const fated = battle.fatedPairs?.find(
    (p) =>
      (p.attackerUnitId === attackerId && p.defenderUnitId === defenderId) ||
      (p.attackerUnitId === defenderId && p.defenderUnitId === attackerId)
  );
  if (fated) {
    const isBlood =
      fated.kind === 'blood_feud' || fated.kind === 'consort_theft' || fated.kind === 'cross_gen';
    synergyMult *= isBlood ? 1.12 : 1.1;
  }

  let nextRngState = battle.rngState;
  let randFactor = 1.0;
  if (!opts?.deterministicMid) {
    const r = mulberry32Next(nextRngState);
    nextRngState = r.nextState;
    randFactor = 0.95 + r.value * 0.1;
  }

  const rawDamage =
    GRAND_BASE_DAMAGE *
    frontage *
    ratio *
    counterMult *
    facing.mult *
    elevMult *
    synergyMult *
    // H1：勢力計時攻防修正（與戰術戰鬥同口徑：攻擊 1+修正、防禦 1-修正）。
    // 「興文振武」全軍攻防 +6% 與歷史事件攻防修正皆由此進大會戰。
    (1 + (battle.factionAttackModifier?.[atk.factionId] ?? 0)) *
    (1 - (battle.factionDefenseModifier?.[def.factionId] ?? 0)) *
    randFactor;
  const damage = Math.min(def.soldiers, Math.max(10, Math.round(rawDamage)));

  // 死傷比：陸戰 60/40、火攻/追擊(潰散)/伏擊 90/10、水戰撞沉 85/15
  let kiaRatio = 0.6;
  if (kind === 'fire' || kind === 'ambush' || def.routed) {
    kiaRatio = 0.9;
  } else if (kind === 'ram' || battle.mode === 'naval_sea') {
    kiaRatio = 0.85;
  }
  const kia = Math.round(damage * kiaRatio);
  const wounded = Math.max(0, damage - kia);

  let shock = facing.shock;
  if (kind === 'charge' && atk.movedHexes >= 3) shock += 8;
  if (kind === 'fire') shock += 15;
  if (kind === 'ambush') shock += 22;
  if (kind === 'ram') shock += 10;

  const resist = Math.min(4, Math.floor(def.leadership / 25));
  const moraleHit = Math.max(
    1,
    Math.round((damage / Math.max(1, def.soldiers)) * 65 + shock - resist)
  );

  return {
    nextRngState,
    result: {
      damage,
      kia,
      wounded,
      moraleHit,
      counterMult,
      facingMult: facing.mult,
      facingLabel: facing.label,
      elevMult,
      synergyMult,
      frontage,
      atkPower,
      defPower,
    },
  };
}

function recordLoss(
  stats: GrandBattleStats,
  attackerFactionId: string,
  victimFactionId: string,
  kia: number,
  wounded: number
): GrandBattleStats {
  if (victimFactionId === attackerFactionId) {
    return {
      ...stats,
      attackerKIA: stats.attackerKIA + kia,
      attackerWounded: stats.attackerWounded + wounded,
    };
  }
  return {
    ...stats,
    defenderKIA: stats.defenderKIA + kia,
    defenderWounded: stats.defenderWounded + wounded,
  };
}

function applyMoraleAndChainRout(
  battle: GrandBattleState,
  victimId: string,
  moraleDrop: number
): GrandBattleState {
  const units = { ...battle.units };
  const victim = units[victimId];
  if (!victim) return battle;

  const nextMorale = clamp(victim.morale - moraleDrop, 0, victim.maxMorale);
  const newlyRouted = !victim.routed && nextMorale <= 0;
  units[victimId] = {
    ...victim,
    morale: nextMorale,
    routed: victim.routed || nextMorale <= 0,
  };

  let log = battle.log;
  if (newlyRouted && victim.soldiers > 0) {
    log = [`「${victim.generalName}」軍勢潰散！周圍友軍士氣大挫。`, ...log].slice(0, 80);
    // 連鎖崩潰：2 格內同陣營友軍 -20 士氣，每回合每部隊至多 1 次
    for (const ally of Object.values(units)) {
      if (
        ally.id !== victimId &&
        ally.factionId === victim.factionId &&
        ally.soldiers > 0 &&
        !ally.escaped &&
        !ally.chainRoutedThisRound &&
        hexDistance(ally, victim) <= 2
      ) {
        const m = clamp(ally.morale - 20, 0, ally.maxMorale);
        units[ally.id] = {
          ...ally,
          morale: m,
          routed: ally.routed || m <= 0,
          chainRoutedThisRound: true,
        };
      }
    }
  }
  return { ...battle, units, log };
}

function checkGrandVictory(battle: GrandBattleState): GrandBattleState {
  if (battle.phase !== 'ongoing') return battle;

  const sideAlive = (factionId: string) =>
    Object.values(battle.units).some(
      (u) => u.factionId === factionId && u.soldiers > 0 && !u.escaped && !u.routed
    );

  const atkAlive = sideAlive(battle.attackerFactionId);
  const defAlive = sideAlive(battle.defenderFactionId);

  if (!atkAlive && !defAlive) {
    return {
      ...battle,
      phase: 'stalemate',
      winnerFactionId: null,
      endReason: '雙方兩敗俱傷，皆失再戰之力',
      log: pushLog(battle, '雙方兩敗俱傷，戰場陷入僵局！'),
    };
  }
  if (!defAlive) {
    return {
      ...battle,
      phase: 'victory',
      winnerFactionId: battle.attackerFactionId,
      endReason: '敵軍全線潰散／殲滅',
      log: pushLog(battle, '攻方大獲全勝！守軍已無再戰之力。'),
    };
  }
  if (!atkAlive) {
    return {
      ...battle,
      phase: 'victory',
      winnerFactionId: battle.defenderFactionId,
      endReason: '攻勢瓦解，守方成功保衛戰線',
      log: pushLog(battle, '守方大獲全勝！攻軍已潰退。'),
    };
  }
  return battle;
}

/* ------------------------------------------------------------------ */
/* 移動、攀城、燒糧倉、攻擊、破牆                                      */
/* ------------------------------------------------------------------ */

function moveCost(
  battle: GrandBattleState,
  unit: GrandUnit,
  from: { col: number; row: number },
  to: GrandCell
): number {
  if (to.terrain === 'reef') return Infinity;
  if (isStructureTerrain(to.terrain) && !to.breached && to.terrain !== 'granary') {
    if (to.terrain === 'wall' && unit.category === 'infantry' && to.ownerFactionId !== unit.factionId) {
      return 2; // 步兵雲梯攀城
    }
    if (to.terrain === 'wall' && to.ownerFactionId === unit.factionId) {
      return 1; // 守軍可自由登牆
    }
    return Infinity;
  }

  if (battle.mode === 'naval_sea' || unit.category === 'naval') {
    if (to.terrain !== 'ocean' && to.terrain !== 'shoal' && to.terrain !== 'river') {
      return Infinity;
    }
    let cost = to.terrain === 'shoal' ? 2 : 1;
    // 風向修正
    const wind = COMPASS_VECTORS[battle.windDir];
    const dot = (to.col - from.col) * wind.dx + (to.row - from.row) * wind.dy;
    if (dot > 0) cost = Math.max(0.5, cost - 0.5);
    else if (dot < 0) cost += 0.5;
    return cost;
  }

  if (to.terrain === 'ocean' || to.terrain === 'moat' || to.terrain === 'river') {
    return Infinity;
  }
  if (to.terrain === 'hill' || to.terrain === 'forest' || to.terrain === 'marsh' || to.terrain === 'beach') {
    return unit.category === 'cavalry' ? 1.5 : 1.25;
  }
  if (to.terrain === 'highland') return 1.5;
  return 1;
}

export function getGrandEffectiveAp(unit: GrandUnit): number {
  if (unit.routed || unit.confusedTurns > 0) return 0;
  const penalty = getMoraleTier(unit.morale) === 'critical' ? 1 : 0;
  return Math.max(0, unit.ap - penalty);
}

export function getGrandReachableHexes(
  battle: GrandBattleState,
  unitId: string
): Map<string, number> {
  const unit = battle.units[unitId];
  const result = new Map<string, number>();
  if (!unit || unit.soldiers <= 0 || unit.routed || unit.escaped || unit.confusedTurns > 0) {
    return result;
  }
  const budget = getGrandEffectiveAp(unit);
  if (budget <= 0) return result;

  const occupied = new Set(
    Object.values(battle.units)
      .filter((u) => u.id !== unitId && u.soldiers > 0 && !u.escaped)
      .map((u) => hexKey(u.col, u.row))
  );

  const dist = new Map<string, number>();
  const startKey = hexKey(unit.col, unit.row);
  dist.set(startKey, 0);
  const queue: Array<{ col: number; row: number; cost: number }> = [
    { col: unit.col, row: unit.row, cost: 0 },
  ];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift()!;
    for (const n of getNeighbors(cur.col, cur.row, GRAND_COLS, GRAND_ROWS)) {
      const k = hexKey(n.col, n.row);
      if (occupied.has(k)) continue;
      const cell = getCell(battle, n.col, n.row);
      if (!cell) continue;
      const step = moveCost(battle, unit, cur, cell);
      if (!Number.isFinite(step)) continue;
      const nc = cur.cost + step;
      if (nc > budget + 1e-6) continue;
      if (!dist.has(k) || nc < dist.get(k)!) {
        dist.set(k, nc);
        result.set(k, nc);
        queue.push({ col: n.col, row: n.row, cost: nc });
      }
    }
  }
  return result;
}

export function moveGrandUnit(
  battle: GrandBattleState,
  unitId: string,
  col: number,
  row: number
): { ok: boolean; battle: GrandBattleState; error?: string } {
  const unit = battle.units[unitId];
  if (!unit || battle.phase !== 'ongoing') {
    return { ok: false, battle, error: '無法移動此部隊。' };
  }
  if (unit.factionId !== battle.activeFactionId) {
    return { ok: false, battle, error: '目前非該勢力行動回合。' };
  }
  const reachable = getGrandReachableHexes(battle, unitId);
  const cost = reachable.get(hexKey(col, row));
  if (cost === undefined) {
    return { ok: false, battle, error: '目標格超出移動範圍或無法通行。' };
  }
  const dest = getCell(battle, col, row)!;
  const distMoved = hexDistance({ col: unit.col, row: unit.row }, { col, row });
  let soldiers = unit.soldiers;
  let wounded = unit.wounded;
  let stats = battle.stats;
  let log = battle.log;
  let onWall = dest.terrain === 'wall' || dest.terrain === 'tower';

  // 步兵雲梯攀上敵方未破城牆：折損 10%
  if (
    dest.terrain === 'wall' &&
    !dest.breached &&
    dest.ownerFactionId !== unit.factionId &&
    !unit.onWall
  ) {
    const loss = Math.max(10, Math.round(soldiers * 0.1));
    const kia = Math.round(loss * 0.6);
    const wnd = loss - kia;
    soldiers = Math.max(1, soldiers - loss);
    wounded += wnd;
    stats = recordLoss(stats, battle.attackerFactionId, unit.factionId, kia, wnd);
    log = [`「${unit.generalName}」率步兵架雲梯攀牆，損兵 ${loss}。`, ...log].slice(0, 80);
  }

  let nextBattle: GrandBattleState = {
    ...battle,
    stats,
    units: {
      ...battle.units,
      [unitId]: {
        ...unit,
        col,
        row,
        facing: computeFacingToward(unit, { col, row }),
        ap: Math.max(0, Math.round((unit.ap - cost) * 100) / 100),
        movedHexes: unit.movedHexes + distMoved,
        soldiers,
        wounded,
        onWall,
      },
    },
    log,
  };

  // 攻方焚毀敵方糧倉
  if (
    dest.terrain === 'granary' &&
    !battle.granaryBurned &&
    unit.factionId === battle.attackerFactionId
  ) {
    nextBattle = checkGrandVictory(triggerGranaryBurn(nextBattle, col, row));
  }

  // 攻方奪取本丸（Keep）即勝利
  if (
    nextBattle.phase === 'ongoing' &&
    dest.terrain === 'keep' &&
    unit.factionId === battle.attackerFactionId
  ) {
    nextBattle = {
      ...nextBattle,
      phase: 'victory',
      winnerFactionId: battle.attackerFactionId,
      endReason: '攻方奪取城池本丸！',
      log: pushLog(nextBattle, `「${unit.generalName}」攻入本丸！${nextBattle.cityName ?? '城池'}陷落！`),
    };
  }

  return { ok: true, battle: nextBattle };
}

function triggerGranaryBurn(battle: GrandBattleState, col: number, row: number): GrandBattleState {
  const cells = battle.cells.map((r) => r.slice());
  cells[row][col] = {
    ...cells[row][col],
    structureHp: 0,
    breached: true,
    fireTurns: 3,
  };
  let next: GrandBattleState = {
    ...battle,
    cells,
    granaryBurned: true,
    log: pushLog(battle, '敵城糧倉起火焚毀！守軍士氣全體重挫 -20！'),
  };
  for (const u of Object.values(next.units)) {
    if (u.factionId === battle.defenderFactionId && u.soldiers > 0 && !u.escaped) {
      next = applyMoraleAndChainRout(next, u.id, 20);
    }
  }
  return next;
}

export function getGrandAttackableTargets(
  battle: GrandBattleState,
  unitId: string
): { unitIds: string[]; structureCoords: Array<{ col: number; row: number }> } {
  const unit = battle.units[unitId];
  if (!unit || unit.acted || unit.soldiers <= 0 || unit.routed || unit.confusedTurns > 0) {
    return { unitIds: [], structureCoords: [] };
  }
  const range = getUnitBaseRange(unit.category);
  const unitIds = Object.values(battle.units)
    .filter(
      (u) =>
        u.factionId !== unit.factionId &&
        u.soldiers > 0 &&
        !u.escaped &&
        hexDistance(unit, u) <= range
    )
    .map((u) => u.id);

  const structureCoords: Array<{ col: number; row: number }> = [];
  if (unit.factionId === battle.attackerFactionId) {
    for (let r = 0; r < GRAND_ROWS; r++) {
      for (let c = 0; c < GRAND_COLS; c++) {
        const cell = battle.cells[r][c];
        if (!isStructureTerrain(cell.terrain) || cell.breached || cell.structureHp <= 0) continue;
        if (hexDistance(unit, { col: c, row: r }) <= range) {
          structureCoords.push({ col: c, row: r });
        }
      }
    }
  }
  return { unitIds, structureCoords };
}

function toAptKey(cat: GrandUnitCategory): keyof UnitAptitudes {
  switch (cat) {
    case 'archer':
      return 'archery';
    case 'siege':
      return 'siege';
    case 'naval':
      return 'naval';
    case 'cavalry':
    case 'elephant':
      return 'cavalry';
    case 'infantry':
    default:
      return 'infantry';
  }
}

function recordContribution(
  battle: GrandBattleState,
  unit: GrandUnit,
  patch: Partial<GeneralBattleContribution>
): Record<string, GeneralBattleContribution> {
  const prevMap = { ...(battle.contributions ?? {}) };
  if (!unit.generalId) return prevMap;
  const cur = prevMap[unit.generalId] ?? {
    category: toAptKey(unit.category),
    rawExp: 0,
    attackCount: 0,
    chargeCount: 0,
    defenseCount: 0,
    siegeCount: 0,
    tacticCount: 0,
    navalCount: 0,
    decisiveWin: false,
    nemesisBonus: false,
  };
  prevMap[unit.generalId] = {
    ...cur,
    rawExp: cur.rawExp + (patch.rawExp ?? 0),
    attackCount: cur.attackCount + (patch.attackCount ?? 0),
    chargeCount: cur.chargeCount + (patch.chargeCount ?? 0),
    defenseCount: cur.defenseCount + (patch.defenseCount ?? 0),
    siegeCount: cur.siegeCount + (patch.siegeCount ?? 0),
    tacticCount: cur.tacticCount + (patch.tacticCount ?? 0),
    navalCount: cur.navalCount + (patch.navalCount ?? 0),
    decisiveWin: cur.decisiveWin || Boolean(patch.decisiveWin),
    nemesisBonus: cur.nemesisBonus || Boolean(patch.nemesisBonus),
  };
  return prevMap;
}

/** Phase W4：宿命單挑（相鄰宿敵主將一騎討）。 */
export function executeFatedDuel(
  battle: GrandBattleState,
  attackerId: string,
  defenderId: string
): {
  ok: boolean;
  battle: GrandBattleState;
  tied?: boolean;
  capturedGeneralId?: string | null;
  winnerName?: string;
  loserName?: string;
  error?: string;
} {
  const atk = battle.units[attackerId];
  const def = battle.units[defenderId];
  if (!atk || !def || battle.phase !== 'ongoing') {
    return { ok: false, battle, error: '無效的單挑目標。' };
  }
  if (atk.factionId !== battle.activeFactionId || atk.acted || atk.routed || atk.escaped || atk.soldiers <= 0) {
    return { ok: false, battle, error: '該部隊本回合無法發起單挑。' };
  }
  if (atk.factionId === def.factionId) {
    return { ok: false, battle, error: '不可與友軍單挑。' };
  }
  if (def.soldiers <= 0 || def.routed || def.escaped) {
    return { ok: false, battle, error: '目標無法應戰單挑。' };
  }
  if (!atk.isCommander || !def.isCommander) {
    return { ok: false, battle, error: '單挑需雙方皆為主將。' };
  }
  if (hexDistance(atk, def) > 1) {
    return { ok: false, battle, error: '須鄰接敵軍方可發起宿命單挑。' };
  }
  if (atk.ap < 2) {
    return { ok: false, battle, error: '行動力不足（單挑需 2 AP）。' };
  }
  const getDuelTraitBonus = (u: GrandUnit): number => {
    let b = 0;
    const t = u.acquiredTraits ?? [];
    // M4：與戰術引擎 effectiveDuelCombat 對齊，各 +10（原 +6／+4／+6／+4）。
    if (t.includes('peerless')) b += 10;
    if (t.includes('valiant')) b += 10;
    if (u.maxSoldiers > 0 && u.soldiers / u.maxSoldiers < 0.35 && t.includes('immovable')) b += 10;
    if (u.unitType === 'kamakura_samurai') b += 10;
    return b;
  };
  const atkScore = atk.combat + atk.leadership * 0.5 + getDuelTraitBonus(atk);
  const defScore = def.combat + def.leadership * 0.5 + getDuelTraitBonus(def);
  const r = mulberry32Next(battle.rngState);
  const atkRoll = atkScore + r.value * 20;
  const defRoll = defScore + (1 - r.value) * 20;
  const nextAp = Math.max(0, Math.round((atk.ap - 2) * 100) / 100);

  if (Math.abs(atkRoll - defRoll) <= 0.5) {
    const tiedBattle: GrandBattleState = {
      ...battle,
      rngState: r.nextState,
      units: {
        ...battle.units,
        [attackerId]: { ...atk, ap: nextAp, acted: true },
      },
      log: pushLog(
        battle,
        `【宿命單挑】「${atk.generalName}」與「${def.generalName}」大戰數十合不分勝負，各自收兵。`
      ),
    };
    return { ok: true, tied: true, capturedGeneralId: null, battle: tiedBattle };
  }

  const atkWon = atkRoll > defRoll;
  const winner = atkWon ? atk : def;
  const loser = atkWon ? def : atk;
  const shockLoss = Math.max(20, Math.round(loser.soldiers * 0.3));
  const lethal = loser.soldiers - shockLoss <= 0;
  const captureChance = lethal ? 0.7 : 0.15;
  const capR = mulberry32Next(r.nextState);
  const captured = Boolean(loser.generalId) && capR.value < captureChance;
  const appliedLoss = captured ? Math.min(loser.soldiers - 1, shockLoss) : Math.min(loser.soldiers, shockLoss);
  const kia = Math.round(Math.max(0, appliedLoss) * 0.6);
  const wnd = Math.max(0, appliedLoss) - kia;

  const existingCaps = battle.capturedGenerals ?? [];
  const nextCapturedGenerals: GrandBattleCaptive[] =
    captured && !existingCaps.some((c) => c.generalId === loser.generalId)
      ? [
          ...existingCaps,
          {
            unitId: loser.id,
            generalId: loser.generalId!,
            generalName: loser.generalName,
            factionId: loser.factionId,
            source: 'duel',
          },
        ]
      : existingCaps;

  let next: GrandBattleState = {
    ...battle,
    rngState: capR.nextState,
    capturedGenerals: nextCapturedGenerals,
    stats: recordLoss(battle.stats, battle.attackerFactionId, loser.factionId, kia, wnd),
    units: {
      ...battle.units,
      [attackerId]: { ...atk, ap: nextAp, acted: true },
    },
    log: pushLog(
      battle,
      captured
        ? `【宿命單挑】「${winner.generalName}」生擒「${loser.generalName}」！勝方士氣 +25，敗方軍心大亂！`
        : `【宿命單挑】「${winner.generalName}」技壓「${loser.generalName}」！勝方士氣 +25，敗方折損 ${appliedLoss}、士氣 -25！`
    ),
  };
  next.units[winner.id] = {
    ...next.units[winner.id],
    morale: clamp(next.units[winner.id].morale + 25, 0, next.units[winner.id].maxMorale),
  };
  next.units[loser.id] = {
    ...next.units[loser.id],
    soldiers: captured
      ? Math.max(1, next.units[loser.id].soldiers - Math.max(0, appliedLoss))
      : Math.max(0, next.units[loser.id].soldiers - Math.max(0, appliedLoss)),
    wounded: next.units[loser.id].wounded + wnd,
    ...(captured ? { isCommander: false } : {}),
  };
  next = applyMoraleAndChainRout(next, loser.id, 25);
  next = {
    ...next,
    contributions: recordContribution(next, winner, { rawExp: 4, attackCount: 1, nemesisBonus: true }),
  };
  return {
    ok: true,
    tied: false,
    capturedGeneralId: captured ? loser.generalId : null,
    battle: checkGrandVictory(next),
    winnerName: winner.generalName,
    loserName: loser.generalName,
  };
}

export function attackGrandUnit(
  battle: GrandBattleState,
  attackerId: string,
  defenderId: string,
  kind?: GrandAttackKind
): { ok: boolean; battle: GrandBattleState; breakdown?: GrandDamageResult; error?: string } {
  const atk = battle.units[attackerId];
  const def = battle.units[defenderId];
  if (!atk || !def || battle.phase !== 'ongoing' || atk.soldiers <= 0 || atk.escaped || def.soldiers <= 0 || def.escaped) {
    return { ok: false, battle, error: '無效的攻擊目標。' };
  }
  if (atk.factionId === def.factionId) {
    return { ok: false, battle, error: '不可攻擊友軍。' };
  }
  if (atk.factionId !== battle.activeFactionId) {
    return { ok: false, battle, error: '目前非該勢力行動回合。' };
  }
  if (atk.acted || atk.routed || atk.confusedTurns > 0) {
    return { ok: false, battle, error: '該部隊本回合無法攻擊。' };
  }
  const range = getUnitBaseRange(atk.category);
  if (hexDistance(atk, def) > range) {
    return { ok: false, battle, error: '目標超出射程。' };
  }

  const effectiveKind: GrandAttackKind =
    kind ??
    (atk.category === 'cavalry' && atk.movedHexes >= 3
      ? 'charge'
      : atk.category === 'archer' || atk.category === 'siege'
        ? 'ranged'
        : 'melee');

  const calc = calculateGrandDamage(battle, attackerId, defenderId, { kind: effectiveKind });
  if (!calc) return { ok: false, battle, error: '無法計算傷害。' };

  const { result: dmg, nextRngState } = calc;
  const newDefSoldiers = Math.max(0, def.soldiers - dmg.damage);
  let next: GrandBattleState = {
    ...battle,
    rngState: nextRngState,
    stats: recordLoss(battle.stats, battle.attackerFactionId, def.factionId, dmg.kia, dmg.wounded),
    units: {
      ...battle.units,
      [attackerId]: {
        ...atk,
        acted: true,
        synergyBuff: false,
        facing: computeFacingToward(atk, def),
      },
      [defenderId]: {
        ...def,
        soldiers: newDefSoldiers,
        wounded: def.wounded + dmg.wounded,
      },
    },
    log: pushLog(
      battle,
      `「${atk.generalName}」(${dmg.facingLabel}) 攻擊「${def.generalName}」，造成 ${dmg.damage} 折損（陣亡 ${dmg.kia}、傷兵 ${dmg.wounded}、士氣 -${dmg.moraleHit}）。`
    ),
  };

  next = applyMoraleAndChainRout(next, defenderId, dmg.moraleHit);

  // 若近戰且守方仍存活且未潰散/混亂，則反擊
  const defAfter = next.units[defenderId];
  if (
    effectiveKind !== 'ranged' &&
    effectiveKind !== 'fire' &&
    defAfter.soldiers > 0 &&
    !defAfter.routed &&
    defAfter.confusedTurns <= 0 &&
    hexDistance(atk, defAfter) === 1
  ) {
    const counter = calculateGrandDamage(next, defenderId, attackerId, { kind: 'melee' });
    if (counter) {
      const cDmg = Math.max(10, Math.round(counter.result.damage * 0.6));
      const cKia = Math.round(cDmg * 0.6);
      const cWnd = cDmg - cKia;
      const curAtk = next.units[attackerId];
      next = {
        ...next,
        rngState: counter.nextRngState,
        stats: recordLoss(next.stats, next.attackerFactionId, curAtk.factionId, cKia, cWnd),
        units: {
          ...next.units,
          [attackerId]: {
            ...curAtk,
            soldiers: Math.max(0, curAtk.soldiers - cDmg),
            wounded: curAtk.wounded + cWnd,
          },
          [defenderId]: {
            ...defAfter,
            facing: computeFacingToward(defAfter, curAtk),
          },
        },
        log: pushLog(next, `「${defAfter.generalName}」反擊造成 ${cDmg} 折損。`),
      };
      next = applyMoraleAndChainRout(next, attackerId, Math.max(1, Math.round(counter.result.moraleHit * 0.5)));
    }
  }

  const fatedHit = Boolean(
    battle.fatedPairs?.some(
      (p) =>
        (p.attackerUnitId === attackerId && p.defenderUnitId === defenderId) ||
        (p.attackerUnitId === defenderId && p.defenderUnitId === attackerId)
    )
  );
  next = {
    ...next,
    contributions: recordContribution(next, atk, {
      rawExp: 2,
      attackCount: 1,
      chargeCount: effectiveKind === 'charge' ? 1 : 0,
      navalCount: isNavalMode(battle.mode) ? 1 : 0,
      nemesisBonus: fatedHit,
    }),
  };
  next = {
    ...next,
    contributions: recordContribution(next, def, {
      rawExp: 1,
      defenseCount: 1,
      navalCount: isNavalMode(battle.mode) ? 1 : 0,
      nemesisBonus: fatedHit,
    }),
  };

  return { ok: true, battle: checkGrandVictory(next), breakdown: dmg };
}

export function attackGrandStructure(
  battle: GrandBattleState,
  attackerId: string,
  col: number,
  row: number
): { ok: boolean; battle: GrandBattleState; error?: string } {
  if (battle.phase !== 'ongoing') {
    return { ok: false, battle, error: '戰鬥已結束。' };
  }
  const atk = battle.units[attackerId];
  const cell = getCell(battle, col, row);
  if (!atk || atk.soldiers <= 0 || atk.escaped || !cell || !isStructureTerrain(cell.terrain) || cell.breached || cell.structureHp <= 0) {
    return { ok: false, battle, error: '無效的城防目標。' };
  }
  if (atk.factionId !== battle.activeFactionId || atk.acted || atk.routed || atk.confusedTurns > 0) {
    return { ok: false, battle, error: '目前無法攻打城防。' };
  }
  if (hexDistance(atk, { col, row }) > getUnitBaseRange(atk.category)) {
    return { ok: false, battle, error: '城防目標超出射程。' };
  }

  const rawAttack = Math.min(110, UNIT_COSTS[atk.unitType]?.attack ?? 30);
  const base = rawAttack * 4.0 * Math.sqrt(Math.max(100, atk.soldiers) / 1000);
  const mult =
    atk.category === 'siege'
      ? 1.6
      : cell.terrain === 'gate' && (atk.category === 'infantry' || atk.category === 'elephant')
        ? 1.25
        : 0.9;
  const traitBonus = atk.acquiredTraits?.includes('wall_breaker')
    ? 1.35
    : atk.acquiredTraits?.includes('siege_craft')
      ? 1.2
      : 1.0;
  // H1：攻城亦吃勢力計時攻擊修正（「興文振武」全軍攻防 +6% 含攻城）。
  const attackModifier = battle.factionAttackModifier?.[atk.factionId] ?? 0;
  const dmg = Math.max(50, Math.round(base * mult * traitBonus * (1 + attackModifier)));
  const nextHp = Math.max(0, cell.structureHp - dmg);
  const breached = nextHp <= 0;

  const cells = battle.cells.map((r) => r.slice());
  cells[row][col] = { ...cell, structureHp: nextHp, breached };

  let next: GrandBattleState = {
    ...battle,
    cells,
    contributions: recordContribution(battle, atk, { rawExp: 2, siegeCount: 1 }),
    units: {
      ...battle.units,
      [attackerId]: {
        ...atk,
        acted: true,
        facing: computeFacingToward(atk, { col, row }),
      },
    },
    log: pushLog(
      battle,
      `「${atk.generalName}」轟擊${cell.terrain === 'gate' ? '城門' : cell.terrain === 'tower' ? '箭塔' : cell.terrain === 'granary' ? '糧倉' : '城牆'}造成 ${dmg} 破壞${breached ? '（已攻破！）' : `（剩餘 ${nextHp}）`}。`
    ),
  };

  if (breached && cell.terrain === 'granary' && !battle.granaryBurned) {
    next = checkGrandVictory(triggerGranaryBurn(next, col, row));
  }
  return { ok: true, battle: next };
}

/* ------------------------------------------------------------------ */
/* 軍師 CP 奇謀與被動「看破」                                          */
/* ------------------------------------------------------------------ */

export function executeGrandTactic(
  battle: GrandBattleState,
  factionId: string,
  tacticId: GrandTacticId,
  target: { unitId?: string; col?: number; row?: number; windDir?: CompassDir }
): { ok: boolean; battle: GrandBattleState; countered?: boolean; error?: string } {
  const def = GRAND_TACTICS[tacticId];
  const strat = battle.strategist[factionId];
  if (!def || !strat || battle.phase !== 'ongoing') {
    return { ok: false, battle, error: '無法施展此奇謀。' };
  }
  if (factionId !== battle.activeFactionId) {
    return { ok: false, battle, error: '目前非該勢力回合。' };
  }
  if (def.navalOnly && !isNavalMode(battle.mode)) {
    return { ok: false, battle, error: '此奇謀僅限水戰／渡河／登陸戰使用。' };
  }
  if (strat.intellect < def.minInt) {
    return { ok: false, battle, error: `需軍師智謀 ≥ ${def.minInt} 方可施展「${def.name}」。` };
  }
  if (strat.cp < def.cost) {
    return { ok: false, battle, error: `軍令點不足（需要 ${def.cost} CP，目前 ${strat.cp}）。` };
  }

  // L16：先驗證目標合法性，通過後才扣 CP 與擲看破檢定
  const targetUnit = target.unitId ? battle.units[target.unitId] : undefined;
  const isAliveUnit = (u: GrandUnit | undefined): u is GrandUnit =>
    Boolean(u && u.soldiers > 0 && !u.escaped);
  if (
    tacticId === 'rally' ||
    tacticId === 'forced_march' ||
    tacticId === 'coordinated_strike' ||
    tacticId === 'boarding_assault'
  ) {
    if (!isAliveUnit(targetUnit) || targetUnit.factionId !== factionId) {
      return { ok: false, battle, error: tacticId === 'boarding_assault' ? '請選擇存活的我方艦隊。' : '請選擇存活的我方部隊。' };
    }
  } else if (tacticId === 'confuse' || tacticId === 'ambush_lure') {
    if (!isAliveUnit(targetUnit) || targetUnit.factionId === factionId) {
      return { ok: false, battle, error: '請選擇存活的敵方部隊。' };
    }
  } else if (tacticId === 'fire_attack') {
    if (target.col === undefined || target.row === undefined || !inBounds(target.col, target.row)) {
      return { ok: false, battle, error: '請選擇有效的目標地格。' };
    }
  }

  const enemyFactionId =
    factionId === battle.attackerFactionId ? battle.defenderFactionId : battle.attackerFactionId;
  const enemyStrat = battle.strategist[enemyFactionId];

  let nextRngState = battle.rngState;
  const strategist = {
    ...battle.strategist,
    [factionId]: { ...strat, cp: strat.cp - def.cost },
  };

  // 被動「看破」反制檢定
  if (def.offensive && enemyStrat && enemyStrat.counterChance > 0) {
    const r = mulberry32Next(nextRngState);
    nextRngState = r.nextState;
    if (r.value * 100 < enemyStrat.counterChance) {
      return {
        ok: true,
        countered: true,
        battle: {
          ...battle,
          rngState: nextRngState,
          strategist,
          log: pushLog(
            battle,
            `「${def.name}」遭敵軍軍師「${enemyStrat.name}」看破識破！（看破率 ${enemyStrat.counterChance}%）`
          ),
        },
      };
    }
  }

  let next: GrandBattleState = { ...battle, rngState: nextRngState, strategist };

  switch (tacticId) {
    case 'rally': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId !== factionId) return { ok: false, battle, error: '請選擇我方部隊。' };
      next = {
        ...next,
        units: {
          ...next.units,
          [u.id]: {
            ...u,
            morale: clamp(u.morale + 25, 0, u.maxMorale),
            routed: false,
            confusedTurns: 0,
          },
        },
        log: pushLog(next, `軍師施展【鼓舞重整】！「${u.generalName}」士氣 +25 並重整陣線。`),
      };
      break;
    }
    case 'forced_march': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId !== factionId) return { ok: false, battle, error: '請選擇我方部隊。' };
      next = {
        ...next,
        units: { ...next.units, [u.id]: { ...u, ap: Math.min(u.maxAp, u.ap + 2) } },
        log: pushLog(next, `軍師施展【急行軍】！「${u.generalName}」行動力 +2。`),
      };
      break;
    }
    case 'coordinated_strike': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId !== factionId) return { ok: false, battle, error: '請選擇我方部隊。' };
      next = {
        ...next,
        units: { ...next.units, [u.id]: { ...u, synergyBuff: true } },
        log: pushLog(next, `軍師施展【連攜齊攻】！「${u.generalName}」下次攻擊大幅強化！`),
      };
      break;
    }
    case 'boarding_assault': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId !== factionId) return { ok: false, battle, error: '請選擇我方艦隊。' };
      next = {
        ...next,
        units: { ...next.units, [u.id]: { ...u, synergyBuff: true, ap: Math.min(u.maxAp, u.ap + 1) } },
        log: pushLog(next, `軍師施展【強行接舷】！「${u.generalName}」士氣大振，AP +1 且攻擊強化！`),
      };
      break;
    }
    case 'confuse': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId === factionId) return { ok: false, battle, error: '請選擇敵方部隊。' };
      next = {
        ...next,
        units: { ...next.units, [u.id]: { ...u, confusedTurns: 1 } },
        log: pushLog(next, `軍師施展【疑兵混亂】！「${u.generalName}」陷入混亂且士氣 -12！`),
      };
      next = applyMoraleAndChainRout(next, u.id, 12);
      next = checkGrandVictory(next);
      break;
    }
    case 'ambush_lure': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId === factionId) return { ok: false, battle, error: '請選擇敵方部隊。' };
      const dmg = Math.min(
        u.soldiers,
        Math.round((450 + strat.intellect * 4.5) * (battle.tacticDamageMult?.[factionId] ?? 1))
      );
      const kia = Math.round(dmg * 0.9);
      const wnd = dmg - kia;
      next = {
        ...next,
        stats: recordLoss(next.stats, next.attackerFactionId, u.factionId, kia, wnd),
        units: {
          ...next.units,
          [u.id]: {
            ...u,
            soldiers: Math.max(0, u.soldiers - dmg),
            wounded: u.wounded + wnd,
          },
        },
        log: pushLog(next, `軍師施展奇謀【誘敵伏擊】！重創「${u.generalName}」${dmg} 人（陣亡 ${kia}、士氣 -22）！`),
      };
      next = applyMoraleAndChainRout(next, u.id, 22);
      next = checkGrandVictory(next);
      break;
    }
    case 'fire_attack': {
      const col = target.col;
      const row = target.row;
      if (col === undefined || row === undefined || !inBounds(col, row)) {
        return { ok: false, battle, error: '請選擇有效的目標地格。' };
      }
      const cells = next.cells.map((r) => r.slice());
      cells[row][col] = { ...cells[row][col], fireTurns: 3 };
      next = {
        ...next,
        cells,
        log: pushLog(next, `軍師施展【火攻焚林】！(${col},${row}) 燃起熊熊烈火！`),
      };
      const victim = Object.values(next.units).find(
        (u) => u.col === col && u.row === row && u.soldiers > 0 && !u.escaped
      );
      if (victim) {
        const dmg = Math.min(
          victim.soldiers,
          Math.round((350 + strat.intellect * 3) * (battle.tacticDamageMult?.[factionId] ?? 1))
        );
        const kia = Math.round(dmg * 0.9);
        const wnd = dmg - kia;
        next = {
          ...next,
          stats: recordLoss(next.stats, next.attackerFactionId, victim.factionId, kia, wnd),
          units: {
            ...next.units,
            [victim.id]: {
              ...victim,
              soldiers: Math.max(0, victim.soldiers - dmg),
              wounded: victim.wounded + wnd,
            },
          },
        };
        next = applyMoraleAndChainRout(next, victim.id, 15);
        next = checkGrandVictory(next);
      }
      break;
    }
    case 'fire_ship': {
      const u = target.unitId ? next.units[target.unitId] : undefined;
      if (!u || u.factionId === factionId) return { ok: false, battle, error: '請選擇敵方艦隊。' };
      const cells = next.cells.map((r) => r.slice());
      cells[u.row][u.col] = { ...cells[u.row][u.col], fireTurns: 3 };
      const dmg = Math.min(
        u.soldiers,
        Math.round((420 + strat.intellect * 3.5) * (battle.tacticDamageMult?.[factionId] ?? 1))
      );
      const kia = Math.round(dmg * 0.9);
      const wnd = dmg - kia;
      next = {
        ...next,
        cells,
        stats: recordLoss(next.stats, next.attackerFactionId, u.factionId, kia, wnd),
        units: {
          ...next.units,
          [u.id]: {
            ...u,
            soldiers: Math.max(0, u.soldiers - dmg),
            wounded: u.wounded + wnd,
          },
        },
        log: pushLog(next, `軍師施展【火船連環】！焚毀「${u.generalName}」艦隊 ${dmg} 人，火勢隨${COMPASS_LABELS[next.windDir]}風延燒！`),
      };
      next = applyMoraleAndChainRout(next, u.id, 18);
      next = checkGrandVictory(next);
      break;
    }
    case 'borrow_wind': {
      const dir = target.windDir ?? COMPASS_DIRS[(COMPASS_DIRS.indexOf(next.windDir) + 4) % 8];
      next = {
        ...next,
        windDir: dir,
        log: pushLog(next, `軍師施展【借風轉舵】！風向驟轉為【${COMPASS_LABELS[dir]}風】！`),
      };
      break;
    }
  }
  return { ok: true, countered: false, battle: next };
}

/* ------------------------------------------------------------------ */
/* 回合推進：援軍時間軸、箭塔齊射、順風火蔓、潰散逃逸、風向輪轉        */
/* ------------------------------------------------------------------ */

export function endGrandSideTurn(battle: GrandBattleState): GrandBattleState {
  if (battle.phase !== 'ongoing') return battle;

  // 若攻方結束回合，切換給守方
  if (battle.activeFactionId === battle.attackerFactionId) {
    return {
      ...battle,
      activeFactionId: battle.defenderFactionId,
      log: pushLog(battle, `第 ${battle.round} 回合：輪到守方行動。`),
    };
  }

  // 雙方行動完畢 → 進入下一回合
  const nextRound = battle.round + 1;
  if (nextRound > battle.maxRounds) {
    return {
      ...battle,
      phase: 'stalemate',
      winnerFactionId: null,
      endReason: `已達 ${battle.maxRounds} 回合上限，雙方進入對峙交戰狀態。`,
      log: pushLog(battle, `激戰 ${battle.maxRounds} 回合未分勝負，戰場進入對峙狀態。`),
    };
  }

  let next: GrandBattleState = {
    ...battle,
    round: nextRound,
    activeFactionId: battle.attackerFactionId,
  };

  // 1. 軍師 CP 回復
  const strategist = { ...next.strategist };
  for (const [fid, s] of Object.entries(strategist)) {
    strategist[fid] = { ...s, cp: Math.min(s.maxCp, s.cp + s.cpRegen) };
  }
  next = { ...next, strategist };

  // 2. 重置行動狀態
  const units = { ...next.units };
  for (const u of Object.values(units)) {
    if (u.soldiers <= 0 || u.escaped) continue;
    units[u.id] = {
      ...u,
      ap: u.maxAp,
      acted: false,
      movedHexes: 0,
      chainRoutedThisRound: false,
      confusedTurns: Math.max(0, u.confusedTurns - 1),
    };
  }
  next = { ...next, units };

  // 3. 援軍時間軸進場（每方同時在場上限 10 支部曲）
  const remainingReinf: GrandReinforcement[] = [];
  const spawnedNames: string[] = [];
  for (const r of next.reinforcements) {
    const activeCount = Object.values(next.units).filter(
      (u) => u.factionId === r.unit.factionId && u.soldiers > 0 && !u.escaped
    ).length;
    if (r.arriveRound <= nextRound && activeCount < GRAND_MAX_ACTIVE_PER_SIDE) {
      const pos = findOpenSpawn(next, getEdgeCandidates(r.entryDir), r.unit.category);
      if (pos) {
        next = {
          ...next,
          units: {
            ...next.units,
            [r.unit.id]: { ...r.unit, col: pos.col, row: pos.row },
          },
        };
        spawnedNames.push(`${r.unit.generalName}（${COMPASS_LABELS[r.entryDir]}方）`);
        continue;
      }
    }
    remainingReinf.push(r);
  }
  if (spawnedNames.length > 0) {
    next = {
      ...next,
      reinforcements: remainingReinf,
      log: pushLog(next, `第 ${nextRound} 回合援軍抵達：${spawnedNames.join('、')}！`),
    };
  } else {
    next = { ...next, reinforcements: remainingReinf };
  }

  // 4. 風向每 5 回合輪轉（第 6、11 回合）
  if (isNavalMode(next.mode) && (nextRound === 6 || nextRound === 11)) {
    const idx = COMPASS_DIRS.indexOf(next.windDir);
    const nextDir = COMPASS_DIRS[(idx + 2) % COMPASS_DIRS.length];
    next = {
      ...next,
      windDir: nextDir,
      windShiftRound: nextRound + 5,
      log: pushLog(next, `天象變幻！風向轉為【${COMPASS_LABELS[nextDir]}風】！`),
    };
  }

  // 4b. M1 築城：守方持有「築城」特技且仍在作戰時，每回合修復未破城牆 10% maxHp（僅限城牆）
  if (next.mode === 'siege') {
    const hasFortifyDefender = Object.values(next.units).some(
      (u) =>
        u.factionId === next.defenderFactionId &&
        u.soldiers > 0 &&
        !u.escaped &&
        !u.routed &&
        u.traits?.includes('築城')
    );
    if (hasFortifyDefender) {
      let repaired = 0;
      let repairedCells = 0;
      const repairedGrid = next.cells.map((row) =>
        row.map((cell) => {
          if (
            cell.terrain === 'wall' &&
            !cell.breached &&
            cell.structureHp > 0 &&
            cell.structureHp < cell.structureMaxHp
          ) {
            const amount = Math.min(
              wallRepairPerRound(cell.structureMaxHp),
              cell.structureMaxHp - cell.structureHp
            );
            if (amount > 0) {
              repaired += amount;
              repairedCells += 1;
              return { ...cell, structureHp: cell.structureHp + amount };
            }
          }
          return cell;
        })
      );
      if (repaired > 0) {
        next = {
          ...next,
          cells: repairedGrid,
          log: pushLog(next, `城牆自動修復：築城特技修復 ${repaired} 點（${repairedCells} 格）。`),
        };
      }
    }
  }

  // 5. 完好守方箭塔自動齊射（射程 3）
  for (let r = 0; r < GRAND_ROWS; r++) {
    for (let c = 0; c < GRAND_COLS; c++) {
      const cell = next.cells[r][c];
      if (cell.terrain !== 'tower' || cell.breached || cell.structureHp <= 0) continue;
      const target = Object.values(next.units)
        .filter(
          (u) =>
            u.factionId === next.attackerFactionId &&
            u.soldiers > 0 &&
            !u.escaped &&
            hexDistance(u, { col: c, row: r }) <= 3
        )
        .sort((a, b) => hexDistance(a, { col: c, row: r }) - hexDistance(b, { col: c, row: r }))[0];
      if (!target) continue;
      const dmg = Math.min(target.soldiers, 220 + (next.cityScale - 1) * 35);
      const kia = Math.round(dmg * 0.6);
      const wnd = dmg - kia;
      next = {
        ...next,
        stats: recordLoss(next.stats, next.attackerFactionId, target.factionId, kia, wnd),
        units: {
          ...next.units,
          [target.id]: {
            ...target,
            soldiers: Math.max(0, target.soldiers - dmg),
            wounded: target.wounded + wnd,
          },
        },
        log: pushLog(next, `箭塔齊射「${target.generalName}」造成 ${dmg} 折損。`),
      };
      next = applyMoraleAndChainRout(next, target.id, 4);
    }
  }

  // 6. 燃燒地格傷害與順風延燒（森林／水域）
  const nextCells = next.cells.map((row) => row.map((cell) => ({ ...cell })));
  const windVec = COMPASS_VECTORS[next.windDir];
  for (let r = 0; r < GRAND_ROWS; r++) {
    for (let c = 0; c < GRAND_COLS; c++) {
      const cell = next.cells[r][c];
      if (cell.fireTurns <= 0) continue;
      nextCells[r][c].fireTurns = Math.max(0, cell.fireTurns - 1);
      // 順風延燒 1 格
      const nc = c + windVec.dx;
      const nr = r + windVec.dy;
      if (inBounds(nc, nr) && cell.fireTurns >= 2) {
        const dst = nextCells[nr][nc];
        if (
          dst.fireTurns === 0 &&
          (dst.terrain === 'forest' || dst.terrain === 'ocean' || dst.terrain === 'shoal')
        ) {
          dst.fireTurns = 2;
        }
      }
      const victim = Object.values(next.units).find(
        (u) => u.col === c && u.row === r && u.soldiers > 0 && !u.escaped
      );
      if (victim) {
        const dmg = Math.min(victim.soldiers, 260);
        const kia = Math.round(dmg * 0.9);
        const wnd = dmg - kia;
        next = {
          ...next,
          stats: recordLoss(
            next.stats,
            next.attackerFactionId,
            victim.factionId,
            kia,
            wnd
          ),
          units: {
            ...next.units,
            [victim.id]: {
              ...victim,
              soldiers: Math.max(0, victim.soldiers - dmg),
              wounded: victim.wounded + wnd,
            },
          },
        };
        next = applyMoraleAndChainRout(next, victim.id, 10);
      }
    }
  }
  next = { ...next, cells: nextCells };

  // 7. 潰散單位自動向最近邊緣逃竄
  const fledUnits = { ...next.units };
  for (const u of Object.values(fledUnits)) {
    if (!u.routed || u.soldiers <= 0 || u.escaped) continue;
    if (u.col <= 0 || u.col >= GRAND_COLS - 1 || u.row <= 0 || u.row >= GRAND_ROWS - 1) {
      fledUnits[u.id] = { ...u, escaped: true };
      next = { ...next, log: pushLog(next, `潰兵「${u.generalName}」逃離戰場。`) };
      continue;
    }
    const dc = u.col < GRAND_COLS / 2 ? -1 : 1;
    const dr = u.row < GRAND_ROWS / 2 ? -1 : 1;
    const tc = clamp(u.col + dc, 0, GRAND_COLS - 1);
    const tr = clamp(u.row + dr, 0, GRAND_ROWS - 1);
    fledUnits[u.id] = { ...u, col: tc, row: tr };
  }
  next = { ...next, units: fledUnits };

  return checkGrandVictory(next);
}

/* ------------------------------------------------------------------ */
/* 戰術 AI 與自動結算                                                  */
/* ------------------------------------------------------------------ */

export function runGrandAiTurn(battle: GrandBattleState, factionId: string): GrandBattleState {
  let cur = battle;
  if (cur.phase !== 'ongoing' || cur.activeFactionId !== factionId) return cur;

  const strat = cur.strategist[factionId];
  // AI 施展 1 次有價值的奇謀
  if (strat && strat.cp >= 2) {
    const woundedAlly = Object.values(cur.units).find(
      (u) => u.factionId === factionId && u.soldiers > 0 && !u.escaped && (u.routed || u.morale < 45)
    );
    if (woundedAlly) {
      const res = executeGrandTactic(cur, factionId, 'rally', { unitId: woundedAlly.id });
      if (res.ok) cur = res.battle;
    } else if (strat.cp >= 3) {
      const enemy = Object.values(cur.units).find(
        (u) => u.factionId !== factionId && u.soldiers > 0 && !u.escaped && !u.routed
      );
      if (enemy) {
        const tactic: GrandTacticId = isNavalMode(cur.mode)
          ? 'fire_ship'
          : strat.intellect >= 80 && strat.cp >= 4
            ? 'ambush_lure'
            : strat.intellect >= 70
              ? 'confuse'
              : 'fire_attack';
        const res = executeGrandTactic(
          cur,
          factionId,
          tactic,
          tactic === 'fire_attack' ? { col: enemy.col, row: enemy.row } : { unitId: enemy.id }
        );
        if (res.ok) cur = res.battle;
      }
    }
  }

  const actorIds = Object.values(cur.units)
    .filter((u) => u.factionId === factionId && u.soldiers > 0 && !u.escaped && !u.routed && u.confusedTurns <= 0)
    .map((u) => u.id);

  for (const id of actorIds) {
    if (cur.phase !== 'ongoing') break;
    const u = cur.units[id];
    if (!u || u.soldiers <= 0 || u.escaped || u.routed || u.confusedTurns > 0) continue;

    // 1. 優先原地檢查是否已可攻擊
    let targets = getGrandAttackableTargets(cur, id);
    if (targets.unitIds.length === 0) {
      // 朝最近敵人或攻城本丸移動
      const enemies = Object.values(cur.units).filter(
        (e) => e.factionId !== factionId && e.soldiers > 0 && !e.escaped
      );
      const goal =
        cur.mode === 'siege' && factionId === cur.attackerFactionId
          ? { col: 10, row: 7 }
          : enemies.sort((a, b) => hexDistance(u, a) - hexDistance(u, b))[0] ?? null;
      if (goal) {
        const reachable = getGrandReachableHexes(cur, id);
        let bestPos: { col: number; row: number } | null = null;
        let bestDist = hexDistance(u, goal);
        for (const key of reachable.keys()) {
          const [c, r] = key.split(',').map(Number);
          const d = hexDistance({ col: c, row: r }, goal);
          if (d < bestDist) {
            bestDist = d;
            bestPos = { col: c, row: r };
          }
        }
        if (bestPos) {
          const mv = moveGrandUnit(cur, id, bestPos.col, bestPos.row);
          if (mv.ok) cur = mv.battle;
        }
      }
    }
    if (cur.phase !== 'ongoing') break;
    targets = getGrandAttackableTargets(cur, id);
    if (targets.unitIds.length > 0) {
      // 挑兵力最少或非潰散威脅最高的目標
      const targetId = targets.unitIds.sort(
        (a, b) => (cur.units[a]?.soldiers ?? 99999) - (cur.units[b]?.soldiers ?? 99999)
      )[0];
      const atkRes = attackGrandUnit(cur, id, targetId);
      if (atkRes.ok) cur = atkRes.battle;
    } else if (targets.structureCoords.length > 0) {
      const sc = targets.structureCoords[0];
      const sRes = attackGrandStructure(cur, id, sc.col, sc.row);
      if (sRes.ok) cur = sRes.battle;
    }
  }

  return endGrandSideTurn(cur);
}

export function autoResolveGrandBattle(
  state: GameState,
  preview: EngagementPreview,
  seed: number
): GrandBattleState {
  let battle: GrandBattleState = { ...createGrandBattle(state, preview, seed), isAutoResolved: true };
  let safety = 0;
  while (battle.phase === 'ongoing' && safety < 60) {
    battle = runGrandAiTurn(battle, battle.activeFactionId);
    safety++;
  }
  return battle;
}

/* ------------------------------------------------------------------ */
/* 戰後回寫大地圖 GameState                                            */
/* ------------------------------------------------------------------ */

/** 彙整大戰場戰勝後敗方可供處置的俘虜名單（含單挑生擒與全滅部曲主將）。 */
export function collectGrandBattleCaptives(battle: GrandBattleState): GrandBattleCaptive[] {
  if (battle.phase !== 'victory' || !battle.winnerFactionId) return [];
  const seen = new Set<string>();
  const result: GrandBattleCaptive[] = [];
  for (const cap of battle.capturedGenerals ?? []) {
    if (cap.factionId === battle.winnerFactionId) continue;
    if (seen.has(cap.generalId)) continue;
    seen.add(cap.generalId);
    result.push(cap);
  }
  for (const u of Object.values(battle.units)) {
    if (u.factionId === battle.winnerFactionId) continue;
    if (u.soldiers > 0 || u.escaped || !u.generalId) continue;
    if (seen.has(u.generalId)) continue;
    seen.add(u.generalId);
    result.push({
      unitId: u.id,
      generalId: u.generalId,
      generalName: u.generalName,
      factionId: u.factionId,
      source: 'wiped',
    });
  }
  return result;
}

export function applyGrandBattleResultToState(
  state: GameState,
  battle: GrandBattleState,
  opts?: { captiveChoices?: Record<string, GrandCaptiveChoice> }
): { state: GameState; summary: GrandBattleSummary } {
  let next: GameState = state;
  if (battle.sabotageOpenedGate && battle.targetCityId) {
    next = consumeCitySabotage(next, battle.targetCityId);
  }

  // 依 sourceUnitId 聚合存活兵力／傷兵／士氣（含未上場援軍）
  const grouped = new Map<
    string,
    Array<{ slot: string | null; soldiers: number; wounded: number; morale: number; generalId: string | null }>
  >();

  for (const u of Object.values(battle.units)) {
    const arr = grouped.get(u.sourceUnitId) ?? [];
    arr.push({
      slot: u.divisionSlot,
      soldiers: Math.max(0, Math.round(u.soldiers)),
      wounded: Math.max(0, Math.round(u.wounded)),
      morale: clamp(Math.round(u.morale), 10, 120),
      generalId: u.generalId,
    });
    grouped.set(u.sourceUnitId, arr);
  }
  for (const r of battle.reinforcements) {
    const u = r.unit;
    const arr = grouped.get(u.sourceUnitId) ?? [];
    arr.push({
      slot: u.divisionSlot,
      soldiers: Math.max(0, Math.round(u.soldiers)),
      wounded: Math.max(0, Math.round(u.wounded)),
      morale: clamp(Math.round(u.morale), 10, 120),
      generalId: u.generalId,
    });
    grouped.set(u.sourceUnitId, arr);
  }

  const nextUnits = { ...next.units };
  const nextGenerals = { ...next.generals };
  const nextFactions = { ...next.factions };
  const nextTreasures = { ...next.treasures };
  const destroyedUnitNames: string[] = [];
  const capturedGeneralNames: string[] = [];
  const captiveOutcomes: string[] = [];
  let goldGained = 0;

  const loserCaptives = collectGrandBattleCaptives(battle);
  const captiveGeneralIdSet = new Set(loserCaptives.map((c) => c.generalId));

  for (const [unitId, records] of grouped.entries()) {
    const wu = nextUnits[unitId];
    if (!wu) continue;
    const totalSoldiers = records.reduce((s, r) => s + r.soldiers, 0);

    if (totalSoldiers <= 0) {
      destroyedUnitNames.push(wu.name);
      delete nextUnits[unitId];
      // 非被俘將領：撤回己方城或下野（不計入 capturedGeneralNames）
      for (const rec of records) {
        if (!rec.generalId || !nextGenerals[rec.generalId]) continue;
        if (captiveGeneralIdSet.has(rec.generalId)) continue;
        const g = nextGenerals[rec.generalId];
        const fallbackCity = Object.values(next.cities).find((c) => c.factionId === wu.factionId);
        if (fallbackCity) {
          nextGenerals[g.id] = { ...g, cityId: fallbackCity.id };
        } else {
          nextGenerals[g.id] = { ...g, factionId: null, status: 'wandering', role: 'wandering', isRuler: false };
        }
      }
      continue;
    }

    if (wu.armyCorps) {
      const nextDivs = wu.armyCorps.divisions.map((div) => {
        const hit = records.find((r) => r.slot === div.slot);
        if (!hit) return div;
        return {
          ...div,
          soldiers: hit.soldiers,
          wounded: hit.wounded,
          morale: hit.morale,
        };
      });
      nextUnits[unitId] = {
        ...wu,
        strength: nextDivs.reduce((s, d) => s + d.soldiers, 0),
        ap: 0,
        armyCorps: { ...wu.armyCorps, divisions: nextDivs },
      };
    } else {
      nextUnits[unitId] = {
        ...wu,
        strength: totalSoldiers,
        ap: 0,
      };
    }
  }

  // Phase W4：記錄實戰對峙殘跡／小勝退卻／全殲吸收傷兵
  const nextLocked = { ...(next.lockedEngagements ?? {}) };
  let stalemateLocked = false;
  const forcedRetreatUnitNames: string[] = [];
  let absorbedWounded = 0;

  if (battle.phase === 'stalemate') {
    const damagedCells: Record<string, LockedBattleCellScar> = {};
    for (let r = 0; r < GRAND_ROWS; r++) {
      for (let c = 0; c < GRAND_COLS; c++) {
        const cell = battle.cells[r][c];
        if (
          cell.breached ||
          (cell.structureMaxHp > 0 && cell.structureHp < cell.structureMaxHp) ||
          cell.fireTurns > 0
        ) {
          damagedCells[hexKey(c, r)] = {
            structureHp: cell.structureHp,
            breached: cell.breached,
            scorched: cell.fireTurns > 0,
          };
        }
      }
    }
    const prevLock = battle.lockedEngagementId ? nextLocked[battle.lockedEngagementId] : undefined;
    const lockId = prevLock?.id ?? `lock_${battle.targetCityId ?? `${battle.centerCol ?? 0}_${battle.centerRow ?? 0}`}`;
    nextLocked[lockId] = {
      id: lockId,
      centerCol: battle.centerCol ?? 0,
      centerRow: battle.centerRow ?? 0,
      attackerFactionId: battle.attackerFactionId,
      defenderFactionId: battle.defenderFactionId,
      targetCityId: battle.targetCityId,
      mode: battle.mode,
      stage: (prevLock?.stage ?? 0) + 1,
      damagedCells,
      granaryBurned: battle.granaryBurned,
      lastBattleTurn: next.turn,
    };
    for (const uid of grouped.keys()) {
      if (nextUnits[uid]) {
        nextUnits[uid] = { ...nextUnits[uid], lockedEngagementId: lockId };
      }
    }
    stalemateLocked = true;
  } else {
    // 勝負已分 → 解除對峙鎖定
    if (battle.lockedEngagementId) {
      delete nextLocked[battle.lockedEngagementId];
    }
    for (const uid of grouped.keys()) {
      if (nextUnits[uid]?.lockedEngagementId) {
        nextUnits[uid] = { ...nextUnits[uid], lockedEngagementId: null };
      }
    }
    const loserFactionId =
      battle.winnerFactionId === battle.attackerFactionId
        ? battle.defenderFactionId
        : battle.attackerFactionId;
    const loserSurvivors = Array.from(grouped.keys())
      .map((id) => nextUnits[id])
      .filter((u): u is Unit => Boolean(u && u.factionId === loserFactionId));

    if (loserSurvivors.length > 0 && battle.centerCol !== undefined && battle.centerRow !== undefined) {
      // 慘勝／小勝：敗方倖存軍團強制退卻 2 格並附加重創混亂
      const center = { col: battle.centerCol, row: battle.centerRow };
      for (const lu of loserSurvivors) {
        const occupied = new Set(Object.values(nextUnits).map((u) => hexKey(u.col, u.row)));
        let dest: { col: number; row: number } = { col: lu.col, row: lu.row };
        for (let step = 0; step < 2; step++) {
          const far = getNeighbors(dest.col, dest.row, next.mapCols, next.mapRows)
            .filter((n) => {
              const t = next.tiles[hexKey(n.col, n.row)];
              return t && t.terrain !== 'mountain' && t.terrain !== 'ocean' && !occupied.has(hexKey(n.col, n.row));
            })
            .sort((a, b) => hexDistance(b, center) - hexDistance(a, center))[0];
          if (far) dest = far;
        }
        nextUnits[lu.id] = {
          ...lu,
          col: dest.col,
          row: dest.row,
          shakenUntilTurn: next.turn + 2,
          ap: 0,
        };
        forcedRetreatUnitNames.push(lu.name);
      }
    } else if (battle.winnerFactionId) {
      // 全殲／斬首：吸收敗方 30% 傷兵
      const loserWounded =
        loserFactionId === battle.attackerFactionId
          ? battle.stats.attackerWounded
          : battle.stats.defenderWounded;
      absorbedWounded = Math.round(loserWounded * 0.3);
      if (absorbedWounded > 0) {
        const winUnit = Array.from(grouped.keys())
          .map((id) => nextUnits[id])
          .find((u): u is Unit => Boolean(u && u.factionId === battle.winnerFactionId));
        if (winUnit) {
          const winCity = next.cities[winUnit.homeCityId];
          if (winCity) {
            const wh = ensureCityWarehouse(winCity);
            next = {
              ...next,
              cities: {
                ...next.cities,
                [winCity.id]: {
                  ...winCity,
                  warehouse: { ...wh, soldiers: wh.soldiers + absorbedWounded },
                },
              },
            };
          }
        }
      }
    }
  }

  // H3：處理戰勝俘虜四選一（登庸／贖金 +300／釋放／處決）
  const recruitedCaptiveIds: string[] = [];
  const executedCaptiveIds: string[] = [];
  if (battle.phase === 'victory' && battle.winnerFactionId && loserCaptives.length > 0) {
    const winnerId = battle.winnerFactionId;
    const winnerCityId = Object.values(next.cities).find((c) => c.factionId === winnerId)?.id ?? null;
    const playerWon = winnerId === next.playerFactionId;
    for (const cap of loserCaptives) {
      const g = nextGenerals[cap.generalId];
      if (!g || g.status === 'deceased') continue;
      capturedGeneralNames.push(g.name);
      const choice: GrandCaptiveChoice = playerWon
        ? (opts?.captiveChoices?.[cap.generalId] ?? 'release')
        : 'release';
      const fallbackCity = Object.values(next.cities).find((c) => c.factionId === cap.factionId);
      if (choice === 'recruit') {
        nextGenerals[g.id] = {
          ...g,
          status: 'active',
          factionId: winnerId,
          cityId: winnerCityId ?? g.cityId,
          homeCityId: winnerCityId ?? g.homeCityId,
          loyalty: DEMOTED_LOYALTY,
          role: 'general',
          isRuler: false,
        };
        recruitedCaptiveIds.push(g.id);
        captiveOutcomes.push(`${g.name} 登庸入隊（忠誠 ${DEMOTED_LOYALTY}）`);
      } else if (choice === 'ransom') {
        const wf = nextFactions[winnerId];
        if (wf) {
          nextFactions[winnerId] = { ...wf, gold: wf.gold + 300 };
          goldGained += 300;
        }
        nextGenerals[g.id] = fallbackCity
          ? { ...g, cityId: fallbackCity.id }
          : { ...g, factionId: null, status: 'wandering', role: 'wandering', isRuler: false, loyalty: DEMOTED_LOYALTY };
        captiveOutcomes.push(`${g.name} 贖回，得金 300`);
      } else if (choice === 'release') {
        nextGenerals[g.id] = fallbackCity
          ? { ...g, cityId: fallbackCity.id }
          : { ...g, factionId: null, status: 'wandering', role: 'wandering', isRuler: false, loyalty: DEMOTED_LOYALTY };
        captiveOutcomes.push(`${g.name} 已釋放`);
      } else {
        for (const tid of g.treasureIds) {
          if (nextTreasures[tid]) {
            nextTreasures[tid] = {
              ...nextTreasures[tid],
              ownerGeneralId: null,
              cityId: winnerCityId ?? nextTreasures[tid].cityId,
            };
          }
        }
        nextGenerals[g.id] = {
          ...g,
          status: 'deceased',
          factionId: null,
          role: 'wandering',
          isRuler: false,
          treasureIds: [],
        };
        executedCaptiveIds.push(g.id);
        captiveOutcomes.push(`${g.name} 已處決`);
      }
    }
  } else if (battle.phase !== 'victory' && (battle.capturedGenerals ?? []).length > 0) {
    // M11：對峙局中單挑生擒之敵將，收兵時釋還原軍並明確記載去向
    const names = (battle.capturedGenerals ?? []).map((c) => c.generalName).join('、');
    captiveOutcomes.push(`戰局對峙，單挑生擒之敵將（${names}）已於收兵時釋還原軍`);
  }

  next = {
    ...next,
    units: nextUnits,
    generals: nextGenerals,
    factions: nextFactions,
    treasures: nextTreasures,
    lockedEngagements: nextLocked,
    pendingBattle: null,
  };

  if (battle.winnerFactionId) {
    for (const gid of recruitedCaptiveIds) {
      const rec = reconcileNemesisOnRecruit(next, gid, battle.winnerFactionId);
      next = rec.state;
    }
    for (const gid of executedCaptiveIds) {
      next = recordGeneralExecutionFeud(next, gid, battle.winnerFactionId);
    }
  }

  // Phase W4：實戰養成與交手勁敵結算
  const masteryNotes: string[] = [];
  const nemesisNotes: string[] = [];
  const contribs: Record<string, GeneralBattleContribution> = { ...(battle.contributions ?? {}) };
  if (battle.phase === 'victory' && battle.winnerFactionId) {
    for (const u of Object.values(battle.units)) {
      if (u.factionId === battle.winnerFactionId && u.generalId) {
        const cur = contribs[u.generalId] ?? {
          category: toAptKey(u.category),
          rawExp: 2,
          attackCount: 0,
          chargeCount: 0,
          defenseCount: 0,
          siegeCount: 0,
          tacticCount: 0,
          navalCount: 0,
          decisiveWin: false,
        };
        contribs[u.generalId] = { ...cur, decisiveWin: true };
      }
    }
  }
  const masteryRes = applyBattleMasteryToState(next, contribs, {
    isAutoResolve: Boolean(battle.isAutoResolved),
  });
  next = masteryRes.state;
  masteryNotes.push(...masteryRes.breakthroughs, ...masteryRes.unlockedTraits, ...masteryRes.statGains);

  const atkGens = Object.values(battle.units)
    .filter((u) => u.factionId === battle.attackerFactionId && u.generalId)
    .map((u) => u.generalId!);
  const defGens = Object.values(battle.units)
    .filter((u) => u.factionId === battle.defenderFactionId && u.generalId)
    .map((u) => u.generalId!);
  if (atkGens.length > 0 && defGens.length > 0) {
    const clashRes = recordBattleClashRivalry(next, [[atkGens[0], defGens[0]]]);
    next = clashRes.state;
    nemesisNotes.push(...clashRes.notes);
  }

  // 攻城戰勝利 → 佔領都市（否則守城戰損降低城防）
  let capturedCityName: string | null = null;
  let siegeDefenseWearNote: string | null = null;
  if (
    battle.mode === 'siege' &&
    battle.targetCityId &&
    next.cities[battle.targetCityId]
  ) {
    const targetCityBefore = next.cities[battle.targetCityId];
    if (
      battle.phase === 'victory' &&
      battle.winnerFactionId === battle.attackerFactionId &&
      targetCityBefore.factionId !== battle.attackerFactionId
    ) {
      const cityName = targetCityBefore.name;
      const conqueredCulture = targetCityBefore.culture;
      const conquerorCulture = next.factions[battle.attackerFactionId]?.culture;
      const cap = captureCity(next, battle.targetCityId, battle.attackerFactionId, {
        seed: battle.seed,
      });
      if (cap.ok) {
        next = cap.state;
        capturedCityName = cityName;
        const cpGain = conquerorCulture && conquerorCulture !== conqueredCulture ? 40 : 25;
        next = grantFactionCulturePoints(next, battle.attackerFactionId, cpGain);
        const survivorAtk = Object.values(next.units).find(
          (u) =>
            u.factionId === battle.attackerFactionId &&
            hexDistance(u, next.cities[battle.targetCityId!]) <= 1
        );
        if (survivorAtk) {
          const occ = occupyCapturedCity(next, survivorAtk.id, battle.targetCityId);
          if (occ.ok) next = occ.state;
        }
      }
    } else {
      // 守住城池或對峙：城牆與城防因戰火受損（降低 6–15，下限 10）
      let totalStructs = 0;
      let damagedRatioSum = 0;
      for (let r = 0; r < GRAND_ROWS; r++) {
        for (let c = 0; c < GRAND_COLS; c++) {
          const cell = battle.cells[r][c];
          if (cell.structureMaxHp > 0) {
            totalStructs++;
            damagedRatioSum += 1 - Math.max(0, cell.structureHp) / cell.structureMaxHp;
          }
        }
      }
      const dmgRatio = totalStructs > 0 ? damagedRatioSum / totalStructs : 0.25;
      const defLoss = clamp(6 + Math.round(dmgRatio * 9), 6, 15);
      const oldDef = targetCityBefore.defense;
      const newDef = Math.max(10, oldDef - defLoss);
      const popLossRatio = clamp(0.04 + dmgRatio * 0.04, 0.04, 0.08);
      const minPop = Math.min(targetCityBefore.population, 5000);
      const nextPop = Math.max(minPop, Math.round(targetCityBefore.population * (1 - popLossRatio)));
      const popLoss = targetCityBefore.population - nextPop;
      if (newDef < oldDef || popLoss > 0) {
        next = {
          ...next,
          cities: {
            ...next.cities,
            [targetCityBefore.id]: { ...targetCityBefore, defense: newDef, population: nextPop },
          },
        };
        siegeDefenseWearNote = `「${targetCityBefore.name}」守城受損，城防 -${oldDef - newDef}（剩 ${newDef}）、人口 -${popLoss.toLocaleString()}（剩 ${nextPop.toLocaleString()}）`;
        masteryNotes.push(siegeDefenseWearNote);
        const recScale = reconcileCityScaleOnPopulationDrop(next, targetCityBefore.id);
        next = recScale.state;
        if (recScale.downgraded) {
          masteryNotes.push(
            `「${targetCityBefore.name}」規模降至 Lv.${recScale.newScale}${
              recScale.demolishedCount > 0 ? `，外圈 ${recScale.demolishedCount} 座設施荒廢` : ''
            }`
          );
        }
      }
    }
  } else if (battle.mode !== 'siege' && battle.centerCol != null && battle.centerRow != null) {
    // 城池附近發生野戰／渡河／登陸戰：戰火波及 3 格內都市，人口減少 2%–4%
    const totalCasualties =
      battle.stats.attackerKIA +
      battle.stats.defenderKIA +
      battle.stats.attackerWounded +
      battle.stats.defenderWounded;
    const ratio = clamp(0.02 + totalCasualties / 1000000, 0.02, 0.04);
    const center = { col: battle.centerCol, row: battle.centerRow };
    const affectedIds: string[] = [];
    let nextCities = next.cities;
    let citiesChanged = false;
    for (const c of Object.values(next.cities)) {
      if (hexDistance(c, center) > 3) continue;
      const minPop = Math.min(c.population, 5000);
      const nextPop = Math.max(minPop, Math.round(c.population * (1 - ratio)));
      const popLoss = c.population - nextPop;
      if (popLoss > 0) {
        if (!citiesChanged) {
          nextCities = { ...next.cities };
          citiesChanged = true;
        }
        nextCities[c.id] = { ...c, population: nextPop };
        affectedIds.push(c.id);
        masteryNotes.push(`戰火波及「${c.name}」，人口 -${popLoss.toLocaleString()}`);
      }
    }
    if (citiesChanged) {
      next = { ...next, cities: nextCities };
      for (const cid of affectedIds) {
        const recScale = reconcileCityScaleOnPopulationDrop(next, cid);
        next = recScale.state;
        if (recScale.downgraded) {
          masteryNotes.push(
            `「${next.cities[cid].name}」規模降至 Lv.${recScale.newScale}${
              recScale.demolishedCount > 0 ? `，外圈 ${recScale.demolishedCount} 座設施荒廢` : ''
            }`
          );
        }
      }
    }
  }

  // 會戰勝利勢力文化點獎勵（+10 CP）
  if (battle.phase === 'victory' && battle.winnerFactionId && !capturedCityName) {
    next = grantFactionCulturePoints(next, battle.winnerFactionId, 10);
  }

  const winnerName = battle.winnerFactionId
    ? (next.factions[battle.winnerFactionId]?.name ?? battle.winnerFactionId)
    : '雙方對峙';

  const summary: GrandBattleSummary = {
    winnerFactionId: battle.winnerFactionId,
    winnerName,
    phase: battle.phase === 'victory' ? 'victory' : 'stalemate',
    endReason: battle.endReason ?? '',
    attackerKIA: battle.stats.attackerKIA,
    defenderKIA: battle.stats.defenderKIA,
    attackerWounded: battle.stats.attackerWounded,
    defenderWounded: battle.stats.defenderWounded,
    destroyedUnitNames,
    capturedCityName,
    capturedGeneralNames,
    stalemateLocked,
    forcedRetreatUnitNames,
    absorbedWounded,
    masteryNotes,
    nemesisNotes,
    captiveOutcomes,
    goldGained,
  };

  const logEntry: LogEntry = {
    id: `w3_end_${Date.now()}_${battle.seed}`,
    year: next.year,
    season: next.season as Season,
    text: `【${GRAND_MODE_LABELS[battle.mode]}】${winnerName}（${summary.endReason}）｜攻損 ${summary.attackerKIA + summary.attackerWounded}、守損 ${summary.defenderKIA + summary.defenderWounded}${capturedCityName ? `｜攻陷「${capturedCityName}」` : ''}${siegeDefenseWearNote ? `｜${siegeDefenseWearNote}` : ''}。`,
    type: 'milestone',
  };

  return {
    summary,
    state: {
      ...next,
      logs: [logEntry, ...next.logs].slice(0, 120),
    },
  };
}
