/**
 * Phase W4 — 對峙延續、傷兵康復、實戰養成（C→S 適性＋4 系特性樹＋水戰分支＋微幅四維）與宿敵系統。
 *
 * 純函式、不可變狀態、零 DOM 依賴。
 */
import type {
  AcquiredTraitId,
  AptitudeGrade,
  GameState,
  General,
  GeneralCombatMastery,
  LockedEngagement,
  LogEntry,
  NemesisKind,
  UnitAptitudes,
} from '../types/game';
import { hexDistance } from '../utils/hex';
import { getFactionCultureBonuses } from './cultureTree';
import { ensureCityWarehouse } from './militaryLogistics';

export const MASTERY_THRESHOLDS: Record<'B' | 'A' | 'S', number> = {
  B: 12,
  A: 28,
  S: 55,
};

export const MAX_EXP_PER_BATTLE = 8;
export const MAX_ACQUIRED_TRAITS = 3;
export const MAX_STAT_GROWTH = 8;
export const MAX_NEMESES = 3;

export interface AcquiredTraitMeta {
  name: string;
  branch: string;
  tier: 1 | 2;
  requires?: AcquiredTraitId;
  description: string;
}

export const ACQUIRED_TRAIT_META: Record<AcquiredTraitId, AcquiredTraitMeta> = {
  rush_cav: {
    name: '突騎',
    branch: '猛將衝鋒',
    tier: 1,
    description: '騎兵衝鋒傷害 +10%',
  },
  thunder_charge: {
    name: '奔雷',
    branch: '猛將衝鋒',
    tier: 2,
    requires: 'rush_cav',
    description: '騎兵衝鋒傷害 +20%，並加強士氣震懾',
  },
  valiant: {
    name: '勇冠',
    branch: '猛將衝鋒',
    tier: 1,
    description: '近戰傷害 +8%',
  },
  peerless: {
    name: '無雙',
    branch: '猛將衝鋒',
    tier: 2,
    requires: 'valiant',
    description: '近戰傷害 +16%，宿命單挑戰力提升',
  },
  fortify: {
    name: '固守',
    branch: '堅陣守禦',
    tier: 1,
    description: '受攻擊防禦 +10%',
  },
  immovable: {
    name: '不動如山',
    branch: '堅陣守禦',
    tier: 2,
    requires: 'fortify',
    description: '受攻擊防禦 +18%，降低動搖幅度',
  },
  siege_craft: {
    name: '攻城巧匠',
    branch: '破城工兵',
    tier: 1,
    description: '對城防結構傷害 +20%',
  },
  wall_breaker: {
    name: '破壁宗師',
    branch: '破城工兵',
    tier: 2,
    requires: 'siege_craft',
    description: '對城防結構傷害 +35%',
  },
  arsonist: {
    name: '縱火',
    branch: '軍師奇謀',
    tier: 1,
    description: '火攻／火船傷害 +20%',
  },
  clear_sight: {
    name: '明察',
    branch: '軍師奇謀',
    tier: 1,
    description: '被動看破反制率 +10%',
  },
  divine_plan: {
    name: '神算',
    branch: '軍師奇謀',
    tier: 2,
    requires: 'clear_sight',
    description: '奇謀傷害與看破反制率全面強化',
  },
  wave_rider: {
    name: '弄潮',
    branch: '水戰分支',
    tier: 1,
    description: '水戰／渡河／登陸傷害 +12%',
  },
  admiral: {
    name: '水師都督',
    branch: '水戰分支',
    tier: 2,
    requires: 'wave_rider',
    description: '水戰／渡河／登陸傷害 +22%',
  },
};

export const NEMESIS_KIND_LABELS: Record<NemesisKind, string> = {
  historical: '史實宿敵',
  blood_feud: '血海深仇',
  consort_theft: '奪妻之恨',
  cross_gen: '殺父世仇',
  rival: '沙場勁敵',
};

const HISTORICAL_NEMESIS_PAIRS: Array<{
  namesA: string[];
  namesB: string[];
  kind: NemesisKind;
  reason: string;
}> = [
  { namesA: ['成吉思汗', '鐵木真'], namesB: ['札木合'], kind: 'historical', reason: '昔日安達反目成仇' },
  { namesA: ['成吉思汗', '鐵木真'], namesB: ['札蘭丁'], kind: 'blood_feud', reason: '西征滅國・申河死戰' },
  { namesA: ['孟珙'], namesB: ['完顏陳和尚'], kind: 'rival', reason: '宋金名將疆場爭鋒' },
  { namesA: ['腓力二世'], namesB: ['理查一世', '獅心王理查'], kind: 'rival', reason: '英法王座爭衡' },
];

export interface GeneralBattleContribution {
  category: keyof UnitAptitudes;
  rawExp: number;
  attackCount: number;
  chargeCount: number;
  defenseCount: number;
  siegeCount: number;
  tacticCount: number;
  navalCount: number;
  decisiveWin: boolean;
  nemesisBonus?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function nextGrade(cur: AptitudeGrade, exp: number, decisiveWins: number): AptitudeGrade {
  if (cur === 'C' && exp >= MASTERY_THRESHOLDS.B) return 'B';
  if (cur === 'B' && exp >= MASTERY_THRESHOLDS.A) return 'A';
  if (cur === 'A' && exp >= MASTERY_THRESHOLDS.S && decisiveWins >= 1) return 'S';
  return cur;
}

export function ensureCombatMastery(gen: General): GeneralCombatMastery {
  const m = gen.combatMastery;
  return {
    exp: {
      cavalry: m?.exp?.cavalry ?? 0,
      archery: m?.exp?.archery ?? 0,
      infantry: m?.exp?.infantry ?? 0,
      siege: m?.exp?.siege ?? 0,
      naval: m?.exp?.naval ?? 0,
    },
    decisiveWins: m?.decisiveWins ?? 0,
    acquiredTraits: Array.isArray(m?.acquiredTraits) ? [...m!.acquiredTraits] : [],
    statGrowth: {
      leadership: m?.statGrowth?.leadership ?? 0,
      combat: m?.statGrowth?.combat ?? 0,
      intellect: m?.statGrowth?.intellect ?? 0,
    },
    clashesWith: m?.clashesWith ? { ...m.clashesWith } : {},
  };
}

function tryUnlockTrait(
  mastery: GeneralCombatMastery,
  traitId: AcquiredTraitId,
  unlocked: string[],
  genName: string
): boolean {
  if (mastery.acquiredTraits.includes(traitId)) return false;
  if (mastery.acquiredTraits.length >= MAX_ACQUIRED_TRAITS) return false;
  const meta = ACQUIRED_TRAIT_META[traitId];
  if (meta.requires && !mastery.acquiredTraits.includes(meta.requires)) return false;
  mastery.acquiredTraits.push(traitId);
  unlocked.push(`${genName} 習得後天特性「${meta.name}」`);
  return true;
}

function applyMicroStatGrowth(
  gen: General,
  mastery: GeneralCombatMastery,
  stat: 'leadership' | 'combat' | 'intellect',
  statGains: string[]
): General {
  if (mastery.statGrowth[stat] >= MAX_STAT_GROWTH) return gen;
  if (gen[stat] >= 100) return gen;
  mastery.statGrowth[stat] += 1;
  const label = stat === 'leadership' ? '統率' : stat === 'combat' ? '武力' : '智謀';
  statGains.push(`${gen.name} ${label}+1`);
  return { ...gen, [stat]: Math.min(100, gen[stat] + 1) };
}

export function applyBattleMasteryToState(
  state: GameState,
  contributions: Record<string, GeneralBattleContribution>,
  opts?: { isAutoResolve?: boolean }
): {
  state: GameState;
  breakthroughs: string[];
  unlockedTraits: string[];
  statGains: string[];
} {
  const nextGenerals = { ...state.generals };
  const breakthroughs: string[] = [];
  const unlockedTraits: string[] = [];
  const statGains: string[] = [];
  const autoScale = opts?.isAutoResolve ? 0.65 : 1.0;

  for (const [genId, c] of Object.entries(contributions)) {
    const gen = nextGenerals[genId];
    if (!gen || gen.status === 'deceased') continue;

    const mastery = ensureCombatMastery(gen);
    let expGain = Math.round(c.rawExp * autoScale);
    if (c.nemesisBonus) {
      expGain = Math.round(expGain * 1.5);
    }
    const maxCap = MAX_EXP_PER_BATTLE;
    expGain = clamp(expGain, 0, maxCap);

    mastery.exp[c.category] += expGain;
    if (c.decisiveWin) mastery.decisiveWins += 1;

    const prevGrade = gen.aptitudes[c.category];
    const upgraded = nextGrade(prevGrade, mastery.exp[c.category], mastery.decisiveWins);
    let nextGen: General = {
      ...gen,
      aptitudes: upgraded !== prevGrade ? { ...gen.aptitudes, [c.category]: upgraded } : gen.aptitudes,
    };

    if (upgraded !== prevGrade) {
      const catLabel =
        c.category === 'cavalry'
          ? '騎兵'
          : c.category === 'archery'
            ? '弓弩'
            : c.category === 'infantry'
              ? '步兵'
              : c.category === 'siege'
                ? '攻城'
                : '水軍';
      breakthroughs.push(`${gen.name} ${catLabel}適性突破 ${prevGrade}→${upgraded}`);
      nextGen = applyMicroStatGrowth(
        nextGen,
        mastery,
        c.category === 'siege' || c.category === 'naval' ? 'leadership' : 'combat',
        statGains
      );
    } else if (c.decisiveWin && expGain >= 4) {
      nextGen = applyMicroStatGrowth(
        nextGen,
        mastery,
        c.tacticCount > c.attackCount ? 'intellect' : 'leadership',
        statGains
      );
    }

    // 解鎖後天實戰特性（每將上限 3 項，不覆蓋史實特技）
    if (c.chargeCount >= 2 || (c.category === 'cavalry' && mastery.exp.cavalry >= 12)) {
      if (!tryUnlockTrait(mastery, 'rush_cav', unlockedTraits, gen.name) && mastery.exp.cavalry >= 28) {
        tryUnlockTrait(mastery, 'thunder_charge', unlockedTraits, gen.name);
      }
    }
    if (c.attackCount >= 3 || (c.category === 'infantry' && mastery.exp.infantry >= 16)) {
      if (!tryUnlockTrait(mastery, 'valiant', unlockedTraits, gen.name) && mastery.decisiveWins >= 2) {
        tryUnlockTrait(mastery, 'peerless', unlockedTraits, gen.name);
      }
    }
    if (c.defenseCount >= 2) {
      if (!tryUnlockTrait(mastery, 'fortify', unlockedTraits, gen.name) && c.defenseCount >= 4) {
        tryUnlockTrait(mastery, 'immovable', unlockedTraits, gen.name);
      }
    }
    if (c.siegeCount >= 1 || mastery.exp.siege >= 12) {
      if (!tryUnlockTrait(mastery, 'siege_craft', unlockedTraits, gen.name) && mastery.exp.siege >= 28) {
        tryUnlockTrait(mastery, 'wall_breaker', unlockedTraits, gen.name);
      }
    }
    if (c.tacticCount >= 1) {
      if (mastery.acquiredTraits.includes('clear_sight') && c.tacticCount >= 2) {
        tryUnlockTrait(mastery, 'divine_plan', unlockedTraits, gen.name);
      } else if (gen.intellect >= 75) {
        tryUnlockTrait(mastery, 'clear_sight', unlockedTraits, gen.name);
      } else {
        tryUnlockTrait(mastery, 'arsonist', unlockedTraits, gen.name);
      }
    }
    if (c.navalCount >= 1 || mastery.exp.naval >= 10) {
      if (!tryUnlockTrait(mastery, 'wave_rider', unlockedTraits, gen.name) && mastery.exp.naval >= 24) {
        tryUnlockTrait(mastery, 'admiral', unlockedTraits, gen.name);
      }
    }

    nextGenerals[genId] = { ...nextGen, combatMastery: mastery };
  }

  return {
    state: { ...state, generals: nextGenerals },
    breakthroughs,
    unlockedTraits,
    statGains,
  };
}

/* ------------------------------------------------------------------ */
/* 宿敵仇恨與宿命對決                                                  */
/* ------------------------------------------------------------------ */

const NEMESIS_SEVERITY: Record<NemesisKind, number> = {
  rival: 1,
  historical: 2,
  consort_theft: 3,
  blood_feud: 4,
  cross_gen: 5,
};

export function addNemesisRecord(
  generals: Record<string, General>,
  genId: string,
  targetId: string,
  kind: NemesisKind,
  reason: string,
  year: number
): Record<string, General> {
  if (genId === targetId) return generals;
  const gen = generals[genId];
  if (!gen || !generals[targetId]) return generals;

  const existing = gen.nemeses ? [...gen.nemeses] : [];
  const idx = existing.findIndex((n) => n.targetGeneralId === targetId);
  if (idx >= 0) {
    const cur = existing[idx];
    if (NEMESIS_SEVERITY[kind] >= NEMESIS_SEVERITY[cur.kind]) {
      existing[idx] = {
        ...cur,
        kind,
        intensity: Math.min(100, Math.max(cur.intensity, NEMESIS_SEVERITY[kind] * 20)),
        reason,
        reconciled: false,
      };
    }
  } else {
    if (existing.length >= MAX_NEMESES) {
      // 若已達上限 3 名，取代最弱的一名非血海世仇
      existing.sort((a, b) => NEMESIS_SEVERITY[a.kind] - NEMESIS_SEVERITY[b.kind]);
      if (NEMESIS_SEVERITY[kind] <= NEMESIS_SEVERITY[existing[0].kind]) {
        return generals;
      }
      existing.shift();
    }
    existing.push({
      targetGeneralId: targetId,
      kind,
      intensity: NEMESIS_SEVERITY[kind] * 20,
      reason,
      formedYear: year,
    });
  }

  return {
    ...generals,
    [genId]: { ...gen, nemeses: existing },
  };
}

export function seedHistoricalNemeses(
  generals: Record<string, General>,
  year: number
): Record<string, General> {
  let next = generals;
  const values = Object.values(generals);
  for (const pair of HISTORICAL_NEMESIS_PAIRS) {
    const genA = values.find((g) => pair.namesA.includes(g.name));
    const genB = values.find((g) => pair.namesB.includes(g.name));
    if (!genA || !genB) continue;
    next = addNemesisRecord(next, genA.id, genB.id, pair.kind, pair.reason, year);
    next = addNemesisRecord(next, genB.id, genA.id, pair.kind, pair.reason, year);
  }
  return next;
}

export function recordGeneralExecutionFeud(
  state: GameState,
  executedGeneralId: string,
  executorFactionId: string
): GameState {
  const executed = state.generals[executedGeneralId];
  const executorRuler = Object.values(state.generals).find(
    (g) => g.factionId === executorFactionId && g.isRuler && g.status !== 'deceased'
  );
  if (!executed || !executorRuler) return state;

  let nextGenerals = state.generals;
  // 跨代世仇：所有在世子嗣自動繼承殺父之仇
  for (const g of Object.values(nextGenerals)) {
    if (g.fatherId === executedGeneralId && g.status !== 'deceased') {
      nextGenerals = addNemesisRecord(
        nextGenerals,
        g.id,
        executorRuler.id,
        'cross_gen',
        `殺父之仇（${executed.name}遭處決）`,
        state.year
      );
    }
  }
  // 原勢力在世君主記血海深仇
  const victimRuler = executed.factionId
    ? Object.values(nextGenerals).find(
        (g) => g.factionId === executed.factionId && g.isRuler && g.status !== 'deceased' && g.id !== executed.id
      )
    : undefined;
  if (victimRuler) {
    nextGenerals = addNemesisRecord(
      nextGenerals,
      victimRuler.id,
      executorRuler.id,
      'blood_feud',
      `部將「${executed.name}」遭斬首`,
      state.year
    );
  }
  return { ...state, generals: nextGenerals };
}

export function recordConsortTheftFeud(
  state: GameState,
  victimGeneralId: string,
  thiefGeneralId: string
): GameState {
  const victim = state.generals[victimGeneralId];
  const thief = state.generals[thiefGeneralId];
  if (!victim || !thief || victim.id === thief.id) return state;
  return {
    ...state,
    generals: addNemesisRecord(
      state.generals,
      victimGeneralId,
      thiefGeneralId,
      'consort_theft',
      '戰場奪納配偶之恨',
      state.year
    ),
  };
}

export function recordBattleClashRivalry(
  state: GameState,
  pairs: Array<[string, string]>
): { state: GameState; notes: string[] } {
  let nextGenerals = { ...state.generals };
  const notes: string[] = [];

  for (const [aId, bId] of pairs) {
    const a = nextGenerals[aId];
    const b = nextGenerals[bId];
    if (!a || !b || a.status === 'deceased' || b.status === 'deceased' || aId === bId) continue;

    const mA = ensureCombatMastery(a);
    const mB = ensureCombatMastery(b);
    mA.clashesWith[bId] = (mA.clashesWith[bId] ?? 0) + 1;
    mB.clashesWith[aId] = (mB.clashesWith[aId] ?? 0) + 1;
    nextGenerals[aId] = { ...a, combatMastery: mA };
    nextGenerals[bId] = { ...b, combatMastery: mB };

    if (mA.clashesWith[bId] >= 2) {
      const hadA = a.nemeses?.some((n) => n.targetGeneralId === bId);
      nextGenerals = addNemesisRecord(nextGenerals, aId, bId, 'rival', '沙場數度交手・棋逢對手', state.year);
      nextGenerals = addNemesisRecord(nextGenerals, bId, aId, 'rival', '沙場數度交手・棋逢對手', state.year);
      if (!hadA) notes.push(`「${a.name}」與「${b.name}」結為沙場勁敵！`);
    }
  }
  return { state: { ...state, generals: nextGenerals }, notes };
}

export function reconcileNemesisOnRecruit(
  state: GameState,
  recruitedGeneralId: string,
  newFactionId: string
): { state: GameState; notes: string[] } {
  const recruited = state.generals[recruitedGeneralId];
  if (!recruited) return { state, notes: [] };

  const nextGenerals = { ...state.generals };
  const notes: string[] = [];
  const ownNemeses = recruited.nemeses ? [...recruited.nemeses] : [];
  let changed = false;

  for (let i = 0; i < ownNemeses.length; i++) {
    const rec = ownNemeses[i];
    const target = nextGenerals[rec.targetGeneralId];
    if (!target || target.factionId !== newFactionId || rec.reconciled) continue;
    ownNemeses[i] = { ...rec, reconciled: true };
    changed = true;
    notes.push(`「${recruited.name}」與宿敵「${target.name}」化敵為友（不打不相識）！`);
    if (target.nemeses) {
      nextGenerals[target.id] = {
        ...target,
        nemeses: target.nemeses.map((n) =>
          n.targetGeneralId === recruitedGeneralId ? { ...n, reconciled: true } : n
        ),
      };
    }
  }
  if (changed) {
    nextGenerals[recruitedGeneralId] = { ...recruited, nemeses: ownNemeses };
  }
  return { state: { ...state, generals: nextGenerals }, notes };
}

/* ------------------------------------------------------------------ */
/* 每半月回合維護：傷兵康復、對峙鎖定與糧草消耗、重創解除              */
/* ------------------------------------------------------------------ */

export function processWarProgressionTurn(state: GameState): GameState {
  const nextUnits = { ...state.units };
  const nextCities = { ...state.cities };
  const nextFactions = { ...state.factions };
  const nextLogs: LogEntry[] = [...state.logs];
  const nextLocked: Record<string, LockedEngagement> = { ...(state.lockedEngagements ?? {}) };

  // 1. 傷兵城內／鄰城康復（每半月 25%–40%）＆ 重創狀態到期清除
  for (const [uid, unit] of Object.entries(nextUnits)) {
    let cur = unit;
    if (cur.shakenUntilTurn && state.turn >= cur.shakenUntilTurn) {
      cur = { ...cur, shakenUntilTurn: undefined };
    }
    if (cur.armyCorps && cur.armyCorps.divisions.some((d) => d.wounded > 0)) {
      const friendlyCity = Object.values(nextCities)
        .filter((c) => c.factionId === cur.factionId && hexDistance(c, cur) <= 1)
        .sort((a, b) => hexDistance(a, cur) - hexDistance(b, cur))[0];
      if (friendlyCity) {
        const cultureBonuses = getFactionCultureBonuses(state, cur.factionId);
        const rate = clamp(
          0.25 +
            (friendlyCity.scale - 1) * 0.03 +
            cultureBonuses.woundedRecoveryBonusPct / 100,
          0.25,
          0.48
        );
        let overflowToWarehouse = 0;
        const nextDivs = cur.armyCorps.divisions.map((div) => {
          if (div.wounded <= 0) return div;
          const healed = Math.max(1, Math.round(div.wounded * rate));
          const actualHealed = Math.min(div.wounded, healed);
          const room = Math.max(0, div.maxSoldiers - div.soldiers);
          const toDiv = Math.min(room, actualHealed);
          overflowToWarehouse += actualHealed - toDiv;
          return {
            ...div,
            soldiers: div.soldiers + toDiv,
            wounded: Math.max(0, div.wounded - actualHealed),
          };
        });
        cur = {
          ...cur,
          strength: nextDivs.reduce((s, d) => s + d.soldiers, 0),
          armyCorps: { ...cur.armyCorps, divisions: nextDivs },
        };
        if (overflowToWarehouse > 0) {
          const wh = ensureCityWarehouse(friendlyCity);
          nextCities[friendlyCity.id] = {
            ...friendlyCity,
            warehouse: { ...wh, soldiers: wh.soldiers + overflowToWarehouse },
          };
        }
      }
    }
    nextUnits[uid] = cur;
  }

  // 2. 跨回合對峙鎖定維護：雙方仍駐留則持續鎖定與耗糧，否則自動解除
  for (const [engId, eng] of Object.entries(nextLocked)) {
    const atkUnits = Object.values(nextUnits).filter(
      (u) => u.lockedEngagementId === engId && u.factionId === eng.attackerFactionId
    );
    const defUnits = Object.values(nextUnits).filter(
      (u) => u.lockedEngagementId === engId && u.factionId === eng.defenderFactionId
    );
    if (atkUnits.length === 0 || defUnits.length === 0) {
      for (const u of [...atkUnits, ...defUnits]) {
        nextUnits[u.id] = { ...u, lockedEngagementId: null };
      }
      delete nextLocked[engId];
      continue;
    }

    // 對峙消耗糧草（雙方各扣 3% 總兵力糧草）
    for (const [fid, list] of [
      [eng.attackerFactionId, atkUnits],
      [eng.defenderFactionId, defUnits],
    ] as const) {
      const f = nextFactions[fid];
      if (!f) continue;
      const total = list.reduce((s, u) => s + u.strength, 0);
      const upkeep = Math.min(f.food, Math.round(total * 0.03));
      nextFactions[fid] = { ...f, food: Math.max(0, f.food - upkeep) };
      for (const u of list) {
        nextUnits[u.id] = { ...u, ap: 0 };
      }
    }
    nextLogs.unshift({
      id: `w4_lock_${Date.now()}_${engId}`,
      year: state.year,
      season: state.season,
      text: `前線對峙持續中（階段 ${eng.stage}），雙方部隊持續消耗糧草。`,
      type: 'info',
    });
  }

  return {
    ...state,
    units: nextUnits,
    cities: nextCities,
    factions: nextFactions,
    lockedEngagements: nextLocked,
    logs: nextLogs.slice(0, 120),
  };
}
