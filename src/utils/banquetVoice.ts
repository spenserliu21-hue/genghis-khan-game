/**
 * 宴會 AVG 劇場語音朗讀模組（瀏覽器內建 Web Speech API，零外部 API 費用）。
 * 依角色自動選擇中文女聲（妃子）或中文男聲（君主／將軍）。
 */

export type BanquetVoiceRole = 'ruler' | 'consort' | 'general' | 'narrator';

const FEMALE_VOICE_HINTS = [
  'hsiaochen',
  'hsiaoyu',
  'meijia',
  'tingting',
  'yating',
  'xiaoxiao',
  'xiaoyi',
  'zhiyu',
  'hanhan',
  'female',
  'woman',
];

const MALE_VOICE_HINTS = [
  'yunjhe',
  'yunxi',
  'yunyang',
  'kangkang',
  'zhiwei',
  'male',
  'man',
];

export function isBanquetVoiceSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export function stopBanquetSpeech(): void {
  if (!isBanquetVoiceSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // 忽略部分瀏覽器背景分頁取消例外
  }
}

function pickChineseVoice(role: BanquetVoiceRole): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;

    const zhTw = voices.filter((v) => v.lang.toLowerCase().includes('zh-tw'));
    const zhHk = voices.filter((v) => v.lang.toLowerCase().includes('zh-hk'));
    const zhCn = voices.filter((v) => v.lang.toLowerCase().includes('zh-cn'));
    const zhAny = voices.filter((v) => v.lang.toLowerCase().startsWith('zh'));
    const pool =
      zhTw.length > 0
        ? zhTw
        : zhHk.length > 0
          ? zhHk
          : zhCn.length > 0
            ? zhCn
            : zhAny;

    if (pool.length === 0) return null;

    const hints = role === 'consort' ? FEMALE_VOICE_HINTS : MALE_VOICE_HINTS;
    const matched = pool.find((v) => {
      const name = v.name.toLowerCase();
      return hints.some((h) => name.includes(h));
    });
    return matched ?? pool[0];
  } catch {
    return null;
  }
}

export function speakBanquetLine(
  text: string,
  role: BanquetVoiceRole,
  enabled: boolean
): void {
  if (!enabled || !isBanquetVoiceSupported()) return;
  const cleaned = text.replace(/[「」『』]/g, '').trim();
  if (!cleaned) return;

  stopBanquetSpeech();

  try {
    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'zh-TW';
    const voice = pickChineseVoice(role);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || 'zh-TW';
    }

    if (role === 'consort') {
      utterance.pitch = 1.12;
      utterance.rate = 0.96;
      utterance.volume = 0.85;
    } else if (role === 'ruler' || role === 'general') {
      utterance.pitch = 0.88;
      utterance.rate = 0.98;
      utterance.volume = 0.85;
    } else {
      utterance.pitch = 0.95;
      utterance.rate = 1.0;
      utterance.volume = 0.72;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // 忽略瀏覽器語音播放限制錯誤
  }
}
