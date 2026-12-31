/**
 * Phase 3B-18 — 戰術戰場 UI 會話層測試（邏輯層：會話建立／指令可用性／
 * 指令分派／戰後回寫）。UI 元件本身不寫 DOM 快照測試。
 */
import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  recruitUnit,
  findIdleGeneralsAtCity,
} from '../gameEngine';
import type { GameState, Unit } from '../../types/game';
import {
  attackTacticalUnit,
  createTacticalBattle,
  endTacticalRound,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';
import {
  applyBattleResultToState,
  buildBattleFromWorldUnits,
  createBattleSession,
  executeEndTacticalRound,
  executeTacticalCommand,
  executeTacticalMove,
  findBattleOpponents,
  getAvailableCommands,
  getBattleKindForTarget,
  getReachableHexKeys,
  isCombatUnit,
  toTacticalUnitInput,
} from '../tacticalBattleSession';

const APT = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' } as const;

function unitInput(
  id: string,
  type: TacticalUnitInput['type'],
  factionId: string,
  col: number,
  row: number,
  opts: Partial<TacticalUnitInput> = {}
): TacticalUnitInput {
  return {
    id,
    name: id,
    type,
    factionId,
    col,
    row,
    hp: opts.hp ?? 200,
    leadership: opts.leadership ?? 80,
    combat: opts.combat ?? 80,
    aptitudes: APT,
    isCommander: opts.isCommander ?? false,
    morale: opts.morale ?? 80,
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
    generalName: opts.generalName,
  };
}

/** 兩支部隊鄰接的世界狀態：蒙古戰鬥部隊（玩家）vs 南宋戰鬥部隊（敵方）。
 *  開局已無戰鬥部隊（Phase 3B-21），兩支部隊皆由招募產生（各配帶隊武將）。 */
function adjacentWorldState(): { state: GameState; attacker: Unit; defender: Unit } {
  let state = createInitialGameState('mongol', 'style_a', {
    lifespanMode: 'immortal',
  });
  const cityMongol = Object.values(state.cities).find((c) => c.factionId === 'mongol')!;
  const idleMongol = findIdleGeneralsAtCity(state, cityMongol.id);
  const recruitedAttacker = recruitUnit(state, cityMongol.id, 'scout', idleMongol[0]?.id);
  if (!recruitedAttacker.ok) throw new Error(`recruit attacker failed: ${recruitedAttacker.error}`);
  state = recruitedAttacker.state;
  const attacker = Object.values(state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'scout'
  )!;
  const citySong = Object.values(state.cities).find((c) => c.factionId === 'song')!;
  const idleSong = findIdleGeneralsAtCity(state, citySong.id);
  const recruitedDefender = recruitUnit(state, citySong.id, 'scout', idleSong[0]?.id);
  if (!recruitedDefender.ok) throw new Error(`recruit defender failed: ${recruitedDefender.error}`);
  state = recruitedDefender.state;
  // 找一支南宋戰鬥部隊，移到攻方鄰格
  const defender = Object.values(state.units).find(
    (u) => u.factionId === 'song' && u.type === 'scout'
  )!;
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [defender.id]: { ...defender, col: attacker.col + 1, row: attacker.row },
    },
  };
  return { state: patched, attacker: patched.units[attacker.id], defender: patched.units[defender.id] };
}

describe('Battle session creation', () => {
  it('finds adjacent enemy combat units and excludes workers and allies', () => {
    const { state, attacker } = adjacentWorldState();
    const opponents = findBattleOpponents(state, attacker.id);
    expect(opponents.length).toBeGreaterThanOrEqual(1);
    expect(opponents.every((u) => u.factionId !== attacker.factionId)).toBe(true);
    expect(opponents.every((u) => u.type !== 'worker')).toBe(true);
    // 工作隊不可開戰
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    expect(isCombatUnit(worker)).toBe(false);
    expect(findBattleOpponents(state, worker.id)).toEqual([]);
  });

  it('field battle has no structures; siege battle has wall, gate and towers', () => {
    const { state, attacker, defender } = adjacentWorldState();
    expect(getBattleKindForTarget(state, defender)).toBe('field');
    const field = buildBattleFromWorldUnits(state, [attacker.id], [defender.id], 'field', 1);
    expect(field.kind).toBe('field');
    expect(field.cells.flat().some((c) => c.structure)).toBe(false);
    expect(field.units[attacker.id].hp).toBe(attacker.strength);
    expect(field.units[attacker.id].maxHp).toBe(attacker.strength);
    // 攻方第一支為主將、守方第一支為主將
    expect(field.units[attacker.id].isCommander).toBe(true);
    expect(field.units[defender.id].isCommander).toBe(true);
    // 攻方在左、守方在右
    expect(field.units[attacker.id].col).toBeLessThan(5);
    expect(field.units[defender.id].col).toBeGreaterThan(10);

    const siege = buildBattleFromWorldUnits(state, [attacker.id], [defender.id], 'siege', 1);
    const structures = siege.cells.flat().filter((c) => c.structure);
    expect(structures.filter((c) => c.structure === 'wall')).toHaveLength(6);
    expect(structures.filter((c) => c.structure === 'gate')).toHaveLength(1);
    expect(structures.filter((c) => c.structure === 'tower')).toHaveLength(2);
  });

  it('target on its own city tile means siege', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
    const moved: GameState = {
      ...state,
      units: {
        ...state.units,
        [attacker.id]: { ...attacker, col: city.col + 1, row: city.row },
        [defender.id]: { ...defender, col: city.col, row: city.row },
      },
    };
    expect(getBattleKindForTarget(moved, moved.units[defender.id])).toBe('siege');
  });

  it('createBattleSession rejects non-adjacent, friendly and worker targets', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const ok = createBattleSession(state, attacker.id, defender.id, 1);
    expect('error' in ok).toBe(false);
    if ('error' in ok) return;
    expect(ok.kind).toBe('field');
    expect(ok.attackerUnitIds).toContain(attacker.id);
    expect(ok.defenderUnitIds).toContain(defender.id);
    expect(ok.battle.phase).toBe('ongoing');

    const far = Object.values(state.units).find(
      (u) => u.factionId === 'song' && u.type !== 'worker' && u.id !== defender.id
    );
    if (far) {
      const res = createBattleSession(state, attacker.id, far.id, 1);
      expect('error' in res).toBe(true);
    }
    const ally = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type !== 'worker' && u.id !== attacker.id
    );
    if (ally) {
      const res = createBattleSession(state, attacker.id, ally.id, 1);
      expect('error' in res).toBe(true);
    }
  });

  it('carries the leading general stats into the tactical unit', () => {
    const { state, attacker } = adjacentWorldState();
    const input = toTacticalUnitInput(state, attacker, 1, 5, true);
    expect(input.hp).toBe(attacker.strength);
    if (attacker.generalId) {
      const general = state.generals[attacker.generalId];
      expect(input.generalName).toBe(general.name);
      expect(input.leadership).toBeGreaterThanOrEqual(1);
      // 寶物加成後最高 115，戰術引擎 toTacticalUnit 內再 clamp 至 100
      expect(input.leadership).toBeLessThanOrEqual(115);
    }
    // 無將部隊亦可轉換（手動構造的無將單位），數值取預設
    const noLeader = { ...attacker, generalId: undefined };
    const fallback = toTacticalUnitInput(state, noLeader, 1, 5, true);
    expect(fallback.leadership).toBe(50);
    expect(fallback.combat).toBe(50);
  });
});

describe('Command availability & dispatch', () => {
  function duelReadyBattle(): TacticalBattle {
    return createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [
        unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5, {
          isCommander: true,
          generalId: 'g1',
          generalName: '鐵木真',
        }),
      ],
      defenderUnits: [
        unitInput('d1', 'chinese_crossbow', 'song', 8, 5, { isCommander: true }),
      ],
      seed: 1,
    });
  }

  it('melee/flank/duel available when adjacent to an enemy commander; ranged not (range 1)', () => {
    const battle = duelReadyBattle();
    const cmds = getAvailableCommands(battle, 'a1');
    expect(cmds).toHaveLength(10);
    const byId = Object.fromEntries(cmds.map((c) => [c.id, c]));
    expect(byId.melee.available).toBe(true);
    expect(byId.flank.available).toBe(true);
    expect(byId.duel.available).toBe(true);
    expect(byId.ranged.available).toBe(false);
    expect(byId.ranged.reason).toMatch(/射程/);
    expect(byId.rally.available).toBe(true);
    expect(byId.defend.available).toBe(true);
    expect(byId.retreat.available).toBe(true);
    expect(byId.fire.available).toBe(true);
    // 攻城指令在野戰無結構時不可用
    expect(byId.siege.available).toBe(false);
    expect(byId.siege.reason).toMatch(/城防/);
  });

  it('charge requires cavalry and a straight-line target 2-3 away; non-cavalry refused', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unitInput('a1', 'chinese_heavy_inf', 'mongol', 5, 5)],
      defenderUnits: [unitInput('d1', 'chinese_crossbow', 'song', 7, 5)],
      seed: 1,
    });
    const cmds = getAvailableCommands(battle, 'a1');
    const charge = cmds.find((c) => c.id === 'charge')!;
    expect(charge.available).toBe(false);
    expect(charge.reason).toMatch(/騎兵/);
    // 騎兵直線 2 格可衝鋒
    const cav = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unitInput('a1', 'mongol_light_cav', 'mongol', 5, 5)],
      defenderUnits: [unitInput('d1', 'chinese_crossbow', 'song', 7, 5)],
      seed: 1,
    });
    expect(getAvailableCommands(cav, 'a1').find((c) => c.id === 'charge')!.available).toBe(true);
  });

  it('rally requires a commander; non-commander refused', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5)],
      defenderUnits: [unitInput('d1', 'chinese_crossbow', 'song', 10, 5)],
      seed: 1,
    });
    const rally = getAvailableCommands(battle, 'a1').find((c) => c.id === 'rally')!;
    expect(rally.available).toBe(false);
    expect(rally.reason).toMatch(/主將/);
  });

  it('all commands unavailable when it is not that faction turn', () => {
    const battle = duelReadyBattle();
    const cmds = getAvailableCommands(battle, 'd1');
    expect(cmds.every((c) => !c.available)).toBe(true);
    expect(cmds[0].reason).toMatch(/未輪到/);
  });

  it('dispatcher executes melee, duel, move and end-round', () => {
    let battle = duelReadyBattle();
    const melee = executeTacticalCommand(battle, 'melee', 'a1', { unitId: 'd1' });
    expect(melee.ok).toBe(true);
    expect(melee.damage).toBeGreaterThan(0);
    battle = melee.battle;
    expect(battle.units['d1'].hp).toBeLessThan(200);
    // 每回合每單位只能行動一次，同回合再單挑須被拒絕
    expect(executeTacticalCommand(battle, 'duel', 'a1', { unitId: 'd1' }).ok).toBe(false);

    // 換回己方回合再單挑
    battle = executeEndTacticalRound(battle);
    const duel = executeTacticalCommand(battle, 'duel', 'a1', { unitId: 'd1' });
    expect(duel.ok).toBe(true);
    // 勝方士氣 +25、敗方 -25（其中一方必為 105→100 上限或 55）
    const aMorale = duel.battle.units['a1'].morale;
    const dMorale = duel.battle.units['d1'].morale;
    expect(aMorale === 100 || aMorale === 55 || dMorale === 100 || dMorale === 55).toBe(true);
    battle = duel.battle;

    // 換回己方回合再移動：選可達格
    battle = executeEndTacticalRound(battle);
    const keys = getReachableHexKeys(battle, 'a1');
    expect(keys.size).toBeGreaterThan(1);
    const target = [...keys].find((k) => k !== '7,5');
    expect(target).toBeDefined();
    const [col, row] = target!.split(',').map(Number);
    const moved = executeTacticalMove(battle, 'a1', col, row);
    expect(moved.ok).toBe(true);
    battle = moved.battle;
    expect(battle.units['a1'].col).toBe(col);

    // 結束回合換邊，AP 與 actedThisTurn 重置
    const ended = executeEndTacticalRound(battle);
    expect(ended.turnFactionId).toBe('song');
    expect(ended.round).toBe(4);
    expect(ended.units['a1'].ap).toBe(ended.units['a1'].maxAp);
    expect(ended.units['a1'].actedThisTurn).toBe(false);
  });

  it('dispatcher refuses commands without a target', () => {
    const battle = duelReadyBattle();
    expect(executeTacticalCommand(battle, 'melee', 'a1').ok).toBe(false);
    expect(executeTacticalCommand(battle, 'fire', 'a1').ok).toBe(false);
    expect(executeTacticalCommand(battle, 'siege', 'a1').ok).toBe(false);
  });
});

/** 測試輔助：把戰術棋盤上的攻守雙方移到鄰接格（戰術佈陣本在兩端）。 */
function placeAdjacent(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string
): TacticalBattle {
  return {
    ...battle,
    units: {
      ...battle.units,
      [attackerId]: { ...battle.units[attackerId], col: 7, row: 5 },
      [defenderId]: { ...battle.units[defenderId], col: 8, row: 5 },
    },
  };
}

describe('Post-battle write-back', () => {
  it('survivors keep remaining HP as strength, the dead are removed, retreated kept', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    expect('error' in session).toBe(false);
    if ('error' in session) return;
    let battle = placeAdjacent(session.battle, attacker.id, defender.id);
    // 攻方打殘守方（不打死），守方撤退
    const hurt = attackTacticalUnit(battle, attacker.id, defender.id);
    expect(hurt.ok).toBe(true);
    battle = hurt.battle;
    const defenderHp = battle.units[defender.id].hp;
    expect(defenderHp).toBeLessThan(defender.strength);
    const retreated = endTacticalRound(battle);
    battle = retreated;
    const { state: next, summary } = applyBattleResultToState(state, battle);
    expect(next.units[attacker.id].strength).toBe(battle.units[attacker.id].hp);
    expect(next.units[attacker.id].ap).toBe(0);
    expect(next.units[defender.id].strength).toBe(defenderHp);
    expect(summary.survivorUpdates.length).toBe(2);
    expect(summary.killedUnitNames).toEqual([]);
    // Phase 3B-26：完整戰報標題排在編年史最上方，舊的勝負條目仍在下方
    expect(next.logs[0].text).toMatch(/【戰報】野戰：未分勝負/);
    expect(next.logs.some((l) => /戰術戰場/.test(l.text))).toBe(true);
  });

  it('L20：軍團戰後回寫同步部曲傷兵與士氣（與大會戰一致）', () => {
    const { state: base, attacker, defender } = adjacentWorldState();
    // 把攻方換成軍團：3 部曲 500/300/200（既有傷兵 10/5/0、士氣皆 80），總兵 1000。
    const leader = attacker.generalId!;
    const corpsState: GameState = {
      ...base,
      units: {
        ...base.units,
        [attacker.id]: {
          ...attacker,
          strength: 1000,
          armyCorps: {
            commanderId: leader,
            transportShips: 0,
            synergies: [],
            cpMax: 8,
            cpRegen: 3,
            bottleneckUnitType: 'siege_trebuchet',
            divisions: [
              {
                slot: 'commander',
                generalId: leader,
                unitType: 'mongol_light_cav',
                soldiers: 500,
                maxSoldiers: 5000,
                wounded: 10,
                morale: 80,
                equipped: { horses: 500, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
              },
              {
                slot: 'vanguard',
                generalId: leader,
                unitType: 'mongol_light_cav',
                soldiers: 300,
                maxSoldiers: 5000,
                wounded: 5,
                morale: 80,
                equipped: { horses: 300, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
              },
              {
                slot: 'rear',
                generalId: leader,
                unitType: 'mongol_light_cav',
                soldiers: 200,
                maxSoldiers: 5000,
                wounded: 0,
                morale: 80,
                equipped: { horses: 200, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
              },
            ],
          },
        },
      },
    };
    const session = createBattleSession(corpsState, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    let battle = placeAdjacent(session.battle, attacker.id, defender.id);
    // 戰後殘 700（損失 300）、士氣 65。
    battle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
      units: {
        ...battle.units,
        [attacker.id]: { ...battle.units[attacker.id], hp: 700, morale: 65 },
      },
    };
    const { state: next } = applyBattleResultToState(corpsState, battle);
    const corps = next.units[attacker.id]!;
    expect(corps.strength).toBe(700);
    const divs = corps.armyCorps!.divisions;
    // 兵力按占比 5:3:2 → 350/210/140；士氣皆取戰場殘值 65。
    expect(divs.map((d) => d.soldiers)).toEqual([350, 210, 140]);
    expect(divs.map((d) => d.morale)).toEqual([65, 65, 65]);
    // 傷兵：損失 300 × 40% = 120，按占比 60/36/24 累加到既有傷兵上。
    expect(divs.map((d) => d.wounded)).toEqual([70, 41, 24]);
  });

  it('killed units are removed from the world state', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    let battle = placeAdjacent(session.battle, attacker.id, defender.id);
    // 守方 HP 設為 1，一擊必殺（非主將，不觸發俘虜）
    battle = {
      ...battle,
      units: {
        ...battle.units,
        [defender.id]: { ...battle.units[defender.id], hp: 1, maxHp: 1, isCommander: false },
      },
    };
    const killed = attackTacticalUnit(battle, attacker.id, defender.id);
    expect(killed.ok).toBe(true);
    expect(killed.battle.units[defender.id].hp).toBe(0);
    const { state: next, summary } = applyBattleResultToState(state, killed.battle);
    expect(next.units[defender.id]).toBeUndefined();
    expect(summary.killedUnitNames).toContain(defender.name);
    expect(next.units[attacker.id]).toBeDefined();
  });

  it('captive choices: ransom gains 300 gold, recruit joins winner at loyalty 70, execute kills the general', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    // 守方主將 HP 設為 1，一擊俘獲
    let battle = placeAdjacent(session.battle, attacker.id, defender.id);
    battle = {
      ...battle,
      units: {
        ...battle.units,
        [defender.id]: { ...battle.units[defender.id], hp: 1, maxHp: 1 },
      },
    };
    const killed = attackTacticalUnit(battle, attacker.id, defender.id);
    expect(killed.battle.phase).toBe('attacker_won');
    expect(killed.battle.capturedCommanderIds).toEqual([defender.id]);
    battle = killed.battle;
    const captiveGeneralId = defender.generalId!;
    const goldBefore = state.factions['mongol'].gold;

    const ransomed = applyBattleResultToState(state, battle, { captiveChoices: { [defender.id]: 'ransom' } });
    expect(ransomed.state.factions['mongol'].gold).toBe(goldBefore + 300);
    expect(ransomed.summary.goldGained).toBe(300);
    expect(ransomed.summary.captiveOutcomes.join('')).toMatch(/贖回/);

    const recruited = applyBattleResultToState(state, battle, { captiveChoices: { [defender.id]: 'recruit' } });
    const gen = recruited.state.generals[captiveGeneralId];
    expect(gen.factionId).toBe('mongol');
    expect(gen.loyalty).toBe(70);
    expect(gen.status).toBe('active');
    expect(recruited.summary.captiveOutcomes.join('')).toMatch(/登庸/);

    const executed = applyBattleResultToState(state, battle, { captiveChoices: { [defender.id]: 'execute' } });
    expect(executed.state.generals[captiveGeneralId].status).toBe('deceased');
    expect(executed.summary.captiveOutcomes.join('')).toMatch(/處決/);

    const released = applyBattleResultToState(state, battle, { captiveChoices: { [defender.id]: 'release' } });
    expect(released.state.generals[captiveGeneralId].status).toBe('active');
    expect(released.state.generals[captiveGeneralId].factionId).toBe('song');
    expect(released.summary.captiveOutcomes.join('')).toMatch(/釋放/);
  });

  it('looted treasure moves from the captive to the winning commander', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    const captiveGeneralId = defender.generalId;
    // 被俘武將身上放一件寶物
    const treasureId = Object.keys(state.treasures)[0];
    const withTreasure: GameState = {
      ...state,
      generals: captiveGeneralId
        ? {
            ...state.generals,
            [captiveGeneralId]: {
              ...state.generals[captiveGeneralId],
              treasureIds: [treasureId],
            },
          }
        : state.generals,
      treasures: {
        ...state.treasures,
        [treasureId]: {
          ...state.treasures[treasureId],
          ownerGeneralId: captiveGeneralId ?? null,
        },
      },
    };
    let battle = placeAdjacent(session.battle, attacker.id, defender.id);
    battle = {
      ...battle,
      units: {
        ...battle.units,
        [defender.id]: {
          ...battle.units[defender.id],
          hp: 1,
          maxHp: 1,
          treasureIds: [treasureId],
        },
      },
    };
    const killed = attackTacticalUnit(battle, attacker.id, defender.id);
    expect(killed.battle.capturedCommanderIds).toEqual([defender.id]);
    const { state: next, summary } = applyBattleResultToState(withTreasure, killed.battle, {
      captiveChoices: { [defender.id]: 'ransom' },
      lootedTreasureId: treasureId,
    });
    expect(summary.lootedTreasureName).toBe(withTreasure.treasures[treasureId].name);
    expect(next.treasures[treasureId].ownerGeneralId).toBe(attacker.generalId ?? null);
    if (captiveGeneralId) {
      expect(next.generals[captiveGeneralId].treasureIds).not.toContain(treasureId);
    }
  });

  it('winner-side commander captured mid-battle is rescued, not settled as a captive', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    // 勝方主將中途被俘（引擎 capturedCommanderIds 指向攻方主將），但攻方最終獲勝
    const battle: TacticalBattle = {
      ...session.battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
      capturedCommanderIds: [attacker.id],
      units: {
        ...session.battle.units,
        [attacker.id]: { ...session.battle.units[attacker.id], hp: 0 },
      },
    };
    const { state: next, summary } = applyBattleResultToState(state, battle, {
      captiveChoices: { [attacker.id]: 'ransom' },
      lootedTreasureId: null,
    });
    expect(summary.captiveOutcomes).toEqual([]);
    expect(summary.goldGained).toBe(0);
    expect(summary.lootedTreasureName).toBeNull();
    expect(summary.notes.join('')).toMatch(/救回/);
    // 勝方主將本人不受處置（仍為現役、仍屬蒙古），其部隊按陣亡刪除
    expect(next.generals[attacker.generalId!].status).toBe('active');
    expect(next.generals[attacker.generalId!].factionId).toBe('mongol');
    expect(next.units[attacker.id]).toBeUndefined();
  });

  it('12-round limit still writes back (defender wins by holding out)', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    let battle = session.battle;
    for (let i = 0; i < 12; i++) battle = endTacticalRound(battle);
    expect(battle.phase).toBe('defender_won');
    const { state: next, summary } = applyBattleResultToState(state, battle);
    expect(summary.winnerFactionId).toBe('song');
    expect(next.units[attacker.id]).toBeDefined();
    expect(next.units[defender.id]).toBeDefined();
  });

  it('recruitUnit-created combat units can enter a battle (leader assigned)', () => {
    const state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const city = Object.values(state.cities).find((c) => c.factionId === 'mongol')!;
    const idle = findIdleGeneralsAtCity(state, city.id);
    expect(idle.length).toBeGreaterThan(0);
    const res = recruitUnit(state, city.id, 'mongol_light_cav', idle[0].id);
    expect(res.ok).toBe(true);
    const newUnit = Object.values(res.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'mongol_light_cav' && u.id !== undefined && u.generalId === idle[0].id
    );
    expect(newUnit).toBeDefined();
  });
});
