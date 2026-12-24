import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  DIPLOMACY_TRUCE_COST,
  DIPLOMACY_TRUCE_TURNS,
  enterFriendlyCity,
  getRelation,
  resolveTruceProposal,
} from '../engine/gameEngine';
import { runAiDiplomacy } from '../engine/aiDiplomacy';
import {
  attackTacticalUnit,
  createTacticalBattle,
  defendStance,
  endTacticalRound,
  getReachableTacticalHexes,
  moveTacticalUnit,
  rangedVolley,
} from '../engine/tacticalBattle';
import { getAvailableCommands } from '../engine/tacticalBattleSession';
import { planAiStep } from '../engine/tacticalAI';
import { hexDistance, hexKey } from '../utils/hex';
import type { GameState } from '../types/game';

function setWarRelation(state: GameState, a: string, b: string, value = -30): GameState {
  const key = [a, b].sort().join('|');
  return {
    ...state,
    relations: {
      ...state.relations,
      [key]: { value, status: 'war' },
    },
  };
}

describe('三大遊戲性改進', () => {
  describe('1. 部隊進入己方城市並解散（enterFriendlyCity）', () => {
    it('部隊可進入可達範圍內的己方城市，解散部隊並將武將進駐該城', () => {
      const base = createInitialGameState('mongol', 'style_a');
      const cities = Object.values(base.cities).filter((c) => c.factionId === 'mongol');
      expect(cities.length).toBeGreaterThanOrEqual(2);
      const originCity = cities[0];
      const targetCity = cities[1];

      const leader = Object.values(base.generals).find(
        (g) => g.factionId === 'mongol' && g.status === 'active' && g.role === 'general'
      )!;
      const unitId = 'test_enter_unit';
      const state: GameState = {
        ...base,
        selectedUnitId: unitId,
        generals: {
          ...base.generals,
          [leader.id]: { ...leader, cityId: originCity.id },
        },
        units: {
          ...base.units,
          [unitId]: {
            id: unitId,
            name: '測試騎兵隊',
            type: 'mongol_light_cav',
            factionId: 'mongol',
            homeCityId: originCity.id,
            generalId: leader.id,
            col: targetCity.col,
            row: targetCity.row,
            strength: 800,
            ap: 4,
            maxAp: 4,
          },
        },
      };

      const res = enterFriendlyCity(state, unitId, targetCity.id);
      expect(res.ok).toBe(true);
      expect(res.state.units[unitId]).toBeUndefined();
      expect(res.state.generals[leader.id].cityId).toBe(targetCity.id);
      expect(res.state.generals[leader.id].loyalty).toBe(leader.loyalty);
      expect(res.state.selectedUnitId).toBeNull();
      expect(res.state.selectedHexKey).toBe(hexKey(targetCity.col, targetCity.row));
      expect(res.state.logs[0].text).toContain(targetCity.name);
      expect(res.state.logs[0].text).toContain(leader.name);
    });

    it('拒絕進入敵方城市與超出移動範圍的城市', () => {
      const base = createInitialGameState('mongol', 'style_a');
      const myCity = Object.values(base.cities).find((c) => c.factionId === 'mongol')!;
      const enemyCity = Object.values(base.cities).find((c) => c.factionId !== 'mongol')!;
      const unitId = 'test_reject_unit';
      const state: GameState = {
        ...base,
        units: {
          ...base.units,
          [unitId]: {
            id: unitId,
            name: '遠方部隊',
            type: 'chinese_heavy_inf',
            factionId: 'mongol',
            homeCityId: myCity.id,
            generalId: undefined,
            col: 1,
            row: 1,
            strength: 500,
            ap: 1,
            maxAp: 1,
          },
        },
      };

      expect(enterFriendlyCity(state, unitId, enemyCity.id).ok).toBe(false);
      expect(enterFriendlyCity(state, unitId, myCity.id).ok).toBe(false);
    });
  });

  describe('2. 戰術對戰單次行動限制與敵方 AI 積極進攻', () => {
    const defaultApt = { cavalry: 'A', archery: 'A', infantry: 'A', siege: 'A', naval: 'A' } as const;

    it('移動後不可再攻擊或再次移動；換回合後可重新行動', () => {
      let battle = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'jin',
        attackerUnits: [
          {
            id: 'a1',
            name: '蒙古騎兵',
            type: 'mongol_light_cav',
            factionId: 'mongol',
            col: 4,
            row: 5,
            hp: 500,
            leadership: 80,
            combat: 80,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        defenderUnits: [
          {
            id: 'd1',
            name: '金國步兵',
            type: 'chinese_heavy_inf',
            factionId: 'jin',
            col: 6,
            row: 5,
            hp: 500,
            leadership: 70,
            combat: 70,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        seed: 7,
      });

      const moved = moveTacticalUnit(battle, 'a1', 5, 5);
      expect(moved.ok).toBe(true);
      expect(moved.battle.units.a1.actedThisTurn).toBe(true);
      expect(getReachableTacticalHexes(moved.battle, 'a1').size).toBe(0);
      expect(attackTacticalUnit(moved.battle, 'a1', 'd1').ok).toBe(false);
      expect(defendStance(moved.battle, 'a1').ok).toBe(false);

      const cmds = getAvailableCommands(moved.battle, 'a1');
      expect(cmds.every((c) => !c.available)).toBe(true);

      // 換到敵方再換回我方
      battle = endTacticalRound(endTacticalRound(moved.battle));
      expect(battle.units.a1.actedThisTurn).toBe(false);
      expect(attackTacticalUnit(battle, 'a1', 'd1').ok).toBe(true);
    });

    it('攻擊後不可再移動或再次攻擊', () => {
      const battle = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'jin',
        attackerUnits: [
          {
            id: 'a1',
            name: '蒙古射手',
            type: 'mongol_horse_archer',
            factionId: 'mongol',
            col: 4,
            row: 5,
            hp: 500,
            leadership: 80,
            combat: 80,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        defenderUnits: [
          {
            id: 'd1',
            name: '金國步兵',
            type: 'chinese_heavy_inf',
            factionId: 'jin',
            col: 6,
            row: 5,
            hp: 500,
            leadership: 70,
            combat: 70,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        seed: 7,
      });

      const shot = rangedVolley(battle, 'a1', 'd1');
      expect(shot.ok).toBe(true);
      expect(shot.battle.units.a1.actedThisTurn).toBe(true);
      expect(moveTacticalUnit(shot.battle, 'a1', 3, 5).ok).toBe(false);
      expect(rangedVolley(shot.battle, 'a1', 'd1').ok).toBe(false);
    });

    it('敵方 AI 鄰接我方時會主動攻擊，且 passAction 會回傳新 battle 參照避免 React 停擺', () => {
      const battle = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'jin',
        attackerUnits: [
          {
            id: 'a1',
            name: '蒙古騎兵',
            type: 'mongol_light_cav',
            factionId: 'mongol',
            col: 5,
            row: 5,
            hp: 500,
            leadership: 75,
            combat: 75,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        defenderUnits: [
          {
            id: 'd1',
            name: '金國步兵',
            type: 'chinese_heavy_inf',
            factionId: 'jin',
            col: 6,
            row: 5,
            hp: 500,
            leadership: 75,
            combat: 75,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        seed: 11,
      });

      const enemyTurn = endTacticalRound(battle);
      const step = planAiStep(enemyTurn, 'jin', []);
      expect(step.action.type).toBe('command');
      expect(['flank', 'melee', 'duel']).toContain(step.action.commandId);
      expect(step.battle.units.a1.hp).toBeLessThan(500);

      // 若單位 AP=0 必須 pass，須回傳新的 battle 物件參照
      const zeroApBattle = {
        ...enemyTurn,
        units: {
          ...enemyTurn.units,
          d1: { ...enemyTurn.units.d1, ap: 0 },
        },
      };
      const passStep = planAiStep(zeroApBattle, 'jin', []);
      expect(passStep.action.type).toBe('pass');
      expect(passStep.battle).not.toBe(zeroApBattle);
      expect(passStep.battle.units.d1.actedThisTurn).toBe(true);
    });

    it('攻城戰近戰守軍可從完好城門出城迎戰', () => {
      const battle = createTacticalBattle({
        kind: 'siege',
        attackerFactionId: 'mongol',
        defenderFactionId: 'jin',
        attackerUnits: [
          {
            id: 'a1',
            name: '蒙古步兵',
            type: 'chinese_heavy_inf',
            factionId: 'mongol',
            col: 8,
            row: 5,
            hp: 500,
            leadership: 75,
            combat: 75,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        defenderUnits: [
          {
            id: 'd1',
            name: '金國守軍',
            type: 'chinese_heavy_inf',
            factionId: 'jin',
            col: 12,
            row: 5,
            hp: 500,
            leadership: 75,
            combat: 75,
            aptitudes: { ...defaultApt },
            isCommander: true,
          },
        ],
        seed: 5,
      });

      const enemyTurn = endTacticalRound(battle);
      const reachable = getReachableTacticalHexes(enemyTurn, 'd1');
      // 完好城門 (11,5) 對守軍可通行
      expect(reachable.has(hexKey(11, 5))).toBe(true);
      // 攻方不可直接穿過完好城門
      expect(getReachableTacticalHexes(battle, 'a1').has(hexKey(11, 5))).toBe(false);

      const step = planAiStep(enemyTurn, 'jin', []);
      expect(step.action.type).toBe('move');
      expect(hexDistance(step.battle.units.d1, enemyTurn.units.a1)).toBeLessThan(
        hexDistance(enemyTurn.units.d1, enemyTurn.units.a1)
      );
    });
  });

  describe('3. 外交停戰提議由玩家裁決（pendingTruceProposals / resolveTruceProposal）', () => {
    it('AI 對玩家提出停戰時不強制停戰，改為排入佇列並可由玩家同意或拒絕', () => {
      let state = createInitialGameState('mongol', 'style_a');
      // 讓金國失守一城使其弱於蒙古，觸發 AI 求和
      state = {
        ...state,
        cities: {
          ...state.cities,
          zhongdu: { ...state.cities.zhongdu, factionId: 'mongol' },
        },
        factions: {
          ...state.factions,
          jin: { ...state.factions.jin, gold: 500 },
        },
      };
      state = setWarRelation(state, 'mongol', 'jin', -30);

      const res = runAiDiplomacy(state, 'truce-test-seed');
      const queue = res.state.pendingTruceProposals ?? [];
      expect(queue.length).toBe(1);
      const proposal = queue[0];
      expect(proposal.proposerFactionId).toBe('jin');
      expect(proposal.offeredGold).toBe(DIPLOMACY_TRUCE_COST);
      expect(proposal.truceTurns).toBe(DIPLOMACY_TRUCE_TURNS);
      expect(getRelation(res.state, 'mongol', 'jin').status).toBe('war');
      expect(res.alerts.some((a) => a.includes('議和'))).toBe(true);

      // 玩家同意停戰（以提議後關係值為基準 +10，避免受 AI 同回合策略行動影響）
      const relValueBefore = getRelation(res.state, 'mongol', 'jin').value;
      const playerGoldBefore = res.state.factions.mongol.gold;
      const accepted = resolveTruceProposal(res.state, proposal.id, true);
      expect(accepted.ok).toBe(true);
      expect(accepted.state.pendingTruceProposals).toHaveLength(0);
      expect(getRelation(accepted.state, 'mongol', 'jin').status).toBe('truce');
      expect(getRelation(accepted.state, 'mongol', 'jin').truceUntilTurn).toBe(
        res.state.turn + proposal.truceTurns
      );
      expect(getRelation(accepted.state, 'mongol', 'jin').value).toBe(relValueBefore + 10);
      expect(accepted.state.factions.mongol.gold).toBe(playerGoldBefore + proposal.offeredGold);

      // 玩家拒絕停戰（維持交戰，關係 -5）
      const rejected = resolveTruceProposal(res.state, proposal.id, false);
      expect(rejected.ok).toBe(true);
      expect(rejected.state.pendingTruceProposals).toHaveLength(0);
      expect(getRelation(rejected.state, 'mongol', 'jin').status).toBe('war');
      expect(getRelation(rejected.state, 'mongol', 'jin').value).toBe(relValueBefore - 5);
      expect(rejected.state.factions.mongol.gold).toBe(playerGoldBefore);
    });
  });
});
