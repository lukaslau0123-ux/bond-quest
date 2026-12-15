/* ============================================================
   Bond Quest — data layer
   All chemistry content verified against F4 syllabus conventions.
   ============================================================ */

/* Each region is a different part of the F4E bonding story, not just a different
   fog tint. `course` is the lesson the region is responsible for, `hint` is the
   one-line reminder a player should leave with, `accent` is the colour that
   region owns everywhere in the UI, and `tone` is the interval its arrival
   chime is built from — a major third for the ionic region (two opposites
   pulled together), a fourth for the covalent forest (shared space), a fifth
   for the metallic range (a wide spread), a sixth for the cavern (a lattice). */
const ZONES = {
  A: { key:'A', en:'Ionic Plains',       zh:'離子平原', cx:-60, cz:-60,
       fog:0xa9cadb, sky:0xd6ebf5, skyTop:0x3f7fb4, skyBot:0xd9ecf6, ground:[0.26,0.33,0.31],
       accent:'#7fc8ff', accentSoft:'rgba(127,200,255,.16)', tone:[392, 493.9],
       course:{ en:'Metal + non-metal · electrons transferred',
                zh:'金屬 + 非金屬 · 電子轉移' },
       hint:{ en:'Ions pack into a lattice. Formulas show the ratio, never a molecule.',
              zh:'離子排成晶格。化學式只表示比例，永遠唔係一個分子。' } },
  B: { key:'B', en:'Covalent Forest',    zh:'共價森林', cx: 60, cz:-60,
       fog:0x8dbf9a, sky:0xc9e6d2, skyTop:0x2f6a4a, skyBot:0xcbe8d4, ground:[0.12,0.28,0.16],
       accent:'#8ff0c8', accentSoft:'rgba(143,240,200,.16)', tone:[392, 523.3],
       course:{ en:'Non-metals sharing pairs', zh:'非金屬共用電子對' },
       hint:{ en:'Count every pair. A missed lone pair is a missed octet.',
              zh:'每一對都要數。數漏一對孤對電子，數出嚟嘅電子總數就會少兩粒，八隅體就數唔啱。' } },
  C: { key:'C', en:'Metallic Mountains', zh:'金屬山脈', cx:-60, cz: 60,
       fog:0x8f9aa8, sky:0xaeb7c3, skyTop:0x49525f, skyBot:0xb2bac5, ground:[0.26,0.25,0.24],
       accent:'#ffd86a', accentSoft:'rgba(255,216,106,.16)', tone:[392, 587.3],
       course:{ en:'Metal only · delocalised electrons', zh:'只有金屬 · 離域電子' },
       hint:{ en:'A lattice of positive ions in a sea of delocalised electrons. The electrostatic attraction between them is the bond — so the metal conducts, and its layers slide.',
              zh:'正離子晶格浸在離域電子海。它們之間的靜電吸引力就是金屬鍵 —— 所以金屬導電，離子層又可以滑動。' } },
  D: { key:'D', en:'Crystal Cavern',     zh:'晶體洞窟', cx: 60, cz: 60,
       fog:0x3b2f57, sky:0x322547, skyTop:0x1d1533, skyBot:0x5c4a86, ground:[0.10,0.08,0.19],
       accent:'#c9a6ff', accentSoft:'rgba(201,166,255,.16)', tone:[392, 659.3],
       course:{ en:'Giant structures · no separate molecules',
                zh:'巨型結構 · 冇獨立分子' },
       hint:{ en:'If it is one continuous network, melting it means breaking covalent bonds.',
              zh:'如果係連續網絡，熔化就等於打斷共價鍵。' } }
};

/* ---------- classification compounds ----------
   comp:  composition step  1 = metal+non-metal, 2 = non-metal+non-metal, 3 = metal only
   ebeh:  electron behaviour 1 = transfer, 2 = sharing, 3 = delocalised
   bond:  bond type 1 = ionic, 2 = covalent, 3 = metallic
   trap:  optional misconception distractor on a given step
*/
const COMPOUNDS = [
  { id:'nacl', f:'NaCl', zh:'氯化鈉', comp:1, ebeh:1, bond:1, struct:'lattice', tier:1,
    ions:[['Na',1],['Cl',-1]],
    trap:{ step:3, name:{ en:'The formula looks like a molecule', zh:'化學式好似一個分子' },
      en:'NaCl is covalent because it is built from small molecules.', zh:'NaCl 係共價鍵，因為佢由細小分子組成。',
      why:{ en:'NaCl is not molecular — it is a giant ionic lattice of Na⁺ and Cl⁻ ions. The formula only shows the ratio 1:1, not a molecule.',
            zh:'NaCl 唔係分子，而係 Na⁺ 同 Cl⁻ 組成嘅巨型離子晶格。化學式只表示 1:1 比例，唔係一個分子。' } } },

  { id:'na2o', f:'Na₂O', zh:'氧化鈉', comp:1, ebeh:1, bond:1, struct:'lattice', tier:1,
    ions:[['Na',1],['O',-2]]
  },

  { id:'h2', f:'H₂', zh:'氫氣', comp:2, ebeh:2, bond:2, pairs:{sym:'H', lone:0, bond:1}, tier:1,
    /* Main-line node n3. Across all 67 compounds the element-type question had
       NO distractor at all, so LOOK — the first move in the reasoning chain —
       was never tested against a wrong idea. Every other required NPC already
       carried one; this one did not. */
    trap:{ step:3, name:{ en:'Identical atoms must transfer electrons', zh:'同款原子一定要轉移電子' },
      en:'H₂ is ionic because each H atom transfers its electron, so both get a full shell.', zh:'離子鍵 — 每粒 H 原子轉移電子，令兩粒都填滿殼層。',
      why:{ en:'Two H atoms attract electrons equally, so neither can pull an electron off the other — there is no transfer and no ion forms. Each atom needs one more electron, so the pair is shared and both count the same two electrons. That is one covalent single bond.',
            zh:'兩粒 H 原子對電子嘅吸引力一樣，冇一粒可以搶走對方嘅電子 — 所以冇轉移、亦冇離子形成。兩粒都只差一粒電子，於是共用一對，兩邊都同樣計到這兩粒電子。這就是一條共價單鍵。' } } },

  { id:'fe', f:'Fe', zh:'鐵', comp:3, ebeh:3, bond:3, struct:'metallic', tier:1,
    /* Main-line node n4. Fe is the first metal the player must classify, and the
       only metal in the required chain, so it is where "a bond needs two
       different elements" has to be confronted. */
    trap:{ step:3, name:{ en:'A bond needs two different atoms', zh:'成鍵要兩粒不同原子' },
      en:'Iron cannot form a bond because a bond needs two different atoms.', zh:'鐵是單一元素，所以唔會成鍵 — 鍵要兩粒不同原子先成。',
      why:{ en:'Fe is one element, and it still bonds. Every iron atom loses its outer electrons, which become delocalised electrons spread over the whole piece of metal; what is left is a lattice of Fe²⁺/Fe³⁺ positive ions. The metallic bond is the electrostatic attraction between those positive ions and the delocalised electrons — so it needs only ONE kind of atom. Requiring two different atoms is the ionic picture, not the metallic one.',
            zh:'Fe 係單一元素，但一樣會成鍵。每粒鐵原子失去最外層電子，這些電子成為離域電子（delocalised electrons），分佈在整塊金屬之中；剩下的是 Fe²⁺/Fe³⁺ 正離子晶格。金屬鍵就是這些正離子與離域電子之間的靜電吸引力 —— 所以只需要一種原子。要求兩種不同原子係離子鍵的想法，唔係金屬鍵。' } },
    /* What the metallic-bond figure draws for this element. The figure used to
       print one fixed ion for every metal (Fe³⁺, "3 delocalised electrons per
       ion") and repeat that number in the caption, which contradicted the
       Fe²⁺/Fe³⁺ prose on this very record. `label` is what the disc prints —
       the mixed form where the element really has two common ions — `charge`
       is how many electrons the FIRST ion in that list releases (the dots the
       figure draws), and `electrons`/`caption` replace the two fixed
       sentences the figure used to print under the drawing. */
    metalFig:{ label:'Fe²⁺/Fe³⁺', charge:2,
      electrons:{ en:'Fe²⁺/Fe³⁺ — 2 or 3 delocalised electrons',
                  zh:'Fe²⁺/Fe³⁺ —— 2 或 3 粒離域電子' },
      caption:{ en:'Positive metal ions sit in a sea of delocalised electrons. Iron is not a single-ion metal: an iron atom loses two electrons to become Fe²⁺, or one more to become Fe³⁺, so the lattice holds both kinds of positive iron ion in that sea.',
                zh:'正金屬離子浸喺離域電子海之中。鐵唔係單一離子金屬：鐵原子失去 2 粒電子就變 Fe²⁺，再多失去 1 粒就變 Fe³⁺，所以晶格入面兩種正鐵離子都有。' } },
    note:{ en:'A metal is a lattice of positive ions in a sea of delocalised electrons. Nothing in it is a shared pair, and no electron belongs to one atom — which is why the same picture works for iron, copper and every other metal.',
           zh:'金屬就是正離子晶格浸在離域電子海之中。裏面沒有共用電子對，也沒有電子屬於某一粒原子 —— 所以同一幅圖適用於鐵、銅及所有其他金屬。' } },

  { id:'o2', f:'O₂', zh:'氧氣', comp:2, ebeh:2, bond:2, pairs:{sym:'O', lone:2, bond:2}, tier:2,
    trap:{ step:3, name:{ en:'A double bond is two single bonds', zh:'雙鍵等於兩條單鍵' },
      en:'O₂ is covalent but the bond is two separate single bonds, because a double bond is simply two single bonds side by side.', zh:'共價鍵 — 但係兩條分開嘅單鍵。',
      why:{ en:'O=O is ONE double bond — a single region of shared electron density. A double bond is shorter and stronger than a single bond, not two weak bonds.',
            zh:'O=O 係一條雙鍵，即一處共用電子密度。雙鍵比單鍵更短更強，唔係兩條弱單鍵。' } } },

  { id:'na', f:'Na', zh:'鈉', comp:3, ebeh:3, bond:3, tier:1,
    note:{ en:'Sodium loses its single outer electron, so the lattice is Na⁺ ions in a sea of delocalised electrons. The electrostatic attraction between the Na⁺ ions and those delocalised electrons is the metallic bond.',
           zh:'鈉失去它唯一一粒外層電子，所以晶格是 Na⁺ 離子浸在離域電子海中。Na⁺ 離子與那些離域電子之間的靜電吸引力就是金屬鍵。' } },

  { id:'mgo', f:'MgO', zh:'氧化鎂', comp:1, ebeh:1, bond:1, struct:'lattice', tier:2, ions:[['Mg',2],['O',-2]],
    /* Core misconception 1: "ionic bonding is just the transfer of electrons".
       MgO is the cleanest place to confront it, because the transfer is obvious
       (2 electrons, 2+ and 2- ions) and the thing the transfer does NOT explain -
       why the ions stay together at all - is exactly what the player has to say. */
    trap:{ step:3, name:{ en:'Electron transfer is the whole of ionic bonding', zh:'電子轉移就是離子鍵的全部' },
      en:'Ionic bonding is only electron transfer, so once Mg²⁺ and O²⁻ have formed nothing else holds them together.', zh:'離子鍵只是電子轉移，所以 Mg²⁺ 同 O²⁻ 形成之後，就冇其他力量拉住佢哋。',
      why:{ en:'Electron transfer only MAKES the ions. The ionic bond itself is the electrostatic attraction between those oppositely charged ions, and it acts in every direction through the giant lattice. If the attraction were not there, the lattice would fall apart even though the ions still exist.',
            zh:'電子轉移只是「造出」離子。離子鍵本身係相反電荷離子之間嘅靜電吸引力，而且在巨型晶格中向四方八面作用。若冇這股吸引力，即使離子仍然存在，晶格都會散。' },
      correct:{ en:'MgO is a giant ionic lattice. Each Mg²⁺ is attracted to every O²⁻ around it, and the other way round; that electrostatic attraction is the ionic bond, not the transfer step.',
            zh:'MgO 是巨型離子晶格。每個 Mg²⁺ 都被周圍所有 O²⁻ 吸引（反之亦然）；這股靜電吸引力才是離子鍵，不是轉移那一步。' } } },

  { id:'mgcl2', f:'MgCl₂', zh:'氯化鎂', comp:1, ebeh:1, bond:1, struct:'lattice', tier:2,
    ions:[['Mg',2],['Cl',-1]]
  },

  { id:'cao', f:'CaO', zh:'氧化鈣', comp:1, ebeh:1, bond:1, tier:2,
    ions:[['Ca',2],['O',-2]]
  },

  { id:'h2o', f:'H₂O', zh:'水', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'O', lone:2, bond:2}, tier:2,
    /* Main-line node n5. Water is the compound students meet most often, and the
       counting step had no distractor anywhere in the game, so the "count the
       bonded pairs twice" slip was never named. */
    trap:{ step:4, lone:2, bond:4, name:{ en:'Every bond is counted twice around the atom', zh:'每條鍵在原子周圍計兩次' },
      en:'Water has 2 lone pairs and 4 bond pairs because four shared pairs go around the O.', zh:'2 對孤對、4 對鍵對 — O 周圍有 4 對共用電子。',
      why:{ en:'A bond pair is shared, so it is counted ONCE around O even though there are two H atoms. H₂O has 2 single bonds, which is 2 bond pairs, plus 2 lone pairs on O. Around O: 2×2 + 2×2 = 8 electrons — a full octet.',
            zh:'鍵對是共用的，所以即使有兩粒 H，O 周圍每對鍵對只計一次。H₂O 有 2 條單鍵，即 2 對鍵對，加上 O 上 2 對孤對。O 周圍：2×2 + 2×2 = 8 粒電子 — 完整八隅體。' } } },

  { id:'co2', f:'CO₂', zh:'二氧化碳', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'C', lone:0, bond:4}, tier:2,
    trap:{ step:2, name:{ en:'Shared electrons are delocalised', zh:'共用電子就係離域電子' },
      en:'CO₂ conducts because its electrons are delocalised.', zh:'電子離域，所以 CO₂ 導電。',
      why:{ en:'Shared electrons in a covalent bond are localised between the two atoms. CO₂ has no free electrons and no ions, so it does NOT conduct.',
            zh:'共價鍵嘅共用電子被局限喺兩粒原子之間。CO₂ 冇自由電子亦冇離子，所以唔導電。' } } },

  { id:'ch4', f:'CH₄', zh:'甲烷', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'C', lone:0, bond:4}, tier:2,
    /* Main-line node n8, the last chest before the crystal altar. */
    trap:{ step:2, name:{ en:'The atom that gains electrons becomes the negative ion', zh:'得電子的原子變負離子' },
      en:'CH₄ is ionic because each H gives its electron to C, so C gains four electrons and the atoms attract as ions.', zh:'每粒 H 把電子交給 C，所以 C 得到四粒電子，原子之間以離子方式吸引。',
      why:{ en:'Carbon has 4 outer electrons and needs 4 more; each hydrogen has 1 and needs 1 more. Both are short of a full shell, so neither can afford to lose one — they SHARE four pairs instead. Four covalent single bonds, no ions.',
            zh:'碳有 4 粒最外層電子，差 4 粒才滿；每粒氫有 1 粒，差 1 粒才滿。兩邊都未夠，冇一邊可以失去電子 — 所以改為共用四對電子。係四條共價單鍵，冇離子。' } } },

  { id:'cl2', f:'Cl₂', zh:'氯氣', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'Cl', lone:3, bond:1}, tier:2 },

  { id:'hcl', f:'HCl', zh:'氯化氫', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'Cl', lone:3, bond:1}, tier:2,
    /* Main-line node n6. HCl is the one required compound where a student is most
       tempted to say "hydrogen is on the left, so it is the metal" and call the
       bond ionic — the same trap as NaCl, one node earlier. */
    trap:{ step:3, name:{ en:'The element on the left of the formula is the metal', zh:'寫在左邊的元素就係金屬' },
      en:'HCl is ionic because H is written on the left like a metal, so it transfers its electron to Cl.', zh:'離子鍵 — H 寫在左邊好似金屬，所以把電子轉移給 Cl。',
      why:{ en:'The order in the formula is only a convention, not a claim about ions. Cl pulls the shared pair harder, so the bond is polar, but the pair is still SHARED and no ion forms. Pure HCl is a molecular gas: low melting and boiling points, and it does NOT conduct when pure. It only conducts once dissolved in water, because it reacts with water to give H₃O⁺ and Cl⁻ — that is a chemical reaction with the solvent, not evidence that the original bond was ionic.',
            zh:'化學式的書寫次序只是慣例，不代表離子。Cl 對共用電子對的吸引力較強，所以這條鍵有極性，但電子對仍然係共用，冇形成離子。純 HCl 是分子氣體：熔點沸點低，純淨時不導電。只有溶於水之後才導電，因為它與水反應生成 H₃O⁺ 和 Cl⁻ — 那是一次與溶劑的化學反應，不能證明原本的鍵是離子鍵。' } } },

  { id:'cu', f:'Cu', zh:'銅', comp:3, ebeh:3, bond:3, struct:'metallic', tier:2,
    trap:{ step:2, name:{ en:'Metal electrons are transferred to another atom', zh:'金屬電子轉移去另一粒原子' },
      en:'Copper conducts because electrons are transferred from Cu atoms to other atoms.', zh:'電子由 Cu 原子轉移去其他原子。',
      why:{ en:'In metallic bonding the outer electrons are not transferred to another atom at all. They leave their own atom and become delocalised electrons: a sea of electrons spread over the whole lattice, which every positive metal ion is attracted to. Transfer would give fixed ions and no mobile charge — a metal would then not conduct, yet copper is one of the best conductors there is.',
            zh:'金屬鍵入面，外層電子完全冇轉移去另一粒原子。它們離開自己那粒原子，成為離域電子：一片分佈在整個晶格上的電子海，每個正金屬離子都被它吸引。若真的轉移，就會形成固定離子而沒有可移動電荷 —— 金屬就不會導電，但銅是最好的導體之一。' } },
    /* Copper is not a single-ion metal, so the figure names both of its common
       ions instead of drawing one of them as if it were the only one. */
    metalFig:{ label:'Cu⁺/Cu²⁺', charge:1,
      electrons:{ en:'Cu⁺/Cu²⁺ — 1 or 2 delocalised electrons',
                  zh:'Cu⁺/Cu²⁺ —— 1 或 2 粒離域電子' },
      caption:{ en:'Positive metal ions sit in a sea of delocalised electrons. Copper forms two common ions, Cu⁺ and Cu²⁺, so the lattice can hold either kind of positive copper ion in that sea.',
                zh:'正金屬離子浸喺離域電子海之中。銅有兩種常見離子 Cu⁺ 同 Cu²⁺，所以晶格入面兩種正銅離子都有可能。' } },
    note:{ en:'Delocalised electrons are free to move through the whole lattice, and that is exactly why a metal conducts — in the solid as well as when molten. The positive ions themselves stay in place.',
           zh:'離域電子可以在整個晶格中自由移動，這正是金屬導電的原因 —— 固態時也導電，不只熔化後。正離子本身則留在原位。' } },

  { id:'al', f:'Al', zh:'鋁', comp:3, ebeh:3, bond:3, struct:'metallic', tier:2,
    /* Core misconception 4: "metallic bonding is metal atoms sharing electron
       pairs". Al is the right host because a player who has just met covalent
       sharing will reach for the same word here, and the count is wrong in a way
       they can check: three shared pairs per atom cannot explain a lattice that
       conducts in every direction. */
    trap:{ step:3, name:{ en:'Metal atoms share electron pairs with each other', zh:'金屬原子之間共用電子對' },
      en:'Aluminium is held together by shared electron pairs, one pair between each pair of atoms, because that is how non-metals bond.', zh:'鋁原子之間靠共用電子對結合，每兩粒原子之間有一對，因為非金屬就是這樣成鍵。',
      why:{ en:'Metals do not form fixed shared pairs. Every aluminium atom releases its three outer electrons, and those electrons become delocalised: they belong to the whole lattice, not to one pair of atoms. The bond is the electrostatic attraction between the positive metal ions and this sea of delocalised electrons. Fixed pairs could not move, so a metal made of them would not conduct.',
            zh:'金屬不會形成固定的共用電子對。每粒鋁原子放出三粒外層電子，這些電子離域，屬於整個晶格而不是某一對原子。金屬鍵是正金屬離子與這片離域電子海之間的靜電吸引力。固定電子對不能移動，所以由固定電子對組成的金屬不會導電。' },
      correct:{ en:'Aluminium is a lattice of Al³⁺ ions in a sea of delocalised electrons. The attraction between the positive ions and the delocalised electrons is the metallic bond, and it acts in every direction.',
            zh:'鋁是 Al³⁺ 離子浸在離域電子海中的晶格。正離子與離域電子之間的吸引力就是金屬鍵，並且向四方八面作用。' } },
    note:{ en:'Three outer electrons per Al atom become delocalised electrons, leaving Al³⁺ ions. Because the attraction acts in every direction, layers of ions can slide past each other without the metal cracking — that is malleability, and it is the same delocalised electrons that carry the current.',
           zh:'每粒 Al 原子有 3 粒外層電子離域成離域電子，剩下 Al³⁺ 離子。由於吸引力向四方八面作用，離子層可以互相滑動而金屬不會碎裂 —— 這就是延展性；而導電靠的也是同一批離域電子。' } },

  { id:'zn', f:'Zn', zh:'鋅', comp:3, ebeh:3, bond:3, struct:'metallic', tier:2,
    note:{ en:'Each zinc atom loses 2 outer electrons, so the lattice is Zn²⁺ ions held by their attraction to the delocalised electrons around them. That is a metallic bond: no shared pairs, and no separate molecules.',
           zh:'每粒鋅原子失去 2 粒外層電子，所以晶格是 Zn²⁺ 離子，靠與周圍離域電子之間的吸引力結合。這就是金屬鍵：沒有共用電子對，也沒有獨立分子。' } },

  { id:'nh3', f:'NH₃', zh:'氨', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'N', lone:1, bond:3}, tier:3,
    trap:{ step:4, lone:0, bond:3, name:{ en:'A lone pair can be shared too', zh:'孤對都可以共用' },
      en:'NH₃ has no lone pair because the lone pair on N is shared with the three H atoms.', zh:'N 上面嘅孤對電子同 3 個 H 共用。',
      why:{ en:'A lone pair belongs to ONE atom only and is not shared. Only a bond pair is shared between two atoms. In NH₃, N has 3 bond pairs and 1 lone pair.',
            zh:'孤對電子只屬於一粒原子，唔會共用。只有鍵對先係兩粒原子共用。NH₃ 入面 N 有 3 對鍵對同 1 對孤對。' } } },

  { id:'bf3', f:'BF₃', zh:'三氟化硼', comp:2, ebeh:2, bond:2, struct:'simplemol', pairs:{sym:'B', lone:0, bond:3}, tier:3,
    trap:{ step:4, lone:1, bond:3, name:{ en:'Every atom ends with a full octet', zh:'每粒原子最後都有完整八隅體' },
      en:'BF₃ is stable because B in BF₃ has a full octet and one lone pair.', zh:'BF₃ 入面 B 有完整八隅體同一對孤對電子。',
      why:{ en:'Boron has only 3 valence electrons. In BF₃ it forms 3 bond pairs (6 electrons) and has NO lone pair — it is electron-deficient.',
            zh:'硼只有 3 粒價電子。BF₃ 入面 B 形成 3 對鍵對（6 粒電子），冇孤對電子，屬缺電子。' } } },

  { id:'bcl3', f:'BCl₃', zh:'三氯化硼', comp:2, ebeh:2, bond:2, pairs:{sym:'B', lone:0, bond:3}, tier:3 },

  { id:'so2', f:'SO₂', zh:'二氧化硫', comp:2, ebeh:2, bond:2, struct:'simplemol', tier:3,
    pairs:{sym:'S', lone:1, bond:4},
    /* SO₂ is drawn with two S=O double bonds and one lone pair on S, so sulfur
       has 10 electrons around it (an expanded octet). Some courses draw the
       octet-respecting resonance representation instead, so a student whose notes show
       that drawing must not think the game is wrong. The bonding data itself
       (pairs, lone, bond) is left exactly as it is — only the explanation is
       in scope here. */
    note:{ en:'This game draws SO₂ with two S=O double bonds and one lone pair on S, so there are 10 electrons around sulfur (an expanded octet). Some courses use the octet-respecting resonance representation instead — one S=O double bond, one S–O single bond, and the charges shown on the atoms. Both describe the same molecule; this drawing is used here because it keeps the electron count simple for a period-3 element.',
           zh:'本遊戲畫嘅 SO₂ 係兩條 S=O 雙鍵加 S 上一對孤對，所以硫周圍有 10 粒電子（擴大八隅體）。有啲課程會改用符合八隅體嘅共振表示法 —— 一條 S=O 雙鍵、一條 S–O 單鍵，並喺原子上標明電荷。兩種畫法講嘅係同一個分子；遊戲採用呢一種，係因為第三周期元素咁樣計電子最簡單。' }
  },

  { id:'ph3', f:'PH₃', zh:'磷化氫', comp:2, ebeh:2, bond:2, pairs:{sym:'P', lone:1, bond:3}, tier:3 },

  { id:'mg3n2', f:'Mg₃N₂', zh:'氮化鎂', comp:1, ebeh:1, bond:1, struct:'lattice', tier:3,
    ions:[['Mg',2],['N',-3]]
  },

  { id:'nh4cl', f:'NH₄Cl', zh:'氯化銨', comp:2, ebeh:1, bond:1, tier:3,
    note:{ en:'Yes — NH₄Cl really is made of non-metal atoms only, and it really is an ionic compound: an ionic bond needs ions of opposite charge, not a metal. Inside the NH₄⁺ ion the N–H bonds are covalent, and the lattice is held together by the electrostatic attraction between NH₄⁺ and Cl⁻.',
           zh:'係 —— NH₄Cl 確實全部都係非金屬原子，但佢確實係離子化合物：離子鍵要嘅係電荷相反嘅離子，唔一定要金屬。NH₄⁺ 離子內部嘅 N–H 鍵係共價鍵，晶格就靠 NH₄⁺ 同 Cl⁻ 之間嘅靜電吸引維繫。' },
    /* This compound is the one place where the element-type question and the
       bond-type answer look like they contradict each other: every element in
       it is a non-metal (so "non-metal atoms only" is right) and the compound
       really is ionic. The FIRST sentence of the note above has to settle
       that by itself, because a beginner should never have to work out that
       a compound of two non-metals can still be ionic.
       stepExplain is keyed by the question number (1 = element types,
       2 = electron behaviour, 3 = bond type) so each screen can say the thing
       THAT screen needs; step 1 is the one that has to answer the apparent
       contradiction. */
    stepExplain:{ 1:{ en:'Non-metal atoms only — N, H and Cl are all non-metals — and NH₄Cl is still an ionic compound. Ionic bonding does not need a metal: it needs two kinds of ion with opposite charges, and here they are NH₄⁺ and Cl⁻. Inside NH₄⁺ the N–H bonds are covalent; the attraction between NH₄⁺ and Cl⁻ holds the giant lattice together.',
                   zh:'全部都係非金屬原子 —— N、H、Cl 都係非金屬 —— 但 NH₄Cl 仍然係離子化合物。離子鍵唔一定要有金屬參與：只要有電荷相反嘅兩種離子就可以，而呢度就係 NH₄⁺ 同 Cl⁻。NH₄⁺ 內部嘅 N–H 鍵係共價鍵；拉住整個巨型晶格嘅係 NH₄⁺ 同 Cl⁻ 之間嘅靜電吸引。' } },
    ions:[['NH4',1],['Cl',-1]]
  },

  { id:'diamond', f:'C (diamond)', zh:'金剛石', comp:2, ebeh:2, bond:2, struct:'giantcov', pairs:{sym:'C', lone:0, bond:4}, tier:3,
    note:{ en:'Giant covalent structure: each C atom shares 4 pairs with 4 neighbours — very high melting point, does not conduct.',
           zh:'巨型共價結構：每粒 C 同 4 個鄰居共用 4 對電子 — 熔點極高、唔導電。' } },

  { id:'sio2', f:'SiO₂', zh:'二氧化矽', comp:2, ebeh:2, bond:2, struct:'giantcov', pairs:{sym:'Si', lone:0, bond:4}, tier:3,
    note:{ en:'Giant covalent network: each Si atom forms four single bonds to O atoms, and each O bridges two Si atoms. There are no separate SiO₂ molecules.',
           zh:'巨型共價網絡：每個 Si 原子與四個 O 原子形成單鍵；每個 O 連接兩個 Si 原子。沒有獨立的 SiO₂ 分子。' } },

  { id:'graphite', f:'C (graphite)', zh:'石墨', comp:2, ebeh:2, bond:2, struct:'giantcov', pairs:{sym:'C', lone:0, bond:3}, tier:3,
    note:{ en:'Graphite has layers. Each carbon bonds to three neighbours. Delocalised electrons can move along the layers and carry charge.',
           zh:'巨型共價但分層：每粒 C 同 3 個鄰居成鍵；第 4 粒電子喺同一層內離域 — 所以石墨導電。' } },

  /* C₆₀ is a MOLECULAR solid, not a giant covalent network: the covalent
     bonds are all inside each C₆₀ molecule, and the molecules are held to each
     other only by weak forces. That is why it has a low melting point and dissolves in
     organic solvents, unlike diamond or graphite. `fullerene` is its own
     structure kind so the explanation cannot lump it back in with the
     networks. */
  { id:'c60', f:'C₆₀', zh:'富勒烯', comp:2, ebeh:2, bond:2, struct:'fullerene', tier:3,
    note:{ en:'Simple molecular: each C₆₀ is a separate cage molecule, held to its neighbours only by weak forces — so it melts at a low temperature and dissolves in organic solvents. Nothing like diamond or graphite, where the covalent bonds run right through the whole solid.',
           zh:'簡單分子：每個 C₆₀ 是一個獨立的籠狀分子，分子之間只靠微弱作用力 — 所以熔點低、可溶於有機溶劑。和金剛石、石墨完全不同：它們的共價鍵貫穿整塊固體。' } },

  { id:'au', f:'Au', zh:'金', comp:3, ebeh:3, bond:3, struct:'metallic', tier:3,
    /* Gold has two common ions, so the figure names both rather than drawing
       one of them as the only possibility. */
    metalFig:{ label:'Au⁺/Au³⁺', charge:1,
      electrons:{ en:'Au⁺/Au³⁺ — 1 or 3 delocalised electrons',
                  zh:'Au⁺/Au³⁺ —— 1 或 3 粒離域電子' },
      caption:{ en:'Positive metal ions sit in a sea of delocalised electrons. Gold forms Au⁺ and Au³⁺, so the lattice can hold either kind of positive gold ion in that sea.',
                zh:'正金屬離子浸喺離域電子海之中。金有 Au⁺ 同 Au³⁺ 兩種離子，所以晶格入面兩種正金離子都有可能。' } },
    note:{ en:'Gold is a lattice of positive gold ions in a sea of delocalised electrons. The attraction between the ions and that sea is the metallic bond; because the sea is mobile, gold conducts, and because the attraction is not directional, the layers can slide — gold is malleable enough to be beaten into leaf.',
           zh:'金是正金離子浸在離域電子海中的晶格。離子與這片電子海之間的吸引力就是金屬鍵；電子海可移動，所以金導電；吸引力沒有方向性，離子層可以滑動 —— 所以金有延展性，可以打成金箔。' } },

  /* --- third field pass: every remaining formula the F4E brief lists.
     Ionic first: the halides and oxides of Na / K / Ca, then Mg itself. --- */
  { id:'naf', f:'NaF', zh:'氟化鈉', comp:1, ebeh:1, bond:1, tier:1, ions:[['Na',1],['F',-1]] },
  { id:'nabr', f:'NaBr', zh:'溴化鈉', comp:1, ebeh:1, bond:1, tier:2, ions:[['Na',1],['Br',-1]] },
  { id:'nai', f:'NaI', zh:'碘化鈉', comp:1, ebeh:1, bond:1, tier:2, ions:[['Na',1],['I',-1]] },
  { id:'na2s', f:'Na₂S', zh:'硫化鈉', comp:1, ebeh:1, bond:1, tier:2, ions:[['Na',1],['S',-2]] },
  { id:'kcl', f:'KCl', zh:'氯化鉀', comp:1, ebeh:1, bond:1, tier:1, ions:[['K',1],['Cl',-1]] },
  { id:'kf', f:'KF', zh:'氟化鉀', comp:1, ebeh:1, bond:1, tier:1, ions:[['K',1],['F',-1]] },
  { id:'kbr', f:'KBr', zh:'溴化鉀', comp:1, ebeh:1, bond:1, tier:2, ions:[['K',1],['Br',-1]] },
  { id:'ki', f:'KI', zh:'碘化鉀', comp:1, ebeh:1, bond:1, tier:2, ions:[['K',1],['I',-1]] },
  { id:'k2o', f:'K₂O', zh:'氧化鉀', comp:1, ebeh:1, bond:1, tier:2, ions:[['K',1],['O',-2]],
    trap:{ step:3, name:{ en:'Two elements in the formula means covalent', zh:'化學式有兩種元素就係共價' },
      en:'K₂O is covalent because its formula contains only two different elements.', zh:'共價鍵 — 化學式只有兩種元素。',
      why:{ en:'Counting how many kinds of element a formula contains cannot decide the bond type. K is a metal and O is a non-metal, so electrons are transferred to give 2 × K⁺ and O²⁻, and those ions attract throughout a giant lattice.',
            zh:'數化學式有幾種元素唔可以決定鍵型。K 係金屬、O 係非金屬，電子會轉移成 2 × K⁺（兩個 K⁺）同 1 個 O²⁻，兩個種類嘅離子喺巨型晶格入面互相靜電吸引。' } } },
  { id:'k2s', f:'K₂S', zh:'硫化鉀', comp:1, ebeh:1, bond:1, tier:3, ions:[['K',1],['S',-2]] },
  { id:'mg', f:'Mg', zh:'鎂', comp:3, ebeh:3, bond:3, struct:'metallic', tier:1,
    trap:{ step:2, name:{ en:'Delocalised electrons are shared with one neighbour', zh:'離域電子係同一個鄰居共用' },
      en:'Magnesium is held together covalently because each atom shares its outer electrons with one neighbour.', zh:'每粒原子同一個鄰居共用最外層電子，好似共價鍵。',
      why:{ en:'In a metal every atom loses its outer electrons into ONE shared sea of delocalised electrons. No pair belongs to two particular atoms, so nothing is "shared between two neighbours" — that picture describes a covalent bond, and it would also leave no mobile charge to carry a current. In magnesium the lattice is Mg²⁺ ions in that sea, and the bond is the electrostatic attraction between them.',
            zh:'金屬入面每粒原子都把最外層電子放進同一個離域電子海，冇一對電子專屬兩粒原子，所以唔係「同一個鄰居共用」— 嗰個講法係共價鍵，而且會令金屬冇可移動電荷去導電。鎂的晶格是 Mg²⁺ 離子浸在這片電子海之中，金屬鍵就是它們之間的靜電吸引力。' } },
    note:{ en:'Magnesium loses 2 outer electrons per atom, so the lattice is Mg²⁺ ions in a sea of delocalised electrons. It conducts when solid, because those electrons are free to move.',
           zh:'每粒鎂原子失去 2 粒外層電子，所以晶格是 Mg²⁺ 離子浸在離域電子海中。固態時已能導電，因為那些電子可以自由移動。' } },
  { id:'mgs', f:'MgS', zh:'硫化鎂', comp:1, ebeh:1, bond:1, tier:2, ions:[['Mg',2],['S',-2]],
    note:{ en:'MgS is a giant ionic lattice: each Mg²⁺ is surrounded by S²⁻ and each S²⁻ by Mg²⁺. The formula gives the 1:1 ratio, not a molecule.',
           zh:'MgS 係巨型離子晶格：每個 Mg²⁺ 周圍都係 S²⁻，反之亦然。化學式只表示 1:1 比例，唔係一個分子。' } },
  { id:'cacl2', f:'CaCl₂', zh:'氯化鈣', comp:1, ebeh:1, bond:1, tier:2, ions:[['Ca',2],['Cl',-1]],
    trap:{ step:2, name:{ en:'One non-metal atom can take several electrons', zh:'一粒非金屬可以收幾粒電子' },
      en:'CaCl₂ is ionic because Ca gives both of its outer electrons to one Cl, making Cl²⁻.', zh:'Ca 把兩粒最外層電子全部給同一個 Cl，變成 Cl²⁻。',
      why:{ en:'Chlorine needs only ONE more electron to complete its outer shell, so each Cl gains one electron and becomes Cl⁻. Two Cl⁻ balance one Ca²⁺, which is why the formula is CaCl₂.',
            zh:'氯只要多 1 粒電子就填滿最外層，所以每個 Cl 只收 1 粒，變成 Cl⁻。要兩個 Cl⁻ 才平衡一個 Ca²⁺，所以化學式係 CaCl₂。' } } },
  { id:'caf2', f:'CaF₂', zh:'氟化鈣', comp:1, ebeh:1, bond:1, tier:3, ions:[['Ca',2],['F',-1]] },
  { id:'cabr2', f:'CaBr₂', zh:'溴化鈣', comp:1, ebeh:1, bond:1, tier:3, ions:[['Ca',2],['Br',-1]] },
  { id:'cai2', f:'CaI₂', zh:'碘化鈣', comp:1, ebeh:1, bond:1, tier:3, ions:[['Ca',2],['I',-1]] },
  { id:'cas', f:'CaS', zh:'硫化鈣', comp:1, ebeh:1, bond:1, tier:3, ions:[['Ca',2],['S',-2]] },

  /* --- covalent group: halogens, hydrogen halides, and the unfamiliar
     molecules the brief names (N₂, C₂H₆, C₂H₄, BH₃, H₂O₂, H₂S). --- */
  { id:'br2', f:'Br₂', zh:'溴', comp:2, ebeh:2, bond:2, tier:2, pairs:{sym:'Br', lone:3, bond:1} },
  { id:'i2', f:'I₂', zh:'碘', comp:2, ebeh:2, bond:2, tier:2, pairs:{sym:'I', lone:3, bond:1} },
  { id:'n2', f:'N₂', zh:'氮氣', comp:2, ebeh:2, bond:2, struct:'simplemol', tier:3, pairs:{sym:'N', lone:1, bond:3},
    trap:{ step:4, lone:0, bond:3, name:{ en:'A full shell means no lone pairs', zh:'填滿殼層就等於冇孤對' },
      en:'N₂ has no lone pairs because every outer electron is spent in the bonds.', zh:'共價鍵 — 冇孤對，因為所有最外層電子都共用咗。',
      why:{ en:'Each N starts with 5 outer electrons. Sharing three pairs completes the octet, which still leaves 1 lone pair on each N — not zero.',
            zh:'每個 N 本身有 5 粒最外層電子。共用 3 對之後達到八隅體，每個 N 仍然剩 1 對孤對，唔係零。' } },
    note:{ en:'N≡N is one triple bond: three shared pairs in the same region. It is shorter and much stronger than a single bond.',
           zh:'N≡N 係一條三鍵：同一區域內共用 3 對電子。它比單鍵更短、強得多。' } },
  { id:'c2h6', f:'C₂H₆', zh:'乙烷', comp:2, ebeh:2, bond:2, tier:3, pairs:{sym:'C', lone:0, bond:4},
    note:{ en:'Each C forms 4 bond pairs: one to the other C and three to H atoms. No lone pairs on carbon.',
           zh:'每個 C 都形成 4 對鍵對：一對連另一個 C，三對連 H。碳上面冇孤對。' } },
  { id:'c2h4', f:'C₂H₄', zh:'乙烯', comp:2, ebeh:2, bond:2, tier:3, pairs:{sym:'C', lone:0, bond:4},
    note:{ en:'Ethene has a C=C double bond. Each C still ends with 4 bond pairs and no lone pair.',
           zh:'乙烯有一條 C=C 雙鍵。每個 C 最後仍然有 4 對鍵對、冇孤對。' } },
  { id:'hf', f:'HF', zh:'氟化氫', comp:2, ebeh:2, bond:2, tier:2, pairs:{sym:'F', lone:3, bond:1} },
  { id:'hbr', f:'HBr', zh:'溴化氫', comp:2, ebeh:2, bond:2, tier:2, pairs:{sym:'Br', lone:3, bond:1} },
  { id:'hi', f:'HI', zh:'碘化氫', comp:2, ebeh:2, bond:2, tier:3, pairs:{sym:'I', lone:3, bond:1} },
  { id:'h2s', f:'H₂S', zh:'硫化氫', comp:2, ebeh:2, bond:2, tier:2, pairs:{sym:'S', lone:2, bond:2} },
  { id:'h2o2', f:'H₂O₂', zh:'過氧化氫', comp:2, ebeh:2, bond:2, tier:3, pairs:{sym:'O', lone:2, bond:2},
    note:{ en:'Each O has 2 bond pairs (one to H, one to the other O) and 2 lone pairs. The O–O single bond is what makes H₂O₂ different from water.',
           zh:'每個 O 有 2 對鍵對（一對連 H、一對連另一個 O）同 2 對孤對。正是這條 O–O 單鍵令 H₂O₂ 不同於水。' } },
  { id:'bh3', f:'BH₃', zh:'硼烷', comp:2, ebeh:2, bond:2, tier:3, pairs:{sym:'B', lone:0, bond:3},
    note:{ en:'Boron has only 3 outer electrons, so BH₃ has 3 bond pairs and a vacant orbital — like BF₃ it breaks the octet rule. Note: BH₃ does not exist as a monomer at room temperature; it dimerises to B₂H₆, and the monomer is used here only to show an electron-deficient molecule.',
           zh:'硼只有 3 粒最外層電子，所以 BH₃ 只有 3 對鍵對同一個空軌道 — 同 BF₃ 一樣不守八隅體規則。注意：BH₃ 常溫下只以二聚體 B₂H₆ 存在，這裡用單體示範缺電子分子。' } },

  /* --- metallic group: the rest of the brief's metal list. --- */
  { id:'k',  f:'K',  zh:'鉀', comp:3, ebeh:3, bond:3, tier:1,
    note:{ en:'Potassium loses its single outer electron, so the lattice is K⁺ ions in a sea of delocalised electrons. The attraction between the K⁺ ions and that sea is the metallic bond — there are no shared pairs anywhere in a metal.',
           zh:'鉀失去它唯一一粒外層電子，所以晶格是 K⁺ 離子浸在離域電子海中。K⁺ 離子與這片電子海之間的吸引力就是金屬鍵 —— 金屬裏完全沒有共用電子對。' } },
  { id:'ca', f:'Ca', zh:'鈣', comp:3, ebeh:3, bond:3, tier:1,
    note:{ en:'Calcium loses both outer electrons, so the lattice is Ca²⁺ ions in a sea of delocalised electrons. More electrons released per atom means a stronger attraction, which is why calcium melts at a higher temperature than potassium.',
           zh:'鈣失去兩粒外層電子，所以晶格是 Ca²⁺ 離子浸在離域電子海中。每粒原子放出更多電子代表吸引力更強，所以鈣的熔點比鉀高。' } },
  { id:'li', f:'Li', zh:'鋰', comp:3, ebeh:3, bond:3, tier:1,
    note:{ en:'Lithium loses its single outer electron, so the lattice is Li⁺ ions in a sea of delocalised electrons. Those delocalised electrons are free to move, which is why lithium conducts in the solid state.',
           zh:'鋰失去它唯一一粒外層電子，所以晶格是 Li⁺ 離子浸在離域電子海中。這些離域電子可以自由移動，所以鋰在固態時已能導電。' } },
  { id:'be', f:'Be', zh:'鈹', comp:3, ebeh:3, bond:3, tier:2,
    note:{ en:'Beryllium loses both outer electrons, so the lattice is Be²⁺ ions held by attraction to the delocalised electrons around them.',
           zh:'鈹失去兩粒外層電子，所以晶格是 Be²⁺ 離子，靠與周圍離域電子之間的吸引力結合。' } },
  { id:'sn', f:'Sn', zh:'錫', comp:3, ebeh:3, bond:3, tier:2,
    note:{ en:'Tin is a metal: a lattice of positive tin ions in a sea of delocalised electrons. The attraction between them is the metallic bond.',
           zh:'錫是金屬：正錫離子晶格浸在離域電子海中。它們之間的吸引力就是金屬鍵。' } },
  { id:'pb', f:'Pb', zh:'鉛', comp:3, ebeh:3, bond:3, tier:2,
    note:{ en:'Lead is a lattice of positive lead ions in a sea of delocalised electrons. Lead is soft and easily bent because layers of ions can slide without the attraction breaking.',
           zh:'鉛是正鉛離子晶格浸在離域電子海中。鉛軟而容易彎曲，因為離子層可以滑動而吸引力不會斷。' } },
  { id:'ag', f:'Ag', zh:'銀', comp:3, ebeh:3, bond:3, tier:2,
    note:{ en:'Silver is a lattice of positive silver ions in a sea of delocalised electrons. Silver conducts best of all metals because those delocalised electrons move very freely.',
           zh:'銀是正銀離子晶格浸在離域電子海中。銀是所有金屬中導電最好的，因為那些離域電子移動得非常自由。' } },
  { id:'hg', f:'Hg', zh:'汞', comp:3, ebeh:3, bond:3, tier:3,
    note:{ en:'Mercury is a metal even though it is liquid at room temperature: its atoms still release delocalised electrons, and the attraction between its positive ions and that sea is a metallic bond. It is simply a weak one, so the melting point is below room temperature.',
           zh:'汞雖然在常溫是液體，但仍然是金屬：它的原子一樣放出離域電子，正離子與這片電子海之間的吸引力就是金屬鍵。只是這股吸引力較弱，所以熔點低於室溫。' } },
  { id:'pt', f:'Pt', zh:'鉑', comp:3, ebeh:3, bond:3, tier:3,
    /* Platinum has two common ions, so the figure names both rather than
       drawing one of them as the only possibility. */
    metalFig:{ label:'Pt²⁺/Pt⁴⁺', charge:2,
      electrons:{ en:'Pt²⁺/Pt⁴⁺ — 2 or 4 delocalised electrons',
                  zh:'Pt²⁺/Pt⁴⁺ —— 2 或 4 粒離域電子' },
      caption:{ en:'Positive metal ions sit in a sea of delocalised electrons. Platinum forms Pt²⁺ and Pt⁴⁺, so the lattice can hold either kind of positive platinum ion in that sea.',
                zh:'正金屬離子浸喺離域電子海之中。鉑有 Pt²⁺ 同 Pt⁴⁺ 兩種離子，所以晶格入面兩種正鉑離子都有可能。' } },
    note:{ en:'Platinum is a lattice of positive platinum ions in a sea of delocalised electrons, and the attraction between them is the metallic bond. Its very high melting point reflects how strong that attraction is.',
           zh:'鉑是正鉑離子晶格浸在離域電子海中，它們之間的吸引力就是金屬鍵。它的熔點極高，反映這股吸引力很強。' } },
  { id:'mn', f:'Mn', zh:'錳', comp:3, ebeh:3, bond:3, tier:3,
    /* Manganese has three common ions, so the figure names all three rather
       than drawing one of them as the only possibility. */
    metalFig:{ label:'Mn²⁺/Mn³⁺/Mn⁴⁺', charge:2,
      electrons:{ en:'Mn²⁺/Mn³⁺/Mn⁴⁺ — 2, 3 or 4 delocalised electrons',
                  zh:'Mn²⁺/Mn³⁺/Mn⁴⁺ —— 2、3 或 4 粒離域電子' },
      caption:{ en:'Positive metal ions sit in a sea of delocalised electrons. Manganese forms Mn²⁺, Mn³⁺ and Mn⁴⁺, so the lattice can hold several kinds of positive manganese ion in that sea.',
                zh:'正金屬離子浸喺離域電子海之中。錳有 Mn²⁺、Mn³⁺ 同 Mn⁴⁺，所以晶格入面可以有好幾種正錳離子。' } },
    note:{ en:'Manganese is a metal: its atoms release outer electrons that become delocalised, leaving a lattice of positive ions held by electrostatic attraction to that sea of delocalised electrons.',
           zh:'錳是金屬：它的原子放出外層電子成為離域電子，剩下正離子晶格，靠與這片離域電子海之間的靜電吸引力結合。' } }
];

/* ---------- shared quiz option sets ----------
   The electron-behaviour question is asked of every compound, so its three
   answers live here instead of being written out in the view. They have to
   read as ONE parallel set: the list used to mix a gerund ("Delocalised
   electrons") with two noun phrases ("Electron transfer", "Electron
   sharing"), so the third option looked like it belonged to a different
   question. All three are noun phrases now, and the meaning of each is
   unchanged. */
const ELECTRON_BEHAVIOUR_OPTIONS = [
  { v: 1, en: 'Electron transfer', zh: '電子轉移 (electron transfer)' },
  { v: 2, en: 'Electron sharing', zh: '共用電子 (electron sharing)' },
  { v: 3, en: 'Electron delocalisation', zh: '電子離域 (electron delocalisation)' }
];
/* NH₄Cl is the one compound whose "transfer" answer is not a transfer at all:
   no electron moves from one atom to another, the lattice is held by the
   attraction between two ions. Its first option names that instead, and it is
   still a noun phrase, so the set stays parallel in shape. */
const NH4CL_ELECTRON_BEHAVIOUR_OPTIONS = [
  { v: 1, en: 'Attraction between NH₄⁺ and Cl⁻ ions', zh: 'NH₄⁺ 與 Cl⁻ 離子之間的吸引力 (ionic attraction)' },
  { v: 2, en: 'Electron sharing', zh: '共用電子 (electron sharing)' },
  { v: 3, en: 'Electron delocalisation', zh: '電子離域 (electron delocalisation)' }
];

/* ---------- dot-and-cross questions ----------
   atoms: {sym, x, y, r, charge, lonePairs, bondPairs}
   bonds: {a, b, pairs}
*/
const DOTCROSS = [
  { id:'dc-nacl', compound:'NaCl', type:'ionic', tier:1,
    atoms:[
      { sym:'Na', x:250, y:250, r:78, charge:1,  lonePairs:0, bondPairs:0 },
      { sym:'Cl', x:540, y:250, r:78, charge:-1, lonePairs:4, bondPairs:0 }
    ], bonds:[],
    hint:{ en:'Na loses its 1 outer electron → Na⁺ (third shell now empty, so 2,8). Cl gains 1 → Cl⁻ with 8 outer electrons (4 lone pairs).',
           zh:'Na 失去 1 粒最外層電子 → Na⁺（第三層清空，電子排布 2,8）。Cl 得到 1 粒 → Cl⁻，有 8 粒最外層電子（4 對孤對）。' } },

  { id:'dc-mgo', compound:'MgO', type:'ionic', tier:2,
    atoms:[
      { sym:'Mg', x:250, y:250, r:78, charge:2,  lonePairs:0, bondPairs:0 },
      { sym:'O',  x:540, y:250, r:78, charge:-2, lonePairs:4, bondPairs:0 }
    ], bonds:[],
    hint:{ en:'Mg loses 2 outer electrons → Mg²⁺. O gains 2 → O²⁻ with 8 outer electrons.',
           zh:'Mg 失去 2 粒最外層電子 → Mg²⁺。O 得到 2 粒 → O²⁻，有 8 粒最外層電子。' } },

  { id:'dc-h2', compound:'H₂', type:'covalent', tier:1,
    atoms:[
      { sym:'H', x:300, y:250, r:64, lonePairs:0, bondPairs:1 },
      { sym:'H', x:480, y:250, r:64, lonePairs:0, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:1}],
    hint:{ en:'Each H has 1 electron. They share one pair (1 dot + 1 cross) so each H has a full outer shell of 2.',
           zh:'每粒 H 有 1 粒電子。佢哋共用一對（1 點 + 1 叉），令每粒 H 都有 2 粒電子嘅完整最外層。' } },

  { id:'dc-cl2', compound:'Cl₂', type:'covalent', tier:2,
    atoms:[
      { sym:'Cl', x:250, y:250, r:78, lonePairs:3, bondPairs:1 },
      { sym:'Cl', x:540, y:250, r:78, lonePairs:3, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:1}],
    hint:{ en:'Each Cl has 7 outer electrons: 3 lone pairs plus 1 shared pair. Total 8 around each Cl.',
           zh:'每粒 Cl 有 7 粒最外層電子：3 對孤對加 1 對共用。每粒 Cl 周圍共 8 粒。' } },

  { id:'dc-hcl', compound:'HCl', type:'covalent', tier:2,
    atoms:[
      { sym:'H',  x:300, y:250, r:64, lonePairs:0, bondPairs:1 },
      { sym:'Cl', x:510, y:250, r:78, lonePairs:3, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:1}],
    hint:{ en:'H shares its 1 electron; Cl shares 1 of its 7. Cl keeps 3 lone pairs.',
           zh:'H 共用佢 1 粒電子；Cl 共用 7 粒中嘅 1 粒。Cl 保留 3 對孤對。' } },

  { id:'dc-h2o', compound:'H₂O', type:'covalent', tier:2,
    atoms:[
      { sym:'O', x:400, y:220, r:76, lonePairs:2, bondPairs:2 },
      { sym:'H', x:230, y:340, r:58, lonePairs:0, bondPairs:1 },
      { sym:'H', x:570, y:340, r:58, lonePairs:0, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:1},{a:0,b:2,pairs:1}],
    hint:{ en:'O has 6 outer electrons: 2 lone pairs + 2 bond pairs (one to each H). Each H shares 1 pair.',
           zh:'O 有 6 粒最外層電子：2 對孤對 + 2 對鍵對（各連一粒 H）。每粒 H 共用 1 對。' } },

  { id:'dc-nh3', compound:'NH₃', type:'covalent', tier:3,
    atoms:[
      { sym:'N', x:400, y:210, r:76, lonePairs:1, bondPairs:3 },
      { sym:'H', x:220, y:330, r:56, lonePairs:0, bondPairs:1 },
      { sym:'H', x:580, y:330, r:56, lonePairs:0, bondPairs:1 },
      { sym:'H', x:400, y:400, r:56, lonePairs:0, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:1},{a:0,b:2,pairs:1},{a:0,b:3,pairs:1}],
    hint:{ en:'N has 5 outer electrons: 3 bond pairs + 1 lone pair. Only the bond pairs are shared.',
           zh:'N 有 5 粒最外層電子：3 對鍵對 + 1 對孤對。只有鍵對係共用。' } },

  { id:'dc-ch4', compound:'CH₄', type:'covalent', tier:3,
    atoms:[
      { sym:'C', x:400, y:220, r:74, lonePairs:0, bondPairs:4 },
      { sym:'H', x:240, y:200, r:54, lonePairs:0, bondPairs:1 },
      { sym:'H', x:560, y:200, r:54, lonePairs:0, bondPairs:1 },
      { sym:'H', x:250, y:370, r:54, lonePairs:0, bondPairs:1 },
      { sym:'H', x:550, y:370, r:54, lonePairs:0, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:1},{a:0,b:2,pairs:1},{a:0,b:3,pairs:1},{a:0,b:4,pairs:1}],
    hint:{ en:'C has 4 outer electrons and forms 4 bond pairs with 4 H atoms — no lone pairs on C.',
           zh:'C 有 4 粒最外層電子，同 4 粒 H 形成 4 對鍵對 — C 上面冇孤對。' } },

  /* --- second chemistry pass: the cases the first eight could not teach.
     Multi-ion formulae (2 Na⁺ to 1 O²⁻, 1 Ca²⁺ to 2 Cl⁻, 3 Mg²⁺ to
     2 N³⁻) force a genuine charge balance; the covalent ones carry
     double and triple bonds and real lone pairs, so "shared pairs
     only" stops working as a shortcut. --- */

  { id:'dc-na2o', compound:'Na₂O', type:'ionic', tier:2,
    atoms:[
      { sym:'Na', x:170, y:250, r:72, charge:1,  lonePairs:0, bondPairs:0 },
      { sym:'Na', x:340, y:250, r:72, charge:1,  lonePairs:0, bondPairs:0 },
      { sym:'O',  x:610, y:250, r:80, charge:-2, lonePairs:4, bondPairs:0 }
    ], bonds:[],
    hint:{ en:'Two Na atoms each lose 1 electron, giving 2 × Na⁺. O gains those 2 electrons to become O²⁻, which leaves 4 lone pairs. 2 × (+1) + (−2) = 0.',
           zh:'兩粒 Na 各失 1 粒電子，得 2 × Na⁺。O 得到這 2 粒電子變成 O²⁻，就剩下 4 對孤對。2 × (+1) + (−2) = 0。' } },

  { id:'dc-cacl2', compound:'CaCl₂', type:'ionic', tier:2,
    atoms:[
      { sym:'Ca', x:400, y:250, r:82, charge:2,  lonePairs:0, bondPairs:0 },
      { sym:'Cl', x:190, y:250, r:74, charge:-1, lonePairs:4, bondPairs:0 },
      { sym:'Cl', x:620, y:250, r:74, charge:-1, lonePairs:4, bondPairs:0 }
    ], bonds:[],
    hint:{ en:'Ca loses 2 electrons and each Cl gains exactly 1, so you need 2 × Cl⁻ for one Ca²⁺. Every Cl⁻ still has 4 lone pairs.',
           zh:'Ca 失 2 粒電子，每粒 Cl 只得 1 粒，所以一粒 Ca²⁺ 要配 2 × Cl⁻。每粒 Cl⁻ 仍然有 4 對孤對。' } },

  { id:'dc-mg3n2', compound:'Mg₃N₂', type:'ionic', tier:3,
    atoms:[
      { sym:'Mg', x:100, y:250, r:66, charge:2, lonePairs:0, bondPairs:0 },
      { sym:'Mg', x:250, y:250, r:66, charge:2, lonePairs:0, bondPairs:0 },
      { sym:'Mg', x:400, y:250, r:66, charge:2, lonePairs:0, bondPairs:0 },
      { sym:'N',  x:530, y:250, r:60, charge:-3, lonePairs:4, bondPairs:0 },
      { sym:'N',  x:790, y:250, r:60, charge:-3, lonePairs:4, bondPairs:0 }
    ], bonds:[],
    hint:{ en:'This is the hardest charge balance in the course: 3 × Mg²⁺ gives +6, so each N must be N³⁻ to reach −6. Nitrogen gains 3 electrons, so it keeps 4 lone pairs.',
           zh:'這是課程裡最難的電荷平衡：3 × Mg²⁺ 共 +6，所以每粒 N 必須是 N³⁻ 才能達 −6。N 得 3 粒電子，保留 4 對孤對。' } },

  { id:'dc-n2', compound:'N₂', type:'covalent', tier:3,
    atoms:[
      { sym:'N', x:300, y:250, r:78, lonePairs:1, bondPairs:3 },
      { sym:'N', x:520, y:250, r:78, lonePairs:1, bondPairs:3 }
    ], bonds:[{a:0,b:1,pairs:3}],
    hint:{ en:'Each N has 5 outer electrons: 3 are shared to make a triple bond, the other 2 stay as one lone pair. Never forget the lone pair — N₂ has one on each atom.',
           zh:'每粒 N 有 5 粒最外層電子：3 粒共用形成三鍵，剩下 2 粒成一對孤對。千萬別忘記孤對 — N₂ 兩粒 N 各有一對。' } },

  { id:'dc-co2', compound:'CO₂', type:'covalent', tier:3,
    atoms:[
      { sym:'C', x:400, y:250, r:74, lonePairs:0, bondPairs:4 },
      { sym:'O', x:180, y:250, r:78, lonePairs:2, bondPairs:2 },
      { sym:'O', x:620, y:250, r:78, lonePairs:2, bondPairs:2 }
    ], bonds:[{a:0,b:1,pairs:2},{a:0,b:2,pairs:2}],
    hint:{ en:'CO₂ is not two single bonds: each C=O is a double bond, so C shares 4 pairs in total. Each O also keeps 2 lone pairs.',
           zh:'CO₂ 不是兩條單鍵：每個 C=O 都是雙鍵，所以 C 共共用 4 對。每粒 O 另外保留 2 對孤對。' } },

  { id:'dc-c2h4', compound:'C₂H₄', type:'covalent', tier:3,
    atoms:[
      { sym:'C', x:330, y:250, r:72, lonePairs:0, bondPairs:4 },
      { sym:'C', x:490, y:250, r:72, lonePairs:0, bondPairs:4 },
      { sym:'H', x:200, y:150, r:50, lonePairs:0, bondPairs:1 },
      { sym:'H', x:200, y:350, r:50, lonePairs:0, bondPairs:1 },
      { sym:'H', x:620, y:150, r:50, lonePairs:0, bondPairs:1 },
      { sym:'H', x:620, y:350, r:50, lonePairs:0, bondPairs:1 }
    ], bonds:[{a:0,b:1,pairs:2},{a:0,b:2,pairs:1},{a:0,b:3,pairs:1},{a:1,b:4,pairs:1},{a:1,b:5,pairs:1}],
    hint:{ en:'Ethene has a C=C double bond: 2 shared pairs between the two carbons. Each carbon also shares 1 pair with each of its 2 H atoms, so each C has 4 bond pairs and no lone pair.',
           zh:'乙烯有 C=C 雙鍵：兩粒 C 之間共用 2 對。每粒 C 另外同它的 2 粒 H 各共用 1 對，所以每粒 C 都有 4 對鍵對、冇孤對。' } },

  { id:'dc-so2', compound:'SO₂', type:'covalent', tier:3,
    atoms:[
      { sym:'S', x:400, y:230, r:80, lonePairs:1, bondPairs:4 },
      { sym:'O', x:200, y:330, r:78, lonePairs:2, bondPairs:2 },
      { sym:'O', x:600, y:330, r:78, lonePairs:2, bondPairs:2 }
    ], bonds:[{a:0,b:1,pairs:2},{a:0,b:2,pairs:2}],
    hint:{ en:'S has 6 outer electrons: 4 are shared in two S=O double bonds, leaving 1 lone pair on S. Each O keeps 2 lone pairs. This is the expanded-octet (10-electron) Lewis model - sulfur is a period-3 sulfur atom, so it can spread its outer electrons over more than eight - and it is the representation this game uses for SO₂; some courses draw the octet-respecting resonance representation instead — one S=O double bond and one S–O single bond with the charges shown — but both describe the same molecule.',
           zh:'S 有 6 粒最外層電子：4 粒在兩條 S=O 雙鍵裡共用，S 上剩 1 對孤對。每粒 O 保留 2 對孤對。呢個係擴大八隅體（10 粒電子）嘅 Lewis 模型，亦係本遊戲畫 SO₂ 採用嘅表示法；有啲課程會改用符合八隅體嘅共振表示法 —— 一條 S=O 雙鍵加一條 S–O 單鍵並標明電荷 —— 但兩者講緊同一個分子。' } }
];

/* ---------- glossary ---------- */
const GLOSSARY = [
  { id:'ionic', en:'Ionic bond', zh:'離子鍵',
    /* Doubly-charged and ammonium compounds do not fit "metal to non-metal",
       and the game itself asks about NH₄Cl, so the definition has to admit the
       exception instead of contradicting the lesson. */
    def:{ en:'The electrostatic attraction between oppositely charged ions. It is usually formed by transfer of electrons from a metal to a non-metal, but not always: in NH₄Cl the bonds inside NH₄⁺ are covalent, and it is the attraction between NH₄⁺ and Cl⁻ ions that holds the lattice together.',
          zh:'帶相反電荷離子之間的靜電吸引力。通常由金屬把電子轉移給非金屬而形成，但不一定：NH₄Cl 中 NH₄⁺ 內部是共價鍵，整個晶格靠 NH₄⁺ 與 Cl⁻ 離子之間的靜電吸引力綁住。' } },
  { id:'covalent', en:'Covalent bond', zh:'共價鍵',
    def:{ en:'A bond formed when two atoms share one or more pairs of electrons.',
          zh:'兩粒原子共用一對或多對電子而形成的鍵。' } },
  { id:'metallic', en:'Metallic bond', zh:'金屬鍵',
    def:{ en:'The attraction between a lattice of positive metal ions and a sea of delocalised electrons.',
          zh:'正金屬離子晶格與離域電子海之間的吸引力。' } },
  { id:'delocalised', en:'Delocalised electron', zh:'離域電子',
    def:{ en:'An electron that is not tied to one atom but can move through a structure — this is why metals conduct.',
          zh:'不受單一原子束縛、可在結構中移動的電子 — 金屬之所以導電的原因。' } },
  { id:'cation', en:'Cation', zh:'陽離子',
    def:{ en:'A positively charged ion formed when an atom LOSES electrons, e.g. Na → Na⁺ + e⁻',
          zh:'原子失去電子後形成的帶正電離子。例：Na → Na⁺ + e⁻' } },
  { id:'anion', en:'Anion', zh:'陰離子',
    def:{ en:'A negatively charged ion formed when an atom GAINS electrons, e.g. Cl + e⁻ → Cl⁻',
          zh:'原子得到電子後形成的帶負電離子。例：Cl + e⁻ → Cl⁻' } },
  { id:'lone', en:'Lone pair', zh:'孤對電子',
    def:{ en:'A pair of outer-shell electrons that belongs to one atom only and is NOT shared in a bond.',
          zh:'只屬於一粒原子、並無參與成鍵共用的最外層電子對。' } },
  { id:'bondpair', en:'Bond pair', zh:'鍵對',
    def:{ en:'A pair of electrons shared between two atoms, forming a covalent bond.',
          zh:'兩粒原子之間共用、形成共價鍵的一對電子。' } },
  { id:'octet', en:'Octet rule', zh:'八隅體規則',
    def:{ en:'Atoms tend to gain, lose or share electrons to have 8 electrons in their outer shell (2 for hydrogen).',
          zh:'原子傾向透過得失或共用電子，使最外層有 8 粒電子（氫為 2 粒）。' } },
  { id:'electrostatic', en:'Electrostatic attraction', zh:'靜電吸引',
    def:{ en:'The force of attraction between particles with opposite electrical charges.',
          zh:'帶相反電荷粒子之間的吸引力。' } },
  { id:'lattice', en:'Giant ionic lattice', zh:'巨型離子晶格',
    def:{ en:'A huge 3-D arrangement of alternating positive and negative ions, e.g. in solid NaCl.',
          zh:'正負離子交替排列而成的巨大三維結構，例如固態 NaCl。' } },
  { id:'simplemol', en:'Simple molecular', zh:'簡單分子',
    def:{ en:'A substance made of small, separate molecules. The weak forces holding it together act between the molecules, not inside them, so it has a low melting point.',
          zh:'由小分子組成、分子間只有微弱作用力的物質 — 熔點低。' } },
  { id:'giantcov', en:'Giant covalent structure', zh:'巨型共價結構',
    def:{ en:'A huge 3-D network of atoms joined by covalent bonds, e.g. diamond — very high melting point.',
          zh:'原子以共價鍵連成巨大三維網絡，例如鑽石 — 熔點極高。' } },
  { id:'dotcross', en:'Dot-and-cross diagram', zh:'點叉圖',
    def:{ en:'A diagram showing ONLY the outer-shell electrons of each atom, using dots for one atom and crosses for the other atom.',
          zh:'只顯示每粒原子最外層電子的圖，用點代表一方原子、叉代表另一方。' } }
];

/* ---------- interaction nodes ----------
   type: npc | chest | crystal
   main: counts toward the 9 main objectives
*/
const NODES = [
  /* n1 sits 17 m from spawn on purpose. A tester walking at 2.2 m/s measured
     38 m and 61 m to the first two stops, which is 17-28 s of holding W before
     any chemistry happens - long enough to decide the game is a walking
     simulator. The first stop has to be visible from where the lesson ends. */
  { id:'n1', type:'npc',     zone:'A', x:0, z:-17, compound:'nacl', main:1, label:{en:'Ion Sage', zh:'離子賢者'} },
  { id:'n2', type:'chest',   zone:'A', x:-40, z:-40, dc:'dc-nacl', main:1, label:{en:'Salt Chest', zh:'鹽之寶箱'} },
  { id:'n3', type:'npc',     zone:'B', x: 18, z:-18, compound:'h2',   main:1, label:{en:'Gas Spirit', zh:'氣體精靈'} },
  { id:'n4', type:'npc',     zone:'C', x:-20, z: 16, compound:'fe',   main:1, label:{en:'Forge Keeper', zh:'鍛造守護者'} },
  { id:'n5', type:'npc',     zone:'B', x: 45, z:-35, compound:'h2o',  main:1, label:{en:'Water Nymph', zh:'水之精靈'} },
  { id:'n6', type:'chest',   zone:'B', x: 60, z:-55, dc:'dc-hcl',     main:1, label:{en:'Acid Chest', zh:'酸之寶箱'} },
  { id:'n7', type:'npc',     zone:'B', x: 75, z:-30, compound:'co2',  main:1, label:{en:'Air Wanderer', zh:'空氣旅人'} },
  { id:'n8', type:'chest',   zone:'D', x: 55, z: 55, dc:'dc-ch4',     main:1, label:{en:'Methane Chest', zh:'甲烷寶箱'} },
  { id:'n9', type:'npc',     zone:'D', x: 75, z: 70, compound:'bf3',  main:1, label:{en:'Crystal Scholar', zh:'水晶學者'} },

  { id:'s1', type:'npc',     zone:'A', x:-52, z:-72, compound:'na2o', main:0, label:{en:'Oxide Hermit', zh:'氧化物隱士'} },
  { id:'s2', type:'npc',     zone:'A', x:-84, z:-96, compound:'mgcl2',main:0, label:{en:'Salt Miner', zh:'鹽礦工'} },
  { id:'s3', type:'chest',   zone:'A', x:-80, z:-72, dc:'dc-mgo',     main:0, label:{en:'Magnesia Chest', zh:'鎂之寶箱'} },
  { id:'s4', type:'npc',     zone:'B', x: 52, z:-72, compound:'cl2',  main:0, label:{en:'Green Mist', zh:'綠霧'} },
  { id:'s5', type:'chest',   zone:'B', x: 28, z:-62, dc:'dc-h2o',     main:0, label:{en:'Rain Chest', zh:'雨之寶箱'} },
  { id:'s6', type:'npc',     zone:'C', x:-50, z: 45, compound:'cu',   main:0, label:{en:'Copper Smith', zh:'銅匠'} },
  { id:'s7', type:'npc',     zone:'C', x:-78, z: 78, compound:'al',   main:0, label:{en:'Light Metal', zh:'輕金屬'} },
  { id:'s8', type:'chest',   zone:'D', x: 40, z: 82, dc:'dc-nh3',     main:0, label:{en:'Ammonia Chest', zh:'氨之寶箱'} },
  { id:'s9', type:'npc',     zone:'D', x: 88, z: 88, compound:'nh4cl',main:0, label:{en:'Puzzle Voice', zh:'謎之聲'} },

  { id:'s10',type:'npc',     zone:'B', x: 34, z:-48, compound:'o2',     main:0, label:{en:'Twin Breath', zh:'雙息'} },
  { id:'s11',type:'npc',     zone:'A', x:-70, z:-58, compound:'nh3',    main:0, label:{en:'Sharp Wind', zh:'刺風'} },
  { id:'s12',type:'npc',     zone:'C', x:-92, z: 62, compound:'diamond',main:0, label:{en:'Hard Gem', zh:'硬寶石'} },
  { id:'s13',type:'npc',     zone:'D', x: 66, z: 78, compound:'c60',    main:0, label:{en:'Round Cage', zh:'圓籠'} },

  /* --- second field pass: the nine formulae the F4E brief lists that had no
         node, so they could never be met in play. Spread across all four
         zones, one per short walk, so coverage grows without lengthening the
         guided path (the nine mains are untouched). --- */
  { id:'s14',type:'npc',     zone:'A', x:-96, z:-44, compound:'zn',      main:0, label:{en:'Galvaniser', zh:'鍍鋅匠'} },
  { id:'s15',type:'chest',   zone:'A', x:-34, z:-16, dc:'dc-cl2',        main:0, label:{en:'Bleach Chest', zh:'漂白寶箱'} },
  { id:'s16',type:'npc',     zone:'B', x: 84, z:-84, compound:'so2',     main:0, label:{en:'Sulphur Haze', zh:'硫霧'} },
  { id:'s17',type:'npc',     zone:'B', x: 12, z:-84, compound:'ph3',     main:0, label:{en:'Marsh Lantern', zh:'沼燈'} },
  { id:'s18',type:'npc',     zone:'C', x:-56, z: 84, compound:'graphite',main:0, label:{en:'Soft Vein', zh:'軟礦脈'} },
  { id:'s19',type:'npc',     zone:'C', x:-96, z: 24, compound:'mg3n2',   main:0, label:{en:'Nitride Kiln', zh:'氮化窯'} },
  { id:'s20',type:'chest',   zone:'C', x:-30, z: 62, dc:'dc-h2',         main:0, label:{en:'Lift Chest', zh:'升空寶箱'} },
  { id:'s21',type:'npc',     zone:'D', x: 92, z: 30, compound:'cao',     main:0, label:{en:'Lime Burner', zh:'石灰匠'} },
  { id:'s22',type:'npc',     zone:'D', x: 22, z: 92, compound:'bcl3',    main:0, label:{en:'Fuming Flask', zh:'發煙瓶'} },
  { id:'s23',type:'npc',     zone:'D', x: 96, z: 96, compound:'au',      main:0, label:{en:'Gilded Vault', zh:'鎏金庫'} },
  { id:'s24',type:'npc',     zone:'C', x:-20, z: 24, compound:'na',      main:0, label:{en:'Sodium Cellar', zh:'鈉窖'} },


  /* --- third field pass: every remaining formula the F4E brief lists.
         The brief names 63 formulae; after the first two passes 41 of
         them still had no node at all, so a player could never meet
         them.  All optional side content (main:0) so the nine-stop
         guided path keeps its 6-10 minute length. --- */
  { id:'s25',type:'npc',     zone:'A', x:-108, z:-22, compound:'naf', main:0, label:{en:'Fluoride Font', zh:'氟泉'} },
  { id:'s26',type:'npc',     zone:'A', x:-70, z:-110, compound:'nabr', main:0, label:{en:'Bromide Tide', zh:'溴潮'} },
  { id:'s27',type:'npc',     zone:'A', x:-112, z:-66, compound:'nai', main:0, label:{en:'Iodide Lamp', zh:'碘燈'} },
  { id:'s28',type:'npc',     zone:'A', x:-140, z:-30, compound:'kcl', main:0, label:{en:'Potash Pillar', zh:'鉀鹽柱'} },
  { id:'s29',type:'npc',     zone:'A', x:-166, z:-104, compound:'kf', main:0, label:{en:'Fluorine Crucible', zh:'氟坩堝'} },
  { id:'s30',type:'npc',     zone:'A', x:-152, z:-72, compound:'kbr', main:0, label:{en:'Bromine Vault', zh:'溴庫'} },
  { id:'s31',type:'npc',     zone:'A', x:-36, z:-110, compound:'ki', main:0, label:{en:'Iodide Shrine', zh:'碘祠'} },
  { id:'s32',type:'npc',     zone:'A', x:-88, z:-140, compound:'mgs', main:0, label:{en:'Sulphide Pit', zh:'硫化物坑'} },
  { id:'s33',type:'npc',     zone:'A', x:-140, z:-140, compound:'caf2', main:0, label:{en:'Fluorspar Glow', zh:'螢石光'} },
  { id:'s34',type:'npc',     zone:'A', x:-30, z:-78, compound:'mgo', main:0, label:{en:'Magnesia Beacon', zh:'鎂光燈塔'} },
  { id:'s35',type:'npc',     zone:'A', x:-170, z:-20, compound:'ch4', main:0, label:{en:'Marsh Flame', zh:'沼氣焰'} },
  { id:'s36',type:'npc',     zone:'B', x:30, z:-120, compound:'br2', main:0, label:{en:'Red Vapour', zh:'紅氣'} },
  { id:'s37',type:'npc',     zone:'B', x:54, z:-148, compound:'i2', main:0, label:{en:'Violet Shard', zh:'紫晶片'} },
  { id:'s38',type:'npc',     zone:'B', x:8, z:-146, compound:'n2', main:0, label:{en:'Still Air', zh:'靜氣'} },
  { id:'s39',type:'npc',     zone:'B', x:118, z:-38, compound:'c2h6', main:0, label:{en:'Lamp Fuel', zh:'燈油'} },
  { id:'s40',type:'npc',     zone:'B', x:148, z:-72, compound:'c2h4', main:0, label:{en:'Ripening Wind', zh:'催熟風'} },
  { id:'s41',type:'npc',     zone:'B', x:150, z:-18, compound:'hf', main:0, label:{en:'Acid Etch', zh:'酸蝕'} },
  /* HBr and HI are hydrobromic / hydroiodic acid, NOT bromic (HBrO₃) or iodic
     (HIO₃) acid — the old labels named a different compound from the one the
     node teaches. */
  { id:'s42',type:'npc',     zone:'B', x:96, z:-142, compound:'hbr', main:0, label:{en:'Hydrobromic Acid', zh:'氫溴酸'} },
  { id:'s43',type:'npc',     zone:'B', x:148, z:-116, compound:'hi', main:0, label:{en:'Hydroiodic Acid', zh:'氫碘酸'} },
  { id:'s44',type:'npc',     zone:'B', x:16, z:-108, compound:'h2s', main:0, label:{en:'Rotten Spring', zh:'臭泉'} },
  { id:'s45',type:'npc',     zone:'B', x:128, z:-100, compound:'h2o2', main:0, label:{en:'Bleach Drop', zh:'漂白滴'} },
  { id:'s46',type:'npc',     zone:'B', x:62, z:-112, compound:'bh3', main:0, label:{en:'Boron Spark', zh:'硼火花'} },
  { id:'s47',type:'npc',     zone:'B', x:100, z:-60, compound:'hcl', main:0, label:{en:'Acid Mist', zh:'酸霧'} },
  { id:'s48',type:'npc',     zone:'C', x:-130, z:40, compound:'na2s', main:0, label:{en:'Sulphide Vein', zh:'硫脈'} },
  { id:'s49',type:'npc',     zone:'C', x:-150, z:80, compound:'k2o', main:0, label:{en:'Potash Ember', zh:'鉀餘燼'} },
  { id:'s50',type:'npc',     zone:'C', x:-110, z:110, compound:'k2s', main:0, label:{en:'Sulphur Kiln', zh:'硫窯'} },
  { id:'s51',type:'npc',     zone:'C', x:-40, z:130, compound:'k', main:0, label:{en:'Potassium Cell', zh:'鉀電池'} },
  { id:'s52',type:'npc',     zone:'C', x:-90, z:150, compound:'ca', main:0, label:{en:'Lime Cellar', zh:'鈣窖'} },
  { id:'s53',type:'npc',     zone:'C', x:-10, z:80, compound:'li', main:0, label:{en:'Battery Shrine', zh:'鋰祠'} },
  { id:'s54',type:'npc',     zone:'C', x:-30, z:150, compound:'be', main:0, label:{en:'Light Gate', zh:'輕門'} },
  { id:'s55',type:'npc',     zone:'C', x:-140, z:20, compound:'sn', main:0, label:{en:'Tin Foundry', zh:'錫鑄坊'} },
  { id:'s56',type:'npc',     zone:'D', x:10, z:128, compound:'pb', main:0, label:{en:'Lead Weight', zh:'鉛錘'} },
  { id:'s57',type:'npc',     zone:'D', x:40, z:130, compound:'cacl2', main:0, label:{en:'Brine Works', zh:'鹽水坊'} },
  { id:'s58',type:'npc',     zone:'D', x:80, z:140, compound:'cabr2', main:0, label:{en:'Calcium Bromide Well', zh:'鈣溴井'} },
  { id:'s59',type:'npc',     zone:'D', x:120, z:100, compound:'cai2', main:0, label:{en:'Iodide Spring', zh:'碘泉'} },
  /* CaS is calcium sulphide, not gypsum (that is CaSO₄·2H₂O). */
  { id:'s60',type:'npc',     zone:'D', x:140, z:60, compound:'cas', main:0, label:{en:'Calcium Sulphide Kiln', zh:'硫化鈣窯'} },
  { id:'s61',type:'npc',     zone:'D', x:150, z:20, compound:'ag', main:0, label:{en:'Silver Hall', zh:'銀廳'} },
  { id:'s62',type:'npc',     zone:'D', x:130, z:150, compound:'hg', main:0, label:{en:'Quicksilver Pool', zh:'水銀池'} },
  { id:'s63',type:'npc',     zone:'D', x:58, z:160, compound:'pt', main:0, label:{en:'Platinum Altar', zh:'鉑祭壇'} },
  { id:'s64',type:'npc',     zone:'D', x:100, z:168, compound:'mn', main:0, label:{en:'Manganese Forge', zh:'錳鍛'} },
  { id:'s65',type:'npc',     zone:'D', x:170, z:100, compound:'mg', main:0, label:{en:'Magnesium Forge', zh:'鎂鍛'} },

  /* --- dot-and-cross chests for the harder cases: multi-ion
         formulae, double and triple bonds, and lone pairs. --- */
  { id:'s66',type:'chest',   zone:'B', x:44, z:-136, dc:'dc-n2', main:0, label:{en:'Nitrogen Chest', zh:'氮氣箱'} },
  { id:'s67',type:'chest',   zone:'B', x:112, z:-150, dc:'dc-co2', main:0, label:{en:'Dry Ice Chest', zh:'乾冰箱'} },
  { id:'s68',type:'chest',   zone:'B', x:78, z:-126, dc:'dc-c2h4', main:0, label:{en:'Ethene Chest', zh:'乙烯箱'} },
  { id:'s69',type:'chest',   zone:'C', x:-60, z:120, dc:'dc-na2o', main:0, label:{en:'Sodium Oxide Chest', zh:'氧化鈉箱'} },
  { id:'s70',type:'chest',   zone:'C', x:-160, z:46, dc:'dc-cacl2', main:0, label:{en:'Brine Chest', zh:'鹽水箱'} },
  { id:'s71',type:'chest',   zone:'D', x:104, z:132, dc:'dc-mg3n2', main:0, label:{en:'Nitride Chest', zh:'氮化箱'} },
  { id:'s72',type:'chest',   zone:'D', x:156, z:78, dc:'dc-so2', main:0, label:{en:'Sulphur Dioxide Chest', zh:'二氧化硫箱'} },

  { id:'g1', type:'guild', zone:'A', x: 11, z:-17, ir:7.5, colliderR:4.6, main:0, label:{en:"Adventurers' Guild", zh:'冒險者公會'} },
  { id:'sh1',type:'shop',  zone:'A', x:-10, z:-18, ir:6.5, colliderR:3.4, main:0, label:{en:'Chem Supply Shop', zh:'化學商店'} },

  { id:'c1', type:'crystal', zone:'A', x:-58, z:-34, term:'cation',      main:0 },
  { id:'c2', type:'crystal', zone:'B', x: 48, z:-76, term:'covalent',    main:0 },
  { id:'c3', type:'crystal', zone:'C', x:-72, z: 58, term:'delocalised', main:0 },
  { id:'c4', type:'crystal', zone:'D', x: 48, z: 86, term:'octet',       main:0 },
  { id:'c5', type:'crystal', zone:'B', x: 80, z:-62, term:'lone',        main:0 },
  { id:'c6', type:'crystal', zone:'D', x: 86, z: 58, term:'giantcov',    main:0 }
];

/* ---------- teleport waypoints ----------
   Placed on the existing travel route (plaza → ionic west → forest east
   → metal pass → crystal cavern) so fast travel removes backtracking
   instead of skipping content.  `start:1` = already active at spawn.
*/
const WAYPOINTS = [
  { id:'wp0', zone:'A', x:   7, z: -11, start:1, name:{ en:'Windvale Gate',   zh:'風谷鎮城門' } },
  { id:'wp1', zone:'A', x: -46, z: -28,           name:{ en:'Saltwatch Post',  zh:'鹽晶哨站' } },
  { id:'wp2', zone:'B', x:  30, z: -30,           name:{ en:'Forest Gate',     zh:'森林入口' } },
  { id:'wp3', zone:'B', x:  68, z: -50,           name:{ en:'Deep Grove',      zh:'密林深處' } },
  { id:'wp4', zone:'C', x: -38, z:  34,           name:{ en:'Forge Pass',      zh:'鍛造隘口' } },
  { id:'wp5', zone:'D', x:  44, z:  42,           name:{ en:'Cavern Mouth',    zh:'晶洞入口' } },
  { id:'wp6', zone:'D', x:  84, z:  66,           name:{ en:'Deep Altar',      zh:'深晶祭壇' } }
];

const MAIN_TOTAL = NODES.filter(n => n.main).length;

/* ============================================================
   COMBAT / REWARD LOOP DATA
   Original designs inspired by action RPGs; no copied characters,
   art or story. All names and models are bespoke to Bond Quest.
   ============================================================ */

/* Weapons. cost/gold = shop price; scoreReq = score gate to buy.
   damage = per-hit; reach = attack radius; rate = min seconds between hits;
   anim = attack animation style consumed by world.js. */
const WEAPONS = [
  { id:'sword',   name:'Bond Blade',      type:'sword',  zhName:'鍵刃', zhType:'單手劍', damage:12, reach:3.4, rate:0.36, anim:'slash',   color:0xdfeaf2, glow:0x8ff0c8, gold:0,   scoreReq:0,   quest:null,  desc:'A balanced one-handed blade. Fast, reliable, easy to combo.', zhDesc:'平衡的單手劍，快、穩定、易連招。' },
  { id:'great',   name:'Ion Cleaver',     type:'great',  zhName:'離子巨劈', zhType:'雙手巨劍', damage:26, reach:4.0, rate:0.72, anim:'heavy',   color:0xc9d6e4, glow:0xffc85f, gold:120, scoreReq:40,  quest:'n4',  desc:'Heavy two-handed edge. Slow but hits hard with a wide arc. Forged only after the Forge Keeper\'s metal remembers.', zhDesc:'重型雙手刃，慢但範圍大打擊力強。要在鍛造守護者喚醒金屬之後才鍛得出來。' },
  { id:'staff',   name:'Orb Staff',       type:'staff',  zhName:'軌域法杖', zhType:'法杖', damage:16, reach:6.2, rate:0.52, anim:'cast',    color:0xb9a7f0, glow:0x7fd8ff, gold:180, scoreReq:80,  quest:'n4',  desc:'Channels orbital energy. Long range and a radiant burst. Unlocked by the Forge Keeper\'s gratitude.', zhDesc:'引導軌域能量，長距離加上爆發光芒。鍛造守護者答謝你之後才開放。' },
  { id:'bows',    name:'Electron Bow',    type:'bow',    zhName:'電子弓', zhType:'弓', damage:10, reach:9.0, rate:0.30, anim:'shoot',   color:0xe8d9a8, glow:0xffe08a, gold:220, scoreReq:120, quest:null,  desc:'Fires electron bolts from afar. Rapid and precise.', zhDesc:'遠距離射出電子箭，又快又準。' },
  { id:'daggers', name:'Twin Sigils',     type:'daggers',zhName:'雙符匕首', zhType:'匕首', damage:8,  reach:2.8, rate:0.20, anim:'flurry',  color:0xf0c8d8, glow:0xff8fc8, gold:260, scoreReq:180, quest:null,  desc:'Paired blades for a blur of rapid strikes.', zhDesc:'一對匕首，快得連成一片殘影。' },
  { id:'lance',   name:'Ion Lance',       type:'spear',  zhName:'離子長槍', zhType:'長槍', damage:18, reach:5.4, rate:0.44, anim:'thrust',  color:0xcdeeff, glow:0x7fd8ff, gold:150, scoreReq:60,  quest:'n4',  desc:'A long ion-tipped spear. Strikes from a step further out than any blade.', zhDesc:'離子槍尖的長矛，比任何劍都遠一步就刺到。' },
  { id:'scythe',  name:'Bond Scythe',     type:'scythe', zhName:'鍵鐮', zhType:'鐮刀', damage:24, reach:4.8, rate:0.66, anim:'sweep',   color:0xe6d4ff, glow:0xc07fe8, gold:340, scoreReq:240, quest:null,  desc:'A crescent of bonded light. Wide sweeps catch several enemies at once.', zhDesc:'一彎鍵結之光，大範圍橫掃可以一次掃中幾隻敵人。' }
];

/* Playable characters. role affects stats; scoreReq gates shop unlock;
   skin variants are cosmetic outfits purchasable with gold. */
const CHARACTERS = [
  { id:'lyra',   name:'Elara',      gender:'female', role:'Adventurer',    color:0x343a4d, hair:0x5a3828, speed:1.00, bonus:0,    scoreReq:0,   rarity:4, element:'ember',combatRole:'damage', weapon:'sword',  desc:'A seasoned road-worn adventurer with balanced speed and power.', zh:{ role:'冒險者', desc:'走遍大道的老練冒險者，速度同力量均衡。' } },
  { id:'kael',   name:'Kael',       gender:'male',   role:'Vanguard',      color:0x6f9fd8, hair:0x2e2a2c, speed:0.92, bonus:0.15, scoreReq:0,   rarity:3, element:'terra',combatRole:'tank', weapon:'lance',  desc:'Burly shield-bearer. Slower, but hits harder.', zh:{ role:'前衛', desc:'壯碩的持盾者。慢一點，但打得更重。' } },
  { id:'mira',   name:'Mira',       gender:'female', role:'Arcane Caster', color:0xb9a7f0, hair:0x8a5a9a, speed:1.05, bonus:-0.05,scoreReq:60,  rarity:5, element:'tide',combatRole:'support', weapon:'staff',   desc:'Ranged orbital mage. Quick and nimble.', zh:{ role:'奧術師', desc:'遠程軌道法師，靈活敏捷。' } },
  { id:'dorian', name:'Dorian',     gender:'male',   role:'Ranger',        color:0x8fd8b0, hair:0x7a5230, speed:1.08, bonus:0.05, scoreReq:140, rarity:4, element:'volt',combatRole:'ranged', weapon:'bows',   desc:'Keen-eyed archer. Fast footwork.', zh:{ role:'遊俠', desc:'眼利的弓手，步法輕快。' } },
  { id:'vex',    name:'Vex',        gender:'female', role:'Shadow Dancer', color:0xe08fb8, hair:0x3a2a44, speed:1.12, bonus:0.10, scoreReq:240, rarity:5, element:'shade',combatRole:'damage', weapon:'daggers',  desc:'Twin-blade whirlwind. Dangerous up close.', zh:{ role:'影舞者', desc:'雙刃旋風，近身很危險。' } },
  { id:'nyx',    name:'Nyx',        gender:'female', role:'Storm Duelist', color:0x44557f, hair:0x8b96c4, speed:1.14, bonus:0.12, scoreReq:320, rarity:5, element:'volt',combatRole:'ranged', weapon:'scythe',   desc:'Lightning duelist. Arcs jump between whomever she hits.', zh:{ role:'雷暴決鬥家', desc:'閃電決鬥家，電弧會在打中的人之間跳。' } },
  { id:'orin',   name:'Orin',      gender:'male',   role:'Ember Monk',    color:0xc4763a, hair:0x2a1a14, speed:0.94, bonus:0.24, scoreReq:400, rarity:5, element:'ember', combatRole:'breaker', weapon:'great', desc:'Furnace-fisted monk. Slow, heavy, and unstoppable up close.', zh:{ role:'餘燼僧', desc:'拳頭像燉爐。慢、重、近身無人擋得住。' } },
  /* Ione, the eighth character. Her name is the Greek "violet flower" and also
     the word "ion" spoken aloud, which is the whole character in one syllable:
     she is the warden of the ionic lattice, the one bond that holds by pulling
     two charged things together instead of sharing. She carries a censer-staff
     that projects a lattice field, keeps the squad standing, and pins enemies
     where they are. Everything distinctive about her lives in that one idea:
     her element, her gear and her kit are all lattice-shaped. */
  { id:'ione',   name:'Ione',      gender:'female', role:'Ion Warden',    color:0x8ff0e6, hair:0xe6f6ef, speed:1.02, bonus:0.02, scoreReq:0,  rarity:5, element:'lattice',combatRole:'support', weapon:'staff', desc:'Warden of the ionic lattice. Her censer projects a charged field that mends allies and holds enemies in place.', zh:{ role:'離子守護者', desc:'晶格的守護者。她把被電荷拉在一起的那種鍵，守成一閘門。' } }
];

/* Elemental skills — one per character, bound to the burst (K) button.
   dmgMul scales the burst damage; radius scales the AoE reach multiplier;
   fx names the world.js burst effect (ring colour + bolt pattern). */
/* Combat-skill preview. Each entry is keyed by CHARACTER ID, not element: the
   two ember and two volt characters therefore never share a skill definition.
   These are tunable local prototypes, not additional character lore. */
const SKILL_KITS = {
  lyra:   { small:{ name:'Ember Arc',      zhName:'餘燼弧光',  zhDesc:'近距離扇形火焰。', color:0xff8a3c, fx:'fan',    reach:5.2, damage:1.55, cooldown:3.2, charge:18 },
            ult:{ name:'Cinder Ring',     zhName:'燼環爆發', zhDesc:'整圈的火焰衝擊波。', color:0xff6a2e, fx:'nova', reach:9.0, damage:4.8 } },
  kael:   { small:{ name:'Bastion Quake', zhName:'壁壘震擊', zhDesc:'推開敵人的岩石衝擊波。', color:0xc8a05a, fx:'spikes', reach:5.5, damage:1.65, cooldown:4.0, charge:18, knock:2.4 },
            ult:{ name:'Continental Break', zhName:'板塊崩裂', zhDesc:'一整圈高聳石刺。', color:0xe2b665, fx:'fortress', reach:10.0, damage:5.2, knock:3.0 } },
  mira:   { small:{ name:'Tidal Orbit',   zhName:'潮汐軌環', zhDesc:'三道光彈繞行，打中附近的目標並減速。', color:0x5fd8ff, fx:'orbit', reach:7.0, damage:1.20, cooldown:3.6, charge:16, slow:2.8, projectiles:3 },
            ult:{ name:'Moonfall Deluge', zhName:'月墮洪流', zhDesc:'大片水柱從地面爆起。', color:0x58cfff, fx:'deluge', reach:11.0, damage:4.4, slow:5.0 } },
  dorian: { small:{ name:'Forked Volley', zhName:'岔箭齊發', zhDesc:'三支散開的快箭。', color:0xffe08a, fx:'volley', reach:15.0, damage:1.05, cooldown:2.8, charge:15, projectiles:3 },
            ult:{ name:'Storm Roost',     zhName:'風暴棲所', zhDesc:'落雷打中附近所有目標。', color:0xffdf65, fx:'storm', reach:14.0, damage:4.6, chain:2 } },
  vex:    { small:{ name:'Shade Cross',   zhName:'影十字', zhDesc:'雙重暗影斬，命中回復少量生命。', color:0xc07fe8, fx:'cross', reach:4.6, damage:1.65, cooldown:3.0, charge:18, leech:0.10 },
            ult:{ name:'Event Horizon',   zhName:'事件視界', zhDesc:'黑暗漩渦吸入並打擊周圍敵人。', color:0xb969ed, fx:'vortex', reach:10.0, damage:4.5, leech:0.08 } },
  nyx:    { small:{ name:'Circuit Lance', zhName:'迴路長槍', zhDesc:'會跳到第二個目標的穿刺電光。', color:0x8eaaff, fx:'chain', reach:12.0, damage:1.45, cooldown:3.8, charge:17, chain:1 },
            ult:{ name:'Zero Resistance', zhName:'零電阻', zhDesc:'分叉電網在人群中連鎖。', color:0x9db7ff, fx:'web', reach:13.0, damage:4.2, chain:5 } },
  orin:   { small:{ name:'Furnace Palm',  zhName:'熔爐掌', zhDesc:'短距集中的錐形火焰。', color:0xff9b52, fx:'cone', reach:4.8, damage:1.85, cooldown:3.4, charge:18 },
            ult:{ name:'Solar Crucible',  zhName:'日熔坩堝', zhDesc:'三處延遲爆發的火焰圍住僧人。', color:0xffb04f, fx:'crucible', reach:9.5, damage:5.5 } },
  /* Ione is the squad's medic. With a real health pool in the build her kit
     finally does what a support should: it restores HP, and the ward is the
     second half of the same idea (stay alive) rather than a substitute for it. */
  ione:   { small:{ name:'Lattice Mend',   zhName:'晶格修補', zhDesc:'帶電晶格脈衝：治療自己，並釘住被掃到的敵人。', color:0x9fe4d8, fx:'ward', reach:6.4, damage:0.55, cooldown:3.0, charge:34, slow:3.2, ward:1.6, heal:26 },
            ult:{ name:'Crystal Cathedral', zhName:'水晶聖殿', zhDesc:'祝聖的晶格：長護盾、重減速、大量治療。', color:0xa8f0e2, fx:'sanctuary', reach:10.5, damage:1.8, slow:6.0, ward:4.0, heal:62 } }
};

/* PREVIEW ONLY: R is the provisional ultimate key. Ultimate unlock condition,
   energy cost and cooldown remain to be confirmed; this preview uses 100 energy
   earned from hits and K casts, and spends the whole bar. */
/* Ultimate pacing, confirmed by the project owner as "about three K casts
   should be enough for one ultimate". A K cast pays 34, so three casts plus
   a little incidental damage fills the bar; ordinary hits pay a token 1 so
   pure swordplay still creeps toward it but very slowly. */
/* Ultimate charge is purely a small-skill counter, so "cast K three times,
   then press R" is exact. Plain attacks and kills add nothing: with ~50
   enemies on the field an AoE cast used to kill enough mobs to refill the
   bar in one cast, which is what made the pacing unpredictable. */
const ULT_RULES = { max:100, skillGain:34, hitGain:0, killGain:0, castLock:1.0 };

const ELEMENTS = {
  ember: { name:'Ember Burst',  en:'Fire burst · burns a wide arc',      zh:'火系爆發 · 燃燒寬弧',    color:0xff8a3c, dmgMul:3.8, radius:2.2 },
  tide:  { name:'Tide Burst',   en:'Water burst · slows everything hit', zh:'水系爆發 · 凍緩命中敵人', color:0x5fd8ff, dmgMul:3.3, radius:2.6, slow:2.5 },
  terra: { name:'Terra Burst',  en:'Earth burst · heavy knockback',      zh:'土系爆發 · 重擊退',      color:0xc8a05a, dmgMul:3.5, radius:1.9, knock:2.2 },
  volt:  { name:'Volt Burst',   en:'Lightning burst · chains to 2 foes', zh:'雷系爆發 · 連鎖 2 敵',   color:0xffe08a, dmgMul:3.0, radius:2.0, chain:2 },
  shade: { name:'Shade Burst',  en:'Shadow burst · drains health',    zh:'影系爆發 · 吸血回復',    color:0xc07fe8, dmgMul:3.4, radius:2.1, leech:0.30 },
  /* Ione's own element. Nothing else in the game uses it, which is what makes
     her burst read as hers: it heals instead of only burning. */
  lattice:{ name:'Lattice Burst',en:'Lattice burst · mends you and pins the crowd', zh:'晶格爆發 · 自回血並定身', color:0x8ff0e6, dmgMul:3.2, radius:2.8, slow:2.4, heal:18 }
};

/* Gacha and learning reward tuning. */
const GACHA_RULES = { pityMax:10, challengesPerDraw:2, weights:{ 3:68, 4:27, 5:5 } };
const REWARD_RULES = {
  stepXp:5, stepGold:3,
  perfectXp:30, perfectGold:20, perfectCrystals:1,
  streakAt:3, streakMultiplier:1.5,
  dailyMultiplier:2, autoFillCrystals:1
};

/* Cosmetic skins / outfits. Applied as a colour theme on the character. */
const SKINS = [
  { id:'default',  name:'Field Uniform',    zhName:'野外制服', gold:0,   scoreReq:0,   desc:'Standard adventure outfit.', zhDesc:'標準冒險服裝。' },
  { id:'ember',    name:'Ember Regalia',    zhName:'餘燼禮裝', gold:100, scoreReq:30,  desc:'Warm crimson and gold accents.', zhDesc:'暖調的深紅配金色點綴。' },
  { id:'tide',     name:'Tidekeeper',       zhName:'守潮者', gold:160, scoreReq:90,  desc:'Cool ocean blues and silver.', zhDesc:'清冷的海洋藍配銀色。' },
  { id:'aurora',   name:'Aurora Silk',      zhName:'極光絲衣', gold:240, scoreReq:160, desc:'Iridescent violet and mint.', zhDesc:'會變色的紫羅蘭配薄荷綠。' },
  { id:'nova',     name:'Nova Plate',       zhName:'新星鎧', gold:320, scoreReq:260, desc:'Radiant star-forged armour.', zhDesc:'星光鍛成的燦爛鎧甲。' }
];

/* Enemies roaming the fields and roads. hp base; score/gold rewards. */
const ENEMY_TYPES = [
  /* `atk` is the shape of the attack, not a number: swipe (short arc), lunge
     (closes the gap then hits), slam (radial shockwave you must step out of)
     and spit (a travelling bolt). `cd` is the recovery after each swing and
     `tel` the warning window, so a fast breed telegraphs for less time. */
  { id:'boar',    name:'Rift Boar',       hp:150, speed:3.4, damage:14, score:10, gold:12, color:0x9b6b4a, scale:1.26, tier:1, family:'covalent', atk:'lunge', cd:0.95, tel:0.34 },
  { id:'slime',   name:'Gelatinoid',      hp:104, speed:2.6, damage:11, score:8,  gold:9,  color:0x6fd8c0, scale:1.04, tier:1, family:'ionic',    atk:'swipe', cd:1.05, tel:0.36 },
  { id:'wisp',    name:'Ember Wisp',      hp:120, speed:2.9, damage:12, score:12, gold:11, color:0xd07a48, scale:1.16, tier:1, family:'covalent', atk:'spit',  cd:1.15, tel:0.40 },
  { id:'crab',    name:'Crystal Crab',    hp:260, speed:2.1, damage:20, score:18, gold:20, color:0x8b7fd0, scale:1.46, tier:2, family:'ionic',    atk:'slam',  cd:1.25, tel:0.48 },
  { id:'golem',   name:'Slate Golem',     hp:430, speed:1.7, damage:28, score:24, gold:26, color:0x7d8794, scale:1.62, tier:2, family:'metallic', atk:'slam',  cd:1.45, tel:0.55 },
  /* Three fiercer breeds so a field group never reads as one silhouette. */
  { id:'stalker', name:'Bond Stalker',    hp:170, speed:4.6, damage:16, score:20, gold:18, color:0x6f5a86, scale:1.34, tier:2, family:'covalent', atk:'lunge', cd:0.62, tel:0.28 },
  { id:'sentinel',name:'Lattice Sentinel',hp:520, speed:1.3, damage:25, score:30, gold:32, color:0x5f8791, scale:1.74, tier:3, family:'ionic',    atk:'spit',  cd:1.35, tel:0.50 },
  { id:'husk',    name:'Split Husk',      hp:165, speed:2.7, damage:15, score:16, gold:15, color:0x9a5f4a, scale:1.18, tier:2, family:'metallic', atk:'swipe', cd:0.85, tel:0.30 }
];

/* The Rift Tyrant — world boss at the Deep Altar (wp6, zone D).
   Spawns only after every main objective (n1–n9) is complete. */
const BOSS = {
  id:'tyrant', name:'Rift Tyrant', en:'Rift Tyrant', zh:'裂隙暴君',
  hp:420, speed:2.4, damage:16, score:400, gold:300,
  scale:2.6, radius:3.2, x:84, z:70,
  desc:'The broken covenant given form. It waits where the realm\'s bonds frayed first.'
};

/* Six guardians, two per bond family. Each answers the same question — what
   holds this substance together — with a different attack shape, so beating
   one does not teach you the next. `atk` must match a branch in
   fireBossAttack() in _src/world.js. */
const BOSSES = [
  { id:'golem',    name:'Ionic Golem',        zh:'離子魔像',     family:'ionic',    atk:'slam',
    tell:'Shockwave — step out of the ring',        tellZh:'震波 — 走出光環',
    hint:'Ionic: a lattice of + and − ions held by electrostatic attraction. It slams the ground; the whole ring hurts, so leave it.',
    hintZh:'離子鍵：正負離子靠靜電引力排成晶格。它砸地，整個光環都會受傷，要走出去。',
    x:-76, z:82 },
  { id:'warden',   name:'Lattice Warden',     zh:'晶格守衛',     family:'ionic',    atk:'cage',
    tell:'Ionic cage — leave before it closes',     tellZh:'離子牢籠 — 收攏前離開',
    hint:'Same ionic lattice, new trick: it seals a cage where you stand. Keep moving after every attack.',
    hintZh:'同樣是離子晶格，但換了招式：它在你站的地方封出牢籠。每次攻擊後都要移動。',
    x:-132, z:-118 },
  { id:'hydra',    name:'Covalent Hydra',     zh:'共價九頭蛇',   family:'covalent', atk:'volley',
    tell:'Bolt volley — sidestep the fan',          tellZh:'三連射 — 側移避開扇形',
    hint:'Covalent: shared electron pairs. It fires three bolts in a fan — dodge sideways, never straight back.',
    hintZh:'共價鍵：共用電子對。它扇形射三發 — 要側移，直線後退一定中。',
    x:74, z:-92 },
  { id:'colossus', name:'Molecular Colossus', zh:'分子巨像',     family:'covalent', atk:'summon',
    tell:'Splits into molecules — clear the adds',  tellZh:'分裂成分子 — 先清小兵',
    hint:'Simple molecular substances are small and separate. It literally splits off molecules: kill the adds, then hit the body.',
    hintZh:'簡單分子物質是分離的小分子。它會分裂出分子：先清小兵，再打本體。',
    x:-130, z:126 },
  { id:'tyrant',   name:'Rift Tyrant',        zh:'裂隙暴君',     family:'metallic', atk:'charge',
    tell:'Gore charge — dash through it',           tellZh:'衝撞 — 用衝刺穿過',
    hint:'Metallic: a lattice of cations in a sea of delocalised electrons. It locks a line and charges — dash ACROSS the line.',
    hintZh:'金屬鍵：陽離子浸在離域電子海。它鎖定一條直線衝撞 — 要橫向衝刺穿過。',
    x:84, z:70 },
  { id:'chimera',  name:'Delocalised Chimera', zh:'離域嵌合獸',  family:'metallic', atk:'spiral',
    tell:'Electron sea — weave between the orbs',    tellZh:'電子海 — 在光球之間穿插',
    hint:'The same electron sea, spun out: it sprays orbs in a spiral. Weave between them instead of running away.',
    hintZh:'同樣的電子海，換成旋轉噴發：光球呈螺旋飛出。要在空隙間穿插，而不是一味逃跑。',
    x:124, z:-124 }
];

/* Party rules — collected companions follow the active character;
   keys 1-5 switch control between owned party members. */
/* Party structure. Eight characters are owned in total and are split into two
   squads of four; only the active squad can be switched between with 1-4,
   and C cycles inside that squad. maxActive stays as the hard cap the world
   renderer will accept. */
const PARTY_RULES = {
  maxActive: 5, followDist: 2.6, catchUpDist: 7.0,
  aiAttackRange: 3.2, aiDamageMul: 0.55, switchCooldown: 0.8,
  squadSize: 4, squadCount: 2
};

/* ---------- bond duel (the three-question chain as a fight) ----------
   The classification chain already asks the right three questions; what it
   lacked was a reason to care about getting them all. A duel turns the chain
   into one continuous act: every correct answer is a strike, every wrong one
   gives the guardian its footing back, and a clean run empties the bar.

   Tuning is deliberately arithmetic rather than vibes:
     clean  = base * cleanMul   (answered first try)
     sloppy = base * sloppyMul  (answered after a retry)
     heal   = maxHp * healPct   (per wrong answer)
   base = ceil(maxHp / steps), so a flawless run always wins. With cleanMul
   1.20 and sloppyMul 0.60 one retry still wins a 4-step chain and a 3-step
   chain lands exactly on zero; two retries in a 3-step chain lose. That is
   the shape we want: one slip is survivable, guessing is not. */
const DUEL_RULES = {
  maxHp: 100,
  cleanMul: 1.20,
  sloppyMul: 0.60,
  healPct: 0.05,
  /* Training is a rehearsal, so the guardian does not heal there: a wrong pick
     in the tutorial already costs nothing anywhere else in the game. */
  practiceHealPct: 0,
  defeatXp: 12,
  defeatGold: 8,
  /* Pacing. The fight is a fixed number of questions, so the only thing that can
     carry a shape across them is how the bar reads and how the guardian answers.

     `phaseAt` are the two hp ratios (as fractions of maxHp) where the guardian
     changes stance: intact above the first, pressed between the two, staggering
     below the second. Crossing one plays a cue and flashes the bar, which gives
     a long chain an audible middle instead of one flat metre draining away.

     The thresholds are deliberately the SAME numbers the bar already coloured
     itself with before this change. They are named here rather than repeated in
     two files so the cue, the label and the colour can never disagree. */
  phaseAt: [0.67, 0.34],
  /* There is deliberately no `finisherAt` setting here. Whether the next clean
     strike ends the fight is arithmetic (hp <= base * cleanMul), so it is
     computed from the same numbers the damage uses rather than configured
     separately — a threshold that could disagree with the damage is a promise
     the fight cannot keep. */
  /* Damage itself is deliberately untouched by pacing: every property the
     arithmetic test pins (clean run wins, one slip still wins, two slips lose)
     stays exactly true. A rhythm that silently retuned the numbers would make
     those guarantees unprovable, and the numbers are the one part of this fight
     a player can actually reason about. */
};

/* Compound index ("圖鑑"): one entry per compound, earned by evidence rather than
   by visiting. A player can walk past a node all day and learn nothing, so an
   entry only unlocks when a step of that compound is answered correctly - and
   the per-step marks record which parts of the chain are actually solid.

   Storage is a bitset per compound: bit 0..4 = comp/ebeh/bond/pairs/structure
   answered right at least once. Nothing else is kept, so a save can be merged
   across devices without inventing progress. */
const INDEX_RULES = {
  /* Whether the optional bonus questions count towards "mastered". Off (the
     shipped setting) means mastered is earned by the chain the dialog actually
     puts to the player; the bonus round is extra depth and the row reports it
     separately. On would make mastered unreachable for anyone who finishes a
     challenge without entering the bonus round, which is the default path. */
  masteredAll: false
};

/* One guardian per bond family. The name states what the fight is about, so a
   player who reads it before the first question already has the frame. */
const DUEL_GUARDIANS = {
  1: { id:'ionicWard',    family:'ionic',    name:'Ionic Warden',      zh:'離子守衛',
       line:'A lattice of + and − ions. Break the reasoning and it re-forms.',
       lineZh:'正負離子排成的晶格。推理一斷，它就會重新凝聚。' },
  2: { id:'covalentWisp', family:'covalent', name:'Covalent Wisp',     zh:'共價幽靈',
       line:'Nuclei held by shared pairs. Answer loosely and the pairs drift apart.',
       lineZh:'原子核之間靠共用電子對結合。答得含糊，那些電子對就會散開。' },
  3: { id:'metalTide',    family:'metallic', name:'Metallic Tide',     zh:'金屬潮汐',
       line:'Cations in a sea of delocalised electrons. It closes every gap you leave.',
       lineZh:'陽離子浸在離域電子海。你留下的每個破口，它都會補上。' }
};

/* ---------- repeat practice (the miss list) ----------
   A wrong answer is the most useful thing a player produces, and until now it
   vanished: `attempts` lives in memory, so the one question that actually
   taught something was gone by the next reload. This keeps a persistent list of
   the compounds a player got wrong, keyed by compound id AND by the step they
   got wrong, because "I can name the bond but I cannot count the pairs" is a
   different repair from "I cannot classify the elements".

   `maxQueue` caps one drill: ten questions is already a long sitting, and a
   queue that cannot be finished in one go reads as homework rather than as a
   fix.

   `clearStreak` is how many times IN A ROW a step must be answered right
   before it leaves the list. One correct answer is not evidence of repair: the
   drill asks a single question with three options, so a guess clears it, and a
   list that empties on guesses teaches nothing and loses the record of what was
   actually broken. Two in a row is still cheap to earn while being hard to earn
   by accident (a guess lands the pair about one time in nine). A wrong answer
   resets the streak, which is the whole point - the counter tracks the current
   run of correct reasoning, not a lifetime tally. */
const REVIEW_RULES = {
  maxQueue: 8,
  clearStreak: 2,
  /* A compound missed this many times stops being worth re-asking in the same
     drill and is flagged as "needs the recap" instead. */
  stubbornAt: 3
};

const COMBAT_RULES = {
  hitScore: 2,            // score per successful hit
  hitGold: 1,             // gold per successful hit
  comboWindow: 1.2,       // seconds to keep a combo alive
  comboBonus: 0.12,       // damage & score bonus per combo step (capped)
  comboCap: 5,
  skillCost: 0,           // skill has a cooldown instead of resource
  skillCooldown: 6.0,
  respawnDelay: 12.0,     // seconds before a defeated enemy respawns
  enemyCap: 50,           // PREVIEW density, set to the confirmed 50
  aggroRange: 16,         // distance at which enemies start chasing
  attackRange: 2.6        // enemy melee reach
};
