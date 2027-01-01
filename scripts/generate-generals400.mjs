import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const specPath = path.join(root, 'docs', 'PHASE3_4_SPEC.md');
const outPath = path.join(root, 'src', 'data', 'generals400.ts');

const md = fs.readFileSync(specPath, 'utf8');
const lines = md.split(/\r?\n/);

// v10: portraits are assigned from a seq-based pool, so any SPEC row reorder
// reshuffles faces (the v9 write-back reordered rows: 516 id shifts, 371 face
// swaps). Preserve each existing general's portrait BY NAME from the current
// generated file, so regeneration never changes a face; only genuinely new
// generals get a pool portrait. (Old .svg values are normalised to .jpg.)
const PORTRAIT_BY_NAME = new Map();
try {
  const existing = fs.readFileSync(outPath, 'utf8');
  const re = /"name": "([^"]+)"[\s\S]*?"portraitUrl": (?:assetUrl\()?\"([^"]+)\"/g;
  let m;
  while ((m = re.exec(existing)) !== null) {
    PORTRAIT_BY_NAME.set(m[1], m[2].replace(/\.svg$/, '.jpg'));
  }
} catch {
  // No existing file (fresh clone): pool assignment below applies to all.
}

const SECTION_META = [
  { prefix: '#### A.', factionId: 'mongol', regionTag: 'mongol' },
  { prefix: '#### B.', factionId: 'jin', regionTag: 'chinese' },
  { prefix: '#### C.', factionId: 'song', regionTag: 'chinese' },
  { prefix: '#### D.', factionId: 'xia', regionTag: 'chinese' },
  { prefix: '#### E.', factionId: 'kamakura', regionTag: 'japanese' },
  { prefix: '#### F.', factionId: 'goryeo', regionTag: 'korean' },
  { prefix: '#### G.', factionId: 'delhi', regionTag: 'indian' },
  { prefix: '#### H.', factionId: 'khwarazm', regionTag: 'islamic' },
  { prefix: '#### I-1.', factionId: 'europe', regionTag: 'west_europe' },
  { prefix: '#### I-2.', factionId: 'east_europe', regionTag: 'east_europe' },
  // J/K became playable factions in v8 (Phase 3B-2): Southeast Asia Alliance & Frontier Alliance.
  // Their rows no longer carry the "(在野)" city marker (except envoy 周達觀), so the
  // generator's wandering fallback no longer strips their factionId.
  { prefix: '#### J.', factionId: 'southeast', regionTag: 'southeast_asia' },
  { prefix: '#### K.', factionId: 'frontier', regionTag: 'frontier' },
  // L became a playable faction in v8 (Phase 3B-12): North Europe Alliance.
  // Four of its 16 generals (Henry III, Richard of Cornwall, Edward I,
  // Simon de Montfort) moved here from I-1 (Paris -> London); their stats,
  // birth/death years, loyalty, traits and aptitudes are unchanged.
  { prefix: '#### L.', factionId: 'north_europe', regionTag: 'north_europe' },
  // M/N became playable factions in v10: Almohad Caliphate & Mali Empire.
  { prefix: '#### M.', factionId: 'almohad', regionTag: 'north_africa' },
  { prefix: '#### N.', factionId: 'mali', regionTag: 'west_africa' },
];

const CITY_MAP = {
  哈拉和林: 'karakorum',
  克魯倫: 'kerulen',
  中都: 'zhongdu',
  太原: 'taiyuan',
  汴京: 'bianjing',
  成都: 'chengdu',
  襄陽: 'xiangyang',
  臨安: 'linan',
  興慶: 'xingqing',
  敦煌: 'dunhuang',
  撒馬爾罕: 'samarkand',
  布哈拉: 'bukhara',
  巴格達: 'baghdad',
  開羅: 'cairo',
  巴黎: 'paris',
  威尼斯: 'venice',
  羅馬: 'rome',
  君士坦丁堡: 'constantinople',
  基輔: 'kiev',
  鎌倉: 'kamakura',
  京都: 'kyoto',
  開城: 'kaesong',
  德里: 'delhi',
  拉合爾: 'lahore',
  // Southeast Asia now has its own cities (v8, 28-city map)
  河內: 'thanglong',
  占城: 'thanglong',
  吳哥: 'angkor',
  蒲甘: 'angkor',
  // North Europe & Korea now have their own cities (v8, Phase 3B-12, 34-city map)
  倫敦: 'london',
  哥本哈根: 'copenhagen',
  斯德哥爾摩: 'stockholm',
  卑爾根: 'bergen',
  平壤: 'pyongyang',
  慶州: 'gyeongju',
  // Frontier Alliance cities (v8; were missing until v10 — 22 generals fell back to 'karakorum')
  薩萊: 'sarai',
  提比里斯: 'tbilisi',
  // Almohad & Mali cities (v10, 42-city map)
  馬拉喀什: 'marrakech',
  非斯: 'fez',
  阿爾及爾: 'algiers',
  突尼斯: 'tunis',
  尼亞尼: 'niani',
  康加巴: 'kangaba',
  傑內: 'djenne',
  加奧: 'gao',
  // Ghana's old capital Koumbi Saleh is not a game city; its last king stations at Niani
  庫姆比·薩利赫: 'niani',
};

const LEGACY_IDS = {
  鐵木真: 'genghis',
  速不台: 'subutai',
  哲別: 'jebe',
  木華黎: 'muqali',
  完顏璟: 'wanyanjing',
  完顏陳和尚: 'wanyancs',
  蒲鮮萬奴: 'puxianwannu',
  趙擴: 'zhaokuo',
  辛棄疾: 'xinqiji',
  孟宗政: 'yuelin',
  李安全: 'lianquan',
  嵬名令公: 'weimingleg',
  摩訶末: 'muhammad',
  法赫爾丁: 'khujandi',
  札蘭丁: 'jalal',
  帖木兒滅里: 'temurmalik',
  腓力二世: 'philip2',
  丹多洛: 'dandolo',
  奧諾里烏斯: 'innocent',
  鮑德溫: 'baldwin',
  姆斯季斯拉夫: 'mstislav',
};

// The 15 starting faction rulers in 1206 (v8: + southeast 李朝高宗, frontier 塔瑪爾女王, north_europe 亨利三世; v10: + almohad 穆罕默德·納賽爾, mali 松迪亞塔·凱塔)
const STARTING_RULERS = {
  mongol: '鐵木真',
  jin: '完顏璟',
  song: '趙擴',
  xia: '李安全',
  kamakura: '源實朝',
  goryeo: '高麗高宗',
  delhi: '庫特布·丁·艾巴克',
  khwarazm: '摩訶末',
  europe: '腓力二世',
  east_europe: '姆斯季斯拉夫',
  southeast: '李朝高宗',
  frontier: '塔瑪爾女王',
  north_europe: '亨利三世',
  almohad: '穆罕默德·納賽爾',
  mali: '松迪亞塔·凱塔',
};

const RULER_PORTRAIT_URLS = {
  mongol: '/assets/portraits/mongol.jpg',
  jin: '/assets/portraits/jin.jpg',
  song: '/assets/portraits/song.jpg',
  xia: '/assets/portraits/xia.jpg',
  kamakura: '/assets/portraits/kamakura.jpg',
  goryeo: '/assets/portraits/goryeo.jpg',
  delhi: '/assets/portraits/delhi.jpg',
  khwarazm: '/assets/portraits/khwarazm.jpg',
  europe: '/assets/portraits/europe.jpg',
  east_europe: '/assets/portraits/east_europe.jpg',
  // v10: the three v8 alliance rulers use faction portraits (was custom_*.svg);
  // v11: almohad/mali now use their dedicated hero portrait files.
  southeast: '/assets/portraits/southeast.jpg',
  frontier: '/assets/portraits/frontier.jpg',
  north_europe: '/assets/portraits/north_europe.jpg',
  almohad: '/assets/portraits/almohad.jpg',
  mali: '/assets/portraits/mali.jpg',
};

// Portrait pool indices (1..43) per region and gender
const PORTRAIT_POOLS = {
  mongol: { male: [1, 2, 4], female: [3] },
  chinese: { male: [5, 6, 7], female: [8] },
  japanese: { male: [9, 10], female: [11] },
  korean: { male: [12, 6, 5], female: [8, 11] },
  indian: { male: [13, 14, 16], female: [15] },
  islamic: { male: [17, 18, 19, 20, 22, 23], female: [21] },
  west_europe: { male: [25, 26, 28, 29, 30], female: [27, 35] },
  east_europe: { male: [31, 32, 33], female: [34] },
  southeast_asia: { male: [14, 16, 5, 10], female: [15, 8] },
  frontier: { male: [24, 32, 33, 2, 4], female: [34, 3] },
  north_europe: { male: [25, 26, 28, 29, 30], female: [27, 35] },
  // North Africa (Almohad) is Islamic culture circle; West Africa (Mali) uses dedicated portraits 36..43 (v11).
  north_africa: { male: [17, 18, 19, 20, 22, 23], female: [21] },
  west_africa: { male: [36, 37, 38, 39, 40, 41], female: [42, 43] },
};

// 21 Historical father-son lineages from spec 2.2.1 (childName -> fatherName)
const FATHER_LINKS = {
  // Mongol Golden Family
  朮赤: '鐵木真',
  察合台: '鐵木真',
  窩闊台: '鐵木真',
  拖雷: '鐵木真',
  // Jochi line
  斡兒答: '朮赤',
  拔都: '朮赤',
  昔班: '朮赤',
  別兒哥: '朮赤',
  // Ogedei line
  貴由: '窩闊台',
  // Tolui line
  蒙哥: '拖雷',
  忽必烈: '拖雷',
  旭烈兀: '拖雷',
  阿里不哥: '拖雷',
  // Kublai line
  真金太子: '忽必烈',
  那木罕: '忽必烈',
  忽哥赤: '忽必烈',
  // Subutai line
  兀良合台: '速不台',
  阿朮: '兀良合台',
  // Wang line
  汪忠臣: '汪世顯',
  // Naiman
  屈出律: '塔陽汗',
  // Song Meng
  孟珙: '孟宗政',
  // Xia Li
  李德旺: '李遵頊',
  // Japan Minamoto
  源賴家: '源賴朝',
  源實朝: '源賴朝',
  // Japan Hojo 5 gens
  北條義時: '北條時政',
  北條泰時: '北條義時',
  北條時氏: '北條泰時',
  北條經時: '北條時氏',
  北條時賴: '北條時氏',
  北條時宗: '北條時賴',
  // Japan Adachi
  安達泰盛: '安達景盛',
  // Goryeo Choe
  崔瑀: '崔忠獻',
  崔沆: '崔瑀',
  崔竩: '崔沆',
  // Delhi Iltutmish
  拉齊婭蘇丹: '伊勒圖米什',
  '魯克努丁·菲魯茲': '伊勒圖米什',
  '穆伊茲丁·巴赫拉姆': '伊勒圖米什',
  '納賽爾丁·馬哈茂德': '伊勒圖米什',
  // Khwarazm
  札蘭丁: '摩訶末',
  // France Capetian
  路易八世: '腓力二世',
  路易九世: '路易八世',
  腓力三世: '路易九世',
  // England Plantagenet
  亨利三世: '約翰王',
  愛德華一世: '亨利三世',
  // HRE Hohenstaufen
  亨利七世: '腓特烈二世',
  康拉德四世: '腓特烈二世',
  // Nicaea
  狄奧多爾二世·拉斯卡利斯: '約翰三世·瓦塔澤斯',
  約翰四世·拉斯卡利斯: '狄奧多爾二世·拉斯卡利斯',
  // Rus Vladimir
  雅羅斯拉夫二世: '弗謝沃洛德三世',
  '亞歷山大·涅夫斯基': '雅羅斯拉夫二世',
  // Scotland (Phase 3B-12)
  '亞歷山大三世': '亞歷山大二世',
  // Norway (Phase 3B-12)
  '馬格努斯六世': '哈康四世',
  // Denmark (Phase 3B-12)
  '埃里克四世': '瓦爾德馬二世',
  // Goryeo (Phase 3B-12)
  '忠宣王王璋': '高麗忠烈王王賰',
  // Phase 3B-13 (v9, 83 new generals): only new children are linked here,
  // so no existing general gains a fatherId.
  // Western Xia
  '李德任': '李遵頊',
  '李惟忠': '李德任',
  '李承禎': '李安全',
  '察哈公主': '李安全',
  '察罕': '曲也怯律',
  '愛魯': '昔里鈐部',
  // Goryeo
  '洪茶丘': '洪福源',
  // Delhi
  '布格拉汗': '巴爾班',
  '納西爾丁·穆罕默德': '巴爾班',
  // Southeast Asia
  '陳國峴': '陳興道',
  '班孟': '頗坤西因陀羅提',
  '樂泰': '蘭甘亨',
  // Frontier
  '魯速丹': '塔瑪爾女王',
  '斯特凡·拉多斯拉夫': '斯特凡·尼曼雅二世',
  '斯特凡·弗拉迪斯拉夫': '斯特凡·尼曼雅二世',
  // East Europe
  '尤里二世': '弗謝沃洛德三世',
  '德米特里·亞歷山德羅維奇': '亞歷山大·涅夫斯基',
  '安德洛尼卡二世': '米海爾八世',
  '斯特凡五世': '貝拉四世',
  '瓦茨拉夫一世': '普熱米斯爾·奧托卡一世',
  // North Europe
  '瓦爾德馬·比爾格松': '比爾格·雅爾',
  '馬格努斯·拉杜洛斯': '比爾格·雅爾',
  // West Europe
  '腓力四世': '腓力三世',
  '桑喬四世': '阿方索十世',
  '佩德羅三世': '詹姆士一世',
  '曼弗雷德': '腓特烈二世',
  // Missing links found during the v10 regeneration audit (SPEC §2.2.1)
  '克努特·瓦爾德馬森': '瓦爾德馬二世',
  '理查·馬歇爾': '威廉·馬歇爾',
  // Almohad / Hafsid / Marinid / Zayyanid / Nasrid (v10)
  '優素福二世': '穆罕默德·納賽爾',
  '阿布·宰德·阿卜杜·拉赫曼': '阿布·穆罕默德·伊本·阿比·哈夫斯',
  '阿布·扎卡里亞·葉海亞': '阿布·穆罕默德·伊本·阿比·哈夫斯',
  '穆罕默德·穆斯坦綏爾': '阿布·扎卡里亞·葉海亞',
  '葉海亞二世·瓦提克': '穆罕默德·穆斯坦綏爾',
  '阿布·哈夫斯·奧馬爾一世': '阿布·扎卡里亞·葉海亞',
  '阿布·法里斯': '易卜拉欣一世',
  '阿布·阿西達·穆罕默德二世': '葉海亞二世·瓦提克',
  '阿布·卡西姆·阿扎菲': '阿布·阿巴斯·阿扎菲',
  '阿布·賽義德·奧斯曼一世': '阿卜杜·哈克一世',
  '阿布·馬魯夫·穆罕默德': '阿卜杜·哈克一世',
  '阿布·葉海亞·伊本·阿卜杜·哈克': '阿卜杜·哈克一世',
  '阿布·優素福·雅庫布': '阿卜杜·哈克一世',
  '阿布·雅庫布·優素福·阿爾·納賽爾': '阿布·優素福·雅庫布',
  '阿布·賽義德·奧斯曼·伊本·亞格穆拉森': '亞格穆拉森·伊本·齊亞',
  '穆罕默德二世·法基赫': '伊本·納斯爾（穆罕默德一世）',
  // Mali (v10) — Mansa Traoré / Tiramakan are NOT father and son (v2 Q4);
  // Bēr Falaku / Yāsiboy succeed Ali Kur but parentage is unattested: no links.
  '曼薩·瓦利·凱塔': '松迪亞塔·凱塔',
};

function stripMd(s) {
  return s.replace(/\*\*/g, '').replace(/`/g, '').trim();
}

function parseYears(raw, name) {
  const clean = raw.replace(/約/g, '').replace(/\*/g, '').trim();
  const hasStar = raw.includes('*');
  const parts = clean.split(/[–-]/).map((p) => p.trim());
  const parseNum = (str) => {
    if (!str || str === '？' || str === '不詳') return null;
    const m = str.match(/(\d{4})/);
    if (!m) return null;
    if (str.includes('/')) {
      const after = str.split('/')[1];
      if (after && /^\d{2}$/.test(after)) {
        return Number(m[1].slice(0, 2) + after);
      }
      if (after && /^\d{4}$/.test(after)) {
        return Number(after);
      }
    }
    return Number(m[1]);
  };

  let birthYear = parseNum(parts[0]);
  let deathYear = parseNum(parts[1]);

  if (deathYear === null && birthYear !== null) {
    deathYear = birthYear + 55;
  } else if (birthYear === null && deathYear !== null) {
    birthYear = deathYear - 42;
  } else if (birthYear === null && deathYear === null) {
    birthYear = 1175;
    deathYear = 1230;
  }

  // What-if figures marked * with pre-1206 historic deaths stay alive long enough to recruit
  // v10 exception: 卡洛揚／博尼法斯·蒙費拉托／僕散揆 all died in 1207 and are
  // opening-active in 1206 — their 1207 death years are real and must NOT be extended to 1222.
  const DEATH_1207 = new Set(['卡洛揚', '博尼法斯·蒙費拉托', '僕散揆']);
  if (!DEATH_1207.has(name) && (hasStar || deathYear < 1208)) {
    deathYear = Math.max(deathYear, 1222);
  }
  if (deathYear <= birthYear + 18) {
    deathYear = birthYear + 45;
  }

  // Special case: 忽哥赤 birthYear unknown, son of Kublai (1215)
  if (name === '忽哥赤') {
    birthYear = 1246;
    deathYear = 1271;
  }

  return { birthYear, deathYear };
}

function parseRole(tagStr, isStartingRuler) {
  if (isStartingRuler || tagStr.includes('君主')) return 'ruler';
  if (tagStr.includes('一門')) return 'royal';
  if (tagStr.includes('學者')) return 'scholar';
  if (tagStr.includes('重臣')) return 'minister';
  if (tagStr.includes('在野')) return 'wandering';
  return 'general';
}

function parseTraits(raw) {
  const clean = stripMd(raw);
  if (!clean) return [];
  return clean
    .split(/[・、,/]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

let currentSection = null;
const records = [];
let seq = 1;

// 分級制度已於 2026-12-21 由使用者決定移除（帶隊傷害一律相同）：
// 生成器不再解析 SPEC §2.2.2 的分級表、不再產出 tier／signatureTrait 欄位。
// §2.2.2 兩表已自規格書移除，僅作歷史說明。

// Locate the roster table dynamically (was hardcoded 107..568; doc edits above §2.2 shifted it)
const rosterStart = lines.findIndex((l) => l.startsWith('### 2.2'));
const rosterEnd = lines.findIndex((l) => l.startsWith('#### 2.2.1'));
if (rosterStart < 0 || rosterEnd < 0 || rosterEnd <= rosterStart) {
  console.error('Roster section boundaries not found in spec');
  process.exit(1);
}

for (let i = rosterStart; i < rosterEnd; i++) {
  const line = lines[i] ?? '';
  if (line.startsWith('#### ')) {
    const matched = SECTION_META.find((m) => line.startsWith(m.prefix));
    if (matched) currentSection = matched;
    continue;
  }
  if (!line.startsWith('|') || !currentSection) continue;
  const cells = line.split('|').slice(1, -1).map((s) => s.trim());
  if (cells.length !== 10 || cells[0] === '姓名' || cells[0].startsWith(':---')) continue;

  const name = stripMd(cells[0]);
  const tagStr = stripMd(cells[1]);
  const title = stripMd(cells[2]);
  const cityRaw = stripMd(cells[3]);
  const yearsRaw = stripMd(cells[4]);
  const statsRaw = stripMd(cells[5]);
  const loyalty = Number(stripMd(cells[6])) || 85;
  const aptRaw = stripMd(cells[7]);
  const traitsRaw = cells[8];
  const traitNote = stripMd(cells[9]);

  const [leadership, combat, intellect, politics] = statsRaw.split('/').map((n) => Number(n.trim()));
  const [cavalry, archery, infantry, siege, naval] = aptRaw.split('/').map((a) => a.trim());

  const isLater = cityRaw.includes('(後)');
  const isWanderingTag = cityRaw.includes('(在野)');
  const baseCityName = cityRaw.replace(/\(後\)|\(在野\)/g, '').trim();
  const homeCityId = CITY_MAP[baseCityName] ?? 'karakorum';

  const { birthYear, deathYear } = parseYears(yearsRaw, name);
  const gender = tagStr.includes('女性') || /女王|王后|皇后|公主|尼姑|御台所|政子|拉齊婭/.test(name + title)
    ? 'female'
    : 'male';

  const isStartingRuler = STARTING_RULERS[currentSection.factionId] === name;
  const role = parseRole(tagStr, isStartingRuler);
  const id = LEGACY_IDS[name] ?? `gen_${String(seq).padStart(3, '0')}`;
  seq++;

  let status;
  let factionId = currentSection.factionId;

  if (isStartingRuler) {
    status = 'active';
  } else if (isLater || birthYear > 1191) {
    status = 'unborn';
    // Keep intended factionId for non-father-linked future figures; father-linked ones follow father at age 15
    if (currentSection.factionId === null || isWanderingTag) {
      factionId = null;
    }
  } else if (isWanderingTag || currentSection.factionId === null) {
    status = 'wandering';
    factionId = null;
  } else {
    status = 'active';
  }

  // Starting faction rulers' portraits are their hero portraits
  const westAfricaAllowed =
    currentSection.regionTag === 'west_africa'
      ? new Set(
          (PORTRAIT_POOLS.west_africa[gender] ?? []).map(
            (i) => `/assets/portraits/custom/custom_${String(i).padStart(2, '0')}.jpg`
          )
        )
      : null;
  let portraitUrl;
  if (isStartingRuler && currentSection.factionId && RULER_PORTRAIT_URLS[currentSection.factionId]) {
    portraitUrl = RULER_PORTRAIT_URLS[currentSection.factionId];
  } else if (
    PORTRAIT_BY_NAME.has(name) &&
    (!westAfricaAllowed || westAfricaAllowed.has(PORTRAIT_BY_NAME.get(name)))
  ) {
    // v10: keep the face this general already had (see top of file).
    // v11: West African generals still holding Islamic stand-ins move to custom_36..43.
    portraitUrl = PORTRAIT_BY_NAME.get(name);
  } else {
    const pool = PORTRAIT_POOLS[currentSection.regionTag]?.[gender] ?? [1];
    const pIdx = pool[seq % pool.length];
    // v10: all custom portrait files are .jpg (the old .svg branch is stale).
    portraitUrl = `/assets/portraits/custom/custom_${String(pIdx).padStart(2, '0')}.jpg`;
  }

  records.push({
    id,
    name,
    factionId,
    cityId: homeCityId,
    homeCityId,
    regionTag: currentSection.regionTag,
    gender,
    birthYear,
    deathYear,
    fatherName: FATHER_LINKS[name] ?? null,
    role,
    status,
    leadership,
    combat,
    intellect,
    politics,
    loyalty: isStartingRuler ? 100 : loyalty,
    isRuler: isStartingRuler,
    title,
    aptitudes: { cavalry, archery, infantry, siege, naval },
    traits: parseTraits(traitsRaw),
    traitNote,
    portraitUrl,
    treasureIds: [],
  });
}

const EXPECTED_TOTAL = 676; // v10 補充：660 + 16 史詩口傳（皆屬馬里）
if (records.length !== EXPECTED_TOTAL) {
  console.error(`Expected ${EXPECTED_TOTAL} generals, got ${records.length}`);
  process.exit(1);
}

// Zero duplicate names (v10: checked against the 600-name roster before regenerating)
const nameSet = new Set();
for (const r of records) {
  if (nameSet.has(r.name)) {
    console.error(`Duplicate name: ${r.name}`);
    process.exit(1);
  }
  nameSet.add(r.name);
}

// Resolve fatherName -> fatherId
const byName = new Map();
for (const r of records) {
  if (!byName.has(r.name)) byName.set(r.name, r.id);
}
// Fuzzy match fallback for partial names like 約翰三世 -> 約翰三世·瓦塔澤斯
function findFatherId(fatherName) {
  if (!fatherName) return undefined;
  if (byName.has(fatherName)) return byName.get(fatherName);
  for (const [k, v] of byName.entries()) {
    if (k.startsWith(fatherName) || k.includes(fatherName)) return v;
  }
  return undefined;
}

const resolvedFatherCount = [];
const finalRecords = records.map(({ fatherName, ...rest }) => {
  const fatherId = findFatherId(fatherName);
  if (fatherName && !fatherId) {
    console.warn(`WARN: unresolved father "${fatherName}" for "${rest.name}"`);
  }
  if (fatherId) resolvedFatherCount.push(`${rest.name}->${fatherName}`);
  return fatherId ? { ...rest, fatherId } : rest;
});

// Ensure all 13 starting rulers exist and are unique
for (const [fid, rName] of Object.entries(STARTING_RULERS)) {
  const found = finalRecords.find((g) => g.factionId === fid && g.isRuler);
  if (!found) {
    console.error(`Missing starting ruler ${rName} for faction ${fid}`);
    process.exit(1);
  }
}

// Ensure every portraitUrl is non-empty
if (finalRecords.some((g) => !g.portraitUrl)) {
  console.error('Some general is missing portraitUrl');
  process.exit(1);
}

// Check duplicate IDs
const idSet = new Set();
for (const g of finalRecords) {
  if (idSet.has(g.id)) {
    console.error(`Duplicate id: ${g.id}`);
    process.exit(1);
  }
  idSet.add(g.id);
}

const out = `// AUTO-GENERATED by scripts/generate-generals400.mjs from docs/PHASE3_4_SPEC.md
// Total: ${finalRecords.length} historical Eurasian generals (${resolvedFatherCount.length} father-son links)
import type { General, GeneralGender, RegionTag } from '../types/game';
import { assetUrl } from '../utils/assetPath';

export const HISTORICAL_GENERALS_400: General[] = ${JSON.stringify(finalRecords, null, 2)};

export const NAME_POOLS: Record<RegionTag, Record<GeneralGender, string[]>> = {
  mongol: {
    male: ['巴圖爾', '阿爾斯蘭', '呼圖魯', '忙哥撒兒', '察罕', '額爾德尼', '阿勒坦', '庫楚', '忽都合', '阿剌海', '伯克帖木兒', '脫脫'],
    female: ['阿蘭豁阿', '滿都海', '闊闊真', '忽圖倫', '帖木侖', '朵列格捏', '亦乞烈', '答里'],
  },
  chinese: {
    male: ['林岳', '趙雲起', '韓定遠', '蘇明澈', '張文瀾', '周承志', '沈清河', '徐振東', '楊秉彝', '陳懷遠', '黃致遠', '陸景明'],
    female: ['謝清婉', '蘇雪寧', '秦映雪', '林淑儀', '穆青嵐', '葉知秋', '宋明珠', '崔若蘭'],
  },
  japanese: {
    male: ['北條貞時', '源義光', '足利高氏', '武田信長', '畠山重清', '新田朝氏', '楠木正季', '佐佐木高秀', '千葉胤正', '三浦義村'],
    female: ['巴御前', '靜御前', '板額御前', '大姬', '椿姫', '鶴姫', '千世', '茜'],
  },
  korean: {
    male: ['金富軾', '尹瓘', '姜邯贊', '金慶孫', '樸犀', '崔洪宰', '鄭襲明', '李奎報', '趙沖', '金方慶'],
    female: ['善德', '明惠', '貞信', '仁德', '秀英', '惠蓮', '素珍', '彩雲'],
  },
  indian: {
    male: ['普里特維拉傑', '維克拉姆', '阿爾瓊', '蘇萊曼', '卡瑪爾', '巴拉爾', '達烏德', '哈里·辛格', '阿卜杜拉', '羅傑什'],
    female: ['帕德瑪瓦蒂', '米拉拜', '莎坤塔拉', '阿娜卡莉', '魯德拉瑪', '達薇卡', '卡莉', '莎妮亞'],
  },
  islamic: {
    male: ['薩伊德', '哈桑', '卡里姆', '歐瑪爾', '塔里克', '優素福', '伊布拉欣', '法里斯', '拉希德', '納西爾'],
    female: ['萊拉', '法蒂瑪', '雅絲敏', '莎赫拉薩德', '娜迪亞', '阿米娜', '札赫拉', '瑪麗亞姆'],
  },
  west_europe: {
    male: ['羅蘭', '高德弗里', '理查', '埃德蒙', '休伯特', '雷蒙德', '羅伯特', '威廉', '亞歷山大', '貝特朗'],
    female: ['埃莉諾', '布蘭奇', '瑪蒂爾達', '伊莎貝拉', '比阿特麗斯', '阿德萊德', '夏洛特', '克萊爾'],
  },
  east_europe: {
    male: ['弗拉基米爾', '伊戈爾', '奧列格', '羅曼', '斯維亞托斯拉夫', '鮑里斯', '米哈伊爾', '格列布', '安德烈', '尤里'],
    female: ['奧爾加', '安娜', '葉蓮娜', '索菲亞', '瑪麗亞', '葉卡捷琳娜', '塔季揚娜', '娜塔莉亞'],
  },
  southeast_asia: {
    male: ['陳興道', '李常傑', '蘇耶跋摩', '阿奴律陀', '陳光啟', '范五老', '那羅延', '查耶跋摩'],
    female: ['徵側', '徵貳', '趙氏貞', '林娜', '蘇利婭', '陳氏容', '梅香', '藍心'],
  },
  frontier: {
    male: ['札木齊', '闊端', '索南堅贊', '巴圖汗', '亞塞', '科斯特亞', '阿爾達', '達賴'],
    female: ['卓瑪', '央金', '塔瑪拉', '阿依努爾', '娜仁', '尼娜', '米娜', '薩拉'],
  },
  north_europe: {
    male: ['埃里克', '哈康', '奧拉夫', '斯韋恩', '克努特', '比爾格', '瓦爾德馬', '馬格努斯', '亨利', '愛德華'],
    female: ['英格麗德', '西格麗德', '阿斯特麗德', '瑪格麗特', '埃莉諾', '布蘭奇', '伊莎貝拉', '索菲亞'],
  },
  north_africa: {
    male: ['優素福', '哈桑', '穆罕默德', '阿卜杜拉', '易卜拉欣', '奧馬爾', '阿卜杜·阿齊茲', '塔里克', '賽義德', '哈立德'],
    female: ['法蒂瑪', '阿米娜', '札赫拉', '萊拉', '娜迪亞', '雅絲敏', '莎赫拉薩德', '瑪麗亞姆'],
  },
  west_africa: {
    male: ['曼薩', '巴卡里', '馬馬杜', '塞庫', '阿卜杜拉耶', '易卜拉欣', '穆薩', '卡曼詹', '法科利', '迪亞拉'],
    female: ['索戈隆', '娜娜', '阿米娜', '法蒂瑪', '瑪麗亞姆', '阿伊莎', '卡迪亞', '阿瓦'],
  },
};
`;

// GitHub Pages 子路徑部署：portraitUrl 在執行期需加上 base，
// 故生成 assetUrl(...) 呼叫而非純字串（本機 base '/' 時與原字串相同）。
const outWithBase = out.replace(
  /"portraitUrl": "(\/assets\/[^"]*)"/g,
  '"portraitUrl": assetUrl("$1")',
);

fs.writeFileSync(outPath, outWithBase, 'utf8');
console.log(`SUCCESS: Wrote ${finalRecords.length} generals (${resolvedFatherCount.length} father links) to src/data/generals400.ts`);
console.log('Status breakdown:', finalRecords.reduce((acc, g) => { acc[g.status] = (acc[g.status] || 0) + 1; return acc; }, {}));
