export type SfxKind =
  | 'click'
  | 'build'
  | 'demolish'
  | 'coin'
  | 'turn'
  | 'milestone'
  /** 戰鬥音效（Phase 3B-26，戰鬥線第 7 項）：沿用同一 Web Audio 合成，
   *  不另造音效系統；戰術戰場內的移動／攻擊／單挑／破門／勝敗皆由此發聲。 */
  | 'battle_move'
  | 'battle_attack'
  | 'battle_ranged'
  | 'battle_charge'
  | 'battle_fire'
  | 'battle_siege'
  | 'battle_breach'
  | 'battle_duel'
  | 'battle_victory'
  | 'battle_defeat'
  | 'battle_capture'
  /** 宴會 AVG 劇場音效（方案 B） */
  | 'banquet_toast'
  | 'banquet_gift'
  | 'banquet_heart'
  | 'banquet_quiz';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  duration: number,
  type: OscillatorType,
  gainValue: number,
  delay = 0
) {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playSfx(kind: SfxKind, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (kind) {
    case 'click':
      playTone(ctx, 540, 0.06, 'triangle', 0.04);
      break;
    case 'build':
      playTone(ctx, 320, 0.11, 'triangle', 0.08, 0);
      playTone(ctx, 440, 0.14, 'triangle', 0.08, 0.07);
      break;
    case 'demolish':
      playTone(ctx, 210, 0.14, 'sawtooth', 0.06, 0);
      playTone(ctx, 140, 0.18, 'triangle', 0.07, 0.06);
      break;
    case 'coin':
      playTone(ctx, 784, 0.1, 'sine', 0.07, 0);
      playTone(ctx, 1046, 0.18, 'sine', 0.08, 0.06);
      break;
    case 'turn':
      playTone(ctx, 293.66, 0.18, 'triangle', 0.08, 0);
      playTone(ctx, 392.0, 0.22, 'triangle', 0.08, 0.09);
      playTone(ctx, 440.0, 0.28, 'sine', 0.07, 0.18);
      break;
    case 'milestone':
      playTone(ctx, 392.0, 0.16, 'triangle', 0.09, 0);
      playTone(ctx, 493.88, 0.16, 'triangle', 0.09, 0.09);
      playTone(ctx, 587.33, 0.22, 'triangle', 0.09, 0.18);
      playTone(ctx, 783.99, 0.36, 'sine', 0.1, 0.27);
      break;
    case 'battle_move':
      playTone(ctx, 300, 0.07, 'triangle', 0.05);
      playTone(ctx, 380, 0.07, 'triangle', 0.04, 0.05);
      break;
    case 'battle_attack':
      playTone(ctx, 180, 0.12, 'sawtooth', 0.06);
      playTone(ctx, 90, 0.15, 'sawtooth', 0.06, 0.02);
      playTone(ctx, 1240, 0.05, 'square', 0.02, 0);
      break;
    case 'battle_ranged':
      playTone(ctx, 1100, 0.05, 'sine', 0.05);
      playTone(ctx, 880, 0.09, 'sine', 0.05, 0.05);
      break;
    case 'battle_charge':
      playTone(ctx, 300, 0.09, 'triangle', 0.07, 0);
      playTone(ctx, 420, 0.09, 'triangle', 0.07, 0.07);
      playTone(ctx, 560, 0.14, 'triangle', 0.07, 0.14);
      break;
    case 'battle_fire':
      playTone(ctx, 90, 0.25, 'sawtooth', 0.08);
      playTone(ctx, 60, 0.3, 'sawtooth', 0.07, 0.05);
      break;
    case 'battle_siege':
      playTone(ctx, 120, 0.2, 'sawtooth', 0.08);
      playTone(ctx, 80, 0.25, 'sawtooth', 0.07, 0.05);
      break;
    case 'battle_breach':
      playTone(ctx, 70, 0.4, 'sawtooth', 0.1);
      playTone(ctx, 140, 0.3, 'sawtooth', 0.07, 0.03);
      playTone(ctx, 55, 0.5, 'sawtooth', 0.08, 0.08);
      playTone(ctx, 1046, 0.12, 'sine', 0.05, 0.12);
      break;
    case 'battle_duel':
      playTone(ctx, 1568, 0.15, 'sine', 0.07);
      playTone(ctx, 2093, 0.2, 'sine', 0.06, 0.06);
      playTone(ctx, 1318, 0.12, 'triangle', 0.05, 0.12);
      break;
    case 'battle_victory':
      playTone(ctx, 523.25, 0.16, 'triangle', 0.09, 0);
      playTone(ctx, 659.25, 0.16, 'triangle', 0.09, 0.12);
      playTone(ctx, 783.99, 0.16, 'triangle', 0.09, 0.24);
      playTone(ctx, 1046.5, 0.4, 'sine', 0.1, 0.36);
      break;
    case 'battle_defeat':
      playTone(ctx, 392.0, 0.18, 'triangle', 0.08, 0);
      playTone(ctx, 329.63, 0.18, 'triangle', 0.08, 0.14);
      playTone(ctx, 261.63, 0.22, 'triangle', 0.08, 0.28);
      playTone(ctx, 196.0, 0.4, 'sine', 0.08, 0.42);
      break;
    case 'battle_capture':
      playTone(ctx, 660, 0.1, 'sawtooth', 0.06);
      playTone(ctx, 660, 0.1, 'sawtooth', 0.06, 0.14);
      break;
    case 'banquet_toast':
      playTone(ctx, 1318.5, 0.09, 'sine', 0.045, 0);
      playTone(ctx, 1760.0, 0.18, 'sine', 0.04, 0.04);
      playTone(ctx, 392.0, 0.16, 'triangle', 0.035, 0.08);
      break;
    case 'banquet_gift':
      playTone(ctx, 587.33, 0.12, 'triangle', 0.045, 0);
      playTone(ctx, 880.0, 0.14, 'sine', 0.045, 0.07);
      playTone(ctx, 1174.66, 0.24, 'sine', 0.04, 0.14);
      break;
    case 'banquet_heart':
      playTone(ctx, 523.25, 0.2, 'sine', 0.04, 0);
      playTone(ctx, 659.25, 0.24, 'sine', 0.04, 0.09);
      playTone(ctx, 783.99, 0.3, 'sine', 0.038, 0.18);
      playTone(ctx, 1046.5, 0.36, 'sine', 0.035, 0.27);
      break;
    case 'banquet_quiz':
      playTone(ctx, 659.25, 0.11, 'triangle', 0.045, 0);
      playTone(ctx, 987.77, 0.18, 'sine', 0.045, 0.09);
      break;
  }
}

/** 依文化圈樂隊音階播放一段柔和的宴會演奏樂句（無音效環境自動忽略）。 */
export function playBanquetBandPhrase(notes: readonly number[], enabled: boolean): void {
  if (!enabled || notes.length === 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  notes.slice(0, 4).forEach((freq, i) => {
    playTone(ctx, freq, 0.28, i % 2 === 0 ? 'triangle' : 'sine', 0.06, i * 0.16);
  });
}
