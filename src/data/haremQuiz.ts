export interface HaremQuizQuestion {
  id: string;
  question: string;
  correctAnswer: string;
  wrongAnswers: [string, string];
}

export interface BanquetQuizOption {
  text: string;
  isCorrect: boolean;
}

/**
 * 後宮題庫（共 149 題，編號 001～149）。
 * 答對後妃子好感度瞬間全滿（100%）。
 */
export const HAREM_QUIZ_BANK: readonly HaremQuizQuestion[] = [
  { id: '001', question: '蒙古人所居住的帳篷，它的名稱叫什麼？', correctAnswer: '蒙古包', wrongAnswers: ['蒙吉包', '蒙古居'] },
  { id: '002', question: '以下哪位是古代希臘有名的醫學家？', correctAnswer: '希波克拉底', wrongAnswers: ['希波達瑪斯', '蘇格拉底'] },
  { id: '003', question: '在歐亞各地流行過的「黑死病」，這倒底是什麼病呢？', correctAnswer: '鼠疫', wrongAnswers: ['霍亂', '結核'] },
  { id: '004', question: '在英國『亞瑟王故事』裡亞瑟王所擁有的寶劍，它的名稱是？', correctAnswer: '石中劍', wrongAnswers: ['阿瓦隆', '王之財寶'] },
  { id: '005', question: '印度教的三大神是「梵天」、「毗濕努」還有一個是？', correctAnswer: '濕婆', wrongAnswers: ['因陀羅', '象頭神'] },
  { id: '006', question: '寫於漢代的中國歷史書，『史記』的作者是誰？', correctAnswer: '司馬遷', wrongAnswers: ['司馬炎', '司馬光'] },
  { id: '007', question: '伊斯蘭教的「五功」之一是下列何者？', correctAnswer: '證信', wrongAnswers: ['正念', '精進'] },
  { id: '008', question: '日本的小說『源氏物語』中，和光源氏最先結婚的女性是誰？', correctAnswer: '葵上', wrongAnswers: ['紫上', '藤壺'] },
  { id: '009', question: '位於拜占庭帝國的君士坦丁堡，最具拜占庭風格代表性的建築物為何？', correctAnswer: '聖索菲亞大教堂', wrongAnswers: ['聖喬治教堂', '聖彼得大教堂'] },
  { id: '010', question: '日本的鎌倉幕府為了監視朝廷，在京都設置了什麼政府機關？', correctAnswer: '六波羅探題', wrongAnswers: ['太宰府', '問注所'] },
  { id: '011', question: '位於埃及的吉薩，有三大金字塔，其中最大的一座是屬於哪個國王管轄？', correctAnswer: '古夫', wrongAnswers: ['拉姆西斯王', '海夫拉王'] },
  { id: '012', question: '位於爪哇島中部的佛教遺跡，被建造於８～９世紀時期的是下列的哪一個？', correctAnswer: '婆羅浮屠佛塔', wrongAnswers: ['吳哥窟', '大金佛塔'] },
  { id: '013', question: '出現於印度神話，以猿的姿態現身的英雄，也被稱做是孫悟空的是以下何者？', correctAnswer: '哈奴曼', wrongAnswers: ['嘉爾達', '羅波那'] },
  { id: '014', question: '中國歷史上，唯一的女皇帝是誰？', correctAnswer: '武則天', wrongAnswers: ['武責天', '式則天'] },
  { id: '015', question: '為了尋求經典，走訪印度的唐代僧侶，也被稱為三藏法師的人是誰？', correctAnswer: '玄奘', wrongAnswers: ['法顯', '義淨'] },
  { id: '016', question: '日本奈良時代的留學生，受皇帝重用，與詩人李白有往來的是誰？', correctAnswer: '阿倍仲麻呂', wrongAnswers: ['鑑真', '小野妹子'] },
  { id: '017', question: '開始遣隋使的日本天皇是誰？', correctAnswer: '推古天皇', wrongAnswers: ['天智天皇', '聖武天皇'] },
  { id: '018', question: '把造紙術傳到西方的是唐朝和阿巴斯朝之間的什麼戰役？', correctAnswer: '塔拉斯河畔之戰', wrongAnswers: ['尼哈瓦頓之戰', '馬拉頓之戰'] },
  { id: '019', question: '古代埃及等地把它當作紙來使用，這帶有濕性的植物名稱是什麼？', correctAnswer: '紙莎草', wrongAnswers: ['紙莎蘆葦', '油莎草'] },
  { id: '020', question: '在克諾索斯宮殿的迷宮裡，居住著牛頭人身的怪物，牠的名字是？', correctAnswer: '米諾陶洛斯', wrongAnswers: ['卡律布狄斯', '忒修斯'] },
  { id: '021', question: '蘇格蘭的民族服裝裡，男士所穿的裙子，它的發源地是？', correctAnswer: '愛爾蘭', wrongAnswers: ['法羅群島', '英格蘭'] },
  { id: '022', question: '猶太教的教法裡被認為是潔淨，而可以食用的有以下何者？', correctAnswer: '鹿肉', wrongAnswers: ['駱駝肉', '蟹肉'] },
  { id: '023', question: '在後漢末期領導黃巾之亂，為太平道教祖的是？', correctAnswer: '張角', wrongAnswers: ['張魯', '張陵'] },
  { id: '024', question: '阿拉伯神話故事『一千零一夜』的出場人物裡，因航海而獲得財富的是？', correctAnswer: '辛巴達', wrongAnswers: ['阿里巴巴', '阿拉丁'] },
  { id: '025', question: '１世紀時，古羅馬城市龐貝被掩埋，是因為維蘇威山爆發帶來了什麼？', correctAnswer: '火山碎屑', wrongAnswers: ['熔岩流', '火山地震'] },
  { id: '026', question: '在特洛伊戰役中，在希臘軍隊中獻計用木馬欺騙特洛伊軍的將軍是誰？', correctAnswer: '奧德賽', wrongAnswers: ['狄俄墨德斯', '大埃阿斯'] },
  { id: '027', question: '『只要給我一個足夠長的槓桿，我便可以撐起地球』，說了這句話的是哪一位古代希臘數學家？', correctAnswer: '阿基米德', wrongAnswers: ['畢達哥拉斯', '亞里斯多德'] },
  { id: '028', question: '北歐神話裡所出現的最高之神‧歐丁，在他的肩膀上常站著一隻小鳥，牠是什麼鳥？', correctAnswer: '烏鴉', wrongAnswers: ['海鸚', '鴟鴞'] },
  { id: '029', question: '唐朝第６代皇帝玄宗，在其晚年最寵愛的一位女性是誰？', correctAnswer: '楊貴妃', wrongAnswers: ['楊貴媚', '楊貴嬪'] },
  { id: '030', question: '在古代希臘有「都市國家」之稱的是？', correctAnswer: '城邦', wrongAnswers: ['自由市', '共和國'] },
  { id: '031', question: '繁榮於底格里斯河﹑幼發拉底河流域的美索不達米亞文明建立的國家，包含下列哪一個？', correctAnswer: '阿卡德王國', wrongAnswers: ['米底亞王國', '古實王國'] },
  { id: '032', question: '主張人性本善的是孟子，主張人性本惡的是荀子，那麼，主張性無善惡的是誰？', correctAnswer: '告子', wrongAnswers: ['莊子', '曾子'] },
  { id: '033', question: '曾經擔任過亞歷山大的家庭教師，是哪一位古希臘的哲學家呢？', correctAnswer: '亞里斯多德', wrongAnswers: ['柏拉圖', '歐幾里德'] },
  { id: '034', question: '在都爾普瓦泰間的戰役中，把伊斯蘭擊退的國家是？', correctAnswer: '法蘭克王國', wrongAnswers: ['西歌德人王國', '拜占庭帝國'] },
  { id: '035', question: '神聖羅馬帝國皇帝亨利希四世為解除逐出教門之令，向羅馬教皇請求能得到寬恕，此事件為何？', correctAnswer: '卡諾莎的屈辱', wrongAnswers: ['卡維洛的屈辱', '卡姆蘭的屈辱'] },
  { id: '036', question: '在日本首次被製造的貨幣名稱為何？', correctAnswer: '和同開瓕', wrongAnswers: ['寬永通寶', '天正大判'] },
  { id: '037', question: '在９世紀時被建造於北非，世界上最古老的大學為何？', correctAnswer: '卡魯因大學', wrongAnswers: ['埃茲哈爾大學', '桑科雷大學'] },
  { id: '038', question: '「維京人」的語來自？', correctAnswer: '海灣之民', wrongAnswers: ['冰河之民', '山岳之民'] },
  { id: '039', question: '猶太人的領袖，帶領人民離開了沙漠，進入迦南地的是下列何者？', correctAnswer: '約書亞', wrongAnswers: ['摩西', '所羅門'] },
  { id: '040', question: '發明零的概念的地區是？', correctAnswer: '印度', wrongAnswers: ['中國', '波斯'] },
  { id: '041', question: '首次為日本人傳來茶種與飲用法之臨濟宗開山祖師是誰？', correctAnswer: '榮西', wrongAnswers: ['空海', '日蓮'] },
  { id: '042', question: '在布匿戰爭中，對羅馬抗戰的北非國家是？', correctAnswer: '迦太基', wrongAnswers: ['泰爾', '汪達爾'] },
  { id: '043', question: '１世紀時的羅馬皇帝，以暴虐放蕩出名，為迫害基督教徒的暴君，此人物是誰？', correctAnswer: '尼祿', wrongAnswers: ['尼綠', '尼莫'] },
  { id: '044', question: '在德意志地區風靡的英雄敘事詩，《尼伯隆根之歌》裡的主角的名字是？', correctAnswer: '齊格飛', wrongAnswers: ['尼伯隆根', '瓦爾基里'] },
  { id: '045', question: '羅馬帝國的盛世「五賢帝時代」中，首代的皇帝是誰？', correctAnswer: '涅爾瓦', wrongAnswers: ['圖拉真', '提圖斯'] },
  { id: '046', question: '印度神話的女神娑羅室伐底，她手上所拿的樂器是叫什麼？', correctAnswer: '錫塔琴', wrongAnswers: ['琵琶', '魯特琴'] },
  { id: '047', question: '前去救援百濟的大和朝廷水軍，敗給了唐與新羅的組成的聯軍，這場戰役的名稱是？', correctAnswer: '白村江之戰', wrongAnswers: ['蛇水之戰', '富士川之戰'] },
  { id: '048', question: '在３３０年，成為羅馬帝國新首都的是哪一個城市？', correctAnswer: '君士坦丁堡', wrongAnswers: ['君土坦丁堡', '奧古斯堡'] },
  { id: '049', question: '剛出生不久的釋迦牟尼說了一句什麼話？', correctAnswer: '天上天下，唯我獨尊', wrongAnswers: ['有為之法，其性無常', '有本自無，因緣成諸'] },
  { id: '050', question: '在四大天使之中，為上帝傳遞信息的是哪一位？', correctAnswer: '加百利', wrongAnswers: ['米迦勒', '拉斐爾'] },
  { id: '051', question: '在歷史上首次使用鐵製武器的小亞細亞民族是哪一個民族？', correctAnswer: '西臺民族', wrongAnswers: ['迦勒底人', '西克索人'] },
  { id: '052', question: '最早開始被栽種的農作物之一，被耶穌用來形容自己的果樹是？', correctAnswer: '葡萄', wrongAnswers: ['橄欖', '無花果'] },
  { id: '053', question: '馬來語「森林之人」是指住在蘇門答臘島上的哪一種動物？', correctAnswer: '紅毛猩猩', wrongAnswers: ['長臂猿', '黑猩猩'] },
  { id: '054', question: '興盛於貴霜朝時的佛教美術，受到強烈的希臘文化影響的是哪一個？', correctAnswer: '犍陀羅美術', wrongAnswers: ['笈多美術', '秣菟羅美術'] },
  { id: '055', question: '造成亞歷山大大帝的死亡病因是什麼？', correctAnswer: '瘧疾', wrongAnswers: ['霍亂', '腦溢血'] },
  { id: '056', question: '在希臘神話裡的眾神之中，被稱為月亮和狩獵的女神是哪一位？', correctAnswer: '阿緹米斯', wrongAnswers: ['黛安娜', '阿芙蘿黛蒂'] },
  { id: '057', question: '日本平安初期的武將，被桓武天皇任為征夷大將軍，活躍於討伐蝦夷的人物是哪一位？', correctAnswer: '阪上田村麻呂', wrongAnswers: ['菅原道真', '安倍晴明'] },
  { id: '058', question: '「教皇是太陽，皇帝是月亮」這句話裡有名的羅馬教皇是指哪一位？', correctAnswer: '英諾森三世', wrongAnswers: ['格列高里七世', '西爾維斯特二世'] },
  { id: '059', question: '從１２世紀開始，在斯堪的那維亞半島和冰島所寫下的各種英雄故事的總稱是？', correctAnswer: '薩迦', wrongAnswers: ['薩達', '薩伽'] },
  { id: '060', question: '流經德意志地區的科隆市內之河川是哪一條？', correctAnswer: '萊因河', wrongAnswers: ['塞納河', '多瑙河'] },
  { id: '061', question: '迦太基的將軍漢尼拔，從西班牙翻越阿爾卑斯山遠征義大利的羅馬時，用來做攻擊的動物是？', correctAnswer: '象', wrongAnswers: ['驢', '矮馬'] },
  { id: '062', question: '推測與中國歷史上所出現的匈奴是同族，造成日耳曼民族大遷徙的是哪一個民族？', correctAnswer: '北匈奴族', wrongAnswers: ['保加爾族', '汪達爾族'] },
  { id: '063', question: '從很久以前在地中海沿岸就能夠採擷到，和烹調及生活息息相關，這結有黑色果實的植物是？', correctAnswer: '橄欖', wrongAnswers: ['葡萄', '黑棗'] },
  { id: '064', question: '歐洲的民間故事裡有這麼一個傳說，牠的頭部是雞頭其身體是蛇的怪物，其名稱是？', correctAnswer: '寇卡奇斯', wrongAnswers: ['利維坦', '格里芬'] },
  { id: '065', question: '在傳說中的小島上有長生不老的靈藥，秦始皇為了想要得到它也派人去尋找，此地名是？', correctAnswer: '蓬萊山', wrongAnswers: ['須彌山', '南海山'] },
  { id: '066', question: '埃及女王克麗奧佩脫拉和羅馬皇帝尼祿都喜愛的綠寶石，是幾月的誕生石？', correctAnswer: '５月', wrongAnswers: ['４月', '６月'] },
  { id: '067', question: '位於西藏拉薩城的正中央，是藏傳佛教一座最重要的寺院，其名稱是？', correctAnswer: '大昭寺', wrongAnswers: ['布達拉宮', '昌珠寺'] },
  { id: '068', question: '發揚於宋代，為中國的最大陶瓷器生產地，其地名是哪一個？', correctAnswer: '景德鎮', wrongAnswers: ['朱仙鎮', '磁州'] },
  { id: '069', question: '在特洛伊戰役中，被箭射中腳的後跟而喪命的人物是？', correctAnswer: '阿基里斯', wrongAnswers: ['特洛伊羅斯', '克律塞伊斯'] },
  { id: '070', question: '發現勾股弦定理的是古代希臘的哪一位數學家？', correctAnswer: '畢達哥拉斯', wrongAnswers: ['普羅塔哥拉斯', '歐幾里德'] },
  { id: '071', question: '日本平安京是參考唐朝的哪一個首都所建造的？', correctAnswer: '長安', wrongAnswers: ['洛陽', '開封'] },
  { id: '072', question: '於地中海最大的島嶼，是哪一個？', correctAnswer: '西西里島', wrongAnswers: ['科西嘉島', '馬洛卡島'] },
  { id: '073', question: '其國名的語原是「匈人的地方」的，是哪一個歐洲國家？', correctAnswer: '匈牙利', wrongAnswers: ['法國', '波蘭'] },
  { id: '074', question: '以其絨毛作為高級紡織品而聞名，原產於西藏的克什米爾是什麼動物？', correctAnswer: '山羊', wrongAnswers: ['綿羊', '岩羊'] },
  { id: '075', question: '唐朝項羽的寵姬虞美人，為項羽殉情而死，在此土地開出花來所以又稱作虞美人的花是？', correctAnswer: '麗春花', wrongAnswers: ['三色堇', '牡丹'] },
  { id: '076', question: '日本的古墳之中面積最大的一個，是屬於哪一個天皇的呢？', correctAnswer: '仁德天皇', wrongAnswers: ['應神天皇', '用明天皇'] },
  { id: '077', question: '用矛來刺釘在十字架上的耶穌，確定其是否已死的人物，之後被列為聖人的是誰？', correctAnswer: '朗基努斯', wrongAnswers: ['蓋歐吉爾斯', '保羅'] },
  { id: '078', question: '在蒙古語裡代表「盟友」「友人」之意的是哪句話？', correctAnswer: '安達', wrongAnswers: ['安得', '曼達'] },
  { id: '079', question: '漢武帝即使是遠征也想要得到的馬，是西方的什麼馬？', correctAnswer: '汗血馬', wrongAnswers: ['淚血馬', '汗皿馬'] },
  { id: '080', question: '能夠採集到珍珠的是下列哪一種貝類？', correctAnswer: '黑蝶貝', wrongAnswers: ['日月貝', '文蛤'] },
  { id: '081', question: '在中國的三國時代的英雄中，根據史實，下列三人的身高是誰最矮？', correctAnswer: '曹操', wrongAnswers: ['劉備', '諸葛亮'] },
  { id: '082', question: '只用一根槳來划動，船身塗成漆黑的平底船，常被使用在威尼斯運河的是？', correctAnswer: '貢多拉船', wrongAnswers: ['長船', '槳帆船'] },
  { id: '083', question: '在中國的三國時代，贈送金印給日本邪馬台國的卑彌呼的是哪一個國家？', correctAnswer: '魏', wrongAnswers: ['吳', '蜀'] },
  { id: '084', question: '查理大帝時代的法蘭克王國的首都是？', correctAnswer: '亞琛', wrongAnswers: ['巴黎', '雷根斯'] },
  { id: '085', question: '在薩拉米斯的海戰中，敗給希臘軍的波斯皇帝是誰？', correctAnswer: '澤克西斯一世', wrongAnswers: ['亞達薛西一世', '大流士一世'] },
  { id: '086', question: '在克勒芒宗教會議裡提倡十字軍遠征的羅馬教皇是？？', correctAnswer: '烏爾班二世', wrongAnswers: ['格列高里七世', '利奧三世'] },
  { id: '087', question: '在１２世紀金國佔領開封，滅了北宋的事件是？', correctAnswer: '靖康之變', wrongAnswers: ['陳橋之變', '永嘉之變'] },
  { id: '088', question: '在６４２年伊斯蘭教勢力滅亡了薩珊朝的波斯，這場戰役是？', correctAnswer: '納哈萬德之戰', wrongAnswers: ['伊索斯之戰', '札卜河之戰'] },
  { id: '089', question: '古代美索不達米亞之神，為大地之神受民眾所崇拜的女神是？', correctAnswer: '伊絲塔', wrongAnswers: ['阿達德', '拉瑪什圖'] },
  { id: '090', question: '西夏建國初年的著名學者，發明了西夏文字，並設立學校﹑翻譯漢文作品，此人之名是？', correctAnswer: '野利仁榮', wrongAnswers: ['張浦', '楊守素'] },
  { id: '091', question: '在埃及神話中出現，有胡狼頭的死者之神是？', correctAnswer: '阿奴比斯', wrongAnswers: ['歐西里斯', '奈芙蒂斯'] },
  { id: '092', question: '被中國稱為「安息」的古代伊朗的遊牧民族國家是哪一個？', correctAnswer: '帕提亞', wrongAnswers: ['巴克特里亞', '費爾干納'] },
  { id: '093', question: '讚揚北宋的開國皇帝趙匡胤的善政的是哪一句話？', correctAnswer: '建隆之治', wrongAnswers: ['永徽之治', '開皇之治'] },
  { id: '094', question: '「上坡與下坡是同一條路」，以這句話而有名的古代希臘哲學家是？', correctAnswer: '赫拉克利特', wrongAnswers: ['莎孚', '德謨克利特'] },
  { id: '095', question: '北宋第８代皇帝，是首屈一指的知識份子，在受到金軍的入侵時成為俘虜的是誰？', correctAnswer: '徽宗', wrongAnswers: ['神宗', '欽宗'] },
  { id: '096', question: '根據善惡二神論，由瑣羅亞斯德所創，別名又稱做「拜火教」的是波斯的哪一個宗教？', correctAnswer: '祅教', wrongAnswers: ['密特拉教', '婆羅門教'] },
  { id: '097', question: '在世界首次使用鑄造貨幣的小亞細亞南西部的國家是？', correctAnswer: '呂底亞', wrongAnswers: ['米底亞', '亞述'] },
  { id: '098', question: '在８世紀到１０世紀之間，繁榮於中國東北地區，和日本也有過交易的國家是？', correctAnswer: '渤海', wrongAnswers: ['高句麗', '扶餘'] },
  { id: '099', question: '阿巴斯朝的第５代哈里發，築起王朝的全盛期之人物是誰？', correctAnswer: '哈倫‧拉希德', wrongAnswers: ['阿布杜拉‧馬利克', '曼蘇爾'] },
  { id: '100', question: '中國隋代曾派兵出海掠奪「琉求」，文獻中對於當地人有何描述？', correctAnswer: '擅長雕刻', wrongAnswers: ['多養牛', '從母姓'] },
  { id: '101', question: '波斯帝國的皇帝大流士一世，在波斯地區的西南部建設了一座城市，此城的名字是？', correctAnswer: '波斯波利斯', wrongAnswers: ['哈瑪丹', '亞歷山卓'] },
  { id: '102', question: '１０世紀末的挪威航海家，遠航至西方的大陸「文蘭」的是哪一位？', correctAnswer: '萊弗‧艾瑞克森', wrongAnswers: ['艾瑞克', '弗洛基'] },
  { id: '103', question: '在中國魏文帝（曹丕）的時代開始的官吏任用法為下列何者？', correctAnswer: '九品中正', wrongAnswers: ['鄉舉里選', '科舉'] },
  { id: '104', question: '匈奴的君主，擊敗漢朝的劉邦創建了匈奴的全盛期的是誰？', correctAnswer: '冒頓單于', wrongAnswers: ['伊利可汗', '郁久閭大檀'] },
  { id: '105', question: '高句麗第１９代國王，以讚揚其事蹟為有名的碑文，是描寫誰呢？', correctAnswer: '廣開土王', wrongAnswers: ['長壽王', '大祚榮'] },
  { id: '106', question: '活躍於９世紀時代的伊斯蘭數學家，也被稱為代數學之祖的是誰？', correctAnswer: '花拉子米', wrongAnswers: ['伊本西納', '奧瑪‧開儼'] },
  { id: '107', question: '建議漢武帝以儒教為國教的是哪一位學者？', correctAnswer: '董仲舒', wrongAnswers: ['朱熹', '司馬遷'] },
  { id: '108', question: '秦始皇在首都的咸陽建築了大宮殿，此宮殿的名稱是？', correctAnswer: '阿房宮', wrongAnswers: ['未央宮', '大明宮'] },
  { id: '109', question: '在１１１９年由法國騎士帕英 等人，所創設的修道騎士團叫什麼名稱？', correctAnswer: '聖堂騎士團', wrongAnswers: ['醫院騎士團', '聖墓騎士團'] },
  { id: '110', question: '下列哪個是基督教早期的五大宗主教區之所在地都市？', correctAnswer: '安提約基亞', wrongAnswers: ['尼科米底亞城', '以弗所'] },
  { id: '111', question: '英國的安茹朝以金雀花的小樹枝來做其徽章，所以別名又稱為什麼？', correctAnswer: '金雀花王朝', wrongAnswers: ['都鐸王朝', '蘭卡斯特王朝'] },
  { id: '112', question: '「以眼還眼，以牙還牙」以這個復仇法而有名的法典是？', correctAnswer: '漢摩拉比法典', wrongAnswers: ['查士丁尼法典', '摩奴法典'] },
  { id: '113', question: '「埃及是尼羅河的贈禮」，這句話是哪一位歷史家所說的？', correctAnswer: '希羅多德', wrongAnswers: ['修昔底德', '荷馬'] },
  { id: '114', question: '古代羅馬人稱呼中國為什麼名稱？', correctAnswer: '賽里斯', wrongAnswers: ['大秦國', '吐火羅'] },
  { id: '115', question: '下列哪一位是不包括在羅馬帝國的「五賢帝」之內？', correctAnswer: '卡拉卡拉', wrongAnswers: ['哈德良', '安托尼烏斯．披烏斯'] },
  { id: '116', question: '活躍在２世紀時期的古代羅馬的代表醫學家是？', correctAnswer: '蓋倫', wrongAnswers: ['西塞羅', '老普林尼'] },
  { id: '117', question: '在藏傳佛教經歷朗達瑪滅佛後，又依照舊有的經典與傳統重建的教派是哪一個？', correctAnswer: '寧瑪派', wrongAnswers: ['噶舉派', '覺囊派'] },
  { id: '118', question: '法國的聖米歇爾修道院所供奉之基督教的天使是？', correctAnswer: '米迦勒', wrongAnswers: ['拉法葉爾', '撒拉弗'] },
  { id: '119', question: '釋迦牟尼的圓寂之地是北印度的哪一個村莊？', correctAnswer: '拘尸納揭羅', wrongAnswers: ['藍毗尼', '菩提伽耶'] },
  { id: '120', question: '位於東非地區，建國於紀元前２世紀，４世紀時以基督教為國教的國家是哪一個？', correctAnswer: '阿克蘇姆王國', wrongAnswers: ['迦納王國', '穆拉比特王國'] },
  { id: '121', question: '根據佛教的教義，彌勒菩薩現身於人世間，是釋迦牟尼圓寂幾年後的事情？', correctAnswer: '５６億７０００萬年後', wrongAnswers: ['２億２４００萬年後', '６８００萬年後'] },
  { id: '122', question: '德意志王‧鄂圖一世擊敗馬札兒人的戰役是下列哪一個？', correctAnswer: '萊希菲爾德之戰', wrongAnswers: ['梅爾澤堡戰役', '紐倫堡之戰'] },
  { id: '123', question: '伊斯蘭的煉金術大師們，想出了什麼圖形來代表鹽的元素記號呢 ？', correctAnswer: '鑰匙', wrongAnswers: ['駱駝', '月亮'] },
  { id: '124', question: '拜占庭帝國馬其頓尼亞王朝時期第一代皇帝是哪一位？', correctAnswer: '巴西流一世', wrongAnswers: ['查士丁尼一世', '尼基弗魯斯一世'] },
  { id: '125', question: '下列哪一位不包括在「竹林七賢」之內？', correctAnswer: '陶潛', wrongAnswers: ['阮籍', '向秀'] },
  { id: '126', question: '意味著「黑人奴隸之城」，位於非洲東岸的港灣都市之名稱是？', correctAnswer: '尚吉巴', wrongAnswers: ['馬林迪', '摩加迪休'] },
  { id: '127', question: '在紀元前１世紀，和凱撒率領的羅馬軍勇戰的高盧最後的領袖是誰？', correctAnswer: '維欽托利克', wrongAnswers: ['克拉蘇', '維里阿修斯'] },
  { id: '128', question: '古代希臘的哲學家，主張萬物之源是「無限者」的人是下列哪一位？', correctAnswer: '阿那克西曼德', wrongAnswers: ['阿那克薩哥拉斯', '阿那克邁翁'] },
  { id: '129', question: '古代希臘的三大悲劇作家之一，也是「阿伽門農」的作者 的是哪一位？', correctAnswer: '埃斯庫羅斯', wrongAnswers: ['索福克勒斯', '歐里庇得斯'] },
  { id: '130', question: '以被用來關押政治犯而有名的倫敦塔，建設這座塔的是哪一位英格蘭國王？', correctAnswer: '威廉一世', wrongAnswers: ['斯文', '亨利二世'] },
  { id: '131', question: '在六朝時代被做成的詩文集『文選』的編譯者是誰？', correctAnswer: '昭明太子', wrongAnswers: ['臨川王', '宣孝太子'] },
  { id: '132', question: '在伊斯蘭美術中經常可見到蔓草纏繞的花樣，這種花紋的名稱是？', correctAnswer: '阿拉貝斯克', wrongAnswers: ['阿拉卡特', '阿拉布拉薩'] },
  { id: '133', question: '下列哪一個是印度女性的傳統民族服裝？', correctAnswer: '紗麗', wrongAnswers: ['兜迪', '紗籠'] },
  { id: '134', question: '下列的中國古代思想家中，哪一位不是儒學家？', correctAnswer: '列子', wrongAnswers: ['有子', '言子'] },
  { id: '135', question: '伊斯蘭教在日出到日落之間必須守齋戒的月份稱為什麼？', correctAnswer: '齋月', wrongAnswers: ['聖月', '休息月'] },
  { id: '136', question: '在印度教裡最神聖，最受尊敬的動物是？', correctAnswer: '牛', wrongAnswers: ['鹿', '象'] },
  { id: '137', question: '南宋政府發行的第一種紙幣是？', correctAnswer: '關子', wrongAnswers: ['會子', '錢引'] },
  { id: '138', question: '以惡妻出名的蘇格拉底之妻的名字是？', correctAnswer: '桑提婆', wrongAnswers: ['伯里克瓊', '皮西亞絲'] },
  { id: '139', question: '在日本的「平家物語」的故事中最先出場的「祇園精舍」，此地是指哪裡？', correctAnswer: '印度', wrongAnswers: ['中國', '波斯'] },
  { id: '140', question: '以「飄飄何所似，天地一沙鷗」結束的「旅夜書懷」，此詩的作者是誰？', correctAnswer: '杜甫', wrongAnswers: ['李白', '白居易'] },
  { id: '141', question: '梵語「雪住的地方」指的是哪一個山脈？', correctAnswer: '喜馬拉雅山脈', wrongAnswers: ['興都庫什山脈', '念青唐古拉山脈'] },
  { id: '142', question: '在６０４年，由聖德太子所制定，為日本最早的憲章是？', correctAnswer: '十七條的憲法', wrongAnswers: ['十八條的憲法', '十九條的憲法'] },
  { id: '143', question: '日本奧州藤原氏的據點是在平原的哪一個廟？', correctAnswer: '中尊寺', wrongAnswers: ['善光寺', '建長寺'] },
  { id: '144', question: '日本的源義經在其孩童時期，曾經在京都的哪一個寺廟修行過？', correctAnswer: '鞍馬寺', wrongAnswers: ['清水寺', '南禪寺'] },
  { id: '145', question: '曾經被稱做「盧特西亞」的歐洲城市是哪一個？', correctAnswer: '巴黎', wrongAnswers: ['倫敦', '馬賽'] },
  { id: '146', question: '在古代埃及被認為是神聖的動物，且是大眾信仰之對象的是？', correctAnswer: '貓', wrongAnswers: ['牛', '鱷魚'] },
  { id: '147', question: '會吐絲做繭的蠶，牠以吃什麼植物的樹葉為生？', correctAnswer: '桑樹', wrongAnswers: ['梧桐', '竹'] },
  { id: '148', question: '駱駝的駝峰的裡面是什麼東西？', correctAnswer: '油', wrongAnswers: ['水', '空氣'] },
  { id: '149', question: '下列哪一位是提倡「天動說」的人物？', correctAnswer: '托勒密', wrongAnswers: ['柏拉圖', '塞琉古'] },
];

/**
 * 從後宮題庫隨機抽取一題，盡量避開本場宴會已出過的題目。
 */
export function pickBanquetQuizQuestion(
  rng: () => number,
  usedIds?: ReadonlySet<string>
): HaremQuizQuestion {
  const candidates = usedIds
    ? HAREM_QUIZ_BANK.filter((q) => !usedIds.has(q.id))
    : HAREM_QUIZ_BANK;
  const pool = candidates.length > 0 ? candidates : HAREM_QUIZ_BANK;
  const idx = Math.floor(rng() * pool.length);
  return pool[Math.max(0, Math.min(pool.length - 1, idx))];
}

/**
 * 將正解與兩個錯誤選項以決定性 Fisher–Yates 洗牌回傳。
 */
export function buildQuizOptions(
  question: HaremQuizQuestion,
  rng: () => number
): BanquetQuizOption[] {
  const options: BanquetQuizOption[] = [
    { text: question.correctAnswer, isCorrect: true },
    { text: question.wrongAnswers[0], isCorrect: false },
    { text: question.wrongAnswers[1], isCorrect: false },
  ];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options;
}
