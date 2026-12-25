import { describe, expect, it } from 'vitest';
import {
  canClaimConsortForRuler,
  canTriggerIslamicMerchantConsort,
  collectBattleCapturedConsorts,
  collectEliminatedFactionConsorts,
  evaluateIslamicMerchantVisit,
  ISLAMIC_MERCHANT_CONSORT_COST,
  resolveConsortOffer,
} from '../engine/consortAcquisition';
import {
  captureCity,
  createInitialGameState,
  performDiplomacy,
  resolveCityCaptureCaptive,
} from '../engine/gameEngine';
import { getRulerGeneral, marryPrincessToGeneral } from '../engine/royalFamily';
import type { GameState, Princess } from '../types/game';

describe('妃子主要來源管道與血緣／婚姻判定', () => {
  it('1. 劇本開局自帶既有後宮皇后／妃子與部分已婚名將配偶', () => {
    const state = createInitialGameState('mongol', 'style_a');
    expect(state.factions.mongol.harem?.map((c) => c.name)).toContain('孛兒帖');
    // 忽蘭（CONSORT-002）改由歷史事件 EV-23「逃亡的王妃・忽蘭」登場
    expect(state.factions.mongol.harem?.map((c) => c.name)).not.toContain('忽蘭');
    expect(state.factions.jin.harem?.map((c) => c.name)).toContain('徒單皇后');
    expect(state.factions.song.harem?.map((c) => c.name)).toContain('楊桂枝');
    expect(state.factions.kamakura.harem?.map((c) => c.name)).toContain('坊門信子');
    expect(state.factions.mongol.harem![0].source).toBe('initial');

    // 部分非君主名將配置配偶資料
    expect(Object.keys(state.generalSpouses ?? {}).length).toBeGreaterThanOrEqual(5);
  });

  it('2. 打仗俘虜敵方君主或有配偶武將時，有機會觸發納妃裁決並納入後宮', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const jinRuler = getRulerGeneral(state, 'jin')!;
    const haremBefore = state.factions.mongol.harem!.length;

    let capturedRes = null;
    for (let seed = 1; seed <= 30; seed++) {
      const r = collectBattleCapturedConsorts(
        state,
        'mongol',
        [{ general: jinRuler, wasRuler: true, originalFactionId: 'jin' }],
        seed
      );
      if (r.offers.length > 0) {
        capturedRes = r;
        break;
      }
    }
    expect(capturedRes).not.toBeNull();
    const offer = capturedRes!.offers[0];
    expect(offer.kind).toBe('battle_capture');
    expect(offer.blockedReason).toBeUndefined();

    const accepted = resolveConsortOffer(capturedRes!.state, offer.id, true);
    expect(accepted.ok).toBe(true);
    expect(accepted.state.factions.mongol.harem!.length).toBe(haremBefore + 1);
    expect(accepted.state.pendingConsortOffers).toHaveLength(0);

    // 俘虜已婚非君主武將
    const marriedGenId = Object.keys(state.generalSpouses!).find(
      (gid) => state.generals[gid]?.factionId === 'jin'
    )!;
    expect(marriedGenId).toBeDefined();
    let spouseRes = null;
    for (let seed = 1; seed <= 30; seed++) {
      const r = collectBattleCapturedConsorts(
        state,
        'mongol',
        [
          {
            general: state.generals[marriedGenId],
            wasRuler: false,
            originalFactionId: 'jin',
          },
        ],
        seed
      );
      if (r.offers.length > 0) {
        spouseRes = r;
        break;
      }
    }
    expect(spouseRes).not.toBeNull();
    expect(spouseRes!.state.generalSpouses![marriedGenId]).toBeUndefined();
  });

  it('3. 滅國接收：攻下敵方最後一座都市時，將敵方後宮排入玩家接收佇列並清空原後宮', () => {
    let state = createInitialGameState('mongol', 'style_a');
    // 讓西夏只剩最後一座城 xingqing
    const xiaCities = Object.values(state.cities).filter((c) => c.factionId === 'xia');
    expect(xiaCities.length).toBeGreaterThanOrEqual(1);
    const lastCity = xiaCities[0];
    for (const c of xiaCities.slice(1)) {
      state = {
        ...state,
        cities: { ...state.cities, [c.id]: { ...c, factionId: 'song' } },
      };
    }

    const cap = captureCity(state, lastCity.id, 'mongol');
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);
    expect(cap.state.factions.xia.harem).toHaveLength(0);
    expect(
      (cap.state.pendingConsortOffers ?? []).some(
        (o) => o.kind === 'faction_eliminated' && o.consort.name === '羅皇后'
      )
    ).toBe(true);
  });

  it('4. 伊斯蘭商人引介年度事件：依條件每年最多觸發一次，由帝王決定納入或婉拒', () => {
    const base = createInitialGameState('mongol', 'style_a');

    // (a) 國庫不足 600 金 → 不符合條件，不可觸發
    const poorState: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 400, prestige: 60 },
      },
    };
    expect(canTriggerIslamicMerchantConsort(poorState).eligible).toBe(false);
    expect(evaluateIslamicMerchantVisit(poorState, 1).pendingConsortOffers).toHaveLength(0);

    // (b) 國庫足夠但無繁榮都市／絲路城／商隊／高聲望 → 不符合條件，不可觸發
    const lowCities = Object.fromEntries(
      Object.entries(base.cities).map(([id, c]) =>
        c.factionId === 'mongol'
          ? [id, { ...c, culture: 'mongol' as const, commerce: 15, scale: 1 }]
          : [id, c]
      )
    );
    const unprosperousState: GameState = {
      ...base,
      cities: lowCities,
      caravans: {},
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 1000, prestige: 40 },
      },
    };
    expect(canTriggerIslamicMerchantConsort(unprosperousState).eligible).toBe(false);
    expect(evaluateIslamicMerchantVisit(unprosperousState, 1).pendingConsortOffers).toHaveLength(0);

    // (c) 符合條件（金 ≥ 600 且聲望 ≥ 55）→ 可觸發，並記錄本年度已觸發
    const eligibleState: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 1000, prestige: 60 },
      },
    };
    expect(canTriggerIslamicMerchantConsort(eligibleState).eligible).toBe(true);
    let visited: GameState | null = null;
    for (let seed = 1; seed <= 50; seed++) {
      const next = evaluateIslamicMerchantVisit(eligibleState, seed);
      if ((next.pendingConsortOffers ?? []).length > 0) {
        visited = next;
        break;
      }
    }
    expect(visited).not.toBeNull();
    expect(visited!.lastIslamicMerchantConsortYear).toBe(eligibleState.year);
    const offer = visited!.pendingConsortOffers![0];
    expect(offer.kind).toBe('islamic_merchant');
    expect(offer.title).toContain('年度事件');
    expect(offer.goldCost).toBe(ISLAMIC_MERCHANT_CONSORT_COST);

    // (d) 帝王決定納入：扣 600 金並加入後宮；同年不再觸發第二次
    const accepted = resolveConsortOffer(visited!, offer.id, true);
    expect(accepted.ok).toBe(true);
    expect(accepted.state.factions.mongol.gold).toBe(1000 - ISLAMIC_MERCHANT_CONSORT_COST);
    expect(accepted.state.factions.mongol.harem!.some((c) => c.source === 'islamic_merchant')).toBe(true);
    expect(accepted.state.lastIslamicMerchantConsortYear).toBe(eligibleState.year);
    expect(canTriggerIslamicMerchantConsort({
      ...accepted.state,
      factions: {
        ...accepted.state.factions,
        mongol: { ...accepted.state.factions.mongol, gold: 1000 },
      },
    }).eligible).toBe(false);

    let retriggeredSameYearAfterAccept = false;
    for (let seed = 1; seed <= 50; seed++) {
      const next = evaluateIslamicMerchantVisit(
        {
          ...accepted.state,
          factions: {
            ...accepted.state.factions,
            mongol: { ...accepted.state.factions.mongol, gold: 1000 },
          },
        },
        seed
      );
      if ((next.pendingConsortOffers ?? []).length > 0) {
        retriggeredSameYearAfterAccept = true;
        break;
      }
    }
    expect(retriggeredSameYearAfterAccept).toBe(false);

    // (e) 帝王決定婉拒：不扣金、不入宮；同年亦不再觸發第二次
    const declined = resolveConsortOffer(visited!, offer.id, false);
    expect(declined.ok).toBe(true);
    expect(declined.state.factions.mongol.gold).toBe(1000);
    expect(declined.state.factions.mongol.harem!.some((c) => c.source === 'islamic_merchant')).toBe(false);
    expect(canTriggerIslamicMerchantConsort(declined.state).eligible).toBe(false);

    // (f) 跨入下一年後可再次觸發
    const nextYearState: GameState = { ...declined.state, year: eligibleState.year + 1 };
    expect(canTriggerIslamicMerchantConsort(nextYearState).eligible).toBe(true);
    let visitedNextYear: GameState | null = null;
    for (let seed = 1; seed <= 50; seed++) {
      const next = evaluateIslamicMerchantVisit(nextYearState, seed);
      if ((next.pendingConsortOffers ?? []).length > 0) {
        visitedNextYear = next;
        break;
      }
    }
    expect(visitedNextYear).not.toBeNull();
    expect(visitedNextYear!.lastIslamicMerchantConsortYear).toBe(eligibleState.year + 1);
  });

  it('5. 聯姻／俘虜衍生鏈：血緣倫常禁止生父納女兒，但第三方君主可納；麾下將領之妻不可納', () => {
    let state = createInitialGameState('mongol', 'style_a');
    const mongolRuler = getRulerGeneral(state, 'mongol')!;
    const princess: Princess = {
      id: 'princess_test_01',
      name: '阿剌海別吉',
      birthYear: 1190,
      fatherId: mongolRuler.id,
      motherCulture: 'mongol',
      leadership: 70,
      combat: 65,
      intellect: 82,
      politics: 85,
      aptitudes: { cavalry: 'A', archery: 'A', infantry: 'B', siege: 'C', naval: 'C' },
      traits: ['外交'],
      portraitUrl: '/assets/portraits/custom/custom_01.svg',
    };

    // (a) 外交聯姻將女兒嫁往金國後，蒙古滅金 → 血緣限制阻擋生父納親女
    const key = ['mongol', 'jin'].sort().join('|');
    const idleGen = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && !g.isRuler && g.role === 'general'
    )!;
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 2000, princesses: [princess] },
      },
      relations: {
        ...state.relations,
        [key]: { value: 60, status: 'neutral' },
      },
    };
    const married = performDiplomacy(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: idleGen.id,
      princessId: princess.id,
      seed: 1,
    });
    expect(married.ok).toBe(true);
    const marriedState = married.success ? married.state : (() => {
      // 若種子未中成功，直接注入測試狀態驗證血緣阻擋
      return {
        ...state,
        factions: {
          ...state.factions,
          jin: {
            ...state.factions.jin,
            harem: [
              ...(state.factions.jin.harem ?? []),
              {
                id: `consort_marriage_${princess.id}`,
                name: princess.name,
                title: '和親王妃',
                culture: princess.motherCulture,
                wedYear: state.year,
                childrenCount: 0,
                source: 'marriage' as const,
                spouseGeneralId: getRulerGeneral(state, 'jin')?.id ?? null,
                fatherGeneralId: mongolRuler.id,
                originFactionId: 'mongol',
                lineageRootId: mongolRuler.id,
                affection: 35,
              },
            ],
          },
        },
      };
    })();

    const elimByFather = collectEliminatedFactionConsorts(marriedState, 'mongol', 'jin');
    const daughterOffer = elimByFather.offers.find((o) => o.consort.name === princess.name)!;
    expect(daughterOffer).toBeDefined();
    expect(daughterOffer.blockedReason).toContain('血緣倫常');
    expect(resolveConsortOffer(elimByFather.state, daughterOffer.id, true).ok).toBe(false);

    // (b) 第三方無血緣關係的君主（南宋）滅金 → 可合法納入後宮
    const elimByThirdParty = collectEliminatedFactionConsorts(
      { ...marriedState, playerFactionId: 'song' },
      'song',
      'jin'
    );
    const allowedOffer = elimByThirdParty.offers.find((o) => o.consort.name === princess.name)!;
    expect(allowedOffer).toBeDefined();
    expect(allowedOffer.blockedReason).toBeUndefined();

    // (c) 公主下嫁麾下將領後，受婚姻倫常限制不可納入自己後宮
    const withDomesticPrincess: GameState = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 2000, princesses: [princess] },
      },
    };
    const domesticMarried = marryPrincessToGeneral(
      withDomesticPrincess,
      'mongol',
      princess.id,
      idleGen.id
    );
    expect(domesticMarried.ok).toBe(true);
    const spouse = domesticMarried.state.generalSpouses![idleGen.id];
    expect(spouse).toBeDefined();
    const checkOwnGeneralSpouse = canClaimConsortForRuler(
      domesticMarried.state,
      'mongol',
      spouse
    );
    expect(checkOwnGeneralSpouse.allowed).toBe(false);
    expect(checkOwnGeneralSpouse.reason).toMatch(/血緣|婚姻/);
  });

  it('6. 亡國之君的妃子不論君主是否已被登用為臣子、放逐或處決，皆可納妾且不引發任何事件或宿敵', () => {
    const setupEliminatedXia = () => {
      let state = createInitialGameState('mongol', 'style_a');
      const xiaCities = Object.values(state.cities).filter((c) => c.factionId === 'xia');
      const lastCity = xiaCities[0];
      for (const c of xiaCities.slice(1)) {
        state = {
          ...state,
          cities: { ...state.cities, [c.id]: { ...c, factionId: 'song' } },
        };
      }
      const xiaRuler = getRulerGeneral(state, 'xia')!;
      const cap = captureCity(state, lastCity.id, 'mongol', { seed: 2026 });
      expect(cap.ok).toBe(true);
      expect(cap.factionEliminated).toBe(true);
      return { state: cap.state, xiaRulerId: xiaRuler.id };
    };

    for (const disposal of ['recruit', 'exile', 'execute'] as const) {
      const { state: elimState, xiaRulerId } = setupEliminatedXia();
      const disposed = resolveCityCaptureCaptive(elimState, xiaRulerId, disposal);
      expect(disposed.ok).toBe(true);

      const rulerAfterDisposal = disposed.state.generals[xiaRulerId];
      const loyaltyBefore = rulerAfterDisposal.loyalty;
      const nemesesBefore = (rulerAfterDisposal.nemeses ?? []).filter(
        (n) => n.kind === 'consort_theft'
      ).length;
      const offer = (disposed.state.pendingConsortOffers ?? []).find(
        (o) => o.kind === 'faction_eliminated'
      )!;
      expect(offer).toBeDefined();
      expect(offer.blockedReason).toBeUndefined();

      const haremBefore = disposed.state.factions.mongol.harem?.length ?? 0;
      const claimed = resolveConsortOffer(disposed.state, offer.id, true);
      expect(claimed.ok).toBe(true);
      expect(claimed.state.factions.mongol.harem?.length).toBe(haremBefore + 1);
      expect(
        claimed.state.factions.mongol.harem?.some((c) => c.id === offer.consort.id)
      ).toBe(true);

      // 不論亡國之君是否被登用為臣子，皆不扣忠誠、不產生奪妻宿敵、不觸發任何事件
      const rulerAfterClaim = claimed.state.generals[xiaRulerId];
      expect(rulerAfterClaim.loyalty).toBe(loyaltyBefore);
      expect(
        (rulerAfterClaim.nemeses ?? []).filter((n) => n.kind === 'consort_theft')
      ).toHaveLength(nemesesBefore);
      expect(claimed.state.pendingEvent ?? null).toBeNull();
      expect(claimed.state.pendingEncounter ?? null).toBeNull();
    }
  });
});
