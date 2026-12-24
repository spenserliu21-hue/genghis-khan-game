/**
* Phase 3B-26 — 攻城流程／動畫音效／戰報（戰鬥線第 7 項）。
*
* 邏輯層測試（不寫 DOM 快照測試）：
* - getSiegeStructureStatus／siegeStructureStage：城防結構清單與破損階段
* - siegeAttack 後的階段變化（城門受損 → 危殆 → 破損，破門即攻方勝）
* - sfxForBattleCommand：10 項指令 → 戰鬥音效對照
* - playSfx：全部音效種類在無 AudioContext 環境下不拋錯
* - buildFullBattleReport：雙方損失數字、俘虜與戰利品行、攻城標題與城防行、
*   破門回合與攻城手段使用次數
* - getSiegePrepInfo：開戰確認用的城防結構與攻城兵種資訊
* - COMMAND_DESCRIPTIONS：10 項指令皆有說明，攻城手段寫清三種打法與目標選擇
* - applyBattleResultToState 編年史：完整戰報三條（標題／損失／俘虜戰利品）
*
* 戰鬥規則本身不重測（城門 HP 300／箭塔 120／攻城 ×1.5／俘虜 15%／70%／
* 戰利品 50% 皆沿用既有規則，見 tacticalBattle.test.ts／duelCapture.test.ts）；
* 本檔只驗證第 7 項新補的流程、呈現資料與戰報。
*/
import { describe, expect, it} from 'vitest';
import { createInitialGameState, findIdleGeneralsAtCity, recruitUnit} from '../gameEngine';
import type { GameState, Unit, UnitAptitudes, UnitType} from '../../types/game';
import {
applyBattleResultToState,
buildFullBattleReport,
createBattleSession,
getAvailableCommands,
getSiegePrepInfo,
sfxForBattleCommand,
} from '../tacticalBattleSession';
import {
createTacticalBattle,
endTacticalRound,
getSiegeStructureStatus,
siegeAttack,
siegeStructureStage,
type TacticalBattle,
type TacticalUnitInput,
} from '../tacticalBattle';
import { playSfx, type SfxKind} from '../../utils/sound';
import { getNeighbors} from '../../utils/hex';

const APT: UnitAptitudes = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C'};

function unitInput(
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
hp: opts.hp?? 200,
leadership: opts.leadership?? 80,
combat: opts.combat?? 80,
aptitudes: APT,
isCommander: opts.isCommander?? false,
morale: opts.morale?? 80,
treasureIds: opts.treasureIds?? [],
generalId: opts.generalId,
generalName: opts.generalName,
};
}

/** 2v2 野戰：a1／a2（蒙古）vs d1／d2（南宋，皆主將）。 */
function twoCommanderBattle(seed = 1): TacticalBattle {
return createTacticalBattle({
kind: 'field',
attackerFactionId: 'mongol',
defenderFactionId: 'song',
attackerUnits: [
unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5, {
isCommander: true,
generalId: 'gen_a1',
generalName: '蒙古主將',
}),
unitInput('a2', 'mongol_light_cav', 'mongol', 9, 6, { isCommander: true}),
],
defenderUnits: [
unitInput('d1', 'chinese_crossbow', 'song', 8, 5, {
isCommander: true,
treasureIds: ['TR-01'],
generalId: 'gen_d1',
generalName: '南宋主將甲',
}),
unitInput('d2', 'chinese_crossbow', 'song', 9, 5, {
isCommander: true,
generalId: 'gen_d2',
generalName: '南宋主將乙',
}),
],
seed,
});
}

/** 攻城戰：回回霹靂砲在城門射程內（城門於 (11,5)，射程 3）。 */
function siegeBattle(seed = 1): TacticalBattle {
return createTacticalBattle({
kind: 'siege',
attackerFactionId: 'mongol',
defenderFactionId: 'song',
attackerUnits: [
unitInput('a1', 'siege_trebuchet', 'mongol', 9, 5, {
isCommander: true,
generalId: 'gen_a1',
generalName: '蒙古主將',
}),
],
defenderUnits: [
unitInput('d1', 'chinese_heavy_inf', 'song', 12, 5, {
isCommander: true,
generalId: 'gen_d1',
generalName: '南宋主將',
}),
],
seed,
});
}

function baseState(): GameState {
return createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal'});
}

function withUnitHp(battle: TacticalBattle, id: string, hp: number): TacticalBattle {
return {
...battle,
units: {...battle.units, [id]: {...battle.units[id], hp}},
};
}

function withRetreated(battle: TacticalBattle, id: string): TacticalBattle {
return {
...battle,
units: {...battle.units, [id]: {...battle.units[id], retreated: true}},
};
}

function withPhase(
battle: TacticalBattle,
phase: TacticalBattle['phase'],
winnerFactionId: string | null
): TacticalBattle {
return {...battle, phase, winnerFactionId};
}

function withGateHp(battle: TacticalBattle, hp: number): TacticalBattle {
return {
...battle,
cells: battle.cells.map((row) =>
row.map((c) =>
c.structure === 'gate'? {...c, structureHp: hp}: c
)
),
};
}

/** 攻城世界狀態：蒙古戰鬥部隊在南宋都市鄰格，南宋戰鬥部隊駐於城格。 */
function siegeWorldState(): {
state: GameState;
attacker: Unit;
defender: Unit;
cityId: string;
cityName: string;
} {
let state = baseState();
const cityMongol = Object.values(state.cities).find((c) => c.factionId === 'mongol')!;
const idleMongol = findIdleGeneralsAtCity(state, cityMongol.id);
const recruitedAttacker = recruitUnit(state, cityMongol.id, 'scout', idleMongol[0]?.id);
if (!recruitedAttacker.ok) throw new Error(`recruit attacker failed: ${recruitedAttacker.error}`);
state = recruitedAttacker.state;
const attacker = Object.values(state.units).find(
(u) => u.factionId === 'mongol' && u.type === 'scout'
)!;
const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
const idleSong = findIdleGeneralsAtCity(state, city.id);
const recruitedDefender = recruitUnit(state, city.id, 'scout', idleSong[0]?.id);
if (!recruitedDefender.ok) throw new Error(`recruit defender failed: ${recruitedDefender.error}`);
state = recruitedDefender.state;
const defender = Object.values(state.units).find(
(u) => u.factionId === 'song' && u.type === 'scout'
)!;
const spot = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
const patched: GameState = {
...state,
units: {
...state.units,
[attacker.id]: {...attacker, col: spot.col, row: spot.row},
[defender.id]: {...defender, col: city.col, row: city.row},
},
};
return {
state: patched,
attacker: patched.units[attacker.id],
defender: patched.units[defender.id],
cityId: city.id,
cityName: city.name,
};
}

describe('siegeStructureStage（城防破損階段）', () => {
it('滿血為完好，>2/3 完好、>1/3 受損、>0 危殆、0 破損', () => {
expect(siegeStructureStage(150, 150)).toBe('intact');
expect(siegeStructureStage(101, 150)).toBe('intact');
expect(siegeStructureStage(100, 150)).toBe('damaged');
expect(siegeStructureStage(51, 150)).toBe('damaged');
expect(siegeStructureStage(50, 150)).toBe('critical');
expect(siegeStructureStage(1, 150)).toBe('critical');
expect(siegeStructureStage(0, 150)).toBe('broken');
});
});

describe('getSiegeStructureStatus（城防結構清單）', () => {
it('攻城戰有 1 城門（300）／2 箭塔（120）／6 城牆（200）', () => {
const status = getSiegeStructureStatus(siegeBattle());
expect(status.filter((s) => s.kind === 'gate')).toHaveLength(1);
expect(status.filter((s) => s.kind === 'tower')).toHaveLength(2);
expect(status.filter((s) => s.kind === 'wall')).toHaveLength(6);
const gate = status.find((s) => s.kind === 'gate')!;
expect(gate.hp).toBe(300);
expect(gate.maxHp).toBe(300);
expect(gate.stage).toBe('intact');
expect(gate.label).toBe('城門');
expect(status.find((s) => s.kind === 'tower')!.hp).toBe(120);
expect(status.find((s) => s.kind === 'wall')!.hp).toBe(200);
});

it('野戰無城防結構', () => {
expect(getSiegeStructureStatus(twoCommanderBattle())).toEqual([]);
});

it('砲擊後城門階段變化：受損 → 危殆 → 破損，破門即攻方勝', () => {
const battle = siegeBattle();
const first = siegeAttack(battle, 'a1', 11, 5);
expect(first.ok).toBe(true);
const afterFirst = getSiegeStructureStatus(first.battle).find((s) => s.kind === 'gate')!;
// 霹靂砲一擊約 120 傷害，城門殘 180／300 → 受損
expect(afterFirst.hp).toBe(180);
expect(afterFirst.stage).toBe('damaged');
expect(first.battle.phase).toBe('ongoing');
// 每回合每單位僅能行動一次，換回合後再砲擊第二次
const second = siegeAttack(endTacticalRound(first.battle), 'a1', 11, 5);
expect(second.ok).toBe(true);
const afterSecond = getSiegeStructureStatus(second.battle).find((s) => s.kind === 'gate')!;
// 第二擊城門殘 60／300 → 危殆
expect(afterSecond.hp).toBe(60);
expect(afterSecond.stage).toBe('critical');
expect(second.battle.phase).toBe('ongoing');
// 第三回合再砲擊破門
const third = siegeAttack(endTacticalRound(second.battle), 'a1', 11, 5);
expect(third.ok).toBe(true);
const afterThird = getSiegeStructureStatus(third.battle).find((s) => s.kind === 'gate')!;
expect(afterThird.hp).toBe(0);
expect(afterThird.stage).toBe('broken');
expect(third.battle.phase).toBe('attacker_won');
});
});

describe('sfxForBattleCommand（指令 → 戰鬥音效）', () => {
it('10 項指令各有對應音效', () => {
expect(sfxForBattleCommand('melee')).toBe('battle_attack');
expect(sfxForBattleCommand('flank')).toBe('battle_attack');
expect(sfxForBattleCommand('ranged')).toBe('battle_ranged');
expect(sfxForBattleCommand('charge')).toBe('battle_charge');
expect(sfxForBattleCommand('fire')).toBe('battle_fire');
expect(sfxForBattleCommand('siege')).toBe('battle_siege');
expect(sfxForBattleCommand('duel')).toBe('battle_duel');
expect(sfxForBattleCommand('retreat')).toBe('battle_move');
expect(sfxForBattleCommand('defend')).toBe('click');
expect(sfxForBattleCommand('rally')).toBe('click');
});
});

describe('playSfx（戰鬥音效不拋錯）', () => {
it('全部音效種類在無 AudioContext 環境下可呼叫', () => {
const kinds: SfxKind[] = [
'click',
'build',
'demolish',
'coin',
'turn',
'milestone',
'battle_move',
'battle_attack',
'battle_ranged',
'battle_charge',
'battle_fire',
'battle_siege',
'battle_breach',
'battle_duel',
'battle_victory',
'battle_defeat',
'battle_capture',
];
for (const kind of kinds) {
expect(() => playSfx(kind, true)).not.toThrow();
expect(() => playSfx(kind, false)).not.toThrow();
}
});
});

describe('buildFullBattleReport（完整戰報）', () => {
it('野戰：標題含勝方與回合，雙方損失數字正確（陣亡計全額）', () => {
const state = baseState();
let battle = twoCommanderBattle();
battle = withUnitHp(battle, 'a1', 120); // 攻方 a1 損兵 80
battle = withUnitHp(battle, 'a2', 0); // 攻方 a2 陣亡，損兵 200
battle = withRetreated(battle, 'd1'); // 守方 d1 撤退，殘兵 200、損兵 0
battle = withUnitHp(battle, 'd2', 150); // 守方 d2 損兵 50
battle = withPhase(battle, 'attacker_won', 'mongol');
const report = buildFullBattleReport(state, battle, {}, null);
expect(report.title).toContain('野戰：蒙古帝國獲勝');
expect(report.title).toContain('第 1 回合');
expect(report.attackerLoss.damageTaken).toBe(280);
expect(report.attackerLoss.killedNames).toEqual(['a2']);
expect(report.attackerLossLine).toContain('攻方蒙古帝國：陣亡 1（a2）、撤退 0、存活 1，損兵 280');
expect(report.defenderLoss.damageTaken).toBe(50);
expect(report.defenderLoss.retreatedNames).toEqual(['d1']);
expect(report.defenderLossLine).toContain('守方南宋：陣亡 0、撤退 1、存活 1，損兵 50');
expect(report.siegeLine).toBeNull();
expect(report.lines).toHaveLength(4);
});

it('無俘虜時俘虜戰利品行寫明原因', () => {
const state = baseState();
const battle = withPhase(twoCommanderBattle(), 'attacker_won', 'mongol');
const report = buildFullBattleReport(
state,
battle,
{},
{ looted: false, treasureId: null, roll: 0.7}
);
expect(report.captiveLootLine).toContain('俘虜：無');
expect(report.captiveLootLine).toContain('戰利品：未繳獲（本戰無俘虜可繳獲）');
});

it('有俘虜時逐位寫處置，戰利品有繳獲寫寶物名', () => {
const state = baseState();
let battle = twoCommanderBattle();
battle = {...battle, capturedCommanderIds: ['d1']};
battle = withPhase(battle, 'attacker_won', 'mongol');
const report = buildFullBattleReport(
state,
battle,
{ d1: 'ransom'},
{ looted: true, treasureId: 'TR-01', roll: 0.2}
);
expect(report.captiveLootLine).toContain('俘虜 1 位：南宋主將甲（贖回（得金 300））');
expect(report.captiveLootLine).toContain('戰利品：繳獲寶物「');
});

it('攻城戰：標題含都市名、城門狀態與攻陷結果，城防行列出三種結構', () => {
const state = baseState();
let battle = siegeBattle();
battle = withGateHp(battle, 0);
battle = withPhase(battle, 'attacker_won', 'mongol');
const report = buildFullBattleReport(
state,
battle,
{},
{ looted: false, treasureId: null, roll: 0.7},
{ capturedCityName: '臨安', siegeCityName: '臨安'}
);
expect(report.title).toContain('攻城戰「臨安」：蒙古帝國獲勝');
expect(report.title).toContain('城門已破');
expect(report.title).toContain('攻陷「臨安」');
expect(report.siegeLine).toContain('城防：城門 0／300（破損）');
expect(report.siegeLine).toContain('箭塔 120／120（完好）、120／120（完好）');
expect(report.siegeLine).toContain('城牆合計 1200／1200');
expect(report.lines).toHaveLength(5);
});

it('攻城戰守方獲勝：標題寫城門殘量與未攻陷', () => {
const state = baseState();
let battle = siegeBattle();
battle = withGateHp(battle, 60);
battle = withPhase(battle, 'defender_won', 'song');
const report = buildFullBattleReport(
state,
battle,
{},
{ looted: false, treasureId: null, roll: 0.7},
{ siegeCityName: '臨安'}
);
expect(report.title).toContain('攻城戰「臨安」：南宋獲勝');
expect(report.title).toContain('城門殘 60／300');
expect(report.title).toContain('未攻陷');
expect(report.siegeLine).toContain('城門 60／300（危殆）');
});
});

describe('siegeAttack 追蹤（破門回合與攻城次數）', () => {
it('開戰時破門回合為 null、攻城次數為 0', () => {
const battle = siegeBattle();
expect(battle.gateBreachedRound).toBeNull();
expect(battle.siegeAttackCount).toBe(0);
});

it('砲擊計次、城門破了記下當回合（只記第一次）', () => {
const battle = siegeBattle();
const first = siegeAttack(battle, 'a1', 11, 5);
expect(first.ok).toBe(true);
expect(first.battle.siegeAttackCount).toBe(1);
expect(first.battle.gateBreachedRound).toBeNull();
const second = siegeAttack(endTacticalRound(first.battle), 'a1', 11, 5);
expect(second.ok).toBe(true);
expect(second.battle.siegeAttackCount).toBe(2);
expect(second.battle.gateBreachedRound).toBeNull();
const third = siegeAttack(endTacticalRound(second.battle), 'a1', 11, 5);
expect(third.ok).toBe(true);
expect(third.battle.siegeAttackCount).toBe(3);
expect(third.battle.gateBreachedRound).toBe(3);
expect(third.battle.phase).toBe('attacker_won');
});

it('未成功的攻城攻擊不計次', () => {
const battle = siegeBattle();
// 目標不是城防結構（平原格），拒絕且不計次
const failed = siegeAttack(battle, 'a1', 9, 6);
expect(failed.ok).toBe(false);
expect(failed.battle.siegeAttackCount).toBe(0);
expect(failed.battle.gateBreachedRound).toBeNull();
});
});

describe('buildFullBattleReport 攻城行追加（破門回合／攻城次數）', () => {
it('破門戰：城防行寫破門回合與攻城攻擊次數', () => {
const state = baseState();
let battle = siegeBattle();
battle = siegeAttack(battle, 'a1', 11, 5).battle;
battle = siegeAttack(endTacticalRound(battle), 'a1', 11, 5).battle;
battle = siegeAttack(endTacticalRound(battle), 'a1', 11, 5).battle;
battle = withPhase(battle, 'attacker_won', 'mongol');
const report = buildFullBattleReport(
state,
battle,
{},
{ looted: false, treasureId: null, roll: 0.7},
{ capturedCityName: '臨安', siegeCityName: '臨安'}
);
expect(report.siegeLine).toContain('城門於第 3 回合攻破');
expect(report.siegeLine).toContain('攻城攻擊 3 次');
});

it('未破門：城防行不寫破門回合與攻城次數', () => {
const state = baseState();
let battle = siegeBattle();
battle = withGateHp(battle, 60);
battle = withPhase(battle, 'defender_won', 'song');
const report = buildFullBattleReport(
state,
battle,
{},
{ looted: false, treasureId: null, roll: 0.7},
{ siegeCityName: '臨安'}
);
expect(report.siegeLine).not.toContain('攻破');
expect(report.siegeLine).not.toContain('攻城攻擊');
});
});

describe('getSiegePrepInfo（攻城準備資訊）', () => {
it('回傳開戰時城防初始值與參戰部隊數，無攻城兵種時名單為空', () => {
const { state, attacker} = siegeWorldState();
const prep = getSiegePrepInfo(state, attacker.id);
expect(prep).not.toBeNull();
expect(prep!.gateHp).toBe(300);
expect(prep!.towerCount).toBe(2);
expect(prep!.towerHp).toBe(120);
expect(prep!.wallCount).toBe(6);
expect(prep!.wallHp).toBe(200);
expect(prep!.attackerCount).toBe(1);
expect(prep!.siegeUnitNames).toEqual([]);
});

it('鄰接的攻城兵種列入名單與參戰數', () => {
const { state, attacker} = siegeWorldState();
const occupied = new Set(Object.values(state.units).map((u) => `${u.col},${u.row}`));
const spot = getNeighbors(attacker.col, attacker.row, state.mapCols, state.mapRows).find(
(n) => !occupied.has(`${n.col},${n.row}`)
)!;
const patched: GameState = {
...state,
units: {
...state.units,
siege1: {
...attacker,
id: 'siege1',
name: '霹靂砲隊',
type: 'siege_trebuchet',
col: spot.col,
row: spot.row,
},
},
};
const prep = getSiegePrepInfo(patched, attacker.id);
expect(prep!.attackerCount).toBe(2);
expect(prep!.siegeUnitNames).toEqual(['霹靂砲隊']);
});

it('不存在的部隊與非戰鬥部隊回傳 null', () => {
const { state} = siegeWorldState();
expect(getSiegePrepInfo(state, 'no-such-unit')).toBeNull();
const worker = Object.values(state.units).find((u) => u.type === 'worker')!;
expect(getSiegePrepInfo(state, worker.id)).toBeNull();
});
});

describe('COMMAND_DESCRIPTIONS（指令說明）', () => {
it('10 項指令皆有說明，攻城手段寫清三種打法與目標選擇', () => {
const cmds = getAvailableCommands(siegeBattle(), 'a1');
expect(cmds).toHaveLength(10);
for (const cmd of cmds) {
expect(cmd.description).toBeTruthy();
}
const siege = cmds.find((c) => c.id === 'siege')!;
expect(siege.description).toContain('雲梯');
expect(siege.description).toContain('衝車');
expect(siege.description).toContain('砲擊');
expect(siege.description).toContain('城門');
expect(siege.description).toContain('箭塔');
expect(siege.description).toContain('×1.5');
});
});

describe('applyBattleResultToState 寫入完整戰報（編年史）', () => {
it('攻城勝利回寫：編年史最上方為戰報標題（milestone），其後為雙方損失與俘虜戰利品', () => {
const { state, attacker, defender, cityId, cityName} = siegeWorldState();
const session = createBattleSession(state, attacker.id, defender.id, 1, {
forceKind: 'siege',
targetCityId: cityId,
});
if ('error' in session) throw new Error(session.error);
// 模擬終局：攻方勝、城門已破、守方主將陣亡、攻方發起部隊殘兵
let finished = withPhase(session.battle, 'attacker_won', 'mongol');
finished = withGateHp(finished, 0);
finished = withUnitHp(finished, defender.id, 0);
finished = withUnitHp(finished, attacker.id, 120);
const { state: next, summary} = applyBattleResultToState(state, finished, {
siegeCityId: cityId,
siegeAttackerUnitId: attacker.id,
});
expect(summary.capturedCityName).toBe(cityName);
const logs = next.logs;
expect(logs[0].type).toBe('milestone');
expect(logs[0].text).toContain(`攻城戰「${cityName}」：蒙古帝國獲勝`);
expect(logs[0].text).toContain('城門已破');
expect(logs[0].text).toContain(`攻陷「${cityName}」`);
expect(logs[1].text).toContain('攻方蒙古帝國：');
expect(logs[1].text).toContain('損兵');
expect(logs[2].text).toContain('守方南宋：');
expect(logs[2].text).toContain('陣亡 1');
expect(logs[3].text).toContain('俘虜：無');
expect(logs[3].text).toContain('戰利品：未繳獲');
// 既有條目仍在：攻陷都市改屬
expect(logs.some((l) => l.text.includes(`攻陷「${cityName}」，都市改屬`))).toBe(true);
});
});
