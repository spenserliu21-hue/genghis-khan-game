import React, { useEffect, useMemo, useState } from 'react';
import {
  Gift,
  Heart,
  MessageCircle,
  Moon,
  Music,
  Sparkles,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { CULTURES } from '../data/cultures';
import {
  answerBanquetQuiz,
  BANQUET_ACTION_COSTS,
  BANQUET_CONSORT_COST,
  BANQUET_GENERAL_COST,
  BANQUET_MAX_SEATS,
  BANQUET_MAX_STAMINA,
  BANQUET_PREGNANCY_COOLDOWN_TURNS,
  calculateBanquetCost,
  canStartCityBanquet,
  createBanquetSession,
  CULTURE_BANQUET_THEMES,
  finishBanquetHall,
  getBanquetCandidates,
  performBanquetAction,
  resolveBedchamberNight,
  TENDENCY_META,
  type BanquetActionType,
  type BanquetSession,
} from '../engine/banquetEngine';
import type { GameState } from '../types/game';
import { playBanquetBandPhrase, playSfx } from '../utils/sound';
import { resolveConsortDisplay, resolveConsortPortraitUrl } from '../utils/consortPhotoStore';

const SECRET_BEDCHAMBER_SLIDES = [
  '/assets/consorts/JPG/224751_0.jpg',
  '/assets/consorts/JPG/224752_0.jpg',
] as const;
const SECRET_SLIDE_DURATION_MS = 10000;

interface BanquetModalProps {
  state: GameState;
  cityId: string;
  soundEnabled: boolean;
  secretSceneUnlocked?: boolean;
  onStartBanquet: (nextState: GameState) => void;
  onFinishBanquet: (session: BanquetSession) => void;
  onClose: () => void;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
}

export const BanquetModal: React.FC<BanquetModalProps> = ({
  state,
  cityId,
  soundEnabled,
  secretSceneUnlocked = false,
  onStartBanquet,
  onFinishBanquet,
  onClose,
  onNotify,
}) => {
  const city = state.cities[cityId];
  const faction = state.factions[state.playerFactionId];
  const theme =
    CULTURE_BANQUET_THEMES[city?.culture ?? 'mongol'] ?? CULTURE_BANQUET_THEMES.mongol;

  const startCheck = useMemo(() => canStartCityBanquet(state, cityId), [state, cityId]);
  const candidates = useMemo(() => getBanquetCandidates(state, cityId), [state, cityId]);

  const [selectedGeneralIds, setSelectedGeneralIds] = useState<string[]>([]);
  const [selectedConsortIds, setSelectedConsortIds] = useState<string[]>([]);

  const [session, setSession] = useState<BanquetSession | null>(null);
  const [activeGuestId, setActiveGuestId] = useState<string | null>(null);
  const [quizFeedback, setQuizFeedback] = useState<{
    correct: boolean;
    consortName: string;
    correctAnswer: string;
    question: string;
  } | null>(null);
  const [bandPulse, setBandPulse] = useState(0);
  const [bedchamberChoiceId, setBedchamberChoiceId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [secretSlideIndex, setSecretSlideIndex] = useState<number | null>(null);
  const [secretRemainingSec, setSecretRemainingSec] = useState<number>(10);
  const [pendingFinishedSession, setPendingFinishedSession] = useState<BanquetSession | null>(null);

  const totalSeats = selectedGeneralIds.length + selectedConsortIds.length;
  const totalCost = calculateBanquetCost(
    selectedGeneralIds.length,
    selectedConsortIds.length
  );

  // 文化樂隊律動動畫
  useEffect(() => {
    if (!session || session.phase !== 'banquet') return;
    const t = window.setInterval(() => setBandPulse((p) => p + 1), 450);
    return () => window.clearInterval(t);
  }, [session?.phase]);

  // 進入寢宮預設選第一位滿好感妃子
  useEffect(() => {
    if (session?.phase === 'bedchamber' && session.bedchamberCandidateIds.length > 0) {
      setBedchamberChoiceId((cur) => cur ?? session.bedchamberCandidateIds[0]);
    }
  }, [session?.phase, session?.bedchamberCandidateIds]);

  // 暗鍵解鎖之良宵特別放映：每張 10 秒，播完進入結算畫面
  useEffect(() => {
    if (secretSlideIndex === null) return;
    setSecretRemainingSec(Math.round(SECRET_SLIDE_DURATION_MS / 1000));
    const tick = window.setInterval(() => {
      setSecretRemainingSec((s) => Math.max(1, s - 1));
    }, 1000);
    const timer = window.setTimeout(() => {
      if (secretSlideIndex + 1 < SECRET_BEDCHAMBER_SLIDES.length) {
        setSecretSlideIndex(secretSlideIndex + 1);
      } else {
        setSecretSlideIndex(null);
        if (pendingFinishedSession) {
          setSession(pendingFinishedSession);
          setPendingFinishedSession(null);
        }
      }
    }, SECRET_SLIDE_DURATION_MS);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timer);
    };
  }, [secretSlideIndex, pendingFinishedSession]);

  const toggleGeneral = (id: string) => {
    setInviteError(null);
    setSelectedGeneralIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (totalSeats >= BANQUET_MAX_SEATS) {
        setInviteError(`席位上限為 ${BANQUET_MAX_SEATS} 人。`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const toggleConsort = (id: string) => {
    setInviteError(null);
    setSelectedConsortIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (totalSeats >= BANQUET_MAX_SEATS) {
        setInviteError(`席位上限為 ${BANQUET_MAX_SEATS} 人。`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleStart = () => {
    setInviteError(null);
    const res = createBanquetSession(
      state,
      cityId,
      {
        generalIds: selectedGeneralIds,
        consortIds: selectedConsortIds,
      },
      (Date.now() % 2147483646) + 1
    );
    if (!res.ok) {
      setInviteError(res.error);
      return;
    }
    onStartBanquet(res.state);
    setSession(res.session);
    setActiveGuestId(res.session.guests[0]?.id ?? null);
    playBanquetBandPhrase(theme.notes, soundEnabled);
  };

  const handleAction = (action: BanquetActionType) => {
    if (!session || !activeGuestId) return;
    const res = performBanquetAction(session, action, activeGuestId);
    if (!res.ok) {
      onNotify(res.error ?? '無法執行此互動。', 'error');
      return;
    }
    setSession(res.session);
    if (res.quizTriggered) {
      playSfx('milestone', soundEnabled);
    } else {
      playSfx(action === 'gift_consort' ? 'coin' : 'click', soundEnabled);
    }
  };

  const handleAnswerQuiz = (optionIndex: number) => {
    if (!session || !session.pendingQuiz) return;
    const q = session.pendingQuiz;
    const res = answerBanquetQuiz(session, optionIndex);
    if (!res.ok) return;
    setSession(res.session);
    setQuizFeedback({
      correct: Boolean(res.correct),
      consortName: q.consortName,
      correctAnswer: res.correctAnswer ?? '',
      question: q.question,
    });
    playSfx(res.correct ? 'milestone' : 'demolish', soundEnabled);
  };

  const handleEndHall = () => {
    if (!session) return;
    const next = finishBanquetHall(session);
    if (next.phase === 'finished') {
      onFinishBanquet(next);
      return;
    }
    setSession(next);
    playBanquetBandPhrase(theme.notes, soundEnabled);
  };

  const handleBedchamberConfirm = () => {
    if (!session || !bedchamberChoiceId) return;
    const res = resolveBedchamberNight(session, bedchamberChoiceId);
    if (!res.ok) return;
    playSfx(res.conceived ? 'milestone' : 'turn', soundEnabled);
    if (secretSceneUnlocked) {
      setPendingFinishedSession(res.session);
      setSecretSlideIndex(0);
      setSecretRemainingSec(10);
      return;
    }
    setSession(res.session);
  };

  const handlePlayBand = () => {
    playBanquetBandPhrase(theme.notes, soundEnabled);
  };

  if (!city || !faction) return null;

  /* -------------------- 階段 1：邀請入席 -------------------- */
  if (!session) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div
          className="modal-box modal-lg"
          onClick={(e) => e.stopPropagation()}
          style={{
            background: theme.bgGradient,
            border: `1px solid ${theme.accentColor}`,
            maxWidth: 920,
            width: '94vw',
          }}
        >
          <div className="modal-header" style={{ borderBottomColor: 'rgba(255,255,255,0.14)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Music size={19} color={theme.accentColor} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>
                  {theme.hallTitle}（{city.name}・宴會籌備）
                </div>
                <div style={{ fontSize: 11.5, color: '#e2d2b5', fontWeight: 400 }}>
                  服飾：{theme.attireLabel} ｜ 樂隊：{theme.bandName}（
                  {theme.instruments.join('・')}）
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>

          <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '72vh' }}>
            {!startCheck.allowed && (
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid rgba(245,165,153,0.6)',
                  background: 'rgba(245,165,153,0.12)',
                  color: '#ffd0c7',
                  marginBottom: 10,
                  fontSize: 13,
                }}
              >
                {startCheck.reason}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(0,0,0,0.32)',
                marginBottom: 12,
                fontSize: 12.5,
              }}
            >
              <div>
                席位：<strong style={{ color: theme.accentColor }}>{totalSeats}</strong> /{' '}
                {BANQUET_MAX_SEATS} 人（將軍每人金 {BANQUET_GENERAL_COST}・妃子每人金{' '}
                {BANQUET_CONSORT_COST}）
              </div>
              <div>
                本場費用：
                <strong
                  style={{ color: totalCost > faction.gold ? '#f5a599' : '#ffe375' }}
                >
                  金 {totalCost.toLocaleString()}
                </strong>{' '}
                ／ 國庫 金 {faction.gold.toLocaleString()}
              </div>
              <div style={{ color: '#e2d2b5' }}>
                君主體力：固定 {BANQUET_MAX_STAMINA} 點
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 12,
              }}
            >
              {/* 左欄：將軍名單 */}
              <div
                className="panel-card"
                style={{ background: 'rgba(0,0,0,0.28)', borderColor: 'rgba(255,255,255,0.14)' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Users size={15} color={theme.accentColor} />
                  <strong>駐城將軍（每人金 {BANQUET_GENERAL_COST}，提升忠誠）</strong>
                </div>
                {candidates.generals.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: '#bba98b' }}>此城暫無其他可邀請將軍。</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
                    {candidates.generals.map((g) => {
                      const picked = selectedGeneralIds.includes(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => toggleGeneral(g.id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '6px 8px',
                            borderRadius: 6,
                            border: `1px solid ${picked ? theme.accentColor : 'rgba(255,255,255,0.14)'}`,
                            background: picked ? 'rgba(255,216,107,0.16)' : 'rgba(20,16,12,0.55)',
                            color: '#fff5e0',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <img
                            src={g.portraitUrl}
                            alt={g.name}
                            style={{ width: 34, height: 34, borderRadius: 5, objectFit: 'cover' }}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700 }}>{g.name}</div>
                            <div style={{ fontSize: 11, color: '#d8c298' }}>
                              忠誠 {g.loyalty} · 統{g.leadership} 武{g.combat} 智{g.intellect}
                            </div>
                          </div>
                          <span style={{ fontSize: 11, color: picked ? theme.accentColor : '#aaa' }}>
                            {picked ? '已入席' : '+ 邀請'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 右欄：後宮妃子名單 */}
              <div
                className="panel-card"
                style={{ background: 'rgba(0,0,0,0.28)', borderColor: 'rgba(255,255,255,0.14)' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Heart size={15} color="#ff9bb3" />
                  <strong>後宮妃子（每人金 {BANQUET_CONSORT_COST}，滿好感入寢宮）</strong>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
                  {candidates.availableConsorts.map((raw) => {
                    const c = resolveConsortDisplay(raw);
                    const cPhoto = resolveConsortPortraitUrl(raw.id, c.portraitUrl, raw.name);
                    const picked = selectedConsortIds.includes(c.id);
                    const meta = TENDENCY_META[c.tendency ?? 'scholarship'];
                    const aff = c.affection ?? 20;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleConsort(c.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 8px',
                          borderRadius: 6,
                          border: `1px solid ${picked ? '#ff9bb3' : 'rgba(255,255,255,0.14)'}`,
                          background: picked ? 'rgba(255,155,179,0.2)' : 'rgba(20,16,12,0.55)',
                          color: '#fff5e0',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        {cPhoto && (
                          <img
                            src={cPhoto}
                            alt={c.name}
                            style={{ width: 34, height: 34, borderRadius: 5, objectFit: 'cover' }}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                            {c.name}{' '}
                            <span style={{ fontSize: 11, color: '#f3d7c0', fontWeight: 400 }}>
                              ({CULTURES[c.culture]?.shortName}・傾向：{meta.label})
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#ffd0de' }}>
                            好感 {aff}% · {meta.hint}
                          </div>
                        </div>
                        <span style={{ fontSize: 11, color: picked ? '#ff9bb3' : '#aaa' }}>
                          {picked ? '已入席' : '+ 邀請'}
                        </span>
                      </button>
                    );
                  })}

                  {candidates.pregnantConsorts.map(({ consort, remainingTurns }) => (
                    <div
                      key={consort.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 8px',
                        borderRadius: 6,
                        border: '1px dashed rgba(255,255,255,0.2)',
                        background: 'rgba(0,0,0,0.25)',
                        color: '#bba98b',
                        fontSize: 11.5,
                      }}
                    >
                      <span style={{ flex: 1 }}>
                        {consort.name}（{CULTURES[consort.culture]?.shortName}）— 懷孕休養中
                      </span>
                      <span style={{ color: '#ffd86b' }}>尚餘 {remainingTurns} 回合臨盆</span>
                    </div>
                  ))}

                  {candidates.availableConsorts.length === 0 &&
                    candidates.pregnantConsorts.length === 0 && (
                      <div style={{ fontSize: 12, color: '#bba98b' }}>
                        後宮目前無可出席妃子（可透過開局皇后、戰場俘虜、滅國接收、歷史事件或年度伊斯蘭商人引介事件納入新妃）。
                      </div>
                    )}
                </div>
              </div>
            </div>

            {inviteError && (
              <div style={{ marginTop: 8, fontSize: 12.5, color: '#ffb4a8' }}>{inviteError}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" className="btn" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!startCheck.allowed || totalSeats === 0 || totalCost > faction.gold}
                onClick={handleStart}
              >
                開宴入席（{totalSeats} 人・金 {totalCost.toLocaleString()}）
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 階段 3b：暗鍵解鎖特別放映 -------------------- */
  if (secretSlideIndex !== null) {
    const finishSecretSlides = () => {
      setSecretSlideIndex(null);
      if (pendingFinishedSession) {
        setSession(pendingFinishedSession);
        setPendingFinishedSession(null);
      }
    };
    return (
      <div className="modal-backdrop">
        <div
          className="modal-box"
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'linear-gradient(160deg, #110d20 0%, #241634 55%, #120c1c 100%)',
            border: '1px solid #d6a4f0',
            maxWidth: '92vw',
            width: 'auto',
          }}
        >
          <div className="modal-header" style={{ borderBottomColor: 'rgba(214,164,240,0.3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Moon size={18} color="#f5d487" />
              <span>
                夜晚寢宮・良宵佳期（{secretSlideIndex + 1} / {SECRET_BEDCHAMBER_SLIDES.length}）
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12, color: '#e6d4f5' }}>{secretRemainingSec} 秒後繼續</span>
              <button type="button" className="btn btn-sm" onClick={finishSecretSlides}>
                略過
              </button>
            </div>
          </div>
          <div className="modal-body" style={{ padding: 12 }}>
            <img
              src={SECRET_BEDCHAMBER_SLIDES[secretSlideIndex]}
              alt={`良宵剪影 ${secretSlideIndex + 1}`}
              style={{
                maxWidth: '88vw',
                maxHeight: '76vh',
                objectFit: 'contain',
                borderRadius: 10,
                display: 'block',
                margin: '0 auto',
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 階段 3：夜晚寢宮 -------------------- */
  if (session.phase === 'bedchamber') {
    const candidatesFull = session.guests.filter((g) =>
      session.bedchamberCandidateIds.includes(g.id)
    );
    return (
      <div className="modal-backdrop">
        <div
          className="modal-box"
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'linear-gradient(160deg, #131129 0%, #2a1c3f 55%, #160f24 100%)',
            border: '1px solid #d6a4f0',
            maxWidth: 680,
            width: '92vw',
          }}
        >
          <div className="modal-header" style={{ borderBottomColor: 'rgba(214,164,240,0.3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Moon size={18} color="#f5d487" />
              <span>夜晚寢宮・良宵佳期（{session.cityName}）</span>
            </div>
          </div>
          <div className="modal-body">
            <p style={{ fontSize: 13.5, color: '#e9daf5', lineHeight: 1.7 }}>
              宴會散席，月色如水。以下妃子本場好感度已達 <strong>100%</strong>，請選擇今晚臨幸對象
              （若喜懷龍嗣，妃子將於 <strong>{BANQUET_PREGNANCY_COOLDOWN_TURNS} 回合</strong>後臨盆，期間暫不出現於宴會名單）：
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10, margin: '12px 0' }}>
              {candidatesFull.map((raw) => {
                const c = resolveConsortDisplay(raw);
                const photoUrl = resolveConsortPortraitUrl(raw.id, c.portraitUrl, raw.name);
                const picked = bedchamberChoiceId === raw.id;
                return (
                  <button
                    key={raw.id}
                    type="button"
                    onClick={() => setBedchamberChoiceId(raw.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                      padding: 12,
                      borderRadius: 10,
                      border: `2px solid ${picked ? '#f5d487' : 'rgba(255,255,255,0.2)'}`,
                      background: picked ? 'rgba(245,212,135,0.16)' : 'rgba(0,0,0,0.3)',
                      color: '#fff6e5',
                      cursor: 'pointer',
                    }}
                  >
                    {photoUrl && (
                      <img
                        src={photoUrl}
                        alt={c.name}
                        style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '2px solid #f5d487' }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                    <strong style={{ fontSize: 14 }}>{c.name}</strong>
                    <span style={{ fontSize: 11.5, color: '#ffb8cc' }}>
                      {CULTURES[c.culture ?? 'mongol']?.shortName} · 好感 100%
                    </span>
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn"
                onClick={() => onFinishBanquet({ ...session, phase: 'finished' })}
              >
                今夜歇息（直接返回）
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!bedchamberChoiceId}
                onClick={handleBedchamberConfirm}
              >
                共度良宵
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 階段 4：結算畫面 -------------------- */
  if (session.phase === 'finished') {
    const outcome = session.bedchamberOutcome;
    const outcomeGuest = outcome
      ? session.guests.find((g) => g.id === outcome.consortId)
      : undefined;
    const outcomeDisplay = outcome
      ? resolveConsortDisplay({
          id: outcome.consortId,
          name: outcome.consortName,
          portraitUrl: outcomeGuest?.portraitUrl,
        })
      : null;
    const outcomePhoto = outcome
      ? resolveConsortPortraitUrl(
          outcome.consortId,
          outcomeDisplay?.portraitUrl,
          outcome.consortName
        )
      : null;
    return (
      <div className="modal-backdrop">
        <div
          className="modal-box"
          onClick={(e) => e.stopPropagation()}
          style={{
            background: theme.bgGradient,
            border: `1px solid ${theme.accentColor}`,
            maxWidth: 520,
            width: '92vw',
          }}
        >
          <div className="modal-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} color={theme.accentColor} />
              <span>{outcome ? '良宵結果' : '宴會結束'}</span>
            </div>
          </div>
          <div className="modal-body">
            {outcome && outcomePhoto && (
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
                <img
                  src={outcomePhoto}
                  alt={outcomeDisplay?.name ?? outcome.consortName}
                  style={{ width: 68, height: 68, borderRadius: '50%', objectFit: 'cover', border: '2px solid #f5d487' }}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
            )}
            <p style={{ fontSize: 14, color: '#fff5e0', lineHeight: 1.8 }}>
              {outcome
                ? outcome.conceived
                  ? `喜訊！妃子「${outcomeDisplay?.name ?? outcome.consortName}」喜懷龍嗣，將於 ${BANQUET_PREGNANCY_COOLDOWN_TURNS} 回合後平安生產（期間不出席宴會）。`
                  : `與「${outcomeDisplay?.name ?? outcome.consortName}」共度溫馨一夜，情意綿長，尚待下回喜訊。`
                : '本場宴會已圓滿結束，賓客忠誠度與好感度均已反映於王室與武將資料。'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onFinishBanquet(session)}
              >
                返回大地圖
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* -------------------- 階段 2：宴會廳互動 -------------------- */
  const activeGuest = session.guests.find((g) => g.id === activeGuestId) ?? session.guests[0];
  const staminaPct = Math.round((session.stamina / session.maxStamina) * 100);

  return (
    <div className="modal-backdrop">
      <div
        className="modal-box modal-lg"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: theme.bgGradient,
          border: `1px solid ${theme.accentColor}`,
          maxWidth: 1020,
          width: '96vw',
          position: 'relative',
        }}
      >
        <div className="modal-header" style={{ borderBottomColor: 'rgba(255,255,255,0.16)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              {theme.hallTitle} — {session.cityName}
            </div>
            <div style={{ fontSize: 11.5, color: '#e2d2b5', fontWeight: 400 }}>
              服飾：{theme.attireLabel} ｜ 君主：{session.rulerName}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ minWidth: 150 }}>
              <div style={{ fontSize: 11.5, display: 'flex', justifyContent: 'space-between' }}>
                <span>君主體力</span>
                <strong style={{ color: theme.accentColor }}>
                  {session.stamina} / {session.maxStamina}
                </strong>
              </div>
              <div
                style={{
                  height: 7,
                  borderRadius: 99,
                  background: 'rgba(0,0,0,0.45)',
                  overflow: 'hidden',
                  marginTop: 2,
                }}
              >
                <div
                  style={{
                    width: `${staminaPct}%`,
                    height: '100%',
                    background:
                      staminaPct > 40 ? theme.accentColor : staminaPct > 15 ? '#f29f4b' : '#e06a5a',
                    transition: 'width 0.25s ease',
                  }}
                />
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleEndHall}>
              結束宴會
            </button>
          </div>
        </div>

        <div
          className="modal-body"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 220px',
            gap: 12,
            maxHeight: '75vh',
            overflowY: 'auto',
          }}
        >
          {/* 左側：入席賓客與互動操作 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                gap: 8,
              }}
            >
              {session.guests.map((g) => {
                const isSelected = activeGuest?.id === g.id;
                const isConsort = g.kind === 'consort';
                const displayGuest = isConsort ? resolveConsortDisplay(g) : g;
                const guestPhoto = isConsort
                  ? resolveConsortPortraitUrl(g.id, displayGuest.portraitUrl, g.name)
                  : g.portraitUrl;
                const aff = g.affection ?? 0;
                const meta = isConsort ? TENDENCY_META[displayGuest.tendency ?? 'scholarship'] : null;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setActiveGuestId(g.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      padding: '8px 6px',
                      borderRadius: 8,
                      border: `2px solid ${
                        isSelected
                          ? isConsort
                            ? '#ff9bb3'
                            : theme.accentColor
                          : 'rgba(255,255,255,0.16)'
                      }`,
                      background: isSelected ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.34)',
                      color: '#fff6e5',
                      cursor: 'pointer',
                    }}
                  >
                    {guestPhoto && (
                      <img
                        src={guestPhoto}
                        alt={displayGuest.name}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: `2px solid ${isConsort ? '#ff9bb3' : theme.accentColor}`,
                        }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>{displayGuest.name}</div>
                    {isConsort ? (
                      <>
                        <div style={{ fontSize: 10.5, color: '#f3d7c0' }}>
                          {CULTURES[g.culture ?? 'mongol']?.shortName} · {meta?.label}
                        </div>
                        <div style={{ width: '90%', fontSize: 10.5, color: '#ffb8cc' }}>
                          好感 {aff}%{aff >= 100 ? ' ♥ 滿' : ''}
                          <div
                            style={{
                              height: 5,
                              background: 'rgba(0,0,0,0.5)',
                              borderRadius: 99,
                              marginTop: 2,
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${aff}%`,
                                height: '100%',
                                background: aff >= 100 ? '#ff6fa0' : '#ff9bb3',
                              }}
                            />
                          </div>
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: 11, color: '#d8c298' }}>
                        將軍 · 忠誠 {g.loyalty}/100
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 互動按鈕列 */}
            {activeGuest && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'rgba(0,0,0,0.38)',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
              >
                <div style={{ fontSize: 12.5, marginBottom: 8 }}>
                  目前對象：<strong>{activeGuest.name}</strong>
                  {activeGuest.kind === 'consort' && (
                    <span style={{ color: '#f3d7c0', marginLeft: 8 }}>
                      傾向：{TENDENCY_META[activeGuest.tendency ?? 'scholarship'].label}（
                      {TENDENCY_META[activeGuest.tendency ?? 'scholarship'].hint}）
                    </span>
                  )}
                </div>

                {activeGuest.kind === 'consort' ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={session.stamina < BANQUET_ACTION_COSTS.talk_consort || Boolean(session.pendingQuiz)}
                      onClick={() => handleAction('talk_consort')}
                    >
                      <MessageCircle size={14} /> 與妃子說話（體力 −2）
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={session.stamina < BANQUET_ACTION_COSTS.listen_consort || Boolean(session.pendingQuiz)}
                      onClick={() => handleAction('listen_consort')}
                    >
                      <Sparkles size={14} /> 聽妃子說話（體力 −1・考題機率高）
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={session.stamina < BANQUET_ACTION_COSTS.gift_consort || Boolean(session.pendingQuiz)}
                      onClick={() => handleAction('gift_consort')}
                    >
                      <Gift size={14} /> 送妃子禮物（體力 −2）
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={session.stamina < BANQUET_ACTION_COSTS.talk_general}
                      onClick={() => handleAction('talk_general')}
                    >
                      <MessageCircle size={14} /> 跟將軍說話（體力 −2・提升忠誠）
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 即時對話紀錄 */}
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(0,0,0,0.34)',
                maxHeight: 150,
                overflowY: 'auto',
                fontSize: 12.5,
                lineHeight: 1.65,
                color: '#f0e2c6',
              }}
            >
              {session.logs.map((line, i) => (
                <div
                  key={`${i}-${line}`}
                  style={{
                    borderBottom: '1px solid rgba(255,255,255,0.06)',
                    padding: '2px 0',
                  }}
                >
                  {line}
                </div>
              ))}
            </div>
          </div>

          {/* 右側：文化樂隊演奏區 */}
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: 'rgba(0,0,0,0.42)',
              border: `1px solid ${theme.accentColor}55`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
              textAlign: 'center',
            }}
          >
            <Music size={26} color={theme.accentColor} />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: theme.accentColor }}>
                {theme.bandName}
              </div>
              <div style={{ fontSize: 11, color: '#d8c298', marginTop: 2 }}>
                {CULTURES[session.cityCulture]?.shortName}文化宮廷樂
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 42 }}>
              {[0, 1, 2, 3, 4].map((idx) => {
                const h = 12 + ((bandPulse * 7 + idx * 11) % 28);
                return (
                  <div
                    key={idx}
                    style={{
                      width: 8,
                      height: h,
                      borderRadius: 4,
                      background: theme.accentColor,
                      opacity: 0.85,
                      transition: 'height 0.35s ease',
                    }}
                  />
                );
              })}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
              {theme.instruments.map((inst) => (
                <div
                  key={inst}
                  style={{
                    fontSize: 11.5,
                    padding: '3px 6px',
                    borderRadius: 5,
                    background: 'rgba(255,255,255,0.08)',
                    color: '#f5e7cb',
                  }}
                >
                  ♪ {inst}
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: '100%', marginTop: 'auto' }}
              onClick={handlePlayBand}
            >
              <Volume2 size={13} /> 演奏樂曲
            </button>
          </div>
        </div>

        {/* 後宮考題覆蓋視窗 */}
        {session.pendingQuiz && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(10, 6, 14, 0.86)',
              borderRadius: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
              zIndex: 20,
            }}
          >
            <div
              style={{
                maxWidth: 520,
                width: '100%',
                padding: 20,
                borderRadius: 12,
                background: 'linear-gradient(155deg, #2d1c2e 0%, #1c1324 100%)',
                border: '2px solid #f5d487',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <img
                  src={resolveConsortPortraitUrl(
                    session.pendingQuiz.consortId,
                    session.pendingQuiz.consortPortraitUrl
                  )}
                  alt={session.pendingQuiz.consortName}
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: '50%',
                      objectFit: 'cover',
                      border: '2px solid #f5d487',
                    }}
                  />
                <div>
                  <div style={{ color: '#f5d487', fontWeight: 700, fontSize: 15 }}>
                    後宮考題 #{session.pendingQuiz.questionId}
                  </div>
                  <div style={{ fontSize: 12, color: '#f0d8ea' }}>
                    「{session.pendingQuiz.consortName}」笑問道（答對好感度瞬間全滿！）
                  </div>
                </div>
              </div>
              <p style={{ fontSize: 15, color: '#fff8ea', lineHeight: 1.7, margin: '12px 0' }}>
                {session.pendingQuiz.question}
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {session.pendingQuiz.options.map((opt, idx) => (
                  <button
                    key={`${idx}-${opt.text}`}
                    type="button"
                    className="btn"
                    style={{
                      justifyContent: 'flex-start',
                      padding: '10px 14px',
                      fontSize: 14,
                    }}
                    onClick={() => handleAnswerQuiz(idx)}
                  >
                    {idx + 1}. {opt.text}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 答題結果回饋視窗 */}
        {quizFeedback && !session.pendingQuiz && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(10, 6, 14, 0.78)',
              borderRadius: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
              zIndex: 20,
            }}
          >
            <div
              style={{
                maxWidth: 440,
                width: '100%',
                padding: 20,
                borderRadius: 12,
                background: '#221728',
                border: `2px solid ${quizFeedback.correct ? '#7ddb8a' : '#f5a599'}`,
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: quizFeedback.correct ? '#7ddb8a' : '#f5a599',
                  marginBottom: 8,
                }}
              >
                {quizFeedback.correct ? '答對了！' : '答錯了'}
              </div>
              <div style={{ fontSize: 13.5, color: '#fff5e0', lineHeight: 1.7 }}>
                {quizFeedback.correct
                  ? `「${quizFeedback.consortName}」喜出望外，好感度瞬間全滿（100%）！`
                  : `正解是「${quizFeedback.correctAnswer}」。下回再接再厲！`}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: 14 }}
                onClick={() => setQuizFeedback(null)}
              >
                繼續宴會
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
