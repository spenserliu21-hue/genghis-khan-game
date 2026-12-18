export type SfxKind = 'click' | 'build' | 'demolish' | 'coin' | 'turn' | 'milestone';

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
  }
}
