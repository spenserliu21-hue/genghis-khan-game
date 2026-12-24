/**
 * Phase 3B-23 — AI 戰術行為（戰鬥線第 4 項）。
 *
 * 純函式、無 DOM：給定戰場狀態與行動方勢力，逐步決策每支部隊的行動。
 * 只依賴 src/engine/tacticalBattle.ts 的引擎函式（不依賴會話層，
 * 避免與 tacticalBattleSession.ts 循環引用），決策隨機一律走
 * 戰場種子 RNG 衍生的確定性擾動（不用 Math.random，同一種子結果確定）。
 *
 * 節奏：每支部隊每回合行動一次（與舊版 autoResolveBattle 相同），
 * 行動完畢由 runAiFactionTurn 呼叫 endTacticalRound 換邊。
 * 單一真相來源：戰術戰場 UI 的敵方回合與 AI 對 AI 自動結算
 * （autoResolveBattle）皆走同一套決策，不留兩套邏輯。
 *
 * 決策優先順序（每支部隊）：
 *   1. 撤退——己方總兵力明顯劣勢（< 55%）且主將有危險或本部隊重傷時
 *      有序撤退；攻城戰守方不撤退（守城），攻城方城門將破時不撤退。
 *   2. 單挑——主將鄰接敵方主將且武勇＋統率／2 的期望分差夠大時單挑。
 *      單挑分數＝武勇＋統率／2＋隨機 0–20（零和），分差 swing 為
 *      均勻分佈的 ±20，故期望分差 8 約等於 69% 勝率、15 約等於 86%；
 *      若敗北會戰死（受傷 30% 最大兵力會扣到歸零），門檻提高到 15。
 *   3. 攻城——攻城戰攻方、城門在射程內時優先砲擊城門（破門即勝）。
 *   4. 攻擊——按兵種相剋與期望傷害選指令：可擊殺優先、敵方主將次之；
 *      鄰接時用包抄（現行引擎中包抄與正面進攻同耗 AP 2、傷害 +30%，
 *      故 AI 鄰接時優先選包抄）；騎兵衝鋒避開長槍方陣（反傷），
 *      除非能一擊擊殺且反傷不會重創自己。
 *   5. 鼓舞——主將且 2 支以上友軍在 3 格內、士氣 ≤75 時鼓舞。
 *   6. 攻城結構——攻城兵種射程內有城防結構時砲擊（先打殘血結構）。
 *   7. 火攻——無直接攻擊可用、2 格內有敵軍站立的未燃燒格時放火。
 *   8. 移動——朝最近敵軍移動，優先落位於下回合可攻擊的位置與
 *      有利地形（丘陵高地、戰船的渡河格）；重傷部隊優先拉開距離。
 *   9. 固守——什麼都做不了時防禦固守（減傷 35%）。
 * 回合 ≥10 且為攻方時進入急攻：不鼓舞、不拉開距離，改為全力進攻。
 */
import {
  attackTacticalUnit,
  calculateDamage,
  chargeAttack,
  defendStance,
  duelCommanders,
  endTacticalRound,
  fireAttack,
  flankAttack,
  getReachableTacticalHexes,
  getTacticalCell,
  moveTacticalUnit,
  mulberry32,
  rallyMorale,
  rangedVolley,
  retreatUnit,
  siegeAttack,
  unitCategory,
  PIKE_UNIT_TYPES,
  type DuelOutcome,
  type TacticalBattle,
  type TacticalUnit,
} from './tacticalBattle';
import type { TacticalCommandId } from './tacticalBattleSession';
import { effectiveDuelCombat } from './tacticalBonuses';
import { hexDistance, offsetToCube } from '../utils/hex';

/** 撤退判定：己方總兵力低於敵方此比例時視為明顯劣勢。 */
export const AI_RETREAT_STRENGTH_RATIO = 0.55;
/** 主將兵力低於此比例視為有危險（劣勢時撤退）。 */
export const AI_COMMANDER_DANGER_HP_RATIO = 0.6;
/** 部隊兵力低於此比例視為重傷（劣勢時撤退、平時拉開距離或固守）。 */
export const AI_LOW_HP_RATIO = 0.3;
/** 單挑門檻：期望分差 ≥8 才單挑（約 69% 勝率）。 */
export const AI_DUEL_MIN_ADVANTAGE = 8;
/** 單挑門檻（敗北會戰死時）：期望分差 ≥15 才單挑（約 86% 勝率）。 */
export const AI_DUEL_MIN_ADVANTAGE_LETHAL_RISK = 15;
/** 鼓舞門檻：3 格內士氣 ≤75 的友軍達此數才鼓舞。 */
export const AI_RALLY_MIN_ALLIES = 2;
export const AI_RALLY_MORALE_MAX = 75;
/** 急攻回合：回合 ≥10 且為攻方時不再鼓舞／拉開距離，全力進攻。 */
export const AI_URGENT_ROUND = 10;
/** 城門殘血至此以下時，攻方不撤退（即將破門）。 */
export const AI_GATE_ALMOST_BROKEN_HP = 30;

export interface AiPlannedAction {
  type: 'move' | 'command' | 'endRound' | 'pass';
  commandId?: TacticalCommandId;
  actorId?: string;
  targetUnitId?: string;
  col?: number;
  row?: number;
  description: string;
}

export interface AiStepResult {
  battle: TacticalBattle;
  /** 本回合已行動過的部隊 id（planAiStep 逐步累計，UI 逐步執行時傳回）。 */
  actedIds: string[];
  action: AiPlannedAction;
  /** 本方回合是否已結束（已換邊或戰鬥結束）。 */
  turnDone: boolean;
  /** 本步為單挑時回傳單挑結果（供 UI 特寫視窗顯示）。 */
  duel?: DuelOutcome;
}

function aliveUnits(battle: TacticalBattle, factionId: string): TacticalUnit[] {
  return Object.values(battle.units).filter(
    (u) => u.factionId === factionId && !u.retreated && u.hp > 0
  );
}

function aliveEnemies(battle: TacticalBattle, unit: TacticalUnit): TacticalUnit[] {
  return Object.values(battle.units).filter(
    (u) => u.factionId !== unit.factionId && !u.retreated && u.hp > 0
  );
}

/** FNV-1a 雜湊：把（種子狀態、回合、部隊）映射為確定性擾動種子。 */
function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 確定性擾動（0–1）：同一戰場狀態＋同一部隊必得同一值，同一種子
 * 的自動結算結果完全確定；UI 戰鬥因種子取當下時間而有變化。
 * 不用 Math.random、不推進戰場 RNG 狀態。
 */
function seededJitter(battle: TacticalBattle, unitId: string): number {
  return mulberry32(hashString(`${battle.rngState}:${battle.round}:${unitId}`))();
}

/** 單挑期望分差：己方（有效武勇＋統率／2）－敵方（有效武勇＋統率／2）。
 * 有效武勇含單挑特技／寶物加成（無雙／背水低兵力／武士道各 +10，
 * Phase 3B-25），AI 以此評估單挑勝率。 */
function duelBaseDiff(a: TacticalUnit, b: TacticalUnit): number {
  return (
    effectiveDuelCombat(a) +
    a.leadership / 2 -
    (effectiveDuelCombat(b) + b.leadership / 2)
  );
}

/** 六角格直線判定（與 chargeAttack／會話層 isStraightLine 同一規則）。 */
function isStraightLineTo(a: { col: number; row: number }, b: { col: number; row: number }): boolean {
  const ac = offsetToCube(a.col, a.row);
  const bc = offsetToCube(b.col, b.row);
  const dq = bc.q - ac.q;
  const dr = bc.r - ac.r;
  const ds = bc.s - ac.s;
  return dq === 0 || dr === 0 || ds === 0;
}

/* ------------------------------------------------------------------ */
/* 單支部隊決策                                                          */
/* ------------------------------------------------------------------ */

interface DecidedAction {
  battle: TacticalBattle;
  action: AiPlannedAction;
  duel?: DuelOutcome;
}

function passAction(battle: TacticalBattle, unit: TacticalUnit, reason: string): DecidedAction {
  const next: TacticalBattle = {
    ...battle,
    units: {
      ...battle.units,
      [unit.id]: { ...unit, actedThisTurn: true },
    },
  };
  return {
    battle: next,
    action: { type: 'pass', actorId: unit.id, description: `${unit.name}：${reason}` },
  };
}

function decideUnitAction(battle: TacticalBattle, unit: TacticalUnit): DecidedAction {
  const enemies = aliveEnemies(battle, unit);
  const allies = aliveUnits(battle, unit.factionId);
  const jitter = seededJitter(battle, unit.id);
  const hpRatio = unit.hp / unit.maxHp;
  const urgent =
    battle.round >= AI_URGENT_ROUND && unit.factionId === battle.attackerFactionId;

  if (unit.hp <= 0 || unit.retreated || unit.ap <= 0) {
    return passAction(battle, unit, '無法行動');
  }
  if (enemies.length === 0) {
    return passAction(battle, unit, '場上已無敵軍');
  }

  const ownHp = allies.reduce((s, u) => s + u.hp, 0);
  const enemyHp = enemies.reduce((s, u) => s + u.hp, 0);
  const disadvantaged = ownHp < AI_RETREAT_STRENGTH_RATIO * enemyHp;
  const isSiegeDefender =
    battle.kind === 'siege' && unit.factionId === battle.defenderFactionId;
  const gateCell = battle.cells
    .flat()
    .find((c) => c.structure === 'gate' && (c.structureHp ?? 0) > 0);
  const gateAlmostBroken =
    gateCell !== undefined && (gateCell.structureHp ?? 0) <= AI_GATE_ALMOST_BROKEN_HP;

  // 1. 撤退：明顯劣勢且主將有危險或本部隊重傷時有序撤退。
  //    攻城戰守方不撤退（守城）；攻方城門將破時不撤退。
  if (
    disadvantaged &&
    !isSiegeDefender &&
    !gateAlmostBroken &&
    ((unit.isCommander && hpRatio < AI_COMMANDER_DANGER_HP_RATIO) ||
      hpRatio < AI_LOW_HP_RATIO)
  ) {
    const res = retreatUnit(battle, unit.id);
    if (res.ok) {
      return {
        battle: res.battle,
        action: {
          type: 'command',
          commandId: 'retreat',
          actorId: unit.id,
          description: `${unit.name} 有序撤退（兵力劣勢，保留實力）`,
        },
      };
    }
  }

  const adjacentEnemies = enemies.filter((e) => hexDistance(unit, e) <= 1);
  const adjacentEnemyCommander = adjacentEnemies.find((e) => e.isCommander);

  // 2. 單挑：主將鄰接敵方主將且期望分差夠大時單挑。
  if (unit.isCommander && adjacentEnemyCommander && unit.ap >= 2) {
    const diff = duelBaseDiff(unit, adjacentEnemyCommander);
    const wound = Math.round(unit.maxHp * 0.3);
    const lethalRisk = unit.hp - wound <= 0;
    const threshold = lethalRisk
      ? AI_DUEL_MIN_ADVANTAGE_LETHAL_RISK
      : AI_DUEL_MIN_ADVANTAGE;
    if (diff >= threshold) {
      const res = duelCommanders(battle, unit.id, adjacentEnemyCommander.id);
      if (res.ok) {
        return {
          battle: res.battle,
          action: {
            type: 'command',
            commandId: 'duel',
            actorId: unit.id,
            targetUnitId: adjacentEnemyCommander.id,
            description: res.duel?.tied
              ? `${unit.name} 與 ${adjacentEnemyCommander.name} 單挑平手`
              : `${unit.name} 單挑 ${adjacentEnemyCommander.name}`,
          },
          duel: res.duel,
        };
      }
    }
  }

  // 3. 攻城：攻方、城門在射程內時優先砲擊城門（破門即勝）。
  if (
    battle.kind === 'siege' &&
    unit.factionId === battle.attackerFactionId &&
    gateCell &&
    unit.ap >= 2 &&
    hexDistance(unit, { col: gateCell.col, row: gateCell.row }) <= unit.range
  ) {
    const res = siegeAttack(battle, unit.id, gateCell.col, gateCell.row);
    if (res.ok) {
      return {
        battle: res.battle,
        action: {
          type: 'command',
          commandId: 'siege',
          actorId: unit.id,
          col: gateCell.col,
          row: gateCell.row,
          description: `${unit.name} 砲擊城門（${res.damage ?? 0} 城防傷害）`,
        },
      };
    }
  }

  // 4. 攻擊：按期望傷害選指令，可擊殺優先、敵方主將次之。
  const attack = pickAttack(battle, unit, enemies, jitter);
  if (attack) return attack;

  // 5. 鼓舞：主將且 2 支以上友軍在 3 格內、士氣 ≤75 時鼓舞（急攻時不鼓舞）。
  if (!urgent && unit.isCommander && unit.ap >= 1) {
    const lowMoraleAllies = allies.filter(
      (a) => a.id !== unit.id && hexDistance(unit, a) <= 3 && a.morale <= AI_RALLY_MORALE_MAX
    );
    if (lowMoraleAllies.length >= AI_RALLY_MIN_ALLIES) {
      const res = rallyMorale(battle, unit.id);
      if (res.ok) {
        return {
          battle: res.battle,
          action: {
            type: 'command',
            commandId: 'rally',
            actorId: unit.id,
            description: `${unit.name} 鼓舞士氣（${lowMoraleAllies.length} 支友軍）`,
          },
        };
      }
    }
  }

  // 6. 攻城結構：攻城兵種射程內有城防結構時砲擊（先打殘血結構）。
  if (battle.kind === 'siege' && unitCategory(unit.type) === 'siege' && unit.ap >= 2) {
    const structures = battle.cells
      .flat()
      .filter(
        (c) =>
          c.structure &&
          (c.structureHp ?? 0) > 0 &&
          hexDistance(unit, { col: c.col, row: c.row }) <= unit.range
      )
      .sort(
        (a, b) =>
          (a.structureHp ?? 0) - (b.structureHp ?? 0) ||
          hexDistance(unit, { col: a.col, row: a.row }) -
            hexDistance(unit, { col: b.col, row: b.row })
      );
    if (structures.length > 0) {
      const target = structures[0];
      const res = siegeAttack(battle, unit.id, target.col, target.row);
      if (res.ok) {
        return {
          battle: res.battle,
          action: {
            type: 'command',
            commandId: 'siege',
            actorId: unit.id,
            col: target.col,
            row: target.row,
            description: `${unit.name} 砲擊${target.structure === 'gate' ? '城門' : target.structure === 'tower' ? '箭塔' : '城牆'}（${res.damage ?? 0} 城防傷害）`,
          },
        };
      }
    }
  }

  // 7. 火攻：無直接攻擊可用、2 格內有敵軍站立的未燃燒格時放火。
  if (unit.ap >= 2) {
    const fireTargets = enemies
      .filter((e) => {
        if (hexDistance(unit, e) > 2) return false;
        const cell = getTacticalCell(battle, e.col, e.row);
        return cell !== null && !cell.burning;
      })
      .sort((a, b) => b.hp - a.hp);
    if (fireTargets.length > 0) {
      const target = fireTargets[0];
      const res = fireAttack(battle, unit.id, target.col, target.row);
      if (res.ok) {
        return {
          battle: res.battle,
          action: {
            type: 'command',
            commandId: 'fire',
            actorId: unit.id,
            col: target.col,
            row: target.row,
            description: `${unit.name} 火攻 ${target.name} 所在格`,
          },
        };
      }
    }
  }

  // 8. 移動：朝最近敵軍移動，優先落位於下回合可攻擊的位置與有利地形；
  //    重傷部隊優先拉開距離（急攻時不拉開）。
  const moved = pickMove(battle, unit, enemies, jitter, hpRatio < AI_LOW_HP_RATIO && !urgent);
  if (moved) return moved;

  // 9. 固守：什麼都做不了時防禦固守（減傷 35%）。
  if (unit.ap >= 1) {
    const res = defendStance(battle, unit.id);
    if (res.ok) {
      return {
        battle: res.battle,
        action: {
          type: 'command',
          commandId: 'defend',
          actorId: unit.id,
          description: `${unit.name} 防禦固守`,
        },
      };
    }
  }
  return passAction(battle, unit, '無可執行的指令');
}

/**
 * 攻擊選擇：列舉鄰接包抄／正面、遠程齊射、騎兵衝鋒三種打法，
 * 以期望傷害計分，可擊殺 +1000、敵方主將 +300、少量確定性擾動破同分。
 * 包抄與正面進攻同耗 AP 2，現行引擎中包抄傷害 +30%，故鄰接時優先選包抄。
 */
function pickAttack(
  battle: TacticalBattle,
  unit: TacticalUnit,
  enemies: TacticalUnit[],
  jitter: number
): DecidedAction | null {
  interface Candidate {
    score: number;
    commandId: 'flank' | 'melee' | 'ranged' | 'charge';
    targetId: string;
    damage: number;
    label: string;
  }
  const candidates: Candidate[] = [];
  for (const enemy of enemies) {
    const dist = hexDistance(unit, enemy);
    const killBonus = (damage: number) => (damage >= enemy.hp ? 1000 : 0);
    const commanderBonus = enemy.isCommander ? 300 : 0;
    if (dist <= 1 && unit.ap >= 2) {
      const breakdown = calculateDamage(battle, unit.id, enemy.id, {
        kind: 'melee',
        flanked: true,
      });
      if (breakdown) {
        candidates.push({
          score:
            breakdown.damage + killBonus(breakdown.damage) + commanderBonus + jitter * 5,
          commandId: 'flank',
          targetId: enemy.id,
          damage: breakdown.damage,
          label: '包抄夾擊',
        });
      }
      const plainBreakdown = calculateDamage(battle, unit.id, enemy.id, {
        kind: 'melee',
        flanked: false,
      });
      if (plainBreakdown) {
        candidates.push({
          score:
            plainBreakdown.damage + killBonus(plainBreakdown.damage) + commanderBonus + jitter * 5,
          commandId: 'melee',
          targetId: enemy.id,
          damage: plainBreakdown.damage,
          label: '正面進攻',
        });
      }
    }
    if (dist >= 2 && dist <= unit.range && unit.ap >= 2) {
      const breakdown = calculateDamage(battle, unit.id, enemy.id, { kind: 'ranged' });
      if (breakdown) {
        const damage = Math.max(1, Math.round(breakdown.damage * 0.85));
        candidates.push({
          score: damage + killBonus(damage) + commanderBonus + jitter * 5,
          commandId: 'ranged',
          targetId: enemy.id,
          damage,
          label: '遠程齊射',
        });
      }
    }
    if (
      unitCategory(unit.type) === 'cavalry' &&
      dist >= 2 &&
      dist <= 3 &&
      isStraightLineTo(unit, enemy) &&
      unit.ap >= 3
    ) {
      const breakdown = calculateDamage(battle, unit.id, enemy.id, { kind: 'charge' });
      if (breakdown) {
        let damage = breakdown.damage;
        let recoil = 0;
        if (PIKE_UNIT_TYPES.includes(enemy.type)) {
          damage = Math.max(1, Math.round(damage * 0.8));
          recoil = Math.round(damage * 0.35);
        }
        // 撞長槍方陣的反傷會重創自己時不衝鋒，除非能一擊擊殺。
        if (recoil > 0 && unit.hp - recoil <= unit.maxHp * AI_LOW_HP_RATIO && damage < enemy.hp) {
          continue;
        }
        candidates.push({
          score: damage + killBonus(damage) + commanderBonus + jitter * 5,
          commandId: 'charge',
          targetId: enemy.id,
          damage,
          label: '騎兵衝鋒',
        });
      }
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const target = battle.units[best.targetId];
  let res;
  if (best.commandId === 'flank') res = flankAttack(battle, unit.id, best.targetId);
  else if (best.commandId === 'melee') res = attackTacticalUnit(battle, unit.id, best.targetId);
  else if (best.commandId === 'ranged') res = rangedVolley(battle, unit.id, best.targetId);
  else res = chargeAttack(battle, unit.id, best.targetId);
  if (!res.ok) return null;
  return {
    battle: res.battle,
    action: {
      type: 'command',
      commandId: best.commandId,
      actorId: unit.id,
      targetUnitId: best.targetId,
      description: `${unit.name} ${best.label} ${target?.name ?? best.targetId}（${best.damage} 傷害）`,
    },
  };
}

/**
 * 移動選擇：在可達格中計分——下回合可攻擊的位置 +50、離最近敵軍
 * 每格 -10、丘陵高地 +3（攻擊方高於守方 +15%）、戰船渡河格 +3、
 * 森林 +1、燃燒格 -5、少量確定性擾動。重傷時改為拉開距離：
 * 以離敵軍最遠者計分。只在比原地更好時才移動。
 */
function pickMove(
  battle: TacticalBattle,
  unit: TacticalUnit,
  enemies: TacticalUnit[],
  jitter: number,
  flee: boolean
): DecidedAction | null {
  const reachable = getReachableTacticalHexes(battle, unit.id);
  if (reachable.size <= 1) return null;
  const isSiegeDefenderSallying =
    battle.kind === 'siege' &&
    unit.factionId === battle.defenderFactionId &&
    unit.range < 2 &&
    unit.col >= 12 &&
    enemies.some((e) => e.col <= 10);
  const currentMinDist = Math.min(...enemies.map((e) => hexDistance(unit, e)));
  const scoreHex = (col: number, row: number): number => {
    const cell = getTacticalCell(battle, col, row);
    const minDist = Math.min(...enemies.map((e) => hexDistance({ col, row }, e)));
    let score = jitter * 2;
    if (cell?.terrain === 'hills') score += 3;
    if (cell?.terrain === 'forest') score += 1;
    if (unit.type === 'warship' && cell?.terrain === 'river') score += 3;
    if (cell?.burning) score -= 5;
    if (flee) {
      score += minDist * 10;
    } else if (isSiegeDefenderSallying) {
      const gateDist = hexDistance({ col, row }, { col: 11, row: 5 });
      const inAttackPosition = minDist <= 1;
      score += (inAttackPosition ? 50 : 0) - gateDist * 8 - minDist * 4;
    } else {
      const inAttackPosition =
        unit.range >= 2 ? minDist <= unit.range : minDist <= 1;
      score += (inAttackPosition ? 50 : 0) - minDist * 10;
    }
    return score;
  };
  const currentScore = scoreHex(unit.col, unit.row);
  let best: { col: number; row: number; score: number; minDist: number } | null = null;
  for (const key of reachable.keys()) {
    const [col, row] = key.split(',').map(Number);
    if (col === unit.col && row === unit.row) continue;
    const score = scoreHex(col, row);
    const minDist = Math.min(...enemies.map((e) => hexDistance({ col, row }, e)));
    if (!best || score > best.score) best = { col, row, score, minDist };
  }
  const closesDistance = !flee && best !== null && best.minDist < currentMinDist;
  if (!best || (best.score <= currentScore + 0.5 && !closesDistance)) return null;
  const res = moveTacticalUnit(battle, unit.id, best.col, best.row);
  if (!res.ok) return null;
  return {
    battle: res.battle,
    action: {
      type: 'move',
      actorId: unit.id,
      col: best.col,
      row: best.row,
      description: flee
        ? `${unit.name} 拉開距離、退往 (${best.col},${best.row})`
        : `${unit.name} 移動至 (${best.col},${best.row})`,
    },
  };
}

/* ------------------------------------------------------------------ */
/* 逐步執行（UI 用）與整回合執行（自動結算用）                              */
/* ------------------------------------------------------------------ */

/**
 * 執行行動方的一步：取下一支未行動的部隊（主將優先，其次按 id 排序，
 * 保證同一狀態下順序確定），為它決策並執行一個行動。
 * 無未行動部隊時結束本方回合（endTacticalRound：AP 重置、換邊）。
 * 戰鬥結束時 turnDone 為 true。
 */
export function planAiStep(
  battle: TacticalBattle,
  factionId: string,
  actedIds: string[]
): AiStepResult {
  if (battle.phase !== 'ongoing') {
    return {
      battle,
      actedIds,
      action: { type: 'pass', description: '戰鬥已結束' },
      turnDone: true,
    };
  }
  const pending = aliveUnits(battle, factionId)
    .filter((u) => !actedIds.includes(u.id) && !u.actedThisTurn)
    .sort((a, b) =>
      a.isCommander === b.isCommander
        ? a.id.localeCompare(b.id)
        : a.isCommander
          ? -1
          : 1
    );
  if (pending.length === 0) {
    const next = endTacticalRound(battle);
    return {
      battle: next,
      actedIds: [],
      action: { type: 'endRound', description: '結束回合' },
      turnDone: true,
    };
  }
  const unit = pending[0];
  const decided = decideUnitAction(battle, unit);
  const turnDone = decided.battle.phase !== 'ongoing';
  return {
    battle: decided.battle,
    actedIds: [...actedIds, unit.id],
    action: decided.action,
    turnDone,
    duel: decided.duel,
  };
}

/**
 * 執行行動方一整個回合：每支部隊各行動一次，完畢後結束回合換邊。
 * 與 planAiStep 同一套決策，自動結算（autoResolveBattle）與 UI
 * 逐步執行共用，不留兩套邏輯。
 */
export function runAiFactionTurn(battle: TacticalBattle, factionId: string): TacticalBattle {
  let current = battle;
  let actedIds: string[] = [];
  let guard = 0;
  while (guard < 24) {
    guard++;
    const step = planAiStep(current, factionId, actedIds);
    current = step.battle;
    actedIds = step.actedIds;
    if (step.turnDone) break;
  }
  return current;
}
