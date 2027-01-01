import { describe, expect, it } from 'vitest';
import { CITY_SEEDS } from '../data/eurasiaMap';
import { resolveRegionalSpecialty, SPECIALTIES, SPECIALTY_ORDER } from '../data/trade';
import { formArmyCorps, tryFormAiArmyCorps } from '../engine/armyCorps';
import {
  captureCity,
  createInitialGameState,
  endTurn,
  getExpectedCityScaleForPopulation,
  relationKey,
} from '../engine/gameEngine';
import { evaluateHistoricalEvents } from '../engine/historicalEvents';
import { applyBattleResultToState } from '../engine/tacticalBattleSession';
import {
  applyGrandBattleResultToState,
  attackGrandStructure,
  attackGrandUnit,
  buildEngagementPreview,
  collectGrandBattleCaptives,
  createGrandBattle,
  endGrandSideTurn,
  executeFatedDuel,
  executeGrandTactic,
  GRAND_COLS,
  GRAND_ROWS,
  type GrandBattleState,
} from '../engine/grandBattle';
import { ensureCityWarehouse, previewMilitaryOrder } from '../engine/militaryLogistics';
import {
  applyBattleMasteryToState,
  MAX_EXP_PER_BATTLE,
} from '../engine/warProgression';
import type { GameState, TerrainType, Unit } from '../types/game';

function makeBattleReadyState(): {
  state: GameState;
  atkGenId: string;
  defGenId: string;
} {
  let state = createInitialGameState('mongol');
  const k = state.cities.karakorum;
  const z = state.cities.zhongdu;
  const atkGen = Object.values(state.generals).find(
    (g) => g.factionId === 'mongol' && g.status === 'active' && g.cityId === k.id && !g.isRuler
  )!;
  const defGen = Object.values(state.generals).find(
    (g) => g.factionId === 'jin' && g.status === 'active' && g.cityId === z.id && !g.isRuler
  )!;

  state = {
    ...state,
    factions: {
      ...state.factions,
      mongol: { ...state.factions.mongol, gold: 50000, food: 50000 },
      jin: { ...state.factions.jin, gold: 50000, food: 50000 },
    },
    relations: {
      ...state.relations,
      [relationKey('jin', 'mongol')]: { value: -50, status: 'war' },
    },
    cities: {
      ...state.cities,
      karakorum: {
        ...k,
        warehouse: {
          soldiers: 30000,
          horses: 30000,
          elephants: 0,
          bows: 20000,
          siegeEngines: 20,
          warships: 0,
          specialties: {},
        },
      },
      zhongdu: {
        ...z,
        warehouse: {
          soldiers: 30000,
          horses: 30000,
          elephants: 0,
          bows: 20000,
          siegeEngines: 20,
          warships: 0,
          specialties: {},
        },
      },
    },
    units: {
      ...state.units,
      atk_u: {
        id: 'atk_u',
        name: '蒙古主力',
        type: 'kheshig_guard',
        factionId: 'mongol',
        generalId: atkGen.id,
        homeCityId: k.id,
        col: k.col + 1,
        row: k.row,
        ap: 6,
        maxAp: 6,
        strength: 5000,
        armyCorps: {
          commanderId: atkGen.id,
          strategistId: null,
          divisions: [
            {
              slot: 'commander',
              generalId: atkGen.id,
              unitType: 'kheshig_guard',
              soldiers: 5000,
              maxSoldiers: 5500,
              wounded: 0,
              morale: 100,
              equipped: { horses: 5000, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
            },
          ],
          transportShips: 0,
          synergies: [],
          cpMax: 6,
          cpRegen: 2,
          bottleneckUnitType: 'kheshig_guard',
        },
      } as Unit,
      def_u: {
        id: 'def_u',
        name: '大金守軍',
        type: 'chinese_heavy_inf',
        factionId: 'jin',
        generalId: defGen.id,
        homeCityId: z.id,
        col: k.col + 2,
        row: k.row,
        ap: 5,
        maxAp: 5,
        strength: 4000,
        armyCorps: {
          commanderId: defGen.id,
          strategistId: null,
          divisions: [
            {
              slot: 'commander',
              generalId: defGen.id,
              unitType: 'chinese_heavy_inf',
              soldiers: 4000,
              maxSoldiers: 5000,
              wounded: 0,
              morale: 100,
              equipped: { horses: 0, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
            },
          ],
          transportShips: 0,
          synergies: [],
          cpMax: 4,
          cpRegen: 2,
          bottleneckUnitType: 'chinese_heavy_inf',
        },
      } as Unit,
    },
  };
  return { state, atkGenId: atkGen.id, defGenId: defGen.id };
}

describe('Sprint 2 R9 規格常數對齊', () => {
  it('常備兵上限為人口 18%', () => {
    const base = createInitialGameState('mongol');
    const k = base.cities.karakorum;
    const cap18 = Math.floor(k.population * 0.18);
    const idle = Object.values(base.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.cityId === k.id && !g.isRuler
    )!;
    const atOldCap: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 50000, food: 50000 },
      },
      cities: {
        ...base.cities,
        karakorum: {
          ...k,
          warehouse: { ...ensureCityWarehouse(k), soldiers: Math.floor(k.population * 0.12) },
        },
      },
    };
    expect(previewMilitaryOrder(atOldCap, k.id, 'conscript', idle.id).allowed).toBe(true);

    const atNewCap: GameState = {
      ...atOldCap,
      cities: {
        ...atOldCap.cities,
        karakorum: {
          ...atOldCap.cities.karakorum,
          warehouse: { ...ensureCityWarehouse(k), soldiers: cap18 },
        },
      },
    };
    const denied = previewMilitaryOrder(atNewCap, k.id, 'conscript', idle.id);
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toContain('18%');
  });

  it('部曲最小兵力為 1,000 人', () => {
    const { state, atkGenId } = makeBattleReadyState();
    const idleGen = Object.values(state.generals).find(
      (g) =>
        g.factionId === 'mongol' &&
        g.status === 'active' &&
        g.cityId === 'karakorum' &&
        !g.isRuler &&
        g.id !== atkGenId &&
        state.cities.karakorum.governorGeneralId !== g.id &&
        state.factions.mongol.advisorGeneralId !== g.id
    )!;
    const res = formArmyCorps(state, {
      cityId: 'karakorum',
      commander: { generalId: idleGen.id, unitType: 'mongol_light_cav', soldiers: 900 },
      divisions: [],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('1,000');
  });

  it('宿敵單場歷練上限亦為 MAX_EXP_PER_BATTLE (8)', () => {
    const { state, atkGenId } = makeBattleReadyState();
    const before = state.generals[atkGenId].combatMastery?.exp.cavalry ?? 0;
    const res = applyBattleMasteryToState(state, {
      [atkGenId]: {
        category: 'cavalry',
        rawExp: 20,
        attackCount: 1,
        chargeCount: 0,
        defenseCount: 0,
        siegeCount: 0,
        tacticCount: 0,
        navalCount: 0,
        decisiveWin: false,
        nemesisBonus: true,
      },
    });
    expect(res.state.generals[atkGenId].combatMastery!.exp.cavalry).toBe(before + MAX_EXP_PER_BATTLE);
    expect(MAX_EXP_PER_BATTLE).toBe(8);
  });
});

describe('Sprint 2 M6 AI 正規軍團編組', () => {
  it('tryFormAiArmyCorps 正確扣減保留裝備且成功編組', () => {
    let state = createInitialGameState('mongol');
    const k = state.cities.karakorum;
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 50000, food: 50000 },
      },
      cities: {
        ...state.cities,
        karakorum: {
          ...k,
          warehouse: {
            soldiers: 12000,
            horses: 8000,
            elephants: 0,
            bows: 4000,
            siegeEngines: 10,
            warships: 0,
            specialties: {},
          },
        },
      },
    };
    const after = tryFormAiArmyCorps(state, 'mongol', 'karakorum');
    const corpsUnits = Object.values(after.units).filter(
      (u) => u.factionId === 'mongol' && Boolean(u.armyCorps)
    );
    expect(corpsUnits.length).toBeGreaterThanOrEqual(1);
    expect(corpsUnits[0].armyCorps!.divisions.length).toBeGreaterThanOrEqual(2);
  });

  it('AI 在交戰狀態下於 endTurn 主動組建軍團', () => {
    let state = createInitialGameState('mongol');
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 20000, food: 20000 },
      },
      relations: {
        ...state.relations,
        [relationKey('jin', 'song')]: { value: -50, status: 'war' },
      },
    };
    const after = endTurn(state);
    const jinCorps = Object.values(after.units).filter(
      (u) => u.factionId === 'jin' && Boolean(u.armyCorps)
    );
    expect(jinCorps.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Sprint 2 大戰場 H2/H3/M1/M2', () => {
  it('H2: executeFatedDuel 驗證友軍/主將/AP、平手與生擒', () => {
    const { state } = makeBattleReadyState();
    const preview = buildEngagementPreview(state, 'atk_u', 'def_u', { seed: 42 })!;
    const battle = createGrandBattle(state, preview, 42);
    const atk = Object.values(battle.units).find((u) => u.factionId === 'mongol')!;
    const def = Object.values(battle.units).find((u) => u.factionId === 'jin')!;

    // 友軍拒絕
    expect(executeFatedDuel(battle, atk.id, atk.id).ok).toBe(false);
    // 非主將拒絕
    const nonCmd = { ...battle, units: { ...battle.units, [def.id]: { ...def, isCommander: false } } };
    expect(executeFatedDuel(nonCmd, atk.id, def.id).ok).toBe(false);
    // AP 不足拒絕
    const lowAp = {
      ...battle,
      units: {
        ...battle.units,
        [atk.id]: { ...atk, col: 9, row: 7, ap: 1 },
        [def.id]: { ...def, col: 10, row: 7 },
      },
    };
    expect(executeFatedDuel(lowAp, atk.id, def.id).ok).toBe(false);

    // 正常單挑扣 2 AP
    const adj: GrandBattleState = {
      ...battle,
      units: {
        ...battle.units,
        [atk.id]: { ...atk, col: 9, row: 7, ap: 6 },
        [def.id]: { ...def, col: 10, row: 7 },
      },
    };
    const res = executeFatedDuel(adj, atk.id, def.id);
    expect(res.ok).toBe(true);
    expect(res.battle.units[atk.id].ap).toBe(4);
    expect(res.battle.units[atk.id].acted).toBe(true);

    // 尋得平手種子（分數差 <= 0.5）
    const equalBase: GrandBattleState = {
      ...adj,
      units: {
        ...adj.units,
        [atk.id]: { ...adj.units[atk.id], combat: 80, leadership: 80, acquiredTraits: [] },
        [def.id]: { ...adj.units[def.id], combat: 80, leadership: 80, acquiredTraits: [] },
      },
    };
    let sawTie = false;
    for (let s = 1; s <= 200; s++) {
      const r = executeFatedDuel({ ...equalBase, rngState: s }, atk.id, def.id);
      if (r.ok && r.tied) {
        sawTie = true;
        break;
      }
    }
    expect(sawTie).toBe(true);
  });

  it('H3: 戰勝俘虜四選一（登庸／贖金+300／釋放／處決）且非俘虜不入 capturedGeneralNames', () => {
    const { state, defGenId } = makeBattleReadyState();
    const preview = buildEngagementPreview(state, 'atk_u', 'def_u', { seed: 7 })!;
    const battle = createGrandBattle(state, preview, 7);
    const defUnit = Object.values(battle.units).find((u) => u.factionId === 'jin')!;

    // 模擬全滅敵方部曲
    const wipedVictory: GrandBattleState = {
      ...battle,
      phase: 'victory',
      winnerFactionId: 'mongol',
      units: {
        ...battle.units,
        [defUnit.id]: { ...defUnit, soldiers: 0, wounded: 500 },
      },
    };

    const caps = collectGrandBattleCaptives(wipedVictory);
    expect(caps.some((c) => c.generalId === defGenId)).toBe(true);

    // 1. 登庸
    const rec = applyGrandBattleResultToState(state, wipedVictory, {
      captiveChoices: { [defGenId]: 'recruit' },
    });
    expect(rec.state.generals[defGenId].factionId).toBe('mongol');
    expect(rec.summary.capturedGeneralNames).toContain(state.generals[defGenId].name);

    // 2. 贖金 +300
    const goldBefore = state.factions.mongol.gold;
    const ran = applyGrandBattleResultToState(state, wipedVictory, {
      captiveChoices: { [defGenId]: 'ransom' },
    });
    expect(ran.state.factions.mongol.gold).toBe(goldBefore + 300);
    expect(ran.summary.goldGained).toBe(300);

    // 3. 釋放
    const rel = applyGrandBattleResultToState(state, wipedVictory, {
      captiveChoices: { [defGenId]: 'release' },
    });
    expect(rel.state.generals[defGenId].factionId).toBe('jin');

    // 4. 處決
    const exe = applyGrandBattleResultToState(state, wipedVictory, {
      captiveChoices: { [defGenId]: 'execute' },
    });
    expect(exe.state.generals[defGenId].status).toBe('deceased');
  });

  it('M1: 築城特技僅修復未破城牆 10% maxHp（不修城門／箭塔），保留高耐久尺度', () => {
    const { state } = makeBattleReadyState();
    const z = state.cities.zhongdu;
    let s = {
      ...state,
      units: {
        ...state.units,
        atk_u: { ...state.units.atk_u, col: z.col - 1, row: z.row },
        def_u: { ...state.units.def_u, col: z.col, row: z.row },
      },
    };
    const preview = buildEngagementPreview(s, 'atk_u', 'def_u', { seed: 11 })!;
    const battle = createGrandBattle(s, preview, 11);
    expect(battle.mode).toBe('siege');

    // 找一格完好城牆與一格城門，降血並給守軍築城特技
    let wallPos: { col: number; row: number } | null = null;
    let gatePos: { col: number; row: number } | null = null;
    for (let r = 0; r < GRAND_ROWS; r++) {
      for (let c = 0; c < GRAND_COLS; c++) {
        if (!wallPos && battle.cells[r][c].terrain === 'wall') wallPos = { col: c, row: r };
        if (!gatePos && battle.cells[r][c].terrain === 'gate') gatePos = { col: c, row: r };
      }
    }
    expect(wallPos).not.toBeNull();
    expect(gatePos).not.toBeNull();

    const wallMax = battle.cells[wallPos!.row][wallPos!.col].structureMaxHp;
    const gateMax = battle.cells[gatePos!.row][gatePos!.col].structureMaxHp;
    expect(wallMax).toBeGreaterThanOrEqual(1200);
    expect(gateMax).toBeGreaterThanOrEqual(1500);

    const cells = battle.cells.map((row) => row.map((c) => ({ ...c })));
    cells[wallPos!.row][wallPos!.col].structureHp = wallMax - 500;
    cells[gatePos!.row][gatePos!.col].structureHp = gateMax - 500;
    const defUnit = Object.values(battle.units).find((u) => u.factionId === 'jin')!;
    const primed: GrandBattleState = {
      ...battle,
      activeFactionId: 'jin',
      cells,
      units: {
        ...battle.units,
        [defUnit.id]: { ...defUnit, traits: ['築城'] },
      },
    };
    const next = endGrandSideTurn(primed);
    const repairedWall = next.cells[wallPos!.row][wallPos!.col].structureHp;
    const afterGate = next.cells[gatePos!.row][gatePos!.col].structureHp;
    expect(repairedWall).toBe(wallMax - 500 + Math.round(wallMax * 0.1));
    expect(afterGate).toBe(gateMax - 500);
  });

  it('M2: 友軍不可互攻、非 ongoing 不可攻城防、未進場援軍不保命、兩敗俱傷判對峙', () => {
    const { state } = makeBattleReadyState();
    const preview = buildEngagementPreview(state, 'atk_u', 'def_u', { seed: 9 })!;
    const battle = createGrandBattle(state, preview, 9);
    const atk = Object.values(battle.units).find((u) => u.factionId === 'mongol')!;
    const def = Object.values(battle.units).find((u) => u.factionId === 'jin')!;

    expect(attackGrandUnit(battle, atk.id, atk.id).ok).toBe(false);
    expect(attackGrandStructure({ ...battle, phase: 'victory' }, atk.id, 10, 7).ok).toBe(false);

    // 疑兵混亂使最後敵軍潰散 → 立即判定勝利（不被未進場援軍保命）
    const almostDone: GrandBattleState = {
      ...battle,
      reinforcements: [
        {
          unit: { ...def, id: 'reinf_1' },
          arriveRound: 6,
          entryDir: 'E',
          sourceUnitName: '援軍',
        },
      ],
      strategist: {
        ...battle.strategist,
        mongol: { ...battle.strategist.mongol, intellect: 95, cp: 8, maxCp: 8 },
        jin: { ...battle.strategist.jin, counterChance: 0 },
      },
      units: {
        ...battle.units,
        [def.id]: { ...def, morale: 5 },
      },
    };
    const tacticRes = executeGrandTactic(almostDone, 'mongol', 'confuse', { unitId: def.id });
    expect(tacticRes.ok).toBe(true);
    expect(tacticRes.battle.phase).toBe('victory');
    expect(tacticRes.battle.winnerFactionId).toBe('mongol');

    // 雙方全滅 → stalemate 而非偏向攻/守方
    const mutualWipe: GrandBattleState = {
      ...battle,
      units: {
        [atk.id]: { ...atk, soldiers: 0 },
        [def.id]: { ...def, soldiers: 0 },
      },
    };
    const afterRound = endGrandSideTurn({ ...mutualWipe, activeFactionId: 'jin' });
    expect(afterRound.phase).toBe('stalemate');
    expect(afterRound.winnerFactionId).toBeNull();
  });
});

describe('Sprint 2 特產清理與 3 項新文化特產', () => {
  it('全部 44 項特產皆無孤兒（可由初始都市、野地專區或新設都市取得）', () => {
    expect(SPECIALTY_ORDER.length).toBe(44);
    const state = createInitialGameState('mongol');
    const reachable = new Set<string>(CITY_SEEDS.map((c) => c.specialtyId));
    for (const t of Object.values(state.tiles)) {
      if (t.resourceSpecialtyId) reachable.add(t.resourceSpecialtyId);
    }
    const terrains: TerrainType[] = ['plains', 'steppe', 'forest', 'desert', 'hills', 'tundra', 'mountain'];
    for (let row = 0; row < 100; row++) {
      for (let col = 0; col < 240; col++) {
        for (const t of terrains) {
          reachable.add(resolveRegionalSpecialty(col, row, t, 240, 100));
        }
      }
    }
    const orphans = SPECIALTY_ORDER.filter((id) => !reachable.has(id));
    expect(orphans).toEqual([]);
  });

  it('3 項新特產與 9 座都市重分配正確生效', () => {
    expect(SPECIALTIES.nile_linen.name).toBe('尼羅河亞麻');
    expect(SPECIALTIES.norwegian_cod.name).toBe('挪威乾鱈');
    expect(SPECIALTIES.caucasian_wine.name).toBe('高加索葡萄酒');
    expect(SPECIALTIES.indian_gems.baseValue).toBe(220);
    expect(SPECIALTIES.indian_gems.peakSeason).toBe('autumn');

    const byId = Object.fromEntries(CITY_SEEDS.map((c) => [c.id, c.specialtyId]));
    expect(byId.lahore).toBe('indian_gems');
    expect(byId.kamakura).toBe('japanese_katana');
    expect(byId.gyeongju).toBe('korean_celadon');
    expect(byId.london).toBe('european_wool');
    expect(byId.kerulen).toBe('steppe_dairy');
    expect(byId.thanglong).toBe('southeast_agarwood');
    expect(byId.cairo).toBe('nile_linen');
    expect(byId.bergen).toBe('norwegian_cod');
    expect(byId.tbilisi).toBe('caucasian_wine');
  });
});

describe('蒙古百萬人口與滅國清理／防復活', () => {
  it('哈拉和林與克魯倫開局人口皆達百萬以上且符合 Lv.5 規模', () => {
    const state = createInitialGameState('mongol');
    expect(state.cities.karakorum.population).toBe(1200000);
    expect(state.cities.karakorum.scale).toBe(
      getExpectedCityScaleForPopulation(state.cities.karakorum.population)
    );
    expect(state.cities.karakorum.scale).toBe(5);
    expect(state.cities.kerulen.population).toBe(1000000);
    expect(state.cities.kerulen.scale).toBe(
      getExpectedCityScaleForPopulation(state.cities.kerulen.population)
    );
    expect(state.cities.kerulen.scale).toBe(5);
  });

  it('captureCity 滅國時徹底清除部隊、商隊、輸送隊、對峙殘跡、後宮、公主與外交關係', () => {
    let state = createInitialGameState('mongol');
    const cities = { ...state.cities };
    cities.kerulen = { ...cities.kerulen, factionId: 'jin' };
    state = {
      ...state,
      cities,
      factions: {
        ...state.factions,
        mongol: {
          ...state.factions.mongol,
          princesses: [
            {
              id: 'pr_1',
              name: '測試公主',
              birthYear: 1200,
              fatherId: 'gen_ruler',
              motherCulture: 'mongol',
              leadership: 60,
              combat: 50,
              intellect: 70,
              politics: 75,
              aptitudes: { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'C', naval: 'C' },
              traits: [],
              portraitUrl: '',
            },
          ],
          modifiers: [{ kind: 'attack', value: 0.1, untilTurn: null, source: 'TEST' }],
          peaceSeasons: 5,
        },
      },
      caravans: {
        cv_mongol: {
          id: 'cv_mongol',
          name: '蒙古商隊',
          factionId: 'mongol',
          homeCityId: 'karakorum',
          targetCityId: 'zhongdu',
          col: state.cities.karakorum.col,
          row: state.cities.karakorum.row,
          direction: 'outbound',
          cargoSpecialtyId: 'warhorses',
          pendingCultureGain: {},
          path: [
            { col: state.cities.karakorum.col, row: state.cities.karakorum.row },
            { col: state.cities.zhongdu.col, row: state.cities.zhongdu.row },
          ],
          pathIndex: 0,
          speed: 4,
          tripsCompleted: 0,
          totalGoldEarned: 0,
        },
      },
      supplyConvoys: {
        sc_mongol: {
          id: 'sc_mongol',
          name: '蒙古輜重',
          factionId: 'mongol',
          generalId: 'gen_none',
          originCityId: 'karakorum',
          targetCityId: 'kerulen',
          col: state.cities.karakorum.col,
          row: state.cities.karakorum.row,
          direction: 'outbound',
          afterArrival: 'stay',
          isNaval: false,
          cargo: {
            gold: 100,
            food: 100,
            soldiers: 0,
            horses: 0,
            elephants: 0,
            bows: 0,
            siegeEngines: 0,
            warships: 0,
          },
          path: [],
          pathIndex: 0,
          speed: 4,
        },
      },
      lockedEngagements: {
        lk_mongol: {
          id: 'lk_mongol',
          centerCol: 100,
          centerRow: 40,
          attackerFactionId: 'mongol',
          defenderFactionId: 'jin',
          targetCityId: 'zhongdu',
          mode: 'siege',
          stage: 1,
          damagedCells: {},
          granaryBurned: false,
          lastBattleTurn: 1,
        },
      },
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -80, status: 'war' },
      },
    };

    const cap = captureCity(state, 'karakorum', 'jin', { seed: 42 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);
    expect(Object.values(cap.state.units).filter((u) => u.factionId === 'mongol')).toEqual([]);
    expect(Object.values(cap.state.caravans).filter((c) => c.factionId === 'mongol')).toEqual([]);
    expect(Object.values(cap.state.supplyConvoys ?? {}).filter((c) => c.factionId === 'mongol')).toEqual([]);
    expect(Object.keys(cap.state.lockedEngagements ?? {})).toEqual([]);
    expect(cap.state.factions.mongol.harem ?? []).toEqual([]);
    expect(cap.state.factions.mongol.princesses ?? []).toEqual([]);
    expect(cap.state.factions.mongol.modifiers ?? []).toEqual([]);
    expect(cap.state.factions.mongol.peaceSeasons).toBe(0);
    expect(cap.state.relations[relationKey('jin', 'mongol')].status).toBe('neutral');
    expect(cap.state.relations[relationKey('jin', 'mongol')].value).toBe(0);
  });

  it('攻城戰結算滅國時同步清除商隊與外交關係', () => {
    let state = createInitialGameState('song');
    const cities = { ...state.cities };
    cities.kerulen = { ...cities.kerulen, factionId: 'jin' };
    state = {
      ...state,
      cities,
      caravans: {
        cv_m: {
          id: 'cv_m',
          name: '蒙古商隊',
          factionId: 'mongol',
          homeCityId: 'karakorum',
          targetCityId: 'zhongdu',
          col: state.cities.karakorum.col,
          row: state.cities.karakorum.row,
          direction: 'outbound',
          cargoSpecialtyId: 'warhorses',
          pendingCultureGain: {},
          path: [
            { col: state.cities.karakorum.col, row: state.cities.karakorum.row },
            { col: state.cities.zhongdu.col, row: state.cities.zhongdu.row },
          ],
          pathIndex: 0,
          speed: 4,
          tripsCompleted: 0,
          totalGoldEarned: 0,
        },
      },
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -60, status: 'war' },
      },
    };
    const fakeSiegeBattle = {
      kind: 'siege' as const,
      phase: 'attacker_won' as const,
      winnerFactionId: 'jin',
      attackerFactionId: 'jin',
      defenderFactionId: 'mongol',
      round: 3,
      maxRounds: 12,
      cols: 15,
      rows: 11,
      cells: [],
      units: {},
      lowSupplyAttacker: false,
      lowSupplyDefender: false,
      ambushFactionId: null,
      capturedCommanderIds: [],
      gateBreachedRound: 2,
      siegeAttackCount: 1,
      seed: 1,
      rngState: 1,
      turnFactionId: 'jin',
      log: [],
    };
    const res = applyBattleResultToState(state, fakeSiegeBattle, {
      siegeCityId: 'karakorum',
    });
    expect(res.summary.capturedCityName).toBe('哈拉和林');
    expect(Object.values(res.state.caravans).filter((c) => c.factionId === 'mongol')).toEqual([]);
    expect(res.state.relations[relationKey('jin', 'mongol')].status).toBe('neutral');
  });

  it('已滅亡勢力不會觸發 EV-09 等歷史事件復國，且未登場武將改為在野', () => {
    let state = createInitialGameState('song');
    const cities = { ...state.cities };
    cities.karakorum = { ...cities.karakorum, factionId: 'jin' };
    cities.kerulen = { ...cities.kerulen, factionId: 'jin' };
    state = {
      ...state,
      year: 1232,
      season: 'spring',
      cities,
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -80, status: 'war' },
        [relationKey('jin', 'song')]: { value: -80, status: 'war' },
      },
      generals: {
        ...state.generals,
        ghost_unborn: {
          ...Object.values(state.generals)[0],
          id: 'ghost_unborn',
          name: '滅國後遺孤',
          factionId: 'mongol',
          homeCityId: 'karakorum',
          cityId: 'karakorum',
          fatherId: undefined,
          isRuler: false,
          role: 'general',
          status: 'unborn',
          birthYear: 1210,
          deathYear: 1270,
          isRoyalChild: false,
        },
      },
    };
    const afterEvents = evaluateHistoricalEvents(state, 1);
    expect(afterEvents.triggeredEvents).not.toContain('EV-09');
    expect(Object.values(afterEvents.cities).some((c) => c.factionId === 'mongol')).toBe(false);

    // 跨年春季結算：滅國勢力的 unborn 歷史武將應以 wandering（無勢力）登場
    const afterYear = endTurn({
      ...afterEvents,
      month: 12,
      halfMonth: 'late',
      season: 'winter',
    });
    expect(afterYear.generals.ghost_unborn.status).toBe('wandering');
    expect(afterYear.generals.ghost_unborn.factionId).toBeNull();
  });
});
