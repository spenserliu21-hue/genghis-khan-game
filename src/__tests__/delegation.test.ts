import { describe, expect, it } from 'vitest';
import {
  captureCity,
  createInitialGameState,
  endTurn,
  setCityDelegated,
  setNationDelegated,
} from '../engine/gameEngine';
import { runAiDiplomacy } from '../engine/aiDiplomacy';
import { migrateGameState } from '../utils/storage';

describe('AI 委任系統（全國委任／城市委任／解除委任）', () => {
  it('全國委任：可開啟與解除，並寫入編年史', () => {
    const s0 = createInitialGameState('mongol', 'style_a');
    expect(Boolean(s0.nationDelegated)).toBe(false);

    const on = setNationDelegated(s0, true);
    expect(on.ok).toBe(true);
    expect(on.state.nationDelegated).toBe(true);
    expect(on.state.logs[0]?.text).toContain('全權委任 AI 接管');

    const off = setNationDelegated(on.state, false);
    expect(off.ok).toBe(true);
    expect(off.state.nationDelegated).toBe(false);
    expect(off.state.logs[0]?.text).toContain('解除全國委任');
  });

  it('城市委任：拒絕非我方都市，可對我方都市開啟與解除', () => {
    const s0 = createInitialGameState('mongol', 'style_a');
    const enemyCity = Object.values(s0.cities).find((c) => c.factionId !== 'mongol')!;
    const bad = setCityDelegated(s0, enemyCity.id, true);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe('只能委任我方控制的都市。');

    const on = setCityDelegated(s0, 'karakorum', true);
    expect(on.ok).toBe(true);
    expect(on.state.cities.karakorum.delegated).toBe(true);
    expect(on.state.logs[0]?.text).toContain('委任 AI 治理');

    const off = setCityDelegated(on.state, 'karakorum', false);
    expect(off.ok).toBe(true);
    expect(off.state.cities.karakorum.delegated).toBe(false);
    expect(off.state.logs[0]?.text).toContain('解除「哈拉和林」委任');
  });

  it('單一城市委任：endTurn 僅治理被委任城市，未委任城市維持手動不動', () => {
    let s = createInitialGameState('mongol', 'style_a');
    // 確保國庫充裕、兩城皆低忠重稅以驗證稅率自動調整是否嚴格隔離
    s = {
      ...s,
      factions: {
        ...s.factions,
        mongol: { ...s.factions.mongol, gold: 2000, food: 2000 },
      },
      cities: {
        ...s.cities,
        karakorum: {
          ...s.cities.karakorum,
          loyalty: 55,
          taxRate: 'high',
          delegated: true,
        },
        kerulen: {
          ...s.cities.kerulen,
          loyalty: 55,
          taxRate: 'high',
          delegated: false,
        },
      },
    };
    const kerulenAgriBefore = s.cities.kerulen.agriculture;
    const kerulenPasBefore = s.cities.kerulen.pastoral;
    const kerulenComBefore = s.cities.kerulen.commerce;
    const kerulenDefBefore = s.cities.kerulen.defense;
    const karaSumBefore =
      s.cities.karakorum.agriculture +
      s.cities.karakorum.pastoral +
      s.cities.karakorum.commerce +
      s.cities.karakorum.defense;

    const after = endTurn(s);
    // 被委任的哈拉和林應已調降為輕稅並執行投資
    expect(after.cities.karakorum.taxRate).toBe('low');
    const karaSumAfter =
      after.cities.karakorum.agriculture +
      after.cities.karakorum.pastoral +
      after.cities.karakorum.commerce +
      after.cities.karakorum.defense;
    expect(karaSumAfter).toBeGreaterThan(karaSumBefore);

    // 未委任的克魯倫應完全保持高稅且未自動投資
    expect(after.cities.kerulen.taxRate).toBe('high');
    expect(after.cities.kerulen.agriculture).toBe(kerulenAgriBefore);
    expect(after.cities.kerulen.pastoral).toBe(kerulenPasBefore);
    expect(after.cities.kerulen.commerce).toBe(kerulenComBefore);
    expect(after.cities.kerulen.defense).toBe(kerulenDefBefore);

    // 解除委任後，不再自動調稅
    const back = setCityDelegated(
      {
        ...after,
        cities: {
          ...after.cities,
          karakorum: { ...after.cities.karakorum, loyalty: 55, taxRate: 'high' },
        },
      },
      'karakorum',
      false
    ).state;
    const afterCancel = endTurn(back);
    expect(afterCancel.cities.karakorum.taxRate).toBe('high');
  });

  it('全國委任：AI 可代管玩家內政投資與外交評估，解除後回歸手動', () => {
    const s0 = createInitialGameState('mongol', 'style_a');
    const sOn = setNationDelegated(
      {
        ...s0,
        factions: {
          ...s0.factions,
          mongol: { ...s0.factions.mongol, gold: 2000, food: 2000 },
        },
      },
      true
    ).state;

    // 檢查玩家某城數值於 endTurn 後應有所投資成長
    const beforeTotal = Object.values(sOn.cities)
      .filter((c) => c.factionId === 'mongol')
      .reduce((acc, c) => acc + c.agriculture + c.pastoral + c.commerce + c.defense, 0);

    const dipRes = runAiDiplomacy(sOn, 'delegation-test-seed');
    expect(dipRes.state).toBeDefined();

    const after = endTurn(sOn);
    const afterTotal = Object.values(after.cities)
      .filter((c) => c.factionId === 'mongol')
      .reduce((acc, c) => acc + c.agriculture + c.pastoral + c.commerce + c.defense, 0);
    expect(afterTotal).toBeGreaterThan(beforeTotal);

    const sOff = setNationDelegated(after, false).state;
    expect(sOff.nationDelegated).toBe(false);
  });

  it('城池易手（captureCity）時自動清除原委任標記', () => {
    const s0 = createInitialGameState('mongol', 'style_a');
    const sDel = setCityDelegated(s0, 'karakorum', true).state;
    expect(sDel.cities.karakorum.delegated).toBe(true);
    const cap = captureCity(sDel, 'karakorum', 'jin');
    expect(cap.ok).toBe(true);
    expect(cap.state.cities.karakorum.delegated).toBe(false);
  });

  it('舊存檔遷移（migrateGameState）預設並保留委任欄位', () => {
    const s0 = createInitialGameState('mongol', 'style_a');
    const migratedDefault = migrateGameState({
      ...s0,
      nationDelegated: undefined,
      cities: {
        ...s0.cities,
        karakorum: { ...s0.cities.karakorum, delegated: undefined },
      },
    });
    expect(migratedDefault.nationDelegated).toBe(false);
    expect(migratedDefault.cities.karakorum.delegated).toBe(false);

    const sDel = setCityDelegated(setNationDelegated(s0, true).state, 'karakorum', true).state;
    const migratedSaved = migrateGameState(sDel);
    expect(migratedSaved.nationDelegated).toBe(true);
    expect(migratedSaved.cities.karakorum.delegated).toBe(true);
  });
});
