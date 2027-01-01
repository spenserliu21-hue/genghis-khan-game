import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Building2,
  ClipboardList,
  Crown,
  Gift,
  Search,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { CULTURES, UNIT_COSTS } from '../data/cultures';
import { SPECIALTIES } from '../data/trade';
import { CULTURE_NODE_ORDER } from '../data/cultureTree';
import { getFactionCulturePoints, getFactionUnlockedNodes } from '../engine/cultureTree';
import {
  calculateCityPreview,
  getEffectiveGeneralStats,
  getFactionAvailableTreasures,
  getRelation,
  isGeneralBusy,
  REWARD_GOLD_COST,
  WANDERING_RECRUIT_COST,
} from '../engine/gameEngine';
import { ensureCityWarehouse } from '../engine/militaryLogistics';
import type { GameState } from '../types/game';
import { isLoyaltyExempt, RELATION_STATUS_LABELS } from '../types/game';
import { GeneralDetailModal } from './GeneralDetailModal';
import { FactionColorButton } from './FactionColorButton';
import { assetUrl } from '../utils/assetPath';

interface IntelligenceModalProps {
  state: GameState;
  onRewardGold: (generalId: string) => void;
  onBestowTreasure: (generalId: string, treasureId: string) => void;
  onRecruitWandering: (generalId: string) => void;
  onChangeFactionColor?: (factionId: string, color: string, accentColor?: string) => void;
  onFocusHex: (col: number, row: number) => void;
  onClose: () => void;
}

type IntelTab = 'generals' | 'cities' | 'factions' | 'units' | 'treasures';
type SortDir = 'asc' | 'desc';

type GenStatusFilter = 'mine' | 'all_active' | 'wandering' | 'unborn' | 'deceased' | 'all';
type GenSortKey =
  | 'name'
  | 'faction'
  | 'city'
  | 'age'
  | 'leadership'
  | 'combat'
  | 'intellect'
  | 'politics'
  | 'total'
  | 'loyalty';

type CitySortKey =
  | 'name'
  | 'faction'
  | 'culture'
  | 'scale'
  | 'population'
  | 'generals'
  | 'loyalty'
  | 'defense'
  | 'soldiers'
  | 'horses'
  | 'bows'
  | 'elephants'
  | 'siegeEngines'
  | 'warships'
  | 'goldIncome'
  | 'foodIncome';

type FactionSortKey =
  | 'name'
  | 'cities'
  | 'population'
  | 'generals'
  | 'units'
  | 'caravans'
  | 'gold'
  | 'food'
  | 'goldIncome'
  | 'foodIncome'
  | 'cultureNodes'
  | 'prestige'
  | 'relation';

type UnitSortKey = 'name' | 'faction' | 'type' | 'strength' | 'attack' | 'defense' | 'ap';
type TreasureSortKey = 'grade' | 'name' | 'category' | 'loyaltyBonus';

const GRADE_RANK = { S: 3, A: 2, B: 1 };

export const IntelligenceModal: React.FC<IntelligenceModalProps> = ({
  state,
  onRewardGold,
  onBestowTreasure,
  onRecruitWandering,
  onChangeFactionColor,
  onFocusHex,
  onClose,
}) => {
  const [tab, setTab] = useState<IntelTab>('generals');
  const [query, setQuery] = useState('');
  const [factionFilter, setFactionFilter] = useState<string>('all');

  // Generals state
  const [genStatus, setGenStatus] = useState<GenStatusFilter>('mine');
  const [genSortKey, setGenSortKey] = useState<GenSortKey>('total');
  const [genSortDir, setGenSortDir] = useState<SortDir>('desc');
  const [pickedTreasureByGen, setPickedTreasureByGen] = useState<Record<string, string>>({});
  const [selectedGeneralId, setSelectedGeneralId] = useState<string | null>(null);

  // Cities state
  const [citySortKey, setCitySortKey] = useState<CitySortKey>('population');
  const [citySortDir, setCitySortDir] = useState<SortDir>('desc');

  // Factions state
  const [factionSortKey, setFactionSortKey] = useState<FactionSortKey>('cities');
  const [factionSortDir, setFactionSortDir] = useState<SortDir>('desc');
  const [showEliminatedFactions, setShowEliminatedFactions] = useState(false);

  // Units state
  const [unitOnlyMine, setUnitOnlyMine] = useState(false);
  const [unitSortKey, setUnitSortKey] = useState<UnitSortKey>('strength');
  const [unitSortDir, setUnitSortDir] = useState<SortDir>('desc');

  // Treasures state
  const [trSortKey, setTrSortKey] = useState<TreasureSortKey>('grade');
  const [trSortDir, setTrSortDir] = useState<SortDir>('desc');

  const playerCityIds = useMemo(
    () =>
      new Set(
        Object.values(state.cities)
          .filter((c) => c.factionId === state.playerFactionId)
          .map((c) => c.id)
      ),
    [state.cities, state.playerFactionId]
  );

  const vaultTreasures = useMemo(
    () =>
      getFactionAvailableTreasures(state, state.playerFactionId).filter((t) => !t.holderGeneralId),
    [state, state.playerFactionId]
  );

  const toggleSort = <T extends string>(
    currentKey: T,
    currentDir: SortDir,
    nextKey: T,
    setKey: (k: T) => void,
    setDir: (d: SortDir) => void,
    defaultDir: SortDir = 'desc'
  ) => {
    if (currentKey === nextKey) {
      setDir(currentDir === 'desc' ? 'asc' : 'desc');
    } else {
      setKey(nextKey);
      setDir(defaultDir);
    }
  };

  const renderSortIcon = (active: boolean, dir: SortDir) => {
    if (!active) return null;
    return dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />;
  };

  // --- Generals rows ---
  const generalRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = Object.values(state.generals)
      .filter((g) => {
        if (genStatus === 'mine') return g.status === 'active' && g.factionId === state.playerFactionId;
        if (genStatus === 'all_active') return g.status === 'active';
        if (genStatus === 'wandering') return g.status === 'wandering';
        if (genStatus === 'unborn') return g.status === 'unborn';
        if (genStatus === 'deceased') return g.status === 'deceased';
        return true;
      })
      .filter((g) => {
        if (factionFilter === 'all') return true;
        if (factionFilter === 'none') return !g.factionId;
        return g.factionId === factionFilter;
      })
      .filter((g) => {
        if (!q) return true;
        return (
          g.name.toLowerCase().includes(q) ||
          g.title.toLowerCase().includes(q) ||
          g.traits.some((t) => t.toLowerCase().includes(q)) ||
          (state.cities[g.cityId]?.name ?? '').toLowerCase().includes(q)
        );
      })
      .map((g) => {
        const eff = getEffectiveGeneralStats(state, g);
        const total = eff.leadership + eff.combat + eff.intellect + eff.politics;
        const factionName = g.factionId ? state.factions[g.factionId]?.name ?? '' : '在野';
        const city = state.cities[g.cityId];
        const age = state.year - g.birthYear;
        return { g, eff, total, factionName, city, age };
      });

    const mult = genSortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      switch (genSortKey) {
        case 'name':
          return a.g.name.localeCompare(b.g.name, 'zh-Hant') * mult;
        case 'faction':
          return a.factionName.localeCompare(b.factionName, 'zh-Hant') * mult;
        case 'city':
          return (a.city?.name ?? '').localeCompare(b.city?.name ?? '', 'zh-Hant') * mult;
        case 'age':
          return (a.age - b.age) * mult;
        case 'leadership':
          return (a.eff.leadership - b.eff.leadership) * mult;
        case 'combat':
          return (a.eff.combat - b.eff.combat) * mult;
        case 'intellect':
          return (a.eff.intellect - b.eff.intellect) * mult;
        case 'politics':
          return (a.eff.politics - b.eff.politics) * mult;
        case 'loyalty':
          return (a.g.loyalty - b.g.loyalty) * mult;
        case 'total':
        default:
          return (a.total - b.total) * mult;
      }
    });
    return rows;
  }, [state, genStatus, factionFilter, query, genSortKey, genSortDir]);

  // --- Cities rows ---
  const cityRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const generalStatsByCity = new Map<string, { total: number; idle: number }>();
    for (const g of Object.values(state.generals)) {
      if (
        g.status === 'active' &&
        Boolean(g.cityId) &&
        g.factionId === state.cities[g.cityId]?.factionId
      ) {
        const entry = generalStatsByCity.get(g.cityId) ?? { total: 0, idle: 0 };
        entry.total += 1;
        if (!isGeneralBusy(state, g.id)) {
          entry.idle += 1;
        }
        generalStatsByCity.set(g.cityId, entry);
      }
    }
    const rows = Object.values(state.cities)
      .filter((c) => (factionFilter === 'all' ? true : c.factionId === factionFilter))
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          (state.factions[c.factionId]?.name ?? '').toLowerCase().includes(q) ||
          (SPECIALTIES[c.specialtyId]?.name ?? '').toLowerCase().includes(q)
        );
      })
      .map((city) => {
        const preview = calculateCityPreview(state, city.id);
        const faction = state.factions[city.factionId];
        const gov = city.governorGeneralId ? state.generals[city.governorGeneralId] : null;
        const stats = generalStatsByCity.get(city.id);
        const wh = ensureCityWarehouse(city);
        return {
          city,
          preview,
          faction,
          gov,
          wh,
          generalCount: stats?.total ?? 0,
          idleGeneralCount: stats?.idle ?? 0,
        };
      });

    const mult = citySortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      switch (citySortKey) {
        case 'name':
          return a.city.name.localeCompare(b.city.name, 'zh-Hant') * mult;
        case 'faction':
          return (a.faction?.name ?? '').localeCompare(b.faction?.name ?? '', 'zh-Hant') * mult;
        case 'culture':
          return CULTURES[a.city.culture].shortName.localeCompare(CULTURES[b.city.culture].shortName, 'zh-Hant') * mult;
        case 'scale':
          return (a.city.scale - b.city.scale) * mult;
        case 'population':
          return (a.city.population - b.city.population) * mult;
        case 'generals':
          return (a.generalCount - b.generalCount) * mult;
        case 'loyalty':
          return (a.city.loyalty - b.city.loyalty) * mult;
        case 'defense':
          return (a.city.defense - b.city.defense) * mult;
        case 'soldiers':
          return (a.wh.soldiers - b.wh.soldiers) * mult;
        case 'horses':
          return (a.wh.horses - b.wh.horses) * mult;
        case 'bows':
          return (a.wh.bows - b.wh.bows) * mult;
        case 'elephants':
          return (a.wh.elephants - b.wh.elephants) * mult;
        case 'siegeEngines':
          return (a.wh.siegeEngines - b.wh.siegeEngines) * mult;
        case 'warships':
          return (a.wh.warships - b.wh.warships) * mult;
        case 'goldIncome':
          return (a.preview.goldIncome - b.preview.goldIncome) * mult;
        case 'foodIncome':
          return (a.preview.foodIncome - b.preview.foodIncome) * mult;
      }
    });
    return rows;
  }, [state, factionFilter, query, citySortKey, citySortDir]);

  // --- Factions rows ---
  const factionRows = useMemo(() => {
    const rows = Object.values(state.factions).map((f) => {
      const fCities = Object.values(state.cities).filter((c) => c.factionId === f.id);
      const population = fCities.reduce((s, c) => s + c.population, 0);
      let goldIncome = 0;
      let foodIncome = 0;
      for (const c of fCities) {
        const pv = calculateCityPreview(state, c.id);
        goldIncome += pv.goldIncome;
        foodIncome += pv.foodIncome;
      }
      const generals = Object.values(state.generals).filter(
        (g) => g.factionId === f.id && g.status === 'active'
      ).length;
      const units = Object.values(state.units).filter((u) => u.factionId === f.id).length;
      const caravans = Object.values(state.caravans).filter((c) => c.factionId === f.id).length;
      const unlockedCount = getFactionUnlockedNodes(state, f.id).size;
      const culturePoints = getFactionCulturePoints(state, f.id);
      // Phase 3C-1：與玩家的關係值／狀態（玩家本國記 null）。
      const relation =
        f.id === state.playerFactionId
          ? null
          : getRelation(state, state.playerFactionId, f.id);
      return { f, cityCount: fCities.length, population, generals, units, caravans, goldIncome, foodIncome, unlockedCount, culturePoints, relation };
    });

    const mult = factionSortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      switch (factionSortKey) {
        case 'name':
          return a.f.name.localeCompare(b.f.name, 'zh-Hant') * mult;
        case 'relation':
          return ((a.relation?.value ?? 0) - (b.relation?.value ?? 0)) * mult;
        case 'cities':
          return (a.cityCount - b.cityCount) * mult;
        case 'population':
          return (a.population - b.population) * mult;
        case 'generals':
          return (a.generals - b.generals) * mult;
        case 'units':
          return (a.units - b.units) * mult;
        case 'caravans':
          return (a.caravans - b.caravans) * mult;
        case 'gold':
          return (a.f.gold - b.f.gold) * mult;
        case 'food':
          return (a.f.food - b.f.food) * mult;
        case 'goldIncome':
          return (a.goldIncome - b.goldIncome) * mult;
        case 'foodIncome':
          return (a.foodIncome - b.foodIncome) * mult;
        case 'cultureNodes':
          return ((a.unlockedCount - b.unlockedCount) || (a.culturePoints - b.culturePoints)) * mult;
        case 'prestige':
          return ((a.f.prestige ?? 50) - (b.f.prestige ?? 50)) * mult;
      }
    });
    return rows;
  }, [state, factionSortKey, factionSortDir]);

  const activeFactionCount = useMemo(
    () => factionRows.filter((r) => r.cityCount > 0).length,
    [factionRows]
  );
  const eliminatedFactionCount = factionRows.length - activeFactionCount;
  const visibleFactionRows = useMemo(
    () => (showEliminatedFactions ? factionRows : factionRows.filter((r) => r.cityCount > 0)),
    [factionRows, showEliminatedFactions]
  );

  // --- Units rows ---
  const unitRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = Object.values(state.units)
      .filter((u) => (unitOnlyMine ? u.factionId === state.playerFactionId : true))
      .filter((u) => (factionFilter === 'all' ? true : u.factionId === factionFilter))
      .filter((u) => {
        if (!q) return true;
        return (
          u.name.toLowerCase().includes(q) ||
          UNIT_COSTS[u.type].label.toLowerCase().includes(q) ||
          (state.factions[u.factionId]?.name ?? '').toLowerCase().includes(q)
        );
      })
      .map((u) => ({ u, spec: UNIT_COSTS[u.type], faction: state.factions[u.factionId] }));

    const mult = unitSortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      switch (unitSortKey) {
        case 'name':
          return a.u.name.localeCompare(b.u.name, 'zh-Hant') * mult;
        case 'faction':
          return (a.faction?.name ?? '').localeCompare(b.faction?.name ?? '', 'zh-Hant') * mult;
        case 'type':
          return a.spec.label.localeCompare(b.spec.label, 'zh-Hant') * mult;
        case 'strength':
          return (a.u.strength - b.u.strength) * mult;
        case 'attack':
          return (a.spec.attack - b.spec.attack) * mult;
        case 'defense':
          return (a.spec.defense - b.spec.defense) * mult;
        case 'ap':
          return (a.u.ap - b.u.ap) * mult;
      }
    });
    return rows;
  }, [state, unitOnlyMine, factionFilter, query, unitSortKey, unitSortDir]);

  // --- Treasures rows ---
  const treasureRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = Object.values(state.treasures ?? {})
      .filter((tr) => {
        if (!q) return true;
        const holderName = tr.ownerGeneralId ? state.generals[tr.ownerGeneralId]?.name ?? '' : '';
        return (
          tr.name.toLowerCase().includes(q) ||
          tr.category.toLowerCase().includes(q) ||
          tr.effectSummary.toLowerCase().includes(q) ||
          holderName.toLowerCase().includes(q)
        );
      })
      .map((tr) => {
        const holder = tr.ownerGeneralId ? state.generals[tr.ownerGeneralId] : null;
        const city = tr.cityId ? state.cities[tr.cityId] : null;
        return { tr, holder, city };
      });

    const mult = trSortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      switch (trSortKey) {
        case 'grade':
          return (GRADE_RANK[a.tr.grade] - GRADE_RANK[b.tr.grade]) * mult;
        case 'name':
          return a.tr.name.localeCompare(b.tr.name, 'zh-Hant') * mult;
        case 'category':
          return a.tr.category.localeCompare(b.tr.category, 'zh-Hant') * mult;
        case 'loyaltyBonus':
          return (a.tr.loyaltyBonus - b.tr.loyaltyBonus) * mult;
      }
    });
    return rows;
  }, [state, query, trSortKey, trSortDir]);

  const advisorId = state.factions[state.playerFactionId]?.advisorGeneralId ?? null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-intel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ClipboardList size={18} color="#f0c067" />
            <span>歐亞霸業・情報總覽（點擊表頭欄位即可依數字／名稱升降冪排序）</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="sub-tabs sub-tabs-5" style={{ padding: '0 18px', marginTop: 10 }}>
          <button type="button" className={`sub-tab ${tab === 'generals' ? 'active' : ''}`} onClick={() => setTab('generals')}>
            <Users size={13} /> 武將情報 ({Object.keys(state.generals).length})
          </button>
          <button type="button" className={`sub-tab ${tab === 'cities' ? 'active' : ''}`} onClick={() => setTab('cities')}>
            <Building2 size={13} /> 都市情報 ({Object.keys(state.cities).length})
          </button>
          <button type="button" className={`sub-tab ${tab === 'factions' ? 'active' : ''}`} onClick={() => setTab('factions')}>
            <Crown size={13} /> 勢力排行 ({activeFactionCount})
          </button>
          <button type="button" className={`sub-tab ${tab === 'units' ? 'active' : ''}`} onClick={() => setTab('units')}>
            <Shield size={13} /> 部隊軍團 ({Object.keys(state.units).length})
          </button>
          <button type="button" className={`sub-tab ${tab === 'treasures' ? 'active' : ''}`} onClick={() => setTab('treasures')}>
            <Award size={13} /> 歷史寶物 ({Object.keys(state.treasures ?? {}).length})
          </button>
        </div>

        {/* Filter & Quick Sort Toolbar */}
        <div className="intel-toolbar">
          {tab === 'generals' && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(
                [
                  ['mine', '我方現役'],
                  ['all_active', '全現役'],
                  ['wandering', '在野'],
                  ['unborn', '子嗣'],
                  ['deceased', '已故'],
                  ['all', '全部'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`btn btn-sm btn-xs ${genStatus === id ? 'btn-primary' : ''}`}
                  onClick={() => setGenStatus(id)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-sm btn-xs"
                style={{ borderColor: '#f0c067', color: '#ffe078' }}
                onClick={() => {
                  setGenStatus('mine');
                  setGenSortKey('loyalty');
                  setGenSortDir('asc');
                }}
                title="切換為我方現役並依忠誠度由低至高排序，方便賞賜！"
              >
                <Gift size={11} /> 低忠優先（賞賜用）
              </button>
            </div>
          )}

          {tab === 'factions' && eliminatedFactionCount > 0 && (
            <button
              type="button"
              className={`btn btn-sm btn-xs ${showEliminatedFactions ? 'btn-primary' : ''}`}
              onClick={() => setShowEliminatedFactions((v) => !v)}
            >
              {showEliminatedFactions
                ? `隱藏已滅亡勢力（${eliminatedFactionCount}）`
                : `顯示已滅亡勢力（${eliminatedFactionCount}）`}
            </button>
          )}

          {tab === 'units' && (
            <button
              type="button"
              className={`btn btn-sm btn-xs ${unitOnlyMine ? 'btn-primary' : ''}`}
              onClick={() => setUnitOnlyMine((v) => !v)}
            >
              {unitOnlyMine ? '目前：僅我方部隊' : '顯示：全歐亞部隊'}
            </button>
          )}

          {tab !== 'factions' && tab !== 'treasures' && (
            <select
              className="input-field input-xs"
              value={factionFilter}
              onChange={(e) => setFactionFilter(e.target.value)}
            >
              <option value="all">全部勢力</option>
              <option value={state.playerFactionId}>僅我方勢力</option>
              {tab === 'generals' && <option value="none">在野／無勢力</option>}
              {Object.values(state.factions)
                .filter((f) => f.id !== state.playerFactionId)
                .map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
            </select>
          )}

          {tab !== 'factions' && (
            <div style={{ position: 'relative', flex: 1, minWidth: 160 }}>
              <Search size={13} style={{ position: 'absolute', left: 8, top: 6, color: '#9c8a6e' }} />
              <input
                className="input-field input-xs"
                style={{ width: '100%', paddingLeft: 26 }}
                placeholder="搜尋關鍵字..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="modal-body" style={{ padding: '8px 18px 16px', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div className="intel-table-wrap">
            {tab === 'generals' && (
              <table className="intel-table">
                <thead>
                  <tr>
                    <th className={`th-sortable sticky-col ${genSortKey === 'name' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'name', setGenSortKey, setGenSortDir, 'asc')}>
                      姓名 {renderSortIcon(genSortKey === 'name', genSortDir)}
                    </th>
                    <th className={`th-sortable ${genSortKey === 'faction' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'faction', setGenSortKey, setGenSortDir, 'asc')}>
                      勢力 {renderSortIcon(genSortKey === 'faction', genSortDir)}
                    </th>
                    <th className={`th-sortable ${genSortKey === 'city' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'city', setGenSortKey, setGenSortDir, 'asc')}>
                      駐城 {renderSortIcon(genSortKey === 'city', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'age' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'age', setGenSortKey, setGenSortDir)}>
                      年齡 {renderSortIcon(genSortKey === 'age', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'leadership' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'leadership', setGenSortKey, setGenSortDir)}>
                      統率 {renderSortIcon(genSortKey === 'leadership', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'combat' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'combat', setGenSortKey, setGenSortDir)}>
                      武勇 {renderSortIcon(genSortKey === 'combat', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'intellect' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'intellect', setGenSortKey, setGenSortDir)}>
                      智略 {renderSortIcon(genSortKey === 'intellect', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'politics' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'politics', setGenSortKey, setGenSortDir)}>
                      政治 {renderSortIcon(genSortKey === 'politics', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'total' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'total', setGenSortKey, setGenSortDir)}>
                      總合 {renderSortIcon(genSortKey === 'total', genSortDir)}
                    </th>
                    <th className={`num th-sortable ${genSortKey === 'loyalty' ? 'is-sorted' : ''}`} onClick={() => toggleSort(genSortKey, genSortDir, 'loyalty', setGenSortKey, setGenSortDir, 'asc')}>
                      忠誠 {renderSortIcon(genSortKey === 'loyalty', genSortDir)}
                    </th>
                    <th>特技</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {generalRows.map(({ g, eff, total, factionName, city, age }) => {
                    const isMineActive = g.status === 'active' && g.factionId === state.playerFactionId;
                    const canRecruit = g.status === 'wandering' && playerCityIds.has(g.cityId);
                    const isGov = Boolean(city && city.governorGeneralId === g.id);
                    const isAdv = advisorId === g.id;
                    const pickedTr = pickedTreasureByGen[g.id] ?? vaultTreasures[0]?.id ?? '';
                    const lowLoyalty = !isLoyaltyExempt(g) && g.loyalty < 80;
                    return (
                      <tr
                        key={g.id}
                        className="is-clickable"
                        title={`點擊查看「${g.name}」完整生平列傳與詳細資料`}
                        onClick={() => setSelectedGeneralId(g.id)}
                      >
                        <td className="sticky-col">
                          <div className="intel-name-cell">
                            <img
                              src={g.portraitUrl}
                              alt={g.name}
                              className="intel-mini-avatar"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                              }}
                            />
                            <button
                              type="button"
                              className="intel-link-btn intel-name-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedGeneralId(g.id);
                              }}
                            >
                              {g.isRuler ? '👑' : ''}{g.name}
                              {isGov && <span className="role-badge role-gov">太守</span>}
                              {isAdv && <span className="role-badge role-adv">軍師</span>}
                            </button>
                          </div>
                        </td>
                        <td>{factionName}</td>
                        <td>
                          {city ? (
                            <button
                              type="button"
                              className="intel-link-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFocusHex(city.col, city.row);
                                onClose();
                              }}
                            >
                              {city.name}
                            </button>
                          ) : '-'}
                        </td>
                        <td className="num">{age >= 0 ? age : `${g.birthYear}生`}</td>
                        <td className="num">{eff.leadership}{eff.bonus.leadership > 0 ? <em className="stat-up">+{eff.bonus.leadership}</em> : null}</td>
                        <td className="num">{eff.combat}{eff.bonus.combat > 0 ? <em className="stat-up">+{eff.bonus.combat}</em> : null}</td>
                        <td className="num">{eff.intellect}{eff.bonus.intellect > 0 ? <em className="stat-up">+{eff.bonus.intellect}</em> : null}</td>
                        <td className="num">{eff.politics}{eff.bonus.politics > 0 ? <em className="stat-up">+{eff.bonus.politics}</em> : null}</td>
                        <td className="num" style={{ color: '#f7db8e', fontWeight: 700 }}>{total}</td>
                        <td className="num" style={{ color: lowLoyalty ? '#f59c8f' : '#9be8bd', fontWeight: 700 }}>
                          {/* Phase 3C 使用者追加決定：君主／一門不顯示忠誠數字。 */}
                          {isLoyaltyExempt(g) ? '—' : g.loyalty}
                        </td>
                        <td className="intel-muted">{g.traits.join('・') || '-'}</td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-xs"
                              onClick={() => setSelectedGeneralId(g.id)}
                            >
                              列傳
                            </button>
                            {isMineActive && (
                              <>
                                {/* Phase 3C 使用者追加決定：君主／一門忠誠固定 100，賞金按鈕隱藏。 */}
                                {!isLoyaltyExempt(g) && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-xs"
                                    onClick={() => onRewardGold(g.id)}
                                  >
                                    賞金{REWARD_GOLD_COST}
                                  </button>
                                )}
                                {vaultTreasures.length > 0 && (
                                  <>
                                    <select
                                      className="input-field input-xs"
                                      style={{ width: 96 }}
                                      value={pickedTr}
                                      onChange={(e) =>
                                        setPickedTreasureByGen((p) => ({ ...p, [g.id]: e.target.value }))
                                      }
                                    >
                                      {vaultTreasures.map((tr) => (
                                        <option key={tr.id} value={tr.id}>
                                          [{tr.grade}]{tr.name}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-xs btn-primary"
                                      onClick={() => pickedTr && onBestowTreasure(g.id, pickedTr)}
                                    >
                                      賜寶
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                            {canRecruit && (
                              <button
                                type="button"
                                className="btn btn-sm btn-xs btn-primary"
                                onClick={() => onRecruitWandering(g.id)}
                              >
                                <UserCheck size={11} /> 登庸{WANDERING_RECRUIT_COST}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {tab === 'cities' && (
              <table className="intel-table is-compact-cities">
                <thead>
                  <tr>
                    <th className={`th-sortable sticky-col ${citySortKey === 'name' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'name', setCitySortKey, setCitySortDir, 'asc')}>
                      都市 {renderSortIcon(citySortKey === 'name', citySortDir)}
                    </th>
                    <th className={`th-sortable ${citySortKey === 'faction' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'faction', setCitySortKey, setCitySortDir, 'asc')}>
                      勢力 {renderSortIcon(citySortKey === 'faction', citySortDir)}
                    </th>
                    <th className={`th-sortable ${citySortKey === 'culture' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'culture', setCitySortKey, setCitySortDir, 'asc')}>
                      文化 {renderSortIcon(citySortKey === 'culture', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'scale' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'scale', setCitySortKey, setCitySortDir)}>
                      規模 {renderSortIcon(citySortKey === 'scale', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'population' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'population', setCitySortKey, setCitySortDir)}>
                      人口 {renderSortIcon(citySortKey === 'population', citySortDir)}
                    </th>
                    <th
                      className={`num th-sortable ${citySortKey === 'generals' ? 'is-sorted' : ''}`}
                      onClick={() => toggleSort(citySortKey, citySortDir, 'generals', setCitySortKey, setCitySortDir)}
                      title="駐城現役武將數"
                    >
                      武將 {renderSortIcon(citySortKey === 'generals', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'loyalty' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'loyalty', setCitySortKey, setCitySortDir)}>
                      民忠 {renderSortIcon(citySortKey === 'loyalty', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'defense' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'defense', setCitySortKey, setCitySortDir)}>
                      城防 {renderSortIcon(citySortKey === 'defense', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'soldiers' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'soldiers', setCitySortKey, setCitySortDir)} title="倉庫常備兵數">
                      兵 {renderSortIcon(citySortKey === 'soldiers', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'horses' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'horses', setCitySortKey, setCitySortDir)} title="倉庫軍馬數">
                      馬 {renderSortIcon(citySortKey === 'horses', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'bows' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'bows', setCitySortKey, setCitySortDir)} title="倉庫弓箭數">
                      弓 {renderSortIcon(citySortKey === 'bows', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'elephants' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'elephants', setCitySortKey, setCitySortDir)} title="倉庫戰象數">
                      象 {renderSortIcon(citySortKey === 'elephants', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'siegeEngines' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'siegeEngines', setCitySortKey, setCitySortDir)} title="倉庫攻城器械數">
                      械 {renderSortIcon(citySortKey === 'siegeEngines', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'warships' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'warships', setCitySortKey, setCitySortDir)} title="倉庫戰艦數">
                      艦 {renderSortIcon(citySortKey === 'warships', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'goldIncome' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'goldIncome', setCitySortKey, setCitySortDir)}>
                      季金收 {renderSortIcon(citySortKey === 'goldIncome', citySortDir)}
                    </th>
                    <th className={`num th-sortable ${citySortKey === 'foodIncome' ? 'is-sorted' : ''}`} onClick={() => toggleSort(citySortKey, citySortDir, 'foodIncome', setCitySortKey, setCitySortDir)}>
                      季糧收 {renderSortIcon(citySortKey === 'foodIncome', citySortDir)}
                    </th>
                    <th>特產</th>
                    <th>太守</th>
                  </tr>
                </thead>
                <tbody>
                  {cityRows.map(({ city, preview, faction, gov, wh, generalCount, idleGeneralCount }) => (
                    <tr key={city.id} className={city.factionId === state.playerFactionId ? 'intel-row-mine' : ''}>
                      <td className="sticky-col">
                        <button
                          type="button"
                          className="intel-link-btn"
                          onClick={() => {
                            onFocusHex(city.col, city.row);
                            onClose();
                          }}
                        >
                          {city.name}
                        </button>
                      </td>
                      <td>
                        <span className="faction-dot" style={{ backgroundColor: faction?.color ?? '#888', display: 'inline-block', marginRight: 5 }} />
                        {faction?.name}
                      </td>
                      <td>{CULTURES[city.culture].shortName}</td>
                      <td className="num">Lv.{city.scale}</td>
                      <td className="num">{city.population.toLocaleString()}</td>
                      <td
                        className="num"
                        style={{ color: generalCount === 0 ? '#f59c8f' : undefined }}
                        title={`駐城現役武將 ${generalCount} 人（閒置 ${idleGeneralCount} 人）`}
                      >
                        {generalCount}
                      </td>
                      <td className="num" style={{ color: city.loyalty < 60 ? '#f59c8f' : '#9be8bd' }}>{city.loyalty}</td>
                      <td className="num">{city.defense}</td>
                      <td className="num" style={{ color: wh.soldiers > 0 ? '#f5e2b8' : '#7f6f58' }}>{wh.soldiers.toLocaleString()}</td>
                      <td className="num" style={{ color: wh.horses > 0 ? '#f5e2b8' : '#7f6f58' }}>{wh.horses.toLocaleString()}</td>
                      <td className="num" style={{ color: wh.bows > 0 ? '#f5e2b8' : '#7f6f58' }}>{wh.bows.toLocaleString()}</td>
                      <td className="num" style={{ color: wh.elephants > 0 ? '#d7c6a4' : '#7f6f58' }}>{wh.elephants.toLocaleString()}</td>
                      <td className="num" style={{ color: wh.siegeEngines > 0 ? '#d7c6a4' : '#7f6f58' }}>{wh.siegeEngines.toLocaleString()}</td>
                      <td className="num" style={{ color: wh.warships > 0 ? '#d7c6a4' : '#7f6f58' }}>{wh.warships.toLocaleString()}</td>
                      <td className="num" style={{ color: '#f3cb6c' }}>+{preview.goldIncome}</td>
                      <td className="num" style={{ color: '#9cd177' }}>+{preview.foodIncome}</td>
                      <td className="intel-muted">{SPECIALTIES[city.specialtyId]?.name}</td>
                      <td className="intel-muted">{gov?.name ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'factions' && (
              <table className="intel-table">
                <thead>
                  <tr>
                    <th className={`th-sortable sticky-col ${factionSortKey === 'name' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'name', setFactionSortKey, setFactionSortDir, 'asc')}>
                      勢力 {renderSortIcon(factionSortKey === 'name', factionSortDir)}
                    </th>
                    <th>君主</th>
                    <th className={`num th-sortable ${factionSortKey === 'cities' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'cities', setFactionSortKey, setFactionSortDir)}>
                      城數 {renderSortIcon(factionSortKey === 'cities', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'population' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'population', setFactionSortKey, setFactionSortDir)}>
                      總人口 {renderSortIcon(factionSortKey === 'population', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'generals' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'generals', setFactionSortKey, setFactionSortDir)}>
                      現役將 {renderSortIcon(factionSortKey === 'generals', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'units' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'units', setFactionSortKey, setFactionSortDir)}>
                      部隊 {renderSortIcon(factionSortKey === 'units', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'caravans' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'caravans', setFactionSortKey, setFactionSortDir)}>
                      商隊 {renderSortIcon(factionSortKey === 'caravans', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'gold' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'gold', setFactionSortKey, setFactionSortDir)}>
                      國庫金 {renderSortIcon(factionSortKey === 'gold', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'food' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'food', setFactionSortKey, setFactionSortDir)}>
                      國庫糧 {renderSortIcon(factionSortKey === 'food', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'goldIncome' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'goldIncome', setFactionSortKey, setFactionSortDir)}>
                      季金收 {renderSortIcon(factionSortKey === 'goldIncome', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'foodIncome' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'foodIncome', setFactionSortKey, setFactionSortDir)}>
                      季糧收 {renderSortIcon(factionSortKey === 'foodIncome', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'cultureNodes' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'cultureNodes', setFactionSortKey, setFactionSortDir)}>
                      文化典章 {renderSortIcon(factionSortKey === 'cultureNodes', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'prestige' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'prestige', setFactionSortKey, setFactionSortDir)}>
                      聲望 {renderSortIcon(factionSortKey === 'prestige', factionSortDir)}
                    </th>
                    <th className={`num th-sortable ${factionSortKey === 'relation' ? 'is-sorted' : ''}`} onClick={() => toggleSort(factionSortKey, factionSortDir, 'relation', setFactionSortKey, setFactionSortDir)}>
                      關係（對我） {renderSortIcon(factionSortKey === 'relation', factionSortDir)}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFactionRows.map((r) => (
                    <tr key={r.f.id} className={r.f.id === state.playerFactionId ? 'intel-row-mine' : ''} style={r.cityCount === 0 ? { opacity: 0.55 } : undefined}>
                      <td className="sticky-col">
                        <div className="intel-name-cell">
                          {onChangeFactionColor ? (
                            <FactionColorButton
                              factionId={r.f.id}
                              factionName={r.f.name}
                              color={r.f.color}
                              size={13}
                              onChangeColor={onChangeFactionColor}
                            />
                          ) : (
                            <span className="faction-dot" style={{ backgroundColor: r.f.color }} />
                          )}
                          <strong>{r.f.name}</strong>
                          {r.cityCount === 0 && (
                            <span style={{ fontSize: 10, color: '#f5a599', marginLeft: 4 }}>已滅亡</span>
                          )}
                        </div>
                      </td>
                      <td>{r.cityCount === 0 ? '（已滅亡）' : r.f.rulerName}</td>
                      <td className="num">{r.cityCount}</td>
                      <td className="num">{r.population.toLocaleString()}</td>
                      <td className="num">{r.generals}</td>
                      <td className="num">{r.units}</td>
                      <td className="num">{r.caravans}</td>
                      <td className="num">{r.f.gold.toLocaleString()}</td>
                      <td className="num">{r.f.food.toLocaleString()}</td>
                      <td className="num" style={{ color: '#f3cb6c' }}>+{r.goldIncome}</td>
                      <td className="num" style={{ color: '#9cd177' }}>+{r.foodIncome}</td>
                      <td className="num" style={{ color: '#a8d5ff' }}>
                        {r.unlockedCount}/{CULTURE_NODE_ORDER.length}
                        <span style={{ fontSize: 10.5, color: '#c8b693', marginLeft: 4 }}>
                          ({r.culturePoints.toLocaleString()})
                        </span>
                      </td>
                      <td className="num" style={{ color: '#e5c97a' }}>{r.f.prestige ?? 50}</td>
                      <td className="num">
                        {r.cityCount === 0 ? (
                          <span style={{ color: '#9c8a6e' }}>—</span>
                        ) : r.relation === null ? (
                          <span style={{ color: '#bba98b' }}>本國</span>
                        ) : (
                          <span
                            style={{
                              color:
                                r.relation.value >= 40
                                  ? '#9cd177'
                                  : r.relation.value > 0
                                    ? '#e5c97a'
                                    : r.relation.value === 0
                                      ? '#bba98b'
                                      : '#f5a599',
                            }}
                          >
                            {r.relation.value > 0 ? `+${r.relation.value}` : r.relation.value}·
                            {RELATION_STATUS_LABELS[r.relation.status]}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'factions' && eliminatedFactionCount > 0 && (
            <button
              type="button"
              className={`btn btn-sm btn-xs ${showEliminatedFactions ? 'btn-primary' : ''}`}
              onClick={() => setShowEliminatedFactions((v) => !v)}
            >
              {showEliminatedFactions
                ? `隱藏已滅亡勢力（${eliminatedFactionCount}）`
                : `顯示已滅亡勢力（${eliminatedFactionCount}）`}
            </button>
          )}

          {tab === 'units' && (
              <table className="intel-table">
                <thead>
                  <tr>
                    <th className={`th-sortable sticky-col ${unitSortKey === 'name' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'name', setUnitSortKey, setUnitSortDir, 'asc')}>
                      部隊名 {renderSortIcon(unitSortKey === 'name', unitSortDir)}
                    </th>
                    <th className={`th-sortable ${unitSortKey === 'faction' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'faction', setUnitSortKey, setUnitSortDir, 'asc')}>
                      勢力 {renderSortIcon(unitSortKey === 'faction', unitSortDir)}
                    </th>
                    <th className={`th-sortable ${unitSortKey === 'type' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'type', setUnitSortKey, setUnitSortDir, 'asc')}>
                      兵種 {renderSortIcon(unitSortKey === 'type', unitSortDir)}
                    </th>
                    <th>位置</th>
                    <th className={`num th-sortable ${unitSortKey === 'strength' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'strength', setUnitSortKey, setUnitSortDir)}>
                      戰力 {renderSortIcon(unitSortKey === 'strength', unitSortDir)}
                    </th>
                    <th className={`num th-sortable ${unitSortKey === 'attack' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'attack', setUnitSortKey, setUnitSortDir)}>
                      攻擊 {renderSortIcon(unitSortKey === 'attack', unitSortDir)}
                    </th>
                    <th className={`num th-sortable ${unitSortKey === 'defense' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'defense', setUnitSortKey, setUnitSortDir)}>
                      防禦 {renderSortIcon(unitSortKey === 'defense', unitSortDir)}
                    </th>
                    <th className={`num th-sortable ${unitSortKey === 'ap' ? 'is-sorted' : ''}`} onClick={() => toggleSort(unitSortKey, unitSortDir, 'ap', setUnitSortKey, setUnitSortDir)}>
                      AP {renderSortIcon(unitSortKey === 'ap', unitSortDir)}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {unitRows.map(({ u, spec, faction }) => (
                    <tr key={u.id} className={u.factionId === state.playerFactionId ? 'intel-row-mine' : ''}>
                      <td className="sticky-col">
                        {u.generalId && state.generals[u.generalId] ? (
                          <button
                            type="button"
                            className="intel-link-btn"
                            title={`點擊查看主將「${state.generals[u.generalId].name}」列傳`}
                            onClick={() => setSelectedGeneralId(u.generalId!)}
                          >
                            {u.name}
                          </button>
                        ) : (
                          u.name
                        )}
                      </td>
                      <td>{faction?.name}</td>
                      <td>{spec.label}</td>
                      <td>
                        <button
                          type="button"
                          className="intel-link-btn"
                          onClick={() => {
                            onFocusHex(u.col, u.row);
                            onClose();
                          }}
                        >
                          ({u.col}, {u.row})
                        </button>
                      </td>
                      <td className="num">{u.strength}</td>
                      <td className="num">{spec.attack}</td>
                      <td className="num">{spec.defense}</td>
                      <td className="num">{u.ap}/{u.maxAp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'treasures' && (
              <table className="intel-table">
                <thead>
                  <tr>
                    <th className={`th-sortable ${trSortKey === 'grade' ? 'is-sorted' : ''}`} onClick={() => toggleSort(trSortKey, trSortDir, 'grade', setTrSortKey, setTrSortDir)}>
                      品級 {renderSortIcon(trSortKey === 'grade', trSortDir)}
                    </th>
                    <th className={`th-sortable sticky-col ${trSortKey === 'name' ? 'is-sorted' : ''}`} onClick={() => toggleSort(trSortKey, trSortDir, 'name', setTrSortKey, setTrSortDir, 'asc')}>
                      寶物名稱 {renderSortIcon(trSortKey === 'name', trSortDir)}
                    </th>
                    <th className={`th-sortable ${trSortKey === 'category' ? 'is-sorted' : ''}`} onClick={() => toggleSort(trSortKey, trSortDir, 'category', setTrSortKey, setTrSortDir, 'asc')}>
                      類別 {renderSortIcon(trSortKey === 'category', trSortDir)}
                    </th>
                    <th className={`num th-sortable ${trSortKey === 'loyaltyBonus' ? 'is-sorted' : ''}`} onClick={() => toggleSort(trSortKey, trSortDir, 'loyaltyBonus', setTrSortKey, setTrSortDir)}>
                      忠誠加成 {renderSortIcon(trSortKey === 'loyaltyBonus', trSortDir)}
                    </th>
                    <th>能力加成</th>
                    <th>特效</th>
                    <th>目前歸屬</th>
                  </tr>
                </thead>
                <tbody>
                  {treasureRows.map(({ tr, holder, city }) => {
                    const bonusParts = [
                      tr.statBonus.leadership ? `統+${tr.statBonus.leadership}` : '',
                      tr.statBonus.combat ? `武+${tr.statBonus.combat}` : '',
                      tr.statBonus.intellect ? `智+${tr.statBonus.intellect}` : '',
                      tr.statBonus.politics ? `政+${tr.statBonus.politics}` : '',
                      tr.lifespanBonus ? `壽+${tr.lifespanBonus}` : '',
                    ].filter(Boolean);
                    return (
                      <tr key={tr.id}>
                        <td><span className={`grade-pill grade-${tr.grade}`}>{tr.grade}</span></td>
                        <td className="sticky-col"><strong>{tr.name}</strong></td>
                        <td>{tr.category}</td>
                        <td className="num" style={{ color: '#f7db8e' }}>+{tr.loyaltyBonus}</td>
                        <td style={{ color: '#9be8bd' }}>{bonusParts.join(' · ') || '-'}</td>
                        <td className="intel-muted">{tr.effectSummary}</td>
                        <td>
                          {holder ? (
                            <button
                              type="button"
                              className="intel-link-btn"
                              onClick={() => setSelectedGeneralId(holder.id)}
                            >
                              {holder.name}（{state.factions[holder.factionId ?? '']?.name ?? '在野'}）
                            </button>
                          ) : city ? (
                            `${city.name}寶庫（${state.factions[city.factionId]?.name ?? ''}）`
                          ) : (
                            '-'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {tab === 'generals' && (
            <div style={{ fontSize: 11, color: '#9c8a6e', marginTop: 6 }}>
              共顯示 {generalRows.length} 位武將（點擊任一武將列或「列傳」可查看完整生平介紹與詳細資料）。
            </div>
          )}
        </div>
      </div>

      {selectedGeneralId && state.generals[selectedGeneralId] && (() => {
        const idx = generalRows.findIndex((r) => r.g.id === selectedGeneralId);
        const canPrev = idx > 0;
        const canNext = idx >= 0 && idx < generalRows.length - 1;
        return (
          <GeneralDetailModal
            state={state}
            generalId={selectedGeneralId}
            onSelectGeneral={setSelectedGeneralId}
            onNavigatePrev={canPrev ? () => setSelectedGeneralId(generalRows[idx - 1].g.id) : undefined}
            onNavigateNext={canNext ? () => setSelectedGeneralId(generalRows[idx + 1].g.id) : undefined}
            onFocusHex={onFocusHex}
            onRewardGold={onRewardGold}
            onRecruitWandering={onRecruitWandering}
            onClose={() => setSelectedGeneralId(null)}
          />
        );
      })()}
    </div>
  );
};
