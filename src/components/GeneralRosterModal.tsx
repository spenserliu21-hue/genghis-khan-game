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
  /** 開啟時預設分頁（例如尋訪找到人後直達在野分頁）；未指定為「我方現役」 */
  initialTab?: RosterTab;
  /** 開啟時預填的搜尋文字（例如尋訪找到的武將名） */
  initialQuery?: string;
  /** 開啟「在野」分頁時預設僅顯示我方領地都市內可登庸的在野武將 */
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
  const [selectedTreasureByGen, setSelectedTreasureByGen] = useState<Record<string, string>>({});
  const [selectedCityByGen, setSelectedCityByGen] = useState<Record<string, string>>({});
  const [selectedGenByTreasure, setSelectedGenByTreasure] = useState<Record<string, string>>({});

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
  const allTreasuresList = useMemo(() => Object.values(state.treasures ?? {}), [state.treasures]);
  const advisorId = state.factions[state.playerFactionId]?.advisorGeneralId ?? null;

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

  const visible = filtered.slice(0, 120);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} color="#f0c067" />
            <span>
              歐亞武將名鑑與人事寶庫（共 {counts.all} 位 · 國庫寶物 {vaultTreasures.length} 件）
            </span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="sub-tabs sub-tabs-6" style={{ padding: '0 18px', marginTop: 10 }}>
          <button type="button" className={`sub-tab ${tab === 'mine' ? 'active' : ''}`} onClick={() => setTab('mine')}>
            我方現役 ({counts.mine})
          </button>
          <button type="button" className={`sub-tab ${tab === 'treasures' ? 'active' : ''}`} onClick={() => setTab('treasures')}>
            <Award size={12} /> 寶物庫 ({counts.treasures})
          </button>
          <button type="button" className={`sub-tab ${tab === 'wandering' ? 'active' : ''}`} onClick={() => setTab('wandering')}>
            在野 ({ownTerritoryOnly ? counts.ownWandering : counts.wandering})
          </button>
          <button type="button" className={`sub-tab ${tab === 'unborn' ? 'active' : ''}`} onClick={() => setTab('unborn')}>
            子嗣 ({counts.unborn})
          </button>
          <button type="button" className={`sub-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
            全歐亞 ({counts.all})
          </button>
          <button type="button" className={`sub-tab ${tab === 'deceased' ? 'active' : ''}`} onClick={() => setTab('deceased')}>
            已故 ({counts.deceased})
          </button>
        </div>

        {tab !== 'treasures' && (
          <div style={{ display: 'flex', gap: 8, padding: '10px 18px 0', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
              <Search size={14} style={{ position: 'absolute', left: 9, top: 9, color: '#9c8a6e' }} />
              <input
                className="input-field"
                style={{ width: '100%', paddingLeft: 28 }}
                placeholder="搜尋武將姓名、稱號或特技..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select
              className="input-field"
              value={factionFilter}
              onChange={(e) => setFactionFilter(e.target.value)}
            >
              <option value="all">全部勢力</option>
              <option value="none">在野／無勢力</option>
              {Object.values(state.factions).map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
            <select
              className="input-field"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as RosterSortKey)}
              title="依能力數值排序"
            >
              <option value="total">排序：總合能力</option>
              <option value="loyalty">排序：忠誠度</option>
              <option value="leadership">排序：統率</option>
              <option value="combat">排序：武勇</option>
              <option value="intellect">排序：智略</option>
              <option value="politics">排序：政治</option>
              <option value="age">排序：年齡</option>
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              title="切換升降冪"
            >
              {sortDir === 'desc' ? '高→低 ↓' : '低→高 ↑'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ borderColor: '#f0c067', color: '#ffe078' }}
              onClick={() => {
                setTab('mine');
                setSortKey('loyalty');
                setSortDir('asc');
              }}
              title="一鍵排序忠誠最低的武將，方便賞賜！"
            >
              <Gift size={13} /> 低忠優先
            </button>
          </div>
        )}

        {tab === 'wandering' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: '#bba98b', padding: '8px 18px 0', lineHeight: 1.5 }}>
            <span>
              在野武將每季可能流動到其他都市（25% 留在原城），想登庸要趁早；本季剛尋訪到的人當季不會流動。
            </span>
            <button
              type="button"
              className={`btn btn-sm ${ownTerritoryOnly ? 'btn-primary' : ''}`}
              onClick={() => setOwnTerritoryOnly((v) => !v)}
              style={{ whiteSpace: 'nowrap' }}
            >
              {ownTerritoryOnly
                ? `僅顯示我方領地可登庸（${counts.ownWandering} 人）`
                : `顯示全部歐亞在野（${counts.wandering} 人）`}
            </button>
          </div>
        )}

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '66vh' }}>
          {tab === 'treasures' ? (
            <div className="treasure-grid">
              {allTreasuresList
                .slice()
                .sort((a, b) => {
                  const r = { S: 0, A: 1, B: 2 };
                  return r[a.grade] - r[b.grade] || b.loyaltyBonus - a.loyaltyBonus;
                })
                .map((tr) => {
                  const holder = tr.ownerGeneralId ? state.generals[tr.ownerGeneralId] : null;
                  const city = tr.cityId ? state.cities[tr.cityId] : null;
                  const isMine =
                    (holder && holder.factionId === state.playerFactionId && holder.status === 'active') ||
                    (!holder && city && city.factionId === state.playerFactionId);
                  const targetGenId = selectedGenByTreasure[tr.id] ?? playerActiveGenerals[0]?.id ?? '';
                  const bonusParts = [
                    tr.statBonus.leadership ? `統+${tr.statBonus.leadership}` : '',
                    tr.statBonus.combat ? `武+${tr.statBonus.combat}` : '',
                    tr.statBonus.intellect ? `智+${tr.statBonus.intellect}` : '',
                    tr.statBonus.politics ? `政+${tr.statBonus.politics}` : '',
                    tr.lifespanBonus ? `壽+${tr.lifespanBonus}` : '',
                  ].filter(Boolean);

                  return (
                    <div key={tr.id} className={`treasure-card ${isMine ? 'is-owned' : ''}`}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 13 }}>
                          <span className={`grade-pill grade-${tr.grade}`}>{tr.grade}</span> {tr.name}
                        </strong>
                        <span style={{ fontSize: 10.5, color: '#bba98b' }}>{tr.category}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: '#f5d98e', marginTop: 4 }}>
                        {bonusParts.join(' · ')} ｜ 賞賜忠誠 +{tr.loyaltyBonus}
                      </div>
                      <div style={{ fontSize: 11, color: '#d7c3a0', marginTop: 2 }}>
                        {tr.effectSummary}
                      </div>
                      <div style={{ fontSize: 11, color: isMine ? '#9be8bd' : '#a9957a', marginTop: 4 }}>
                        歸屬：{holder ? `${holder.name}（${state.factions[holder.factionId ?? '']?.name ?? '在野'}）` : city ? `${city.name}寶庫（${state.factions[city.factionId]?.name ?? ''}）` : '未知'}
                      </div>
                      {isMine && playerActiveGenerals.length > 0 && (
                        <div style={{ display: 'flex', gap: 5, marginTop: 6, flexWrap: 'wrap' }}>
                          <select
                            className="input-field input-xs"
                            style={{ flex: 1, minWidth: 100 }}
                            value={targetGenId}
                            onChange={(e) =>
                              setSelectedGenByTreasure((prev) => ({ ...prev, [tr.id]: e.target.value }))
                            }
                          >
                            {playerActiveGenerals.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}{isLoyaltyExempt(g) ? '' : `（忠${g.loyalty}）`}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            disabled={!targetGenId || tr.ownerGeneralId === targetGenId}
                            onClick={() => onBestowTreasure(targetGenId, tr.id)}
                          >
                            <Gift size={11} /> 賞賜
                          </button>
                          {holder && holder.factionId === state.playerFactionId && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ padding: '2px 7px', fontSize: 11 }}
                              onClick={() => onUnequipTreasure(tr.id)}
                            >
                              收回
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          ) : (
            <>
              {filtered.length > visible.length && (
                <div style={{ fontSize: 11.5, color: '#bba98b', marginBottom: 8 }}>
                  共符合 {filtered.length} 位，顯示前 {visible.length} 位（請使用搜尋欄縮小範圍）。
                </div>
              )}

              {tab === 'wandering' && filtered.length === 0 && (
                <div
                  style={{
                    padding: '28px 16px',
                    textAlign: 'center',
                    fontSize: 13,
                    color: '#cbb58c',
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px dashed rgba(201,162,82,0.35)',
                    borderRadius: 8,
                  }}
                >
                  {ownTerritoryOnly
                    ? '目前我方領地都市內沒有可登庸的在野武將，可先使用「尋訪人才」發掘人才。'
                    : '目前沒有符合條件的在野武將。'}
                </div>
              )}

              <div className="general-roster-grid">
                {visible.map((g) => {
                  const faction = g.factionId ? state.factions[g.factionId] : null;
                  const city = state.cities[g.cityId];
                  const father = g.fatherId ? state.generals[g.fatherId] : null;
                  const age = state.year - g.birthYear;
                  const isMineActive = g.status === 'active' && g.factionId === state.playerFactionId;
                  const isGovernor = Boolean(city && city.governorGeneralId === g.id);
                  const isAdvisor = advisorId === g.id;
                  // 目前職務（太守／軍師／帶隊／閒置）：忙碌者不可再任命或調任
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
                    <div key={g.id} className="general-roster-card">
                      <img
                        src={g.portraitUrl}
                        alt={g.name}
                        className={`general-roster-avatar ${g.status === 'deceased' ? 'is-deceased' : ''}`}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13.5 }}>
                            {g.isRuler ? '👑 ' : ''}{g.name}
                            {isMineActive && (
                              <span className={`role-badge ${dutyClass}`}>{GENERAL_DUTY_LABELS[duty]}</span>
                            )}
                          </strong>
                          <span
                            className="culture-pill"
                            style={{
                              fontSize: 10,
                              borderColor: faction?.color ?? '#6d5e49',
                              color: faction?.accentColor ?? '#cbbba0',
                            }}
                          >
                            {faction?.name ?? (g.status === 'unborn' ? '待登場' : '在野')}
                          </span>
                        </div>

                        <div style={{ fontSize: 11, color: '#bba98b', marginTop: 2 }}>
                          {g.title} · {g.gender === 'female' ? '女' : '男'} · {age >= 0 ? `${age}歲` : `生於${g.birthYear}`}
                          {g.status === 'unborn' ? `（${g.birthYear + 15}年滿15歲）` : ''}
                        </div>

                        {father && (
                          <div style={{ fontSize: 11, color: '#e6c57a', marginTop: 1 }}>
                            父：{father.name}（{father.status === 'active' ? '任官中' : father.status === 'deceased' ? '已故' : '在野'}）
                          </div>
                        )}

                        <div className="roster-stat-row">
                          <span>統 <b>{eff.leadership}</b>{eff.bonus.leadership > 0 ? <em className="stat-up">+{eff.bonus.leadership}</em> : null}</span>
                          <span>武 <b>{eff.combat}</b>{eff.bonus.combat > 0 ? <em className="stat-up">+{eff.bonus.combat}</em> : null}</span>
                          <span>智 <b>{eff.intellect}</b>{eff.bonus.intellect > 0 ? <em className="stat-up">+{eff.bonus.intellect}</em> : null}</span>
                          <span>政 <b>{eff.politics}</b>{eff.bonus.politics > 0 ? <em className="stat-up">+{eff.bonus.politics}</em> : null}</span>
                          <span>忠 <b>{isLoyaltyExempt(g) ? '—' : g.loyalty}</b></span>
                        </div>

                        <div style={{ fontSize: 10.5, color: '#a8c7b8', marginTop: 2 }}>
                          適性：騎{g.aptitudes.cavalry} 弓{g.aptitudes.archery} 步{g.aptitudes.infantry} 攻{g.aptitudes.siege} 水{g.aptitudes.naval}
                          {g.traits.length > 0 ? ` ｜ ${g.traits.join('・')}` : ''}
                        </div>

                        {g.treasureIds.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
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

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, gap: 4, flexWrap: 'wrap' }}>
                          {city ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ padding: '2px 7px', fontSize: 11 }}
                              onClick={() => { onFocusCity(city.col, city.row); onClose(); }}
                            >
                              {city.name}
                            </button>
                          ) : <span />}

                          {canRecruitHere && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              style={{ padding: '2px 8px', fontSize: 11 }}
                              onClick={() => onRecruitWandering(g.id)}
                            >
                              <UserCheck size={12} /> 登庸（金{WANDERING_RECRUIT_COST}）
                            </button>
                          )}
                        </div>

                        {isMineActive && (
                          <div className="personnel-actions-bar">
                            {/* Phase 3C 使用者追加決定：君主／一門忠誠固定 100，賞金按鈕隱藏。 */}
                            {!isLoyaltyExempt(g) && (
                              <button
                                type="button"
                                className="btn btn-sm btn-xs"
                                onClick={() => onRewardGold(g.id)}
                                title={`賞賜金 ${REWARD_GOLD_COST}（忠誠 +10）`}
                              >
                                賞金{REWARD_GOLD_COST}
                              </button>
                            )}
                            {city && (
                              <button
                                type="button"
                                className="btn btn-sm btn-xs"
                                disabled={!isGovernor && busy}
                                title={!isGovernor && busy ? `「${g.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），請先解除職務再任命` : undefined}
                                onClick={() => onAppointGovernor(city.id, isGovernor ? null : g.id)}
                              >
                                {isGovernor ? '卸太守' : '任太守'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-xs"
                              disabled={!isAdvisor && busy}
                              title={!isAdvisor && busy ? `「${g.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），請先解除職務再任命` : undefined}
                              onClick={() => onAppointAdvisor(isAdvisor ? null : g.id)}
                            >
                              {isAdvisor ? '卸軍師' : '任軍師'}
                            </button>
                            {!g.isRuler && (
                              <button
                                type="button"
                                className="btn btn-sm btn-xs"
                                style={{ color: '#f5a89a' }}
                                onClick={() => onDismissGeneral(g.id)}
                              >
                                下野
                              </button>
                            )}

                            {vaultTreasures.length > 0 && (
                              <div className="personnel-inline-row">
                                <select
                                  className="input-field input-xs"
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
                                  className="btn btn-sm btn-xs btn-primary"
                                  onClick={() => pickedTreasure && onBestowTreasure(g.id, pickedTreasure)}
                                >
                                  賜寶
                                </button>
                              </div>
                            )}

                            {otherCities.length > 0 && (
                              <div className="personnel-inline-row">
                                <select
                                  className="input-field input-xs"
                                  value={pickedCity}
                                  onChange={(e) =>
                                    setSelectedCityByGen((prev) => ({ ...prev, [g.id]: e.target.value }))
                                  }
                                >
                                  {otherCities.map((c) => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-xs"
                                  disabled={busy}
                                  title={busy ? `「${g.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），請先解除職務再調任` : undefined}
                                  onClick={() => pickedCity && onTransferGeneral(g.id, pickedCity)}
                                >
                                  調任
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
