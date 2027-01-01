/**
 * 世界地圖戰鬥傷害結算（Phase 3B-13／3B-25「下一步」，v9 追加）。
 *
 * 世界地圖層原本沒有傷害結算：`moveUnit` 只移動／佔領空地，玩家遭遇
 * 敵軍走戰術戰場 UI，AI 行軍的待處理遭遇戰由 `resolvePendingBattle`
 * 經整套戰術引擎（`autoResolveBattle`）打完。本模組補上世界地圖層的
 * 快速結算，供 AI 對 AI 野戰使用；玩家參戰與攻城戰一律維持整套戰術
 * 引擎（見 `tacticalBattleSession.resolvePendingBattle` 的分流）。
 *
 * 傷害乘法鏈與戰術戰場同一條，不得另立數字：
 * - 基礎傷害 × 特技 × 寶物 × 防禦，全部經由戰術引擎的
 *   `calculateDamage`（`tacticalBattle.ts:729`）算出；本模組只決定
 *   指令種類（弓兵遠程、其餘近戰）與包抄旗標，不重算任何倍率。
 *   （分級制度已於 2026-12-21 由使用者決定移除：帶隊傷害一律相同，
 *   不再有傳奇 ×1.10／名將 ×1.03。）
 * - 技能／寶物加成唯一來源 `tacticalBonuses.ts`，同樣由
 *   `calculateDamage` 內部呼叫。
 * - 扣血／士氣／主將被俘沿用戰術引擎的 `applyDamageToUnit`（已匯出共用）。
 * - 回合結束的士氣潰逃沿用 `endTacticalRound`（與戰術戰場同一規則：
 *   士氣 ≤20 且兵力 <50% 時潰逃率 (30−士氣)/100，天命可汗光環內減半，
 *   忠魂／武士道／守城死守免疫；潰逃者 `retreated=true`，回寫時保留殘兵）。
 * - 快速結算不做單挑，只做傷害互擊。
 *
 * 與戰術戰場的差異（皆為世界地圖層沒有對應概念，故明定取捨）：
 * - 地形壓平：戰術棋盤的地形是按種子隨機生成的，與世界地圖位置無關；
 *   快速結算把棋盤壓成全平原（高低差 0），傷害只由世界地圖輸入決定
 *   （部隊兵種／統率／適性／士氣／相剋／特技／寶物／包抄）。
 *   因此戰船渡河加成與水戰等地形條件加成在快速結算不觸發（AI 行軍
 *   本就不含戰船，見 `gameEngine.runAiTurn` 步驟 6）。
 * - 包抄：以世界地圖位置判定（攻擊方另有友軍鄰接守方所在格即包抄，
 *   傷害 +30%，與 `calculateDamage` 的 flankMultiplier 同源），
 *   不用戰術棋盤上的站位。
 * - 弓兵採遠程（kind='ranged'，神射／金狼弓等遠程加成生效），傷害再
 *   ×0.85，與戰術戰場的 `rangedVolley` 同一折扣；其餘兵種皆近戰。
 *   騎兵衝鋒（kind='charge'）需要直線 2–3 格的戰術站位，世界地圖
 *   快速結算不模擬，統一近戰。
 * - 不計 AP：每支部隊每回合攻擊一次；AP 只在戰術戰場指令層有意義。
 * - 不做火攻／燃燒／固守／鼓舞等指令層行為。
 *
 * 隨機性：只用種子 RNG（mulberry32，戰術引擎同一亂數族），不用
 * Math.random。傷害本身無隨機成分（與 `calculateDamage` 一致）；
 * 隨機只出現在回合結束的潰逃判定（經 `endTacticalRound` 內的
 * `nextRandom` 推進 `battle.rngState`）與戰後的寶物繳獲擲骰
 * （`rollTreasureLoot`）。同一種子結果可重現。
 *
 * 回寫：本模組只產出打完的 `TacticalBattle`；寫回遊戲狀態沿用既有的
 * `applyBattleResultToState`（存活部隊兵力＝殘餘 HP、AP 歸零；陣亡
 * 刪除；潰逃保留殘兵；俘虜池走既有處置；野戰不動都市），不另寫回寫
 * 邏輯。
 */
import { hexDistance } from '../utils/hex';
import type { BonusPart } from './tacticalBonuses';
import {
  applyDamageToUnit,
  applyPoisonOnHit,
  calculateDamage,
  checkVictory,
  endTacticalRound,
  TACTICAL_MAX_ROUNDS,
  type DamageBreakdown,
  type TacticalBattle,
  type TacticalUnit,
} from './tacticalBattle';

/** 弓兵遠程傷害折扣：與戰術戰場 `rangedVolley` 同一數字（近戰的 85%）。 */
export const WORLD_MAP_RANGED_DAMAGE_FACTOR = 0.85;

/** 世界地圖位置（供包抄判定用；key 為戰術單位 id）。 */
export type WorldMapPositions = Record<string, { col: number; row: number }>;

/**
 * 世界地圖單次傷害：與戰術戰場同一乘法鏈。
 *
 * kind 由兵種決定：弓兵類（category 'archer'）為遠程，其餘為近戰。
 * `flanked` 由呼叫端按世界地圖位置判定後傳入（未傳時按戰術棋盤站位
 * 判定，與 `calculateDamage` 預設行為一致）；遠程傷害另 ×0.85
 * （與 `rangedVolley` 相同）。
 */
export function calculateWorldMapDamage(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string,
  opts: { flanked?: boolean } = {}
): DamageBreakdown | null {
  const attacker = battle.units[attackerId];
  if (!attacker) return null;
  const kind = attacker.category === 'archer' ? 'ranged' : 'melee';
  const breakdown = calculateDamage(battle, attackerId, defenderId, {
    kind,
    flanked: opts.flanked,
  });
  if (!breakdown) return null;
  if (kind === 'ranged') {
    return {
      ...breakdown,
      damage: Math.max(1, Math.round(breakdown.damage * WORLD_MAP_RANGED_DAMAGE_FACTOR)),
    };
  }
  return breakdown;
}

/** 快速結算的一次打擊紀錄（供戰報／測試比對）。 */
export interface WorldMapStrike {
  round: number;
  attackerId: string;
  attackerName: string;
  defenderId: string;
  defenderName: string;
  kind: 'melee' | 'ranged';
  damage: number;
  bonusSources: BonusPart[];
}

export interface QuickBattleResult {
  battle: TacticalBattle;
  strikes: WorldMapStrike[];
  /** 實際打的回合數（分出勝負即停；打滿為 TACTICAL_MAX_ROUNDS）。 */
  rounds: number;
}

/** 存活且未潰逃的單位（按 id 排序，結算順序確定）。 */
function livingUnits(battle: TacticalBattle, factionId: string): TacticalUnit[] {
  return Object.values(battle.units)
    .filter((u) => u.factionId === factionId && !u.retreated && u.hp > 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * 世界地圖包抄判定：除攻擊方外，另有同勢力存活部隊在世界地圖上鄰接
 * 守方所在格（六角格距離 ≤1）。無世界位置資料時不包抄。
 */
export function isFlankedOnWorldMap(
  battle: TacticalBattle,
  attackerId: string,
  defenderId: string,
  worldPositions: WorldMapPositions
): boolean {
  const attacker = battle.units[attackerId];
  const defenderPos = worldPositions[defenderId];
  if (!attacker || !defenderPos) return false;
  return Object.values(battle.units).some(
    (u) =>
      u.id !== attackerId &&
      u.factionId === attacker.factionId &&
      !u.retreated &&
      u.hp > 0 &&
      worldPositions[u.id] !== undefined &&
      hexDistance(worldPositions[u.id], defenderPos) <= 1
  );
}

/** 挑目標：存活守軍中兵力最高者（平手取 id 較小者，順序確定）。 */
function pickTarget(battle: TacticalBattle, defenderFactionId: string): TacticalUnit | null {
  const alive = livingUnits(battle, defenderFactionId);
  if (alive.length === 0) return null;
  return alive.reduce((best, u) => (u.hp > best.hp ? u : best), alive[0]);
}

/**
 * 一方打擊階段：每支存活部隊攻擊一次（弓兵遠程、其餘近戰），每次
 * 打擊後即判勝負（守方主將陣亡即攻方獲勝，與 `checkVictory` 一致）。
 */
function strikePhase(
  battle: TacticalBattle,
  attackerFactionId: string,
  defenderFactionId: string,
  worldPositions: WorldMapPositions,
  strikes: WorldMapStrike[]
): TacticalBattle {
  let current = battle;
  for (const attacker of livingUnits(current, attackerFactionId)) {
    if (current.phase !== 'ongoing') break;
    const target = pickTarget(current, defenderFactionId);
    if (!target) break;
    const breakdown = calculateWorldMapDamage(current, attacker.id, target.id, {
      flanked: isFlankedOnWorldMap(current, attacker.id, target.id, worldPositions),
    });
    if (!breakdown) continue;
    const kind = attacker.category === 'archer' ? 'ranged' : 'melee';
    current = applyDamageToUnit(current, target.id, breakdown.damage);
    const poisoned = applyPoisonOnHit(current, attacker.type, target.id);
    strikes.push({
      round: current.round,
      attackerId: attacker.id,
      attackerName: attacker.name,
      defenderId: target.id,
      defenderName: target.name,
      kind,
      damage: breakdown.damage,
      bonusSources: breakdown.bonusSources,
    });
    current.log = [
      ...current.log,
      `${attacker.name}${kind === 'ranged' ? ' 遠程齊射 ' : ' 進攻 '}${target.name}，造成 ${breakdown.damage} 傷害`,
    ];
    if (poisoned) {
      current.log = [...current.log, `${target.name} 中毒（士氣 -8，持續 2 回合）`];
    }
    current = checkVictory(current);
  }
  return current;
}

/**
 * 世界地圖快速結算：以 `calculateDamage` 的同一乘法鏈，讓雙方部隊
 * 逐回合互擊（攻方先、守方後），至多 `TACTICAL_MAX_ROUNDS` 回合。
 *
 * 前置：傳入的戰場應由 `buildBattleFromWorldUnits` 建立（世界部隊已
 * 轉為戰術單位：統率／武勇含寶物加成、特技／寶物／事件修正
 * 皆已帶入）；本函式不修改傳入的戰場，回傳新物件。
 * 地形壓平：棋盤全改為平原（高低差 0），見檔頭說明。
 * 伏擊（`ambushFactionId`）由 `createBattleSession` 在建場時已套用
 * （伏兵方先手無意義於快速結算，但對方全軍士氣 -10 會帶入傷害），
 * 此處不再另行處理。
 */
export function quickResolveBattle(
  battle: TacticalBattle,
  seed = 1,
  opts: { worldPositions?: WorldMapPositions } = {}
): QuickBattleResult {
  const worldPositions = opts.worldPositions ?? {};
  // 地形壓平（見檔頭）：棋盤隨機地形與世界地圖位置無關，壓平後傷害
  // 只由世界地圖輸入決定；不修改傳入的戰場。
  let current: TacticalBattle = {
    ...battle,
    cells: battle.cells.map((row) =>
      row.map((c) => ({ ...c, terrain: 'plains' as const, elevation: 0 }))
    ),
    units: Object.fromEntries(
      Object.entries(battle.units).map(([id, u]) => [
        id,
        { ...u, traits: [...u.traits], treasureIds: [...u.treasureIds] },
      ])
    ),
    capturedCommanderIds: [...battle.capturedCommanderIds],
    log: [...battle.log, `世界地圖快速結算開始（種子 ${seed}）`],
    rngState: seed >>> 0,
  };
  const strikes: WorldMapStrike[] = [];
  let rounds = 0;
  while (current.phase === 'ongoing' && current.round <= TACTICAL_MAX_ROUNDS) {
    rounds = current.round;
    current = strikePhase(
      current,
      current.attackerFactionId,
      current.defenderFactionId,
      worldPositions,
      strikes
    );
    if (current.phase !== 'ongoing') break;
    current = strikePhase(
      current,
      current.defenderFactionId,
      current.attackerFactionId,
      worldPositions,
      strikes
    );
    if (current.phase !== 'ongoing') break;
    // 回合結束：士氣潰逃（`routChance`＋種子 RNG）與回合 +1，皆沿用
    // `endTacticalRound`；回合上限到時 `checkVictory` 判守方勝。
    current = endTacticalRound(current);
  }
  current = checkVictory(current);
  return { battle: current, strikes, rounds };
}
