import { describe, expect, it } from 'vitest';
import { EVENT_ART } from '../../data/assets';
import { HISTORICAL_EVENTS } from '../historicalEvents';
import { SEASONAL_ENCOUNTERS } from '../seasonalEncounters';
import {
  buildTheatreEntries,
  getEventArtImage,
  getTheatreEntry,
} from '../../utils/eventArt';

// 測試環境不用 node:fs（專案未裝 @types/node，tsc 會報錯），
// 改用 Vite 的 import.meta.glob 驗證 public/ 下的配圖檔確實存在。
const artFiles = import.meta.glob('/public/assets/events/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const ALL_IDS = [
  ...HISTORICAL_EVENTS.map((e) => e.id),
  ...SEASONAL_ENCOUNTERS.map((e) => e.id),
];

describe('event theatre art (Phase 3C 劇場)', () => {
  it('covers all 37 events: 24 historical + 13 encounters', () => {
    expect(HISTORICAL_EVENTS).toHaveLength(24);
    expect(SEASONAL_ENCOUNTERS).toHaveLength(13);
    expect(ALL_IDS).toHaveLength(37);
    expect(new Set(ALL_IDS).size).toBe(37);
    expect(Object.keys(EVENT_ART)).toHaveLength(37);
    for (const id of ALL_IDS) {
      expect(EVENT_ART[id], `${id} 缺少配圖對應`).toBe(`/assets/events/${id}.webp`);
    }
  });

  it('has a real art file on disk for every event', () => {
    const keys = Object.keys(artFiles);
    expect(keys).toHaveLength(37);
    for (const id of ALL_IDS) {
      const hit = keys.find((k) => k.endsWith(`/events/${id}.webp`));
      expect(hit, `${id} 缺少配圖檔 /assets/events/${id}.webp`).toBeTruthy();
      expect(typeof artFiles[hit!]).toBe('string');
    }
  });

  it('builds the theatre list without any game state', () => {
    // 瀏覽器不依賴 GameState：直接呼叫，不傳任何狀態。
    const entries = buildTheatreEntries();
    expect(entries).toHaveLength(37);
    expect(entries.filter((e) => e.category === 'historical')).toHaveLength(24);
    expect(entries.filter((e) => e.category === 'encounter')).toHaveLength(13);
    for (const entry of entries) {
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.narrative.length).toBeGreaterThan(0);
      expect(entry.image).toBe(`/assets/events/${entry.id}.webp`);
    }
    // 順序：歷史事件在前、季節奇遇在後，與資料表一致。
    expect(entries[0].id).toBe('EV-01');
    expect(entries[21].id).toBe('EV-22');
    expect(entries[22].id).toBe('EV-23');
    expect(entries[23].id).toBe('EV-24');
    expect(entries[24].id).toBe('SE-01');
    expect(entries[36].id).toBe('SE-13');
  });

  it('looks up a single entry and its art by id', () => {
    expect(getEventArtImage('EV-01')).toBe('/assets/events/EV-01.webp');
    expect(getEventArtImage('SE-13')).toBe('/assets/events/SE-13.webp');
    expect(getEventArtImage('EV-99')).toBeUndefined();
    const entry = getTheatreEntry('EV-12');
    expect(entry?.name).toBe('襄陽與回回霹靂砲');
    expect(entry?.category).toBe('historical');
    expect(getTheatreEntry('SE-99')).toBeUndefined();
  });
});
