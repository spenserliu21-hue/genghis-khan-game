import { describe, expect, it } from 'vitest';
import { getReachableHexes, hexKey, parseHexKey } from '../../utils/hex';
import {
  aiWorkerOverseasFoundingStep,
  buildImprovement,
  createInitialGameState,
  isValidNewCityTile,
  moveUnit,
} from '../gameEngine';
import {
  issueWorkerTransportShips,
  processWorkerSeaRisk,
  WORKER_TRANSPORT_SHIPS,
} from '../armyCorps';
import { ensureCityWarehouse } from '../militaryLogistics';
import type { GameState, Unit } from '../../types/game';

/** 開局：玩家蒙古，鎌倉為 AI 勢力；鎌倉金糧拉滿、京都倉庫補戰艦。 */
function makeState() {
  let state = createInitialGameState('mongol');
  state = {
    ...state,
    factions: {
      ...state.factions,
      kamakura: { ...state.factions.kamakura, gold: 5000, food: 5000 },
    },
  };
  const kyoto = state.cities.kyoto;
  state = {
    ...state,
    cities: {
      ...state.cities,
      kyoto: { ...kyoto, warehouse: { ...ensureCityWarehouse(kyoto), warships: 10 } },
    },
  };
  return state;
}

function kamakuraWorker(state: GameState): Unit {
  return Object.values(state.units).find(
    (u) => u.factionId === 'kamakura' && u.type === 'worker'
  )!;
}

function placeUnit(state: GameState, unit: Unit, col: number, row: number, ap = 4): GameState {
  return {
    ...state,
    units: {
      ...state.units,
      [unit.id]: { ...unit, col, row, ap },
    },
  };
}

/** 動態找島格：可築城、陸路到不了（AP 不限）、配船到得了（AP 不限）。 */
function findIslandTile(state: GameState, factionId: string) {
  const worker = kamakuraWorker(state);
  const land = getReachableHexes(state, { ...worker, ap: 40, canCrossOcean: false });
  const hypo = getReachableHexes(state, { ...worker, canCrossOcean: true, ap: 40 });
  for (const key of hypo.keys()) {
    if (land.has(key)) continue;
    const { col, row } = parseHexKey(key);
    if (isValidNewCityTile(state, factionId, col, row)) return { col, row };
  }
  throw new Error('no island founding tile found');
}

/** 與 processWorkerSeaRisk 同一決定性雜湊，找一個會觸發／不觸發的 id。 */
function stormRoll(turn: number, unitId: string): number {
  const hash = Math.abs(
    turn * 997 +
      unitId
        .split('')
        .reduce((acc, ch) => acc + ch.charCodeAt(0) * 17, 0)
  );
  return ((hash * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function findStormId(turn: number, min: number, max: number): string {
  for (let i = 0; i < 500; i++) {
    const id = `storm_worker_${i}`;
    const roll = stormRoll(turn, id);
    if (roll >= min && roll < max) return id;
  }
  throw new Error('no storm id found');
}

describe('工作隊配發運兵船渡海', () => {
  it('無船不能進海洋格', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    const placed = placeUnit(state, worker, 215, 62); // 京都（港口）
    const reachable = getReachableHexes(placed, placed.units[worker.id]);
    for (const key of reachable.keys()) {
      expect(placed.tiles[key].terrain).not.toBe('ocean');
    }
    // 鄰接海洋格一步也移不進去（moveUnit 以 playerFactionId 為限，改測內部可達性）
    const oceanNeighbor = [
      [214, 61],
      [215, 61],
      [216, 61],
      [214, 62],
      [216, 62],
      [214, 63],
      [215, 63],
      [216, 63],
    ].find(([c, r]) => placed.tiles[hexKey(c, r)]?.terrain === 'ocean');
    expect(oceanNeighbor).toBeDefined();
    expect(reachable.has(hexKey(oceanNeighbor![0], oceanNeighbor![1]))).toBe(false);
  });

  it('港口配船：得可渡海、倉庫戰艦減 1', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    const placed = placeUnit(state, worker, 215, 62); // 京都（港口）
    expect(WORKER_TRANSPORT_SHIPS).toBe(1);
    const res = issueWorkerTransportShips(placed, worker.id);
    expect(res.ok).toBe(true);
    expect(res.state.units[worker.id].canCrossOcean).toBe(true);
    expect(ensureCityWarehouse(res.state.cities.kyoto).warships).toBe(9);
    expect(res.state.logs[0].text).toContain('配發運兵船');
  });

  it('非港口都市拒絕配船', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    const placed = placeUnit(state, worker, 221, 61); // 鎌倉（非港口）
    const res = issueWorkerTransportShips(placed, worker.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('港口');
  });

  it('不在都市格上拒絕配船', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    const placed = placeUnit(state, worker, 218, 61); // 野外
    const res = issueWorkerTransportShips(placed, worker.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('都市格');
  });

  it('非己方港口拒絕配船', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    // 高麗開城是港口，但非鎌倉所有
    const placed = placeUnit(state, worker, state.cities.kaesong.col, state.cities.kaesong.row);
    const res = issueWorkerTransportShips(placed, worker.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('己方');
  });

  it('戰艦不足拒絕配船', () => {
    let state = makeState();
    const kyoto = state.cities.kyoto;
    state = {
      ...state,
      cities: {
        ...state.cities,
        kyoto: { ...kyoto, warehouse: { ...ensureCityWarehouse(kyoto), warships: 0 } },
      },
    };
    const worker = kamakuraWorker(state);
    const placed = placeUnit(state, worker, 215, 62);
    const res = issueWorkerTransportShips(placed, worker.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('戰艦不足');
  });

  it('已配發者拒絕重複配船，非工作隊拒絕', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    const placed = placeUnit(state, worker, 215, 62);
    const first = issueWorkerTransportShips(placed, worker.id);
    expect(first.ok).toBe(true);
    const second = issueWorkerTransportShips(first.state, worker.id);
    expect(second.ok).toBe(false);
    expect(second.error).toContain('已配發');
    // 開局無非工作隊單位，偽造一支偵察隊驗證類型檢查
    const fakeCombat: Unit = { ...worker, id: 'fake_scout', type: 'scout', name: '假偵察隊' };
    const withCombat: GameState = {
      ...state,
      units: { ...state.units, fake_scout: fakeCombat },
    };
    const res = issueWorkerTransportShips(withCombat, 'fake_scout');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('僅工作隊');
  });

  it('有船能進海，登島後可築新城', () => {
    let state = makeState();
    const worker = kamakuraWorker(state);
    state = placeUnit(state, worker, 215, 62);
    const issued = issueWorkerTransportShips(state, worker.id);
    expect(issued.ok).toBe(true);
    state = issued.state;
    const shipped = state.units[worker.id];
    const reachable = getReachableHexes(state, shipped);
    expect([...reachable.keys()].some((k) => state.tiles[k].terrain === 'ocean')).toBe(true);
    // 玩家回合 moveUnit 限玩家勢力，改以可達集合驗證後直接登島
    const island = findIslandTile(state, 'kamakura');
    state = placeUnit(state, shipped, island.col, island.row);
    const before = Object.keys(state.cities).length;
    const res = buildImprovement(state, worker.id, 'new_city', '島城');
    expect(res.ok).toBe(true);
    expect(Object.keys(res.state.cities).length).toBe(before + 1);
    const city = Object.values(res.state.cities).find(
      (c) => c.col === island.col && c.row === island.row
    )!;
    expect(city.name).toBe('島城');
    expect(city.factionId).toBe('kamakura');
    expect(res.state.units[worker.id]).toBeUndefined(); // 工作隊耗用
  });

  it('颱風季在海上遇險整隊滅失，非颱風季無風險', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    const turn = state.turn;
    // 找一個會觸發的 id（0.03–0.12：無水戰專家會沉、有專家不會）
    const hitId = findStormId(turn, 0.03, 0.12);
    const oceanTile = (() => {
      for (let c = 210; c < 225; c++) {
        for (let r = 58; r < 66; r++) {
          if (state.tiles[hexKey(c, r)]?.terrain === 'ocean') return { col: c, row: r };
        }
      }
      throw new Error('no ocean tile');
    })();
    const { [worker.id]: _old, ...restUnits } = state.units;
    const baseGeneral = state.generals[worker.generalId!];
    // 基準情境：帶隊武將不具水戰專長（風險 12%）；專家情境再另外測
    const stormState: GameState = {
      ...state,
      month: 8,
      generals: {
        ...state.generals,
        [baseGeneral.id]: {
          ...baseGeneral,
          traits: [],
          aptitudes: { ...baseGeneral.aptitudes, naval: 'C' },
        },
      },
      units: {
        ...restUnits,
        [hitId]: { ...worker, id: hitId, col: oceanTile.col, row: oceanTile.row, canCrossOcean: true },
      },
    };
    const hit = processWorkerSeaRisk(stormState);
    expect(hit.units[hitId]).toBeUndefined();
    expect(hit.logs[0].text).toContain('葬身大海');
    // 同一 id、有水戰專家時 3% 門檻不觸發
    const expertGeneral = Object.values(state.generals).find(
      (g) => g.factionId === 'kamakura' && g.status === 'active'
    )!;
    const expertState: GameState = {
      ...stormState,
      generals: {
        ...stormState.generals,
        [expertGeneral.id]: { ...expertGeneral, traits: ['水戰'] },
      },
      units: {
        ...stormState.units,
        [hitId]: { ...stormState.units[hitId], generalId: expertGeneral.id },
      },
    };
    const spared = processWorkerSeaRisk(expertState);
    expect(spared.units[hitId]).toBeDefined();
    // 非颱風季（1 月）同一狀態無風險
    const calm = processWorkerSeaRisk({ ...stormState, month: 1 });
    expect(calm.units[hitId]).toBeDefined();
  });

  it('AI 也能用同一條路徑：港口配船、渡海、登島築城', () => {
    let state = makeState();
    const worker = kamakuraWorker(state);
    // 工作隊先站在京都（港口）
    state = placeUnit(state, worker, 215, 62);
    // 單步：應配船並朝島嶼移動
    const afterStep = aiWorkerOverseasFoundingStep(state, 'kamakura', worker.id);
    const shipped = afterStep.units[worker.id];
    expect(shipped).toBeDefined();
    expect(shipped!.canCrossOcean).toBe(true);
    expect(ensureCityWarehouse(afterStep.cities.kyoto).warships).toBe(9);
    // 單步應已離開京都、朝島嶼方向移動
    expect(shipped!.col !== 215 || shipped!.row !== 62).toBe(true);
    // 多回合模擬：每回合回滿 AP，工作隊應登島築城
    let cur = afterStep;
    let founded = false;
    for (let t = 0; t < 8 && !founded; t++) {
      const w = cur.units[worker.id];
      if (!w) {
        founded = true;
        break;
      }
      cur = {
        ...cur,
        units: { ...cur.units, [worker.id]: { ...w, ap: 4 } },
      };
      cur = aiWorkerOverseasFoundingStep(cur, 'kamakura', worker.id);
    }
    expect(cur.units[worker.id]).toBeUndefined(); // 工作隊耗用＝已築城
    const newCity = Object.values(cur.cities).find(
      (c) => c.factionId === 'kamakura' && c.id !== 'kamakura' && c.id !== 'kyoto'
    );
    expect(newCity).toBeDefined();
  });

  it('AI 無海外目標時不動作', () => {
    const state = makeState();
    const worker = kamakuraWorker(state);
    // 工作隊在內陸（鎌倉非港口），15 格內無海外可築城格
    const placed = placeUnit(state, worker, 221, 61);
    const after = aiWorkerOverseasFoundingStep(placed, 'kamakura', worker.id);
    expect(after.units[worker.id]).toEqual(placed.units[worker.id]);
    expect(after.units[worker.id].canCrossOcean).toBeFalsy();
  });

  it('isValidNewCityTile：海洋格與近城格不合規', () => {
    const state = makeState();
    expect(isValidNewCityTile(state, 'kamakura', 215, 62)).toBe(false); // 京都本城
    const ocean = (() => {
      for (let c = 210; c < 225; c++) {
        for (let r = 58; r < 66; r++) {
          if (state.tiles[hexKey(c, r)]?.terrain === 'ocean') return { col: c, row: r };
        }
      }
      throw new Error('no ocean tile');
    })();
    expect(isValidNewCityTile(state, 'kamakura', ocean.col, ocean.row)).toBe(false);
    const island = findIslandTile(state, 'kamakura');
    expect(isValidNewCityTile(state, 'kamakura', island.col, island.row)).toBe(true);
  });

  it('moveUnit：有船的工作隊能移入海洋格', () => {
    const state = createInitialGameState('mongol');
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    // 找一格海洋及其陸地鄰格，把有船的工作隊放在陸地鄰格上
    let spot: { ocean: { col: number; row: number }; land: { col: number; row: number } } | null = null;
    for (let c = 0; c < 240 && !spot; c++) {
      for (let r = 0; r < 100 && !spot; r++) {
        if (state.tiles[hexKey(c, r)]?.terrain !== 'ocean') continue;
        const landNb = [
          [c + 1, r],
          [c - 1, r],
          [c, r + 1],
          [c, r - 1],
        ].find(([lc, lr]) => {
          const t = state.tiles[hexKey(lc, lr)];
          return t && t.terrain !== 'ocean' && t.terrain !== 'mountain' && !t.cityId;
        });
        if (landNb) spot = { ocean: { col: c, row: r }, land: { col: landNb[0], row: landNb[1] } };
      }
    }
    expect(spot).not.toBeNull();
    const placed: GameState = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: spot!.land.col, row: spot!.land.row, ap: 4, canCrossOcean: true },
      },
    };
    const res = moveUnit(placed, worker.id, spot!.ocean.col, spot!.ocean.row);
    expect(res.ok).toBe(true);
    expect(res.state.units[worker.id].col).toBe(spot!.ocean.col);
    expect(res.state.units[worker.id].row).toBe(spot!.ocean.row);
  });
});
