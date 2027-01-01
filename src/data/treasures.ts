import type { Treasure } from '../types/game';

export interface TraitDef {
  name: string;
  category: '軍事作戰' | '內政建設' | '策略外交' | '王室傳承';
  description: string;
}

export const TRAITS: Record<string, TraitDef> = {
  天命可汗: { name: '天命可汗', category: '軍事作戰', description: '主將所在戰場 3 格內友軍攻防 +10%，敗逃機率大幅降低' },
  奔襲: { name: '奔襲', category: '軍事作戰', description: '草原／丘陵移動消耗降低，部隊最大 AP +2，無視非苔原冬季減速' },
  神射: { name: '神射', category: '軍事作戰', description: '弓騎／連弩／弩手遠程攻擊必中、暴擊率 +20%' },
  突擊: { name: '突擊', category: '軍事作戰', description: '騎兵衝鋒傷害 +20%，並額外削弱敵方士氣 -8' },
  鐵壁: { name: '鐵壁', category: '軍事作戰', description: '守城與駐紮防禦傷害減免 +20%，抵抗圍城消耗 -25%' },
  攻城: { name: '攻城', category: '軍事作戰', description: '對城防與要塞設施傷害 +30%，圍城降士氣效率提升' },
  火器: { name: '火器', category: '軍事作戰', description: '火藥／霹靂砲部隊射程 +1、額外產生範圍濺射傷害' },
  水戰: { name: '水戰', category: '軍事作戰', description: '河川渡河與海洋艦隊攻防 +25%～30%，航速提升' },
  沙行: { name: '沙行', category: '軍事作戰', description: '荒漠地形移動消耗 -0.5，免受沙漠熱損耗' },
  寒戰: { name: '寒戰', category: '軍事作戰', description: '冬季作戰與北方苔原免除士氣與移動懲罰' },
  象兵踐踏: { name: '象兵踐踏', category: '軍事作戰', description: '印度重裝戰象攻防 +20%，踐踏騎兵與城門造成範圍混亂' },
  武士道: { name: '武士道', category: '軍事作戰', description: '鎌倉武士／精銳步兵攻防 +15%，兵力低時不潰散且單挑勝率提升' },
  無雙: { name: '無雙', category: '軍事作戰', description: '單挑時武勇 +10、攻擊力 +25%' },
  背水: { name: '背水', category: '軍事作戰', description: '兵力低於 40% 時武勇 +10、攻擊力 +25%，絕境反擊' },
  忠魂: { name: '忠魂', category: '軍事作戰', description: '永不因低士氣叛變或潰逃' },
  死守: { name: '死守', category: '軍事作戰', description: '守城戰中低士氣亦不潰散，守城防禦 +15%' },
  名相: { name: '名相', category: '內政建設', description: '督建都市設施與修繕工期縮短（視同政治 95+）' },
  善賈: { name: '善賈', category: '內政建設', description: '所在都市商路與派遣商隊利潤 +20%～25%' },
  築城: { name: '築城', category: '內政建設', description: '石造要塞與城防強化費用 -30%，城牆自動修復' },
  開拓: { name: '開拓', category: '內政建設', description: '工作隊建設速度提升、築造新都市與村落費用 -15%' },
  學者: { name: '學者', category: '內政建設', description: '興學研鑽工期縮短並提升勢力文化點（CP）產出、尋訪賢士加成' },
  工匠: { name: '工匠', category: '內政建設', description: '造弓弩、造攻城器械與造戰艦效率提升（能力值 +20～25、縮短工期）' },
  奇謀: { name: '奇謀', category: '策略外交', description: '所有謀略指令（燒糧／火計／奇襲）成功率 +25%' },
  策士: { name: '策士', category: '策略外交', description: '識破敵方流言／離間／暗殺成功率 +30%' },
  外交: { name: '外交', category: '策略外交', description: '親善、同盟、停戰與勸降成功率 +20%' },
  博聞: { name: '博聞', category: '策略外交', description: '興學研鑽工期縮短並提升勢力文化點（CP）產出、尋訪賢士加成' },
  帝王: { name: '帝王', category: '王室傳承', description: '統治異文化都市免除民忠懲罰，後宮誕下高資質子嗣機率提升' },
  斡耳朵: { name: '斡耳朵', category: '王室傳承', description: '王室親族軍團最大兵力 +15%，忠誠不易受離間動搖' },
};

export const TRAIT_LIST = Object.values(TRAITS);

export const TREASURE_SEEDS: Treasure[] = [
  { id: 'TR-01', name: '成吉思汗蘇魯錠矛', category: '神兵', grade: 'S', statBonus: { leadership: 8, combat: 6 }, effectSummary: '全軍騎兵衝鋒 +10%', loyaltyBonus: 22, ownerGeneralId: 'genghis', cityId: 'karakorum' },
  { id: 'TR-02', name: '大馬士革月牙彎刀', category: '神兵', grade: 'S', statBonus: { combat: 10 }, effectSummary: '單挑暴擊率 +20%', loyaltyBonus: 20, ownerGeneralId: 'jalal', cityId: 'samarkand' },
  { id: 'TR-03', name: '杜蘭朵聖劍', category: '神兵', grade: 'A', statBonus: { combat: 8, leadership: 3 }, effectSummary: '重裝騎士攻防 +8%', loyaltyBonus: 18, ownerGeneralId: 'philip2', cityId: 'paris' },
  { id: 'TR-04', name: '天子龍泉寶劍', category: '神兵', grade: 'A', statBonus: { leadership: 5, politics: 5 }, effectSummary: '城防與士氣回復強化', loyaltyBonus: 18, ownerGeneralId: 'zhaokuo', cityId: 'linan' },
  { id: 'TR-05', name: '村正太刀（妖刀）', category: '神兵', grade: 'S', statBonus: { combat: 11 }, effectSummary: '攻擊爆發 +15%，忠誠每季 -1', loyaltyBonus: 16, ownerGeneralId: null, cityId: 'kamakura' },
  { id: 'TR-06', name: '金狼弓', category: '神兵', grade: 'A', statBonus: { combat: 7 }, effectSummary: '弓射 +15%，遠程射擊必中', loyaltyBonus: 16, ownerGeneralId: 'jebe', cityId: 'kerulen' },
  { id: 'TR-07', name: '汗血寶馬', category: '名馬', grade: 'S', statBonus: { leadership: 5, combat: 4 }, effectSummary: '所率軍團 AP +2', loyaltyBonus: 20, ownerGeneralId: 'muhammad', cityId: 'samarkand' },
  { id: 'TR-08', name: '斡難白驄', category: '名馬', grade: 'A', statBonus: { leadership: 4 }, effectSummary: '撤退 100% 成功免損', loyaltyBonus: 16, ownerGeneralId: null, cityId: 'karakorum' },
  { id: 'TR-09', name: '阿拉伯純血駒', category: '名馬', grade: 'A', statBonus: { leadership: 3 }, effectSummary: '沙漠行軍與戰場移動消耗降為 1', loyaltyBonus: 16, ownerGeneralId: null, cityId: 'cairo' },
  { id: 'TR-10', name: '弗里斯蘭重戰馬', category: '名馬', grade: 'B', statBonus: { combat: 5 }, effectSummary: '重騎衝擊 +10%', loyaltyBonus: 14, ownerGeneralId: null, cityId: 'paris' },
  { id: 'TR-11', name: '孫子兵法', category: '兵書', grade: 'S', statBonus: { leadership: 7, intellect: 10 }, effectSummary: '奇襲／埋伏成功率 +25%', loyaltyBonus: 22, ownerGeneralId: 'xinqiji', cityId: 'linan' },
  { id: 'TR-12', name: '撒馬爾罕天文星盤', category: '典籍', grade: 'S', statBonus: { intellect: 9, politics: 6 }, effectSummary: '智謀 +9、政治 +6，大幅提升興學研鑽與內政效率', loyaltyBonus: 20, ownerGeneralId: 'khujandi', cityId: 'baghdad' },
  { id: 'TR-13', name: '馬可波羅遊記', category: '典籍', grade: 'A', statBonus: { intellect: 5, politics: 8 }, effectSummary: '跨文化商隊利潤 +15%', loyaltyBonus: 18, ownerGeneralId: null, cityId: 'venice' },
  { id: 'TR-14', name: '大札撒法典', category: '典籍', grade: 'S', statBonus: { leadership: 6, politics: 7 }, effectSummary: '治安與防叛變強化', loyaltyBonus: 20, ownerGeneralId: null, cityId: 'karakorum' },
  { id: 'TR-15', name: '威尼斯航海羅盤', category: '典籍', grade: 'A', statBonus: { intellect: 6 }, effectSummary: '水軍／戰船 AP +2', loyaltyBonus: 16, ownerGeneralId: 'dandolo', cityId: 'venice' },
  { id: 'TR-16', name: '全真養生秘卷', category: '典籍', grade: 'B', statBonus: { intellect: 4 }, effectSummary: '持有者壽命 +5 年', loyaltyBonus: 15, lifespanBonus: 5, ownerGeneralId: null, cityId: 'zhongdu' },
  { id: 'TR-17', name: '傳國玉璽（仿製）', category: '玉璽', grade: 'S', statBonus: { politics: 10, leadership: 4 }, effectSummary: '外交勸降成功率 +15%', loyaltyBonus: 25, ownerGeneralId: 'wanyanjing', cityId: 'zhongdu' },
  { id: 'TR-18', name: '黃金權杖', category: '玉璽', grade: 'A', statBonus: { politics: 8 }, effectSummary: '都市稅收 +10%', loyaltyBonus: 20, ownerGeneralId: null, cityId: 'rome' },
  { id: 'TR-19', name: '西夏雙龍虎符', category: '玉璽', grade: 'A', statBonus: { leadership: 7 }, effectSummary: '遠征軍糧耗 -15%', loyaltyBonus: 18, ownerGeneralId: 'lianquan', cityId: 'xingqing' },
  { id: 'TR-20', name: '景德鎮青花梅瓶', category: '珍寶', grade: 'A', statBonus: { politics: 6 }, effectSummary: '賞賜忠誠 +22、政治 +6', loyaltyBonus: 22, ownerGeneralId: null, cityId: 'linan' },
  { id: 'TR-21', name: '波斯青金王冠', category: '珍寶', grade: 'A', statBonus: { politics: 7 }, effectSummary: '民忠每季自然 +2', loyaltyBonus: 20, ownerGeneralId: null, cityId: 'samarkand' },
  { id: 'TR-22', name: '穆拉諾琉璃燈', category: '珍寶', grade: 'B', statBonus: { politics: 5 }, effectSummary: '外交親善 +10%', loyaltyBonus: 15, ownerGeneralId: null, cityId: 'venice' },
  { id: 'TR-23', name: '紫袍皇冠聖徽', category: '聖物', grade: 'S', statBonus: { leadership: 6, politics: 8 }, effectSummary: '地中海城防 +15%', loyaltyBonus: 24, ownerGeneralId: 'baldwin', cityId: 'constantinople' },
  { id: 'TR-24', name: '和田白玉佛雕', category: '聖物', grade: 'A', statBonus: { intellect: 6, politics: 5 }, effectSummary: '所在城瘟疫與民變免疫', loyaltyBonus: 18, ownerGeneralId: null, cityId: 'dunhuang' },
  { id: 'TR-25', name: '千年高麗人蔘', category: '珍寶', grade: 'S', statBonus: { politics: 4 }, effectSummary: '後宮生子率 +30% 並延壽 4 年', loyaltyBonus: 24, lifespanBonus: 4, ownerGeneralId: null, cityId: 'kaesong' },
  { id: 'TR-26', name: '光之山鑽石 (Koh-i-Noor)', category: '珍寶', grade: 'S', statBonus: { politics: 9 }, effectSummary: '所在都市商業收入 +20%', loyaltyBonus: 26, ownerGeneralId: null, cityId: 'delhi' },
  { id: 'TR-27', name: '薩拉丁聖刃', category: '神兵', grade: 'S', statBonus: { leadership: 7, combat: 9 }, effectSummary: '對抗十字軍／歐洲騎士傷害 +15%', loyaltyBonus: 24, ownerGeneralId: null, cityId: 'cairo' },
  { id: 'TR-28', name: '童子切安綱名刀', category: '神兵', grade: 'S', statBonus: { combat: 10, leadership: 4 }, effectSummary: '鎌倉武士／步兵暴擊率 +20%', loyaltyBonus: 22, ownerGeneralId: null, cityId: 'kamakura' },
];

// Phase 3C-3（EV-16 A 事件獎勵追加）：原 28 件不動；「騎士聖徽」不在
// 本表內，事件觸發時以 TR-29 新建一筆寶物紀錄（見 historicalEvents.ts
// EV-16 A 的 newTreasure），SPEC §3.2 寶物表備註亦同此說明。
