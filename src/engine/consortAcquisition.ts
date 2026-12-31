/**
 * 妃子來源與血緣／婚姻倫常判定引擎。
 *
 * 支援四大主要來源管道：
 * 1. 開局既有後宮（initialConsorts.ts）
 * 2. 戰場俘虜納妃（俘虜敵方君主或有配偶武將時，有機會將其妃子／夫人納入後宮）
 * 3. 滅國接收納妃（攻滅敵方勢力時，接收其殘餘後宮妃子）
 * 4. 伊斯蘭商人引介（年度條件事件，每年最多觸發 1 次，由帝王決定是否花費 600 金納入後宮）
 * 5. 聯姻／俘虜衍生鏈（子女與他國武將或他國王室通婚後，再被俘虜時受血緣／婚姻倫常判定限制）
 */
import { CULTURES } from '../data/cultures';
import type {
  Consort,
  ConsortSource,
  CultureId,
  GameState,
  General,
  LogEntry,
  PendingConsortOffer,
  Season,
} from '../types/game';
import type { ActionResult } from './gameEngine';
import { createConsortProfile, getRulerGeneral } from './royalFamily';
import { recordConsortTheftFeud } from './warProgression';

export const ISLAMIC_MERCHANT_CONSORT_COST = 600;
export const ISLAMIC_MERCHANT_VISIT_CHANCE = 0.35;
export const ISLAMIC_MERCHANT_TRADE_BONUS_CHANCE = 0.55;
export const ISLAMIC_MERCHANT_WINTER_CHANCE = 0.65;
export const BATTLE_CAPTURE_RULER_CONSORT_CHANCE = 0.65;
export const BATTLE_CAPTURE_GENERAL_SPOUSE_CHANCE = 0.55;

export const CONSORT_SOURCE_LABELS: Record<ConsortSource, string> = {
  initial: '開局皇后',
  battle_capture: '戰場俘獲',
  faction_eliminated: '滅國接收',
  islamic_merchant: '伊斯蘭商人引介',
  marriage: '王室聯姻',
  banquet: '宴會迎請',
  event: '歷史事件',
};

const EXOTIC_MERCHANT_CULTURES: CultureId[] = [
  'islamic',
  'indian',
  'byzantine',
  'egyptian',
  'west_european',
  'south_chinese',
  'japanese',
  'korean',
  'southeast',
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function makeRng(seed: number): () => number {
  let a = (seed >>> 0) || 123456789;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let consortLogSeq = 1;

function appendConsortLog(
  logs: LogEntry[],
  year: number,
  season: Season,
  text: string,
  type: LogEntry['type'] = 'milestone'
): LogEntry[] {
  return [
    {
      id: `consort_${Date.now()}_${consortLogSeq++}`,
      year,
      season,
      text,
      type,
    },
    ...logs,
  ].slice(0, 120);
}

/**
 * 檢查某位妃子／夫人是否可納入指定勢力君主的後宮（血緣與婚姻倫常判定）。
 */
export function canClaimConsortForRuler(
  state: GameState,
  victorFactionId: string,
  consort: Consort,
  opts?: { ignoreSpouseBlock?: boolean }
): { allowed: boolean; reason?: string } {
  const victorFaction = state.factions[victorFactionId];
  if (!victorFaction) return { allowed: false, reason: '找不到目標勢力。' };
  const ruler = getRulerGeneral(state, victorFactionId);
  if (!ruler) return { allowed: false, reason: '君主不在位，無法納妃。' };

  if ((victorFaction.harem ?? []).some((c) => c.id === consort.id)) {
    return { allowed: false, reason: '該妃子已在本國後宮之中。' };
  }

  // 1. 血緣倫常檢查：女兒、孫女（向上追 4 代父系）、同父姊妹、直系王室血脈
  if (consort.fatherGeneralId && consort.fatherGeneralId === ruler.id) {
    return { allowed: false, reason: '受血緣倫常限制（直系親屬／姊妹），無法納入後宮。' };
  }
  if (consort.lineageRootId && consort.lineageRootId === ruler.id) {
    return { allowed: false, reason: '受血緣倫常限制（直系親屬／姊妹），無法納入後宮。' };
  }
  if (
    ruler.fatherId &&
    consort.fatherGeneralId &&
    ruler.fatherId === consort.fatherGeneralId
  ) {
    return { allowed: false, reason: '受血緣倫常限制（直系親屬／姊妹），無法納入後宮。' };
  }
  let cursor = consort.fatherGeneralId ? state.generals[consort.fatherGeneralId] : undefined;
  for (let hop = 0; hop < 4 && cursor?.fatherId; hop++) {
    if (cursor.fatherId === ruler.id) {
      return { allowed: false, reason: '受血緣倫常限制（直系親屬／姊妹），無法納入後宮。' };
    }
    cursor = state.generals[cursor.fatherId];
  }

  // 2. 婚姻倫常檢查：若配偶為目前效力於本勢力的現役將領（且非君主本人），不得強納部屬之妻。
  //    例外：亡國之君的舊妃子（faction_eliminated / ignoreSpouseBlock）不受此限，即使亡國之君已被登用為臣子仍可納妾。
  if (
    !opts?.ignoreSpouseBlock &&
    consort.source !== 'faction_eliminated' &&
    consort.spouseGeneralId &&
    consort.spouseGeneralId !== ruler.id
  ) {
    const spouse = state.generals[consort.spouseGeneralId];
    if (
      spouse &&
      spouse.status === 'active' &&
      spouse.factionId === victorFactionId
    ) {
      return {
        allowed: false,
        reason: `對方現為我方麾下將領「${spouse.name}」之妻，受婚姻倫常限制無法納入後宮。`,
      };
    }
  }

  return { allowed: true };
}

export interface CapturedGeneralMeta {
  general: General;
  wasRuler: boolean;
  originalFactionId: string | null;
}

/**
 * 戰場俘虜結算後的「搶老婆／納妃」判定：
 * - 若俘虜敵方君主：65% 機率捕獲其後宮 1 位妃子。
 * - 若俘虜有配偶的武將：55% 機率捕獲其夫人。
 * 勝方為玩家時排入 pendingConsortOffers 交由玩家決定；勝方為 AI 且符合倫常時直接納入後宮。
 */
function sanitizeTransferredConsort(consort: Consort): Consort {
  const next: Consort = { ...consort };
  delete next.pregnantUntilTurn;
  delete next.pregnancyFatherId;
  return next;
}

function appendDismissedConsortId(list: string[] | undefined, consortId: string): string[] {
  const base = list ?? [];
  return base.includes(consortId) ? base : [...base, consortId];
}

export function collectBattleCapturedConsorts(
  state: GameState,
  winnerFactionId: string,
  capturedMetas: CapturedGeneralMeta[],
  seed?: number
): { state: GameState; offers: PendingConsortOffer[]; notes: string[] } {
  if (capturedMetas.length === 0) return { state, offers: [], notes: [] };

  const rng = makeRng(
    seed ?? hashString(`${state.turn}|battle_consort|${winnerFactionId}|${capturedMetas.map((m) => m.general.id).join(',')}`)
  );
  const winnerFaction = state.factions[winnerFactionId];
  if (!winnerFaction) return { state, offers: [], notes: [] };

  const isPlayerWinner = winnerFactionId === state.playerFactionId;
  const winnerRuler = getRulerGeneral(state, winnerFactionId);

  let nextFactions = { ...state.factions };
  let nextSpouses = { ...(state.generalSpouses ?? {}) };
  const offers: PendingConsortOffer[] = [];
  const notes: string[] = [];

  const handleCandidate = (
    consort: Consort,
    sourceName: string,
    sourceFactionId: string | null
  ) => {
    const sourceFactionName = sourceFactionId ? nextFactions[sourceFactionId]?.name : undefined;
    const claimCheck = canClaimConsortForRuler(
      { ...state, factions: nextFactions, generalSpouses: nextSpouses },
      winnerFactionId,
      consort
    );
    const tagged: Consort = sanitizeTransferredConsort({
      ...consort,
      source: consort.source === 'marriage' ? 'marriage' : 'battle_capture',
    });

    if (isPlayerWinner) {
      offers.push({
        id: `offer_battle_${state.turn}_${consort.id}`,
        kind: 'battle_capture',
        consort: tagged,
        title: `戰場俘獲「${consort.name}」`,
        description: claimCheck.allowed
          ? `擊破並俘虜「${sourceName}」後，捕獲其眷屬「${consort.name}」（${CULTURES[consort.culture]?.shortName ?? consort.culture}）。是否將其納入後宮？`
          : `擊破並俘虜「${sourceName}」後，尋獲其眷屬「${consort.name}」。${claimCheck.reason}`,
        goldCost: 0,
        sourceGeneralName: sourceName,
        sourceFactionName,
        blockedReason: claimCheck.allowed ? undefined : claimCheck.reason,
      });
      notes.push(`捕獲「${sourceName}」之眷屬「${consort.name}」，等待裁決`);
    } else if (claimCheck.allowed) {
      const wf = nextFactions[winnerFactionId];
      nextFactions[winnerFactionId] = {
        ...wf,
        harem: [
          ...(wf.harem ?? []),
          {
            ...tagged,
            spouseGeneralId: winnerRuler?.id ?? null,
            wedYear: state.year,
            affection: Math.max(20, consort.affection ?? 20),
          },
        ],
      };
      notes.push(`「${wf.name}」將「${consort.name}」納入後宮`);
    }
  };

  for (const meta of capturedMetas) {
    const { general, wasRuler, originalFactionId } = meta;

    // 1. 俘虜敵方君主 → 有機會捕獲其後宮妃子
    if (wasRuler && originalFactionId && nextFactions[originalFactionId]) {
      const enemyFaction = nextFactions[originalFactionId];
      const enemyHarem = enemyFaction.harem ?? [];
      if (enemyHarem.length > 0 && rng() < BATTLE_CAPTURE_RULER_CONSORT_CHANCE) {
        const pickIdx = Math.floor(rng() * enemyHarem.length);
        const picked = enemyHarem[pickIdx];
        const canAiClaim =
          isPlayerWinner ||
          canClaimConsortForRuler({ ...state, factions: nextFactions }, winnerFactionId, picked).allowed;
        if (canAiClaim) {
          const remaining = enemyHarem.filter((_, i) => i !== pickIdx);
          nextFactions[originalFactionId] = { ...enemyFaction, harem: remaining };
          handleCandidate(picked, general.name, originalFactionId);
        }
      }
    }

    // 2. 俘虜有配偶的武將 → 有機會捕獲其夫人
    const spouse = nextSpouses[general.id];
    if (spouse && rng() < BATTLE_CAPTURE_GENERAL_SPOUSE_CHANCE) {
      const canAiClaim =
        isPlayerWinner ||
        canClaimConsortForRuler({ ...state, factions: nextFactions }, winnerFactionId, spouse).allowed;
      if (canAiClaim) {
        delete nextSpouses[general.id];
        handleCandidate(spouse, general.name, originalFactionId);
      }
    }
  }

  return {
    state: {
      ...state,
      factions: nextFactions,
      generalSpouses: nextSpouses,
      pendingConsortOffers: [...(state.pendingConsortOffers ?? []), ...offers],
    },
    offers,
    notes,
  };
}

/**
 * 勢力覆滅時接收敵國殘餘後宮妃子（與已被俘將領的夫人）。
 */
export function collectEliminatedFactionConsorts(
  state: GameState,
  victorFactionId: string,
  defeatedFactionId: string
): { state: GameState; offers: PendingConsortOffer[]; notes: string[] } {
  const defeated = state.factions[defeatedFactionId];
  const victor = state.factions[victorFactionId];
  if (!defeated || !victor) return { state, offers: [], notes: [] };

  const remainingHarem = defeated.harem ?? [];
  if (remainingHarem.length === 0) return { state, offers: [], notes: [] };

  const isPlayerVictor = victorFactionId === state.playerFactionId;
  const victorRuler = getRulerGeneral(state, victorFactionId);

  const nextFactions = {
    ...state.factions,
    [defeatedFactionId]: { ...defeated, harem: [] },
  };
  const offers: PendingConsortOffer[] = [];
  const notes: string[] = [];
  let dismissedConsortIds = [...(state.dismissedConsortIds ?? [])];
  let aiAdded = false;

  for (const consort of remainingHarem) {
    const claimCheck = canClaimConsortForRuler(
      { ...state, factions: nextFactions },
      victorFactionId,
      consort,
      { ignoreSpouseBlock: true }
    );
    const tagged: Consort = sanitizeTransferredConsort({
      ...consort,
      source: consort.source === 'marriage' ? 'marriage' : 'faction_eliminated',
    });

    if (isPlayerVictor) {
      offers.push({
        id: `offer_elim_${state.turn}_${defeatedFactionId}_${consort.id}`,
        kind: 'faction_eliminated',
        consort: tagged,
        title: `滅國接收「${consort.name}」`,
        description: claimCheck.allowed
          ? `「${defeated.name}」覆滅，其後宮妃子「${consort.name}」（${CULTURES[consort.culture]?.shortName ?? consort.culture}）落入我軍掌控。是否將其納入後宮？`
          : `「${defeated.name}」覆滅，尋獲前朝妃子「${consort.name}」。${claimCheck.reason}`,
        goldCost: 0,
        sourceFactionName: defeated.name,
        blockedReason: claimCheck.allowed ? undefined : claimCheck.reason,
      });
      notes.push(`接收「${defeated.name}」妃子「${consort.name}」`);
    } else if (!aiAdded && claimCheck.allowed) {
      aiAdded = true;
      nextFactions[victorFactionId] = {
        ...nextFactions[victorFactionId],
        harem: [
          ...(nextFactions[victorFactionId].harem ?? []),
          {
            ...tagged,
            spouseGeneralId: victorRuler?.id ?? null,
            wedYear: state.year,
            affection: 25,
          },
        ],
      };
      notes.push(`「${victor.name}」接收了「${defeated.name}」的妃子「${consort.name}」`);
    } else {
      // H6：AI 未收納的前朝妃子顯式記錄為遣散歸鄉，避免憑空消失後被重抽。
      dismissedConsortIds = appendDismissedConsortId(dismissedConsortIds, consort.id);
      notes.push(`前朝妃子「${consort.name}」獲遣散歸鄉`);
    }
  }

  return {
    state: {
      ...state,
      factions: nextFactions,
      dismissedConsortIds,
      pendingConsortOffers: [...(state.pendingConsortOffers ?? []), ...offers],
    },
    offers,
    notes,
  };
}

/**
 * 檢查「伊斯蘭商人引介新妃」年度事件是否符合觸發條件（每年最多觸發 1 次）。
 */
export function canTriggerIslamicMerchantConsort(state: GameState): {
  eligible: boolean;
  reason?: string;
  chance: number;
  conditionTag?: string;
} {
  if (state.nationDelegated) {
    return { eligible: false, reason: '全國已委任 AI 代管', chance: 0 };
  }
  const playerId = state.playerFactionId;
  const playerFaction = state.factions[playerId];
  if (!playerFaction) {
    return { eligible: false, reason: '找不到玩家勢力', chance: 0 };
  }
  if (!getRulerGeneral(state, playerId)) {
    return { eligible: false, reason: '君主不在位', chance: 0 };
  }
  if ((state.lastIslamicMerchantConsortYear ?? 0) >= state.year) {
    return { eligible: false, reason: '本年度已觸發過伊斯蘭商人引介事件', chance: 0 };
  }
  const existingOffers = state.pendingConsortOffers ?? [];
  if (existingOffers.some((o) => o.kind === 'islamic_merchant')) {
    return { eligible: false, reason: '已有待裁決的伊斯蘭商人引介事件', chance: 0 };
  }
  const playerCities = Object.values(state.cities).filter((c) => c.factionId === playerId);
  if (playerCities.length === 0) {
    return { eligible: false, reason: '尚未持有任何都市', chance: 0 };
  }
  if (playerFaction.gold < ISLAMIC_MERCHANT_CONSORT_COST) {
    return {
      eligible: false,
      reason: `國庫資金不足（需金 ${ISLAMIC_MERCHANT_CONSORT_COST}）`,
      chance: 0,
    };
  }

  const hasProsperousCity = playerCities.some(
    (c) => (c.commerce ?? 0) >= 40 || c.scale >= 3
  );
  const hasSilkRoadCity = playerCities.some(
    (c) =>
      c.culture === 'islamic' ||
      c.culture === 'egyptian' ||
      c.culture === 'indian' ||
      c.culture === 'byzantine'
  );
  const hasActiveCaravan = Object.values(state.caravans).some(
    (cv) => cv.factionId === playerId
  );
  const hasHighPrestige = (playerFaction.prestige ?? 0) >= 55;

  if (!hasProsperousCity && !hasSilkRoadCity && !hasActiveCaravan && !hasHighPrestige) {
    return { eligible: false, reason: '尚未達成商貿或聲望條件', chance: 0 };
  }

  const conditionTag = hasSilkRoadCity
    ? '絲路通商'
    : hasActiveCaravan
      ? '商隊往來'
      : hasProsperousCity
        ? '都市繁榮'
        : '威名遠播';

  const chance =
    state.season === 'winter'
      ? ISLAMIC_MERCHANT_WINTER_CHANCE
      : hasSilkRoadCity || hasActiveCaravan
        ? ISLAMIC_MERCHANT_TRADE_BONUS_CHANCE
        : ISLAMIC_MERCHANT_VISIT_CHANCE;

  return { eligible: true, chance, conditionTag };
}

/**
 * 伊斯蘭商人引介異域妃子年度事件（每年依條件最多觸發 1 次）。
 * 觸發後由帝王決定納入後宮（花費 600 金）或婉拒（不扣金）；同一年內不會再觸發第二次。
 */
export function evaluateIslamicMerchantVisit(
  state: GameState,
  seedOverride?: number
): GameState {
  const check = canTriggerIslamicMerchantConsort(state);
  if (!check.eligible) return state;

  const playerId = state.playerFactionId;
  const playerFaction = state.factions[playerId]!;
  const existingOffers = state.pendingConsortOffers ?? [];

  const seed = seedOverride ?? hashString(`${state.turn}|islamic_merchant|${playerId}`);
  const rng = makeRng(seed);
  if (rng() >= check.chance) return state;

  const pool = EXOTIC_MERCHANT_CULTURES.filter((c) => c !== playerFaction.culture);
  const pickedCulture =
    pool[Math.floor(rng() * pool.length)] ?? 'islamic';
  const consort = createConsortProfile(state, playerId, pickedCulture, rng);
  if (!consort) return state;
  const merchantConsort: Consort = {
    ...consort,
    title: '異域佳麗',
    source: 'islamic_merchant',
    affection: Math.max(30, consort.affection ?? 30),
    originFactionId: null,
  };

  const tagNote = check.conditionTag ? `（${check.conditionTag}）` : '';
  const offer: PendingConsortOffer = {
    id: `offer_merchant_${state.turn}_${playerId}`,
    kind: 'islamic_merchant',
    consort: merchantConsort,
    title: '年度事件・伊斯蘭商人引介佳麗',
    description: `因我朝${tagNote}，遠道而來的伊斯蘭大商隊特地造訪，引介來自「${CULTURES[pickedCulture]?.name ?? pickedCulture}」的名門佳麗「${merchantConsort.name}」。請君主裁決是否花費金 ${ISLAMIC_MERCHANT_CONSORT_COST} 納入後宮（本年度不再造訪）。`,
    goldCost: ISLAMIC_MERCHANT_CONSORT_COST,
  };

  return {
    ...state,
    lastIslamicMerchantConsortYear: state.year,
    pendingConsortOffers: [...existingOffers, offer],
    logs: appendConsortLog(
      state.logs,
      state.year,
      state.season,
      `【年度事件】伊斯蘭商隊${tagNote}造訪，引介${CULTURES[pickedCulture]?.shortName ?? pickedCulture}佳麗「${merchantConsort.name}」（金 ${ISLAMIC_MERCHANT_CONSORT_COST}），等待君主裁決。`,
      'trade'
    ),
  };
}

/**
 * 玩家裁決待決的納妃事件（納入後宮 / 婉拒禮送）。
 */
export function resolveConsortOffer(
  state: GameState,
  offerId: string,
  accept: boolean
): ActionResult {
  const queue = state.pendingConsortOffers ?? [];
  const offer = queue.find((o) => o.id === offerId);
  if (!offer) return { state, ok: false, error: '找不到指定的納妃事件。' };

  const playerId = state.playerFactionId;
  const faction = state.factions[playerId];
  const ruler = getRulerGeneral(state, playerId);
  const remaining = queue.filter((o) => o.id !== offerId);

  if (!accept) {
    return {
      ok: true,
      state: {
        ...state,
        pendingConsortOffers: remaining,
        dismissedConsortIds: appendDismissedConsortId(state.dismissedConsortIds, offer.consort.id),
        logs: appendConsortLog(
          state.logs,
          state.year,
          state.season,
          `君主依禮婉拒／禮送「${offer.consort.name}」，並未將其納入後宮。`,
          'info'
        ),
      },
    };
  }

  if (!faction || !ruler) {
    return { state, ok: false, error: '君主不在位，無法納妃。' };
  }
  if (offer.blockedReason) {
    return { state, ok: false, error: offer.blockedReason };
  }
  const isEliminatedRulerConsort =
    offer.kind === 'faction_eliminated' || offer.consort.source === 'faction_eliminated';
  const claimCheck = canClaimConsortForRuler(state, playerId, offer.consort, {
    ignoreSpouseBlock: isEliminatedRulerConsort,
  });
  if (!claimCheck.allowed) {
    return { state, ok: false, error: claimCheck.reason ?? '受倫常限制無法納入後宮。' };
  }
  if (faction.gold < offer.goldCost) {
    return { state, ok: false, error: `國庫資金不足（需要金 ${offer.goldCost}）。` };
  }

  const enrolledConsort: Consort = sanitizeTransferredConsort({
    ...offer.consort,
    spouseGeneralId: ruler.id,
    wedYear: state.year,
    affection: Math.max(25, offer.consort.affection ?? 25),
    source: offer.consort.source ?? offer.kind,
  });

  const label = CONSORT_SOURCE_LABELS[enrolledConsort.source ?? 'battle_capture'];
  const costNote = offer.goldCost > 0 ? `（耗費金 ${offer.goldCost}）` : '';

  let nextState: GameState = {
    ...state,
    factions: {
      ...state.factions,
      [playerId]: {
        ...faction,
        gold: faction.gold - offer.goldCost,
        harem: [...(faction.harem ?? []), enrolledConsort],
      },
    },
    pendingConsortOffers: remaining,
    logs: appendConsortLog(
      state.logs,
      state.year,
      state.season,
      `「${faction.name}」透過【${label}】將「${enrolledConsort.name}」納入後宮${costNote}！`,
      'milestone'
    ),
  };

  // 亡國之君的舊妃子納妾不引發任何仇恨／宿敵或事件；其餘來源（如戰場強奪）維持奪妻之恨。
  if (
    !isEliminatedRulerConsort &&
    offer.consort.spouseGeneralId &&
    offer.consort.spouseGeneralId !== ruler.id
  ) {
    nextState = recordConsortTheftFeud(nextState, offer.consort.spouseGeneralId, ruler.id);
  }

  return {
    ok: true,
    state: nextState,
  };
}
