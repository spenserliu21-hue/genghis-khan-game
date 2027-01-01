import { describe, expect, it } from 'vitest';
import type { UnitAptitudes, UnitType } from '../../types/game';
import { CITY_SEEDS } from '../../data/eurasiaMap';
import { CULTURAL_UNIT_ORDER, UNIT_COSTS } from '../../data/cultures';
import {
  AI_CULTURE_PRIORITY_BY_CULTURE,
  CULTURE_NODE_ORDER,
  CULTURE_NODES,
  STARTER_CULTURE_NODES_BY_CULTURE,
} from '../../data/cultureTree';
import { ARMY_HALF_MONTH_AP, calcDivisionEquipmentCost } from '../armyCorps';
import {
  canUnlockCultureNode,
  getCultureNodeCost,
  unlockCultureNode,
} from '../cultureTree';
import { createInitialGameState } from '../gameEngine';
import { getGrandUnitCategory } from '../grandBattle';
import {
  applyPoisonOnHit,
  attackTacticalUnit,
  createTacticalBattle,
  endTacticalRound,
  rangedVolley,
  getTacticalMoveCost,
  type TacticalBattle,
  type TacticalCell,
  type TacticalUnitInput,
} from '../tacticalBattle';
import { moveCostForUnit } from '../tacticalBonuses';
import { getUnitIconId } from '../../utils/unitArt';

const APT: UnitAptitudes = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' };

function unit(
  id: string,
  type: UnitType,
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
    hp: opts.hp ?? 1000,
    leadership: opts.leadership ?? 80,
    combat: opts.combat ?? 80,
    aptitudes: APT,
    isCommander: opts.isCommander ?? false,
    morale: opts.morale ?? 80,
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
  };
}

function poisonBattle(): TacticalBattle {
  return createTacticalBattle({
    kind: 'field',
    attackerFactionId: 'mali',
    defenderFactionId: 'song',
    attackerUnits: [unit('a1', 'poison_archer', 'mali', 7, 5, { isCommander: true })],
    defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
    seed: 1,
  });
}

describe('毒箭弓手（2027-01-01）：共享節點＋新兵種', () => {
  it('兵種定義：攻 150／防 110／射程 2，西非特色', () => {
    const spec = UNIT_COSTS.poison_archer;
    expect(spec.label).toBe('毒箭弓手');
    expect(spec.shortGlyph).toBe('毒');
    expect(spec.attack).toBe(150);
    expect(spec.defense).toBe(110);
    expect(spec.range).toBe(2);
    expect(spec.gold).toBe(225);
    expect(spec.food).toBe(150);
    expect(spec.maxAp).toBe(6);
    expect(spec.cultureTag).toBe('西非特色');
    expect(CULTURAL_UNIT_ORDER).toContain('poison_archer');
    expect(CULTURAL_UNIT_ORDER).toHaveLength(17);
  });

  it('文化節點：軍武戰術特色階 150 CP，全勢力可解；節點總數 28 → 29', () => {
    const node = CULTURE_NODES.poison_archer_node;
    expect(node.domain).toBe('war_tactics');
    expect(node.tier).toBe('featured');
    expect(node.cost).toBe(150);
    expect(node.unlocksUnit).toBe('poison_archer');
    expect(node.artPath).toContain('poison_archer.webp');
    expect(CULTURE_NODE_ORDER).toHaveLength(29);
    expect(CULTURE_NODE_ORDER).toContain('poison_archer_node');
  });

  it('馬里開局自帶毒箭弓手（第三個起手），AI 優先第一位', () => {
    expect(STARTER_CULTURE_NODES_BY_CULTURE.west_african).toEqual([
      'merchant_guild',
      'crop_rotation',
      'poison_archer_node',
    ]);
    expect(AI_CULTURE_PRIORITY_BY_CULTURE.west_african[0]).toBe('poison_archer_node');
    const state = createInitialGameState('mali');
    expect(state.factions['mali'].unlockedCultureNodes).toContain('poison_archer_node');
    // 非馬里勢力開局沒有它
    expect(state.factions['song'].unlockedCultureNodes ?? []).not.toContain('poison_archer_node');
  });

  it('其他勢力也可以解鎖（共享節點，非專屬）：蒙古 CP 足夠即可解', () => {
    const s0 = createInitialGameState('mongol');
    const patched = {
      ...s0,
      factions: {
        ...s0.factions,
        mongol: { ...s0.factions.mongol, culturePoints: 500 },
      },
    };
    // 蒙古軍武領域已有 1 項起手（蒙古弓騎兵），費用 150 × 1.15 = 173
    expect(getCultureNodeCost(patched, 'mongol', 'poison_archer_node')).toBe(173);
    expect(canUnlockCultureNode(patched, 'mongol', 'poison_archer_node').ok).toBe(true);
    const res = unlockCultureNode(patched, 'mongol', 'poison_archer_node');
    expect(res.ok).toBe(true);
    expect(res.state.factions['mongol'].culturePoints).toBe(500 - 173);
    expect(res.state.factions['mongol'].unlockedCultureNodes).toContain('poison_archer_node');
  });

  it('其他系統認得新兵種：大會戰歸弓兵、行軍 AP 4、裝備用弓、3D 圖示用弓兵雕像', () => {
    expect(getGrandUnitCategory('poison_archer')).toBe('archer');
    expect(ARMY_HALF_MONTH_AP.poison_archer).toBe(4);
    expect(calcDivisionEquipmentCost('poison_archer', 100)).toEqual({
      horses: 0,
      elephants: 0,
      bows: 100,
      siegeEngines: 0,
      warships: 0,
    });
    expect(getUnitIconId('poison_archer')).toBe('archer');
  });
});

describe('毒箭中毒效果', () => {
  it('遠程齊射命中後目標中毒：士氣 -8、持續 2 回合', () => {
    const battle = poisonBattle();
    const res = rangedVolley(battle, 'a1', 'd1');
    expect(res.ok).toBe(true);
    const target = res.battle.units['d1'];
    expect(target.poisoned).toBe(true);
    expect(target.poisonTurns).toBe(2);
    expect(target.morale).toBe(72);
    expect(res.battle.log.join('')).toContain('中毒');
  });

  it('近戰命中也會中毒；非毒箭兵種不掛毒', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mali',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'poison_archer', 'mali', 7, 5)],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 8, 5)],
      seed: 1,
    });
    const res = attackTacticalUnit(battle, 'a1', 'd1');
    expect(res.ok).toBe(true);
    expect(res.battle.units['d1'].poisoned).toBe(true);

    const control = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'song',
      defenderFactionId: 'mali',
      attackerUnits: [unit('a1', 'chinese_crossbow', 'song', 7, 5)],
      defenderUnits: [unit('d1', 'poison_archer', 'mali', 9, 5)],
      seed: 1,
    });
    const res2 = rangedVolley(control, 'a1', 'd1');
    expect(res2.ok).toBe(true);
    expect(res2.battle.units['d1'].poisoned).toBe(false);
  });

  it('回合結束毒發：每回合損失最大兵力 3%，兩回合後解除', () => {
    const battle = poisonBattle();
    const after = rangedVolley(battle, 'a1', 'd1').battle;
    const hp0 = after.units['d1'].hp;
    const maxHp = after.units['d1'].maxHp;
    const tick = Math.max(1, Math.round(maxHp * 0.03));
    const r1 = endTacticalRound(after);
    expect(r1.units['d1'].hp).toBe(hp0 - tick);
    expect(r1.units['d1'].poisonTurns).toBe(1);
    expect(r1.units['d1'].poisoned).toBe(true);
    const r2 = endTacticalRound(r1);
    expect(r2.units['d1'].hp).toBe(hp0 - tick * 2);
    expect(r2.units['d1'].poisonTurns).toBe(0);
    expect(r2.units['d1'].poisoned).toBe(false);
    const hp2 = r2.units['d1'].hp;
    const r3 = endTacticalRound(r2);
    expect(r3.units['d1'].hp).toBe(hp2);
  });

  it('毒死主將進俘虜池', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mali',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'poison_archer', 'mali', 7, 5)],
      defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 9, 5, { isCommander: true })],
      seed: 1,
    });
    expect(applyPoisonOnHit(battle, 'poison_archer', 'd1')).toBe(true);
    battle.units['d1'].hp = 5;
    const after = endTacticalRound(battle);
    expect(after.units['d1'].hp).toBe(0);
    expect(after.capturedCommanderIds).toContain('d1');
  });

  it('applyPoisonOnHit：非毒箭不掛毒、目標已死不掛毒', () => {
    const battle = poisonBattle();
    expect(applyPoisonOnHit(battle, 'chinese_crossbow', 'd1')).toBe(false);
    expect(battle.units['d1'].poisoned).toBe(false);
    battle.units['d1'].hp = 0;
    expect(applyPoisonOnHit(battle, 'poison_archer', 'd1')).toBe(false);
  });

  it('森林行軍免除移動懲罰（森林 2→1），其他弓兵仍為 2', () => {
    const forestCell: TacticalCell = {
      col: 0,
      row: 0,
      terrain: 'forest',
      elevation: 0,
    };
    const archer = { type: 'poison_archer' as const, traits: [], treasureIds: [] };
    const crossbow = { type: 'chinese_crossbow' as const, traits: [], treasureIds: [] };
    expect(getTacticalMoveCost(forestCell)).toBe(2);
    expect(moveCostForUnit(forestCell, archer, 2)).toBe(1);
    expect(moveCostForUnit(forestCell, crossbow, 2)).toBe(2);
  });
});

describe('城市座標修正（2027-01-01）', () => {
  it('巴格達、薩萊位置不變；南宋三城（臨安、成都、襄陽）對齊長江以南', () => {
    const byId = new Map(CITY_SEEDS.map((c) => [c.id, c]));
    expect([byId.get('baghdad')?.col, byId.get('baghdad')?.row]).toEqual([88, 63]);
    expect([byId.get('linan')?.col, byId.get('linan')?.row]).toEqual([196, 68]);
    expect([byId.get('chengdu')?.col, byId.get('chengdu')?.row]).toEqual([177, 69]);
    expect([byId.get('xiangyang')?.col, byId.get('xiangyang')?.row]).toEqual([185, 69]);
    expect([byId.get('sarai')?.col, byId.get('sarai')?.row]).toEqual([90, 42]);
    const state = createInitialGameState('mongol');
    expect([state.cities['baghdad'].col, state.cities['baghdad'].row]).toEqual([88, 63]);
    expect([state.cities['linan'].col, state.cities['linan'].row]).toEqual([196, 68]);
    expect([state.cities['chengdu'].col, state.cities['chengdu'].row]).toEqual([177, 69]);
    expect([state.cities['xiangyang'].col, state.cities['xiangyang'].row]).toEqual([185, 69]);
    const coords = new Set(Object.values(state.cities).map((c) => `${c.col},${c.row}`));
    expect(coords.size).toBe(42);
  });

  it('蒙古、西夏、大金七城座標對齊地圖 G 真實地理且華北 plains/hills 非沙漠', () => {
    const byId = new Map(CITY_SEEDS.map((c) => [c.id, c]));
    expect([byId.get('karakorum')?.col, byId.get('karakorum')?.row]).toEqual([172, 44]);
    expect([byId.get('kerulen')?.col, byId.get('kerulen')?.row]).toEqual([183, 45]);
    expect([byId.get('zhongdu')?.col, byId.get('zhongdu')?.row]).toEqual([190, 55]);
    expect([byId.get('taiyuan')?.col, byId.get('taiyuan')?.row]).toEqual([185, 57]);
    expect([byId.get('bianjing')?.col, byId.get('bianjing')?.row]).toEqual([188, 61]);
    expect([byId.get('xingqing')?.col, byId.get('xingqing')?.row]).toEqual([177, 56]);
    expect([byId.get('dunhuang')?.col, byId.get('dunhuang')?.row]).toEqual([165, 54]);
  });

  it('華北平原非沙漠且南宋三城位於長江以南、興慶與敦煌維持沙漠邊緣', () => {
    const state = createInitialGameState('jin');
    // 中都、太原、汴京自身與平原鄰格皆非 desert
    for (const cid of ['zhongdu', 'taiyuan', 'bianjing'] as const) {
      const c = state.cities[cid];
      expect(state.tiles[`${c.col},${c.row}`].terrain).not.toBe('desert');
    }
    expect(state.tiles['190,48'].terrain).toBe('plains');
    expect(state.tiles['188,52'].terrain).toBe('plains');
    expect(state.tiles['184,49'].terrain).toBe('plains');
    // 興慶／敦煌仍保留沙漠特徵
    expect(state.tiles['177,56'].terrain).toBe('desert');
    expect(state.tiles['165,54'].terrain).toBe('desert');
    // 南宋三城皆在長江以南（row >= 68）且臨安鄰接東海具海港條件
    for (const cid of ['chengdu', 'xiangyang', 'linan'] as const) {
      expect(state.cities[cid].row).toBeGreaterThanOrEqual(68);
    }
    expect(state.tiles['197,68'].terrain).toBe('ocean');
  });
});
