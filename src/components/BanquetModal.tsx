import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Gift,
  Heart,
  MessageCircle,
  Mic,
  MicOff,
  Moon,
  Music,
  ScrollText,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CULTURES } from '../data/cultures';
import {
  buildBanquetActionBeats,
  buildBanquetOpeningBeats,
  buildBedchamberGreetingBeat,
  buildGuestGreetingBeat,
  buildQuizResultBeats,
  type BanquetDialogueBeat,
} from '../data/banquetDialogues';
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
import {
  BANQUET_BEDCHAMBER_SCENE_URL,
  BANQUET_SCENE_FALLBACK_CULTURE,
  getBanquetSceneImageUrl,
} from '../utils/banquetMedia';
import {
  isBanquetVoiceSupported,
  speakBanquetLine,
  stopBanquetSpeech,
} from '../utils/banquetVoice';
import { BanquetStage } from './BanquetStage';
import { assetUrl } from '../utils/assetPath';

const SECRET_BEDCHAMBER_SLIDES = [
  assetUrl('/assets/consorts/JPG/224751_0.jpg'),
  assetUrl('/assets/consorts/JPG/224752_0.jpg'),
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
  const [dialogueQueue, setDialogueQueue] = useState<BanquetDialogueBeat[]>([]);
  const [beatIndex, setBeatIndex] = useState(0);
  const [actionSeq, setActionSeq] = useState(1);

  const [voiceEnabled, setVoiceEnabled] = useState(soundEnabled && isBanquetVoiceSupported());
  const [autoBandEnabled, setAutoBandEnabled] = useState(soundEnabled);
  const [showLogs, setShowLogs] = useState(false);
  const [showVideoSlots, setShowVideoSlots] = useState(false);

  // 方案 C：本機即時預覽影片 Blob URL（關閉 modal 自動釋放）
  const [customSceneVideoUrl, setCustomSceneVideoUrl] = useState<string | null>(null);
  const [customConsortVideoUrls, setCustomConsortVideoUrls] = useState<Record<string, string>>({});
  const objectUrlsRef = useRef<string[]>([]);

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

  const currentBeat = dialogueQueue[beatIndex] ?? null;
  const hasMoreBeats = beatIndex + 1 < dialogueQueue.length;

  // 離開宴會時停止語音並釋放 Blob URL
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      stopBanquetSpeech();
      for (const u of urls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // 文化宮廷樂隊自動伴奏（方案 B）
  useEffect(() => {
    if (!session || session.phase !== 'banquet' || !autoBandEnabled || !soundEnabled) return;
    const t = window.setInterval(() => {
      playBanquetBandPhrase(theme.notes, true);
    }, 7000);
    return () => window.clearInterval(t);
  }, [session?.phase, autoBandEnabled, soundEnabled, theme.notes]);

  // 語音朗讀當前對話 beat（方案 B）
  const speakBeat = (beat: BanquetDialogueBeat | null, guestKind?: 'general' | 'consort') => {
    if (!beat || !voiceEnabled) return;
    const role =
      beat.speaker === 'ruler'
        ? 'ruler'
        : beat.speaker === 'narrator'
          ? 'narrator'
          : guestKind === 'consort'
            ? 'consort'
            : 'general';
    speakBanquetLine(beat.text, role, voiceEnabled);
  };

  useEffect(() => {
    if (!session || session.phase !== 'banquet' || session.pendingQuiz) return;
    const guest = session.guests.find((g) => g.id === activeGuestId) ?? session.guests[0];
    speakBeat(currentBeat, guest?.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBeat?.id, voiceEnabled, session?.phase, session?.pendingQuiz]);

  // 考題出現時朗讀考題
  useEffect(() => {
    if (!session?.pendingQuiz || !voiceEnabled) return;
    speakBanquetLine(session.pendingQuiz.question, 'consort', voiceEnabled);
  }, [session?.pendingQuiz?.questionId, session?.pendingQuiz?.question, voiceEnabled]);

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

  const registerCustomVideo = (file: File | undefined, kind: 'scene' | 'consort', targetId?: string) => {
    if (!file) return;
    const blobUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(blobUrl);
    if (kind === 'scene') {
      setCustomSceneVideoUrl(blobUrl);
      onNotify(`已掛載背景影片預覽：${file.name}`, 'info');
    } else if (targetId) {
      setCustomConsortVideoUrls((prev) => ({ ...prev, [targetId]: blobUrl }));
      onNotify(`已掛載人物影片預覽：${file.name}`, 'info');
    }
  };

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
    const firstGuest = res.session.guests[0];
    setActiveGuestId(firstGuest?.id ?? null);
    setDialogueQueue(buildBanquetOpeningBeats(res.session, firstGuest));
    setBeatIndex(0);
    if (soundEnabled) {
      playBanquetBandPhrase(theme.notes, true);
    }
  };

  const handleSelectGuest = (guestId: string) => {
    if (!session || guestId === activeGuestId) return;
    setActiveGuestId(guestId);
    const guest = session.guests.find((g) => g.id === guestId);
    if (guest && !session.pendingQuiz) {
      setDialogueQueue([buildGuestGreetingBeat(session, guest)]);
      setBeatIndex(0);
      playSfx('click', soundEnabled);
    }
  };

  const handleAction = (action: BanquetActionType) => {
    if (!session || !activeGuestId) return;
    const res = performBanquetAction(session, action, activeGuestId);
    if (!res.ok) {
      onNotify(res.error ?? '無法執行此互動。', 'error');
      return;
    }
    setSession(res.session);
    const updatedGuest = res.session.guests.find((g) => g.id === activeGuestId);
    const nextSeed = actionSeq + 1;
    setActionSeq(nextSeed);

    if (updatedGuest) {
      const afterValue =
        updatedGuest.kind === 'consort'
          ? updatedGuest.affection ?? 0
          : updatedGuest.loyalty ?? 80;
      const beats = buildBanquetActionBeats({
        session: res.session,
        action,
        guest: updatedGuest,
        delta: res.delta ?? 0,
        afterValue,
        seed: nextSeed,
        quizTriggered: res.quizTriggered,
      });
      setDialogueQueue(beats);
      setBeatIndex(0);
    }

    if (res.quizTriggered) {
      playSfx('banquet_quiz', soundEnabled);
    } else if (action === 'gift_consort') {
      playSfx('banquet_gift', soundEnabled);
    } else if (action === 'talk_general') {
      playSfx('banquet_toast', soundEnabled);
    } else if ((res.delta ?? 0) >= 12 || (updatedGuest?.affection ?? 0) >= 100) {
      playSfx('banquet_heart', soundEnabled);
    } else {
      playSfx('click', soundEnabled);
    }
  };

  const handleAnswerQuiz = (optionIndex: number) => {
    if (!session || !session.pendingQuiz) return;
    const q = session.pendingQuiz;
    const res = answerBanquetQuiz(session, optionIndex);
    if (!res.ok) return;
    setSession(res.session);
    const beats = buildQuizResultBeats({
      consortName: q.consortName,
      rulerName: session.rulerName,
      correct: Boolean(res.correct),
      correctAnswer: res.correctAnswer ?? '',
    });
    setDialogueQueue(beats);
    setBeatIndex(0);
    playSfx(res.correct ? 'banquet_heart' : 'demolish', soundEnabled);
  };

  const handleEndHall = () => {
    if (!session) return;
    stopBanquetSpeech();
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
    stopBanquetSpeech();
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

  if (!city || !faction) return null;

  const inviteSceneImg = getBanquetSceneImageUrl(city.culture);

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
            maxWidth: 940,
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

          <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '76vh' }}>
            <div className="banquet-invite-banner">
              <img
                src={inviteSceneImg}
                alt={theme.hallTitle}
                onError={(e) => {
                  const el = e.currentTarget as HTMLImageElement;
                  const fb = getBanquetSceneImageUrl(
                    BANQUET_SCENE_FALLBACK_CULTURE[city.culture] ?? 'mongol'
                  );
                  if (!el.src.endsWith(fb)) el.src = fb;
                }}
              />
              <div className="banquet-invite-banner-overlay">
                <strong style={{ fontSize: 16, color: '#fff3d6' }}>
                  {theme.hallTitle}・電影級影像對話劇場
                </strong>
                <span style={{ fontSize: 11.5, color: '#e2d2b5' }}>
                  支援雙人對談立繪、文化樂曲與語音朗讀，亦支援掛載自訂 MP4/WebM 背景與后妃動態影像
                </span>
              </div>
            </div>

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
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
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

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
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

  /* -------------------- 階段 3：夜晚寢宮（影像劇場版） -------------------- */
  if (session.phase === 'bedchamber') {
    const candidatesFull = session.guests.filter((g) =>
      session.bedchamberCandidateIds.includes(g.id)
    );
    const chosenGuest =
      candidatesFull.find((g) => g.id === bedchamberChoiceId) ?? candidatesFull[0] ?? null;
    const rulerPortrait = state.generals[session.rulerId]?.portraitUrl;
    const bedBeat = chosenGuest
      ? buildBedchamberGreetingBeat(chosenGuest.name, chosenGuest.culture)
      : null;

    return (
      <div className="modal-backdrop">
        <div
          className="modal-box modal-lg"
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'linear-gradient(160deg, #131129 0%, #2a1c3f 55%, #160f24 100%)',
            border: '1px solid #d6a4f0',
            maxWidth: 960,
            width: '94vw',
          }}
        >
          <div className="modal-header" style={{ borderBottomColor: 'rgba(214,164,240,0.3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Moon size={18} color="#f5d487" />
              <span>夜晚寢宮・良宵佳期（{session.cityName}）</span>
            </div>
            <span style={{ fontSize: 12, color: '#e9daf5' }}>
              若喜懷龍嗣，將於 {BANQUET_PREGNANCY_COOLDOWN_TURNS} 回合後臨盆
            </span>
          </div>
          <div className="modal-body" style={{ padding: '10px 14px 14px' }}>
            {candidatesFull.length > 1 && (
              <div className="banquet-seat-strip">
                {candidatesFull.map((raw) => {
                  const c = resolveConsortDisplay(raw);
                  const photoUrl = resolveConsortPortraitUrl(raw.id, c.portraitUrl, raw.name);
                  const picked = bedchamberChoiceId === raw.id;
                  return (
                    <button
                      key={raw.id}
                      type="button"
                      className={`banquet-seat-chip is-consort${picked ? ' is-active' : ''}`}
                      onClick={() => setBedchamberChoiceId(raw.id)}
                    >
                      {photoUrl && (
                        <img
                          src={photoUrl}
                          alt={c.name}
                          className="banquet-seat-avatar"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      )}
                      <div style={{ textAlign: 'left', lineHeight: 1.25 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>{c.name}</div>
                        <div style={{ fontSize: 10.5, color: '#ffb8cc' }}>好感 100%</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <BanquetStage
              session={session}
              rulerPortraitUrl={rulerPortrait}
              activeGuest={chosenGuest}
              currentBeat={bedBeat}
              hasMoreBeats={false}
              onAdvanceBeat={() => {}}
              pendingQuiz={null}
              onAnswerQuiz={() => {}}
              isBedchamber
              customSceneVideoUrl={null}
              customConsortVideoUrl={
                chosenGuest ? customConsortVideoUrls[chosenGuest.id] ?? null : null
              }
              accentColor="#d6a4f0"
              voiceEnabled={voiceEnabled}
              onSpeakCurrent={() => bedBeat && speakBeat(bedBeat, 'consort')}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
              <span style={{ fontSize: 12, color: '#cbb7df' }}>
                背景圖路徑：<code>{BANQUET_BEDCHAMBER_SCENE_URL}</code>
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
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
                  style={{ width: 78, height: 78, borderRadius: '50%', objectFit: 'cover', border: '2px solid #f5d487' }}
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

  /* -------------------- 階段 2：電影級 AVG 宴會影像對話劇場 -------------------- */
  const activeGuest = session.guests.find((g) => g.id === activeGuestId) ?? session.guests[0] ?? null;
  const rulerPortraitUrl = state.generals[session.rulerId]?.portraitUrl;
  const staminaPct = Math.round((session.stamina / session.maxStamina) * 100);
  const voiceSupported = isBanquetVoiceSupported();

  return (
    <div className="modal-backdrop">
      <div
        className="modal-box modal-lg"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: theme.bgGradient,
          border: `1px solid ${theme.accentColor}`,
          maxWidth: 1080,
          width: '96vw',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div className="modal-header" style={{ borderBottomColor: 'rgba(255,255,255,0.14)', padding: '10px 14px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15.5 }}>
              {theme.hallTitle} — {session.cityName}
            </div>
            <div style={{ fontSize: 11, color: '#e2d2b5', fontWeight: 400 }}>
              {theme.bandName}（{theme.instruments.join('・')}）｜ 君主：{session.rulerName}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <div style={{ minWidth: 120, marginRight: 4 }}>
              <div style={{ fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                <span>體力</span>
                <strong style={{ color: theme.accentColor }}>
                  {session.stamina}/{session.maxStamina}
                </strong>
              </div>
              <div style={{ height: 6, borderRadius: 99, background: 'rgba(0,0,0,0.45)', overflow: 'hidden', marginTop: 2 }}>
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
            {voiceSupported && (
              <button
                type="button"
                className={`btn btn-sm${voiceEnabled ? ' btn-primary' : ''}`}
                title="切換角色語音朗讀"
                onClick={() => {
                  const next = !voiceEnabled;
                  setVoiceEnabled(next);
                  if (!next) stopBanquetSpeech();
                }}
              >
                {voiceEnabled ? <Mic size={13} /> : <MicOff size={13} />} 語音
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm${autoBandEnabled ? ' btn-primary' : ''}`}
              title="切換文化樂隊自動伴奏"
              onClick={() => {
                const next = !autoBandEnabled;
                setAutoBandEnabled(next);
                if (next && soundEnabled) playBanquetBandPhrase(theme.notes, true);
              }}
            >
              {autoBandEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />} 樂隊
            </button>
            <button
              type="button"
              className={`btn btn-sm${showVideoSlots ? ' btn-primary' : ''}`}
              title="影像槽（MP4/WebM 背景與后妃動態短片）"
              onClick={() => setShowVideoSlots((v) => !v)}
            >
              <Film size={13} /> 影像槽
            </button>
            <button
              type="button"
              className={`btn btn-sm${showLogs ? ' btn-primary' : ''}`}
              title="切換對話紀錄"
              onClick={() => setShowLogs((v) => !v)}
            >
              <ScrollText size={13} /> 紀錄
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleEndHall}>
              結束宴會
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ padding: '10px 14px 12px', overflowY: 'auto' }}>
          {/* 上方席位切換列（最多 8 席） */}
          <div className="banquet-seat-strip" style={{ ['--banquet-accent' as string]: theme.accentColor }}>
            {session.guests.map((g) => {
              const isSelected = activeGuest?.id === g.id;
              const isConsort = g.kind === 'consort';
              const displayGuest = isConsort ? resolveConsortDisplay(g) : g;
              const guestPhoto = isConsort
                ? resolveConsortPortraitUrl(g.id, displayGuest.portraitUrl, g.name)
                : g.portraitUrl;
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`banquet-seat-chip${isConsort ? ' is-consort' : ''}${
                    isSelected ? ' is-active' : ''
                  }`}
                  onClick={() => handleSelectGuest(g.id)}
                >
                  {guestPhoto && (
                    <img
                      src={guestPhoto}
                      alt={displayGuest.name}
                      className="banquet-seat-avatar"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  )}
                  <div style={{ textAlign: 'left', lineHeight: 1.25 }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{displayGuest.name}</div>
                    <div style={{ fontSize: 10.5, color: isConsort ? '#ffb8cc' : '#d8c298' }}>
                      {isConsort
                        ? `好感 ${g.affection ?? 0}%${(g.affection ?? 0) >= 100 ? ' ♥' : ''}`
                        : `忠誠 ${g.loyalty ?? 80}`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 文化啟迪提示橫幅（Sprint 3） */}
          {session.lastCultureInspiration && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '7px 12px',
                borderRadius: 10,
                background:
                  'linear-gradient(90deg, rgba(201,166,75,0.22) 0%, rgba(120,86,28,0.28) 100%)',
                border: '1px solid rgba(235, 198, 102, 0.55)',
                color: '#fae6ad',
                fontSize: 12,
                boxShadow: '0 2px 12px rgba(201,166,75,0.22)',
              }}
            >
              <span style={{ fontSize: 16 }}>✨</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ color: '#ffd86b' }}>
                  文化啟迪・「{session.lastCultureInspiration.consortName}」：
                </strong>
                <span>{session.lastCultureInspiration.story}</span>
              </div>
              <span
                style={{
                  whiteSpace: 'nowrap',
                  padding: '2px 8px',
                  borderRadius: 99,
                  background: 'rgba(255, 216, 107, 0.22)',
                  border: '1px solid rgba(255, 216, 107, 0.5)',
                  color: '#ffe89c',
                  fontWeight: 700,
                  fontSize: 11.5,
                }}
              >
                文化點 +{session.culturePointsEarned ?? session.lastCultureInspiration.amount}
              </span>
            </div>
          )}

          {/* 中央電影級 16:9 AVG 影像對話舞台 */}
          <BanquetStage
            session={session}
            rulerPortraitUrl={rulerPortraitUrl}
            activeGuest={activeGuest}
            currentBeat={currentBeat}
            hasMoreBeats={hasMoreBeats}
            onAdvanceBeat={() => setBeatIndex((i) => Math.min(dialogueQueue.length - 1, i + 1))}
            pendingQuiz={session.pendingQuiz}
            onAnswerQuiz={handleAnswerQuiz}
            customSceneVideoUrl={customSceneVideoUrl}
            customConsortVideoUrl={
              activeGuest ? customConsortVideoUrls[activeGuest.id] ?? null : null
            }
            accentColor={theme.accentColor}
            voiceEnabled={voiceEnabled}
            onSpeakCurrent={() => speakBeat(currentBeat, activeGuest?.kind)}
          />

          {/* 下方精簡互動指令列 */}
          {activeGuest && (
            <div className="banquet-action-bar">
              <div style={{ fontSize: 12, color: '#ead8b8' }}>
                對象：<strong>{activeGuest.name}</strong>
                {activeGuest.kind === 'consort' && (
                  <span style={{ color: '#ffd0de', marginLeft: 8 }}>
                    {TENDENCY_META[activeGuest.tendency ?? 'scholarship'].label}（
                    {TENDENCY_META[activeGuest.tendency ?? 'scholarship'].hint}）
                  </span>
                )}
              </div>

              {activeGuest.kind === 'consort' ? (
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={session.stamina < BANQUET_ACTION_COSTS.talk_consort || Boolean(session.pendingQuiz)}
                    onClick={() => handleAction('talk_consort')}
                  >
                    <MessageCircle size={13} /> 與妃子說話（−2）
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={session.stamina < BANQUET_ACTION_COSTS.listen_consort || Boolean(session.pendingQuiz)}
                    onClick={() => handleAction('listen_consort')}
                  >
                    <Sparkles size={13} /> 聽妃子說話（−1・考題高）
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={session.stamina < BANQUET_ACTION_COSTS.gift_consort || Boolean(session.pendingQuiz)}
                    onClick={() => handleAction('gift_consort')}
                  >
                    <Gift size={13} /> 送妃子禮物（−2）
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={session.stamina < BANQUET_ACTION_COSTS.talk_general}
                    onClick={() => handleAction('talk_general')}
                  >
                    <MessageCircle size={13} /> 跟將軍把酒言歡（−2・提升忠誠）
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 方案 C：MP4/WebM 影像槽管理面板 */}
          {showVideoSlots && (
            <div className="banquet-slot-drawer">
              <div style={{ fontWeight: 700, color: '#ffe39c', marginBottom: 6 }}>
                真實影片槽（MP4 / WebM・有放影片自動播放，無影片自動回退寫實底圖）
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div>
                    背景影片目錄：<code>public/assets/banquet/videos/{session.cityCulture}.mp4</code>
                  </div>
                  <label className="btn btn-sm" style={{ marginTop: 5, display: 'inline-flex', cursor: 'pointer' }}>
                    挑選本機背景影片預覽
                    <input
                      type="file"
                      accept="video/mp4,video/webm"
                      style={{ display: 'none' }}
                      onChange={(e) => registerCustomVideo(e.target.files?.[0], 'scene')}
                    />
                  </label>
                  {customSceneVideoUrl && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginLeft: 6 }}
                      onClick={() => setCustomSceneVideoUrl(null)}
                    >
                      清除預覽
                    </button>
                  )}
                </div>
                <div>
                  <div>
                    {activeGuest?.kind === 'consort' ? (
                      <>
                        妃子影片目錄：
                        <code>
                          public/assets/consorts/videos/{activeGuest.id}_talk.mp4
                        </code>
                      </>
                    ) : (
                      '請切換至妃子席位以掛載后妃動態影像。'
                    )}
                  </div>
                  {activeGuest?.kind === 'consort' && (
                    <>
                      <label className="btn btn-sm" style={{ marginTop: 5, display: 'inline-flex', cursor: 'pointer' }}>
                        挑選「{activeGuest.name}」影片預覽
                        <input
                          type="file"
                          accept="video/mp4,video/webm"
                          style={{ display: 'none' }}
                          onChange={(e) =>
                            registerCustomVideo(e.target.files?.[0], 'consort', activeGuest.id)
                          }
                        />
                      </label>
                      {customConsortVideoUrls[activeGuest.id] && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ marginLeft: 6 }}
                          onClick={() =>
                            setCustomConsortVideoUrls((prev) => {
                              const next = { ...prev };
                              delete next[activeGuest.id];
                              return next;
                            })
                          }
                        >
                          清除預覽
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 可收合對話紀錄抽屜 */}
          {showLogs && (
            <div className="banquet-log-drawer">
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
          )}
        </div>
      </div>
    </div>
  );
};
