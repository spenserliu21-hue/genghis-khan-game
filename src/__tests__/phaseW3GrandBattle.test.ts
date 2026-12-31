import { describe, expect, it } from 'vitest';
import { createInitialGameState } from '../engine/gameEngine';
import {
  applyGrandBattleResultToState,
  attackGrandStructure,
  attackGrandUnit,
  autoResolveGrandBattle,
  buildEngagementPreview,
  calculateGrandDamage,
  createGrandBattle,
  endGrandSideTurn,
  executeFatedDuel,
  executeGrandTactic,
  forceRetreatFromEngagement,
  getAptitudeMultiplier,
  getMoraleMultiplier,
  getMoraleTier,
  GRAND_BASE_DAMAGE,
  GRAND_COLS,
  GRAND_MAX_ACTIVE_PER_SIDE,
  GRAND_MAX_ROUNDS,
  GRAND_ROWS,
  moveGrandUnit,
  type GrandBattleState,
  type GrandUnit,
} from '../engine/grandBattle';
import type { AcquiredTraitId, GameState, Unit } from '../types/game';
import { hexKey } from '../utils/hex';

function makeTestState(): GameState {
  const s = createInitialGameState('mongol', 'style_a');
  const factions = Object.keys(s.factions);
  const enemyFaction = factions.find((f) => f !== 'mongol')!;
  const genIds = Object.values(s.generals)
    .filter((g) => g.factionId === 'mongol')
    .map((g) => g.id);
  const enemyGenIds = Object.values(s.generals)
    .filter((g) => g.factionId === enemyFaction)
    .map((g) => g.id);

  // 清空原有部隊並放置受控測試軍團於平原 (40, 20) 附近
  const units: Record<string, Unit> = {};
  const tiles = { ...s.tiles };
  for (let r = 17; r <= 23; r++) {
    for (let c = 37; c <= 43; c++) {
      const k = hexKey(c, r);
      if (tiles[k]) {
        tiles[k] = { ...tiles[k], terrain: 'plains', cityId: null, hasRiver: false };
      }
    }
  }

  const mongolCityId = Object.values(s.cities).find((c) => c.factionId === 'mongol')!.id;
  const enemyCityId = Object.values(s.cities).find((c) => c.factionId === enemyFaction)!.id;

  units.atk_main = {
    id: 'atk_main',
    name: '蒙古主力軍團',
    type: 'kheshig_guard',
    factionId: 'mongol',
    homeCityId: mongolCityId,
    generalId: genIds[0],
    col: 39,
    row: 20,
    strength: 9000,
    ap: 5,
    maxAp: 5,
    armyCorps: {
      commanderId: genIds[0],
      strategistId: genIds[1] ?? genIds[0],
      transportShips: 0,
      cpMax: 8,
      cpRegen: 3,
      bottleneckUnitType: 'siege_trebuchet',
      synergies: [{ kind: 'historical', label: '蒙古四傑', generalIds: genIds.slice(0, 2), bonusPct: 25 }],
      divisions: [
        {
          slot: 'commander',
          generalId: genIds[0],
          unitType: 'kheshig_guard',
          soldiers: 3000,
          maxSoldiers: 5000,
          wounded: 0,
          morale: 100,
          equipped: { horses: 3000, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
        },
        {
          slot: 'vanguard',
          generalId: genIds[2] ?? genIds[0],
          unitType: 'mongol_horse_archer',
          soldiers: 3000,
          maxSoldiers: 4500,
          wounded: 0,
          morale: 100,
          equipped: { horses: 3000, elephants: 0, bows: 3000, siegeEngines: 0, warships: 0 },
        },
        {
          slot: 'rear',
          generalId: genIds[3] ?? genIds[0],
          unitType: 'siege_trebuchet',
          soldiers: 3000,
          maxSoldiers: 4000,
          wounded: 0,
          morale: 100,
          equipped: { horses: 0, elephants: 0, bows: 0, siegeEngines: 100, warships: 0 },
        },
      ],
    },
  };

  // 距離 2 格的援軍 → 第 4 回合抵達
  units.atk_reinf = {
    id: 'atk_reinf',
    name: '側翼援軍',
    type: 'mongol_light_cav',
    factionId: 'mongol',
    homeCityId: mongolCityId,
    generalId: genIds[4] ?? genIds[0],
    col: 40,
    row: 18,
    strength: 2500,
    ap: 5,
    maxAp: 5,
  };

  units.def_main = {
    id: 'def_main',
    name: '敵軍主力',
    type: 'chinese_heavy_inf',
    factionId: enemyFaction,
    homeCityId: enemyCityId,
    generalId: enemyGenIds[0],
    col: 40,
    row: 20,
    strength: 4500,
    ap: 4,
    maxAp: 4,
  };

  return {
    ...s,
    tiles,
    units,
    factions: {
      ...s.factions,
      mongol: { ...s.factions.mongol, food: 5000 },
    },
  };
}

function advanceRounds(battle: GrandBattleState, count: number): GrandBattleState {
  let cur = battle;
  for (let i = 0; i < count * 2; i++) {
    if (cur.phase !== 'ongoing') break;
    cur = endGrandSideTurn(cur);
  }
  return cur;
}

describe('Phase W3 — 21×15 大戰場系統', () => {
  it('建立 21×15 戰場、戰區吸附與第 4 回合援軍時間軸', () => {
    const state = makeTestState();
    const preview = buildEngagementPreview(state, 'atk_main', 'def_main', { seed: 42 });
    expect(preview).not.toBeNull();
    expect(preview!.mode).toBe('field');
    const reinfEntry = preview!.attackerUnits.find((u) => u.unitId === 'atk_reinf');
    expect(reinfEntry).toBeDefined();
    expect(reinfEntry!.arriveRound).toBe(4);
    expect(reinfEntry!.distance).toBe(2);

    const battle = createGrandBattle(state, preview!, 42);
    expect(battle.cells.length).toBe(GRAND_ROWS);
    expect(battle.cells[0].length).toBe(GRAND_COLS);
    expect(battle.maxRounds).toBe(GRAND_MAX_ROUNDS);
    expect(battle.reinforcements.some((r) => r.unit.sourceUnitId === 'atk_reinf' && r.arriveRound === 4)).toBe(true);
    expect(Object.values(battle.units).filter((u) => u.factionId === 'mongol').length).toBeLessThanOrEqual(
      GRAND_MAX_ACTIVE_PER_SIDE
    );

    // 推進到第 4 回合 → 援軍應正式進場
    const r4 = advanceRounds(battle, 3);
    expect(r4.round).toBe(4);
    expect(Object.values(r4.units).some((u) => u.sourceUnitId === 'atk_reinf')).toBe(true);
  });

  it('環形攻城戰藍圖支援 Lv.1–2、Lv.3–4（護城河/4門/4塔/糧倉）、Lv.5（雙環帝都）與內應開門', () => {
    const state = makeTestState();
    const targetCity = Object.values(state.cities).find((c) => c.factionId !== 'mongol')!;
    const setCityScale = (scale: number, sabotaged = false): GameState => ({
      ...state,
      cities: {
        ...state.cities,
        [targetCity.id]: {
          ...targetCity,
          scale,
          col: 40,
          row: 20,
          sabotagedUntilTurn: sabotaged ? state.turn + 5 : undefined,
        },
      },
      tiles: {
        ...state.tiles,
        [hexKey(40, 20)]: { ...state.tiles[hexKey(40, 20)], cityId: targetCity.id },
      },
      units: {
        ...state.units,
        def_main: { ...state.units.def_main, factionId: targetCity.factionId },
      },
    });

    // Lv.2：無護城河、2 城門
    const p2 = buildEngagementPreview(setCityScale(2), 'atk_main', 'def_main', { seed: 10 });
    expect(p2!.mode).toBe('siege');
    expect(p2!.siegeSummary?.hasMoat).toBe(false);
    expect(p2!.siegeSummary?.gateCount).toBe(2);

    // Lv.4 + 內應開門：有護城河、4 門、4 塔、糧倉、西門敞開
    const s4 = setCityScale(4, true);
    const p4 = buildEngagementPreview(s4, 'atk_main', 'def_main', { seed: 10 });
    expect(p4!.siegeSummary?.hasMoat).toBe(true);
    expect(p4!.siegeSummary?.gateCount).toBe(4);
    expect(p4!.siegeSummary?.towerCount).toBe(4);
    expect(p4!.siegeSummary?.sabotageOpenedGate).toBe(true);
    const b4 = createGrandBattle(s4, p4!, 10);
    expect(b4.cells[7][6].terrain).toBe('gate');
    expect(b4.cells[7][6].breached).toBe(true);
    expect(b4.cells[6][9].terrain).toBe('granary');
    expect(b4.cells[7][10].terrain).toBe('keep');

    // Lv.5：雙環內城
    const s5 = setCityScale(5, false);
    const p5 = buildEngagementPreview(s5, 'atk_main', 'def_main', { seed: 10 });
    expect(p5!.siegeSummary?.hasInnerRing).toBe(true);
    const b5 = createGrandBattle(s5, p5!, 10);
    expect(b5.cells[2][5].terrain).toBe('tower'); // 外環
    expect(b5.cells[5][8].terrain).toBe('tower'); // 內環

    // 攻城砲轟擊城門造成破壞
    const trebuchet = Object.values(b4.units).find((u) => u.unitType === 'siege_trebuchet')!;
    const placed = {
      ...b4,
      units: { ...b4.units, [trebuchet.id]: { ...trebuchet, col: 4, row: 7 } },
    };
    const beforeHp = placed.cells[3][10].structureHp;
    const hitRes = attackGrandStructure(placed, trebuchet.id, 6, 7);
    expect(hitRes.ok).toBe(false); // 西門已被內應打開
    const wallRes = attackGrandStructure(placed, trebuchet.id, 6, 6);
    expect(wallRes.ok).toBe(true);
    expect(wallRes.battle.cells[6][6].structureHp).toBeLessThan(beforeHp);

    // 攻方踏入糧倉 → 守軍士氣全體 -20
    const inf = Object.values(b4.units).find((u) => u.factionId === 'mongol')!;
    const def = Object.values(b4.units).find((u) => u.factionId === targetCity.factionId)!;
    const nearGranary: GrandBattleState = {
      ...b4,
      units: {
        ...b4.units,
        [inf.id]: { ...inf, col: 8, row: 6, ap: 5 },
        [def.id]: { ...def, col: 10, row: 7, morale: 100 },
      },
    };
    const burnMv = moveGrandUnit(nearGranary, inf.id, 9, 6);
    expect(burnMv.ok).toBe(true);
    expect(burnMv.battle.granaryBurned).toBe(true);
    expect(burnMv.battle.units[def.id].morale).toBe(80);
  });

  it('支援海戰、登陸、渡河 3 種水戰模式，風向輪轉、順風延燒與 85/15 水戰死傷比', () => {
    const base = makeTestState();
    // 1. 海上艦隊戰
    const seaState: GameState = {
      ...base,
      tiles: {
        ...base.tiles,
        [hexKey(40, 20)]: { ...base.tiles[hexKey(40, 20)], terrain: 'ocean' },
        [hexKey(39, 20)]: { ...base.tiles[hexKey(39, 20)], terrain: 'ocean' },
      },
      units: {
        ...base.units,
        atk_main: { ...base.units.atk_main, type: 'warship', armyCorps: undefined, strength: 3000 },
        def_main: { ...base.units.def_main, type: 'warship', strength: 3000 },
      },
    };
    const seaPreview = buildEngagementPreview(seaState, 'atk_main', 'def_main', { seed: 77 });
    expect(seaPreview!.mode).toBe('naval_sea');
    const seaBattle = createGrandBattle(seaState, seaPreview!, 77);
    const initialWind = seaBattle.windDir;
    const after5 = advanceRounds(seaBattle, 5);
    expect(after5.round).toBe(6);
    expect(after5.windDir).not.toBe(initialWind);

    // 水戰死傷比 85/15
    const aUnit = Object.values(seaBattle.units).find((u) => u.factionId === 'mongol')!;
    const dUnit = Object.values(seaBattle.units).find((u) => u.factionId !== 'mongol')!;
    const seaDmg = calculateGrandDamage(seaBattle, aUnit.id, dUnit.id, {
      kind: 'ram',
      deterministicMid: true,
    })!;
    expect(seaDmg.result.kia / seaDmg.result.damage).toBeCloseTo(0.85, 1);

    // 2. 搶灘登陸戰
    const landingState: GameState = {
      ...base,
      tiles: {
        ...base.tiles,
        [hexKey(39, 20)]: { ...base.tiles[hexKey(39, 20)], terrain: 'ocean' },
        [hexKey(40, 20)]: { ...base.tiles[hexKey(40, 20)], terrain: 'plains' },
      },
    };
    expect(buildEngagementPreview(landingState, 'atk_main', 'def_main')?.mode).toBe('naval_landing');

    // 3. 渡河攻防戰
    const riverState: GameState = {
      ...base,
      tiles: {
        ...base.tiles,
        [hexKey(40, 20)]: { ...base.tiles[hexKey(40, 20)], terrain: 'plains', hasRiver: true },
      },
    };
    expect(buildEngagementPreview(riverState, 'atk_main', 'def_main')?.mode).toBe('river_ford');

    // 借風轉舵奇謀
    const windBattle: GrandBattleState = {
      ...seaBattle,
      strategist: {
        ...seaBattle.strategist,
        mongol: { generalId: 'g1', name: '智將', intellect: 95, cp: 6, maxCp: 8, cpRegen: 3, counterChance: 40 },
      },
    };
    const bw = executeGrandTactic(windBattle, 'mongol', 'borrow_wind', { windDir: 'E' });
    expect(bw.ok).toBe(true);
    expect(bw.battle.windDir).toBe('E');
  });

  it('校正後物理公式（BASE_DAMAGE=800）、五階士氣倍率、朝向與連鎖潰散', () => {
    expect(GRAND_BASE_DAMAGE).toBe(800);
    expect(getAptitudeMultiplier('S')).toBe(1.15);
    expect(getAptitudeMultiplier('A')).toBe(1.05);
    expect(getAptitudeMultiplier('B')).toBe(0.95);
    expect(getAptitudeMultiplier('C')).toBe(0.85);

    expect(getMoraleTier(110)).toBe('high');
    expect(getMoraleMultiplier(110)).toBe(1.15);
    expect(getMoraleTier(80)).toBe('normal');
    expect(getMoraleMultiplier(80)).toBe(1.0);
    expect(getMoraleTier(35)).toBe('shaken');
    expect(getMoraleMultiplier(35)).toBe(0.8);
    expect(getMoraleTier(10)).toBe('critical');
    expect(getMoraleMultiplier(10)).toBe(0.65);
    expect(getMoraleTier(0)).toBe('routed');
    expect(getMoraleMultiplier(0)).toBe(0.4);

    const state = makeTestState();
    const preview = buildEngagementPreview(state, 'atk_main', 'def_main', { seed: 99 });
    const baseBattle = createGrandBattle(state, preview!, 99);
    const atk = Object.values(baseBattle.units).find((u) => u.factionId === 'mongol')!;
    const def = Object.values(baseBattle.units).find((u) => u.factionId !== 'mongol')!;

    // 背刺 (1.5x) > 正面 (1.0x)
    const positioned: GrandBattleState = {
      ...baseBattle,
      cells: baseBattle.cells.map((row) =>
        row.map((c) => ({ ...c, terrain: 'plains', elevation: 0 }))
      ),
      units: {
        ...baseBattle.units,
        [atk.id]: { ...atk, col: 9, row: 7, morale: 100 },
        [def.id]: { ...def, col: 10, row: 7, facing: 0, morale: 100 }, // 背對攻方
      },
    };
    const rear = calculateGrandDamage(positioned, atk.id, def.id, {
      kind: 'melee',
      deterministicMid: true,
    })!;
    expect(rear.result.facingLabel).toBe('背刺');
    expect(rear.result.facingMult).toBe(1.5);
    expect(rear.result.kia / rear.result.damage).toBeCloseTo(0.6, 1);

    // 火攻死傷比 90/10
    const fire = calculateGrandDamage(positioned, atk.id, def.id, {
      kind: 'fire',
      deterministicMid: true,
    })!;
    expect(fire.result.kia / fire.result.damage).toBeCloseTo(0.9, 1);

    // 連鎖潰散：敵軍主將潰散時，2 格內友軍扣 20 士氣且本回合只觸發一次
    const ally: GrandUnit = {
      ...def,
      id: 'def_ally',
      col: 11,
      row: 7,
      morale: 80,
      chainRoutedThisRound: false,
    };
    const nearRout: GrandBattleState = {
      ...positioned,
      units: {
        ...positioned.units,
        [def.id]: { ...positioned.units[def.id], morale: 5 },
        def_ally: ally,
      },
    };
    const atkRes = attackGrandUnit(nearRout, atk.id, def.id, 'melee');
    expect(atkRes.ok).toBe(true);
    expect(atkRes.battle.units[def.id].routed).toBe(true);
    expect(atkRes.battle.units.def_ally.morale).toBe(60);
    expect(atkRes.battle.units.def_ally.chainRoutedThisRound).toBe(true);
  });

  it('軍師 CP 回復、奇謀施展、強行撤退、自動結算與戰後回寫（含攻城奪城）', () => {
    const state = makeTestState();
    // 1. 棄輜重強行撤退
    const retreatRes = forceRetreatFromEngagement(state, 'atk_main', 'def_main');
    expect(retreatRes.ok).toBe(true);
    expect(retreatRes.state.factions.mongol.food).toBeLessThan(state.factions.mongol.food);
    expect(retreatRes.state.units.atk_main.armyCorps!.divisions[0].morale).toBe(85);

    // 2. 軍師奇謀鼓舞重整
    const preview = buildEngagementPreview(state, 'atk_main', 'def_main', { seed: 123 });
    const battle = createGrandBattle(state, preview!, 123);
    const atk = Object.values(battle.units).find((u) => u.factionId === 'mongol')!;
    const lowMorale: GrandBattleState = {
      ...battle,
      strategist: {
        ...battle.strategist,
        mongol: { generalId: 'g1', name: '軍師', intellect: 90, cp: 4, maxCp: 8, cpRegen: 3, counterChance: 35 },
      },
      units: { ...battle.units, [atk.id]: { ...atk, morale: 40, routed: true } },
    };
    const rallyRes = executeGrandTactic(lowMorale, 'mongol', 'rally', { unitId: atk.id });
    expect(rallyRes.ok).toBe(true);
    expect(rallyRes.battle.units[atk.id].morale).toBe(65);
    expect(rallyRes.battle.units[atk.id].routed).toBe(false);
    expect(rallyRes.battle.strategist.mongol.cp).toBe(2);

    // 3. 自動結算與戰後回寫大地圖
    const finished = autoResolveGrandBattle(state, preview!, 123);
    expect(finished.phase).not.toBe('ongoing');
    const { state: postState, summary } = applyGrandBattleResultToState(state, finished);
    expect(summary.attackerKIA + summary.defenderKIA).toBeGreaterThan(0);
    expect(postState.logs[0].text).toContain('野戰會戰');
  });

  it('H1：勢力計時攻防修正（興文振武 +6%）進大會戰傷害', () => {
    const base = makeTestState();
    const enemyFaction = Object.values(base.units).find((u) => u.factionId !== 'mongol')!.factionId;
    const withDecree: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: {
          ...base.factions.mongol,
          modifiers: [
            { kind: 'attack' as const, value: 0.06, untilTurn: base.turn + 6, source: 'culture_decree' },
            { kind: 'defense' as const, value: 0.06, untilTurn: base.turn + 6, source: 'culture_decree' },
          ],
        },
      },
    };
    const preview = buildEngagementPreview(base, 'atk_main', 'def_main', { seed: 42 });
    const plain = createGrandBattle(base, preview!, 42);
    const buffed = createGrandBattle(withDecree, preview!, 42);
    expect(buffed.factionAttackModifier?.mongol).toBe(0.06);
    expect(buffed.factionDefenseModifier?.mongol).toBe(0.06);
    expect(buffed.factionAttackModifier?.[enemyFaction] ?? 0).toBe(0);

    const atk = Object.values(plain.units).find((u) => u.factionId === 'mongol' && u.isCommander)!;
    const def = Object.values(plain.units).find((u) => u.factionId === enemyFaction)!;
    const plainDmg = calculateGrandDamage(plain, atk.id, def.id, { deterministicMid: true })!.result.damage;
    const buffedDmg = calculateGrandDamage(buffed, atk.id, def.id, { deterministicMid: true })!.result.damage;
    // 攻擊 +6%：傷害 ×1.06（取整誤差 ±1% 內）
    expect(buffedDmg).toBeGreaterThan(plainDmg);
    expect(Math.abs(buffedDmg / plainDmg - 1.06)).toBeLessThan(0.01);

    // 反向：守方有防禦修正時傷害 ×0.94（此處僅守方帶修正，避免與攻方 +6% 相乘）
    const defBuffed: GameState = {
      ...base,
      factions: {
        ...base.factions,
        [enemyFaction]: {
          ...base.factions[enemyFaction],
          modifiers: [
            { kind: 'defense' as const, value: 0.06, untilTurn: base.turn + 6, source: 'culture_decree' },
          ],
        },
      },
    };
    const defBattle = createGrandBattle(defBuffed, preview!, 42);
    const defDmg = calculateGrandDamage(defBattle, atk.id, def.id, { deterministicMid: true })!.result.damage;
    expect(Math.abs(defDmg / plainDmg - 0.94)).toBeLessThan(0.01);
  });

  it('M4：大會戰單挑特技加成與戰術戰鬥對齊（各 +10）', () => {
    const state = makeTestState();
    const preview = buildEngagementPreview(state, 'atk_main', 'def_main', { seed: 42 });
    const battle = createGrandBattle(state, preview!, 42);
    const atk = Object.values(battle.units).find((u) => u.factionId === 'mongol' && u.isCommander)!;
    const def = Object.values(battle.units).find((u) => u.factionId !== 'mongol' && u.isCommander)!;
    // 基礎分差 12（攻 80+40×0.5=100 vs 守 68+40×0.5=88）；特技 +10 → 分差 22，
    // 大於單挑隨機擺幅 20，任何擲骰皆必勝；舊制 +6（分差 18）則仍可能打和或落敗。
    // 兩將鄰接擺放（10,7）／（11,7），攻方回合、AP 足。
    const duelWith = (
      traits: AcquiredTraitId[],
      extra: Partial<GrandUnit> = {},
      rngState = 7
    ): GrandBattleState => ({
      ...battle,
      phase: 'ongoing',
      activeFactionId: 'mongol',
      rngState,
      units: {
        ...battle.units,
        [atk.id]: {
          ...atk,
          col: 10,
          row: 7,
          combat: 80,
          leadership: 40,
          acquiredTraits: traits,
          ap: 5,
          acted: false,
          ...extra,
        },
        [def.id]: { ...def, col: 11, row: 7, combat: 68, leadership: 40, acquiredTraits: [], ap: 5 },
      },
    });
    const atkWins = (b: GrandBattleState) => {
      const res = executeFatedDuel(b, atk.id, def.id);
      return res.ok && !res.tied && res.winnerName === atk.generalName;
    };
    expect(atkWins(duelWith(['peerless']))).toBe(true);
    expect(atkWins(duelWith(['valiant']))).toBe(true);
    expect(
      atkWins(
        duelWith(['immovable'], { soldiers: 1000, maxSoldiers: 3000 })
      )
    ).toBe(true);
    expect(atkWins(duelWith([], { unitType: 'kamakura_samurai' }))).toBe(true);

    // 對照：無特技、分差 12 時，40 組擲骰中至少有一場非勝（隨機擺幅仍能翻盤）。
    let allWin = true;
    for (let seed = 0; seed < 40; seed++) {
      if (!atkWins(duelWith([], {}, seed))) {
        allWin = false;
        break;
      }
    }
    expect(allWin).toBe(false);
  });
});
