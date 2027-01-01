/**
 * Phase 3B-25 — 技能與寶物戰場加成（戰鬥線第 6 項）。
 *
 * 純函式、無 DOM：把 §2.3 技能表（28 項）與 §2.4 寶物表（28 件）的
 * 戰場效果解析為傷害／防禦／移動／AP／士氣加成，供戰術引擎
 * （tacticalBattle.ts）與 AI（tacticalAI.ts）共用，單一真相來源。
 *
 * 設計原則：
 * - 乘法疊加：各來源皆為獨立倍率，相乘計入；同一來源只算一次
 *   （光環每方每場只算一次、持有者自身特技與寶物不重複計算）。
 * - 不重複計算：寶物四維加成已由 getEffectiveGeneralStats 流入
 *   統率／武勇（見 tacticalBattleSession.toTacticalUnitInput），
 *   本模組只處理 effectSummary 的戰場效果，不再重算四維加成。
 * - 預設行為不變：無特技／無寶物的部隊，所有倍率皆為 1.00，
 *   傷害計算結果與 Phase 3B-25 之前完全一致。
 *
 * 三類盤點（詳見 docs/PHASE3_4_SPEC.md §2.3／§2.4 與 PROGRESS 3B-25）：
 * - (a) 直接生效：天命可汗、奔襲、神射、突擊、鐵壁、攻城、火器、
 *   水戰、沙行、象兵踐踏、武士道、背水、無雙、死守、忠魂、奇謀；
 *   寶物 TR-01／02／03／04／05／06／07／09／10／15／23／27／28，
 *   以及 TR-08（撤退本就 100% 成功免損，效果已內含）。
 * - (b) 條件觸發（已實作）：背水（兵力低於 40%）、死守（守城戰）、
 *   無雙（單挑）、武士道（兵力低時不潰散）；(b) 已實作（Phase 3B-27）：
 *   築城（城牆自動修復，每回合最大 HP 的 10%，見下方 WALL_REPAIR_RATE
 *   與 defenderHasFortifyTrait；斡耳朵／孫子兵法／雙龍虎符屬世界地圖
 *   層級，見 gameEngine.ts）。
 * - (c) 非戰鬥向、戰場上不生效：名相、善賈、開拓、學者、工匠、
 *   策士、外交、博聞、帝王、寒戰（戰術戰場無季節）；寶物
 *   TR-12／13／14／16／17／18／20／21／22／24／25／26
 *   （TR-16／TR-25 的壽命加成已由 getEffectiveGeneralStats 流入）。
 */
import type { TacticalBattle, TacticalCell, TacticalUnit } from './tacticalBattle';
import { hexDistance } from '../utils/hex';
import type { UnitType } from '../types/game';

export function hasTrait(unit: Pick<TacticalUnit, 'traits'>, trait: string): boolean {
  return (unit.traits ?? []).includes(trait);
}

export function hasTreasure(unit: Pick<TacticalUnit, 'treasureIds'>, treasureId: string): boolean {
  return (unit.treasureIds ?? []).includes(treasureId);
}

export interface BonusPart {
  label: string;
  multiplier: number;
}

export interface BonusResult {
  multiplier: number;
  sources: BonusPart[];
}

function combine(parts: BonusPart[]): BonusResult {
  return {
    multiplier: parts.reduce((m, p) => m * p.multiplier, 1),
    sources: parts,
  };
}

/** 天命可汗光環：友方主將（isCommander）持有時，3 格內友軍攻防 +10%。 */
export function hasKhanAura(battle: TacticalBattle, unit: TacticalUnit): boolean {
  return Object.values(battle.units).some(
    (u) =>
      u.factionId === unit.factionId &&
      u.isCommander &&
      !u.retreated &&
      u.hp > 0 &&
      hasTrait(u, '天命可汗') &&
      hexDistance(u, unit) <= 3
  );
}

/** 蘇魯錠矛光環（TR-01）：同勢力任一單位持有時，全軍騎兵衝鋒 +10%。 */
function factionHasTreasure(battle: TacticalBattle, factionId: string, treasureId: string): boolean {
  return Object.values(battle.units).some(
    (u) =>
      u.factionId === factionId &&
      !u.retreated &&
      u.hp > 0 &&
      hasTreasure(u, treasureId)
  );
}

export type DamageKind = 'melee' | 'ranged' | 'charge' | 'fire' | 'siege';

/**
 * 攻擊方特技倍率。kind 為本次傷害的指令種類。
 * 注意：天命可汗光環的「友軍」包含光環主將本人（距離 0 格）。
 */
export function attackerTraitBonus(
  battle: TacticalBattle,
  attacker: TacticalUnit,
  kind: DamageKind
): BonusResult {
  const parts: BonusPart[] = [];
  const cell = battle.cells[attacker.row]?.[attacker.col];
  if (hasKhanAura(battle, attacker)) {
    parts.push({ label: '天命可汗 +10%', multiplier: 1.1 });
  }
  if (kind === 'charge' && hasTrait(attacker, '突擊')) {
    parts.push({ label: '突擊 +20%', multiplier: 1.2 });
  }
  if (kind === 'ranged' && attacker.category === 'archer' && hasTrait(attacker, '神射')) {
    parts.push({ label: '神射 +20%', multiplier: 1.2 });
  }
  if (hasTrait(attacker, '背水') && attacker.hp < attacker.maxHp * 0.4) {
    parts.push({ label: '背水 +25%', multiplier: 1.25 });
  }
  if (attacker.type === 'kamakura_samurai' && hasTrait(attacker, '武士道')) {
    parts.push({ label: '武士道 +15%', multiplier: 1.15 });
  }
  if (attacker.type === 'indian_war_elephant' && hasTrait(attacker, '象兵踐踏')) {
    parts.push({ label: '象兵踐踏 +20%', multiplier: 1.2 });
  }
  if (kind === 'fire' && hasTrait(attacker, '奇謀')) {
    parts.push({ label: '奇謀 +25%', multiplier: 1.25 });
  }
  if (
    attacker.type === 'warship' &&
    cell?.terrain === 'river' &&
    hasTrait(attacker, '水戰')
  ) {
    parts.push({ label: '水戰 +25%', multiplier: 1.25 });
  }
  return combine(parts);
}

/**
 * 攻擊方寶物倍率。寶物四維加成不算在內（已由
 * getEffectiveGeneralStats 流入統率／武勇）。
 */
export function attackerTreasureBonus(
  battle: TacticalBattle,
  attacker: TacticalUnit,
  defender: TacticalUnit,
  kind: DamageKind
): BonusResult {
  const parts: BonusPart[] = [];
  if (hasTreasure(attacker, 'TR-05')) {
    parts.push({ label: '村正太刀 +15%', multiplier: 1.15 });
  }
  if (attacker.type === 'european_knight' && hasTreasure(attacker, 'TR-03')) {
    parts.push({ label: '杜蘭朵聖劍 +8%', multiplier: 1.08 });
  }
  if (kind === 'ranged' && hasTreasure(attacker, 'TR-06')) {
    parts.push({ label: '金狼弓 +15%', multiplier: 1.15 });
  }
  if (defender.type === 'european_knight' && hasTreasure(attacker, 'TR-27')) {
    parts.push({ label: '薩拉丁聖刃 +15%', multiplier: 1.15 });
  }
  if (attacker.type === 'kamakura_samurai' && hasTreasure(attacker, 'TR-28')) {
    parts.push({ label: '童子切安綱 +20%', multiplier: 1.2 });
  }
  if (
    kind === 'charge' &&
    attacker.category === 'cavalry' &&
    factionHasTreasure(battle, attacker.factionId, 'TR-01')
  ) {
    parts.push({ label: '蘇魯錠矛全軍衝鋒 +10%', multiplier: 1.1 });
  }
  if (
    kind === 'charge' &&
    attacker.type === 'european_knight' &&
    hasTreasure(attacker, 'TR-10')
  ) {
    parts.push({ label: '弗里斯蘭重戰馬 +10%', multiplier: 1.1 });
  }
  return combine(parts);
}

/**
 * 守方減傷倍率（特技＋寶物合併，皆為傷害承受倍率，<1 為減傷）。
 * 防禦 +x% 以 1/(1+x%) 換算（例如防禦 +10% → 承受 ×0.91）。
 */
export function defenderBonus(
  battle: TacticalBattle,
  defender: TacticalUnit
): BonusResult {
  const parts: BonusPart[] = [];
  const cell = battle.cells[defender.row]?.[defender.col];
  const isSiegeDefender =
    battle.kind === 'siege' && defender.factionId === battle.defenderFactionId;
  if (hasKhanAura(battle, defender)) {
    parts.push({ label: '天命可汗防禦 +10%', multiplier: 1 / 1.1 });
  }
  if (hasTrait(defender, '鐵壁') && (isSiegeDefender || defender.defending)) {
    parts.push({ label: '鐵壁 -20%', multiplier: 0.8 });
  }
  if (hasTrait(defender, '死守') && isSiegeDefender) {
    parts.push({ label: '死守 -15%', multiplier: 0.85 });
  }
  if (defender.type === 'kamakura_samurai' && hasTrait(defender, '武士道')) {
    parts.push({ label: '武士道防禦 +15%', multiplier: 1 / 1.15 });
  }
  if (defender.type === 'indian_war_elephant' && hasTrait(defender, '象兵踐踏')) {
    parts.push({ label: '象兵踐踏防禦 +20%', multiplier: 1 / 1.2 });
  }
  if (
    defender.type === 'warship' &&
    cell?.terrain === 'river' &&
    hasTrait(defender, '水戰')
  ) {
    parts.push({ label: '水戰防禦 +25%', multiplier: 0.8 });
  }
  if (isSiegeDefender && hasTreasure(defender, 'TR-04')) {
    parts.push({ label: '天子龍泉寶劍 -8%', multiplier: 0.92 });
  }
  if (isSiegeDefender && hasTreasure(defender, 'TR-23')) {
    parts.push({ label: '紫袍皇冠聖徽 -13%', multiplier: 0.87 });
  }
  if (defender.type === 'european_knight' && hasTreasure(defender, 'TR-03')) {
    parts.push({ label: '杜蘭朵聖劍防禦 +8%', multiplier: 1 / 1.08 });
  }
  return combine(parts);
}

/** 攻城傷害特技倍率：攻城特技對城防結構傷害 +30%。 */
export function siegeTraitBonus(attacker: TacticalUnit): BonusResult {
  return combine(
    hasTrait(attacker, '攻城') ? [{ label: '攻城 +30%', multiplier: 1.3 }] : []
  );
}

/* ------------------------------------------------------------------ */
/* 單挑                                                                 */
/* ------------------------------------------------------------------ */

/**
 * 單挑有效武勇：無雙／背水（兵力低於 40%）／武士道各 +10。
 * 單挑只吃本函式的武勇加成。
 */
export function effectiveDuelCombat(unit: TacticalUnit): number {
  let combat = unit.combat;
  if (hasTrait(unit, '無雙')) combat += 10;
  if (hasTrait(unit, '背水') && unit.hp < unit.maxHp * 0.4) combat += 10;
  if (hasTrait(unit, '武士道')) combat += 10;
  return combat;
}

/** 單挑受傷倍率：勝方有無雙或（背水且兵力低於 40%）時 +25%，有大馬士革月牙彎刀（TR-02）時 +20%。 */
export function duelWoundBonus(winner: TacticalUnit): BonusResult {
  const parts: BonusPart[] = [];
  if (hasTrait(winner, '無雙')) {
    parts.push({ label: '無雙 +25%', multiplier: 1.25 });
  }
  if (hasTrait(winner, '背水') && winner.hp < winner.maxHp * 0.4) {
    parts.push({ label: '背水 +25%', multiplier: 1.25 });
  }
  if (hasTreasure(winner, 'TR-02')) {
    parts.push({ label: '大馬士革月牙彎刀 +20%', multiplier: 1.2 });
  }
  return combine(parts);
}

/* ------------------------------------------------------------------ */
/* 移動與 AP                                                            */
/* ------------------------------------------------------------------ */

/** 特技／寶物帶來的最大 AP 加成：奔襲 +2、汗血寶馬 +2、戰船配羅盤 +2（可疊加）。 */
export function extraMaxAp(
  traits: string[],
  treasureIds: string[],
  type: UnitType
): number {
  let extra = 0;
  if (traits.includes('奔襲')) extra += 2;
  if (treasureIds.includes('TR-07')) extra += 2;
  if (type === 'warship' && treasureIds.includes('TR-15')) extra += 2;
  return extra;
}

/** 火器：火藥／霹靂砲部隊射程 +1。 */
export function extraRange(
  traits: string[],
  type: UnitType
): number {
  if (
    traits.includes('火器') &&
    (type === 'fire_bomb_squad' || type === 'siege_trebuchet')
  ) {
    return 1;
  }
  return 0;
}

/**
 * 單位相關移動消耗：在地形基礎消耗上套用特技／寶物減免。
 * 奔襲：丘陵 2→1（草原基礎已為 1）；沙行／阿拉伯純血駒：沙漠 2→1；
 * 水戰：戰船在渡河格 2→1。不可通行的格（Infinity）不變。
 */
export function moveCostForUnit(
  cell: TacticalCell,
  unit: Pick<TacticalUnit, 'traits' | 'treasureIds' | 'type'>,
  baseCost: number
): number {
  if (!Number.isFinite(baseCost)) return baseCost;
  if (hasTrait(unit, '奔襲') && cell.terrain === 'hills') return 1;
  if (cell.terrain === 'desert' && (hasTrait(unit, '沙行') || hasTreasure(unit, 'TR-09'))) {
    return 1;
  }
  // 毒箭弓手：森林行軍免除移動懲罰（森林 2→1；草原基礎已為 1）。
  if (unit.type === 'poison_archer' && cell.terrain === 'forest') return 1;
  if (
    unit.type === 'warship' &&
    cell.terrain === 'river' &&
    hasTrait(unit, '水戰')
  ) {
    return 1;
  }
  return baseCost;
}

/* ------------------------------------------------------------------ */
/* 士氣潰逃                                                              */
/* ------------------------------------------------------------------ */

/** 潰逃判定門檻：士氣 ≤20 且兵力低於 50% 的部隊，回合結束時可能潰逃。 */
export const ROUT_MORALE_THRESHOLD = 20;
export const ROUT_MAX_HP_RATIO = 0.5;

/**
 * 潰逃免疫：忠魂永不潰逃；武士道兵力低時不潰散（潰逃判定本就只在
 * 兵力低於 50% 時觸發，故等同免疫）；死守在守城戰中不潰散。
 */
export function isRoutImmune(battle: TacticalBattle, unit: TacticalUnit): boolean {
  if (hasTrait(unit, '忠魂')) return true;
  if (hasTrait(unit, '武士道')) return true;
  if (
    hasTrait(unit, '死守') &&
    battle.kind === 'siege' &&
    unit.factionId === battle.defenderFactionId
  ) {
    return true;
  }
  return false;
}

/**
 * 潰逃機率：士氣 20 時 10%、士氣 0 時 30%，線性內插；
 * 天命可汗光環範圍內機率減半。條件不符或免疫時為 0。
 */
export function routChance(battle: TacticalBattle, unit: TacticalUnit): number {
  if (unit.morale > ROUT_MORALE_THRESHOLD) return 0;
  if (unit.hp >= unit.maxHp * ROUT_MAX_HP_RATIO) return 0;
  if (isRoutImmune(battle, unit)) return 0;
  let chance = (30 - unit.morale) / 100;
  if (hasKhanAura(battle, unit)) chance /= 2;
  return chance;
}

/** 鐵壁：圍城消耗（缺糧士氣損失）-25%，每回合 -5 改為 -4。 */
export function supplyMoraleLoss(unit: TacticalUnit): number {
  return hasTrait(unit, '鐵壁') ? 4 : 5;
}

/* ------------------------------------------------------------------ */
/* UI 呈現：部隊攜帶的戰場加成說明                                       */
/* ------------------------------------------------------------------ */

/** 特技的戰場效果說明（僅列戰場上生效者，(c) 類不列）。 */
const TRAIT_BATTLE_LABELS: Record<string, string> = {
  天命可汗: '天命可汗：3 格內友軍攻防 +10%、潰逃機率減半',
  奔襲: '奔襲：最大 AP +2、丘陵移動 2→1',
  神射: '神射：遠程攻擊 +20%',
  突擊: '突擊：騎兵衝鋒 +20%、敵方士氣 -8',
  鐵壁: '鐵壁：守城／固守減傷 20%、圍城士氣損耗 -25%',
  攻城: '攻城：城防傷害 +30%',
  火器: '火器：射程 +1、火攻濺射',
  水戰: '水戰：渡河攻防 +25%、渡河移動 2→1',
  沙行: '沙行：沙漠移動 2→1',
  象兵踐踏: '象兵踐踏：戰象攻防 +20%',
  武士道: '武士道：攻防 +15%、不潰散、單挑武勇 +10',
  背水: '背水：兵力低於 40% 時攻擊 +25%、單挑武勇 +10',
  無雙: '無雙：單挑武勇 +10、單挑受傷 +25%',
  死守: '死守：守城防禦 +15%、守城不潰散',
  忠魂: '忠魂：永不潰逃',
  奇謀: '奇謀：火攻傷害 +25%',
};

/** 寶物的戰場效果說明（僅列戰場上生效者；四維加成已另由統率／武勇體現）。 */
const TREASURE_BATTLE_LABELS: Record<string, string> = {
  'TR-01': '成吉思汗蘇魯錠矛：全軍騎兵衝鋒 +10%',
  'TR-02': '大馬士革月牙彎刀：單挑受傷 +20%',
  'TR-03': '杜蘭朵聖劍：重裝騎士攻防 +8%',
  'TR-04': '天子龍泉寶劍：守城減傷 8%',
  'TR-05': '村正太刀：攻擊 +15%',
  'TR-06': '金狼弓：遠程攻擊 +15%',
  'TR-07': '汗血寶馬：最大 AP +2',
  'TR-08': '斡難白驄：撤退 100% 成功免損（引擎預設行為）',
  'TR-09': '阿拉伯純血駒：沙漠移動 2→1',
  'TR-10': '弗里斯蘭重戰馬：重騎衝鋒 +10%',
  'TR-15': '威尼斯航海羅盤：戰船最大 AP +2',
  'TR-23': '紫袍皇冠聖徽：守城減傷 13%',
  'TR-27': '薩拉丁聖刃：對歐洲騎士傷害 +15%',
  'TR-28': '童子切安綱：鎌倉武士攻擊 +20%',
};

/**
 * 該部隊在戰場上攜帶的加成說明（供戰術戰場 UI 的部隊資訊區顯示）。
 * 列出持有者自身的特技／寶物效果，以及當下適用的光環。
 */
export function describeUnitBattleBonuses(battle: TacticalBattle, unit: TacticalUnit): string[] {
  const labels: string[] = [];
  for (const trait of unit.traits ?? []) {
    const label = TRAIT_BATTLE_LABELS[trait];
    if (label) labels.push(label);
  }
  for (const tid of unit.treasureIds ?? []) {
    const label = TREASURE_BATTLE_LABELS[tid];
    if (label) labels.push(label);
  }
  if (hasKhanAura(battle, unit)) {
    labels.push('天命可汗光環範圍內：攻防 +10%');
  }
  if (
    unit.category === 'cavalry' &&
    factionHasTreasure(battle, unit.factionId, 'TR-01')
  ) {
    labels.push('蘇魯錠矛光環：騎兵衝鋒 +10%');
  }
  return labels;
}

/** 傷害戰報後綴：加成來源列表（無加成時為空字串）。 */
export function formatBonusSuffix(sources: BonusPart[]): string {
  if (sources.length === 0) return '';
  return `（${sources.map((s) => s.label).join('、')}）`;
}

/* ------------------------------------------------------------------ */
/* 築城：攻城戰城牆自動修復（Phase 3B-27，(b) 類第 1 項）               */
/* ------------------------------------------------------------------ */

/** 城牆每回合修復量：最大 HP 的 10%（城牆 200 → 每回合 +20）。 */
export const WALL_REPAIR_RATE = 0.1;

/** 守方是否有存活部隊的帶隊武將持有築城特技（修復觸發條件）。 */
export function defenderHasFortifyTrait(battle: TacticalBattle): boolean {
  return Object.values(battle.units).some(
    (u) =>
      u.factionId === battle.defenderFactionId &&
      !u.retreated &&
      u.hp > 0 &&
      hasTrait(u, '築城')
  );
}

/** 單格城牆每回合修復量（依該格最大 HP 計，不超過上限由呼叫端處理）。 */
export function wallRepairPerRound(structureMaxHp: number): number {
  return Math.round(structureMaxHp * WALL_REPAIR_RATE);
}
