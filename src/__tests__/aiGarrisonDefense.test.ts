import { describe, expect, it } from 'vitest';
import {
  AI_GARRISON_THREAT_RADIUS,
  createInitialGameState,
  endTurn,
  findIdleGeneralsAtCity,
  findSiegeDefender,
  getMoveEncounter,
  musterCityDefendersOnAttack,
  recruitUnit,
} from '../engine/gameEngine';
import { getNeighbors, hexDistance } from '../utils/hex';
import type { GameState } from '../types/game';

function spawnPlayerUnitNear(
  state: GameState,
  targetCityId: string,
  unitType: 'worker' | 'scout',
  offsetCol: number,
  offsetRow: number
): { state: GameState; unitId: string } {
  const cap = Object.values(state.cities).find((c) => c.factionId === state.playerFactionId)!;
  const target = state.cities[targetCityId];
  const idle = findIdleGeneralsAtCity(state, cap.id);
  const leader = idle[0];
  const unitId = `test_${unitType}_${leader.id}`;
  return {
    unitId,
    state: {
      ...state,
      units: {
        ...state.units,
        [unitId]: {
          id: unitId,
          name: `測試${unitType}`,
          type: unitType,
          factionId: state.playerFactionId,
          generalId: leader.id,
          homeCityId: cap.id,
          col: target.col + offsetCol,
          row: target.row + offsetRow,
          ap: 9,
          maxAp: 9,
          strength: unitType === 'worker' ? 30 : 100,
        },
      },
    },
  };
}

describe('AI 守城徵兵（不生臨時民兵，完全沒將領才空城）', () => {
  it('非己方武裝部隊進入警戒範圍且城內有閒置武將時，AI 會自動徵兵守城並留駐城格', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const targetCity = state.cities.zhongdu;
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 2000, food: 2000 },
      },
    };
    expect(findSiegeDefender(state, targetCity)).toBeNull();
    expect(AI_GARRISON_THREAT_RADIUS).toBe(10);

    // 將玩家戰鬥部隊放到距中都 5 格處（警戒範圍內）
    const spawned = spawnPlayerUnitNear(state, 'zhongdu', 'scout', -5, 0);
    const after = endTurn(spawned.state);

    const defender = findSiegeDefender(after, after.cities.zhongdu);
    expect(defender).not.toBeNull();
    expect(defender!.factionId).toBe('jin');
    // 城格若已被工作隊佔住，recruitUnit 會配置於鄰接城格（hexDistance <= 1），並留駐守城不追擊
    expect(hexDistance(defender!, targetCity)).toBeLessThanOrEqual(1);
    expect(defender!.generalId).toBeTruthy();

    // 此時攻城會進入正式攻城戰（不再是空城直接佔領）
    const spot = getNeighbors(targetCity.col, targetCity.row, after.mapCols, after.mapRows)[0];
    const ready: GameState = {
      ...after,
      units: {
        ...after.units,
        [spawned.unitId]: { ...after.units[spawned.unitId], col: spot.col, row: spot.row },
      },
    };
    const enc = getMoveEncounter(ready, spawned.unitId, targetCity.col, targetCity.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('siege');
    expect(enc!.targetUnitId).toBe(defender!.id);
  }, 20000);

  it('僅有非武裝工作隊靠近時，AI 不會徵兵守城', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 2000, food: 2000 },
      },
    };
    const spawned = spawnPlayerUnitNear(state, 'zhongdu', 'worker', -3, 0);
    const after = endTurn(spawned.state);
    expect(findSiegeDefender(after, after.cities.zhongdu)).toBeNull();
  }, 20000);

  it('同盟武裝部隊靠近時，AI 不會徵兵守城', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const relKey = ['jin', 'mongol'].sort().join('|');
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 2000, food: 2000 },
      },
      relations: {
        ...state.relations,
        [relKey]: { ...(state.relations[relKey] ?? { value: 60 }), value: 60, status: 'allied' },
      },
    };
    const spawned = spawnPlayerUnitNear(state, 'zhongdu', 'scout', -4, 0);
    const after = endTurn(spawned.state);
    expect(findSiegeDefender(after, after.cities.zhongdu)).toBeNull();
  }, 20000);

  it('城內完全無閒置武將時，不會臨時生出民兵，維持空城可直接佔領', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const newGenerals = { ...state.generals };
    // 把大金所有原本駐紮中都的現役武將調往汴京
    for (const g of Object.values(newGenerals)) {
      if (g.factionId === 'jin' && g.status === 'active' && g.cityId === 'zhongdu') {
        newGenerals[g.id] = { ...g, cityId: 'bianjing' };
      }
    }
    state = {
      ...state,
      generals: newGenerals,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 2000, food: 2000 },
      },
    };
    expect(findIdleGeneralsAtCity(state, 'zhongdu')).toHaveLength(0);

    const spawned = spawnPlayerUnitNear(state, 'zhongdu', 'scout', -4, 0);
    const after = endTurn(spawned.state);
    expect(findSiegeDefender(after, after.cities.zhongdu)).toBeNull();

    const spot = getNeighbors(
      after.cities.zhongdu.col,
      after.cities.zhongdu.row,
      after.mapCols,
      after.mapRows
    )[0];
    const ready: GameState = {
      ...after,
      units: {
        ...after.units,
        [spawned.unitId]: { ...after.units[spawned.unitId], col: spot.col, row: spot.row },
      },
    };
    const enc = getMoveEncounter(ready, spawned.unitId, after.cities.zhongdu.col, after.cities.zhongdu.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('siege');
    expect(enc!.targetUnitId).toBeNull(); // 空城可直接佔領
  }, 20000);

  it('既有測試輔函式檢查：recruitUnit 仍正常運作', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const idle = findIdleGeneralsAtCity(state, 'karakorum');
    const rec = recruitUnit(state, 'karakorum', 'scout', idle[0].id);
    expect(rec.ok).toBe(true);
  });

  it('攻城當下即使國庫現金為 0，只要城內有真實將領與倉庫兵力仍會即時組軍迎戰；無將則維持空城', () => {
    const base = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const zeroGold: GameState = {
      ...base,
      factions: {
        ...base.factions,
        jin: { ...base.factions.jin, gold: 0, food: 0 },
      },
    };
    const mustered = musterCityDefendersOnAttack(zeroGold, 'bianjing');
    expect(mustered.unitId).not.toBeNull();
    expect(mustered.state.units[mustered.unitId!]?.factionId).toBe('jin');

    // 移除城內全部將領後必須維持空城
    const noGens: GameState = {
      ...zeroGold,
      generals: Object.fromEntries(
        Object.entries(zeroGold.generals).map(([id, g]) =>
          g.cityId === 'bianjing' && g.factionId === 'jin'
            ? [id, { ...g, cityId: 'zhongdu' }]
            : [id, g]
        )
      ),
    };
    const emptyRes = musterCityDefendersOnAttack(noGens, 'bianjing');
    expect(emptyRes.unitId).toBeNull();
  });

  it('非中華文化城（巴格達、德里與缺馬的哈拉和林）皆能正確動員實兵，不因兵種解鎖硬編碼而變空城', () => {
    const base = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const baghdadRes = musterCityDefendersOnAttack(base, 'baghdad');
    expect(baghdadRes.unitId).not.toBeNull();
    expect(baghdadRes.state.units[baghdadRes.unitId!]?.factionId).toBe('khwarazm');

    const delhiRes = musterCityDefendersOnAttack(base, 'delhi');
    expect(delhiRes.unitId).not.toBeNull();
    expect(delhiRes.state.units[delhiRes.unitId!]?.factionId).toBe('delhi');

    // 蒙古城倉庫缺馬時，應自動退回 scout 零門檻動員，不會變空城
    const noHorseMongol: GameState = {
      ...base,
      cities: {
        ...base.cities,
        karakorum: {
          ...base.cities.karakorum,
          warehouse: {
            ...(base.cities.karakorum.warehouse ?? {
              soldiers: 5000,
              horses: 0,
              elephants: 0,
              bows: 0,
              siegeEngines: 0,
              warships: 0,
              specialties: {},
            }),
            soldiers: 5000,
            horses: 0,
            bows: 0,
          },
        },
      },
    };
    const karaRes = musterCityDefendersOnAttack(noHorseMongol, 'karakorum');
    expect(karaRes.unitId).not.toBeNull();
    expect(karaRes.state.units[karaRes.unitId!]?.factionId).toBe('mongol');
  });

  it('我方武裝部隊靠近距 AI 都市 ≤ 6 格且城內有 ≥ 2 名閒置將領時，AI 會留守城本陣並派出迎擊軍團出城逼近', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const targetCity = state.cities.zhongdu;
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 2000, food: 2000 },
      },
    };
    expect(findIdleGeneralsAtCity(state, 'zhongdu').length).toBeGreaterThanOrEqual(2);

    const spawned = spawnPlayerUnitNear(state, 'zhongdu', 'scout', -5, 0);
    const playerPos = spawned.state.units[spawned.unitId];
    const startDist = hexDistance(playerPos, targetCity);

    const after = endTurn(spawned.state);
    const jinCombatNearby = Object.values(after.units).filter(
      (u) =>
        u.factionId === 'jin' &&
        u.type !== 'worker' &&
        u.type !== 'warship' &&
        hexDistance(u, targetCity) <= AI_GARRISON_THREAT_RADIUS
    );
    expect(jinCombatNearby.length).toBeGreaterThanOrEqual(2);
    // 至少 1 支留守城格或鄰格（守城本陣）
    expect(jinCombatNearby.some((u) => hexDistance(u, targetCity) <= 1)).toBe(true);
    // 至少 1 支迎擊軍團已出城並朝我方部隊拉近距離
    expect(
      jinCombatNearby.some(
        (u) => u.name.includes('迎擊軍團') && hexDistance(u, playerPos) < startDist
      )
    ).toBe(true);
  }, 20000);
});
