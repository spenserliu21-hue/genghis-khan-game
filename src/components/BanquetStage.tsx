import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Heart, Sparkles, Volume2 } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import type { BanquetDialogueBeat, BanquetFxKind, BanquetMood } from '../data/banquetDialogues';
import type { BanquetGuest, BanquetSession, PendingBanquetQuiz } from '../engine/banquetEngine';
import { TENDENCY_META } from '../engine/banquetEngine';
import {
  BANQUET_BEDCHAMBER_SCENE_URL,
  BANQUET_SCENE_FALLBACK_CULTURE,
  getBanquetSceneImageUrl,
  getBanquetSceneVideoCandidates,
  getConsortVideoCandidates,
  probeFirstAvailableVideoUrl,
  type ConsortVideoState,
} from '../utils/banquetMedia';
import { resolveConsortDisplay, resolveConsortPortraitUrl } from '../utils/consortPhotoStore';

interface BanquetStageProps {
  session: BanquetSession;
  rulerPortraitUrl?: string;
  activeGuest: BanquetGuest | null;
  currentBeat: BanquetDialogueBeat | null;
  hasMoreBeats: boolean;
  onAdvanceBeat: () => void;
  pendingQuiz: PendingBanquetQuiz | null;
  onAnswerQuiz: (optionIndex: number) => void;
  /** 覆寫背景為月夜寢宮 */
  isBedchamber?: boolean;
  /** 使用者從本機掛載的即時預覽影片 URL */
  customSceneVideoUrl?: string | null;
  customConsortVideoUrl?: string | null;
  /** 是否在右角標示已啟用影片槽 */
  accentColor: string;
  voiceEnabled: boolean;
  onSpeakCurrent?: () => void;
}

const MOOD_LABEL: Partial<Record<BanquetMood, string>> = {
  blush: '心動微醺',
  delighted: '欣然歡喜',
  heroic: '豪情萬丈',
  quiz: '笑問考題',
  night: '月夜溫存',
  thoughtful: '若有所思',
};

function renderFxParticles(fx: BanquetFxKind | undefined, seedKey: string) {
  if (!fx || fx === 'none') return null;
  const count = fx === 'hearts' ? 7 : fx === 'sparkle' ? 6 : 5;
  const glyph =
    fx === 'hearts'
      ? '♥'
      : fx === 'gift'
        ? '✦'
        : fx === 'toast'
          ? '◈'
          : fx === 'heroic'
            ? '★'
            : '✧';
  return (
    <div key={`${fx}-${seedKey}`} className={`banquet-fx-layer is-${fx}`} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className="banquet-fx-particle"
          style={{
            left: `${18 + ((i * 11 + 7) % 64)}%`,
            animationDelay: `${i * 0.08}s`,
          }}
        >
          {glyph}
        </span>
      ))}
    </div>
  );
}

/**
 * 方案 A + B + C 電影級 AVG 宴會影像對話舞台：
 * - 16:9 文化圈寫實宴會廳（優先偵測/播放 .mp4/.webm 背景影片，無影片回退 WebP＋Ken Burns 運鏡）
 * - 左側君主大立繪、右側賓客大立繪（妃子優先偵測 idle/talk/blush 影片）
 * - 燭火光暈、金塵氛圍與即時互動特效
 * - 底部打字機逐字對話框與內嵌後宮考題選項
 */
export const BanquetStage: React.FC<BanquetStageProps> = ({
  session,
  rulerPortraitUrl,
  activeGuest,
  currentBeat,
  hasMoreBeats,
  onAdvanceBeat,
  pendingQuiz,
  onAnswerQuiz,
  isBedchamber = false,
  customSceneVideoUrl = null,
  customConsortVideoUrl = null,
  accentColor,
  voiceEnabled,
  onSpeakCurrent,
}) => {
  const [sceneVideoUrl, setSceneVideoUrl] = useState<string | null>(null);
  const [consortVideoUrl, setConsortVideoUrl] = useState<string | null>(null);
  const [sceneImgSrc, setSceneImgSrc] = useState<string>(
    isBedchamber
      ? BANQUET_BEDCHAMBER_SCENE_URL
      : getBanquetSceneImageUrl(session.cityCulture)
  );
  const [typedLen, setTypedLen] = useState(0);
  const prevBeatIdRef = useRef<string | null>(null);

  const isConsort = activeGuest?.kind === 'consort';
  const displayGuest = useMemo(
    () =>
      activeGuest
        ? isConsort
          ? resolveConsortDisplay(activeGuest)
          : activeGuest
        : null,
    [activeGuest, isConsort]
  );

  const guestPhotoUrl = useMemo(() => {
    if (!activeGuest || !displayGuest) return '';
    return isConsort
      ? resolveConsortPortraitUrl(activeGuest.id, displayGuest.portraitUrl, activeGuest.name)
      : activeGuest.portraitUrl ?? '';
  }, [activeGuest, displayGuest, isConsort]);

  const videoState: ConsortVideoState = useMemo(() => {
    if (pendingQuiz) return 'talk';
    if (
      currentBeat?.mood === 'blush' ||
      currentBeat?.mood === 'night' ||
      (isConsort && (activeGuest?.affection ?? 0) >= 100)
    ) {
      return 'blush';
    }
    if (currentBeat?.speaker === 'guest') return 'talk';
    return 'idle';
  }, [pendingQuiz, currentBeat?.mood, currentBeat?.speaker, isConsort, activeGuest?.affection]);

  // 更新靜態底圖路徑
  useEffect(() => {
    setSceneImgSrc(
      isBedchamber
        ? BANQUET_BEDCHAMBER_SCENE_URL
        : getBanquetSceneImageUrl(session.cityCulture)
    );
  }, [isBedchamber, session.cityCulture]);

  // 方案 C：自動探測宴會廳 / 寢宮背景影片
  useEffect(() => {
    let cancelled = false;
    setSceneVideoUrl(null);
    const key = isBedchamber ? 'bedchamber' : session.cityCulture;
    probeFirstAvailableVideoUrl(getBanquetSceneVideoCandidates(key)).then((url) => {
      if (!cancelled) setSceneVideoUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [isBedchamber, session.cityCulture]);

  // 方案 C：自動探測當前妃子動態影片
  useEffect(() => {
    if (!isConsort || !activeGuest) {
      setConsortVideoUrl(null);
      return;
    }
    let cancelled = false;
    probeFirstAvailableVideoUrl(
      getConsortVideoCandidates(activeGuest.id, videoState, displayGuest?.name)
    ).then((url) => {
      if (!cancelled) setConsortVideoUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [isConsort, activeGuest, displayGuest?.name, videoState]);

  // 打字機逐字輸出
  const fullText = pendingQuiz
    ? `「${pendingQuiz.consortName}」笑盈盈地問道：\n${pendingQuiz.question}`
    : currentBeat?.text ?? '';

  useEffect(() => {
    const beatKey = pendingQuiz
      ? `quiz_${pendingQuiz.questionId}`
      : currentBeat?.id ?? 'empty';
    if (prevBeatIdRef.current === beatKey && typedLen >= fullText.length) return;
    prevBeatIdRef.current = beatKey;
    setTypedLen(0);
    if (!fullText) return;
    const stepMs = 22;
    const timer = window.setInterval(() => {
      setTypedLen((prev) => {
        if (prev + 1 >= fullText.length) {
          window.clearInterval(timer);
          return fullText.length;
        }
        return prev + 1;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuiz?.questionId, currentBeat?.id, fullText]);

  const isTyping = typedLen < fullText.length;
  const shownText = isTyping ? fullText.slice(0, typedLen) : fullText;

  const handleDialogueClick = () => {
    if (pendingQuiz) {
      if (isTyping) setTypedLen(fullText.length);
      return;
    }
    if (isTyping) {
      setTypedLen(fullText.length);
      return;
    }
    if (hasMoreBeats) {
      onAdvanceBeat();
    }
  };

  // 空白鍵推進對話
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || pendingQuiz) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      handleDialogueClick();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeSceneVideo = customSceneVideoUrl || sceneVideoUrl;
  const activeConsortVideo = isConsort ? customConsortVideoUrl || consortVideoUrl : null;

  const speaker = pendingQuiz ? 'guest' : currentBeat?.speaker ?? 'narrator';
  const rulerSpeaking = speaker === 'ruler';
  const guestSpeaking = speaker === 'guest';
  const guestBlush =
    !pendingQuiz && (currentBeat?.mood === 'blush' || currentBeat?.mood === 'night');
  const moodLabel = pendingQuiz
    ? MOOD_LABEL.quiz
    : currentBeat
      ? MOOD_LABEL[currentBeat.mood]
      : undefined;

  return (
    <div
      className={`banquet-stage${isBedchamber ? ' is-bedchamber' : ''}`}
      style={{ ['--banquet-accent' as string]: accentColor }}
    >
      {/* 底層：16:9 文化圈影片 / 寫實宴會廳背景圖 */}
      <div className="banquet-stage-backdrop">
        {activeSceneVideo ? (
          <video
            key={activeSceneVideo}
            src={activeSceneVideo}
            className="banquet-stage-media"
            autoPlay
            loop
            muted
            playsInline
          />
        ) : (
          <img
            src={sceneImgSrc}
            alt={isBedchamber ? '夜晚寢宮' : `${session.cityName}宴會廳`}
            className="banquet-stage-media banquet-backdrop-drift"
            onError={() => {
              const fallback = isBedchamber
                ? BANQUET_BEDCHAMBER_SCENE_URL
                : getBanquetSceneImageUrl(
                    BANQUET_SCENE_FALLBACK_CULTURE[session.cityCulture] ?? 'mongol'
                  );
              if (sceneImgSrc !== fallback) {
                setSceneImgSrc(fallback);
              }
            }}
          />
        )}
        <div className="banquet-stage-vignette" />
        <div className="banquet-candle-overlay" aria-hidden="true" />
        <div className="banquet-ambient-motes" aria-hidden="true">
          {Array.from({ length: 10 }).map((_, i) => (
            <span
              key={i}
              className="banquet-mote"
              style={{
                left: `${8 + i * 9}%`,
                animationDelay: `${i * 0.7}s`,
                animationDuration: `${6 + (i % 4) * 1.6}s`,
              }}
            />
          ))}
        </div>
      </div>

      {/* 影片槽啟用狀態角標 */}
      {(activeSceneVideo || activeConsortVideo) && (
        <div className="banquet-video-badge">
          LIVE VIDEO {activeSceneVideo && activeConsortVideo ? '・雙槽' : activeSceneVideo ? '・背景' : '・人物'}
        </div>
      )}

      {/* 互動瞬時特效層 */}
      {renderFxParticles(currentBeat?.fx, currentBeat?.id ?? 'none')}

      {/* 雙人面對面大立繪層 */}
      <div className="banquet-portraits-row">
        {/* 左側：君主大肖像 */}
        <div
          className={`banquet-portrait-card is-ruler${
            rulerSpeaking ? ' is-speaking' : guestSpeaking ? ' is-listening' : ''
          }`}
        >
          <div className="banquet-portrait-frame">
            {rulerPortraitUrl ? (
              <img src={rulerPortraitUrl} alt={session.rulerName} className="banquet-portrait-media" />
            ) : (
              <div className="banquet-portrait-fallback">
                <Crown size={44} color={accentColor} />
              </div>
            )}
            <div className="banquet-portrait-glow" />
          </div>
          <div className="banquet-nameplate is-ruler">
            <Crown size={12} color="#ffe085" />
            <span>{session.rulerName}</span>
          </div>
        </div>

        {/* 右側：賓客（妃子／將軍）大肖像或動態影片 */}
        {activeGuest && displayGuest && (
          <div
            className={`banquet-portrait-card is-guest${isConsort ? ' is-consort' : ' is-general'}${
              guestSpeaking ? ' is-speaking' : rulerSpeaking ? ' is-listening' : ''
            }${guestBlush ? ' mood-blush' : ''}`}
          >
            <div className="banquet-portrait-frame">
              {activeConsortVideo ? (
                <video
                  key={activeConsortVideo}
                  src={activeConsortVideo}
                  className="banquet-portrait-media"
                  autoPlay
                  loop
                  muted
                  playsInline
                />
              ) : guestPhotoUrl ? (
                <img
                  src={guestPhotoUrl}
                  alt={displayGuest.name}
                  className="banquet-portrait-media"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
                  }}
                />
              ) : (
                <div className="banquet-portrait-fallback">
                  <Heart size={40} color="#ff9bb3" />
                </div>
              )}
              <div className="banquet-portrait-glow" />
            </div>
            <div className="banquet-nameplate is-guest">
              {isConsort ? (
                <Heart size={12} color="#ff9bb3" fill="#ff9bb3" />
              ) : (
                <Sparkles size={12} color={accentColor} />
              )}
              <span>{displayGuest.name}</span>
              <span className="banquet-nameplate-meta">
                {isConsort
                  ? `${CULTURES[activeGuest.culture ?? 'mongol']?.shortName ?? ''}・${
                      TENDENCY_META[displayGuest.tendency ?? 'scholarship'].label
                    }・好感 ${activeGuest.affection ?? 0}%`
                  : `忠誠 ${activeGuest.loyalty ?? 80}/100`}
              </span>
            </div>
            {isConsort && (
              <div className="banquet-portrait-affbar">
                <div
                  className="banquet-portrait-afffill"
                  style={{ width: `${Math.min(100, activeGuest.affection ?? 0)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 底部 AVG 對話框（含打字機與內嵌考題） */}
      <div
        className={`banquet-dialogue-box${pendingQuiz ? ' is-quiz' : ''}${
          hasMoreBeats && !pendingQuiz ? ' is-clickable' : ''
        }`}
        onClick={handleDialogueClick}
      >
        <div className="banquet-dialogue-head">
          <div className="banquet-speaker-tag">
            <span>{pendingQuiz ? `${pendingQuiz.consortName}（後宮考題 #${pendingQuiz.questionId}）` : currentBeat?.speakerName ?? ''}</span>
            {moodLabel && <span className="banquet-mood-chip">{moodLabel}</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {!pendingQuiz && currentBeat?.statBadge && (
              <span className="banquet-stat-badge">{currentBeat.statBadge}</span>
            )}
            {voiceEnabled && onSpeakCurrent && !pendingQuiz && currentBeat && (
              <button
                type="button"
                className="banquet-replay-voice"
                title="重播此句語音"
                onClick={(e) => {
                  e.stopPropagation();
                  onSpeakCurrent();
                }}
              >
                <Volume2 size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="banquet-dialogue-text">
          {shownText}
          {isTyping && <span className="banquet-typing-cursor">▍</span>}
        </div>

        {pendingQuiz ? (
          <div className="banquet-quiz-options" onClick={(e) => e.stopPropagation()}>
            {pendingQuiz.options.map((opt, idx) => (
              <button
                key={`${idx}-${opt.text}`}
                type="button"
                className="banquet-quiz-btn"
                onClick={() => onAnswerQuiz(idx)}
              >
                <span className="banquet-quiz-num">{idx + 1}</span>
                <span>{opt.text}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="banquet-dialogue-hint">
            {isTyping
              ? '點擊顯示全文'
              : hasMoreBeats
                ? '點擊／空白鍵 繼續 ▶'
                : '請選擇下方互動指令'}
          </div>
        )}
      </div>
    </div>
  );
};
