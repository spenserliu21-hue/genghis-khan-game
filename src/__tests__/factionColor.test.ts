import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  deriveFactionAccentColor,
  FACTION_COLOR_PRESETS,
  setFactionColor,
} from '../engine/gameEngine';

describe('勢力顏色更改（setFactionColor）', () => {
  it('能正確更新指定勢力主色與強調色，且不影響其他勢力', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const origJin = state.factions.jin.color;

    const updated = setFactionColor(state, 'mongol', '#2B7A78');
    expect(updated.factions.mongol.color).toBe('#2b7a78');
    expect(updated.factions.mongol.accentColor).toBe(deriveFactionAccentColor('#2b7a78'));
    expect(updated.factions.jin.color).toBe(origJin);
  });

  it('支援傳入自訂強調色，且所有預設色皆為合法 6 位 hex', () => {
    expect(FACTION_COLOR_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const p of FACTION_COLOR_PRESETS) {
      expect(p.color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(p.accent).toMatch(/^#[0-9a-fA-F]{6}$/);
    }

    const state = createInitialGameState('mongol', 'style_a');
    const updated = setFactionColor(state, 'mongol', '#c44574', '#f8bdd2');
    expect(updated.factions.mongol.color).toBe('#c44574');
    expect(updated.factions.mongol.accentColor).toBe('#f8bdd2');
  });

  it('遇到非法色碼或不存在勢力時安全原樣回傳', () => {
    const state = createInitialGameState('mongol', 'style_a');
    expect(setFactionColor(state, 'mongol', 'not-a-color')).toBe(state);
    expect(setFactionColor(state, 'mongol', '#fff')).toBe(state);
    expect(setFactionColor(state, 'nonexistent_faction', '#112233')).toBe(state);
  });
});
