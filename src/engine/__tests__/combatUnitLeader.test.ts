import { describe, expect, it } from 'vitest';
import type { Unit, UnitAptitudes, UnitType } from '../../types/game';
import { getNeighbors, hexKey } from '../../utils/hex';
import {
  appointGovernor,
  assignUnitLeader,
  canAssignUnitLeader,
  createInitialGameState,
  findIdleGeneralsAtCity,
  isGeneralBusy,
  recruitUnit,
} from '../gameEngine';
import { calculateDamage, createTacticalBattle, type TacticalUnitInput } from '../tacticalBattle';

function mongolState() {
  return createInitialGameState('mongol');
}

/**
 * 合成一支無將巡邏隊駐紮於克魯倫（Phase 3B-21 起開局不再有巡邏隊；
 * 無將部隊只會以舊存檔／過渡狀態出現，季末即解散——此處僅供指派函式測試）。
 */
function leaderlessScoutAtKerulen(state: ReturnType<typeof createInitialGameState>) {
  const city = state.cities.kerulen;
  const scout: Unit = {
    id: 'u_test_scout',
    name: '測試巡邏隊',
    type: 'scout',
    factionId: 'mongol',
    homeCityId: 'kerulen',
    col: city.col,
    row: city.row,
    ap: 9,
    maxAp: 9,
    strength: 100,
  };
  return {
    state: { ...state, units: { ...state.units, [scout.id]: scout } },
    scout,
  };
}

function mongolWorker(state: ReturnType<typeof createInitialGameState>) {
  return Object.values(state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'worker',
  )!;
}

const APT: UnitAptitudes = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' };

function tacticalUnit(
  id: string,
  type: UnitType,
  factionId: string,
  col: number,
  row: number,
  opts: Partial<TacticalUnitInput> = {},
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
  };
}

describe('戰鬥部隊招募 recruitUnit（須指派帶隊武將，Phase 3B-16）', () => {
  it('無指派武將時拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const foodBefore = state.factions.mongol.food;
    const res = recruitUnit(state, 'karakorum', 'scout');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('須指派武將');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
    expect(res.state.factions.mongol.food).toBe(foodBefore);
  });

  it('指派忙碌武將（開局工作隊帶隊者）時拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const leaderId = mongolWorker(state).generalId!;
    const res = recruitUnit(state, 'karakorum', 'mongol_light_cav', leaderId);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('指派駐紮他城的武將時拒絕', () => {
    const state = mongolState();
    const other = findIdleGeneralsAtCity(state, 'kerulen')[0]!;
    const res = recruitUnit(state, 'karakorum', 'scout', other.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於');
  });

  it('指派他勢力武將時拒絕', () => {
    const state = mongolState();
    const songGeneral = Object.values(state.generals).find(
      (g) => g.factionId === 'song' && g.status === 'active',
    )!;
    const res = recruitUnit(state, 'karakorum', 'scout', songGeneral.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於');
  });

  it('成功招募後 unit.generalId 為執行武將，武將仍駐紮招募都市且變忙碌', () => {
    const state = mongolState();
    const executor = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const res = recruitUnit(state, 'karakorum', 'mongol_light_cav', executor.id);
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.type === 'mongol_light_cav' && u.generalId === executor.id,
    )!;
    expect(unit).toBeDefined();
    expect(res.state.generals[executor.id].cityId).toBe('karakorum');
    expect(isGeneralBusy(res.state, executor.id)).toBe(true);
  });

  it('同一武將不能同時帶兩支部隊：帶隊後再招募即拒絕', () => {
    const state = mongolState();
    const executor = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const first = recruitUnit(state, 'karakorum', 'scout', executor.id);
    expect(first.ok).toBe(true);
    const second = recruitUnit(first.state, 'karakorum', 'mongol_light_cav', executor.id);
    expect(second.ok).toBe(false);
    expect(second.error).toContain('已有職務在身');
  });
});

describe('事後指派帶隊武將 assignUnitLeader（Phase 3B-16）', () => {
  it('無將巡邏隊駐紮於第二城（克魯倫）：可指派該城閒置武將', () => {
    const { state, scout } = leaderlessScoutAtKerulen(mongolState());
    expect(scout.generalId).toBeUndefined();
    // 合成巡邏隊駐紮於第二城（克魯倫）
    const city = Object.values(state.cities).find(
      (c) => c.col === scout.col && c.row === scout.row,
    )!;
    expect(city.id).toBe('kerulen');
    const candidate = findIdleGeneralsAtCity(state, city.id)[0]!;
    const res = assignUnitLeader(state, scout.id, candidate.id);
    expect(res.ok).toBe(true);
    expect(res.state.units[scout.id].generalId).toBe(candidate.id);
    expect(isGeneralBusy(res.state, candidate.id)).toBe(true);
    expect(res.state.logs.some((l) => l.text.includes('指派') && l.text.includes(candidate.name))).toBe(true);
  });

  it('指派忙碌武將時拒絕（先任命該城閒置武將為太守，使其忙碌且仍駐紮同城）', () => {
    const { state, scout } = leaderlessScoutAtKerulen(mongolState());
    const city = Object.values(state.cities).find(
      (c) => c.col === scout.col && c.row === scout.row,
    )!;
    const candidate = findIdleGeneralsAtCity(state, city.id)[0]!;
    const governed = appointGovernor(state, city.id, candidate.id);
    expect(governed.ok).toBe(true);
    expect(isGeneralBusy(governed.state, candidate.id)).toBe(true);
    const res = assignUnitLeader(governed.state, scout.id, candidate.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
    expect(res.state.units[scout.id].generalId).toBeUndefined();
  });

  it('指派駐紮他城的武將時拒絕', () => {
    const { state, scout } = leaderlessScoutAtKerulen(mongolState());
    const other = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const res = assignUnitLeader(state, scout.id, other.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於');
  });

  it('部隊已有帶隊武將時拒絕', () => {
    const { state, scout } = leaderlessScoutAtKerulen(mongolState());
    const city = Object.values(state.cities).find(
      (c) => c.col === scout.col && c.row === scout.row,
    )!;
    const first = findIdleGeneralsAtCity(state, city.id)[0]!;
    const assigned = assignUnitLeader(state, scout.id, first.id);
    expect(assigned.ok).toBe(true);
    // 已有帶隊武將的檢查在武將檢查之前，沿用同一人亦應回「已有帶隊武將」
    const res = assignUnitLeader(assigned.state, scout.id, first.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有帶隊武將');
  });

  it('工作隊不可事後指派／更換帶隊武將', () => {
    const state = mongolState();
    const worker = mongolWorker(state);
    const candidate = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const res = assignUnitLeader(state, worker.id, candidate.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('工作隊');
  });

  it('部隊不在我方都市內時拒絕', () => {
    const { state, scout } = leaderlessScoutAtKerulen(mongolState());
    const wild = getNeighbors(scout.col, scout.row, state.mapCols, state.mapRows).find(
      (n) => !state.tiles[hexKey(n.col, n.row)]?.cityId,
    )!;
    const moved = {
      ...state,
      units: { ...state.units, [scout.id]: { ...scout, col: wild.col, row: wild.row } },
    };
    const candidate = findIdleGeneralsAtCity(moved, 'kerulen')[0]!;
    const res = assignUnitLeader(moved, scout.id, candidate.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於我方都市內');
  });

  it('他勢力部隊拒絕指派', () => {
    const base = mongolState();
    const city = base.cities.chengdu;
    const songScout: Unit = {
      id: 'u_test_song_scout',
      name: '測試宋軍巡邏隊',
      type: 'scout',
      factionId: 'song',
      homeCityId: 'chengdu',
      col: city.col,
      row: city.row,
      ap: 9,
      maxAp: 9,
      strength: 100,
    };
    const state = { ...base, units: { ...base.units, [songScout.id]: songScout } };
    const candidate = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const res = assignUnitLeader(state, songScout.id, candidate.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('其他勢力');
  });

  it('未指派武將（undefined）時拒絕', () => {
    const { state, scout } = leaderlessScoutAtKerulen(mongolState());
    expect(canAssignUnitLeader(state, scout.id, undefined).allowed).toBe(false);
    const res = assignUnitLeader(state, scout.id, undefined);
    expect(res.ok).toBe(false);
  });

  it('不存在的部隊拒絕', () => {
    const state = mongolState();
    const candidate = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const res = assignUnitLeader(state, 'unit_nope', candidate.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('找不到指定部隊');
  });
});

// 分級制度已於 2026-12-21 由使用者決定移除（帶隊傷害一律相同）：
// 原「傳奇帶隊 ×1.10」測試改為本項——招募 → unit.generalId → 戰術戰場
// 的帶隊通路不變，但不同武將帶隊的傷害相同，不再有分級加成。
describe('帶隊武將通路：招募 → unit.generalId → 戰術戰場（Phase 3B-16）', () => {
  it('鐵木真帶隊的戰鬥部隊進戰術戰場，傷害與其他武將帶隊相同', () => {
    const state = mongolState();
    const temujin = Object.values(state.generals).find((g) => g.name === '鐵木真')!;
    expect(temujin.cityId).toBe('karakorum');
    const rec = recruitUnit(state, 'karakorum', 'mongol_light_cav', temujin.id);
    expect(rec.ok).toBe(true);
    const unit = Object.values(rec.state.units).find(
      (u) => u.type === 'mongol_light_cav' && u.generalId === temujin.id,
    )!;
    expect(unit.generalId).toBe(temujin.id);

    // 由 unit.generalId 取帶隊武將，餵進戰術戰場（與未來大地圖遭遇觸發同一條線）
    const mkBattle = (leaderId: string, leadership: number, combat: number) =>
      createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          tacticalUnit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
            isCommander: true,
            leadership,
            combat,
            generalId: leaderId,
          }),
        ],
        defenderUnits: [
          tacticalUnit('d1', 'chinese_crossbow', 'song', 8, 5),
        ],
        seed: 1,
      });
    const temujinDamage = calculateDamage(
      mkBattle(temujin.id, temujin.leadership, temujin.combat), 'a1', 'd1',
    )!;
    const other = Object.values(rec.state.generals).find(
      (g) => g.name === '哲別',
    )!;
    const otherDamage = calculateDamage(
      mkBattle(other.id, temujin.leadership, temujin.combat), 'a1', 'd1',
    )!;
    // 同一統率／武勇下，帶隊武將不同、傷害相同（無分級加成）
    expect(temujinDamage.damage).toBe(otherDamage.damage);
    expect('tierMultiplier' in temujinDamage).toBe(false);
  });
});
