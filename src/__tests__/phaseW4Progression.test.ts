import { describe, expect, it } from 'vitest';
import { detectArmySynergies } from '../engine/armyCorps';
import { createInitialGameState, moveUnit } from '../engine/gameEngine';
import {
  applyGrandBattleResultToState,
  buildEngagementPreview,
  createGrandBattle,
  executeFatedDuel,
  type GrandBattleState,
} from '../engine/grandBattle';
import {
  applyBattleMasteryToState,
  MASTERY_THRESHOLDS,
  MAX_ACQUIRED_TRAITS,
  MAX_EXP_PER_BATTLE,
  MAX_STAT_GROWTH,
  processWarProgressionTurn,
  reconcileNemesisOnRecruit,
  recordBattleClashRivalry,
  recordConsortTheftFeud,
  recordGeneralExecutionFeud,
  seedHistoricalNemeses,
} from '../engine/warProgression';
import type { GameState, Unit } from '../types/game';
import { hexKey } from '../utils/hex';

function makeBaseState(): GameState {
  const s = createInitialGameState('mongol', 'style_a');
  const mongolCity = Object.values(s.cities).find((c) => c.factionId === 'mongol')!;
  const enemyFaction = Object.keys(s.factions).find((f) => f !== 'mongol')!;
  const enemyCity = Object.values(s.cities).find((c) => c.factionId === enemyFaction)!;
  const mGens = Object.values(s.generals).filter((g) => g.factionId === 'mongol');
  const eGens = Object.values(s.generals).filter((g) => g.factionId === enemyFaction);

  const tiles = { ...s.tiles };
  for (let r = mongolCity.row - 2; r <= mongolCity.row + 2; r++) {
    for (let c = mongolCity.col - 2; c <= mongolCity.col + 2; c++) {
      const k = hexKey(c, r);
      if (tiles[k]) tiles[k] = { ...tiles[k], terrain: 'plains', hasRiver: false };
    }
  }

  const units: Record<string, Unit> = {
    atk_u: {
      id: 'atk_u',
      name: '蒙古主力',
      type: 'kheshig_guard',
      factionId: 'mongol',
      homeCityId: mongolCity.id,
      generalId: mGens[0].id,
      col: mongolCity.col,
      row: mongolCity.row,
      strength: 3000,
      ap: 5,
      maxAp: 5,
      armyCorps: {
        commanderId: mGens[0].id,
        strategistId: mGens[1]?.id ?? null,
        transportShips: 0,
        cpMax: 6,
        cpRegen: 2,
        bottleneckUnitType: 'kheshig_guard',
        synergies: [],
        divisions: [
          {
            slot: 'commander',
            generalId: mGens[0].id,
            unitType: 'kheshig_guard',
            soldiers: 3000,
            maxSoldiers: 5000,
            wounded: 0,
            morale: 100,
            equipped: { horses: 3000, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
          },
        ],
      },
    },
    def_u: {
      id: 'def_u',
      name: '敵方主力',
      type: 'chinese_heavy_inf',
      factionId: enemyFaction,
      homeCityId: enemyCity.id,
      generalId: eGens[0].id,
      col: mongolCity.col + 1,
      row: mongolCity.row,
      strength: 3000,
      ap: 4,
      maxAp: 4,
      armyCorps: {
        commanderId: eGens[0].id,
        strategistId: null,
        transportShips: 0,
        cpMax: 3,
        cpRegen: 1,
        bottleneckUnitType: 'chinese_heavy_inf',
        synergies: [],
        divisions: [
          {
            slot: 'commander',
            generalId: eGens[0].id,
            unitType: 'chinese_heavy_inf',
            soldiers: 3000,
            maxSoldiers: 5000,
            wounded: 0,
            morale: 100,
            equipped: { horses: 0, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
          },
        ],
      },
    },
  };

  return {
    ...s,
    tiles,
    units,
    factions: {
      ...s.factions,
      mongol: { ...s.factions.mongol, food: 5000 },
      [enemyFaction]: { ...s.factions[enemyFaction], food: 5000 },
    },
  };
}

describe('Phase W4 — 對峙延續、傷兵康復、實戰養成與宿敵系統', () => {
  it('15 回合對峙鎖定部隊並保留城牆殘血與焦土，下一戰場自動繼承', () => {
    const state = makeBaseState();
    const preview = buildEngagementPreview(state, 'atk_u', 'def_u', { seed: 55 });
    expect(preview).not.toBeNull();
    const battle = createGrandBattle(state, preview!, 55);

    // 模擬 15 回合平手＋一格燃燒焦土
    const cells = battle.cells.map((r) => r.slice());
    cells[7][10] = { ...cells[7][10], fireTurns: 2 };
    const stalemate: GrandBattleState = {
      ...battle,
      cells,
      phase: 'stalemate',
      winnerFactionId: null,
      granaryBurned: true,
      endReason: '15 回合未分勝負',
    };

    const { state: lockedState, summary } = applyGrandBattleResultToState(state, stalemate);
    expect(summary.stalemateLocked).toBe(true);
    expect(lockedState.units.atk_u.lockedEngagementId).toBeTruthy();

    // 鎖定狀態下不可自由移走
    const mv = moveUnit(lockedState, 'atk_u', lockedState.units.atk_u.col - 1, lockedState.units.atk_u.row);
    expect(mv.ok).toBe(false);
    expect(mv.error).toContain('對峙');

    // 下一場同座標戰鬥延續殘跡（granaryBurned 與焦土火格）
    const nextPreview = buildEngagementPreview(lockedState, 'atk_u', 'def_u', { seed: 56 });
    const nextBattle = createGrandBattle(lockedState, nextPreview!, 56);
    expect(nextBattle.lockedEngagementId).toBeTruthy();
    expect(nextBattle.granaryBurned).toBe(true);
    expect(nextBattle.cells[7][10].fireTurns).toBe(1);
  });

  it('慘勝強制退卻 2 格與重創混亂；全殲吸收敗方 30% 傷兵', () => {
    const state = makeBaseState();
    const preview = buildEngagementPreview(state, 'atk_u', 'def_u', { seed: 12 });
    const battle = createGrandBattle(state, preview!, 12);

    // 1. 小勝：敗方仍有兵力存活 → 退 2 格＋shakenUntilTurn
    const minorWin: GrandBattleState = {
      ...battle,
      phase: 'victory',
      winnerFactionId: 'mongol',
      endReason: '守方潰退',
    };
    const r1 = applyGrandBattleResultToState(state, minorWin);
    expect(r1.summary.forcedRetreatUnitNames).toContain('敵方主力');
    expect(r1.state.units.def_u.shakenUntilTurn).toBeGreaterThan(state.turn);

    // 2. 全殲：敗方所有兵力歸 0，傷兵 1000 → 勝方母城倉庫吸收 300 傷兵
    const defId = Object.values(battle.units).find((u) => u.factionId !== 'mongol')!.id;
    const totalWin: GrandBattleState = {
      ...battle,
      phase: 'victory',
      winnerFactionId: 'mongol',
      stats: { ...battle.stats, defenderWounded: 1000 },
      units: {
        ...battle.units,
        [defId]: { ...battle.units[defId], soldiers: 0, wounded: 1000 },
      },
    };
    const prevWhSoldiers = state.cities[state.units.atk_u.homeCityId].warehouse?.soldiers ?? 0;
    const r2 = applyGrandBattleResultToState(state, totalWin);
    expect(r2.summary.absorbedWounded).toBe(300);
    expect(r2.state.units.def_u).toBeUndefined();
    const nextWhSoldiers = r2.state.cities[state.units.atk_u.homeCityId].warehouse?.soldiers ?? 0;
    expect(nextWhSoldiers).toBe(prevWhSoldiers + 300);
  });

  it('駐城或鄰城每半月恢復 25%–40% 傷兵', () => {
    const state = makeBaseState();
    const woundedState: GameState = {
      ...state,
      units: {
        ...state.units,
        atk_u: {
          ...state.units.atk_u,
          strength: 2000,
          armyCorps: {
            ...state.units.atk_u.armyCorps!,
            divisions: [
              {
                ...state.units.atk_u.armyCorps!.divisions[0],
                soldiers: 2000,
                wounded: 1000,
              },
            ],
          },
        },
      },
    };
    const after = processWarProgressionTurn(woundedState);
    const div = after.units.atk_u.armyCorps!.divisions[0];
    expect(div.wounded).toBeLessThan(1000);
    expect(div.soldiers).toBeGreaterThan(2000);
    const healed = div.soldiers - 2000;
    expect(healed).toBeGreaterThanOrEqual(250);
    expect(healed).toBeLessThanOrEqual(400);
  });

  it('實戰養成：適性 C→B→A→S（S 需決戰勝績）、單場上限 +8、後天特性上限 3、四維 +8', () => {
    const state = makeBaseState();
    const gen = Object.values(state.generals).find((g) => g.factionId === 'mongol')!;
    let cur: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [gen.id]: {
          ...gen,
          combat: 80,
          aptitudes: { ...gen.aptitudes, naval: 'C' },
          combatMastery: {
            exp: { cavalry: 0, archery: 0, infantry: 0, siege: 0, naval: 50 },
            decisiveWins: 0,
            acquiredTraits: [],
            statGrowth: { leadership: 0, combat: 0, intellect: 0 },
            clashesWith: {},
          },
        },
      },
    };

    // 單場上限 MAX_EXP_PER_BATTLE (=8)
    const r1 = applyBattleMasteryToState(cur, {
      [gen.id]: {
        category: 'naval',
        rawExp: 20,
        attackCount: 1,
        chargeCount: 0,
        defenseCount: 0,
        siegeCount: 0,
        tacticCount: 0,
        navalCount: 1,
        decisiveWin: false,
      },
    });
    expect(r1.state.generals[gen.id].combatMastery!.exp.naval).toBe(50 + MAX_EXP_PER_BATTLE);
    expect(r1.state.generals[gen.id].combatMastery!.acquiredTraits).toContain('wave_rider');
    expect(r1.state.generals[gen.id].combatMastery!.acquiredTraits.length).toBeLessThanOrEqual(
      MAX_ACQUIRED_TRAITS
    );

    // 測試 A→S 門檻（需 decisiveWins >= 1）
    const readyA: GameState = {
      ...cur,
      generals: {
        ...cur.generals,
        [gen.id]: {
          ...cur.generals[gen.id],
          aptitudes: { ...gen.aptitudes, naval: 'A' },
          combatMastery: {
            ...cur.generals[gen.id].combatMastery!,
            exp: { cavalry: 0, archery: 0, infantry: 0, siege: 0, naval: MASTERY_THRESHOLDS.S - 2 },
            decisiveWins: 0,
          },
        },
      },
    };
    const rNoWin = applyBattleMasteryToState(readyA, {
      [gen.id]: {
        category: 'naval',
        rawExp: 5,
        attackCount: 0,
        chargeCount: 0,
        defenseCount: 0,
        siegeCount: 0,
        tacticCount: 0,
        navalCount: 1,
        decisiveWin: false,
      },
    });
    expect(rNoWin.state.generals[gen.id].aptitudes.naval).toBe('A');
    const rWithWin = applyBattleMasteryToState(rNoWin.state, {
      [gen.id]: {
        category: 'naval',
        rawExp: 2,
        attackCount: 0,
        chargeCount: 0,
        defenseCount: 0,
        siegeCount: 0,
        tacticCount: 0,
        navalCount: 1,
        decisiveWin: true,
      },
    });
    expect(rWithWin.state.generals[gen.id].aptitudes.naval).toBe('S');

    // 四維磨練上限 MAX_STAT_GROWTH (=8)
    const maxed: GameState = {
      ...cur,
      generals: {
        ...cur.generals,
        [gen.id]: {
          ...cur.generals[gen.id],
          leadership: 80,
          combatMastery: {
            ...cur.generals[gen.id].combatMastery!,
            statGrowth: { leadership: MAX_STAT_GROWTH, combat: MAX_STAT_GROWTH, intellect: MAX_STAT_GROWTH },
          },
        },
      },
    };
    const rMax = applyBattleMasteryToState(maxed, {
      [gen.id]: {
        category: 'naval',
        rawExp: 6,
        attackCount: 2,
        chargeCount: 0,
        defenseCount: 0,
        siegeCount: 0,
        tacticCount: 0,
        navalCount: 1,
        decisiveWin: true,
      },
    });
    expect(rMax.state.generals[gen.id].leadership).toBe(80);
  });

  it('宿敵系統：史實結仇、殺父世仇、奪妻之恨、2 次交手勁敵、招降「不打不相識」羈絆與宿命單挑', () => {
    const state = makeBaseState();
    const seeded = seedHistoricalNemeses(state.generals, 1206);
    const temujin = Object.values(seeded).find((g) => g.name === '成吉思汗' || g.name === '鐵木真');
    const jamukha = Object.values(seeded).find((g) => g.name === '札木合');
    if (temujin && jamukha) {
      expect(temujin.nemeses?.some((n) => n.targetGeneralId === jamukha.id)).toBe(true);
    }

    const mGens = Object.values(state.generals).filter((g) => g.factionId === 'mongol');
    const eFaction = Object.keys(state.factions).find((f) => f !== 'mongol')!;
    const eGens = Object.values(state.generals).filter((g) => g.factionId === eFaction);
    const father = eGens[0];
    const son = eGens[1];
    const thief = mGens[0];

    // 殺父之仇（跨代世仇）
    const withSon: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [son.id]: { ...son, fatherId: father.id, status: 'active' },
      },
    };
    const afterExec = recordGeneralExecutionFeud(withSon, father.id, 'mongol');
    expect(afterExec.generals[son.id].nemeses?.some((n) => n.kind === 'cross_gen')).toBe(true);

    // 奪妻之恨
    const afterTheft = recordConsortTheftFeud(state, father.id, thief.id);
    expect(afterTheft.generals[father.id].nemeses?.some((n) => n.kind === 'consort_theft')).toBe(true);

    // 交手 2 次結為沙場勁敵
    const c1 = recordBattleClashRivalry(state, [[thief.id, father.id]]);
    expect(c1.notes.length).toBe(0);
    const c2 = recordBattleClashRivalry(c1.state, [[thief.id, father.id]]);
    expect(c2.state.generals[thief.id].nemeses?.some((n) => n.kind === 'rival')).toBe(true);

    // 招降宿敵 → 不打不相識並觸發軍團羈絆
    const recruitedState: GameState = {
      ...c2.state,
      generals: {
        ...c2.state.generals,
        [father.id]: { ...c2.state.generals[father.id], factionId: 'mongol' },
      },
    };
    const rec = reconcileNemesisOnRecruit(recruitedState, father.id, 'mongol');
    expect(rec.notes[0]).toContain('不打不相識');
    const syns = detectArmySynergies(rec.state, [thief.id, father.id]);
    expect(syns.some((s) => s.kind === 'reconciled' && s.label === '不打不相識')).toBe(true);

    // 宿命單挑
    const preview = buildEngagementPreview(rec.state, 'atk_u', 'def_u', { seed: 33 });
    const battle = createGrandBattle(rec.state, preview!, 33);
    const atk = Object.values(battle.units).find((u) => u.factionId === 'mongol')!;
    const def = Object.values(battle.units).find((u) => u.factionId !== 'mongol')!;
    const adj: GrandBattleState = {
      ...battle,
      units: {
        ...battle.units,
        [atk.id]: { ...atk, col: 9, row: 7 },
        [def.id]: { ...def, col: 10, row: 7 },
      },
    };
    const duelRes = executeFatedDuel(adj, atk.id, def.id);
    expect(duelRes.ok).toBe(true);
    expect(duelRes.winnerName).toBeTruthy();
  });
});
