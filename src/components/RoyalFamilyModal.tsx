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

/**
 * 王室總覽（Phase 4，SPEC §2.4）：王室後宮與互動宴會廳、王室子嗣與導師、待嫁公主與
 * 一門聯姻、王室紀事（繼承次數與已達成結局）。沿用 TalentDiscoveryModal
 * 的 modal-box／panel-card 版式。
 */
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

  const children = useMemo(
    () => getRoyalChildren(state, state.playerFactionId),
    [state]
  );
  const princesses = faction?.princesses ?? [];
  const consorts = faction?.harem ?? [];
  const candidates = useMemo(
    () => getMarriageCandidates(state, state.playerFactionId),
    [state]
  );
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Crown size={18} color="#f0c067" />
            <span>王室後宮・子嗣傳承（{state.year} 年）</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '72vh' }}>
          {lastResult && (
            <div
              style={{
                marginBottom: 10,
                fontSize: 13,
                color: lastResult.ok ? '#9cd177' : '#f5a599',
                lineHeight: 1.6,
              }}
            >
              {lastResult.text}
            </div>
          )}

          {/* 王室後宮・互動宴會 */}
          <div className="panel-card" style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: 14 }}>王室後宮・互動宴會</strong>
            <p style={{ fontSize: 12.5, color: '#bba98b', lineHeight: 1.7, margin: '6px 0' }}>
              每勢力每季限舉辦 1 次互動宴會；於宴會廳與妃子互動、答題可提升好感度至 100% 並進入夜晚寢宮誕下子嗣。
              新妃來源包含：開局皇后、戰場俘虜、滅國接收、歷史事件與年度伊斯蘭商人引介事件。
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {onOpenBanquet && ruler?.cityId && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!interactiveBanquetCheck.allowed}
                  title={interactiveBanquetCheck.allowed ? undefined : interactiveBanquetCheck.reason}
                  onClick={() => {
                    onClose();
                    onOpenBanquet(ruler.cityId);
                  }}
                >
                  <Sparkles size={13} /> 開啟互動宴會廳
                </button>
              )}
              {!interactiveBanquetCheck.allowed && interactiveBanquetCheck.reason && (
                <span style={{ fontSize: 12, color: '#f5a599' }}>{interactiveBanquetCheck.reason}</span>
              )}
              <span style={{ fontSize: 12, color: '#bba98b' }}>
                國庫：金 {(faction?.gold ?? 0).toLocaleString()}
              </span>
            </div>
            {consorts.length > 0 && (
              <div style={{ marginTop: 8, fontSize: 12.5, lineHeight: 1.8, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ width: '100%' }}>後宮妃子（{consorts.length} 位）：</div>
                {consorts.map((raw) => {
                  const c = resolveConsortDisplay(raw);
                  const photoUrl = resolveConsortPortraitUrl(raw.id, c.portraitUrl);
                  const isPregnant =
                    c.pregnantUntilTurn !== undefined && state.turn < c.pregnantUntilTurn;
                  const remain = isPregnant ? c.pregnantUntilTurn! - state.turn : 0;
                  const tendencyLabel = c.tendency ? TENDENCY_META[c.tendency]?.label : null;
                  const sourceLabel = c.source ? CONSORT_SOURCE_LABELS[c.source] : null;
                  return (
                    <span
                      key={c.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '3px 8px',
                        borderRadius: 8,
                        background: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.1)',
                      }}
                    >
                      <img
                        src={photoUrl}
                        alt={c.name}
                        style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <span>
                        {c.name}
                        {c.title ? `〔${c.title}〕` : ''}（{CULTURES[c.culture]?.shortName}
                        {sourceLabel ? `・${sourceLabel}` : ''}
                        {tendencyLabel ? `・${tendencyLabel}` : ''}・好感 {c.affection ?? 20}%
                        {isPregnant
                          ? `・懷孕休養（剩 ${remain} 回合，約 ${Math.max(1, Math.ceil(remain / TURNS_PER_SEASON))} 季臨盆）`
                          : ''}
                        {c.childrenCount > 0 ? `・育有 ${c.childrenCount} 子` : ''}）
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* 王室子嗣與導師 */}
          <div className="panel-card" style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: 14 }}>王室子嗣（{children.length} 位未成年）</strong>
            <p style={{ fontSize: 12.5, color: '#bba98b', lineHeight: 1.7, margin: '6px 0' }}>
              子嗣滿 {debutAge} 歲出仕（{state.growthMode === 'fast' ? '快速成長模式' : '標準 15 歲成年'}）；
              王子隨本勢力出仕，公主滿 {debutAge} 歲時由君主冊封（登錄女武將／冊封待嫁公主）。
              未成年時可指派重臣擔任導師（金 {MENTOR_COST_PER_SEASON}／季）：四維每季各 +1，20% 機率習得導師特技。
            </p>
            {children.length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#bba98b' }}>尚無未成年王室子嗣，可於都市舉辦互動宴會並於夜晚寢宮互動以誕下繼承人。</div>
            ) : (
              children.map((child) => {
                const age = state.year - child.birthYear;
                const mentor = child.mentorGeneralId ? state.generals[child.mentorGeneralId] : undefined;
                const selectedMentor = mentorByChild[child.id] ?? mentors[0]?.id ?? '';
                return (
                  <div
                    key={child.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: '8px 0',
                      borderBottom: '1px solid rgba(74, 56, 35, 0.5)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <img
                      src={child.portraitUrl}
                      alt={child.name}
                      style={{ width: 40, height: 40, borderRadius: 6, objectFit: 'cover' }}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <strong style={{ fontSize: 13 }}>
                        {child.name}（{child.gender === 'male' ? '王子' : '公主'}，{age} 歲／{debutAge} 歲成年）
                      </strong>
                      <div style={{ fontSize: 12, color: '#d7c8ab', lineHeight: 1.7 }}>
                        統 {child.leadership}／武 {child.combat}／智 {child.intellect}／政 {child.politics}
                        ｜適性：騎{child.aptitudes.cavalry} 弓{child.aptitudes.archery} 步
                        {child.aptitudes.infantry} 攻{child.aptitudes.siege} 水{child.aptitudes.naval}
                        ｜特技：{child.traits.join('・') || '無'}
                        ｜{child.traitNote ?? ''}
                      </div>
                      <div style={{ fontSize: 12, color: '#bba98b' }}>
                        導師：{mentor ? mentor.name : '未指派'}
                      </div>
                    </div>
                    {mentor ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const res = onRemoveMentor(child.id);
                          if (res) setLastResult({ text: res.ok ? `已解除「${child.name}」的導師。` : res.error ?? '解除失敗。', ok: res.ok });
                        }}
                      >
                        解除導師
                      </button>
                    ) : (
                      <>
                        <select
                          className="input-field"
                          value={selectedMentor}
                          onChange={(e) =>
                            setMentorByChild((prev) => ({ ...prev, [child.id]: e.target.value }))
                          }
                        >
                          {mentors.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}（智 {g.intellect}／政 {g.politics}）
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={!selectedMentor}
                          onClick={() => {
                            const res = onAssignMentor(child.id, selectedMentor);
                            if (res) setLastResult({ text: res.ok ? `已指派導師（每季金 ${MENTOR_COST_PER_SEASON}）。` : res.error ?? '指派失敗。', ok: res.ok });
                          }}
                        >
                          指派導師
                        </button>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 待嫁公主與一門聯姻 */}
          <div className="panel-card" style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: 14 }}>待嫁公主（{princesses.length} 位）</strong>
            <p style={{ fontSize: 12.5, color: '#bba98b', lineHeight: 1.7, margin: '6px 0' }}>
              將公主許配忠誠 ≥70 的將領（金 {ROYAL_MARRIAGE_COST}），該將晉升一門親族（忠誠固定 100、統率 +3「一門光環」）；
              公主亦可經「外交 → 王室聯姻」嫁往外國（關係 +50、雙方聲望 +5）。
            </p>
            {princesses.length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#bba98b' }}>目前無待嫁公主。</div>
            ) : (
              princesses.map((p) => {
                const selectedGeneral =
                  marryGeneralByPrincess[p.id] ?? candidates[0]?.id ?? '';
                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: '8px 0',
                      borderBottom: '1px solid rgba(74, 56, 35, 0.5)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <img
                      src={p.portraitUrl}
                      alt={p.name}
                      style={{ width: 40, height: 40, borderRadius: 6, objectFit: 'cover' }}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <strong style={{ fontSize: 13 }}>
                        公主「{p.name}」（{state.year - p.birthYear} 歲）
                      </strong>
                      <div style={{ fontSize: 12, color: '#d7c8ab', lineHeight: 1.7 }}>
                        統 {p.leadership}／武 {p.combat}／智 {p.intellect}／政 {p.politics}
                        ｜特技：{p.traits.join('・') || '無'}｜母系：
                        {CULTURES[p.motherCulture]?.shortName}
                      </div>
                    </div>
                    {candidates.length === 0 ? (
                      <span style={{ fontSize: 12, color: '#f5a599' }}>
                        無忠誠 ≥70 的可許配將領
                      </span>
                    ) : (
                      <>
                        <select
                          className="input-field"
                          value={selectedGeneral}
                          onChange={(e) =>
                            setMarryGeneralByPrincess((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                        >
                          {candidates.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}（忠 {g.loyalty}／統 {g.leadership}）
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={!selectedGeneral}
                          onClick={() => {
                            const res = onMarryPrincess(p.id, selectedGeneral);
                            if (res) setLastResult({ text: res.ok ? '一門聯姻已成！詳見編年史。' : res.error ?? '聯姻失敗。', ok: res.ok });
                          }}
                        >
                          許配（金 {ROYAL_MARRIAGE_COST}）
                        </button>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 王室紀事 */}
          <div className="panel-card">
            <strong style={{ fontSize: 14 }}>王室紀事</strong>
            <div style={{ fontSize: 12.5, color: '#d7c8ab', lineHeight: 1.9, marginTop: 6 }}>
              <div>
                王室繼承：{(faction?.successionCount ?? 0)} 代
              </div>
              <div>
                核心文化圈（{faction ? CULTURES[faction.culture]?.shortName : ''}）：本國 {coreCities.owned}／全歐亞{' '}
                {coreCities.total} 城
                {coreCities.total > 0
                  ? `（佔比 ${Math.round((coreCities.owned / coreCities.total) * 100)}%）`
                  : ''}
              </div>
              <div>跨文化商隊交易：{faction?.crossCultureCaravanTrips ?? 0} 趟</div>
              <div>連續和平季數：{faction?.peaceSeasons ?? 0} 季（萬國來朝結局須維持 8 季）</div>
              <div>
                已達成結局：
                {(state.endingsAchieved ?? []).length === 0
                  ? '尚無'
                  : (state.endingsAchieved ?? []).map((k) => ENDING_INFO[k].title).join('、')}
              </div>
            </div>
            <div style={{ fontSize: 12, color: '#bba98b', marginTop: 6, display: 'flex', gap: 6 }}>
              <Sparkles size={13} />
              <span>結局於季末結算後檢查，達成時彈出結局畫面，之後仍可繼續遊戲。</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
