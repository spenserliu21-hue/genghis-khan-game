import React, { useMemo, useState } from 'react';
import { Crown, Heart, Sparkles, X } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import {
  BANQUET_COST,
  canHoldBanquet,
  getDebutAge,
  getMarriageCandidates,
  getRoyalChildren,
  MENTOR_COST_PER_SEASON,
  ROYAL_MARRIAGE_COST,
  ENDING_INFO,
} from '../engine/royalFamily';
import type { CultureId, GameState } from '../types/game';

interface RoyalFamilyModalProps {
  state: GameState;
  onClose: () => void;
  onHoldBanquet: (culture: CultureId) => { ok: boolean; error?: string } | null;
  onAssignMentor: (childId: string, mentorGeneralId: string) => { ok: boolean; error?: string } | null;
  onRemoveMentor: (childId: string) => { ok: boolean; error?: string } | null;
  onMarryPrincess: (
    princessId: string,
    generalId: string
  ) => { ok: boolean; error?: string } | null;
}

/**
 * 王室總覽（Phase 4，SPEC §2.4）：後宮宴飲、王室子嗣與導師、待嫁公主與
 * 一門聯姻、王室紀事（繼承次數與已達成結局）。沿用 TalentDiscoveryModal
 * 的 modal-box／panel-card 版式。
 */
export const RoyalFamilyModal: React.FC<RoyalFamilyModalProps> = ({
  state,
  onClose,
  onHoldBanquet,
  onAssignMentor,
  onRemoveMentor,
  onMarryPrincess,
}) => {
  const faction = state.factions[state.playerFactionId];
  const debutAge = getDebutAge(state);
  const [culture, setCulture] = useState<CultureId>(() => {
    const first = (Object.keys(CULTURES) as CultureId[]).find((c) => c !== faction?.culture);
    return first ?? 'mongol';
  });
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
  const banquetCheck = canHoldBanquet(state, state.playerFactionId, culture);
  const cultureOptions = (Object.keys(CULTURES) as CultureId[]).filter(
    (c) => c !== faction?.culture
  );
  const coreCities = useMemo(() => {
    if (!faction) return { owned: 0, total: 0 };
    const all = Object.values(state.cities).filter((c) => c.culture === faction.culture);
    return { owned: all.filter((c) => c.factionId === faction.id).length, total: all.length };
  }, [state.cities, faction]);

  const handleBanquet = () => {
    const res = onHoldBanquet(culture);
    if (res) setLastResult({ text: res.ok ? '宴飲已舉辦，詳見編年史。' : res.error ?? '宴飲失敗。', ok: res.ok });
  };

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

          {/* 後宮宴飲 */}
          <div className="panel-card" style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: 14 }}>後宮宴飲（金 {BANQUET_COST}／季）</strong>
            <p style={{ fontSize: 12.5, color: '#bba98b', lineHeight: 1.7, margin: '6px 0' }}>
              每季可舉辦 1 次宴飲，迎娶異文化圈妃子；60% 機率誕下混血子嗣（父方四維 ×45%＋母方資質 ×35%＋隨機波動 ×20%），
              子嗣適性繼承雙文化圈之長。妃子文化圈須與本國不同。
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="input-field"
                value={culture}
                onChange={(e) => setCulture(e.target.value as CultureId)}
              >
                {cultureOptions.map((c) => (
                  <option key={c} value={c}>
                    {CULTURES[c].name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!banquetCheck.allowed || (faction?.gold ?? 0) < BANQUET_COST}
                title={banquetCheck.allowed ? undefined : banquetCheck.reason}
                onClick={handleBanquet}
              >
                <Heart size={14} /> 舉辦宴飲（金 {BANQUET_COST}）
              </button>
              {!banquetCheck.allowed && banquetCheck.reason && (
                <span style={{ fontSize: 12, color: '#f5a599' }}>{banquetCheck.reason}</span>
              )}
              <span style={{ fontSize: 12, color: '#bba98b' }}>
                國庫：金 {(faction?.gold ?? 0).toLocaleString()}
              </span>
            </div>
            {consorts.length > 0 && (
              <div style={{ marginTop: 8, fontSize: 12.5, lineHeight: 1.8 }}>
                後宮妃子（{consorts.length} 位）：
                {consorts.map((c) => (
                  <span key={c.id} style={{ marginRight: 10 }}>
                    {c.name}（{CULTURES[c.culture]?.shortName}，{c.wedYear} 年入宮
                    {c.childrenCount > 0 ? `，育有 ${c.childrenCount} 子` : ''}）
                  </span>
                ))}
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
              <div style={{ fontSize: 12.5, color: '#bba98b' }}>尚無未成年王室子嗣，舉辦後宮宴飲以誕下繼承人。</div>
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
