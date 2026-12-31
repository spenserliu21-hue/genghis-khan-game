/**
 * Phase 3C-5 — AI 軍事外交行為（AI 外交／策略決策）。
 *
 * 純函式、不可變狀態：每季由 `endTurn` 步驟 3g（季末結算與歷史事件／
 * 季節奇遇評估之後、季節推進之前）呼叫 `runAiDiplomacy`，對每個 AI
 * 勢力各做至多 1 次外交行動與至多 1 次策略行動（兩者獨立計數，沿用
 * 既有的 `lastDiplomacyTurn`／`lastStrategyTurn` 每對每季限 1 次規則）。
 *
 * 決策一律走既有的 `performDiplomacy`／`performStrategy`（成功率、
 * 費用、執行武將規則皆不動，編年史由既有函式寫入）；本檔只決定
 * 「對誰、用什麼」，並以 `canPerformDiplomacy`／`canPerformStrategy`
 * 為最終合法性守門（金不夠、條件不符、本季已用過時跳過）。
 *
 * 觸發條件與數字皆為本批補寫（SPEC §4.4／§4.5 原只有玩家命令的定義，
 * 沒有 AI 行為的數字），詳見 docs/PHASE3_4_SPEC.md §4.4／§4.5
 * 「AI 行為（Phase 3C-5）」小節。
 *
 * RNG：FNV-1a 字串雜湊＋mulberry32（與戰術引擎同一亂數族），不用
 * Math.random；未傳 seedBase 時以當年年份＋回合數衍生，同一局同一
 * 時間線結果可重現。
 *
 * 循環引用說明：本檔呼叫 gameEngine 的 performDiplomacy／
 * performStrategy 等函式，而 gameEngine 的 endTurn 呼叫本檔的
 * runAiDiplomacy——兩邊皆只在函式內部使用對方的繫結（模組頂層不
 * 呼叫），ESM 循環引用安全（與 historicalEvents／seasonalEncounters
 * 同一模式）。
 */
import type { Faction, GameState, General, PendingTruceProposal } from '../types/game';
import { isLoyaltyExempt } from '../types/game';
import { hexDistance } from '../utils/hex';
import { TURNS_PER_SEASON } from '../utils/calendar';
import { mulberry32 } from './tacticalBattle';
import type { DiplomacyAction, StrategyAction } from './gameEngine';
import {
  canPerformDiplomacy,
  canPerformStrategy,
  countFactionCities,
  DIPLOMACY_ACTION_COSTS,
  DIPLOMACY_TRUCE_TURNS,
  findIdleGeneralsAtCity,
  getAttackBlockReason,
  getEffectiveGeneralStats,
  getFactionPower,
  getRelation,
  getVassalSuzerain,
  performDiplomacy,
  performStrategy,
  STRATEGY_ACTION_COSTS,
} from './gameEngine';

/* ---------------- 補的數字（Phase 3C-5，見 SPEC §4.4／§4.5） ---------------- */

/** 非議和的外交命令：AI 須在代價之外另留的國庫金（避免把國庫花光）。 */
export const AI_DIPLOMACY_GOLD_RESERVE = 200;
/** 策略命令：AI 須在代價之外另留的國庫金。 */
export const AI_STRATEGY_GOLD_RESERVE = 100;
/** 「鄰國」的定義：與我方都市最短六角格距離最近的 N 個勢力。 */
export const AI_NEIGHBOR_COUNT = 3;
/** 戰敗判定：我方戰力 < 敵方戰力 × 此比率，即為打輸。 */
export const AI_LOSING_POWER_RATIO = 0.7;
/** 弱鄰宣戰：目標關係須低於此值（關係差才打）。 */
export const AI_DECLARE_WAR_MAX_RELATION = -20;
/** 弱鄰宣戰：目標都市數須 ≤ 我方都市數 × 此比率。 */
export const AI_DECLARE_WAR_CITY_RATIO = 0.5;
/** 親善強鄰：強鄰關係低於此值時送禮拉關係。 */
export const AI_GIFT_MAX_RELATION = 10;
/** 貿易協定：對方國庫金須 ≥ 此值才算「富裕勢力」。 */
export const AI_TRADE_MIN_TARGET_GOLD = 1000;
/** 燒糧奇襲：對方糧食須 ≥ 此值才算「糧多」。 */
export const AI_BURN_FOOD_MIN_TARGET_FOOD = 800;
/** 離間計：只對忠誠 < 此值的非豁免目標（君主／一門忠誠固定 100，
 * 既有規則已拒絕，此處再以忠誠值過濾，不浪費行動）。 */
export const AI_SOW_DISCORD_MAX_LOYALTY = 90;
/** 散播流言：只對民忠 ≥ 此值的都市使用——民忠已低於此值的都市形同
 * 動盪，流言邊際效益低，AI 改派密探偵察掌握情勢（否則流言永遠可用，
 * 密探偵察將永遠排不到）。 */
export const AI_RUMOR_MIN_CITY_LOYALTY = 60;
/** 玩家宣戰回應：玩家宣戰後 N 季內，弱勢 AI 優先議和。 */
export const AI_PLAYER_WAR_RESPONSE_TURNS = 4 * TURNS_PER_SEASON;

/* ---------------- RNG（FNV-1a＋mulberry32） ---------------- */

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 由 seedBase＋回合＋勢力＋命令衍生一次擲骰用的整數種子。 */
function deriveSeed(seedBase: string, turn: number, factionId: string, action: string): number {
  const rng = mulberry32(hashString(`${seedBase}|${turn}|${factionId}|${action}`));
  return Math.floor(rng() * 2147483646) + 1;
}

/**
 * 兩勢力都市間的最短六角格距離（無都市者回傳 Infinity）。
 */
export function getMinCityDistance(state: GameState, a: string, b: string): number {
  const aCities = Object.values(state.cities).filter((c) => c.factionId === a);
  const bCities = Object.values(state.cities).filter((c) => c.factionId === b);
  if (aCities.length === 0 || bCities.length === 0) return Infinity;
  let best = Infinity;
  for (const ca of aCities) {
    for (const cb of bCities) {
      const d = hexDistance(ca, cb);
      if (d < best) best = d;
    }
  }
  return best;
}

/* ---------------- 局勢衡量 ---------------- */

/** 我方與他方是否交戰中。 */
function isAtWar(state: GameState, a: string, b: string): boolean {
  return getRelation(state, a, b).status === 'war';
}

/** 該勢力是否正在與任何人交戰。 */
function isAtWarWithAnyone(state: GameState, factionId: string): boolean {
  return Object.keys(state.factions).some(
    (otherId) => otherId !== factionId && isAtWar(state, factionId, otherId),
  );
}

/**
 * 是否正在打輸對敵方 E 的戰爭（補的判定，見 SPEC §4.5）：
 * 我方都市少於敵方、或僅剩 1 城、或我方戰力 < 敵方戰力 × 0.7。
 * 戰力＝都市數×100＋戰鬥部隊 strength 總和（getFactionPower）。
 */
export function isLosingWarTo(state: GameState, me: string, enemy: string): boolean {
  const myCities = countFactionCities(state, me);
  const enemyCities = countFactionCities(state, enemy);
  if (myCities < enemyCities) return true;
  if (myCities <= 1) return true;
  return getFactionPower(state, me) < getFactionPower(state, enemy) * AI_LOSING_POWER_RATIO;
}

/** 我方戰力是否弱於敵方（玩家宣戰回應的「弱者」判定）。 */
export function isWeakerThan(state: GameState, me: string, enemy: string): boolean {
  return getFactionPower(state, me) < getFactionPower(state, enemy);
}

/**
 * 鄰國：與我方都市最短六角格距離最近的 N 個勢力（無都市者排除；
 * 距離相同時以勢力 id 字典序決定，結果確定）。
 */
export function getNearestFactions(
  state: GameState,
  factionId: string,
  count: number = AI_NEIGHBOR_COUNT,
): Array<{ factionId: string; distance: number }> {
  const myCities = Object.values(state.cities).filter((c) => c.factionId === factionId);
  if (myCities.length === 0) return [];
  const out: Array<{ factionId: string; distance: number }> = [];
  for (const otherId of Object.keys(state.factions)) {
    if (otherId === factionId) continue;
    const otherCities = Object.values(state.cities).filter((c) => c.factionId === otherId);
    if (otherCities.length === 0) continue;
    let best = Infinity;
    for (const a of myCities) {
      for (const b of otherCities) {
        const d = hexDistance(a, b);
        if (d < best) best = d;
      }
    }
    out.push({ factionId: otherId, distance: best });
  }
  out.sort((a, b) => a.distance - b.distance || a.factionId.localeCompare(b.factionId));
  return out.slice(0, count);
}

/* ---------------- 執行武將 ---------------- */

/** 該勢力全部閒置武將（現役、駐紮任一我方都市、不忙碌；與玩家
 * 尋訪／投資／外交共用同一閒置判定 `findIdleGeneralsAtCity`）。 */
function findIdleGeneralsOfFaction(state: GameState, factionId: string): General[] {
  const out: General[] = [];
  for (const city of Object.values(state.cities)) {
    if (city.factionId !== factionId) continue;
    out.push(...findIdleGeneralsAtCity(state, city.id));
  }
  return out;
}

/**
 * AI 外交執行武將：閒置武將中有效政治最高者（與外交成功率吃政治一致）。
 * 沒有合適武將時回傳 null（該季跳過，不硬塞）。
 */
export function findAiDiplomacyExecutor(state: GameState, factionId: string): General | null {
  const idle = findIdleGeneralsOfFaction(state, factionId);
  if (idle.length === 0) return null;
  idle.sort(
    (a, b) =>
      getEffectiveGeneralStats(state, b).politics - getEffectiveGeneralStats(state, a).politics,
  );
  return idle[0];
}

/**
 * AI 策略執行武將：閒置武將中有效智謀最高者（與策略成功率吃智謀一致）。
 * 沒有合適武將時回傳 null（該季跳過，不硬塞）。
 */
export function findAiStrategyExecutor(state: GameState, factionId: string): General | null {
  const idle = findIdleGeneralsOfFaction(state, factionId);
  if (idle.length === 0) return null;
  idle.sort(
    (a, b) =>
      getEffectiveGeneralStats(state, b).intellect - getEffectiveGeneralStats(state, a).intellect,
  );
  return idle[0];
}

/* ---------------- AI 外交決策 ---------------- */

export interface AiDiplomacyPlan {
  action: DiplomacyAction;
  targetFactionId: string;
  jointWarTargetId?: string;
}

/** AI 外交的資金門檻：議和保命只須付得起代價，其餘命令須另留 200 金。 */
function aiCanAffordDiplomacy(
  state: GameState,
  factionId: string,
  action: DiplomacyAction,
): boolean {
  const faction = state.factions[factionId];
  if (!faction) return false;
  const cost = DIPLOMACY_ACTION_COSTS[action];
  const reserve = action === 'truce' ? 0 : AI_DIPLOMACY_GOLD_RESERVE;
  return faction.gold >= cost + reserve;
}

/**
 * AI 外交決策（每季至多 1 次）。優先順序（見 SPEC §4.5）：
 * 1. 戰敗求和 → 2. 勸降附庸 → 3. 結盟抗敵 → 4. 請求共同出兵 →
 * 5. 弱鄰宣戰 → 6. 親善強鄰 → 7. 貿易協定。
 * 無任何適用者回傳 null。合法性最終由 canPerformDiplomacy 守門。
 */
export function decideAiDiplomacy(
  state: GameState,
  factionId: string,
  executor: General,
): AiDiplomacyPlan | null {
  const myCities = countFactionCities(state, factionId);
  if (myCities === 0) return null;
  const playerId = state.playerFactionId;
  const tryPlan = (plan: AiDiplomacyPlan): AiDiplomacyPlan | null => {
    if (!aiCanAffordDiplomacy(state, factionId, plan.action)) return null;
    const check = canPerformDiplomacy(
      state,
      plan.action,
      plan.targetFactionId,
      executor.id,
      plan.jointWarTargetId,
    );
    return check.allowed ? plan : null;
  };

  // 1. 戰敗求和：正在打輸的戰爭，向打輸最慘的敵方議和。玩家剛宣戰
  // （4 季內）且我方弱於玩家時，即使未達「打輸」門檻亦優先議和。
  const warEnemies = Object.keys(state.factions).filter(
    (otherId) => otherId !== factionId && isAtWar(state, factionId, otherId),
  );
  if (warEnemies.length > 0) {
    const declaredTurn = state.playerDeclaredWars?.[factionId];
    const freshPlayerWar =
      declaredTurn !== undefined &&
      state.turn - declaredTurn <= AI_PLAYER_WAR_RESPONSE_TURNS;
    const losing = warEnemies
      .filter(
        (enemy) =>
          isLosingWarTo(state, factionId, enemy) ||
          (enemy === playerId && freshPlayerWar && isWeakerThan(state, factionId, playerId)),
      )
      .sort(
        (a, b) =>
          getFactionPower(state, factionId) / Math.max(1, getFactionPower(state, a)) -
          getFactionPower(state, factionId) / Math.max(1, getFactionPower(state, b)),
      );
    if (losing.length > 0) {
      const plan = tryPlan({ action: 'truce', targetFactionId: losing[0] });
      if (plan) return plan;
    }
  }

  // 2. 勸降附庸：對只剩 ≤2 城、且我方都市數 ≥ 對方 2 倍的弱小勢力勸降
  // （取都市最少者；同城數時取戰力最低者，再取距離最近者；交戰中或
  // 中立皆可，附庸條件照既有命令）。
  const vassalTargets = Object.keys(state.factions)
    .filter((otherId) => {
      if (otherId === factionId) return false;
      const rel = getRelation(state, factionId, otherId);
      if (rel.status !== 'neutral' && rel.status !== 'war') return false;
      if (getVassalSuzerain(state, otherId) !== null) return false;
      const targetCities = countFactionCities(state, otherId);
      return targetCities > 0 && targetCities <= 2 && myCities >= targetCities * 2;
    })
    .sort(
      (a, b) =>
        countFactionCities(state, a) - countFactionCities(state, b) ||
        getFactionPower(state, a) - getFactionPower(state, b) ||
        getMinCityDistance(state, factionId, a) - getMinCityDistance(state, factionId, b),
    );
  for (const target of vassalTargets) {
    const plan = tryPlan({ action: 'vassal', targetFactionId: target });
    if (plan) return plan;
  }

  // 3. 結盟抗敵：與共同敵人的另一方關係 ≥40 時締結同盟（取關係最高者；
  // 共同敵人＝與我方同一交戰對象交戰，或與其關係 < -20）。
  if (warEnemies.length > 0) {
    const allyTargets = Object.keys(state.factions)
      .filter((otherId) => {
        if (otherId === factionId) return false;
        const rel = getRelation(state, factionId, otherId);
        if (rel.status !== 'neutral' || rel.value < 40) return false;
        if (getVassalSuzerain(state, otherId) !== null) return false;
        return warEnemies.some(
          (enemy) =>
            isAtWar(state, otherId, enemy) ||
            getRelation(state, otherId, enemy).value < -20,
        );
      })
      .sort(
        (a, b) =>
          getRelation(state, factionId, b).value - getRelation(state, factionId, a).value,
      );
    for (const target of allyTargets) {
      const plan = tryPlan({ action: 'ally', targetFactionId: target });
      if (plan) return plan;
    }

    // 4. 請求共同出兵：已有盟友尚未加入我方戰爭時，請其出兵（取關係最高者）。
    const jointTargets = warEnemies;
    const allies = Object.keys(state.factions).filter(
      (otherId) =>
        otherId !== factionId &&
        getRelation(state, factionId, otherId).status === 'allied',
    );
    for (const ally of allies) {
      for (const enemy of jointTargets) {
        if (isAtWar(state, ally, enemy)) continue;
        if (getAttackBlockReason(state, ally, enemy)) continue;
        const plan = tryPlan({
          action: 'joint_war',
          targetFactionId: ally,
          jointWarTargetId: enemy,
        });
        if (plan) return plan;
      }
    }
  }

  // 5. 弱鄰宣戰：未與任何人交戰時，對中立弱小鄰國（都市 ≤ 我方一半、
  // 關係 < -20、且無都市數 ≥ 我方的盟友作強援）宣戰（取都市最少者）。
  if (!isAtWarWithAnyone(state, factionId)) {
    const neighbors = getNearestFactions(state, factionId);
    const weakNeighbors = neighbors
      .filter((n) => {
        const rel = getRelation(state, factionId, n.factionId);
        if (rel.status !== 'neutral') return false;
        if (rel.value >= AI_DECLARE_WAR_MAX_RELATION) return false;
        const targetCities = countFactionCities(state, n.factionId);
        if (targetCities === 0) return false;
        if (targetCities > myCities * AI_DECLARE_WAR_CITY_RATIO) return false;
        // 無強援：該鄰國的盟友都市數皆 < 我方。
        const hasStrongBacker = Object.keys(state.factions).some(
          (otherId) =>
            otherId !== n.factionId &&
            getRelation(state, n.factionId, otherId).status === 'allied' &&
            countFactionCities(state, otherId) >= myCities,
        );
        return !hasStrongBacker;
      })
      .sort(
        (a, b) =>
          countFactionCities(state, a.factionId) - countFactionCities(state, b.factionId),
      );
    for (const n of weakNeighbors) {
      const plan = tryPlan({ action: 'declare_war', targetFactionId: n.factionId });
      if (plan) return plan;
    }
  }

  // 6. 親善強鄰：與強大鄰國（都市 ≥ 我方或戰力 ≥ 我方）關係 < 10 時送禮。
  {
    const neighbors = getNearestFactions(state, factionId);
    const strongNeighbors = neighbors
      .filter((n) => {
        const rel = getRelation(state, factionId, n.factionId);
        if (rel.status !== 'neutral') return false;
        if (rel.value >= AI_GIFT_MAX_RELATION) return false;
        return (
          countFactionCities(state, n.factionId) >= myCities ||
          getFactionPower(state, n.factionId) >= getFactionPower(state, factionId)
        );
      })
      .sort(
        (a, b) =>
          getRelation(state, factionId, a.factionId).value -
            getRelation(state, factionId, b.factionId).value ||
          getFactionPower(state, b.factionId) - getFactionPower(state, a.factionId),
      );
    for (const n of strongNeighbors) {
      const plan = tryPlan({ action: 'gift', targetFactionId: n.factionId });
      if (plan) return plan;
    }
  }

  // 7. 貿易協定：與中立且關係 ≥0 的富裕勢力（國庫金 ≥ 1000）簽貿易
  // （取最富者；貿易加成生效中者不重簽）。
  {
    const tradeTargets = Object.keys(state.factions)
      .filter((otherId) => {
        if (otherId === factionId) return false;
        const rel = getRelation(state, factionId, otherId);
        if (rel.status !== 'neutral' || rel.value < 0) return false;
        if (state.turn < (rel.tradeBonusUntilTurn ?? 0)) return false;
        const target: Faction | undefined = state.factions[otherId];
        return !!target && target.gold >= AI_TRADE_MIN_TARGET_GOLD;
      })
      .sort((a, b) => (state.factions[b]?.gold ?? 0) - (state.factions[a]?.gold ?? 0));
    for (const target of tradeTargets) {
      const plan = tryPlan({ action: 'trade', targetFactionId: target });
      if (plan) return plan;
    }
  }

  return null;
}

/* ---------------- AI 策略決策 ---------------- */

export interface AiStrategyPlan {
  action: StrategyAction;
  targetFactionId: string;
  targetCityId?: string;
  targetGeneralId?: string;
}

/** AI 策略的資金門檻：代價之外另留 100 金。 */
function aiCanAffordStrategy(
  state: GameState,
  factionId: string,
  action: StrategyAction,
): boolean {
  const faction = state.factions[factionId];
  if (!faction) return false;
  return faction.gold >= STRATEGY_ACTION_COSTS[action] + AI_STRATEGY_GOLD_RESERVE;
}

/**
 * AI 策略決策（每季至多 1 次，與外交獨立計數）。
 * 目標優先：交戰敵人（戰力高者優先）→ 中立且關係 < 0 者（關係最差者優先）。
 * 每個目標依序嘗試：離間計 → 燒糧奇襲 → 散播流言（只對民忠 ≥ 60 的都市，
 * 已動盪者跳過） → 密探偵察。
 * 暗殺／內應開門／破城破壞／煽動民變／切斷商路／反間計 AI 暫不主動使用
 * （見 SPEC §4.4：高價／高風險或影響攻城平衡，保留給玩家與後續階段）。
 */
export function decideAiStrategy(
  state: GameState,
  factionId: string,
  executor: General,
): AiStrategyPlan | null {
  if (countFactionCities(state, factionId) === 0) return null;
  const tryPlan = (plan: AiStrategyPlan): AiStrategyPlan | null => {
    if (!aiCanAffordStrategy(state, factionId, plan.action)) return null;
    const check = canPerformStrategy(
      state,
      plan.action,
      plan.targetFactionId,
      executor.id,
      plan.targetCityId,
      plan.targetGeneralId,
    );
    return check.allowed ? plan : null;
  };

  const warEnemies = Object.keys(state.factions)
    .filter((otherId) => otherId !== factionId && isAtWar(state, factionId, otherId))
    .sort((a, b) => getFactionPower(state, b) - getFactionPower(state, a));
  const hostileNeutrals = Object.keys(state.factions)
    .filter((otherId) => {
      if (otherId === factionId) return false;
      const rel = getRelation(state, factionId, otherId);
      return rel.status === 'neutral' && rel.value < 0;
    })
    .sort(
      (a, b) =>
        getRelation(state, factionId, a).value - getRelation(state, factionId, b).value,
    );
  const targets = [...warEnemies, ...hostileNeutrals];

  for (const targetId of targets) {
    // 離間計：忠誠最低的非豁免現役武將，且忠誠 < 90。
    const discordTarget = Object.values(state.generals)
      .filter(
        (g) =>
          g.status === 'active' &&
          g.factionId === targetId &&
          !isLoyaltyExempt(g) &&
          g.loyalty < AI_SOW_DISCORD_MAX_LOYALTY,
      )
      .sort((a, b) => a.loyalty - b.loyalty)[0];
    if (discordTarget) {
      const plan = tryPlan({
        action: 'sow_discord',
        targetFactionId: targetId,
        targetGeneralId: discordTarget.id,
      });
      if (plan) return plan;
    }

    const targetCities = Object.values(state.cities).filter((c) => c.factionId === targetId);
    if (targetCities.length === 0) continue;
    const targetFaction = state.factions[targetId];

    // 燒糧奇襲：對方糧 ≥ 800 時燒糧（取第一座城為目標）。
    if (targetFaction && targetFaction.food >= AI_BURN_FOOD_MIN_TARGET_FOOD) {
      const plan = tryPlan({
        action: 'burn_food',
        targetFactionId: targetId,
        targetCityId: targetCities[0].id,
      });
      if (plan) return plan;
    }

    // 散播流言：民忠最低的敵方都市；若該城民忠已 < 60（形同動盪），
    // 流言邊際效益低，跳過、改派密探。
    const lowestLoyaltyCity = [...targetCities].sort((a, b) => a.loyalty - b.loyalty)[0];
    if (lowestLoyaltyCity && lowestLoyaltyCity.loyalty >= AI_RUMOR_MIN_CITY_LOYALTY) {
      const plan = tryPlan({
        action: 'rumor',
        targetFactionId: targetId,
        targetCityId: lowestLoyaltyCity.id,
      });
      if (plan) return plan;
    }

    // 密探偵察：無更合適的謀略時，收集情報（成功只記編年史）。
    const plan = tryPlan({ action: 'spy', targetFactionId: targetId });
    if (plan) return plan;
  }

  return null;
}

/* ---------------- 每季執行 ---------------- */

export interface AiDiplomacyRunResult {
  state: GameState;
  /** 影響玩家的 AI 行動提示（App 以 toast 顯示後清除）。 */
  alerts: string[];
}

/**
 * 每季 AI 外交／策略執行（由 endTurn 步驟 3g 呼叫）：
 * 每個 AI 勢力各至多 1 次外交行動與 1 次策略行動；沒有合適執行武將、
 * 金不夠、條件不符或本季已用過時該項跳過。所有行動皆走既有命令，
 * 編年史由既有函式寫入；影響玩家的行動（對玩家宣戰、對玩家議和成功、
 * 對玩家用謀略成功、以及對玩家的外交／策略成功）另記入 alerts。
 */
export function runAiDiplomacy(state: GameState, seedBase?: string): AiDiplomacyRunResult {
  const base = seedBase ?? `${state.year}|${state.turn}`;
  let working = state;
  const alerts: string[] = [];
  const playerId = state.playerFactionId;

  const factionIds = Object.keys(working.factions).sort();
  for (const factionId of factionIds) {
    if (factionId === playerId && !working.nationDelegated) continue;
    if (countFactionCities(working, factionId) === 0) continue;

    // 外交行動（至多 1 次）
    const dipExecutor = findAiDiplomacyExecutor(working, factionId);
    if (dipExecutor) {
      const plan = decideAiDiplomacy(working, factionId, dipExecutor);
      if (plan) {
        if (
          plan.action === 'truce' &&
          plan.targetFactionId === playerId &&
          !working.nationDelegated
        ) {
          const proposer = working.factions[factionId];
          const playerFaction = working.factions[playerId];
          const cost = DIPLOMACY_ACTION_COSTS.truce;
          const existingQueue = working.pendingTruceProposals ?? [];
          const alreadyQueued = existingQueue.some(
            (p) => p.proposerFactionId === factionId
          );
          if (proposer && playerFaction && proposer.gold >= cost && !alreadyQueued) {
            const relKey = [factionId, playerId].sort().join('|');
            const prevRel = getRelation(working, factionId, playerId);
            const proposal: PendingTruceProposal = {
              id: `truce_${working.turn}_${factionId}_${playerId}`,
              proposerFactionId: factionId,
              proposerFactionName: proposer.name,
              executorGeneralId: dipExecutor.id,
              executorGeneralName: dipExecutor.name,
              offeredGold: cost,
              truceTurns: DIPLOMACY_TRUCE_TURNS,
              turn: working.turn,
            };
            const logText = `「${proposer.name}」派「${dipExecutor.name}」向「${playerFaction.name}」提出議和停戰 ${DIPLOMACY_TRUCE_TURNS} 季（願獻金 ${cost}），等待我方裁決。`;
            const logEntry = {
              id: `log_truce_${working.turn}_${factionId}`,
              year: working.year,
              season: working.season,
              text: logText,
              type: 'info' as const,
            };
            working = {
              ...working,
              factions: {
                ...working.factions,
                [factionId]: { ...proposer, gold: proposer.gold - cost },
              },
              relations: {
                ...(working.relations ?? {}),
                [relKey]: { ...prevRel, lastDiplomacyTurn: working.turn },
              },
              pendingTruceProposals: [...existingQueue, proposal],
              logs: [logEntry, ...working.logs].slice(0, 120),
            };
            alerts.push(logText);
          }
        } else {
          const res = performDiplomacy(working, {
            action: plan.action,
            targetFactionId: plan.targetFactionId,
            executorGeneralId: dipExecutor.id,
            jointWarTargetId: plan.jointWarTargetId,
            seed: deriveSeed(base, working.turn, factionId, `dip:${plan.action}`),
          });
          if (res.ok) {
            working = res.state;
            if (
              plan.targetFactionId === playerId &&
              (res.success || plan.action === 'declare_war')
            ) {
              // toast 用編年史原文（誰對誰、結果與關鍵數字皆已寫明）。
              const logText = res.state.logs[0]?.text;
              if (logText) alerts.push(logText);
            }
          }
        }
      }
    }

    // 策略行動（至多 1 次，與外交獨立計數）
    const stratExecutor = findAiStrategyExecutor(working, factionId);
    if (stratExecutor) {
      const plan = decideAiStrategy(working, factionId, stratExecutor);
      if (plan) {
        const res = performStrategy(working, {
          action: plan.action,
          targetFactionId: plan.targetFactionId,
          executorGeneralId: stratExecutor.id,
          targetCityId: plan.targetCityId,
          targetGeneralId: plan.targetGeneralId,
          seed: deriveSeed(base, working.turn, factionId, `strat:${plan.action}`),
        });
        if (res.ok) {
          working = res.state;
          if (plan.targetFactionId === playerId && res.success) {
            const logText = res.state.logs[0]?.text;
            if (logText) alerts.push(logText);
          }
        }
      }
    }
  }

  return { state: working, alerts };
}

/** 供測試／UI 使用：確認 isGeneralBusy 未被本檔繞過（閒置判定共用）。 */
export function aiHasIdleGeneral(state: GameState, factionId: string): boolean {
  return findIdleGeneralsOfFaction(state, factionId).length > 0;
}
