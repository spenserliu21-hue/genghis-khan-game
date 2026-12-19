import React, { useMemo, useState } from 'react';
import { Search, UserCheck, Users, X } from 'lucide-react';
import { WANDERING_RECRUIT_COST } from '../engine/gameEngine';
import type { GameState } from '../types/game';

interface GeneralRosterModalProps {
  state: GameState;
  onRecruitWandering: (generalId: string) => void;
  onFocusCity: (col: number, row: number) => void;
  onClose: () => void;
}

type RosterTab = 'mine' | 'wandering' | 'unborn' | 'all' | 'deceased';

export const GeneralRosterModal: React.FC<GeneralRosterModalProps> = ({
  state,
  onRecruitWandering,
  onFocusCity,
  onClose,
}) => {
  const [tab, setTab] = useState<RosterTab>('mine');
  const [query, setQuery] = useState('');
  const [factionFilter, setFactionFilter] = useState<string>('all');

  const allGenerals = useMemo(() => Object.values(state.generals), [state.generals]);
  const playerCityIds = useMemo(
    () => new Set(Object.values(state.cities).filter((c) => c.factionId === state.playerFactionId).map((c) => c.id)),
    [state.cities, state.playerFactionId]
  );

  const counts = useMemo(() => {
    let mine = 0;
    let wandering = 0;
    let unborn = 0;
    let deceased = 0;
    for (const g of allGenerals) {
      if (g.status === 'active' && g.factionId === state.playerFactionId) mine++;
      if (g.status === 'wandering') wandering++;
      if (g.status === 'unborn') unborn++;
      if (g.status === 'deceased') deceased++;
    }
    return { mine, wandering, unborn, all: allGenerals.length, deceased };
  }, [allGenerals, state.playerFactionId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allGenerals
      .filter((g) => {
        if (tab === 'mine') return g.status === 'active' && g.factionId === state.playerFactionId;
        if (tab === 'wandering') return g.status === 'wandering';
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
        // Show player-city recruitable wandering generals first
        if (tab === 'wandering') {
          const aMine = playerCityIds.has(a.cityId) ? 0 : 1;
          const bMine = playerCityIds.has(b.cityId) ? 0 : 1;
          if (aMine !== bMine) return aMine - bMine;
        }
        if (a.isRuler !== b.isRuler) return a.isRuler ? -1 : 1;
        return b.leadership + b.combat + b.intellect + b.politics - (a.leadership + a.combat + a.intellect + a.politics);
      });
  }, [allGenerals, tab, factionFilter, query, state.playerFactionId, playerCityIds]);

  const visible = filtered.slice(0, 120);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} color="#f0c067" />
            <span>歐亞武將名鑑（共 {counts.all} 位 · 壽命：{state.lifespanMode === 'historical' ? '史實壽命' : '架空長壽'}）</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="sub-tabs" style={{ padding: '0 18px', marginTop: 10 }}>
          <button type="button" className={`sub-tab ${tab === 'mine' ? 'active' : ''}`} onClick={() => setTab('mine')}>
            我方現役 ({counts.mine})
          </button>
          <button type="button" className={`sub-tab ${tab === 'wandering' ? 'active' : ''}`} onClick={() => setTab('wandering')}>
            在野名將 ({counts.wandering})
          </button>
          <button type="button" className={`sub-tab ${tab === 'unborn' ? 'active' : ''}`} onClick={() => setTab('unborn')}>
            未登場子嗣 ({counts.unborn})
          </button>
          <button type="button" className={`sub-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
            全歐亞 ({counts.all})
          </button>
          <button type="button" className={`sub-tab ${tab === 'deceased' ? 'active' : ''}`} onClick={() => setTab('deceased')}>
            已故 ({counts.deceased})
          </button>
        </div>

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
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '66vh' }}>
          {filtered.length > visible.length && (
            <div style={{ fontSize: 11.5, color: '#bba98b', marginBottom: 8 }}>
              共符合 {filtered.length} 位，顯示前 {visible.length} 位（請使用搜尋欄縮小範圍）。
            </div>
          )}

          <div className="general-roster-grid">
            {visible.map((g) => {
              const faction = g.factionId ? state.factions[g.factionId] : null;
              const city = state.cities[g.cityId];
              const father = g.fatherId ? state.generals[g.fatherId] : null;
              const age = state.year - g.birthYear;
              const canRecruitHere =
                g.status === 'wandering' && playerCityIds.has(g.cityId);

              return (
                <div key={g.id} className="general-roster-card">
                  <img
                    src={g.portraitUrl}
                    alt={g.name}
                    className={`general-roster-avatar ${g.status === 'deceased' ? 'is-deceased' : ''}`}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = '/assets/portraits/custom/custom_01.svg';
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <strong style={{ fontSize: 13.5 }}>
                        {g.isRuler ? '👑 ' : ''}{g.name}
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
                      <span>統 <b>{g.leadership}</b></span>
                      <span>武 <b>{g.combat}</b></span>
                      <span>智 <b>{g.intellect}</b></span>
                      <span>政 <b>{g.politics}</b></span>
                      <span>忠 <b>{g.loyalty}</b></span>
                    </div>

                    <div style={{ fontSize: 10.5, color: '#a8c7b8', marginTop: 2 }}>
                      適性：騎{g.aptitudes.cavalry} 弓{g.aptitudes.archery} 步{g.aptitudes.infantry} 攻{g.aptitudes.siege} 水{g.aptitudes.naval}
                      {g.traits.length > 0 ? ` ｜ ${g.traits.join('・')}` : ''}
                    </div>

                    {g.treasureIds.length > 0 && (
                      <div style={{ fontSize: 10.5, color: '#f5ce74', marginTop: 2 }}>
                        寶物：{g.treasureIds.map((tid) => state.treasures[tid]?.name).filter(Boolean).join('、')}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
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
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
