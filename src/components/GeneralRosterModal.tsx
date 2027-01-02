import React, { useMemo, useState } from 'react';
import { Award, Gift, Search, UserCheck, Users, X } from 'lucide-react';
import {
  getEffectiveGeneralStats,
  getFactionAvailableTreasures,
  getGeneralDuty,
  GENERAL_DUTY_LABELS,
  isGeneralBusy,
  REWARD_GOLD_COST,
  WANDERING_RECRUIT_COST,
} from '../engine/gameEngine';
import type { GameState } from '../types/game';
import { isLoyaltyExempt } from '../types/game';
import { assetUrl } from '../utils/assetPath';

interface GeneralRosterModalProps {
  state: GameState;
  initialTab?: RosterTab;
  initialQuery?: string;
  initialOwnTerritoryOnly?: boolean;
  onRecruitWandering: (generalId: string) => void;
  onRewardGold: (generalId: string) => void;
  onBestowTreasure: (generalId: string, treasureId: string) => void;
  onUnequipTreasure: (treasureId: string) => void;
  onTransferGeneral: (generalId: string, targetCityId: string) => void;
  onAppointGovernor: (cityId: string, generalId: string | null) => void;
  onAppointAdvisor: (generalId: string | null) => void;
  onDismissGeneral: (generalId: string) => void;
  onFocusCity: (col: number, row: number) => void;
  onClose: () => void;
}

export type RosterTab = 'mine' | 'wandering' | 'unborn' | 'all' | 'deceased' | 'treasures';
type RosterSortKey = 'total' | 'loyalty' | 'leadership' | 'combat' | 'intellect' | 'politics' | 'age';

const PAGE_SIZE = 12;

export const GeneralRosterModal: React.FC<GeneralRosterModalProps> = ({
  state,
  initialTab,
  initialQuery,
  initialOwnTerritoryOnly,
  onRecruitWandering,
  onRewardGold,
  onBestowTreasure,
  onUnequipTreasure,
  onTransferGeneral,
  onAppointGovernor,
  onAppointAdvisor,
  onDismissGeneral,
  onFocusCity,
  onClose,
}) => {
  const [tab, setTab] = useState<RosterTab>(initialTab ?? 'mine');
  const [query, setQuery] = useState(initialQuery ?? '');
  const [ownTerritoryOnly, setOwnTerritoryOnly] = useState(Boolean(initialOwnTerritoryOnly));
  const [factionFilter, setFactionFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<RosterSortKey>('total');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const [selectedGeneralId, setSelectedGeneralId] = useState<string>('');
  const [selectedTreasureId, setSelectedTreasureId] = useState<string>('');
  const [selectedTreasureByGen, setSelectedTreasureByGen] = useState<Record<string, string>>({});
  const [selectedCityByGen, setSelectedCityByGen] = useState<Record<string, string>>({});
  const [selectedGenByTreasure, setSelectedGenByTreasure] = useState<Record<string, string>>({});

  const playerFaction = state.factions[state.playerFactionId];
  const allGenerals = useMemo(() => Object.values(state.generals), [state.generals]);
  const playerCities = useMemo(
    () => Object.values(state.cities).filter((c) => c.factionId === state.playerFactionId),
    [state.cities, state.playerFactionId]
  );
  const playerCityIds = useMemo(() => new Set(playerCities.map((c) => c.id)), [playerCities]);
  const playerActiveGenerals = useMemo(
    () =>
      allGenerals
        .filter((g) => g.status === 'active' && g.factionId === state.playerFactionId)
        .sort((a, b) => (a.isRuler ? -1 : b.isRuler ? 1 : b.loyalty - a.loyalty)),
    [allGenerals, state.playerFactionId]
  );
  const factionTreasures = useMemo(
    () => getFactionAvailableTreasures(state, state.playerFactionId),
    [state, state.playerFactionId]
  );
  const vaultTreasures = useMemo(
    () => factionTreasures.filter((t) => !t.holderGeneralId),
    [factionTreasures]
  );
  const allTreasuresList = useMemo(
    () =>
      Object.values(state.treasures ?? {})
        .slice()
        .sort((a, b) => {
          const r = { S: 0, A: 1, B: 2 };
          return r[a.grade] - r[b.grade] || b.loyaltyBonus - a.loyaltyBonus;
        }),
    [state.treasures]
  );
  const advisorId = playerFaction?.advisorGeneralId ?? null;

  const counts = useMemo(() => {
    let mine = 0;
    let wandering = 0;
    let ownWandering = 0;
    let unborn = 0;
    let deceased = 0;
    for (const g of allGenerals) {
      if (g.status === 'active' && g.factionId === state.playerFactionId) mine++;
      if (g.status === 'wandering') {
        wandering++;
        if (playerCityIds.has(g.cityId)) ownWandering++;
      }
      if (g.status === 'unborn') unborn++;
      if (g.status === 'deceased') deceased++;
    }
    return {
      mine,
      wandering,
      ownWandering,
      unborn,
      all: allGenerals.length,
      deceased,
      treasures: allTreasuresList.length,
    };
  }, [allGenerals, state.playerFactionId, playerCityIds, allTreasuresList.length]);

  const filtered = useMemo(() => {
    if (tab === 'treasures') return [];
    const q = query.trim().toLowerCase();
    return allGenerals
      .filter((g) => {
        if (tab === 'mine') return g.status === 'active' && g.factionId === state.playerFactionId;
        if (tab === 'wandering') {
          if (g.status !== 'wandering') return false;
          return ownTerritoryOnly ? playerCityIds.has(g.cityId) : true;
        }
        if (tab === 'unborn') return g.status === 'unborn';
        if (tab === 'deceased') return g.status === 'deceased';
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
          g.traits.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (tab === 'wandering') {
          const aMine = playerCityIds.has(a.cityId) ? 0 : 1;
          const bMine = playerCityIds.has(b.cityId) ? 0 : 1;
          if (aMine !== bMine) return aMine - bMine;
        }
        const ea = getEffectiveGeneralStats(state, a);
        const eb = getEffectiveGeneralStats(state, b);
        const mult = sortDir === 'asc' ? 1 : -1;
        switch (sortKey) {
          case 'loyalty':
            return (a.loyalty - b.loyalty) * mult;
          case 'leadership':
            return (ea.leadership - eb.leadership) * mult;
          case 'combat':
            return (ea.combat - eb.combat) * mult;
          case 'intellect':
            return (ea.intellect - eb.intellect) * mult;
          case 'politics':
            return (ea.politics - eb.politics) * mult;
          case 'age':
            return (state.year - a.birthYear - (state.year - b.birthYear)) * mult;
          case 'total':
          default:
            return (
              (ea.leadership + ea.combat + ea.intellect + ea.politics -
                (eb.leadership + eb.combat + eb.intellect + eb.politics)) *
              mult
            );
        }
      });
  }, [allGenerals, tab, ownTerritoryOnly, factionFilter, query, state, playerCityIds, sortKey, sortDir]);

  const totalItems = tab === 'treasures' ? allTreasuresList.length : filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageGenerals = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const pageTreasures = allTreasuresList.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const activeGeneral =
    pageGenerals.find((g) => g.id === selectedGeneralId) ??
    filtered.find((g) => g.id === selectedGeneralId) ??
    pageGenerals[0] ??
    null;
  const activeTreasure =
    pageTreasures.find((t) => t.id === selectedTreasureId) ??
    allTreasuresList.find((t) => t.id === selectedTreasureId) ??
    pageTreasures[0] ??
    null;

  const handleSortHeader = (key: RosterSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortKey(key);
      setSortDir(key === 'loyalty' ? 'asc' : 'desc');
    }
    setPage(0);
  };

  const renderSortArrow = (key: RosterSortKey) =>
    sortKey === key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';

  const changeTab = (next: RosterTab) => {
    setTab(next);
    setPage(0);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="koei-modal" onClick={(e) => e.stopPropagation()}>
        {/* 標題與分頁列 */}
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Users size={16} color="#f5ce72" />
              武將名鑑與人事寶庫
            </div>
            <div className="koei-tab-strip">
              <button type="button" className={`koei-tab-btn ${tab === 'mine' ? 'active' : ''}`} onClick={() => changeTab('mine')}>
                現役({counts.mine})
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'treasures' ? 'active' : ''}`} onClick={() => changeTab('treasures')}>
                <Award size={12} /> 寶庫({counts.treasures})
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'wandering' ? 'active' : ''}`} onClick={() => changeTab('wandering')}>
                在野({ownTerritoryOnly ? counts.ownWandering : counts.wandering})
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'unborn' ? 'active' : ''}`} onClick={() => changeTab('unborn')}>
                子嗣({counts.unborn})
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => changeTab('all')}>
                全歐亞({counts.all})
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'deceased' ? 'active' : ''}`} onClick={() => changeTab('deceased')}>
                已故({counts.deceased})
              </button>
            </div>
          </div>
          <div className="koei-header-right">
            <span className="koei-meta-pill">金 {(playerFaction?.gold ?? 0).toLocaleString()}</span>
            <span className="koei-meta-pill">庫寶 {vaultTreasures.length}</span>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 篩選工具列 */}
        {tab !== 'treasures' && (
          <div className="koei-topbar">
            <div style={{ position: 'relative', flex: 1, minWidth: 180, maxWidth: 280 }}>
              <Search size={13} style={{ position: 'absolute', left: 8, top: 7, color: '#9c8a6e' }} />
              <input
                className="input-field"
                style={{ width: '100%', padding: '3px 8px 3px 26px', fontSize: 12 }}
                placeholder="搜尋姓名、稱號或特技..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </div>
            <select
              className="input-field"
              style={{ width: 'auto', fontSize: 12, padding: '3px 6px' }}
              value={factionFilter}
              onChange={(e) => {
                setFactionFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">全部勢力</option>
              <option value="none">在野／無勢力</option>
              {Object.values(state.factions).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <select
              className="input-field"
              style={{ width: 'auto', fontSize: 12, padding: '3px 6px' }}
              value={sortKey}
              onChange={(e) => {
                setSortKey(e.target.value as RosterSortKey);
                setPage(0);
              }}
            >
              <option value="total">總合能力</option>
              <option value="loyalty">忠誠度</option>
              <option value="leadership">統率</option>
              <option value="combat">武勇</option>
              <option value="intellect">智略</option>
              <option value="politics">政治</option>
              <option value="age">年齡</option>
            </select>
            <button
              type="button"
              className="koei-seal-btn"
              style={{ padding: '3px 8px', fontSize: 11.5 }}
              onClick={() => {
                setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
                setPage(0);
              }}
            >
              {sortDir === 'desc' ? '高→低 ↓' : '低→高 ↑'}
            </button>
            <button
              type="button"
              className="koei-seal-btn"
              style={{ padding: '3px 8px', fontSize: 11.5, borderColor: '#f0c067', color: '#ffe078' }}
              onClick={() => {
                setTab('mine');
                setSortKey('loyalty');
                setSortDir('asc');
                setPage(0);
              }}
            >
              <Gift size={12} /> 低忠優先
            </button>
            {tab === 'wandering' && (
              <button
                type="button"
                className={`koei-seal-btn ${ownTerritoryOnly ? 'is-gold' : ''}`}
                style={{ padding: '3px 8px', fontSize: 11.5 }}
                onClick={() => {
                  setOwnTerritoryOnly((v) => !v);
                  setPage(0);
                }}
              >
                {ownTerritoryOnly ? `僅我方領地 (${counts.ownWandering})` : `全歐亞在野 (${counts.wandering})`}
              </button>
            )}
          </div>
        )}

        {/* 主體：左表（固定 12 列＋分頁） / 右人事執行台 */}
        <div className="koei-split" style={{ gridTemplateColumns: '1fr 315px' }}>
          {tab === 'treasures' ? (
            <>
              <div className="koei-pane koei-pane-border">
                <div className="koei-section-bar">
                  <span>寶物名錄（全歐亞 {allTreasuresList.length} 件）</span>
                  <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 500 }}>點擊右側進行賞賜／收回</span>
                </div>
                <div className="koei-table-wrap">
                  <table className="koei-table">
                    <thead>
                      <tr>
                        <th className="ctr" style={{ width: 38 }}>級</th>
                        <th>寶物名稱</th>
                        <th>類別</th>
                        <th>能力加成</th>
                        <th className="num">忠+</th>
                        <th>歸屬</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageTreasures.map((tr) => {
                        const holder = tr.ownerGeneralId ? state.generals[tr.ownerGeneralId] : null;
                        const city = tr.cityId ? state.cities[tr.cityId] : null;
                        const bonusParts = [
                          tr.statBonus.leadership ? `統+${tr.statBonus.leadership}` : '',
                          tr.statBonus.combat ? `武+${tr.statBonus.combat}` : '',
                          tr.statBonus.intellect ? `智+${tr.statBonus.intellect}` : '',
                          tr.statBonus.politics ? `政+${tr.statBonus.politics}` : '',
                          tr.lifespanBonus ? `壽+${tr.lifespanBonus}` : '',
                        ].filter(Boolean);
                        const isMine =
                          (holder && holder.factionId === state.playerFactionId && holder.status === 'active') ||
                          (!holder && city && city.factionId === state.playerFactionId);
                        return (
                          <tr
                            key={tr.id}
                            className={activeTreasure?.id === tr.id ? 'is-selected' : ''}
                            onClick={() => setSelectedTreasureId(tr.id)}
                          >
                            <td className="ctr">
                              <span className={`grade-pill grade-${tr.grade}`}>{tr.grade}</span>
                            </td>
                            <td><strong>{tr.name}</strong></td>
                            <td style={{ color: '#bba98b', fontSize: 11 }}>{tr.category}</td>
                            <td style={{ color: '#f5d98e', fontSize: 11 }}>{bonusParts.join(' ')}</td>
                            <td className="num" style={{ color: '#9be8bd' }}>+{tr.loyaltyBonus}</td>
                            <td style={{ fontSize: 11, color: isMine ? '#9be8bd' : '#a9957a' }}>
                              {holder ? holder.name : city ? `${city.name}寶庫` : '未知'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="koei-pager">
                  <span>第 {safePage + 1} / {totalPages} 頁（共 {totalItems} 件）</span>
                  <div className="koei-pager-btns">
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage === 0} onClick={() => setPage(0)}>首頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>上頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage >= totalPages - 1} onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}>下頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage >= totalPages - 1} onClick={() => setPage(totalPages - 1)}>末頁</button>
                  </div>
                </div>
              </div>

              <div className="koei-pane">
                <div className="koei-section-bar">
                  <span>寶物詳情與賞賜台</span>
                </div>
                {activeTreasure ? (() => {
                  const holder = activeTreasure.ownerGeneralId ? state.generals[activeTreasure.ownerGeneralId] : null;
                  const city = activeTreasure.cityId ? state.cities[activeTreasure.cityId] : null;
                  const isMine =
                    (holder && holder.factionId === state.playerFactionId && holder.status === 'active') ||
                    (!holder && city && city.factionId === state.playerFactionId);
                  const targetGenId = selectedGenByTreasure[activeTreasure.id] ?? playerActiveGenerals[0]?.id ?? '';
                  const bonusParts = [
                    activeTreasure.statBonus.leadership ? `統+${activeTreasure.statBonus.leadership}` : '',
                    activeTreasure.statBonus.combat ? `武+${activeTreasure.statBonus.combat}` : '',
                    activeTreasure.statBonus.intellect ? `智+${activeTreasure.statBonus.intellect}` : '',
                    activeTreasure.statBonus.politics ? `政+${activeTreasure.statBonus.politics}` : '',
                    activeTreasure.lifespanBonus ? `壽+${activeTreasure.lifespanBonus}` : '',
                  ].filter(Boolean);
                  return (
                    <div className="koei-desk-card">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <strong style={{ fontSize: 15, color: '#f7dc92' }}>
                          <span className={`grade-pill grade-${activeTreasure.grade}`} style={{ marginRight: 6 }}>
                            {activeTreasure.grade}
                          </span>
                          {activeTreasure.name}
                        </strong>
                        <span style={{ fontSize: 11, color: '#bba98b' }}>{activeTreasure.category}</span>
                      </div>
                      <div style={{ fontSize: 12, color: '#f5d98e' }}>
                        {bonusParts.join(' · ')} ｜ 賞賜忠誠 +{activeTreasure.loyaltyBonus}
                      </div>
                      <div style={{ fontSize: 12, color: '#d7c3a0', lineHeight: 1.55 }}>
                        {activeTreasure.effectSummary}
                      </div>
                      <div style={{ fontSize: 11.5, color: isMine ? '#9be8bd' : '#a9957a', paddingTop: 4, borderTop: '1px solid rgba(201,162,82,0.2)' }}>
                        歸屬：{holder ? `${holder.name}（${state.factions[holder.factionId ?? '']?.name ?? '在野'}）` : city ? `${city.name}寶庫（${state.factions[city.factionId]?.name ?? ''}）` : '未知'}
                      </div>
                      {isMine && playerActiveGenerals.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                          <select
                            className="input-field"
                            style={{ width: '100%', fontSize: 12 }}
                            value={targetGenId}
                            onChange={(e) =>
                              setSelectedGenByTreasure((prev) => ({ ...prev, [activeTreasure.id]: e.target.value }))
                            }
                          >
                            {playerActiveGenerals.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}{isLoyaltyExempt(g) ? '' : `（忠${g.loyalty}）`}
                              </option>
                            ))}
                          </select>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="koei-seal-btn is-gold"
                              style={{ flex: 1 }}
                              disabled={!targetGenId || activeTreasure.ownerGeneralId === targetGenId}
                              onClick={() => onBestowTreasure(targetGenId, activeTreasure.id)}
                            >
                              <Gift size={12} /> 賞賜
                            </button>
                            {holder && holder.factionId === state.playerFactionId && (
                              <button
                                type="button"
                                className="koei-seal-btn"
                                onClick={() => onUnequipTreasure(activeTreasure.id)}
                              >
                                收回
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })() : (
                  <div style={{ fontSize: 12, color: '#bba98b' }}>請點選左側寶物。</div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* 左欄：緊湊 12 列武將名冊表 */}
              <div className="koei-pane koei-pane-border">
                <div className="koei-table-wrap">
                  <table className="koei-table">
                    <thead>
                      <tr>
                        <th>武將</th>
                        <th>勢力</th>
                        <th>駐城</th>
                        <th className="num is-sortable" onClick={() => handleSortHeader('leadership')}>統{renderSortArrow('leadership')}</th>
                        <th className="num is-sortable" onClick={() => handleSortHeader('combat')}>武{renderSortArrow('combat')}</th>
                        <th className="num is-sortable" onClick={() => handleSortHeader('intellect')}>智{renderSortArrow('intellect')}</th>
                        <th className="num is-sortable" onClick={() => handleSortHeader('politics')}>政{renderSortArrow('politics')}</th>
                        <th className="num is-sortable" onClick={() => handleSortHeader('loyalty')}>忠{renderSortArrow('loyalty')}</th>
                        <th className="ctr">適性</th>
                        <th>特技</th>
                        <th className="num is-sortable" onClick={() => handleSortHeader('age')}>齡{renderSortArrow('age')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageGenerals.length === 0 ? (
                        <tr>
                          <td colSpan={11} style={{ textAlign: 'center', padding: 24, color: '#cbb58c' }}>
                            {tab === 'wandering' && ownTerritoryOnly
                              ? '目前我方領地都市內沒有可登庸的在野武將。'
                              : '沒有符合條件的武將。'}
                          </td>
                        </tr>
                      ) : (
                        pageGenerals.map((g) => {
                          const faction = g.factionId ? state.factions[g.factionId] : null;
                          const city = state.cities[g.cityId];
                          const eff = getEffectiveGeneralStats(state, g);
                          const isMineActive = g.status === 'active' && g.factionId === state.playerFactionId;
                          const duty = getGeneralDuty(state, g.id);
                          const dutyClass =
                            duty === 'governor' ? 'role-gov'
                              : duty === 'advisor' ? 'role-adv'
                                : duty === 'leader' ? 'role-leader'
                                  : 'role-idle';
                          const age = state.year - g.birthYear;
                          return (
                            <tr
                              key={g.id}
                              className={activeGeneral?.id === g.id ? 'is-selected' : ''}
                              onClick={() => setSelectedGeneralId(g.id)}
                            >
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
                                  <img
                                    src={g.portraitUrl}
                                    alt={g.name}
                                    style={{ width: 22, height: 22, borderRadius: 3, objectFit: 'cover', flexShrink: 0, filter: g.status === 'deceased' ? 'grayscale(1)' : undefined }}
                                    onError={(e) => {
                                      (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                                    }}
                                  />
                                  <strong style={{ fontSize: 12 }}>
                                    {g.isRuler ? '👑' : ''}{g.name}
                                  </strong>
                                  {isMineActive && (
                                    <span className={`role-badge ${dutyClass}`} style={{ fontSize: 9.5, padding: '0 4px' }}>
                                      {GENERAL_DUTY_LABELS[duty]}
                                    </span>
                                  )}
                                  {g.treasureIds.length > 0 && (
                                    <span title={`配戴 ${g.treasureIds.length} 件寶物`} style={{ fontSize: 10, color: '#f5ce72' }}>
                                      ✦{g.treasureIds.length}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td style={{ fontSize: 11, color: faction?.accentColor ?? '#a9957a', whiteSpace: 'nowrap' }}>
                                {faction?.name ?? (g.status === 'unborn' ? '待登場' : '在野')}
                              </td>
                              <td style={{ fontSize: 11, color: '#d8c298', whiteSpace: 'nowrap' }}>
                                {city?.name ?? '—'}
                              </td>
                              <td className="num">{eff.leadership}</td>
                              <td className="num">{eff.combat}</td>
                              <td className="num">{eff.intellect}</td>
                              <td className="num">{eff.politics}</td>
                              <td className="num" style={{ color: !isLoyaltyExempt(g) && g.loyalty < 80 ? '#ff9d8f' : '#d8e6c8' }}>
                                {isLoyaltyExempt(g) ? '—' : g.loyalty}
                              </td>
                              <td className="ctr" style={{ fontSize: 10, color: '#a8c7b8', whiteSpace: 'nowrap' }}>
                                {g.aptitudes.cavalry}/{g.aptitudes.archery}/{g.aptitudes.infantry}/{g.aptitudes.siege}/{g.aptitudes.naval}
                              </td>
                              <td style={{ fontSize: 10.5, color: '#f0cf82', maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={g.traits.join('・')}>
                                {g.traits.join('・') || '—'}
                              </td>
                              <td className="num" style={{ color: '#bba98b' }}>
                                {age >= 0 ? age : `${g.birthYear}`}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="koei-pager">
                  <span>
                    第 {safePage + 1} / {totalPages} 頁（共 {filtered.length} 位）
                  </span>
                  <div className="koei-pager-btns">
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage === 0} onClick={() => setPage(0)}>首頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>上頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage >= totalPages - 1} onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}>下頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safePage >= totalPages - 1} onClick={() => setPage(totalPages - 1)}>末頁</button>
                  </div>
                </div>
              </div>

              {/* 右欄：選定武將人事執行台 */}
              <div className="koei-pane">
                <div className="koei-section-bar">
                  <span>武將詳情與人事執行台</span>
                </div>
                {!activeGeneral ? (
                  <div style={{ fontSize: 12, color: '#bba98b', padding: 12 }}>請於左側點選一位武將。</div>
                ) : (() => {
                  const g = activeGeneral;
                  const faction = g.factionId ? state.factions[g.factionId] : null;
                  const city = state.cities[g.cityId];
                  const father = g.fatherId ? state.generals[g.fatherId] : null;
                  const age = state.year - g.birthYear;
                  const isMineActive = g.status === 'active' && g.factionId === state.playerFactionId;
                  const isGovernor = Boolean(city && city.governorGeneralId === g.id);
                  const isAdvisor = advisorId === g.id;
                  const duty = getGeneralDuty(state, g.id);
                  const dutyClass =
                    duty === 'governor' ? 'role-gov'
                      : duty === 'advisor' ? 'role-adv'
                        : duty === 'leader' ? 'role-leader'
                          : 'role-idle';
                  const busy = isGeneralBusy(state, g.id);
                  const eff = getEffectiveGeneralStats(state, g);
                  const canRecruitHere = g.status === 'wandering' && playerCityIds.has(g.cityId);
                  const pickedTreasure = selectedTreasureByGen[g.id] ?? vaultTreasures[0]?.id ?? '';
                  const otherCities = playerCities.filter((c) => c.id !== g.cityId);
                  const pickedCity = selectedCityByGen[g.id] ?? otherCities[0]?.id ?? '';

                  return (
                    <div className="koei-desk-card" style={{ gap: 5, padding: '7px 9px' }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        <img
                          src={g.portraitUrl}
                          alt={g.name}
                          style={{
                            width: 52,
                            height: 52,
                            borderRadius: 6,
                            objectFit: 'cover',
                            border: '1.5px solid #c9a252',
                            flexShrink: 0,
                            filter: g.status === 'deceased' ? 'grayscale(1)' : undefined,
                          }}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                          }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 16, color: '#f7dc92' }}>
                              {g.isRuler ? '👑 ' : ''}{g.name}
                            </strong>
                            {isMineActive && (
                              <span className={`role-badge ${dutyClass}`}>{GENERAL_DUTY_LABELS[duty]}</span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: '#bba98b', marginTop: 2 }}>
                            {g.title} · {g.gender === 'female' ? '女' : '男'} · {age >= 0 ? `${age}歲` : `生於${g.birthYear}`}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                            <span
                              className="culture-pill"
                              style={{ fontSize: 10, borderColor: faction?.color ?? '#6d5e49', color: faction?.accentColor ?? '#cbbba0' }}
                            >
                              {faction?.name ?? (g.status === 'unborn' ? '待登場' : '在野')}
                            </span>
                            {city && (
                              <button
                                type="button"
                                className="koei-seal-btn"
                                style={{ padding: '1px 7px', fontSize: 10.5 }}
                                onClick={() => {
                                  onFocusCity(city.col, city.row);
                                  onClose();
                                }}
                              >
                                📍 {city.name}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {father && (
                        <div style={{ fontSize: 11, color: '#e6c57a' }}>
                          父：{father.name}（{father.status === 'active' ? '任官中' : father.status === 'deceased' ? '已故' : '在野'}）
                        </div>
                      )}

                      <div className="koei-stat-box-4">
                        <div className="koei-stat-cell">
                          <span>統率</span>
                          <strong>
                            {eff.leadership}
                            {eff.bonus.leadership > 0 && <em className="stat-up">+{eff.bonus.leadership}</em>}
                          </strong>
                        </div>
                        <div className="koei-stat-cell">
                          <span>武勇</span>
                          <strong>
                            {eff.combat}
                            {eff.bonus.combat > 0 && <em className="stat-up">+{eff.bonus.combat}</em>}
                          </strong>
                        </div>
                        <div className="koei-stat-cell">
                          <span>智略</span>
                          <strong>
                            {eff.intellect}
                            {eff.bonus.intellect > 0 && <em className="stat-up">+{eff.bonus.intellect}</em>}
                          </strong>
                        </div>
                        <div className="koei-stat-cell">
                          <span>政治</span>
                          <strong>
                            {eff.politics}
                            {eff.bonus.politics > 0 && <em className="stat-up">+{eff.bonus.politics}</em>}
                          </strong>
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, padding: '3px 6px', borderRadius: 4, background: 'rgba(0,0,0,0.32)' }}>
                        <span>
                          忠誠：<strong style={{ color: !isLoyaltyExempt(g) && g.loyalty < 80 ? '#ff9d8f' : '#9be8bd' }}>
                            {isLoyaltyExempt(g) ? '王室恆定' : `${g.loyalty} / 100`}
                          </strong>
                        </span>
                        <span style={{ color: '#a8c7b8' }}>
                          騎{g.aptitudes.cavalry} 弓{g.aptitudes.archery} 步{g.aptitudes.infantry} 攻{g.aptitudes.siege} 水{g.aptitudes.naval}
                        </span>
                      </div>

                      <div style={{ fontSize: 11.5, color: '#f0cf82' }}>
                        特技：{g.traits.length > 0 ? g.traits.join('・') : '無'}
                      </div>

                      {g.treasureIds.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {g.treasureIds.map((tid) => {
                            const tDef = state.treasures[tid];
                            if (!tDef) return null;
                            return (
                              <span key={tid} className="treasure-chip">
                                {tDef.name}
                                {isMineActive && (
                                  <button
                                    type="button"
                                    className="treasure-chip-x"
                                    title="收回至城庫"
                                    onClick={() => onUnequipTreasure(tid)}
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {canRecruitHere && (
                        <button
                          type="button"
                          className="koei-seal-btn is-gold"
                          style={{ width: '100%', padding: '7px 10px' }}
                          onClick={() => onRecruitWandering(g.id)}
                        >
                          <UserCheck size={14} /> 登庸入仕（金 {WANDERING_RECRUIT_COST}）
                        </button>
                      )}

                      {isMineActive && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 5, borderTop: '1px solid rgba(201,162,82,0.24)' }}>
                          <div className="koei-cmd-grid-2">
                            {!isLoyaltyExempt(g) && (
                              <button
                                type="button"
                                className="koei-seal-btn"
                                onClick={() => onRewardGold(g.id)}
                                title={`賞賜金 ${REWARD_GOLD_COST}（忠誠 +10）`}
                              >
                                <Gift size={12} /> 賞金 {REWARD_GOLD_COST}
                              </button>
                            )}
                            {city && (
                              <button
                                type="button"
                                className="koei-seal-btn"
                                disabled={!isGovernor && busy}
                                title={!isGovernor && busy ? `已有職務（${GENERAL_DUTY_LABELS[duty]}）` : undefined}
                                onClick={() => onAppointGovernor(city.id, isGovernor ? null : g.id)}
                              >
                                {isGovernor ? '卸太守' : '任太守'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="koei-seal-btn"
                              disabled={!isAdvisor && busy}
                              title={!isAdvisor && busy ? `已有職務（${GENERAL_DUTY_LABELS[duty]}）` : undefined}
                              onClick={() => onAppointAdvisor(isAdvisor ? null : g.id)}
                            >
                              {isAdvisor ? '卸軍師' : '任軍師'}
                            </button>
                            {!g.isRuler && (
                              <button
                                type="button"
                                className="koei-seal-btn is-crimson"
                                onClick={() => onDismissGeneral(g.id)}
                              >
                                下野
                              </button>
                            )}
                          </div>

                          {vaultTreasures.length > 0 && (
                            <div style={{ display: 'flex', gap: 5 }}>
                              <select
                                className="input-field"
                                style={{ flex: 1, fontSize: 11.5, padding: '3px 5px', minWidth: 0 }}
                                value={pickedTreasure}
                                onChange={(e) =>
                                  setSelectedTreasureByGen((prev) => ({ ...prev, [g.id]: e.target.value }))
                                }
                              >
                                {vaultTreasures.map((tr) => (
                                  <option key={tr.id} value={tr.id}>
                                    [{tr.grade}]{tr.name} (+{tr.loyaltyBonus})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="koei-seal-btn is-gold"
                                onClick={() => pickedTreasure && onBestowTreasure(g.id, pickedTreasure)}
                              >
                                賜寶
                              </button>
                            </div>
                          )}

                          {otherCities.length > 0 && (
                            <div style={{ display: 'flex', gap: 5 }}>
                              <select
                                className="input-field"
                                style={{ flex: 1, fontSize: 11.5, padding: '3px 5px', minWidth: 0 }}
                                value={pickedCity}
                                onChange={(e) =>
                                  setSelectedCityByGen((prev) => ({ ...prev, [g.id]: e.target.value }))
                                }
                              >
                                {otherCities.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    調往：{c.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="koei-seal-btn"
                                disabled={busy}
                                title={busy ? `已有職務（${GENERAL_DUTY_LABELS[duty]}）` : undefined}
                                onClick={() => pickedCity && onTransferGeneral(g.id, pickedCity)}
                              >
                                調任
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </>
          )}
        </div>

        <div className="koei-footer">
          <span>
            {tab === 'wandering'
              ? '在野武將每季可能流動到其他都市（25% 留原城），本季剛尋訪到者當季不流動。'
              : '點擊表格列欄位標題即可排序；右側即時進行賞金、賜寶、任免太守／軍師與調任。'}
          </span>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
