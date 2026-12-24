import { CONSORT_DATABASE } from './consortDatabase';
import type { Consort, Faction, General } from '../types/game';

/**
 * 取得開局各勢力預設的皇后／妃子名單（直接取自 300 位后妃資料庫 CONSORT-001 ～ CONSORT-015）。
 */
export function getInitialConsortsForFaction(
  factionId: string,
  rulerGeneralId?: string | null
): Consort[] {
  return CONSORT_DATABASE.filter((entry) => entry.initialFactionId === factionId).map(
    (entry) => ({
      id: entry.id,
      name: entry.name,
      title: entry.title,
      culture: entry.culture,
      wedYear: 1206,
      childrenCount: 0,
      source: 'initial',
      spouseGeneralId: rulerGeneralId ?? null,
      originFactionId: factionId,
      affection: entry.initialAffection,
      tendency: entry.tendency,
      portraitUrl: entry.portraitUrl,
    })
  );
}

/**
 * 為開局各勢力 1 名代表性已婚名將配置配偶資料（取自資料庫內尚未登場的條目，不重複 ID）。
 */
export function getInitialGeneralSpouses(
  generals: Record<string, General>,
  factions: Record<string, Faction>
): Record<string, Consort> {
  const spouses: Record<string, Consort> = {};
  const usedIds = new Set<string>(
    CONSORT_DATABASE.filter((e) => Boolean(e.initialFactionId) || Boolean(e.eventOnly)).map((e) => e.id)
  );
  const factionIds = Object.keys(factions);

  for (const fid of factionIds) {
    const faction = factions[fid];
    const candidates = Object.values(generals)
      .filter(
        (g) =>
          g.factionId === fid &&
          g.status === 'active' &&
          !g.isRuler &&
          g.gender === 'male'
      )
      .sort((a, b) => b.leadership + b.combat - (a.leadership + a.combat));
    const husband = candidates[0];
    if (!husband) continue;

    const entry =
      CONSORT_DATABASE.find(
        (e) => !usedIds.has(e.id) && !e.eventOnly && e.culture === faction.culture
      ) ?? CONSORT_DATABASE.find((e) => !usedIds.has(e.id) && !e.eventOnly);
    if (!entry) break;
    usedIds.add(entry.id);

    spouses[husband.id] = {
      id: entry.id,
      name: entry.name,
      title: `${husband.name}夫人`,
      culture: entry.culture,
      wedYear: 1206,
      childrenCount: 0,
      source: 'battle_capture',
      spouseGeneralId: husband.id,
      originFactionId: fid,
      affection: entry.initialAffection,
      tendency: entry.tendency,
      portraitUrl: entry.portraitUrl,
    };
  }

  return spouses;
}
