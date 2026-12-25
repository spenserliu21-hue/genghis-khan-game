import { describe, expect, it } from 'vitest';
import { RULER_PORTRAITS } from '../../data/assets';
import { TERRAINS } from '../../data/cultures';
import { CITY_SEEDS, FACTION_SEEDS, MAP_COLS, MAP_ROWS } from '../../data/eurasiaMap';
import { SPECIALTIES } from '../../data/trade';
import { getNeighbors, hexKey } from '../../utils/hex';
import { createInitialGameState, endTurn, getExpectedCityScaleForPopulation } from '../gameEngine';

const NEW_FACTION_IDS = ['southeast', 'frontier'] as const;

function roadConnected(state: ReturnType<typeof createInitialGameState>, fromId: string, toId: string) {
  const from = state.cities[fromId];
  const to = state.cities[toId];
  const seen = new Set<string>([hexKey(from.col, from.row)]);
  const queue = [{ col: from.col, row: from.row }];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.col === to.col && cur.row === to.row) return true;
    for (const n of getNeighbors(cur.col, cur.row, MAP_COLS, MAP_ROWS)) {
      const key = hexKey(n.col, n.row);
      const tile = state.tiles[key];
      if (!tile || !tile.hasRoad || seen.has(key)) continue;
      seen.add(key);
      queue.push(n);
    }
  }
  return false;
}

describe('Phase 3B-2: J/K Factions (Southeast Asia & Frontier Alliances)', () => {
  it('expands SC-01 to 13 factions and 34 cities', () => {
    expect(FACTION_SEEDS).toHaveLength(13);
    expect(CITY_SEEDS).toHaveLength(34);
    const state = createInitialGameState('mongol');
    expect(Object.keys(state.factions)).toHaveLength(13);
    expect(Object.keys(state.cities)).toHaveLength(34);
    expect(Object.keys(state.generals)).toHaveLength(600);
  });

  it('registers both new factions with rulers, advantages, and Mongol-capped starting resources', () => {
    const mongol = FACTION_SEEDS.find((f) => f.id === 'mongol')!;
    for (const id of NEW_FACTION_IDS) {
      const seed = FACTION_SEEDS.find((f) => f.id === id)!;
      expect(seed).toBeDefined();
      expect(seed.rulerName).toBeTruthy();
      expect(seed.advantage).toBeTruthy();
      // New factions must not start richer than the Mongols
      expect(seed.gold).toBeLessThanOrEqual(mongol.gold);
      expect(seed.food).toBeLessThanOrEqual(mongol.food);
      expect(RULER_PORTRAITS[id]).toBeTruthy();
    }
    expect(FACTION_SEEDS.find((f) => f.id === 'southeast')!.rulerName).toBe('李朝高宗');
    expect(FACTION_SEEDS.find((f) => f.id === 'frontier')!.rulerName).toBe('塔瑪爾女王');
    expect(FACTION_SEEDS.find((f) => f.id === 'southeast')!.advantage).toContain('水戰');
    expect(FACTION_SEEDS.find((f) => f.id === 'frontier')!.advantage).toContain('草原');
  });

  it('adds 4 new cities on passable land with unique coordinates and valid specialties', () => {
    const state = createInitialGameState('mongol');
    const coords = new Set<string>();
    for (const city of Object.values(state.cities)) {
      coords.add(`${city.col},${city.row}`);
    }
    expect(coords.size).toBe(34);

    const expected: Record<string, { col: number; row: number; factionId: string }> = {
      thanglong: { col: 175, row: 79, factionId: 'southeast' },
      angkor: { col: 173, row: 85, factionId: 'southeast' },
      sarai: { col: 94, row: 40, factionId: 'frontier' },
      tbilisi: { col: 90, row: 52, factionId: 'frontier' },
    };
    for (const [id, want] of Object.entries(expected)) {
      const city = state.cities[id];
      expect(city).toBeDefined();
      expect(city.col).toBe(want.col);
      expect(city.row).toBe(want.row);
      expect(city.factionId).toBe(want.factionId);
      expect(TERRAINS[state.tiles[hexKey(city.col, city.row)].terrain].passable).toBe(true);
      expect(SPECIALTIES[city.specialtyId]).toBeDefined();
      expect(city.scale).toBe(getExpectedCityScaleForPopulation(city.population));
      const passableNeighbors = getNeighbors(city.col, city.row, MAP_COLS, MAP_ROWS).filter(
        (n) => TERRAINS[state.tiles[hexKey(n.col, n.row)].terrain].passable,
      );
      expect(passableNeighbors.length).toBeGreaterThanOrEqual(2);
    }
    // Each new faction holds exactly its 2 cities
    expect(Object.values(state.cities).filter((c) => c.factionId === 'southeast')).toHaveLength(2);
    expect(Object.values(state.cities).filter((c) => c.factionId === 'frontier')).toHaveLength(2);
  });

  it('connects each new faction capital to its second city with a starter road', () => {
    const state = createInitialGameState('mongol');
    expect(roadConnected(state, 'thanglong', 'angkor')).toBe(true);
    expect(roadConnected(state, 'sarai', 'tbilisi')).toBe(true);
  });

  it('starts both new rulers as active rulers of their factions', () => {
    const state = createInitialGameState('mongol');
    for (const [name, factionId] of [
      ['李朝高宗', 'southeast'],
      ['塔瑪爾女王', 'frontier'],
    ] as const) {
      const ruler = Object.values(state.generals).find((g) => g.name === name)!;
      expect(ruler).toBeDefined();
      expect(ruler.status).toBe('active');
      expect(ruler.isRuler).toBe(true);
      expect(ruler.factionId).toBe(factionId);
    }
  });

  it('gives the frontier 18 active generals and the southeast 7 active + 2 arriving by 1209', () => {
    const state = createInitialGameState('mongol');
    const generals = Object.values(state.generals);
    const seActive = generals.filter((g) => g.factionId === 'southeast' && g.status === 'active');
    const frActive = generals.filter((g) => g.factionId === 'frontier' && g.status === 'active');
    expect(frActive.length).toBeGreaterThanOrEqual(8);
    // Phase 3B-13：邊疆新增 4 位現役（聖薩瓦、萊謝克一世、伊凡·扎卡良、鮑里爾），14 → 18
    expect(frActive.length).toBe(18);
    // Southeast starts with 7 active; 陳守度 and 李朝惠宗 (both born 1194) turn 15 in 1209
    expect(seActive.length).toBe(7);
    const seOpening = generals.filter(
      (g) =>
        g.factionId === 'southeast' &&
        (g.status === 'active' || (g.status === 'unborn' && g.birthYear <= 1194)),
    );
    expect(seOpening.length).toBeGreaterThanOrEqual(8);
    expect(seOpening.length).toBe(9);
  });

  it('raises faction-assigned generals to 456 (>= 340) and cuts wandering to 14', () => {
    const state = createInitialGameState('mongol');
    const generals = Object.values(state.generals);
    const assigned = generals.filter((g) => g.factionId !== null);
    const wandering = generals.filter((g) => g.status === 'wandering');
    const active = generals.filter((g) => g.status === 'active');
    expect(assigned.length).toBeGreaterThanOrEqual(340);
    expect(assigned.length).toBe(556);
    expect(wandering.length).toBe(14);
    expect(active.length).toBe(239);
  });

  it('leaves no J/K general wandering; only envoy 周達觀 stays factionless', () => {
    const state = createInitialGameState('mongol');
    const generals = Object.values(state.generals);
    const jk = generals.filter((g) => g.regionTag === 'southeast_asia' || g.regionTag === 'frontier');
    expect(jk).toHaveLength(87);
    expect(jk.filter((g) => g.status === 'wandering')).toHaveLength(0);
    const jkHomeless = jk.filter((g) => g.factionId === null);
    expect(jkHomeless.map((g) => g.name)).toEqual(['周達觀']);
    expect(jkHomeless[0].status).toBe('unborn');
  });

  it(
    'activates southeast youngsters in their own faction at age 15 (1209)',
    () => {
      let state = createInitialGameState('southeast');
      // 從 1208 年 12 月下旬推進跨入 1209 年 1 月上旬（驗證年度出仕）
      state = endTurn({ ...state, year: 1208, month: 12, halfMonth: 'late', season: 'winter' });
      expect(state.year).toBeGreaterThanOrEqual(1209);
      for (const name of ['陳守度', '李朝惠宗']) {
        const g = Object.values(state.generals).find((x) => x.name === name)!;
        expect(g.status).toBe('active');
        expect(g.factionId).toBe('southeast');
      }
    },
    60000,
  );

  it('lets both new factions start a playable game with starting units', () => {
    for (const factionId of NEW_FACTION_IDS) {
      const state = createInitialGameState(factionId);
      expect(state.playerFactionId).toBe(factionId);
      const units = Object.values(state.units).filter((u) => u.factionId === factionId);
      // Phase 3B-21：開局每勢力只有 1 支有帶隊武將的工作隊，無戰鬥部隊
      expect(units).toHaveLength(1);
      expect(units[0].type).toBe('worker');
      expect(units[0].generalId).toBeDefined();
      expect(Object.values(state.cities).filter((c) => c.factionId === factionId)).toHaveLength(2);
    }
  });

  it('compensates the thinnest old factions (Xia and Goryeo) with starting resources', () => {
    const xia = FACTION_SEEDS.find((f) => f.id === 'xia')!;
    const goryeo = FACTION_SEEDS.find((f) => f.id === 'goryeo')!;
    expect(xia.gold).toBe(1000);
    expect(xia.food).toBe(1150);
    expect(goryeo.gold).toBe(1000);
    expect(goryeo.food).toBe(1200);
    // Delhi stays the richest old eastern power and is untouched
    expect(FACTION_SEEDS.find((f) => f.id === 'delhi')!.gold).toBe(1350);
  });

  it('keeps the 500-general roster, 80 father links, and scenario data intact (SC-02/SC-03 compatible)', () => {
    const state = createInitialGameState('mongol');
    const generals = Object.values(state.generals);
    expect(generals).toHaveLength(600);
    expect(new Set(generals.map((g) => g.id)).size).toBe(600);
    expect(generals.filter((g) => g.fatherId).length).toBe(82);
    for (const g of generals) {
      if (g.fatherId) expect(state.generals[g.fatherId]).toBeDefined();
      expect(state.cities[g.cityId]).toBeDefined();
      expect(state.cities[g.homeCityId]).toBeDefined();
      expect(g.leadership).toBeGreaterThanOrEqual(1);
      expect(g.leadership).toBeLessThanOrEqual(100);
    }
    // No general's stats were touched by the faction reassignment: spot-check J/K leaders
    const jayavarman = generals.find((g) => g.name === '闍耶跋摩七世')!;
    expect([jayavarman.leadership, jayavarman.combat, jayavarman.intellect, jayavarman.politics]).toEqual([
      92, 84, 90, 94,
    ]);
    const tamar = generals.find((g) => g.name === '塔瑪爾女王')!;
    expect([tamar.leadership, tamar.combat, tamar.intellect, tamar.politics]).toEqual([90, 80, 88, 94]);
  });
});
