/**
 * 13 勢力全 AI 50 年（1,200 回合，半月制）平衡模擬核心。
 * 用於在 Sprint 1 修復 H1／M6 之前，建立客觀可量化的數值基準線。
 */
import { CULTURE_NODE_ORDER } from '../src/data/cultureTree';
import { getFactionCulturePoints, getFactionUnlockedNodes } from '../src/engine/cultureTree';
import {
  createInitialGameState,
  endTurn,
} from '../src/engine/gameEngine';
import { resolvePendingBattle } from '../src/engine/tacticalBattleSession';
import type { GameState, LifespanMode } from '../src/types/game';

export interface FactionSnapshot {
  id: string;
  name: string;
  cities: number;
  population: number;
  gold: number;
  food: number;
  warehouseSoldiers: number;
  warehouseHorses: number;
  warehouseBows: number;
  warehouseSiege: number;
  fieldUnits: number;
  fieldSoldiers: number;
  armyCorpsCount: number;
  caravans: number;
  activeGenerals: number;
  unlockedNodes: number;
  culturePoints: number;
  wars: number;
  allies: number;
  vassals: number;
  eliminated: boolean;
}

export interface YearSnapshot {
  yearOffset: number;
  year: number;
  turn: number;
  aliveFactions: number;
  totalCities: number;
  totalPopulation: number;
  totalGold: number;
  totalFood: number;
  totalWarehouseSoldiers: number;
  totalFieldSoldiers: number;
  totalFieldUnits: number;
  totalArmyCorps: number;
  totalCaravans: number;
  zeroFoodFactions: number;
  richFactions100k: number;
  generals: {
    active: number;
    wandering: number;
    unborn: number;
    deceased: number;
    royalChildrenUnborn: number;
    topGeneralName: string;
    topGeneralFaction: string;
    topGeneralAge: number;
    topGeneralTotal: number;
  };
  factions: FactionSnapshot[];
}

export interface SimEvent {
  year: number;
  turn: number;
  text: string;
}

export interface SimReport {
  years: number;
  totalTurnsExecuted: number;
  lifespanMode: LifespanMode;
  durationMs: number;
  startYear: number;
  endYear: number;
  fieldBattles: number;
  siegeBattles: number;
  skippedBattles: number;
  cityCaptures: number;
  unbornZeroYear: number | null;
  unifiedBy: { factionName: string; year: number; turn: number } | null;
  eliminations: SimEvent[];
  snapshots: YearSnapshot[];
  warnings: string[];
  error: string | null;
}

function captureSnapshot(state: GameState, yearOffset: number): YearSnapshot {
  const citiesAll = Object.values(state.cities);
  const unitsAll = Object.values(state.units);
  const caravansAll = Object.values(state.caravans);
  const generalsAll = Object.values(state.generals);
  const relationsAll = Object.entries(state.relations ?? {});

  let totalGold = 0;
  let totalFood = 0;
  let totalPop = 0;
  let totalWhSoldiers = 0;
  let totalFieldSoldiers = 0;
  let totalFieldUnits = 0;
  let totalArmyCorps = 0;
  let zeroFoodFactions = 0;
  let richFactions100k = 0;
  let aliveFactions = 0;

  const factionSnaps: FactionSnapshot[] = Object.values(state.factions).map((f) => {
    const fCities = citiesAll.filter((c) => c.factionId === f.id);
    const pop = fCities.reduce((s, c) => s + c.population, 0);
    const whSoldiers = fCities.reduce((s, c) => s + (c.warehouse?.soldiers ?? 0), 0);
    const whHorses = fCities.reduce((s, c) => s + (c.warehouse?.horses ?? 0), 0);
    const whBows = fCities.reduce((s, c) => s + (c.warehouse?.bows ?? 0), 0);
    const whSiege = fCities.reduce((s, c) => s + (c.warehouse?.siegeEngines ?? 0), 0);
    const fCombat = unitsAll.filter((u) => u.factionId === f.id && u.type !== 'worker' && u.type !== 'scout');
    const fSoldiers = fCombat.reduce((s, u) => s + u.strength, 0);
    const fCorps = fCombat.filter((u) => Boolean(u.armyCorps)).length;
    const fCaravans = caravansAll.filter((c) => c.factionId === f.id).length;
    const fGens = generalsAll.filter((g) => g.factionId === f.id && g.status === 'active').length;

    const unlockedNodes = getFactionUnlockedNodes(state, f.id).size;
    const culturePoints = getFactionCulturePoints(state, f.id);

    let wars = 0;
    let allies = 0;
    let vassals = 0;
    for (const [key, rel] of relationsAll) {
      const [a, b] = key.split('|');
      if (a !== f.id && b !== f.id) continue;
      if (rel.status === 'war') wars += 1;
      else if (rel.status === 'ally') allies += 1;
      else if (rel.status === 'vassal' && rel.vassalOf === f.id) vassals += 1;
    }

    const eliminated = fCities.length === 0;
    if (!eliminated) {
      aliveFactions += 1;
      if (f.food <= 0) zeroFoodFactions += 1;
      if (f.gold >= 100000) richFactions100k += 1;
    }

    totalGold += f.gold;
    totalFood += f.food;
    totalPop += pop;
    totalWhSoldiers += whSoldiers;
    totalFieldSoldiers += fSoldiers;
    totalFieldUnits += fCombat.length;
    totalArmyCorps += fCorps;

    return {
      id: f.id,
      name: f.name,
      cities: fCities.length,
      population: pop,
      gold: f.gold,
      food: f.food,
      warehouseSoldiers: whSoldiers,
      warehouseHorses: whHorses,
      warehouseBows: whBows,
      warehouseSiege: whSiege,
      fieldUnits: fCombat.length,
      fieldSoldiers: fSoldiers,
      armyCorpsCount: fCorps,
      caravans: fCaravans,
      activeGenerals: fGens,
      unlockedNodes,
      culturePoints,
      wars,
      allies,
      vassals,
      eliminated,
    };
  });

  factionSnaps.sort((a, b) => b.cities - a.cities || b.population - a.population);

  let active = 0;
  let wandering = 0;
  let unborn = 0;
  let deceased = 0;
  let royalChildrenUnborn = 0;
  let topName = '-';
  let topFaction = '-';
  let topAge = 0;
  let topTotal = 0;

  for (const g of generalsAll) {
    if (g.status === 'active') {
      active += 1;
      const tot = g.leadership + g.combat + g.intellect + g.politics;
      if (tot > topTotal) {
        topTotal = tot;
        topName = g.name;
        topFaction = g.factionId ? state.factions[g.factionId]?.name ?? g.factionId : '無';
        topAge = state.year - g.birthYear;
      }
    } else if (g.status === 'wandering') wandering += 1;
    else if (g.status === 'unborn') {
      unborn += 1;
      if (g.isRoyalChild) royalChildrenUnborn += 1;
    } else if (g.status === 'deceased') deceased += 1;
  }

  return {
    yearOffset,
    year: state.year,
    turn: state.turn,
    aliveFactions,
    totalCities: citiesAll.length,
    totalPopulation: totalPop,
    totalGold,
    totalFood,
    totalWarehouseSoldiers: totalWhSoldiers,
    totalFieldSoldiers,
    totalFieldUnits,
    totalArmyCorps,
    totalCaravans: caravansAll.length,
    zeroFoodFactions,
    richFactions100k,
    generals: {
      active,
      wandering,
      unborn,
      deceased,
      royalChildrenUnborn,
      topGeneralName: topName,
      topGeneralFaction: topFaction,
      topGeneralAge: topAge,
      topGeneralTotal: topTotal,
    },
    factions: factionSnaps,
  };
}

export function runBalanceSimulation(options?: {
  years?: number;
  lifespanMode?: LifespanMode;
}): SimReport {
  const years = options?.years ?? 50;
  const lifespanMode: LifespanMode = options?.lifespanMode ?? 'historical';
  const totalTurns = years * 24;
  const snapshotOffsets = new Set([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);

  const t0 = Date.now();
  const base = createInitialGameState('mongol', 'style_a', {
    lifespanMode,
    growthMode: 'normal',
  });
  let state: GameState = {
    ...base,
    playerFactionId: '__spectator__',
    nationDelegated: true,
  };
  const startYear = state.year;

  const snapshots: YearSnapshot[] = [captureSnapshot(state, 0)];
  const eliminations: SimEvent[] = [];
  const aliveSet = new Set(
    Object.keys(state.factions).filter((fid) =>
      Object.values(state.cities).some((c) => c.factionId === fid)
    )
  );

  let fieldBattles = 0;
  let siegeBattles = 0;
  let skippedBattles = 0;
  let cityCaptures = 0;
  let unbornZeroYear: number | null = null;
  let unifiedBy: { factionName: string; year: number; turn: number } | null = null;
  let turnsExecuted = 0;
  let error: string | null = null;

  try {
    for (let step = 1; step <= totalTurns; step++) {
      const prevOwners = new Map<string, string>();
      for (const c of Object.values(state.cities)) {
        prevOwners.set(c.id, c.factionId);
      }

      state = endTurn(state);
      turnsExecuted = step;

      if (state.pendingBattle) {
        const isSiege = Boolean(state.pendingBattle.targetCityId);
        const res = resolvePendingBattle(state);
        state = res.state;
        if (res.skippedReason) {
          skippedBattles += 1;
        } else if (isSiege) {
          siegeBattles += 1;
        } else {
          fieldBattles += 1;
        }
      }

      // 清理無 UI 消費的佇列，避免記憶體膨脹
      state = {
        ...state,
        pendingEvent: null,
        pendingEncounter: null,
        pendingCityCaptures: [],
        pendingConsortOffers: [],
        pendingTruceProposals: [],
        aiDiplomacyAlerts: [],
        pendingBattle: null,
      };

      // 偵測都市易手與勢力滅亡
      const cityCountByFaction = new Map<string, number>();
      for (const c of Object.values(state.cities)) {
        const prev = prevOwners.get(c.id);
        if (prev && prev !== c.factionId) {
          cityCaptures += 1;
        }
        cityCountByFaction.set(c.factionId, (cityCountByFaction.get(c.factionId) ?? 0) + 1);
      }

      for (const fid of [...aliveSet]) {
        if ((cityCountByFaction.get(fid) ?? 0) === 0) {
          aliveSet.delete(fid);
          eliminations.push({
            year: state.year,
            turn: state.turn,
            text: `${state.factions[fid]?.name ?? fid} 滅亡`,
          });
        }
      }

      if (unbornZeroYear === null) {
        const remUnborn = Object.values(state.generals).filter(
          (g) => g.status === 'unborn' && !g.isRoyalChild
        ).length;
        if (remUnborn === 0) unbornZeroYear = state.year;
      }

      const yearOffset = state.year - startYear;
      const isYearStart = state.month === 1 && state.halfMonth === 'early';
      if (isYearStart && snapshotOffsets.has(yearOffset)) {
        snapshots.push(captureSnapshot(state, yearOffset));
        if (yearOffset > 0 && yearOffset % 10 === 0) {
          const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
          console.log(
            `[Sim] Year ${state.year} (+${yearOffset}y, turn ${state.turn}) alive=${aliveSet.size} battles=${fieldBattles + siegeBattles} captures=${cityCaptures} elapsed=${elapsed}s`
          );
        }
      }

      if (aliveSet.size <= 1 && !unifiedBy) {
        const winnerId = [...aliveSet][0];
        unifiedBy = {
          factionName: winnerId ? state.factions[winnerId]?.name ?? winnerId : '無',
          year: state.year,
          turn: state.turn,
        };
      }
    }
  } catch (err) {
    error = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
    console.error('[Sim] ERROR at turn', turnsExecuted, error);
  }

  const lastSnap = snapshots[snapshots.length - 1];
  const finalOffset = state.year - startYear;
  if (!lastSnap || lastSnap.turn !== state.turn) {
    snapshots.push(captureSnapshot(state, finalOffset));
  }

  // 自動異常診斷
  const warnings: string[] = [];
  const endSnap = snapshots[snapshots.length - 1];
  if (endSnap) {
    if (endSnap.richFactions100k > 0) {
      warnings.push(
        `經濟膨脹：終局有 ${endSnap.richFactions100k} 個存活勢力國庫金 ≥ 100,000（全圖總金 ${endSnap.totalGold.toLocaleString()}）。`
      );
    }
    if (endSnap.zeroFoodFactions > 0) {
      warnings.push(
        `糧食危機：終局有 ${endSnap.zeroFoodFactions} 個存活勢力國庫糧為 0（全圖總糧 ${endSnap.totalFood.toLocaleString()}）。`
      );
    }
    if (endSnap.totalArmyCorps === 0) {
      warnings.push(
        `AI 未軍團化：終局 AI 軍團數為 0（印證 M6：tryFormAiArmyCorps 尚未接進正式 AI 回合）。`
      );
    }
    const leader = endSnap.factions[0];
    if (leader && endSnap.totalCities > 0 && leader.cities / endSnap.totalCities >= 0.45) {
      warnings.push(
        `強權獨大：「${leader.name}」佔有 ${leader.cities}/${endSnap.totalCities} 座城（${Math.round((leader.cities / endSnap.totalCities) * 100)}%）。`
      );
    }
    if (cityCaptures < 5) {
      warnings.push(`戰局過於僵持：${years} 年內僅發生 ${cityCaptures} 次城池易手。`);
    }
    if (endSnap.generals.topGeneralTotal >= 420) {
      warnings.push(
        `數值膨脹：出現四維總和 ${endSnap.generals.topGeneralTotal} 的武將（${endSnap.generals.topGeneralName}，${endSnap.generals.topGeneralAge} 歲）。`
      );
    }
    if (unbornZeroYear !== null) {
      warnings.push(`人才池提前耗盡：非王室隱藏（unborn）武將於 ${unbornZeroYear} 年歸零。`);
    }
  }

  return {
    years,
    totalTurnsExecuted: turnsExecuted,
    lifespanMode,
    durationMs: Date.now() - t0,
    startYear,
    endYear: state.year,
    fieldBattles,
    siegeBattles,
    skippedBattles,
    cityCaptures,
    unbornZeroYear,
    unifiedBy,
    eliminations,
    snapshots,
    warnings,
    error,
  };
}

function fmtK(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 10_000).toFixed(1)}萬`;
  return n.toLocaleString();
}

export function formatSimReportMarkdown(
  report: SimReport,
  title = '13 勢力全 AI 50 年平衡模擬報表'
): string {
  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`- **模擬範圍**：${report.startYear} 年 ～ ${report.endYear} 年（共 ${report.totalTurnsExecuted} 回合，半月制 1 年 = 24 回合）`);
  lines.push(`- **壽命模式**：\`${report.lifespanMode}\`（成長模式 \`normal\`）`);
  lines.push(`- **模擬條件**：\`playerFactionId = '__spectator__'\` + \`nationDelegated = true\`（13 勢力全數對等 AI 規則）`);
  lines.push(`- **執行耗時**：${(report.durationMs / 1000).toFixed(1)} 秒`);
  lines.push(
    `- **戰役總計**：野戰 **${report.fieldBattles}** 場、攻城 **${report.siegeBattles}** 場、略過 **${report.skippedBattles}** 場、城池易手 **${report.cityCaptures}** 次`
  );
  lines.push(
    `- **滅亡勢力**：${report.eliminations.length} 個` +
      (report.unifiedBy
        ? `（${report.unifiedBy.year} 年由「${report.unifiedBy.factionName}」統一全圖）`
        : '')
  );
  if (report.error) {
    lines.push('');
    lines.push(`> **錯誤中斷**：\`${report.error.split('\n')[0]}\``);
  }
  lines.push('');

  lines.push('## 一、自動異常診斷');
  if (report.warnings.length === 0) {
    lines.push('- 未觸發自動異常警告。');
  } else {
    for (const w of report.warnings) {
      lines.push(`- ⚠️ ${w}`);
    }
  }
  lines.push('');

  lines.push('## 二、全歐亞宏觀曲線（每 5 年）');
  lines.push('');
  lines.push(
    '| 年份 (+y) | 回合 | 存活 | 總人口 | 總國庫金 | 總國庫糧 | 總庫存兵 | 野戰部隊 (兵力) | 軍團數 | 商隊 | 現役/在野/未出/已故 | 金≥10萬 | 0糧 | 最高四維武將 |'
  );
  lines.push(
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | --- |'
  );
  for (const s of report.snapshots) {
    const g = s.generals;
    lines.push(
      `| ${s.year} (+${s.yearOffset}y) | ${s.turn} | ${s.aliveFactions} | ${fmtK(s.totalPopulation)} | ${fmtK(s.totalGold)} | ${fmtK(s.totalFood)} | ${fmtK(s.totalWarehouseSoldiers)} | ${s.totalFieldUnits} (${fmtK(s.totalFieldSoldiers)}) | ${s.totalArmyCorps} | ${s.totalCaravans} | ${g.active}/${g.wandering}/${g.unborn}/${g.deceased} | ${s.richFactions100k} | ${s.zeroFoodFactions} | ${g.topGeneralName}(${g.topGeneralTotal}/${g.topGeneralAge}歲) |`
    );
  }
  lines.push('');

  lines.push('## 三、滅國大事記');
  if (report.eliminations.length === 0) {
    lines.push('- 50 年內無任何勢力滅亡。');
  } else {
    for (const ev of report.eliminations) {
      lines.push(`- **${ev.year} 年**（第 ${ev.turn} 回合）：${ev.text}`);
    }
  }
  lines.push('');

  const keyOffsets = new Set([0, 10, 25, 50]);
  const keySnaps = report.snapshots.filter(
    (s, idx) => keyOffsets.has(s.yearOffset) || idx === report.snapshots.length - 1
  );
  const seenTurns = new Set<number>();
  for (const snap of keySnaps) {
    if (seenTurns.has(snap.turn)) continue;
    seenTurns.add(snap.turn);
    lines.push(`## 四、${snap.year} 年（+${snap.yearOffset}y，第 ${snap.turn} 回合）13 勢力明細`);
    lines.push('');
    lines.push(
      '| 勢力 | 城數 | 人口 | 國庫金 | 國庫糧 | 庫存兵 | 馬/弓/械 | 野戰隊(兵) | 軍團 | 商隊 | 現役將 | 典章(CP) | 戰/盟/附 |'
    );
    lines.push(
      '| --- | ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: | :---: |'
    );
    for (const f of snap.factions) {
      const label = f.eliminated ? `${f.name} *(滅)*` : f.name;
      lines.push(
        `| ${label} | ${f.cities} | ${fmtK(f.population)} | ${fmtK(f.gold)} | ${fmtK(f.food)} | ${fmtK(f.warehouseSoldiers)} | ${fmtK(f.warehouseHorses)}/${fmtK(f.warehouseBows)}/${f.warehouseSiege} | ${f.fieldUnits}(${fmtK(f.fieldSoldiers)}) | ${f.armyCorpsCount} | ${f.caravans} | ${f.activeGenerals} | ${f.unlockedNodes}/${CULTURE_NODE_ORDER.length}(${fmtK(f.culturePoints)}) | ${f.wars}/${f.allies}/${f.vassals} |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}
