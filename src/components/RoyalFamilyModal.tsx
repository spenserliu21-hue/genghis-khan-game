import React, { useMemo, useState } from 'react';
import { Crown, Sparkles, X } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import { TURNS_PER_SEASON } from '../utils/calendar';
import { canStartCityBanquet, TENDENCY_META } from '../engine/banquetEngine';
import { CONSORT_SOURCE_LABELS } from '../engine/consortAcquisition';
import {
  getDebutAge,
  getMarriageCandidates,
  getRoyalChildren,
  getRulerGeneral,
  MENTOR_COST_PER_SEASON,
  ROYAL_MARRIAGE_COST,
  ENDING_INFO,
} from '../engine/royalFamily';
import type { GameState } from '../types/game';
import { resolveConsortDisplay, resolveConsortPortraitUrl } from '../utils/consortPhotoStore';

interface RoyalFamilyModalProps {
  state: GameState;
  onClose: () => void;
  onAssignMentor: (childId: string, mentorGeneralId: string) => { ok: boolean; error?: string } | null;
  onRemoveMentor: (childId: string) => { ok: boolean; error?: string } | null;
  onMarryPrincess: (
    princessId: string,
    generalId: string
  ) => { ok: boolean; error?: string } | null;
  onOpenBanquet?: (cityId: string) => void;
}

const CONSORT_PAGE_SIZE = 10;
const CHILD_PAGE_SIZE = 4;
const PRINCESS_PAGE_SIZE = 3;

export const RoyalFamilyModal: React.FC<RoyalFamilyModalProps> = ({
  state,
  onClose,
  onAssignMentor,
  onRemoveMentor,
  onMarryPrincess,
  onOpenBanquet,
}) => {
  const faction = state.factions[state.playerFactionId];
  const ruler = useMemo(() => getRulerGeneral(state, state.playerFactionId), [state]);
  const debutAge = getDebutAge(state);
  const [mentorByChild, setMentorByChild] = useState<Record<string, string>>({});
  const [marryGeneralByPrincess, setMarryGeneralByPrincess] = useState<Record<string, string>>({});
  const [lastResult, setLastResult] = useState<{ text: string; ok: boolean } | null>(null);
  const [consortPage, setConsortPage] = useState(0);
  const [childPage, setChildPage] = useState(0);
  const [princessPage, setPrincessPage] = useState(0);

  const children = useMemo(() => getRoyalChildren(state, state.playerFactionId), [state]);
  const princesses = faction?.princesses ?? [];
  const consorts = faction?.harem ?? [];
  const candidates = useMemo(() => getMarriageCandidates(state, state.playerFactionId), [state]);
  const mentors = useMemo(
    () =>
      Object.values(state.generals)
        .filter((g) => g.factionId === state.playerFactionId && g.status === 'active')
        .sort((a, b) => b.intellect + b.politics - (a.intellect + a.politics)),
    [state]
  );
  const interactiveBanquetCheck = ruler?.cityId
    ? canStartCityBanquet(state, ruler.cityId)
    : { allowed: false, reason: '君主目前不在位或未駐紮都市。' };
  const coreCities = useMemo(() => {
    if (!faction) return { owned: 0, total: 0 };
    const all = Object.values(state.cities).filter((c) => c.culture === faction.culture);
    return { owned: all.filter((c) => c.factionId === faction.id).length, total: all.length };
  }, [state.cities, faction]);

  const consortPages = Math.max(1, Math.ceil(consorts.length / CONSORT_PAGE_SIZE));
  const safeConsortPage = Math.min(consortPage, consortPages - 1);
  const visibleConsorts = consorts.slice(
    safeConsortPage * CONSORT_PAGE_SIZE,
    (safeConsortPage + 1) * CONSORT_PAGE_SIZE
  );

  const childPages = Math.max(1, Math.ceil(children.length / CHILD_PAGE_SIZE));
  const safeChildPage = Math.min(childPage, childPages - 1);
  const visibleChildren = children.slice(
    safeChildPage * CHILD_PAGE_SIZE,
    (safeChildPage + 1) * CHILD_PAGE_SIZE
  );

  const princessPages = Math.max(1, Math.ceil(princesses.length / PRINCESS_PAGE_SIZE));
  const safePrincessPage = Math.min(princessPage, princessPages - 1);
  const visiblePrincesses = princesses.slice(
    safePrincessPage * PRINCESS_PAGE_SIZE,
    (safePrincessPage + 1) * PRINCESS_PAGE_SIZE
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="koei-modal koei-modal-md" onClick={(e) => e.stopPropagation()}>
        {/* 頂部標題與開啟宴會 */}
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Crown size={16} color="#f5ce72" />
              王室後宮・子嗣傳承（{state.year} 年）
            </div>
            <span className="koei-meta-pill">國庫 金 {(faction?.gold ?? 0).toLocaleString()}</span>
            {ruler && <span className="koei-meta-pill">君主：{ruler.name}</span>}
          </div>
          <div className="koei-header-right">
            {onOpenBanquet && ruler?.cityId && (
              <button
                type="button"
                className="koei-seal-btn is-gold"
                disabled={!interactiveBanquetCheck.allowed}
                title={interactiveBanquetCheck.allowed ? '每季限辦 1 次互動宴會' : interactiveBanquetCheck.reason}
                onClick={() => {
                  onClose();
                  onOpenBanquet(ruler.cityId);
                }}
              >
                <Sparkles size={13} /> 開啟互動宴會廳
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {(lastResult || (!interactiveBanquetCheck.allowed && interactiveBanquetCheck.reason)) && (
          <div className="koei-topbar" style={{ minHeight: 28, padding: '4px 12px', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, color: lastResult ? (lastResult.ok ? '#9cd177' : '#f5a599') : '#bba98b' }}>
              {lastResult ? lastResult.text : `宴會提示：${interactiveBanquetCheck.reason}`}
            </span>
          </div>
        )}

        {/* 左右雙欄：左後宮 / 右子嗣＋公主＋紀事 */}
        <div className="koei-split" style={{ gridTemplateColumns: '1.08fr 1fr' }}>
          {/* 左欄：王室後宮 */}
          <div className="koei-pane koei-pane-border">
            <div className="koei-section-bar">
              <span>後宮妃子（{consorts.length} 位）</span>
              <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 500 }}>好感 100% 可入寢宮誕嗣</span>
            </div>
            {consorts.length === 0 ? (
              <div className="koei-desk-card" style={{ fontSize: 12, color: '#bba98b' }}>
                後宮暫無妃子。新妃來源包含：開局皇后、戰場俘虜、滅國接收、歷史事件與年度商人引介。
              </div>
            ) : (
              <div className="koei-cmd-grid-2" style={{ flex: 1, alignContent: 'start' }}>
                {visibleConsorts.map((raw) => {
                  const c = resolveConsortDisplay(raw);
                  const photoUrl = resolveConsortPortraitUrl(raw.id, c.portraitUrl);
                  const isPregnant = c.pregnantUntilTurn !== undefined && state.turn < c.pregnantUntilTurn;
                  const remain = isPregnant ? c.pregnantUntilTurn! - state.turn : 0;
                  const tendencyLabel = c.tendency ? TENDENCY_META[c.tendency]?.label : null;
                  const sourceLabel = c.source ? CONSORT_SOURCE_LABELS[c.source] : null;
                  const aff = c.affection ?? 20;
                  return (
                    <div
                      key={c.id}
                      className="koei-cmd-tile"
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: '6px 8px' }}
                    >
                      <img
                        src={photoUrl}
                        alt={c.name}
                        style={{ width: 38, height: 38, borderRadius: 5, objectFit: 'cover', border: '1px solid rgba(255,155,179,0.45)', flexShrink: 0 }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                          <strong style={{ fontSize: 12, color: '#fff0d4', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.name}
                          </strong>
                          <span style={{ fontSize: 10.5, color: aff >= 100 ? '#ff9bb3' : '#f3d485', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                            好感 {aff}%
                          </span>
                        </div>
                        <div style={{ height: 4, borderRadius: 99, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(100, aff)}%`, height: '100%', background: aff >= 100 ? '#ff7da0' : '#d8aa4c' }} />
                        </div>
                        <div style={{ fontSize: 10, color: '#bba98b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {CULTURES[c.culture]?.shortName}
                          {tendencyLabel ? `・${tendencyLabel}` : ''}
                          {sourceLabel ? `・${sourceLabel}` : ''}
                        </div>
                        {(isPregnant || c.childrenCount > 0) && (
                          <div style={{ fontSize: 10, color: isPregnant ? '#ffd86b' : '#9be8bd' }}>
                            {isPregnant
                              ? `懷孕休養（剩${remain}回／約${Math.max(1, Math.ceil(remain / TURNS_PER_SEASON))}季）`
                              : `育有 ${c.childrenCount} 子`}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {consortPages > 1 && (
              <div className="koei-pager">
                <span>第 {safeConsortPage + 1} / {consortPages} 頁</span>
                <div className="koei-pager-btns">
                  <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 10.5 }} disabled={safeConsortPage === 0} onClick={() => setConsortPage((p) => Math.max(0, p - 1))}>上頁</button>
                  <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 10.5 }} disabled={safeConsortPage >= consortPages - 1} onClick={() => setConsortPage((p) => Math.min(consortPages - 1, p + 1))}>下頁</button>
                </div>
              </div>
            )}
          </div>

          {/* 右欄：子嗣、公主、紀事 */}
          <div className="koei-pane">
            {/* 1. 未成年子嗣 */}
            <div className="koei-section-bar">
              <span>王室子嗣（{children.length} 位・{debutAge} 歲出仕）</span>
              <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 500 }}>導師 金{MENTOR_COST_PER_SEASON}/季</span>
            </div>
            <div className="koei-desk-card" style={{ gap: 5, padding: '6px 8px' }}>
              {children.length === 0 ? (
                <div style={{ fontSize: 11.5, color: '#bba98b' }}>
                  尚無未成年子嗣（可透過宴會好感滿 100% 入寢宮誕下）。
                </div>
              ) : (
                visibleChildren.map((child) => {
                  const age = state.year - child.birthYear;
                  const mentor = child.mentorGeneralId ? state.generals[child.mentorGeneralId] : undefined;
                  const selectedMentor = mentorByChild[child.id] ?? mentors[0]?.id ?? '';
                  return (
                    <div
                      key={child.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        paddingBottom: 5,
                        borderBottom: '1px solid rgba(201,162,82,0.16)',
                      }}
                    >
                      <img
                        src={child.portraitUrl}
                        alt={child.name}
                        style={{ width: 32, height: 32, borderRadius: 4, objectFit: 'cover', flexShrink: 0 }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#f5e2b5' }}>
                          {child.name} <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 400 }}>{child.gender === 'male' ? '王子' : '公主'}・{age}歲</span>
                        </div>
                        <div style={{ fontSize: 10.5, color: '#d7c8ab' }}>
                          統{child.leadership} 武{child.combat} 智{child.intellect} 政{child.politics}｜{child.traits.join('・') || '無特技'}
                        </div>
                      </div>
                      {mentor ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <span style={{ fontSize: 10.5, color: '#9be8bd' }}>師:{mentor.name}</span>
                          <button
                            type="button"
                            className="koei-seal-btn"
                            style={{ padding: '2px 6px', fontSize: 10.5 }}
                            onClick={() => {
                              const res = onRemoveMentor(child.id);
                              if (res) setLastResult({ text: res.ok ? `已解除「${child.name}」的導師。` : res.error ?? '解除失敗。', ok: res.ok });
                            }}
                          >
                            解除
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <select
                            className="input-field"
                            style={{ fontSize: 10.5, padding: '2px 4px', maxWidth: 112 }}
                            value={selectedMentor}
                            onChange={(e) => setMentorByChild((prev) => ({ ...prev, [child.id]: e.target.value }))}
                          >
                            {mentors.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}({g.intellect}/{g.politics})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="koei-seal-btn is-gold"
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                            disabled={!selectedMentor}
                            onClick={() => {
                              const res = onAssignMentor(child.id, selectedMentor);
                              if (res) setLastResult({ text: res.ok ? `已指派導師（每季金 ${MENTOR_COST_PER_SEASON}）。` : res.error ?? '指派失敗。', ok: res.ok });
                            }}
                          >
                            指派
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              {childPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5, fontSize: 10.5 }}>
                  <button type="button" className="koei-seal-btn" style={{ padding: '1px 6px', fontSize: 10 }} disabled={safeChildPage === 0} onClick={() => setChildPage((p) => p - 1)}>上頁</button>
                  <span style={{ color: '#bba98b' }}>{safeChildPage + 1}/{childPages}</span>
                  <button type="button" className="koei-seal-btn" style={{ padding: '1px 6px', fontSize: 10 }} disabled={safeChildPage >= childPages - 1} onClick={() => setChildPage((p) => p + 1)}>下頁</button>
                </div>
              )}
            </div>

            {/* 2. 待嫁公主 */}
            <div className="koei-section-bar">
              <span>待嫁公主（{princesses.length} 位・許配忠≥70 將）</span>
              <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 500 }}>金{ROYAL_MARRIAGE_COST}</span>
            </div>
            <div className="koei-desk-card" style={{ gap: 5, padding: '6px 8px' }}>
              {princesses.length === 0 ? (
                <div style={{ fontSize: 11.5, color: '#bba98b' }}>目前無待嫁公主。</div>
              ) : (
                visiblePrincesses.map((p) => {
                  const selectedGeneral = marryGeneralByPrincess[p.id] ?? candidates[0]?.id ?? '';
                  return (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        paddingBottom: 5,
                        borderBottom: '1px solid rgba(201,162,82,0.16)',
                      }}
                    >
                      <img
                        src={p.portraitUrl}
                        alt={p.name}
                        style={{ width: 32, height: 32, borderRadius: 4, objectFit: 'cover', flexShrink: 0 }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#f5e2b5' }}>
                          {p.name} <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 400 }}>{state.year - p.birthYear}歲・{CULTURES[p.motherCulture]?.shortName}</span>
                        </div>
                        <div style={{ fontSize: 10.5, color: '#d7c8ab' }}>
                          統{p.leadership} 武{p.combat} 智{p.intellect} 政{p.politics}
                        </div>
                      </div>
                      {candidates.length === 0 ? (
                        <span style={{ fontSize: 10.5, color: '#f5a599' }}>無忠≥70將</span>
                      ) : (
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <select
                            className="input-field"
                            style={{ fontSize: 10.5, padding: '2px 4px', maxWidth: 112 }}
                            value={selectedGeneral}
                            onChange={(e) => setMarryGeneralByPrincess((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          >
                            {candidates.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}(忠{g.loyalty})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="koei-seal-btn is-gold"
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                            disabled={!selectedGeneral}
                            onClick={() => {
                              const res = onMarryPrincess(p.id, selectedGeneral);
                              if (res) setLastResult({ text: res.ok ? '一門聯姻已成！詳見編年史。' : res.error ?? '聯姻失敗。', ok: res.ok });
                            }}
                          >
                            許配
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              {princessPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5, fontSize: 10.5 }}>
                  <button type="button" className="koei-seal-btn" style={{ padding: '1px 6px', fontSize: 10 }} disabled={safePrincessPage === 0} onClick={() => setPrincessPage((p) => p - 1)}>上頁</button>
                  <span style={{ color: '#bba98b' }}>{safePrincessPage + 1}/{princessPages}</span>
                  <button type="button" className="koei-seal-btn" style={{ padding: '1px 6px', fontSize: 10 }} disabled={safePrincessPage >= princessPages - 1} onClick={() => setPrincessPage((p) => p + 1)}>下頁</button>
                </div>
              )}
            </div>

            {/* 3. 王室紀事 */}
            <div className="koei-section-bar" style={{ marginTop: 'auto' }}>
              <span>王室紀事與霸業進度</span>
            </div>
            <div className="koei-kpi-strip">
              <div className="koei-kpi-cell">
                <span className="koei-kpi-label">王室繼承</span>
                <span className="koei-kpi-val">{faction?.successionCount ?? 0} 代</span>
              </div>
              <div className="koei-kpi-cell">
                <span className="koei-kpi-label">核心文化圈</span>
                <span className="koei-kpi-val">
                  {coreCities.owned}/{coreCities.total}（{coreCities.total > 0 ? Math.round((coreCities.owned / coreCities.total) * 100) : 0}%）
                </span>
              </div>
              <div className="koei-kpi-cell">
                <span className="koei-kpi-label">跨文化商隊</span>
                <span className="koei-kpi-val">{faction?.crossCultureCaravanTrips ?? 0} 趟</span>
              </div>
              <div className="koei-kpi-cell">
                <span className="koei-kpi-label">連續和平</span>
                <span className="koei-kpi-val">{faction?.peaceSeasons ?? 0} / 8 季</span>
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: '#d7c8ab', padding: '4px 8px', borderRadius: 4, background: 'rgba(12,9,6,0.55)', border: '1px solid rgba(201,162,82,0.22)' }}>
              已達成結局：
              <strong style={{ color: '#f5d98e', marginLeft: 4 }}>
                {(state.endingsAchieved ?? []).length === 0
                  ? '尚無'
                  : (state.endingsAchieved ?? []).map((k) => ENDING_INFO[k].title).join('、')}
              </strong>
            </div>
          </div>
        </div>

        <div className="koei-footer">
          <span>公主亦可於「外交 → 王室聯姻」嫁往外國（關係 +50、雙方聲望 +5）；結局於季末檢查。</span>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
