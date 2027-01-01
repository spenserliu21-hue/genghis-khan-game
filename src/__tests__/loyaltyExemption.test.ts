import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  recruitWanderingGeneral,
  rewardGeneralGold,
} from '../engine/gameEngine';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import { isLoyaltyExempt } from '../types/game';
import { migrateGameState } from '../utils/storage';

describe('loyalty exemption & wandering ruler recruitment fix', () => {
  it('keeps wandering former rulers anchored (role preserved) while NOT exempting them from loyalty', () => {
    // v10：改按姓名查找（gen_NNN 編號會因名冊插入而位移，見 SPEC §5.2 第 5 條）
    for (const name of ['塔陽汗', '脫斡鄰勒汗', '藤原泰衡', '直魯古', '蘇爾坦夏']) {
      const seed = HISTORICAL_GENERALS_400.find((g) => g.name === name);
      expect(seed, `missing ${name}`).toBeDefined();
      expect(seed!.status).toBe('wandering');
      expect(seed!.isRuler).toBe(false);
      expect(isLoyaltyExempt(seed!)).toBe(false);
    }
  });

  it('only exempts active faction reigning rulers (isRuler) and active royal family', () => {
    const state = createInitialGameState('mongol');
    const mongolRuler = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler
    )!;
    expect(isLoyaltyExempt(mongolRuler)).toBe(true);

    // Non-reigning active general with stray role='ruler' is NOT exempt
    expect(
      isLoyaltyExempt({
        ...mongolRuler,
        isRuler: false,
        role: 'ruler',
        loyalty: 82,
      })
    ).toBe(false);

    // Wandering / unborn / deceased generals are NEVER exempt
    expect(
      isLoyaltyExempt({
        ...mongolRuler,
        factionId: null,
        status: 'wandering',
        isRuler: false,
        role: 'ruler',
      })
    ).toBe(false);
    expect(
      isLoyaltyExempt({
        ...mongolRuler,
        status: 'unborn',
        isRuler: false,
        role: 'royal',
      })
    ).toBe(false);

    // Active royal member IS exempt
    expect(
      isLoyaltyExempt({
        ...mongolRuler,
        isRuler: false,
        role: 'royal',
      })
    ).toBe(true);
  });

  it('recruitWanderingGeneral always sets role=general, isRuler=false, loyalty=82 even for legacy role=ruler/royal', () => {
    const base = createInitialGameState('mongol');
    const karakorum = Object.values(base.cities).find((c) => c.factionId === 'mongol')!;
    const mutated = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 1000 },
      },
      generals: {
        ...base.generals,
        gen_034: {
          ...base.generals.gen_034,
          status: 'wandering' as const,
          factionId: null,
          cityId: karakorum.id,
          role: 'ruler' as const,
          isRuler: false,
        },
        gen_326: {
          ...base.generals.gen_326,
          status: 'wandering' as const,
          factionId: null,
          cityId: karakorum.id,
          role: 'royal' as const,
          isRuler: false,
        },
      },
    };

    const r1 = recruitWanderingGeneral(mutated, 'gen_034');
    expect(r1.ok).toBe(true);
    expect(r1.state.generals.gen_034.role).toBe('general');
    expect(r1.state.generals.gen_034.isRuler).toBe(false);
    expect(r1.state.generals.gen_034.loyalty).toBe(82);
    expect(isLoyaltyExempt(r1.state.generals.gen_034)).toBe(false);

    const rewarded = rewardGeneralGold(r1.state, 'gen_034');
    expect(rewarded.ok).toBe(true);
    expect(rewarded.state.generals.gen_034.loyalty).toBe(92);

    const r2 = recruitWanderingGeneral(r1.state, 'gen_326');
    expect(r2.ok).toBe(true);
    expect(r2.state.generals.gen_326.role).toBe('general');
    expect(r2.state.generals.gen_326.isRuler).toBe(false);
    expect(r2.state.generals.gen_326.loyalty).toBe(82);
    expect(isLoyaltyExempt(r2.state.generals.gen_326)).toBe(false);
  });

  it('migrateGameState repairs legacy saves with stale role=ruler on non-ruler generals', () => {
    const base = createInitialGameState('mongol');
    const legacy = {
      ...base,
      generals: {
        ...base.generals,
        gen_034: {
          ...base.generals.gen_034,
          status: 'active' as const,
          factionId: 'mongol',
          role: 'ruler' as const,
          isRuler: false,
          loyalty: 82,
        },
        gen_036: {
          ...base.generals.gen_036,
          status: 'wandering' as const,
          factionId: null,
          role: 'ruler' as const,
          isRuler: false,
          loyalty: 85,
        },
      },
    };

    const migrated = migrateGameState(legacy);
    expect(migrated.generals.gen_034.role).toBe('general');
    expect(migrated.generals.gen_034.isRuler).toBe(false);
    expect(migrated.generals.gen_034.loyalty).toBe(82);
    expect(isLoyaltyExempt(migrated.generals.gen_034)).toBe(false);

    expect(migrated.generals.gen_036.role).toBe('ruler');
    expect(migrated.generals.gen_036.isRuler).toBe(false);
    expect(migrated.generals.gen_036.loyalty).toBe(85);
    expect(isLoyaltyExempt(migrated.generals.gen_036)).toBe(false);
  });
});
