import { describe, expect, it } from 'vitest';
import { hexKey } from '../../utils/hex';
import {
  buildImprovement,
  canDemolishImprovement,
  canPerformBuildAction,
  createInitialGameState,
  demolishImprovement,
  endTurn,
  findIdleGeneralsAtCity,
  recruitUnit,
} from '../gameEngine';

function richMongolState() {
  let state = createInitialGameState('mongol');
  state = {
    ...state,
    factions: {
      ...state.factions,
      mongol: { ...state.factions.mongol, gold: 3000, food: 3000 },
    },
  };
  return state;
}

function workerOnEmptyPlains(state: ReturnType<typeof createInitialGameState>) {
  const worker = Object.values(state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'worker'
  )!;
  const tile = Object.values(state.tiles).find(
    (t) =>
      (t.terrain === 'plains' || t.terrain === 'steppe') &&
      !t.cityId &&
      !t.hasRoad &&
      t.improvement === 'none' &&
      (!t.ownerFactionId || t.ownerFactionId === 'mongol')
  )!;
  const placed = {
    ...state,
    units: {
      ...state.units,
      [worker.id]: { ...worker, col: tile.col, row: tile.row, ap: 6 },
    },
  };
  return { state: placed, workerId: worker.id, tile };
}

describe('一格一種：改建須先拆除', () => {
  it('不同種直接改建被拒絕且不扣錢', () => {
    const { state, workerId } = workerOnEmptyPlains(richMongolState());
    const farmed = buildImprovement(state, workerId, 'farm');
    expect(farmed.ok).toBe(true);
    const goldBefore = farmed.state.factions.mongol.gold;
    const foodBefore = farmed.state.factions.mongol.food;
    const check = canPerformBuildAction(farmed.state, workerId, 'village');
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('已有農田');
    expect(check.reason).toContain('須先拆除');
    expect(check.reason).toContain('村落');
    const rebuilt = buildImprovement(farmed.state, workerId, 'village');
    expect(rebuilt.ok).toBe(false);
    expect(rebuilt.error).toContain('須先拆除');
    expect(rebuilt.state.factions.mongol.gold).toBe(goldBefore);
    expect(rebuilt.state.factions.mongol.food).toBe(foodBefore);
    expect(rebuilt.state.tiles[hexKey(farmed.state.units[workerId].col, farmed.state.units[workerId].row)].improvement).toBe('farm');
  });

  it('同種改建仍拒絕', () => {
    const { state, workerId } = workerOnEmptyPlains(richMongolState());
    const farmed = buildImprovement(state, workerId, 'farm');
    expect(farmed.ok).toBe(true);
    expect(canPerformBuildAction(farmed.state, workerId, 'farm').allowed).toBe(false);
    expect(buildImprovement(farmed.state, workerId, 'farm').ok).toBe(false);
  });

  it('道路仍可與設施共存', () => {
    const { state, workerId } = workerOnEmptyPlains(richMongolState());
    const farmed = buildImprovement(state, workerId, 'farm');
    expect(farmed.ok).toBe(true);
    const roaded = buildImprovement(farmed.state, workerId, 'road');
    expect(roaded.ok).toBe(true);
    const tile = roaded.state.tiles[hexKey(roaded.state.units[workerId].col, roaded.state.units[workerId].row)];
    expect(tile.improvement).toBe('farm');
    expect(tile.hasRoad).toBe(true);
  });

  it('拆除後可改建其他種', () => {
    const { state, workerId, tile } = workerOnEmptyPlains(richMongolState());
    const farmed = buildImprovement(state, workerId, 'farm');
    expect(farmed.ok).toBe(true);
    const demolished = demolishImprovement(farmed.state, workerId);
    expect(demolished.ok).toBe(true);
    expect(demolished.state.tiles[hexKey(tile.col, tile.row)].improvement).toBe('none');
    const rebuilt = buildImprovement(demolished.state, workerId, 'village');
    expect(rebuilt.ok).toBe(true);
    expect(rebuilt.state.tiles[hexKey(tile.col, tile.row)].improvement).toBe('village');
  });
});

describe('拆除設施 demolishImprovement', () => {
  it('拆除扣行動力 1 且不扣金糧', () => {
    const { state, workerId } = workerOnEmptyPlains(richMongolState());
    const farmed = buildImprovement(state, workerId, 'farm');
    const goldBefore = farmed.state.factions.mongol.gold;
    const foodBefore = farmed.state.factions.mongol.food;
    const apBefore = farmed.state.units[workerId].ap;
    const demolished = demolishImprovement(farmed.state, workerId);
    expect(demolished.ok).toBe(true);
    expect(demolished.state.units[workerId].ap).toBe(apBefore - 1);
    expect(demolished.state.factions.mongol.gold).toBe(goldBefore);
    expect(demolished.state.factions.mongol.food).toBe(foodBefore);
    expect(demolished.state.logs[0].text).toContain('拆除');
    expect(demolished.state.logs[0].text).toContain('農田');
  });

  it('拆除無設施拒絕且不扣行動力', () => {
    const { state, workerId } = workerOnEmptyPlains(richMongolState());
    expect(canDemolishImprovement(state, workerId).allowed).toBe(false);
    const apBefore = state.units[workerId].ap;
    const res = demolishImprovement(state, workerId);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('沒有設施可拆除');
    expect(res.state.units[workerId].ap).toBe(apBefore);
  });

  it('非工作隊不能拆除', () => {
    // 開局已無戰鬥部隊（Phase 3B-21）：招募一支輕騎巡邏隊來測
    const state = richMongolState();
    const city = Object.values(state.cities).find((c) => c.factionId === 'mongol')!;
    const idle = findIdleGeneralsAtCity(state, city.id);
    const recruited = recruitUnit(state, city.id, 'scout', idle[0]?.id);
    expect(recruited.ok).toBe(true);
    const scout = Object.values(recruited.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout'
    )!;
    const res = demolishImprovement(recruited.state, scout.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('僅工作隊');
  });

  it('行動力不足不能拆除', () => {
    const { state, workerId } = workerOnEmptyPlains(richMongolState());
    const farmed = buildImprovement(state, workerId, 'farm');
    const exhausted = {
      ...farmed.state,
      units: {
        ...farmed.state.units,
        [workerId]: { ...farmed.state.units[workerId], ap: 0 },
      },
    };
    expect(canDemolishImprovement(exhausted, workerId).allowed).toBe(false);
    expect(demolishImprovement(exhausted, workerId).ok).toBe(false);
  });

  it('拆除絲路驛站時保留道路', () => {
    const { state, workerId, tile } = workerOnEmptyPlains(richMongolState());
    const key = hexKey(tile.col, tile.row);
    const withCaravanserai = {
      ...state,
      tiles: {
        ...state.tiles,
        [key]: { ...state.tiles[key], improvement: 'caravanserai' as const, hasRoad: true, ownerFactionId: 'mongol' },
      },
    };
    const demolished = demolishImprovement(withCaravanserai, workerId);
    expect(demolished.ok).toBe(true);
    const after = demolished.state.tiles[key];
    expect(after.improvement).toBe('none');
    expect(after.hasRoad).toBe(true);
  });

  it('不能拆除都市格與他國設施', () => {
    const state = richMongolState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const cityTile = state.cities.karakorum;
    const onCity = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: cityTile.col, row: cityTile.row, ap: 4 },
      },
    };
    expect(demolishImprovement(onCity, worker.id).ok).toBe(false);
  });
});

describe('AI 與拆除規則相容', () => {
  it('AI 工作隊站在已有設施的格子上時不會嘗試改建、回合不報錯', () => {
    let state = richMongolState();
    const jinWorker = Object.values(state.units).find(
      (u) => u.factionId === 'jin' && u.type === 'worker'
    )!;
    const jinTile = Object.values(state.tiles).find(
      (t) =>
        (t.terrain === 'plains' || t.terrain === 'steppe') &&
        !t.cityId &&
        t.ownerFactionId === 'jin'
    )!;
    const key = hexKey(jinTile.col, jinTile.row);
    state = {
      ...state,
      tiles: {
        ...state.tiles,
        [key]: { ...state.tiles[key], improvement: 'farm' },
      },
      units: {
        ...state.units,
        [jinWorker.id]: { ...jinWorker, col: jinTile.col, row: jinTile.row, ap: 6 },
      },
    };
    const after = endTurn(state);
    expect(after.tiles[key].improvement).toBe('farm');
    expect(after.units[jinWorker.id]).toBeDefined();
  });
});
