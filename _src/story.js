/* ============================================================
   story.js — Genshin-style quest narrative layer (data only)
   Keyed by main node id. The game reads this for:
     - quest panel chapter header / objective text
     - NPC dialogue intro line (before the chemistry questions)
     - completion epilogue toast
   Chemistry answers, rewards, gacha/pity/daily, locks are UNTOUCHED.
   ============================================================ */
(function (global) {
  'use strict';
  /* THE BOND AWAKENS: a linear ten-chapter arc with a real antagonist.
     The Unraveller was the Herald's first pupil. He failed the crystal question
     and decided that unseen bonds were invented by teachers. His mistaken ideas
     are the same misconceptions the player corrects in the chemistry answers.
     Each chapter names the next destination: a card should move the player,
     not merely describe scenery. */
  const CHAPTERS = [
    { id: 'prologue', title: 'THE BOND AWAKENS', zhTitle: '鍵之甦醒', sub: 'Chapter I · Windvale', zhSub: '第一章 · 風谷',
      zhLine: '粒子先驅沉默了。廣場上，維繫整個領域嘅鍵結時鐘慢了一拍，一線光溜走了。',
      zhNext: '出南門找離子智者。跟住綠色光柱；任務面板上的白色箭嘴指住佢。',
      line: 'The Particle Herald is silent. Above the plaza, the bond-clock that keeps the realm together misses a beat, and a thread of light slips free.',
      next: 'Meet the Ion Sage south of the gate. Follow the green beam; the white arrow on the quest panel points to him.' },
    { id: 'salt', title: 'THE SALT OF THE EARTH', zhTitle: '大地之鹽', sub: 'Chapter II · The White Flats', zhSub: '第二章 · 白原',
      zhLine: '鐘因為你而停。白原上，一位智者捧住同一顆鹽晶的兩半，像在等鐘選中的人。',
      zhNext: '把離子碎片帶去西南面 Saltwatch Post 的鹽之寶箱。它守住舊的點叉圖。',
      line: 'The bell stopped for you. At the flats a sage holds two halves of one salt crystal, as if waiting for someone the bell would choose.',
      next: 'Take the ionic fragment to the Salt Chest at Saltwatch Post, south-west across the flats. It guards the old diagram.' },
    { id: 'gas', title: 'A BREATH SHARED', zhTitle: '共呼吸', sub: 'Chapter III · The Grotto', zhSub: '第三章 · 石洞',
      zhLine: '打開的寶箱內，有人刻住：「1 : 1 是比例，不是分子。」拆解者來過。',
      zhNext: '向東入共價森林。石洞附近的氣體精靈失去咗佢的攣生原子。',
      line: 'Inside the opened chest, someone has scratched: “1 : 1 is a ratio, not a molecule.” The Unraveller has been here.',
      next: 'Enter the Covalent Forest to the east. A Gas Spirit near the grotto has lost its twin atom.' },
    { id: 'forge', title: 'THE FORGE THAT FORGOT', zhTitle: '遺忘的鍛爐', sub: 'Chapter IV · Ironwood', zhSub: '第四章 · 鐵木林',
      zhLine: '精靈記起了自己被共用的電子對。山那邊一把更冷的聲音答回去：「咁金屬又靠咩拉住？你睇唔見嘅嘢。」',
      zhNext: '向西北越過鍛造隘口到鐵木林。找鍛造守衛，喚醒離域電子海。',
      line: 'The spirit remembers its shared pair. A colder voice answers from the mountains: “And what holds a metal? Nothing you can see.”',
      next: 'Cross north-west over Forge Pass to Ironwood. Find the Forge Keeper and wake the delocalised electron sea.' },
    { id: 'water', title: 'TEARS OF THE NYMPH', zhTitle: '水仙之淚', sub: 'Chapter V · The Weeping Spring', zhSub: '第五章 · 哭泉',
      zhLine: '鍛爐再響，但拆解者說金屬只是一團自由的電子雲，不是鍵。泉水以鹽淚回應。',
      zhNext: '回到東面的哭泉。水之精靈要你數清楚，把她的孩子縛在一起的鍵對有幾多。',
      line: 'The forge rings again, but the Unraveller calls metal a free cloud, not a bond. The spring answers with salt tears.',
      next: 'Return east to the Weeping Spring. The Water Nymph needs you to count the pairs holding her children together.' },
    { id: 'acid', title: 'THE BITTER CHEST', zhTitle: '苦澀之箱', sub: 'Chapter VI · The Acid Marshes', zhSub: '第六章 · 酸沼',
      zhLine: '水隨形而變。再往東南，一個寶箱吐出酸霧：有人刻意留低半個共價分子。',
      zhNext: '向東南入酸沼。完成 HCl 點叉圖：一對共用電子，氯上三對孤對電子。',
      line: 'The water bends into shape. Farther south-east, a chest exhales sour mist: someone deliberately left half a molecule behind.',
      next: 'Go south-east into the Acid Marshes. Complete the HCl dot-and-cross: one shared pair, and the three lone pairs chlorine keeps.' },
    { id: 'air', title: "THE WANDERER'S RETURN", zhTitle: '遊人歸來', sub: 'Chapter VII · The High Road', zhSub: '第七章 · 高地大道',
      zhLine: '封住的寶箱上又有一句：「教你的是答案，不是理由。」箱後，一個旅人綁不住天空。',
      zhNext: '沿高地大道向東行。回答飄泊旅人，恢復兩粒原子之間的雙鍵。',
      line: 'The sealed chest bears another sentence: “You were taught answers, not reasons.” Beyond it, a traveller cannot bind to the sky.',
      next: 'Walk east along the High Road. Answer the Air Wanderer and restore the double bond between two atoms.' },
    { id: 'methane', title: 'FOUR HANDS, ONE HEART', zhTitle: '四手一心', sub: 'Chapter VIII · The Mire', zhSub: '第八章 · 泥沼',
      zhLine: '旅人終於留下腳印。北面泥沼中，四張暗臉圍住一個空的心。',
      zhNext: '北行到泥沼寶箱。把四對共用電子全部放入 CH₄；留心聽箱內的聲音。',
      line: 'The wanderer finally leaves footprints. In the northern mire, four dark faces wait around an empty heart.',
      next: 'Go north to the Mire chest. Place all four shared pairs in CH₄; listen carefully to the voice inside.' },
    { id: 'unraveller', title: 'THE UNRAVELLER', zhTitle: '解構者', sub: 'Chapter IX · Beneath the Mire', zhSub: '第九章 · 泥沼之下',
      zhLine: '「原子不需要借來的故事。」寶箱用人聲講話：先驅者的第一個學生，一直解開你修好的每一條鍵。',
      zhNext: '向東北到水晶洞窟的深壇。水晶學者守住最後一塊碎片 — 他正在那裡等你。',
      line: '“Atoms need no borrowed stories.” The chest speaks in a human voice: the Herald’s first pupil has been unfastening every bond you repaired.',
      next: 'Go north-east to the Deep Altar in the Crystal Cavern. The Crystal Scholar holds the last fragment — and he is waiting there.' },
    { id: 'crystal', title: "THE HERALD'S LAST WORD", zhTitle: '先驅者遺言', sub: 'Chapter X · The Deep Altar', zhSub: '第十章 · 深壇',
      zhLine: '拆解者問出他當年答錯的那條：「水晶為何堅硬？」學者手中的稜鏡幾乎全暗。',
      zhNext: '用巨型共價結構回答，然後回風谷的化學學院，敲響修好的鍵結時鐘。',
      line: 'The Unraveller asks the question he once failed: “What makes a crystal hard?” The prism in the Scholar’s hands is almost dark.',
      next: 'Answer with the giant covalent structure, then return to the Chem Academy in Windvale and ring the restored bond-clock.' }
  ];

  const STORY = {
    n1: {
      chapter: 1, client: 'Ion Sage', role: 'Keeper of the White Flats',
      intro: '"The bell stopped, yet it rang once for you." The sage opens his hands; Na and Cl drift apart inside a broken crystal. "The Herald taught us that Na gives and Cl takes. Show me what still holds them."',
      objective: 'Go south of the gate and explain the bond in NaCl to the Ion Sage',
      done: '"Electron transfer. Ionic." The sage joins the halves. "Take this first thread to the old chest at Saltwatch Post."',
      reward: 'Bond fragment 1 / 9 · IONIC',
      handoff: 'Where next: Salt Chest · Saltwatch Post, south-west. Draw the transferred electron.'
    ,
      zh: { client: '離子賢者', role: '白原守護者', objective: '出城往南，向離子賢者解釋 NaCl 中的鍵',
           intro: '「鐘為你而停，但曾經為你響過一次。」賢者張開雙手，Na 與 Cl 在破碎晶體中分開。「先驅者教過我們，Na 給出電子，Cl 接收電子。你話，是否有東西仍把佢哋連埋一齊？」' }},
    n2: {
      chapter: 1, client: 'Salt Chest', role: 'Sealed Relic of the Flats',
      intro: 'The Sage’s fragment fits the lid. "Draw the transfer truly — one dot leaves, one cross arrives. Bracket both ions and write their charges." Beneath the lock, a fresh scratch reads: "A formula is only a ratio."',
      objective: 'At Saltwatch Post, draw NaCl with transferred electrons, brackets and charges',
      done: 'The lid opens on a green light. You recognise the Unraveller’s handwriting: he mistook a ratio for a molecule.',
      reward: 'Bond fragment 2 / 9 · NaCl diagram',
      handoff: 'Where next: Gas Spirit · the Grotto, east in the Covalent Forest. Help it find its shared pair.'
    ,
      zh: { client: '鹽之寶箱', role: '白原的封存遺物', objective: '到鹽哨帕，畫出 NaCl：轉移電子、方括號同離子電荷',
           intro: '賢者的碎片啱住箱蓋。「畫出轉移 — 一粒電子離開，一粒電子到達。兩個離子都要加方括號，寫上電荷。」鎖底有新的刻痕：「化學式只是一個比例。」' }},
    n3: {
      chapter: 2, client: 'Gas Spirit', role: 'the Lost Twin of the Grotto',
      intro: 'A spirit flickers beside an empty outline of itself. "The Unraveller said our bond was only a story, and my twin vanished. Two nuclei, one shared pair — can you prove that we belonged together?"',
      objective: 'Enter the eastern forest and restore the Gas Spirit’s shared pair in H₂',
      done: 'The twins reunite. "Covalent. Not imagination — a shared electron pair attracted by both nuclei."',
      reward: 'Bond fragment 3 / 9 · COVALENT',
      handoff: 'Where next: Forge Keeper · Ironwood, north-west over Forge Pass. Wake the electron sea.'
    ,
      zh: { client: '氣體精靈', role: '石洞裡失散的雙胞胎', objective: '進入東邊的森林，幫氣體精靈恢復 H₂ 的共用電子對',
           intro: '一隻精靈喺自己空洞嘅輪廓旁邊閃動。「解構者話我哋嘅鍵只係故事，我嘅孿生就消失咗。兩個原子核，一對共用電子 — 你可以證明我哋本來係一對咩？」' }},
    n4: {
      chapter: 3, client: 'Forge Keeper', role: 'Warden of Ironwood',
      intro: 'The hammer strikes iron without a spark. "He called the electron sea a fairy tale. Now no charge crosses my forge. Tell me what moves through this metal."',
      objective: 'Cross to Ironwood and diagnose why the Forge Keeper’s Fe no longer conducts',
      done: 'Sparks race over the anvil. "Delocalised electrons. Metallic. A bond you cannot point to can still hold a mountain."',
      reward: 'Bond fragment 4 / 9 · METALLIC',
      handoff: 'Where next: Water Nymph · the Weeping Spring, east. Count H₂O’s lone and bond pairs.'
    ,
      zh: { client: '鍛造守護者', role: '鐵木林守護者', objective: '過橋到鐵木林，診斷為何鍛造守護者的 Fe 不再導電',
           intro: '鐵鎚打落鐵上，卻冇火花。「佢話電子海係童話。而家我嘅爐再也傳唔到電。你話俾我聽，金屬裡到底有乜嘢郁緊？」' }},
    n5: {
      chapter: 4, client: 'Water Nymph', role: 'Keeper of the Weeping Spring',
      intro: 'She cups water that will not hold its bent shape. "He told my hydrogen children that sharing was impossible. Two lone pairs remain on oxygen; two pairs must be shared. Can you count what he denied?"',
      objective: 'At the eastern spring, classify H₂O and account for its electron pairs',
      done: 'The droplets settle into a bent embrace. "Shared pairs. Covalent. Even a tear has a structure."',
      reward: 'Bond fragment 5 / 9 · H₂O',
      handoff: 'Where next: Acid Chest · Acid Marshes, south-east. Finish the HCl diagram he left broken.'
    ,
      zh: { client: '水之精靈', role: '哭泉守護者', objective: '到東邊的泉水，分類 H₂O 並核對它的電子對',
           intro: '佢雙手捧住一汪水，但水維持唔住彎曲形狀。「佢同我嘅氫孩子話，共用電子係冇可能。氧上仲有兩對孤對電子，另外兩對必須共用。你可唔可以數清楚佢否定嘅嘢？」' }},
    n6: {
      chapter: 5, client: 'Acid Chest', role: 'The Hungry Reliquary',
      intro: 'The mist forms the Unraveller’s words: "A molecule is just two atoms with a label." The lock rejects that label. "Hydrogen and chlorine are not trading an electron. Draw every outer electron and show the pair they hold between them."',
      objective: 'At the Acid Marshes, draw HCl: one shared pair, three lone pairs on chlorine',
      done: 'The acid mist clears. The chest reveals his next line: "You were taught answers, not reasons." You have both now.',
      reward: 'Bond fragment 6 / 9 · HCl diagram',
      handoff: 'Where next: Air Wanderer · the High Road, east. Explain the double bond in CO₂.'
    ,
      zh: { client: '酸之寶箱', role: '渴望的聖物箱', objective: '到酸沼，畫好 HCl：一對共用電子，氯上三對孤對電子',
           intro: '霧裡浮現解構者的說話：「分子只係兩個貼咗標籤嘅原子。」鎖拒絕咗個標籤。「氫同氯唔係交換電子。畫出全部外層電子，指出佢哋之間共用嗰一對。」' }},
    n7: {
      chapter: 6, client: 'Air Wanderer', role: 'Voice on the High Road',
      intro: 'The traveller casts no shadow. "He separated my two oxygens from my carbon and called the formula enough. But carbon forms four shared pairs here. What joins us into one molecule?"',
      objective: 'Meet the Air Wanderer east of the marshes and explain the bonding in CO₂',
      done: '"Two double bonds," the wanderer laughs, and leaves a footprint. "Not separate atoms. One molecular structure."',
      reward: 'Bond fragment 7 / 9 · CO₂',
      handoff: 'Where next: Methane Chest · the Mire, north. Rebuild CH₄’s four shared pairs.'
    ,
      zh: { client: '空氣旅人', role: '高地大道上的聲音', objective: '在酸沼東邊見飄泊旅人，解釋 CO₂ 的鍵合',
           intro: '旅人冇影子。「佢把我嘅氧同碳分開，話化學式已經夠。但係碳喺度形成四對共用電子。究竟有乜嘢將我哋連成一個分子？」' }},
    n8: {
      chapter: 7, client: 'Methane Chest', role: 'The Unraveller’s Confession',
      /* The map's own tracker cannot announce chapter IX: when this chest closes
         the tracker already points at n9, whose chapter is X, so IX would be
         skipped exactly as it was before. The chest's closing line IS the IX
         moment - it is where the voice stops being text and becomes a person -
         so this step names its card instead of letting the tracker choose. */
      reveals: 8,
      intro: 'Four hydrogen faces orbit an empty carbon. A human voice comes through the keyhole: "I was the Herald’s first pupil. He failed me on the crystal question. If bonds cannot be seen, why should anyone believe them?"',
      objective: 'At the northern Mire chest, place all four shared pairs in CH₄',
      done: 'Four lights click into place. The voice hardens: "Come to the Deep Altar. Let the crystal answer for your teacher."',
      reward: 'Bond fragment 8 / 9 · CH₄ diagram',
      handoff: 'Where next: Crystal Scholar · Deep Altar, north-east. The Unraveller is waiting.'
    ,
      zh: { client: '甲烷寶箱', role: '解構者的自白', objective: '到北邊泥沼的寶箱，把 CH₄ 四對共用電子對全部放好',
           intro: '四張氫嘅面孔圍住一個空嘅碳。鎖孔傳出人聲：「我係先驅者第一個學生。佢喺晶體題上考親我。如果鍵係睇唔見，點解要相信佢？」' }},
    n9: {
      chapter: 9,
      /* Last main: nothing follows it, so the tracker has no next node to read a
         chapter from and the closing card would never appear. Named here. */
      reveals: 9, client: 'Crystal Scholar', role: 'Last Voice of the Herald',
      intro: 'At the Deep Altar, the Scholar shields a fractured prism. Behind her stands the Unraveller. "My first pupil asks what makes a crystal hard," she says. "Answer him with a structure he cannot dismiss as a story."',
      objective: 'At the Deep Altar, distinguish BF₃ molecules from diamond’s giant covalent structure',
      done: '"Diamond is the giant covalent lattice — one continuous network of C–C single bonds, with no separate molecules. BF₃ is not: it is a small molecule with three bonding pairs and no lone pairs." The prism becomes a bridge of light. The Unraveller touches it — and it holds his weight. The Herald’s final song returns.',
      reward: 'Bond fragment 9 / 9 · REALM RESTORED',
      handoff: 'Epilogue: return to the Chem Academy in Windvale and ring the restored bond-clock.'
    ,
      zh: { client: '水晶學者', role: '先驅者的最後一把聲', objective: '在深壇，分辨 BF₃ 分子同鑽石的巨型共價結構',
           intro: '喺深壇，學者掩住一枝碎裂嘅棱鏡。佢身後企住解構者。「我第一個學生問，晶體點解咁硬。」佢話。「你用一個佢唔當係故事嘅結構去答佢。」',
           /* There was no zh `done`, so a Chinese run printed the English epilogue
              inside an otherwise Chinese recap. Both versions now say the same two
              things in the same order: diamond IS the giant lattice, BF₃ is NOT. */
           done: '「鑽石才係巨型共價網狀結構 —— 一個連續嘅 C–C 單鍵網絡，冇獨立分子。BF₃ 唔係：佢係一個細分子，三對鍵對、零對孤對。」棱鏡化成一道光橋。解構者伸手一觸，光橋承受住佢嘅重量。先驅者最後一首歌返嚟了。',
           handoff: '終章：返去風谷嘅化學學院，敲響修復咗嘅鍵結時鐘。',
           reward: '鍵之碎片 9 / 9 · 領域復原' }}
  };

  function storyFor(id) { return STORY[id] || null; }
  function chapterFor(id) {
    const s = STORY[id]; if (!s) return null;
    return CHAPTERS[s.chapter] || null;
  }
  function chapterLabel(id) {
    const c = chapterFor(id);
    return c ? c.title + ' · ' + c.sub : null;
  }
  /* Chinese for the same three facts the quest card prints: the chapter name,
     who is asking, and what they are asking for. Kept next to the English in
     the data rather than in the view, so a translation cannot drift away from
     the line it belongs to. */
  function chapterLabelZh(id) {
    const c = chapterFor(id);
    return c ? (c.zhTitle || c.title) + ' · ' + (c.zhSub || c.sub) : null;
  }
  function zhFor(id) {
    const s = STORY[id];
    return (s && s.zh) ? s.zh : null;
  }

  global.Story = {
    chapters: CHAPTERS, story: STORY,
    forNode: storyFor, chapterFor: chapterFor, chapterLabel: chapterLabel,
    chapterLabelZh: chapterLabelZh, zhFor: zhFor
  };
})(window);
