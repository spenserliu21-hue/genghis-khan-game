import { describe, expect, it } from 'vitest';
import { HAREM_QUIZ_BANK, buildQuizOptions, pickBanquetQuizQuestion } from '../data/haremQuiz';
import { createInitialGameState, endTurn } from '../engine/gameEngine';
import {
  answerBanquetQuiz,
  BANQUET_ACTION_COSTS,
  BANQUET_CONSORT_COST,
  BANQUET_GENERAL_COST,
  BANQUET_MAX_SEATS,
  BANQUET_MAX_STAMINA,
  BANQUET_PREGNANCY_COOLDOWN_TURNS,
  BANQUET_QUIZ_TRIGGER_CHANCE,
  calculateBanquetCost,
  canStartCityBanquet,
  commitBanquetToGameState,
  computeConsortAffectionGain,
  createBanquetSession,
  CULTURE_BANQUET_THEMES,
  finishBanquetHall,
  getBanquetCandidates,
  performBanquetAction,
  resolveBedchamberNight,
  TENDENCY_META,
} from '../engine/banquetEngine';
import { getRulerGeneral, processConsortDeliveries } from '../engine/royalFamily';
import type { CultureId, GameState } from '../types/game';

function richMongolState(): GameState {
  const base = createInitialGameState('mongol', 'style_a');
  return {
    ...base,
    factions: {
      ...base.factions,
      mongol: {
        ...base.factions.mongol,
        gold: 10000,
      },
    },
  };
}

describe('城市指令「宴會」與 149 題後宮題庫', () => {
  it('後宮題庫包含完整 149 題（001～149），題目與選項皆合法不重複', () => {
    expect(HAREM_QUIZ_BANK).toHaveLength(149);
    const ids = new Set<string>();
    for (let i = 0; i < 149; i++) {
      const q = HAREM_QUIZ_BANK[i];
      const expectedId = String(i + 1).padStart(3, '0');
      expect(q.id).toBe(expectedId);
      expect(ids.has(q.id)).toBe(false);
      ids.add(q.id);
      expect(q.question.trim().length).toBeGreaterThan(0);
      expect(q.correctAnswer.trim().length).toBeGreaterThan(0);
      expect(q.wrongAnswers[0].trim().length).toBeGreaterThan(0);
      expect(q.wrongAnswers[1].trim().length).toBeGreaterThan(0);
      expect(q.wrongAnswers[0]).not.toBe(q.correctAnswer);
      expect(q.wrongAnswers[1]).not.toBe(q.correctAnswer);
      expect(q.wrongAnswers[0]).not.toBe(q.wrongAnswers[1]);
    }
    expect(HAREM_QUIZ_BANK[0].correctAnswer).toBe('蒙古包');
    expect(HAREM_QUIZ_BANK[148].correctAnswer).toBe('托勒密');

    const picked = pickBanquetQuizQuestion(() => 0.42);
    const options = buildQuizOptions(picked, () => 0.7);
    expect(options).toHaveLength(3);
    expect(options.filter((o) => o.isCorrect)).toHaveLength(1);
  });

  it('涵蓋全部 13 個文化圈的宴會服飾與樂隊主題', () => {
    const cultures: CultureId[] = [
      'mongol',
      'north_chinese',
      'south_chinese',
      'islamic',
      'indian',
      'japanese',
      'southeast',
      'west_european',
      'east_european',
      'byzantine',
      'egyptian',
      'north_european',
      'korean',
    ];
    for (const c of cultures) {
      const theme = CULTURE_BANQUET_THEMES[c];
      expect(theme).toBeDefined();
      expect(theme.hallTitle.length).toBeGreaterThan(0);
      expect(theme.bandName.length).toBeGreaterThan(0);
      expect(theme.instruments.length).toBeGreaterThanOrEqual(2);
      expect(theme.notes.length).toBe(4);
    }
  });

  it('每勢力每回合只能辦一次（即使讓位給新君主也無法同一回合再辦）', () => {
    const state = richMongolState();
    const ruler = getRulerGeneral(state, 'mongol')!;
    const cityId = ruler.cityId;
    const { generals } = getBanquetCandidates(state, cityId);
    expect(generals.length).toBeGreaterThan(0);

    const created = createBanquetSession(state, cityId, {
      generalIds: [generals[0].id],
      consortIds: [],
    }, 101);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(canStartCityBanquet(created.state, cityId).allowed).toBe(false);

    // 模擬讓位給另一名武將
    const successor = generals[0];
    const abdicated: GameState = {
      ...created.state,
      generals: {
        ...created.state.generals,
        [ruler.id]: { ...ruler, isRuler: false, role: 'general' },
        [successor.id]: { ...successor, isRuler: true, role: 'ruler', cityId },
      },
    };
    const afterAbdicate = canStartCityBanquet(abdicated, cityId);
    expect(afterAbdicate.allowed).toBe(false);
    expect(afterAbdicate.reason).toContain('讓位');
  });

  it('席位上限 8 人、將軍 100 金/人、妃子 500 金/人，並檢查國庫資金', () => {
    expect(BANQUET_MAX_SEATS).toBe(8);
    expect(calculateBanquetCost(3, 2)).toBe(3 * BANQUET_GENERAL_COST + 2 * BANQUET_CONSORT_COST);

    const state = richMongolState();
    const ruler = getRulerGeneral(state, 'mongol')!;
    const cityId = ruler.cityId;
    const { generals } = getBanquetCandidates(state, cityId);

    // 超過 8 席拒絕
    const tooMany = createBanquetSession(state, cityId, {
      generalIds: generals.slice(0, 1).map((g) => g.id),
      consortIds: [],
      newConsortCultures: ['south_chinese', 'japanese', 'indian', 'islamic', 'korean', 'egyptian', 'byzantine', 'west_european'],
    }, 7);
    expect(tooMany.ok).toBe(false);

    // 資金不足拒絕
    const poor: GameState = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 400 },
      },
    };
    const noGold = createBanquetSession(poor, cityId, {
      generalIds: [],
      consortIds: [],
      newConsortCultures: ['south_chinese'],
    }, 7);
    expect(noGold.ok).toBe(false);

    // 正常開宴扣費：1 將軍 (100) + 1 新妃 (500) = 600
    const okRes = createBanquetSession(state, cityId, {
      generalIds: [generals[0].id],
      consortIds: [],
      newConsortCultures: ['south_chinese'],
    }, 7);
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.state.factions.mongol.gold).toBe(10000 - 600);
    expect(okRes.session.stamina).toBe(BANQUET_MAX_STAMINA);
    expect(okRes.session.guests).toHaveLength(2);
  });

  it('君主體力固定 20 點，且聽妃子說話消耗 1 點（可執行 20 次）、說話／送禮／將軍消耗 2 點（可執行 10 次）', () => {
    expect(BANQUET_MAX_STAMINA).toBe(20);
    expect(BANQUET_ACTION_COSTS.listen_consort).toBe(1);
    expect(BANQUET_ACTION_COSTS.talk_consort).toBe(2);
    expect(BANQUET_ACTION_COSTS.gift_consort).toBe(2);
    expect(BANQUET_ACTION_COSTS.talk_general).toBe(2);
    expect(BANQUET_QUIZ_TRIGGER_CHANCE.listen_consort).toBeGreaterThan(
      BANQUET_QUIZ_TRIGGER_CHANCE.talk_consort
    );
    expect(BANQUET_QUIZ_TRIGGER_CHANCE.talk_consort).toBeGreaterThan(
      BANQUET_QUIZ_TRIGGER_CHANCE.gift_consort
    );

    const state = richMongolState();
    const ruler = getRulerGeneral(state, 'mongol')!;
    const cityId = ruler.cityId;
    const { generals } = getBanquetCandidates(state, cityId);

    const res = createBanquetSession(state, cityId, {
      generalIds: [generals[0].id],
      consortIds: [],
      newConsortCultures: ['japanese'],
    }, 42);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    let session = res.session;
    const generalGuest = session.guests.find((g) => g.kind === 'general')!;
    // 跟將軍說話恰好 10 次耗盡 20 體力
    for (let i = 0; i < 10; i++) {
      const act = performBanquetAction(session, 'talk_general', generalGuest.id);
      expect(act.ok).toBe(true);
      session = act.session;
    }
    expect(session.stamina).toBe(0);
    expect(performBanquetAction(session, 'talk_general', generalGuest.id).ok).toBe(false);

    // 聽妃子說話消耗 1 點（20 次恰好耗盡）
    const consortGuest = res.session.guests.find((g) => g.kind === 'consort')!;
    let s2 = res.session;
    let listenCount = 0;
    while (s2.stamina > 0) {
      if (s2.pendingQuiz) {
        s2 = answerBanquetQuiz(s2, 0).session;
        continue;
      }
      const act = performBanquetAction(s2, 'listen_consort', consortGuest.id);
      expect(act.ok).toBe(true);
      s2 = act.session;
      listenCount++;
    }
    expect(listenCount).toBe(20);
  });

  it('文化傾向偏好、中國／農耕／畜牧連續增幅與開局種子重設', () => {
    expect(TENDENCY_META.architecture.preferredAction).toBe('talk_consort');
    expect(TENDENCY_META.tactics.preferredAction).toBe('talk_consort');
    expect(TENDENCY_META.scholarship.preferredAction).toBe('listen_consort');
    expect(TENDENCY_META.art.preferredAction).toBe('listen_consort');
    expect(TENDENCY_META.medicine.preferredAction).toBe('listen_consort');
    expect(TENDENCY_META.weapons.preferredAction).toBe('gift_consort');
    expect(TENDENCY_META.craft.preferredAction).toBe('gift_consort');
    expect(TENDENCY_META.navigation.preferredAction).toBe('gift_consort');
    expect(TENDENCY_META.agriculture.preferredAction).toBe('streak');
    expect(TENDENCY_META.pasture.preferredAction).toBe('streak');

    // 農耕傾向連續同類互動，第 3 次明顯高於第 1 次
    const agriGuest = {
      id: 'c1',
      kind: 'consort' as const,
      name: '測試妃子',
      culture: 'north_chinese' as CultureId,
      tendency: 'agriculture' as const,
      affection: 20,
      streakAction: null,
      streakCount: 0,
      interactionCount: 0,
    };
    const first = computeConsortAffectionGain(agriGuest, 'talk_consort', 123, 1, 0.5);
    const third = computeConsortAffectionGain(agriGuest, 'talk_consort', 123, 3, 0.5);
    expect(third.delta).toBeGreaterThan(first.delta);

    // 學術傾向：聽說話高於送禮
    const scholarGuest = {
      ...agriGuest,
      culture: 'islamic' as CultureId,
      tendency: 'scholarship' as const,
    };
    const pref = computeConsortAffectionGain(scholarGuest, 'listen_consort', 99, 1, 0.5);
    const nonPref = computeConsortAffectionGain(scholarGuest, 'talk_consort', 99, 1, 0.5);
    expect(pref.delta).toBeGreaterThan(nonPref.delta);
  });

  it('答對後宮考題好感度瞬間全滿（100%），並可進入夜晚寢宮模式', () => {
    const state = richMongolState();
    const ruler = getRulerGeneral(state, 'mongol')!;
    const cityId = ruler.cityId;

    // 掃描種子找到會觸發考題的互動
    let quizSession = null;
    for (let seed = 1; seed <= 50; seed++) {
      const created = createBanquetSession(state, cityId, {
        generalIds: [],
        consortIds: [],
        newConsortCultures: ['south_chinese'],
      }, seed);
      if (!created.ok) continue;
      const consort = created.session.guests[0];
      const act = performBanquetAction(created.session, 'listen_consort', consort.id);
      if (act.quizTriggered && act.session.pendingQuiz) {
        quizSession = act.session;
        break;
      }
    }
    expect(quizSession).not.toBeNull();
    const correctIdx = quizSession!.pendingQuiz!.options.findIndex((o) => o.isCorrect);
    expect(correctIdx).toBeGreaterThanOrEqual(0);

    const answered = answerBanquetQuiz(quizSession!, correctIdx);
    expect(answered.ok).toBe(true);
    expect(answered.correct).toBe(true);
    expect(answered.session.guests[0].affection).toBe(100);

    // 結束宴會廳 → 因有妃子好感度滿 100，進入夜晚寢宮模式
    const bed = finishBanquetHall(answered.session);
    expect(bed.phase).toBe('bedchamber');
    expect(bed.bedchamberCandidateIds).toContain(answered.session.guests[0].id);
  });

  it('全是將軍時直接結束回大地圖；懷孕後 18 回合不出現於宴會名單並在期滿生產', () => {
    const state = richMongolState();
    const ruler = getRulerGeneral(state, 'mongol')!;
    const cityId = ruler.cityId;
    const { generals } = getBanquetCandidates(state, cityId);

    // 全是將軍 → finished
    const genOnly = createBanquetSession(state, cityId, {
      generalIds: [generals[0].id],
      consortIds: [],
    }, 10);
    expect(genOnly.ok).toBe(true);
    if (!genOnly.ok) return;
    expect(finishBanquetHall(genOnly.session).phase).toBe('finished');

    // 懷孕冷卻 3 回合 + 生產
    let conceivedState: GameState | null = null;
    let consortId = '';
    for (let seed = 1; seed <= 30; seed++) {
      const res = createBanquetSession(state, cityId, {
        generalIds: [],
        consortIds: [],
        newConsortCultures: ['islamic'],
      }, seed);
      if (!res.ok) continue;
      const cid = res.session.guests[0].id;
      const fullSession = {
        ...res.session,
        guests: [{ ...res.session.guests[0], affection: 100 }],
      };
      const bed = finishBanquetHall(fullSession);
      const night = resolveBedchamberNight(bed, cid);
      if (night.conceived) {
        conceivedState = commitBanquetToGameState(res.state, night.session);
        consortId = cid;
        break;
      }
    }
    expect(conceivedState).not.toBeNull();
    const afterCheck = getBanquetCandidates(conceivedState!, cityId);
    expect(afterCheck.availableConsorts.some((c) => c.id === consortId)).toBe(false);
    expect(afterCheck.pregnantConsorts.some((p) => p.consort.id === consortId)).toBe(true);
    expect(afterCheck.pregnantConsorts[0].remainingTurns).toBe(BANQUET_PREGNANCY_COOLDOWN_TURNS);

    // 推進 18 回合（9 個月半月制）後應生產王室子嗣並恢復名單
    const genCountBefore = Object.keys(conceivedState!.generals).length;
    let progressed = conceivedState!;
    progressed = endTurn(progressed);
    expect(
      getBanquetCandidates(progressed, cityId).pregnantConsorts.some((p) => p.consort.id === consortId)
    ).toBe(true);
    for (let i = 1; i < BANQUET_PREGNANCY_COOLDOWN_TURNS; i++) {
      progressed = endTurn(progressed);
    }
    progressed = processConsortDeliveries(progressed);

    const finalCheck = getBanquetCandidates(progressed, cityId);
    expect(finalCheck.pregnantConsorts.some((p) => p.consort.id === consortId)).toBe(false);
    expect(finalCheck.availableConsorts.some((c) => c.id === consortId)).toBe(true);
    expect(Object.keys(progressed.generals).length).toBeGreaterThan(genCountBefore);
    const consortAfter = progressed.factions.mongol.harem!.find((c) => c.id === consortId)!;
    expect(consortAfter.childrenCount).toBe(1);
  }, 20000);

  it('M1：宴會談話啟迪每場只擲 1 次（多次談話不重擲）', () => {
    const state = richMongolState();
    const ruler = getRulerGeneral(state, 'mongol')!;
    const res = createBanquetSession(
      state,
      ruler.cityId,
      { generalIds: [], consortIds: [], newConsortCultures: ['japanese'] },
      2
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    let s = res.session;
    const consort = s.guests.find((g) => g.kind === 'consort')!;

    // 第一次談話：種子 2 的首擲必失敗——已擲旗標立起，但未觸發、無 CP。
    const first = performBanquetAction(s, 'listen_consort', consort.id);
    expect(first.ok).toBe(true);
    s = first.session;
    expect(s.cultureInspirationTalkRolled).toBe(true);
    expect(s.cultureInspirationTriggered).toBe(false);
    expect(s.culturePointsEarned).toBe(0);

    // 其餘 19 次談話（考題一律答錯，排除考題啟迪）：談話不再重擲，全程無啟迪。
    while (s.stamina > 0) {
      if (s.pendingQuiz) {
        const wrongIdx = s.pendingQuiz.options.findIndex((o) => !o.isCorrect);
        s = answerBanquetQuiz(s, wrongIdx >= 0 ? wrongIdx : 0).session;
        continue;
      }
      const act = performBanquetAction(s, 'listen_consort', consort.id);
      expect(act.ok).toBe(true);
      s = act.session;
    }
    expect(s.cultureInspirationTalkRolled).toBe(true);
    expect(s.cultureInspirationTriggered).toBe(false);
    expect(s.culturePointsEarned).toBe(0);
  });
});
