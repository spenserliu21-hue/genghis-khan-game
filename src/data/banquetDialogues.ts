/**
 * 宴會 AVG 影像對話劇本模組（方案 A）。
 * 依文化圈、妃子傾向（10 類）、好感階段、連續互動與將軍忠誠度，
 * 生成一來一往的沉浸式對白、表情情緒與舞台特效。
 */
import type { ConsortTendency, CultureId } from '../types/game';
import type {
  BanquetActionType,
  BanquetGuest,
  BanquetSession,
} from '../engine/banquetEngine';
import { CULTURE_BANQUET_THEMES } from '../engine/banquetEngine';

export type BanquetSpeaker = 'ruler' | 'guest' | 'narrator';

export type BanquetMood =
  | 'warm'
  | 'delighted'
  | 'blush'
  | 'thoughtful'
  | 'heroic'
  | 'quiz'
  | 'night';

export type BanquetFxKind = 'none' | 'hearts' | 'toast' | 'gift' | 'sparkle' | 'heroic';

export interface BanquetDialogueBeat {
  id: string;
  speaker: BanquetSpeaker;
  speakerName: string;
  text: string;
  mood: BanquetMood;
  fx?: BanquetFxKind;
  statBadge?: string;
}

const CULTURE_OPENING_FLAVOR: Record<CultureId, string> = {
  mongol: '篝火噼啪作響，馬頭琴聲隨草原夜風迴盪金帳之中。',
  north_chinese: '編鐘清鳴，金屏宮燈映照丹陛，一派雍容氣象。',
  south_chinese: '湖風拂過羅紗水閣，荷燈倒映，琵琶古箏柔聲相和。',
  islamic: '琉璃拱廊下銅燈如星，烏德琴緩緩流淌出遠方商路的詩意。',
  indian: '金殿油燈綴滿花環，錫塔琴聲伴隨焚香氤氳整座宮廷。',
  japanese: '夜櫻微落於障子門外，十三絃箏清音迴盪靜謐長廊。',
  southeast: '椰影搖曳金塔露台，火把映亮銅琴樂聲與南海晚風。',
  west_european: '壁爐燭火照亮紋章掛毯，吟遊詩人撥響豎琴迎候君臣。',
  east_european: '貂毛帷幔隔絕寒風，金頂木宮內火光溫暖、三角琴歡鳴。',
  byzantine: '紫袍金頂馬賽克在燭光下閃耀，聖樂迴盪於高聳大理石穹頂。',
  egyptian: '尼羅河晚風穿過砂岩列柱，星夜下的埃及豎琴聲悠遠動人。',
  north_european: '長屋火塘熊熊燃燒，號角與蜜酒香氣引燃英雄的豪情。',
  korean: '丹青宮閣內青瓷映燈，伽耶琴清雅之音伴著淡淡茶香。',
  west_african: '泥磚宮殿裡科拉鼓聲如雨，griot 的史詩伴著金鹽商隊的傳說迴盪夜空。',
};

const TENDENCY_RULER_TALK: Record<ConsortTendency, string[]> = {
  architecture: [
    '近日巡視城廓，見那飛簷拱頂甚是精巧。依妳之見，若要修葺宮苑，該重氣勢還是重雅緻？',
    '這座殿宇的採光與梁柱格局頗為考究，不知在妳心中，最美的宮城是何模樣？',
  ],
  tactics: [
    '邊疆風雲變幻，朕常在夜間推演沙盤。若是妳居高臨下守住隘口，會如何破敵？',
    '方才與諸將論及行軍佈陣，妳眉宇間頗有見地，不妨說說妳對奇正之道的看法。',
  ],
  scholarship: [
    '亂世之中仍能保有書卷之氣，實屬難得。近來妳可曾讀到什麼發人深省的典籍？',
    '諸國史策各有千秋，朕想聽妳談談，歷代明君之所以盛衰的關鍵為何？',
  ],
  art: [
    '今夜樂聲悠揚，燭影入畫，倒叫朕想起妳平日揮毫的風雅神韻。',
    '各國畫師與樂師齊聚一堂，妳覺得這場夜宴的色調與曲風，可有可添彩之處？',
  ],
  medicine: [
    '軍旅奔波最怕疫疾與傷病，朕聽聞妳通曉藥理與養生之道，不知有何良方？',
    '季節交替之際，將士與宮人都易感風寒，今夜特意備了溫補湯飲，妳且嚐嚐是否合宜。',
  ],
  weapons: [
    '良匠千錘百鍊方能成一柄好刃。這幾日工坊送來不少新鍛兵甲，妳眼力獨到，可願一觀？',
    '弓馬刀槍各具剛柔，不知在妳心中，何等兵器最顯王者氣概？',
  ],
  craft: [
    '絲綢織造、金銀細工皆見匠心。方才看見妳髮間步搖，紋理細膩非凡。',
    '商隊從遠方帶回許多珍奇器物，朕正想請教妳如何辨識其中真正的巧工之作。',
  ],
  navigation: [
    '海天盡頭尚有無數未知國度，星象與羅盤如何引航，朕始終甚為神往。',
    '聽聞南方商船乘季風而行，千里之遙數旬可至。妳若遠遊，最想去哪片海岸看看？',
  ],
  agriculture: [
    '倉廩實而天下安。今年秋收將至，妳可曾留意城外農田與水渠的光景？',
    '每一粒稻麥都承載著百姓心血，這杯清酒敬辛勤耕耘之民，也敬妳的溫厚胸懷。',
  ],
  pasture: [
    '駿馬與羊群是大地的恩賜。望著夜空星河，不禁讓人懷念遼闊青翠的牧場。',
    '好馬須得善御者相伴，朕覺得妳性情坦蕩純粹，正如風拂過原野一般舒朗。',
  ],
};

const TENDENCY_RULER_LISTEN: Record<ConsortTendency, string[]> = {
  architecture: ['今夜不必拘禮，妳且慢慢道來，家鄉的殿堂與庭園有什麼獨到之處？'],
  tactics: ['說吧，妳平日冷眼旁觀軍國大事，對當前局勢可有獨到見解？'],
  scholarship: ['朕願洗耳恭聽，且說說妳心儀的詩文與古賢故事。'],
  art: ['妳一談起琴棋書畫便眸光閃亮，今夜朕只當妳最忠實的聽眾。'],
  medicine: ['且坐近些，把妳從各地醫書裡學來的趣聞與秘方說給朕聽聽。'],
  weapons: ['難得有人對兵甲鑄造如此熟稔，快與朕說說那些名刃背後的傳說吧。'],
  craft: ['這些精巧技藝的門道，朕平時無暇細究，今夜正好聽妳娓娓道來。'],
  navigation: ['把妳聽過的航海奇聞與異國星辰，全都說予朕聽吧。'],
  agriculture: ['民間節氣與耕作的甘苦，正需要有人像妳這般細細說與朕聽。'],
  pasture: ['講講妳記憶裡草原與牧歌的故事吧，讓這座金殿也多幾分自由氣息。'],
};

const TENDENCY_RULER_GIFT: Record<ConsortTendency, string[]> = {
  architecture: ['朕命人尋來一具微縮雕花宮燈與琉璃磚匣，願這份巧思能點亮妳的案頭。'],
  tactics: ['這是以暖玉雕琢的兵法棋子，閒時可與朕對弈幾局，切磋妙計。'],
  scholarship: ['商隊剛獻上裝幀考究的古卷與松煙墨，贈予妳正合「寶劍贈烈士、良書配佳人」。'],
  art: ['這幅金泥山水卷與上好螺鈿畫盒，唯有妳的品味才配得上它。'],
  medicine: ['朕特令人備好西域沉香玉藥盒與名貴藥材，願妳平安康健。'],
  weapons: ['這柄綴著綠松石的裝飾短匕與金絲護腕，雖非戰陣之器，卻最襯妳的英氣。'],
  craft: ['這是千里之外運來的織金錦緞與琺瑯首飾盒，請妳收下，莫要推辭。'],
  navigation: ['這枚鑲金星盤與南海明珠，願它如星辰般照映妳前行的長夜。'],
  agriculture: ['這套釉色溫潤的青瓷茶具與新摘春茶，送予妳在閒暇時慢品歲月靜好。'],
  pasture: ['這是以赤金與琥珀打製的駿馬佩飾，望妳戴上它時常展歡顏。'],
};

const RULER_GENERAL_TOAST_LINES = [
  '將軍征戰辛勞！今夜不談軍令，只論情義。來，滿飲此杯！',
  '朕能有今日基業，全賴諸位浴血疆場。此杯敬將軍之勇略！',
  '天下未定，正須與將軍同舟共濟。待凱旋之日，朕再與你痛飲三百杯！',
  '軍國大事勞神，今夜樂聲正濃，將軍且寬心暢飲，有什麼難處儘管直言！',
];

function pickLine<T>(arr: readonly T[], seed: number): T {
  const idx = Math.abs(Math.floor(seed)) % arr.length;
  return arr[idx];
}

export function buildBanquetOpeningBeats(
  session: BanquetSession,
  guest: BanquetGuest | undefined
): BanquetDialogueBeat[] {
  const theme = CULTURE_BANQUET_THEMES[session.cityCulture] ?? CULTURE_BANQUET_THEMES.mongol;
  const flavor = CULTURE_OPENING_FLAVOR[session.cityCulture] ?? CULTURE_OPENING_FLAVOR.mongol;

  const beats: BanquetDialogueBeat[] = [
    {
      id: `open_narr_${session.turn}`,
      speaker: 'narrator',
      speakerName: `${theme.hallTitle}`,
      text: `${flavor} ${theme.bandName}奏起迎賓曲，${session.guests.length} 位賓客依序入席。`,
      mood: 'warm',
      fx: 'sparkle',
    },
  ];

  if (guest) {
    beats.push(buildGuestGreetingBeat(session, guest, 'open_greet'));
  }

  return beats;
}

export function buildGuestGreetingBeat(
  session: BanquetSession,
  guest: BanquetGuest,
  idPrefix = 'greet'
): BanquetDialogueBeat {
  if (guest.kind === 'general') {
    const loyalty = guest.loyalty ?? 80;
    const text =
      guest.isLoyaltyExempt || loyalty >= 95
        ? `「${session.rulerName}！承蒙邀宴，末將必肝腦塗地，誓護社稷安寧！」`
        : loyalty >= 75
          ? `「主公召見，末將榮幸之至。今夜願陪主公暢飲一番！」`
          : `「……承蒙主公賜宴。不知今夜召我前來，可有要事相商？」`;
    return {
      id: `${idPrefix}_${guest.id}_${guest.interactionCount}`,
      speaker: 'guest',
      speakerName: guest.name,
      text,
      mood: loyalty >= 85 ? 'heroic' : 'thoughtful',
      fx: 'none',
    };
  }

  const aff = guest.affection ?? 20;
  const culture = guest.culture ?? session.cityCulture;
  const isChinese = culture === 'north_chinese' || culture === 'south_chinese';
  let text: string;
  let mood: BanquetMood = 'warm';

  if (aff >= 100) {
    text = isChinese
      ? `「陛下……臣妾盼了一整日，終於等到與您並肩坐下共飲這杯清露了。」`
      : `「我的君王，您眼裡的星光比今晚所有燭火都明亮，今夜我只屬於您。」`;
    mood = 'blush';
  } else if (aff >= 70) {
    text = isChinese
      ? `「陛下政務繁忙，仍記得邀臣妾赴宴，臣妾心中實在歡喜。」`
      : `「能伴在您身側聽這場樂曲，便是我最珍視的時光呢。」`;
    mood = 'delighted';
  } else if (aff >= 40) {
    text = isChinese
      ? `「臣妾見過陛下。今夜絲竹甚美，不知陛下想先聊些什麼？」`
      : `「今晚的宴席氣派非凡，君王似乎心情不錯？」`;
    mood = 'warm';
  } else {
    text = isChinese
      ? `「臣妾向陛下請安。初次同席，若有失儀之處，還望陛下海涵。」`
      : `「感謝君王相邀。不知在這場夜宴上，您想與我談些什麼？」`;
    mood = 'thoughtful';
  }

  return {
    id: `${idPrefix}_${guest.id}_${guest.interactionCount}_${aff}`,
    speaker: 'guest',
    speakerName: guest.name,
    text,
    mood,
    fx: aff >= 100 ? 'hearts' : 'none',
  };
}

export function buildBanquetActionBeats(params: {
  session: BanquetSession;
  action: BanquetActionType;
  guest: BanquetGuest;
  delta: number;
  afterValue: number;
  seed: number;
  quizTriggered?: boolean;
}): BanquetDialogueBeat[] {
  const { session, action, guest, delta, afterValue, seed, quizTriggered } = params;
  const uid = `${action}_${guest.id}_${guest.interactionCount}_${seed}`;

  if (action === 'talk_general') {
    const rulerLine = pickLine(RULER_GENERAL_TOAST_LINES, seed);
    const reply =
      guest.isLoyaltyExempt || afterValue >= 95
        ? `「主公厚愛，${guest.name}永生難忘！只要主公旗幟所指，末將定當一馬當先！」`
        : afterValue >= 80
          ? `「痛快！能追隨主公左右，實乃生平幸事！這杯我先乾為敬！」`
          : `「……主公一番誠言，令末將心中頓覺敞亮。先前微臣多慮了，願效犬馬之勞！」`;

    return [
      {
        id: `${uid}_r`,
        speaker: 'ruler',
        speakerName: session.rulerName,
        text: `「${rulerLine}」`,
        mood: 'heroic',
        fx: 'toast',
      },
      {
        id: `${uid}_g`,
        speaker: 'guest',
        speakerName: guest.name,
        text: reply,
        mood: 'heroic',
        fx: 'heroic',
        statBadge: guest.isLoyaltyExempt
          ? '一門忠誠 100'
          : `忠誠 +${delta} → ${afterValue}/100`,
      },
    ];
  }

  const tendency = guest.tendency ?? 'scholarship';
  const culture = guest.culture ?? session.cityCulture;
  const isChinese = culture === 'north_chinese' || culture === 'south_chinese';
  const streak = guest.streakCount;

  const rulerPool =
    action === 'talk_consort'
      ? TENDENCY_RULER_TALK[tendency]
      : action === 'listen_consort'
        ? TENDENCY_RULER_LISTEN[tendency]
        : TENDENCY_RULER_GIFT[tendency];

  const rulerLine = pickLine(rulerPool, seed);
  let reply: string;
  let mood: BanquetMood = 'warm';
  let fx: BanquetFxKind = action === 'gift_consort' ? 'gift' : 'sparkle';

  if (quizTriggered) {
    reply = isChinese
      ? `「陛下果然淵博風趣！臣妾忽然想到一個極有趣的問題，若陛下答得上來，臣妾這顆心便全歸您了。」`
      : `「呵呵，聽您說得這般投入，我倒想考考您！若是答對了，今夜我的心意便全然滿盈！」`;
    mood = 'quiz';
    fx = 'sparkle';
  } else if (afterValue >= 100) {
    reply = isChinese
      ? `「陛下……您對臣妾的情意，臣妾已再清楚不過了。今夜宴散之後，可願移駕寢宮一敘？」`
      : `「夠了、已經夠了……我的心早已被您填滿。散席後，我在月色下的寢宮等您。」`;
    mood = 'blush';
    fx = 'hearts';
  } else if (delta >= 17 || streak >= 3) {
    reply = isChinese
      ? `「（掩唇輕笑，雙頰微紅）陛下如此用心相待，臣妾再怎樣含蓄，也藏不住此刻的歡喜了。」`
      : `「真教人驚喜！您竟如此懂得我的心意……我的心跳得快了一些呢。」`;
    mood = 'blush';
    fx = 'hearts';
  } else if (delta >= 11 || streak === 2) {
    reply =
      action === 'gift_consort'
        ? `「這份禮物何等珍貴精巧……您總是這樣體貼入微，教我如何不心動？」`
        : action === 'listen_consort'
          ? `「謝謝您願意這樣安靜地傾聽。在巍峨宮廷裡，能有如此知音真是難得。」`
          : `「您的話句句說進我心坎裡了。再陪我多聊一會兒好嗎？」`;
    mood = 'delighted';
    fx = action === 'gift_consort' ? 'gift' : 'hearts';
  } else {
    reply = isChinese
      ? `「（輕輕點頭微笑）陛下言之有理。臣妾覺得此刻氣氛頗為融洽呢。」`
      : `「嗯，我記下了。您倒是個比傳聞中溫柔許多的君主呢。」`;
    mood = 'warm';
    fx = action === 'gift_consort' ? 'gift' : 'sparkle';
  }

  return [
    {
      id: `${uid}_r`,
      speaker: 'ruler',
      speakerName: session.rulerName,
      text: `「${rulerLine}」`,
      mood: action === 'gift_consort' ? 'delighted' : 'warm',
      fx: action === 'gift_consort' ? 'gift' : 'none',
    },
    {
      id: `${uid}_g`,
      speaker: 'guest',
      speakerName: guest.name,
      text: reply,
      mood,
      fx,
      statBadge: `好感 +${delta} → ${afterValue}%${afterValue >= 100 ? ' ♥ 滿' : ''}`,
    },
  ];
}

export function buildQuizResultBeats(params: {
  consortName: string;
  rulerName: string;
  correct: boolean;
  correctAnswer: string;
}): BanquetDialogueBeat[] {
  const { consortName, rulerName, correct, correctAnswer } = params;
  if (correct) {
    return [
      {
        id: `quiz_ok_g_${consortName}`,
        speaker: 'guest',
        speakerName: consortName,
        text: `「（雙眸一亮，驚喜盈面）竟真的被 ${rulerName} 答對了！想不到您不只雄才大略，還如此博學多聞……臣妾心服口服！」`,
        mood: 'blush',
        fx: 'hearts',
        statBadge: '答對！好感 100% 全滿',
      },
    ];
  }
  return [
    {
      id: `quiz_err_g_${consortName}`,
      speaker: 'guest',
      speakerName: consortName,
      text: `「（掩口輕笑）差了一點呢！正解應是『${correctAnswer}』。沒關係，能見您這般認真思索，臣妾已十分開心。」`,
      mood: 'warm',
      fx: 'sparkle',
      statBadge: `正解：${correctAnswer}`,
    },
  ];
}

export function buildBedchamberGreetingBeat(
  consortName: string,
  culture?: CultureId
): BanquetDialogueBeat {
  const isChinese = culture === 'north_chinese' || culture === 'south_chinese';
  return {
    id: `bed_${consortName}`,
    speaker: 'guest',
    speakerName: consortName,
    text: isChinese
      ? `「夜深露重，金殿燈火已歇。陛下，臣妾已備好溫茶與羅帳，願與陛下共度此良宵。」`
      : `「月色正好，喧囂終於散去。我的君王，今夜請安心歇在我身旁吧。」`,
    mood: 'night',
    fx: 'hearts',
  };
}
