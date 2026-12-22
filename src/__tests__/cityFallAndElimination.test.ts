import { describe, expect, it } from 'vitest';
import {
  captureCity,
  createInitialGameState,
  dismissPendingCityCapture,
  resolveCityCaptureCaptive,
} from '../engine/gameEngine';
import { migrateGameState } from '../utils/storage';
import type { GameState } from '../types/game';

function makeLastCityState(factionId: string, keepCityId: string): GameState {
  const s = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
  const newCities = { ...s.cities };
  for (const c of Object.values(newCities)) {
    if (c.factionId === factionId && c.id !== keepCityId) {
      newCities[c.id] = { ...c, factionId: 'mongol' };
    }
  }
  return { ...s, cities: newCities };
}

describe('城陷武將撤退、勢力消滅與君主俘虜處置', () => {
  it('還有其他都市時：駐城武將（含君主）安全撤退至最近友城，並彈出攻陷提示', () => {
    const s = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const zhongduGens = Object.values(s.generals).filter(
      (g) => g.factionId === 'jin' && g.status === 'active' && g.cityId === 'zhongdu'
    );
    expect(zhongduGens.length).toBeGreaterThan(0);

    const cap = captureCity(s, 'zhongdu', 'mongol');
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(false);
    expect(cap.retreatCityId).toBeTruthy();
    expect(cap.retreatedGeneralNames.length).toBe(zhongduGens.length);

    for (const g of zhongduGens) {
      const after = cap.state.generals[g.id];
      expect(after.status).toBe('active');
      expect(after.factionId).toBe('jin');
      expect(after.cityId).toBe(cap.retreatCityId);
    }

    const notice = cap.state.pendingCityCaptures?.[0];
    expect(notice).toBeDefined();
    expect(notice!.factionEliminated).toBe(false);
    expect(notice!.requiresPlayerDisposal).toBe(false);

    const dismissed = dismissPendingCityCapture(cap.state);
    expect(dismissed.ok).toBe(true);
    expect(dismissed.state.pendingCityCaptures).toHaveLength(0);
  });

  it('最後一城陷落（勢力消滅）：君主必定被俘，其餘武將機率被俘／在野，殘留部隊商隊清除', () => {
    const s = makeLastCityState('kamakura', 'kamakura');
    const ruler = Object.values(s.generals).find(
      (g) => g.factionId === 'kamakura' && (g.isRuler || g.role === 'ruler')
    )!;
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 2026 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);

    // 殘留部隊與商隊已清除
    expect(
      Object.values(cap.state.units).filter((u) => u.factionId === 'kamakura')
    ).toHaveLength(0);
    expect(
      Object.values(cap.state.caravans).filter((c) => c.factionId === 'kamakura')
    ).toHaveLength(0);

    // 君主必定被俘，且佇列第一位標記為君主
    expect(cap.capturedGeneralIds).toContain(ruler.id);
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.factionEliminated).toBe(true);
    expect(notice.requiresPlayerDisposal).toBe(true);
    expect(notice.captives[0].generalId).toBe(ruler.id);
    expect(notice.captives[0].isRuler).toBe(true);

    // 尚未處置完俘虜時禁止關閉視窗
    const blocked = dismissPendingCityCapture(cap.state);
    expect(blocked.ok).toBe(false);

    // 非君主武將同時存在被俘與在野（或至少在多種子下分流）
    let sawCaptured = false;
    let sawWandering = false;
    for (let seed = 1; seed <= 10; seed++) {
      const r = captureCity(s, 'kamakura', 'mongol', { seed });
      const nonRulerCap = r.capturedGeneralIds.filter((id) => id !== ruler.id);
      if (nonRulerCap.length > 0) sawCaptured = true;
      if (r.releasedGeneralNames.length > 0) sawWandering = true;
    }
    expect(sawCaptured).toBe(true);
    expect(sawWandering).toBe(true);
  });

  it('俘虜處置三選一（登用／放逐／處決）全部生效，且全數處置後才可關閉視窗', () => {
    let s = makeLastCityState('kamakura', 'kamakura');
    const ruler = Object.values(s.generals).find(
      (g) => g.factionId === 'kamakura' && (g.isRuler || g.role === 'ruler')
    )!;
    // 給君主掛一件寶物，測處決後寶物歸入城庫
    const trId = Object.keys(s.treasures)[0];
    s = {
      ...s,
      generals: { ...s.generals, [ruler.id]: { ...ruler, treasureIds: [trId] } },
      treasures: {
        ...s.treasures,
        [trId]: { ...s.treasures[trId], ownerGeneralId: ruler.id, cityId: null },
      },
    };
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 2026 });
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.captives.length).toBeGreaterThanOrEqual(2);

    let working = cap.state;
    // 第 1 位（君主）選擇處決
    const execRes = resolveCityCaptureCaptive(working, ruler.id, 'execute');
    expect(execRes.ok).toBe(true);
    working = execRes.state;
    expect(working.generals[ruler.id].status).toBe('deceased');
    expect(working.treasures[trId].ownerGeneralId).toBeNull();
    expect(working.treasures[trId].cityId).toBe('kamakura');

    // 其餘俘虜交替登用與放逐
    for (let i = 1; i < notice.captives.length; i++) {
      const c = notice.captives[i];
      const act = i % 2 === 1 ? 'recruit' : 'exile';
      const r = resolveCityCaptureCaptive(working, c.generalId, act);
      expect(r.ok).toBe(true);
      working = r.state;
      if (act === 'recruit') {
        expect(working.generals[c.generalId].status).toBe('active');
        expect(working.generals[c.generalId].factionId).toBe('mongol');
        expect(working.generals[c.generalId].loyalty).toBe(70);
      } else {
        expect(working.generals[c.generalId].status).toBe('wandering');
        expect(working.generals[c.generalId].factionId).toBeNull();
      }
    }

    const okDismiss = dismissPendingCityCapture(working);
    expect(okDismiss.ok).toBe(true);
    expect(okDismiss.state.pendingCityCaptures).toHaveLength(0);
  });

  it('AI 消滅另一勢力時自動放逐俘虜並仍通知玩家，無須玩家手動處置', () => {
    const s = makeLastCityState('kamakura', 'kamakura');
    const cap = captureCity(s, 'kamakura', 'song', { seed: 99 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.requiresPlayerDisposal).toBe(false);
    expect(notice.captives.every((c) => c.resolved === 'exile')).toBe(true);
    expect(dismissPendingCityCapture(cap.state).ok).toBe(true);
  });

  it('migrateGameState 補齊 pendingCityCaptures 預設空陣列', () => {
    const s = createInitialGameState('mongol', 'style_a');
    const m = migrateGameState({ ...s, pendingCityCaptures: undefined });
    expect(m.pendingCityCaptures).toEqual([]);
  });
});
