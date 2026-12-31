import type { DomainOption, SelectOption } from "../components/HalcyonSelect";

/* ===========================
   GENSHIN IMPACT DOMAINS (BetterGI — exact names from tp.json)
=========================== */

export const GENSHIN_DOMAINS: DomainOption[] = [
  // Artifact Domains (BlessDomain) — newest first
  { value: "影蚀的遗伤", label: "Scars of the Eclipse", drops: "Snezhnaya Artifact Domain (影蚀的遗伤) · 肇史之遗 · 遥天奉翠华引", category: "Artifacts" },
  { value: "逆悬的冰河", label: "Inverted Glacier", drops: "Snezhnaya Artifact Domain (逆悬的冰河)", category: "Artifacts" },
  { value: "山风的荆冕", label: "Crown of Mountain Winds", drops: "Mondstadt Artifact Domain (山风的荆冕)", category: "Artifacts" },
  { value: "月童的库藏", label: "Moonchild's Treasury", drops: "Nod-Krai Artifact Domain (月童的库藏)", category: "Artifacts" },
  { value: "霜凝的机枢", label: "Frost-Forged Machinery", drops: "Nod-Krai Artifact Domain (霜凝的机枢)", category: "Artifacts" },
  { value: "荒废砌造坞", label: "Derelict Masonry Dock", drops: "Long Night's Oath · Finale of the Deep Galleries", category: "Artifacts" },
  { value: "虹灵的净土", label: "Sanctum of Rainbow Spirits", drops: "Obsidian Codex · Scroll of the Hero of Cinder City", category: "Artifacts" },
  { value: "褪色的剧场", label: "Faded Theater", drops: "Fragment of Harmonic Whimsy · Unfinished Reverie", category: "Artifacts" },
  { value: "临瀑之城", label: "Waterfall Wen", drops: "Song of Days Past · Nighttime Whispers", category: "Artifacts" },
  { value: "罪祸的终末", label: "Denouement of Sin", drops: "Marechaussee Hunter · Golden Troupe", category: "Artifacts" },
  { value: "熔铁的孤塞", label: "Molten Iron Fortress", drops: "Nymph's Dream · Vourukasha's Glow", category: "Artifacts" },
  { value: "赤金的城墟", label: "City of Gold", drops: "Desert Pavilion Chronicle · Flower of Paradise Lost", category: "Artifacts" },
  { value: "缘觉塔", label: "Spire of Solitary Enlightenment", drops: "Deepwood Memories · Gilded Dreams", category: "Artifacts" },
  { value: "岩中幽谷", label: "The Lost Valley", drops: "Vermillion Hereafter · Echoes of an Offering", category: "Artifacts" },
  { value: "沉眠之庭", label: "Slumbering Court", drops: "Husk of Opulent Dreams · Ocean-Hued Clam", category: "Artifacts" },
  { value: "椛染之庭", label: "Momiji-Dyed Court", drops: "Emblem of Severed Fate · Shimenawa's Reminiscence", category: "Artifacts" },
  { value: "山脊守望", label: "Ridge Watch", drops: "Tenacity of the Millelith · Pale Flame", category: "Artifacts" },
  { value: "芬德尼尔之顶", label: "Peak of Vindagnyr", drops: "Blizzard Strayer · Heart of Depth", category: "Artifacts" },
  { value: "华池岩岫", label: "Clear Pool and Mountain Cavern", drops: "Bloodstained Chivalry · Noblesse Oblige", category: "Artifacts" },
  { value: "无妄引咎密宫", label: "Hidden Palace of Zhou Formula", drops: "Crimson Witch of Flames · Lavawalker", category: "Artifacts" },
  { value: "孤云凌霄之处", label: "Domain of Guyun", drops: "Archaic Petra · Retracing Bolide", category: "Artifacts" },
  { value: "铭记之谷", label: "Valley of Remembrance", drops: "Viridescent Venerer · Maiden Beloved", category: "Artifacts" },
  { value: "仲夏庭园", label: "Midsummer Courtyard", drops: "Thundering Fury · Thundersoother", category: "Artifacts" },

  // Talent Domains (MasteryDomain) — newest first
  { value: "荒坠的圣迹", label: "Fallen Sanctum", drops: "Snezhnaya Talent Books (荒坠的圣迹)", category: "Talents" },
  { value: "无光的深都", label: "Lightless Capital", drops: "Nod-Krai Talent Books (无光的深都)", category: "Talents" },
  { value: "蕴火的幽墟", label: "Blazing Ruins", drops: "Contention · Kindling · Conflict (Natlan Talents)", category: "Talents" },
  { value: "苍白的遗荣", label: "Pale Forgotten Glory", drops: "Equity · Justice · Order (Fontaine Talents)", category: "Talents" },
  { value: "昏识塔", label: "Steeple of Ignorance", drops: "Admonition · Ingenuity · Praxis (Sumeru Talents)", category: "Talents" },
  { value: "菫色之庭", label: "Violet Court", drops: "Transience · Elegance · Light (Inazuma Talents)", category: "Talents" },
  { value: "太山府", label: "Taishan Mansion", drops: "Prosperity · Diligence · Gold (Liyue Talents)", category: "Talents" },
  { value: "忘却之峡", label: "Forsaken Rift", drops: "Freedom · Resistance · Ballad (Mondstadt Talents)", category: "Talents" },

  // Weapon Ascension Domains (ForgeryDomain) — newest first
  { value: "妄念的创痕", label: "Scar of Delusion", drops: "Snezhnaya Weapon Materials (妄念的创痕)", category: "Weapons" },
  { value: "失落的月庭", label: "Lost Mooncourt", drops: "Nod-Krai Weapon Materials (失落的月庭)", category: "Weapons" },
  { value: "深古瞭望所", label: "Ancient Watchtower", drops: "Natlan Weapon Ascension Materials", category: "Weapons" },
  { value: "深潮的余响", label: "Echoes of the Deep Tides", drops: "Fontaine Weapon Ascension Materials", category: "Weapons" },
  { value: "有顶塔", label: "Tower of Abject Pride", drops: "Sumeru Weapon Ascension Materials", category: "Weapons" },
  { value: "砂流之庭", label: "Court of Flowing Sand", drops: "Inazuma Weapon Ascension Materials", category: "Weapons" },
  { value: "震雷连山密宫", label: "Hidden Palace of Lianshan Formula", drops: "Liyue Weapon Ascension Materials", category: "Weapons" },
  { value: "塞西莉亚苗圃", label: "Cecilia Garden", drops: "Mondstadt Weapon Ascension Materials", category: "Weapons" },
];

export const GENSHIN_NATIONS: SelectOption[] = [
  { value: "蒙德", label: "Mondstadt", sublabel: "蒙德" },
  { value: "璃月", label: "Liyue", sublabel: "璃月" },
  { value: "稻妻", label: "Inazuma", sublabel: "稻妻" },
  { value: "须弥", label: "Sumeru", sublabel: "须弥" },
  { value: "枫丹", label: "Fontaine", sublabel: "枫丹" },
  { value: "纳塔", label: "Natlan", sublabel: "纳塔" },
  { value: "挪德卡莱", label: "Nod-Krai", sublabel: "挪德卡莱" },
  { value: "至冬", label: "Snezhnaya", sublabel: "至冬" },
];

export const GENSHIN_LEYLINE_TYPES: SelectOption[] = [
  {
    value: "启示之花",
    label: "Blossom of Revelation",
    sublabel: "Character EXP · 启示之花",
  },
  {
    value: "藏金之花",
    label: "Blossom of Wealth",
    sublabel: "Mora · 藏金之花",
  },
];

export const GENSHIN_SERENITEA_TP_TYPES: SelectOption[] = [
  {
    value: "地图传送",
    label: "Map Teleport",
    sublabel: "Teleport to Serenitea Pot via the world map",
  },
  {
    value: "背包放置",
    label: "Place from Bag",
    sublabel: "Deploy Serenitea Pot gadget from inventory",
  },
];

export const GENSHIN_STYGIAN_BATTLEFIELDS: SelectOption[] = [
  { value: "1", label: "Battlefield 1", sublabel: "First Stygian Onslaught arena" },
  { value: "2", label: "Battlefield 2", sublabel: "Second Stygian Onslaught arena" },
  { value: "3", label: "Battlefield 3", sublabel: "Third Stygian Onslaught arena" },
];

export const GENSHIN_WORLD_BOSSES: SelectOption[] = [
  // Nod-Krai / Snezhnaya
  { value: "嵌合海盘兽", label: "Chimeric Sea Beast", sublabel: "嵌合海盘兽", group: "Nod-Krai & Snezhnaya" },
  { value: "不灭衍生造物", label: "Immortal Derivative Construct", sublabel: "不灭衍生造物", group: "Nod-Krai & Snezhnaya" },
  { value: "守望者·堕天", label: "Watcher: Fallen Sky", sublabel: "守望者·堕天", group: "Nod-Krai & Snezhnaya" },
  { value: "嵌合翼骏狮", label: "Chimeric Winged Lion", sublabel: "嵌合翼骏狮", group: "Nod-Krai & Snezhnaya" },
  { value: "浪涛锚定者", label: "Wave Anchor", sublabel: "浪涛锚定者", group: "Nod-Krai & Snezhnaya" },
  { value: "深黯魇语之主", label: "Lord of Murmuring Darkness", sublabel: "深黯魇语之主", group: "Nod-Krai & Snezhnaya" },
  { value: "游雪的护刃", label: "Snow-Wandering Blade Guardian", sublabel: "游雪的护刃", group: "Nod-Krai & Snezhnaya" },
  { value: "蕴光月守宫", label: "Radiant Moon Gecko", sublabel: "蕴光月守宫", group: "Nod-Krai & Snezhnaya" },
  { value: "蕴光月幻蝶", label: "Radiant Moon Butterfly", sublabel: "蕴光月幻蝶", group: "Nod-Krai & Snezhnaya" },
  { value: "超重型陆巡舰·机动战垒", label: "Superheavy Landcruiser: Mobile Fortress", sublabel: "超重型陆巡舰·机动战垒", group: "Nod-Krai & Snezhnaya" },
  { value: "重拳出击鸭", label: "Heavy-Punch Duck", sublabel: "重拳出击鸭", group: "Nod-Krai & Snezhnaya" },
  { value: "霜夜巡天灵主", label: "Frostnight Sky-Patrolling Spirit Lord", sublabel: "霜夜巡天灵主", group: "Nod-Krai & Snezhnaya" },
  // Natlan
  { value: "秘源机兵·统御械", label: "Secret Source Automaton: Overseer Device", sublabel: "秘源机兵·统御械", group: "Natlan" },
  { value: "熔岩辉龙像", label: "Lava Dragon Statue", sublabel: "熔岩辉龙像", group: "Natlan" },
  { value: "灵觉隐修的迷者", label: "Wayward Hermetic Spiritspeaker", sublabel: "灵觉隐修的迷者", group: "Natlan" },
  { value: "深邃摹结株", label: "Tenebrous Papilla", sublabel: "深邃摹结株", group: "Natlan" },
  { value: "秘源机兵·构型械", label: "Secret Source Automaton: Configuration Device", sublabel: "秘源机兵·构型械", group: "Natlan" },
  { value: "金焰绒翼龙暴君", label: "Goldflame Qucusaur Tyrant", sublabel: "金焰绒翼龙暴君", group: "Natlan" },
  { value: "贪食匿叶龙山王", label: "Gluttonous Yumkasaur Mountain King", sublabel: "贪食匿叶龙山王", group: "Natlan" },
  // Fontaine
  { value: "魔像督军", label: "Legatus Golem", sublabel: "魔像督军", group: "Fontaine" },
  { value: "水形幻人", label: "Hydro Tulpa", sublabel: "水形幻人", group: "Fontaine" },
  { value: "实验性场力发生装置", label: "Experimental Field Generator", sublabel: "实验性场力发生装置", group: "Fontaine" },
  { value: "千年珍珠骏麟", label: "Millennial Pearl Seahorse", sublabel: "千年珍珠骏麟", group: "Fontaine" },
  { value: "铁甲熔火帝皇", label: "Emperor of Fire and Iron", sublabel: "铁甲熔火帝皇", group: "Fontaine" },
  { value: "歌裴莉娅的葬送", label: "Icewind Suite: Coppelia", sublabel: "歌裴莉娅的葬送", group: "Fontaine" },
  { value: "科培琉司的劫罚", label: "Icewind Suite: Coppelius", sublabel: "科培琉司的劫罚", group: "Fontaine" },
  // Sumeru
  { value: "深罪浸礼者", label: "Iniquitous Baptist", sublabel: "深罪浸礼者", group: "Sumeru" },
  { value: "风蚀沙虫", label: "Setekh Wenut", sublabel: "风蚀沙虫", group: "Sumeru" },
  { value: "无相之草", label: "Dendro Hypostasis", sublabel: "无相之草", group: "Sumeru" },
  { value: "半永恒统辖矩阵", label: "ASIMON", sublabel: "半永恒统辖矩阵", group: "Sumeru" },
  { value: "兆载永劫龙兽", label: "Aeonblight Drake", sublabel: "兆载永劫龙兽", group: "Sumeru" },
  { value: "掣电树", label: "Electro Regisvine", sublabel: "掣电树", group: "Sumeru" },
  { value: "翠翎恐蕈", label: "Jadeplume Terrorshroom", sublabel: "翠翎恐蕈", group: "Sumeru" },
  // Inazuma
  { value: "无相之水", label: "Hydro Hypostasis", sublabel: "无相之水", group: "Inazuma" },
  { value: "雷音权现", label: "Thunder Manifestation", sublabel: "雷音权现", group: "Inazuma" },
  { value: "无相之火", label: "Pyro Hypostasis", sublabel: "无相之火", group: "Inazuma" },
  { value: "恒常机关阵列", label: "Perpetual Mechanical Array", sublabel: "恒常机关阵列", group: "Inazuma" },
  { value: "魔偶剑鬼", label: "Maguu Kenki", sublabel: "魔偶剑鬼", group: "Inazuma" },
  // Liyue
  { value: "隐山猊兽", label: "Solitary Suanni", sublabel: "隐山猊兽", group: "Liyue" },
  { value: "遗迹巨蛇", label: "Ruin Serpent", sublabel: "遗迹巨蛇", group: "Liyue" },
  { value: "古岩龙蜥", label: "Primo Geovishap", sublabel: "古岩龙蜥", group: "Liyue" },
  { value: "纯水精灵", label: "Oceanid", sublabel: "纯水精灵", group: "Liyue" },
  { value: "无相之岩", label: "Geo Hypostasis", sublabel: "无相之岩", group: "Liyue" },
  { value: "爆炎树", label: "Pyro Regisvine", sublabel: "爆炎树", group: "Liyue" },
  // Mondstadt
  { value: "无相之冰", label: "Cryo Hypostasis", sublabel: "无相之冰", group: "Mondstadt" },
  { value: "无相之风", label: "Anemo Hypostasis", sublabel: "无相之风", group: "Mondstadt" },
  { value: "无相之雷", label: "Electro Hypostasis", sublabel: "无相之雷", group: "Mondstadt" },
  { value: "急冻树", label: "Cryo Regisvine", sublabel: "急冻树", group: "Mondstadt" },
];

export function formatGenshinBossLabel(cn: string): string {
  const trimmed = cn.trim();
  if (!trimmed) return "";
  return GENSHIN_WORLD_BOSSES.find((b) => b.value === trimmed)?.label ?? trimmed;
}

/* ===========================
   HONKAI: STAR RAIL DOMAINS (March7thAssistant — exact names from instance_names.json)
=========================== */

export const HSR_INSTANCE_TYPES: SelectOption[] = [
  { value: "拟造花萼（金）", label: "Golden Calyx", sublabel: "Credits, Character EXP, Light Cone EXP" },
  { value: "拟造花萼（赤）", label: "Crimson Calyx", sublabel: "Path Trace & Light Cone materials" },
  { value: "凝滞虚影", label: "Stagnant Shadow", sublabel: "Character Ascension materials" },
  { value: "侵蚀隧洞", label: "Cavern of Corrosion", sublabel: "4-piece Relic sets" },
  { value: "饰品提取", label: "Planar Ornament Extraction", sublabel: "2-piece Planar Ornaments" },
  { value: "历战余响", label: "Echo of War", sublabel: "Weekly Boss advanced trace materials" },
];

export const HSR_STAGES_BY_TYPE: Record<string, DomainOption[]> = {
  "拟造花萼（金）": [
    { value: "回忆之蕾", label: "Bud of Memories", drops: "Character EXP (Traveler's Guide)", category: "Golden Calyx" },
    { value: "以太之蕾", label: "Bud of Aether", drops: "Light Cone EXP (Refined Aether)", category: "Golden Calyx" },
    { value: "藏珍之蕾", label: "Bud of Treasures", drops: "Credits", category: "Golden Calyx" },
  ],
  "拟造花萼（赤）": [
    { value: "渡画泉隐", label: "Duhua Spring", drops: "Destruction (渡画泉隐)", category: "Crimson Calyx" },
    { value: "海原电视塔", label: "Seabed Broadcast Tower", drops: "Erudition (海原电视塔)", category: "Crimson Calyx" },
    { value: "「辉痕圣林」神悟树庭", label: "Grove of Epiphany", drops: "Nihility (Amphoreus)", category: "Crimson Calyx" },
    { value: "「葬忆彼岸」时光归墟", label: "Memory's Shore / Timeless Ruins", drops: "The Hunt (Amphoreus)", category: "Crimson Calyx" },
    { value: "「世界尽头」酒馆", label: "World's End Tavern", drops: "Elation (「世界尽头」酒馆)", category: "Crimson Calyx" },
    { value: "「纷争荒墟」悬锋城", label: "Strife Ruins Castrum Kremnos", drops: "Remembrance (Bīja of Consciousness)", category: "Crimson Calyx" },
    { value: "匹诺康尼大剧院", label: "Penacony Grand Theater", drops: "Erudition (Rough Sketch)", category: "Crimson Calyx" },
    { value: "苏乐达™热砂海选会场", label: "Scorchsand Audition Venue", drops: "The Hunt (Meteoric Bullet)", category: "Crimson Calyx" },
    { value: "克劳克影视乐园", label: "Clock Studios Theme Park", drops: "Preservation (Scattered Stardust)", category: "Crimson Calyx" },
    { value: "绥园", label: "Fyxestroll Garden", drops: "Abundance (Alien Tree Seed)", category: "Crimson Calyx" },
    { value: "「白日梦」酒店-梦境", label: "The Reverie (Dreamscape)", drops: "Harmony (Firmament Note)", category: "Crimson Calyx" },
    { value: "丹鼎司", label: "Alchemy Commission", drops: "Nihility (Fiery Spirit)", category: "Crimson Calyx" },
    { value: "鳞渊境", label: "Scalegorge Waterscape", drops: "Destruction (Borisin Teeth)", category: "Crimson Calyx" },
    { value: "大矿区", label: "Great Mine", drops: "Nihility (Obsidian of Dread)", category: "Crimson Calyx" },
    { value: "机械聚落", label: "Robot Settlement", drops: "Harmony (Harmonic Tune)", category: "Crimson Calyx" },
    { value: "铆钉镇", label: "Rivet Town", drops: "Erudition (Key of Inspiration)", category: "Crimson Calyx" },
    { value: "边缘通路", label: "Backwater Pass", drops: "Abundance (Seed of Abundance)", category: "Crimson Calyx" },
    { value: "城郊雪原", label: "Outlying Snow Plains", drops: "The Hunt (Arrow of the Beast Hunter)", category: "Crimson Calyx" },
    { value: "支援舱段", label: "Supply Zone", drops: "Preservation (Endurance of Bronze)", category: "Crimson Calyx" },
    { value: "收容舱段", label: "Storage Zone", drops: "Destruction (Shattered Blade)", category: "Crimson Calyx" },
  ],
  "侵蚀隧洞": [
    { value: "密伶之径", label: "Path of the Actor", drops: "戏梦点星的伶人 · 贪噬禁果的异端", category: "Relics" },
    { value: "观火之径", label: "Path of Firegaze", drops: "星如我见的领航员 · 叩问天工的名冶", category: "Relics" },
    { value: "魔占之径", label: "Path of Divination", drops: "闪耀功勋的魔法少女 · 应天涉远的卜者", category: "Relics" },
    { value: "隐救之径", label: "Path of Deliverance", drops: "World-Remaking Deliverer · Self-Enshrouded Recluse", category: "Relics" },
    { value: "雳涌之径", label: "Path of Thunder", drops: "Warrior Goddess · Wavestrider Captain", category: "Relics" },
    { value: "弦歌之径", label: "Path of Aria", drops: "Hero of Triumphant Song · Poet of Mourning Collapse", category: "Relics" },
    { value: "迷识之径", label: "Path of Uncertainty", drops: "Sacerdos' Relived Ordeal · Scholar Lost in Erudition", category: "Relics" },
    { value: "勇骑之径", label: "Path of Cavalier", drops: "Iron Cavalry Against the Scourge · The Wind-Soaring Valorous", category: "Relics" },
    { value: "梦潜之径", label: "Path of Dreamdive", drops: "Pioneer Diver of Dead Waters · Watchmaker", category: "Relics" },
    { value: "幽冥之径", label: "Path of Darkness", drops: "Ashblazing Grand Duke · Prisoner in Deep Confinement", category: "Relics" },
    { value: "药使之径", label: "Path of Elixir Seekers", drops: "Longevous Disciple · Messenger Traversing Hackerspace", category: "Relics" },
    { value: "野焰之径", label: "Path of Conflagration", drops: "Firesmith of Lava-Forging · Wastelander of Banditry Desert", category: "Relics" },
    { value: "圣颂之径", label: "Path of Holy Hymn", drops: "Knight of Purity Palace · Band of Sizzling Thunder", category: "Relics" },
    { value: "睿治之径", label: "Path of Providence", drops: "Guard of Wuthering Snow · Genius of Brilliant Stars", category: "Relics" },
    { value: "漂泊之径", label: "Path of Drifting", drops: "Passerby of Wandering Cloud · Musketeer of Wild Wheat", category: "Relics" },
    { value: "迅拳之径", label: "Path of Jabbing Punch", drops: "Champion of Streetwise Boxing · Thief of Shooting Meteor", category: "Relics" },
    { value: "霜风之径", label: "Path of Gelid Wind", drops: "Hunter of Glacial Forest · Eagle of Twilight Line", category: "Relics" },
  ],
  "饰品提取": [
    { value: "戏剧中人", label: "Players in the Drama", drops: "神的瞬息欢愉 · 亚空异容所", category: "Planar" },
    { value: "虫虫来袭", label: "Swarm Assault", drops: "坠星启航地 · 寰宇生研院", category: "Planar" },
    { value: "鎏金追忆", label: "Gilded Memories", drops: "零号关卡朋克洛德 · 千星荟萃之城", category: "Planar" },
    { value: "西风丛中", label: "Amid the West Wind", drops: "Amphoreus, The Eternal Land · Tengoku@Livestream", category: "Planar" },
    { value: "月下朱殷", label: "Crimson Under the Moon", drops: "Arcadia of Woven Dreams · Revelry by the Sea", category: "Planar" },
    { value: "纷争不休", label: "Strife Unending", drops: "Bone Collection's Serene Demesne · Giant Tree of Rapt Brooding", category: "Planar" },
    { value: "蠹役饥肠", label: "Famished Worker", drops: "Lushaka, the Sunken Seas · The Wondrous BananAmusement Park", category: "Planar" },
    { value: "永恒笑剧", label: "Eternal Comedy", drops: "Duran, Dynasty of Running Wolves · Forge of the Kalpagni Lantern", category: "Planar" },
    { value: "伴你入眠", label: "Beside You in Slumber", drops: "Sigonia, the Unclaimed Desolation · Izumo Gensei and Takama Divine Realm", category: "Planar" },
    { value: "天剑如雨", label: "Swords of Heaven", drops: "Firmament Frontline: Glamoth · Penacony, Land of the Dreams", category: "Planar" },
    { value: "孽果盘生", label: "Bountiful Calamity", drops: "Rutilant Arena · Broken Keel", category: "Planar" },
    { value: "百年冻土", label: "Centuries of Permafrost", drops: "Belobog of the Architects · Inert Salsotto", category: "Planar" },
    { value: "温柔话语", label: "Gentle Words", drops: "Pan-Cosmic Commercial Enterprise · Celestial Differentiator", category: "Planar" },
    { value: "浴火钢心", label: "Heart of Steel", drops: "Talia: Kingdom of Banditry · Sprightly Vonwacq", category: "Planar" },
    { value: "坚城不倒", label: "Unbreakable Fortress", drops: "Space Sealing Station · Fleet of the Ageless", category: "Planar" },
  ],
  "凝滞虚影": [
    { value: "吞噬之形", label: "Shape of Devouring", drops: "Rin Tohsaka · Aventurine (Wave) · Aha", category: "Stagnant Shadow" },
    { value: "音爆之形", label: "Shape of Sonic Boom", drops: "Undying Path · Gilgamesh", category: "Stagnant Shadow" },
    { value: "残灰之形", label: "Shape of Embers", drops: "Dahlia · Sparkle SP · Blade SP · Himeko SP", category: "Stagnant Shadow" },
    { value: "塞壬之形", label: "Shape of Siren", drops: "Evernight · Cyrene · Pearl", category: "Stagnant Shadow" },
    { value: "烬日之形", label: "Shape of Cindered Sun", drops: "Cerydra · Robin SP", category: "Stagnant Shadow" },
    { value: "溟簇之形", label: "Shape of Abyssal Cluster", drops: "Phainon · Hysilens · Dan Heng SP · Yaoguang", category: "Stagnant Shadow" },
    { value: "役轮之形", label: "Shape of Wheel", drops: "Mydei · Silver Wolf LV.999", category: "Stagnant Shadow" },
    { value: "凛月之形", label: "Shape of Gelid Moon", drops: "Tribbie · Castorice · Cipher · Archer", category: "Stagnant Shadow" },
    { value: "弦音之形", label: "Shape of Timbre", drops: "Rappa · Sunday", category: "Stagnant Shadow" },
    { value: "今宵之形", label: "Shape of Gloam", drops: "Feixiao · Anaxa · Hyacine · Saber", category: "Stagnant Shadow" },
    { value: "机狼之形", label: "Shape of Mechwolf", drops: "Moze · Aglaea", category: "Stagnant Shadow" },
    { value: "职司之形", label: "Shape of Duty", drops: "Robin · Boothill · Yunli", category: "Stagnant Shadow" },
    { value: "嗔怒之形", label: "Shape of Ire", drops: "Gallagher · Firefly · Jiaoqiu · Lingsha", category: "Stagnant Shadow" },
    { value: "焦炙之形", label: "Shape of Roast", drops: "Sparkle · Jade", category: "Stagnant Shadow" },
    { value: "冰酿之形", label: "Shape of Nectar", drops: "Misha · The Herta", category: "Stagnant Shadow" },
    { value: "燔灼之形", label: "Shape of Scorch", drops: "Topaz & Numby · Guinaifen · Fugue", category: "Stagnant Shadow" },
    { value: "幽府之形", label: "Shape of Perdition", drops: "Argenti · Hanya", category: "Stagnant Shadow" },
    { value: "天人之形", label: "Shape of Celestial", drops: "Blade · Huohuo · Black Swan", category: "Stagnant Shadow" },
    { value: "孽兽之形", label: "Shape of Abomination", drops: "Fu Xuan · Lynx · Xueyi", category: "Stagnant Shadow" },
    { value: "偃偶之形", label: "Shape of Puppetry", drops: "Imbibitor Lunae · Dr. Ratio · Aventurine", category: "Stagnant Shadow" },
    { value: "震厄之形", label: "Shape of Doom", drops: "Jing Yuan · Kafka · Acheron", category: "Stagnant Shadow" },
    { value: "冰棱之形", label: "Shape of Icicle", drops: "Jingliu · Yanqing · Ruan Mei", category: "Stagnant Shadow" },
    { value: "幻光之形", label: "Shape of Mirage", drops: "Luocha · Welt · Yukong", category: "Stagnant Shadow" },
    { value: "霜晶之形", label: "Shape of Rime", drops: "Gepard · March 7th · Pela · Herta", category: "Stagnant Shadow" },
    { value: "锋芒之形", label: "Shape of Spike", drops: "Clara · Sushang · Natasha · Luka", category: "Stagnant Shadow" },
    { value: "炎华之形", label: "Shape of Blaze", drops: "Himeko · Asta · Hook", category: "Stagnant Shadow" },
    { value: "鸣雷之形", label: "Shape of Fulmination", drops: "Bailu · Tingyun · Serval · Arlan", category: "Stagnant Shadow" },
    { value: "巽风之形", label: "Shape of Storm", drops: "Bronya · Dan Heng · Sampo", category: "Stagnant Shadow" },
    { value: "空海之形", label: "Shape of Quanta", drops: "Seele · Silver Wolf · Qingque", category: "Stagnant Shadow" },
  ],
  "历战余响": [
    { value: "贪欢的月亮", label: "Moon of Indulgence", drops: "贪欢的神颅 (Weekly Boss)", category: "Echo of War" },
    { value: "坏灭的喜剧", label: "Comedy of Ruin", drops: "万色返空主 (Weekly Boss)", category: "Echo of War" },
    { value: "铁骸的锈冢", label: "Rusty Tomb of Iron", drops: "反造物主，流溢之恨 (Weekly Boss)", category: "Echo of War" },
    { value: "晨昏的回眸", label: "Glance of Twilight", drops: "Sublime, Radiant, Avatar of the Sky", category: "Echo of War" },
    { value: "心兽的战场", label: "Inner Beast's Battlefield", drops: "Shadow of Feixiao", category: "Echo of War" },
    { value: "尘梦的赞礼", label: "Salutations of Ashen Dreams", drops: "The Great Septimus (Sunday)", category: "Echo of War" },
    { value: "蛀星的旧魇", label: "Borehole Planet's Old Crater", drops: "Starcrusher Swarm King: Skaracabaz", category: "Echo of War" },
    { value: "不死的神实", label: "Divine Seed", drops: "Phantylia the Undying", category: "Echo of War" },
    { value: "寒潮的落幕", label: "End of the Eternal Freeze", drops: "Cocolia, Mother of Deception", category: "Echo of War" },
    { value: "毁灭的开端", label: "Destruction's Beginning", drops: "Doomsday Beast", category: "Echo of War" },
  ],
};

export const HSR_CALYX_REGIONS: SelectOption[] = [
  { value: "Jarilo-VI", label: "Jarilo-VI" },
  { value: "XianzhouLuofu", label: "Xianzhou Luofu" },
  { value: "Penacony", label: "Penacony" },
  { value: "Amphoreus", label: "Amphoreus" },
];

export const HSR_AFTER_FINISH: SelectOption[] = [
  { value: "None", label: "Do nothing", sublabel: "Leave game open after bot finishes" },
  { value: "Exit", label: "Exit game & bot", sublabel: "Close Star Rail cleanly" },
  { value: "Shutdown", label: "Shut down PC" },
  { value: "Sleep", label: "Sleep PC" },
  { value: "Hibernate", label: "Hibernate PC" },
  { value: "TurnOffDisplay", label: "Turn off display" },
];

export const HSR_ECHO_OF_WAR_BOSSES: SelectOption[] = (
  HSR_STAGES_BY_TYPE["历战余响"] ?? []
).map((b) => ({
  value: b.value,
  label: b.label,
  sublabel: b.drops,
}));

export const HSR_DIVERGENT_TYPES: SelectOption[] = [
  {
    value: "normal",
    label: "Conventional Extrapolation",
    sublabel: "Standard Divergent Universe run",
  },
  {
    value: "cycle",
    label: "Cyclical Extrapolation",
    sublabel: "Weekly featured Divergent Universe run",
  },
];

export const HSR_SMART_DISCARD_MODES: SelectOption[] = [
  { value: "recommended", label: "Official rules", sublabel: "Clear the current filters and apply the rules below" },
  { value: "custom_plan", label: "Custom plan", sublabel: "Keep the filters selected in-game" },
];

export const HSR_SMART_DISCARD_MATCH_RULES: SelectOption[] = [
  { value: "no_recommended", label: "No recommended match", sublabel: "Doesn’t match any recommended character" },
  { value: "not_owned", label: "No owned match", sublabel: "Doesn’t match any character you own" },
  { value: "none", label: "No character rule" },
];

export const HSR_SMART_DISCARD_SUBSTAT_RULES: SelectOption[] = [
  { value: "0", label: "0 effective substats" },
  { value: "1", label: "1 effective substat" },
  { value: "2", label: "2 effective substats" },
  { value: "none", label: "No limit" },
];

export const HSR_RELIC_SALVAGE_MATERIALS: SelectOption[] = [
  { value: "remains", label: "Relic Remains" },
  { value: "exp", label: "Relic EXP" },
];

export const HSR_CURRENCYWARS_TYPES: SelectOption[] = [
  {
    value: "normal",
    label: "Standard Mode",
    sublabel: "Regular Currency Wars difficulty",
  },
  {
    value: "overclock",
    label: "Overclock Mode",
    sublabel: "Accelerated weekly Currency Wars clear",
  },
];

/* ===========================
   ZENLESS ZONE ZERO STAGES (OneDragon — exact names from compendium_data.yml)
=========================== */

export const ZZZ_CHARGE_CATEGORIES: SelectOption[] = [
  { value: "区域巡防", label: "Routine Cleanup", sublabel: "Drive Disc sets (60 Battery)" },
  { value: "实战模拟室", label: "Combat Simulation", sublabel: "EXP, Dennies, Promotion, W-Engine & Skill chips" },
  { value: "专业挑战室", label: "Expert Challenge", sublabel: "Boss core skill materials (40 Battery)" },
  { value: "恶名狩猎", label: "Notorious Hunt", sublabel: "Weekly Boss materials (60 Battery)" },
  { value: "合成电池", label: "Battery Synthesis", sublabel: "Convert Battery Charge into Ether Battery" },
];

export const ZZZ_STAGES_BY_CATEGORY: Record<string, DomainOption[]> = {
  "区域巡防": [
    { value: "扈从与私兵", label: "Retainers & Private Soldiers", drops: "星之碑 · 赤翼夜曲", category: "Drive Discs" },
    { value: "迅脊与裂爪", label: "Swiftspine & Splitclaw", drops: "谶羽之誓 · 荆棘玫瑰", category: "Drive Discs" },
    { value: "机师与叛甲", label: "Pilot & Rogue Mech", drops: "呼啸沙龙 · 拂晓行纪", category: "Drive Discs" },
    { value: "伏龙与战车", label: "Hidden Dragon & Chariot", drops: "雪兔梦游仙境 · 囚徒手记", category: "Drive Discs" },
    { value: "诡步与重壁", label: "Phantom Step & Iron Wall", drops: "沧浪行歌 · 流光咏叹", category: "Drive Discs" },
    { value: "铁律与狂徒", label: "Iron Law & Outlaw", drops: "Dawn's Bloom · Moonlight Lullaby", category: "Drive Discs" },
    { value: "口舌与刀兵", label: "Words & Blades", drops: "Yunkui Tales · King of the Summit", category: "Drive Discs" },
    { value: "游侠与守卫", label: "Ranger & Guardian", drops: "Shadow Harmony · Phaethon's Melody", category: "Drive Discs" },
    { value: "怪兽二重奏", label: "Monster Duet", drops: "Branch & Blade Song · Astral Voice", category: "Drive Discs" },
    { value: "猎手与凶兽", label: "Hunter & Hounds", drops: "Chaos Jazz · Proto Punk", category: "Drive Discs" },
    { value: "锐牙与钝斧", label: "Sharp Fang & Blunt Axe", drops: "Freedom Blues · Polar Metal", category: "Drive Discs" },
    { value: "疯子与追随者", label: "Madman & Followers", drops: "Puffer Electro · Inferno Metal", category: "Drive Discs" },
    { value: "高塔与巨炮", label: "Tower & Cannon", drops: "Woodpecker Electro · Soul Rock", category: "Drive Discs" },
    { value: "猎人与忠犬", label: "Hunter & Hound", drops: "Shockstar Disco · Thunder Metal", category: "Drive Discs" },
    { value: "恶拳与凶枪", label: "Fierce Fist & Cruel Gun", drops: "Hormone Punk · Fanged Metal", category: "Drive Discs" },
    { value: "怪兽与怪客", label: "Monster & Weirdo", drops: "Swing Jazz · Chaotic Metal", category: "Drive Discs" },
    { value: "代理人方案培养", label: "Agent Training Goal", drops: "Follow in-game Special Training Plan", category: "Training" },
  ],
  "实战模拟室": [
    // Basic Materials (基础材料)
    { value: "基础材料::调查专项", label: "Investigation Specialization", drops: "Agent EXP (Investigator Logs)", category: "Basic Materials" },
    { value: "基础材料::音擎专项", label: "W-Engine Specialization", drops: "W-Engine EXP (W-Engine Energy Modules)", category: "Basic Materials" },
    { value: "基础材料::赏金专项", label: "Bounty Specialization", drops: "Dennies", category: "Basic Materials" },
    { value: "基础材料::镀剂专项", label: "Plating Agent Specialization", drops: "Drive Disc EXP (Plating Agents)", category: "Basic Materials" },
    // Agent Promotion (代理人晋升)
    { value: "代理人晋升::锋御演练", label: "Vanguard Drill (锋御)", drops: "锋御 Agent Promotion Seals", category: "Promotion" },
    { value: "代理人晋升::命破演练", label: "Rupture Drill (命破)", drops: "Rupture Agent Promotion Seals", category: "Promotion" },
    { value: "代理人晋升::强攻演练", label: "Attack Drill", drops: "Attack Agent Promotion Seals", category: "Promotion" },
    { value: "代理人晋升::击破演练", label: "Stun Drill", drops: "Stun Agent Promotion Seals", category: "Promotion" },
    { value: "代理人晋升::异常演练", label: "Anomaly Drill", drops: "Anomaly Agent Promotion Seals", category: "Promotion" },
    { value: "代理人晋升::支援演练", label: "Support Drill", drops: "Support Agent Promotion Seals", category: "Promotion" },
    { value: "代理人晋升::防护演练", label: "Defense Drill", drops: "Defense Agent Promotion Seals", category: "Promotion" },
    // W-Engine Modification (音擎改装)
    { value: "音擎改装::锋御耦合试验", label: "Vanguard Coupling Test (锋御)", drops: "锋御 W-Engine Modification Components", category: "W-Engine" },
    { value: "音擎改装::命破共鸣试验", label: "Rupture Resonance Test (命破)", drops: "Rupture W-Engine Modification Components", category: "W-Engine" },
    { value: "音擎改装::强攻极片试验", label: "Attack Component Test", drops: "Attack W-Engine Modification Components", category: "W-Engine" },
    { value: "音擎改装::击破振膜试验", label: "Stun Component Test", drops: "Stun W-Engine Modification Components", category: "W-Engine" },
    { value: "音擎改装::异常磁体试验", label: "Anomaly Component Test", drops: "Anomaly W-Engine Modification Components", category: "W-Engine" },
    { value: "音擎改装::支援分频试验", label: "Support Component Test", drops: "Support W-Engine Modification Components", category: "W-Engine" },
    { value: "音擎改装::防护音圈试验", label: "Defense Component Test", drops: "Defense W-Engine Modification Components", category: "W-Engine" },
    // Agent Skills (代理人技能)
    { value: "代理人技能::刚性测试", label: "Rigidity Test (Physical)", drops: "Physical Tactical Chips", category: "Skills" },
    { value: "代理人技能::升温测试", label: "Thermal Test (Fire)", drops: "Fire Tactical Chips", category: "Skills" },
    { value: "代理人技能::冰结测试", label: "Freeze Test (Ice)", drops: "Ice Tactical Chips", category: "Skills" },
    { value: "代理人技能::电流测试", label: "Current Test (Electric)", drops: "Electric Tactical Chips", category: "Skills" },
    { value: "代理人技能::风切测试", label: "Wind Shear Test (Wind)", drops: "Wind Tactical Chips", category: "Skills" },
    { value: "代理人技能::共鸣测试", label: "Resonance Test (Ether)", drops: "Ether Tactical Chips", category: "Skills" },
    { value: "代理人技能::琢光测试", label: "Lumen Test (流明)", drops: "Lumen Tactical Chips (流明)", category: "Skills" },
    // Custom Cards (自定义模板)
    { value: "自定义模板::自定义卡组1", label: "Custom Deck 1", drops: "In-game Custom Card Preset 1", category: "Custom" },
    { value: "自定义模板::自定义卡组2", label: "Custom Deck 2", drops: "In-game Custom Card Preset 2", category: "Custom" },
    { value: "自定义模板::自定义卡组3", label: "Custom Deck 3", drops: "In-game Custom Card Preset 3", category: "Custom" },
    { value: "自定义模板::自定义卡组4", label: "Custom Deck 4", drops: "In-game Custom Card Preset 4", category: "Custom" },
    { value: "自定义模板::自定义卡组5", label: "Custom Deck 5", drops: "In-game Custom Card Preset 5", category: "Custom" },
    // Training Goal
    { value: "代理人方案培养::代理人方案培养", label: "Agent Training Goal", drops: "Follow in-game Special Training Plan", category: "Training" },
  ],
  "专业挑战室": [
    { value: "复写体·僭越者", label: "Replica: Usurper", drops: "Expert Challenge Boss (复写体·僭越者)", category: "Expert Challenge" },
    { value: "「征服者」", label: "The Conqueror", drops: "Expert Challenge Boss (「征服者」)", category: "Expert Challenge" },
    { value: "空域戒戍者", label: "Airspace Warden", drops: "Expert Challenge Boss (空域戒戍者)", category: "Expert Challenge" },
    { value: "牲鬼·卫律使者", label: "Sacrifice: Lawkeeper", drops: "Expert Challenge Boss (牲鬼·卫律使者)", category: "Expert Challenge" },
    { value: "秽息行者·蝎骸", label: "Miasma Walker: Scorpoid", drops: "Expert Challenge Boss (秽息行者·蝎骸)", category: "Expert Challenge" },
    { value: "秽蚀·狛野真斗", label: "Corrupted Komano Manato", drops: "Expert Challenge Boss (秽蚀·狛野真斗)", category: "Expert Challenge" },
    { value: "牲鬼·凶魁愚者", label: "Sacrifice: Fiendish Fool", drops: "Expert Challenge Boss (牲鬼·凶魁愚者)", category: "Expert Challenge" },
    { value: "秽息蚀者·阿瓦鲁斯", label: "Miasma Ravager: Avarus", drops: "Expert Challenge Boss (秽息蚀者·阿瓦鲁斯)", category: "Expert Challenge" },
    { value: "伐木机", label: "Lumberjack", drops: "Expert Challenge Boss (伐木机)", category: "Expert Challenge" },
    { value: "色雷斯人", label: "Thracian", drops: "Expert Challenge Boss (色雷斯人)", category: "Expert Challenge" },
    { value: "多佩冈亚·简", label: "Doppelganger: Jane", drops: "Expert Challenge Boss (多佩冈亚·简)", category: "Expert Challenge" },
    { value: "蛮横力士", label: "Rampant Brute", drops: "Expert Challenge Boss (蛮横力士)", category: "Expert Challenge" },
    { value: "「提丰·重击者型」", label: "Typhon Slugger", drops: "Expert Challenge Boss (「提丰·重击者型」)", category: "Expert Challenge" },
    { value: "汉斯·蓄能型", label: "Hans: Energized", drops: "Expert Challenge Boss (汉斯·蓄能型)", category: "Expert Challenge" },
    { value: "恶名·装甲哈提", label: "Notorious: Armored Hati", drops: "Expert Challenge Boss (恶名·装甲哈提)", category: "Expert Challenge" },
    { value: "祸首·通缉打手", label: "Wanted Enforcer", drops: "Expert Challenge Boss (祸首·通缉打手)", category: "Expert Challenge" },
    { value: "恶名·杜拉罕", label: "Notorious: Dullahan", drops: "Expert Challenge Boss (恶名·杜拉罕)", category: "Expert Challenge" },
    { value: "代理人方案培养", label: "Agent Training Goal", drops: "Follow in-game Special Training Plan", category: "Training" },
  ],
  "恶名狩猎": [
    { value: "新生之结·无名容盏", label: "Newborn Knot: Nameless Vessel", drops: "Notorious Hunt Weekly Boss (新生之结·无名容盏)", category: "Notorious Hunt" },
    { value: "库萨里库", label: "Kusarikku", drops: "Notorious Hunt Weekly Boss (库萨里库)", category: "Notorious Hunt" },
    { value: "基塔布鲁", label: "Kitaburu", drops: "Notorious Hunt Weekly Boss (基塔布鲁)", category: "Notorious Hunt" },
    { value: "猎血清道夫", label: "Bloodhound Cleaner", drops: "Notorious Hunt Weekly Boss (猎血清道夫)", category: "Notorious Hunt" },
    { value: "魇缚者·叶释渊", label: "Nightmare-Bound: Ye Shiyuan", drops: "Notorious Hunt Weekly Boss (魇缚者·叶释渊)", category: "Notorious Hunt" },
    { value: "彷徨猎手", label: "Wandering Hunter", drops: "Notorious Hunt Weekly Boss (彷徨猎手)", category: "Notorious Hunt" },
    { value: "秽息司祭", label: "Miasma Priest", drops: "Notorious Hunt Weekly Boss (秽息司祭)", category: "Notorious Hunt" },
    { value: "牲鬼·布林格", label: "Sacrifice: Bringer", drops: "Notorious Hunt Weekly Boss (牲鬼·布林格)", category: "Notorious Hunt" },
    { value: "「霸主侵蚀体·庞培」", label: "Corrupted Overlord: Pompey", drops: "Notorious Hunt Weekly Boss (「霸主侵蚀体·庞培」)", category: "Notorious Hunt" },
    { value: "冥宁芙·双子", label: "Twin Marionettes", drops: "Notorious Hunt Weekly Boss (冥宁芙·双子)", category: "Notorious Hunt" },
    { value: "未知复合侵蚀体", label: "Unknown Corruption Complex", drops: "Notorious Hunt Weekly Boss (未知复合侵蚀体)", category: "Notorious Hunt" },
    { value: "初生死路屠夫", label: "Dead End Butcher", drops: "Notorious Hunt Weekly Boss (初生死路屠夫)", category: "Notorious Hunt" },
    { value: "代理人方案培养", label: "Agent Training Goal", drops: "Follow in-game Special Training Plan", category: "Training" },
  ],
  "合成电池": [],
};

export function encodeZzzStageValue(
  category: string,
  missionType: string,
  missionName: string
): string {
  if (category === "实战模拟室") {
    return missionType && missionName ? `${missionType}::${missionName}` : missionType || "";
  }
  return missionType || "";
}

export function decodeZzzStageValue(
  category: string,
  encoded: string
): { missionType: string; missionName: string } {
  if (category === "合成电池") {
    return { missionType: "", missionName: "" };
  }
  if (category === "实战模拟室" && encoded.includes("::")) {
    const [missionType, missionName] = encoded.split("::");
    return { missionType: missionType ?? "", missionName: missionName ?? "" };
  }
  return { missionType: encoded, missionName: "" };
}

export function lookupZzzCategoryLabel(category: string): string {
  return (
    ZZZ_CHARGE_CATEGORIES.find((c) => c.value === category)?.label ?? category
  );
}

export function lookupZzzStageLabel(
  category: string,
  missionType: string,
  missionName: string
): string {
  if (category === "合成电池") return "Battery Synthesis";
  const encoded = encodeZzzStageValue(category, missionType, missionName);
  const found = (ZZZ_STAGES_BY_CATEGORY[category] ?? []).find(
    (s) => s.value === encoded
  );
  if (found) return found.label;
  return missionName || missionType || lookupZzzCategoryLabel(category) || "Charge Plan";
}

export const ZZZ_RESTORE_OPTIONS: SelectOption[] = [
  { value: "不使用", label: "Do not restore", sublabel: "Only spend natural Battery Charge" },
  { value: "使用储蓄电量", label: "Use Backup Battery", sublabel: "Withdraw overflow Backup Battery" },
  { value: "使用以太电池", label: "Use Ether Battery", sublabel: "Consume Ether Batteries from inventory" },
  { value: "同时使用储蓄电量和以太电池", label: "Use Backup + Ether Battery", sublabel: "Use Backup Battery first, then Ether Batteries" },
];

export const ZZZ_LOST_VOID_EXTRA_TASKS: SelectOption[] = [
  {
    value: "完成悬赏委托",
    label: "Bounty Commission",
    sublabel: "Complete weekly Lost Void bounty commission",
  },
  {
    value: "刷满业绩点",
    label: "Max Investigation Points",
    sublabel: "Farm until weekly investigation points cap",
  },
  {
    value: "刷满周期奖励",
    label: "Max Periodic Rewards",
    sublabel: "Farm until all periodic reward tiers are claimed",
  },
  {
    value: "完成周计划次数",
    label: "Weekly Plan Runs",
    sublabel: "Complete configured weekly Lost Void run count",
  },
];

export const ZZZ_DRIVE_DISC_DISMANTLE_LEVELS: SelectOption[] = [
  {
    value: "B",
    label: "B-Rank only",
    sublabel: "Dismantle unlocked B-Rank Drive Discs",
  },
  {
    value: "A及以下",
    label: "A-Rank & below",
    sublabel: "Dismantle unlocked A-Rank and B-Rank Drive Discs",
  },
  {
    value: "S及以下",
    label: "S-Rank & below",
    sublabel: "Dismantle unlocked S, A, and B-Rank Drive Discs",
  },
];

export const ZZZ_APP_LABELS: Record<string, { title: string; info: string }> = {
  redemption_code: {
    title: "Auto-redeem promo codes",
    info: "Checks OneDragon's active redemption code list and redeems any unclaimed codes.",
  },
  email: {
    title: "Claim mail",
    info: "Opens the in-game mailbox and collects all unclaimed attachments.",
  },
  daily_signin: {
    title: "Daily sign-in",
    info: "Claims your daily check-in shop reward (Howl's Newsstand scratch card, Hou Hou Bakery, or divination).",
  },
  random_play: {
    title: "Video store (Random Play)",
    info: "Opens Random Play, sets up daily promoters and videotapes, and collects yesterday's Dennies.",
  },
  coffee: {
    title: "Coffee shop",
    info: "Visits Coff Cafe to order daily coffee for +60 bonus Battery Charge.",
  },
  charge_plan: {
    title: "Battery charge farming",
    info: "Spends your available Battery Charge running the stages configured in OneDragon's charge plan.",
  },
  engagement_reward: {
    title: "Daily engagement rewards",
    info: "Collects all four daily Polychrome chests once 400 Engagement is reached.",
  },
  city_fund: {
    title: "New Eridu City Fund",
    info: "Claims completed daily/weekly Battle Pass XP and unlocked reward tiers.",
  },
  ridu_weekly: {
    title: "Ridu Weekly",
    info: "Claims weekly Ridu errands & milestone rewards automatically.",
  },
  notorious_hunt: {
    title: "Notorious Hunt (weekly)",
    info: "Runs your 3 free weekly Notorious Hunt boss challenges automatically.",
  },
  lost_void: {
    title: "Hollow Zero: Lost Void",
    info: "Runs weekly Lost Void investigation points and bounty rewards.",
  },
  withered_domain: {
    title: "Hollow Zero: Withered Domain",
    info: "Runs classic Hollow Zero Withered Domain weekly clears.",
  },
  hollow_eval_speed: {
    title: "Hollow Zero fast farm",
    info: "Quickly farms Hollow Zero investigation progress for weekly rewards.",
  },
  shiyu_defense: {
    title: "Shiyu Defense",
    info: "Attempts configured Shiyu Defense endgame stages automatically.",
  },
  intel_board: {
    title: "Intel Board",
    info: "Completes available Intel Board commissions and claims rewards.",
  },
  suibian_temple: {
    title: "Suibian Temple",
    info: "Manages daily Suibian Temple crafting, sales, and temple rewards.",
  },
  world_patrol: {
    title: "World Patrol",
    info: "Runs configured Hollow world patrol routes for materials.",
  },
  drive_disc_dismantle: {
    title: "Drive Disc dismantle",
    info: "Automatically dismantles unlocked low-rarity Drive Discs into Plating Agents.",
  },
  notify: {
    title: "OneDragon notifications",
    info: "Sends OneDragon's built-in completion notification after the run finishes.",
  },
  // Legacy OneDragon v2.5 app IDs (preserved for older _group.yml files)
  scratch_card: {
    title: "Newsstand scratch card",
    info: "Teleports to Howl's Newsstand and scratches your daily ticket for Polychromes or Dennies.",
  },
  commission_assistant: {
    title: "Commission assistant",
    info: "Runs OneDragon's automated commission helper routines when active.",
  },
};

/* ===========================
   ARKNIGHTS: ENDFIELD (MaaEnd)
=========================== */

export const ENDFIELD_PRESETS: SelectOption[] = [
  {
    value: "DailyFull",
    label: "Daily Full",
    sublabel: "Visit friends, Dijiang base, credit shop, deliveries, selling & daily rewards",
  },
  {
    value: "QuickDaily",
    label: "Quick Daily",
    sublabel: "Fast sweep of Dijiang rewards, credit shop, selling & daily claims",
  },
  {
    value: "EssenceFarming",
    label: "Essence Farming",
    sublabel: "Automated turret essence farming + essence stat filtering",
  },
  {
    value: "AutoTrading",
    label: "Auto Trading",
    sublabel: "Automated product selling, reselling & outpost trading routes",
  },
  {
    value: "Custom",
    label: "Custom tasks",
    sublabel: "Run only the individual MaaEnd modules toggled below",
  },
];

export const ENDFIELD_PROTOCOL_RUNS: SelectOption[] = [
  { value: "Unlimited", label: "Until Sanity depleted" },
  { value: "1", label: "1 run" },
  { value: "2", label: "2 runs" },
  { value: "3", label: "3 runs" },
  { value: "4", label: "4 runs" },
  { value: "5", label: "5 runs" },
];

export const ENDFIELD_AFTER_FINISH: SelectOption[] = [
  { value: "CloseGame", label: "Close game when done" },
  { value: "DoNothing", label: "Leave game open" },
];

/* ===========================
   ARKNIGHTS (MAA)
=========================== */

export const ARKNIGHTS_SERVERS: SelectOption[] = [
  { value: "YoStarEN", label: "Global (YoStar EN)" },
  { value: "YoStarJP", label: "Japan (YoStar JP)" },
  { value: "YoStarKR", label: "Korea (YoStar KR)" },
  { value: "Official", label: "China (Official)" },
  { value: "Bilibili", label: "China (Bilibili)" },
  { value: "txwy", label: "TW (txwy)" },
];

export const ARKNIGHTS_STAGES: SelectOption[] = [
  { value: "1-7", label: "1-7 (Orirock Cube)", sublabel: "Most sanity-efficient rock farming" },
  { value: "CE", label: "Cargo Escort (Auto)", sublabel: "Highest available auto-deploy stage · MAA 6.24+" },
  { value: "CE-6", label: "CE-6 (Cargo Escort)", sublabel: "LMD farming" },
  { value: "LS", label: "Tactical Drill (Auto)", sublabel: "Highest available auto-deploy stage · MAA 6.24+" },
  { value: "LS-6", label: "LS-6 (Tactical Drill)", sublabel: "Battle Records / EXP" },
  { value: "CA", label: "Aerial Threat (Auto)", sublabel: "Highest available auto-deploy stage · MAA 6.24+" },
  { value: "CA-5", label: "CA-5 (Aerial Threat)", sublabel: "Skill Summaries" },
  { value: "AP", label: "Tough Siege (Auto)", sublabel: "Highest available auto-deploy stage · MAA 6.24+" },
  { value: "AP-5", label: "AP-5 (Tough Siege)", sublabel: "Purchase Certificates" },
  { value: "SK", label: "Resource Search (Auto)", sublabel: "Highest available auto-deploy stage · MAA 6.24+" },
  { value: "SK-5", label: "SK-5 (Resource Search)", sublabel: "Carbon / Base materials" },
  { value: "Annihilation", label: "Annihilation (Weekly)", sublabel: "Weekly Orundum clear" },
  { value: "Last", label: "Current / Last played stage", sublabel: "Repeats your active event or story stage" },
];

export const ARKNIGHTS_IS_THEMES: SelectOption[] = [
  { value: "Sarkaz", label: "IS#5 · Sarkaz's Furnaceside Fables" },
  { value: "Sami", label: "IS#4 · Expeditioner's Joklumarkar" },
  { value: "Mizuki", label: "IS#3 · Mizuki & Caerula Arbor" },
  { value: "Phantom", label: "IS#2 · Phantom & Crimson Solitaire" },
];

/* ===========================
   GODDESS OF VICTORY: NIKKE (NKAS)
=========================== */

export const NIKKE_SERVERS: SelectOption[] = [
  { value: "global", label: "Global / NA / SEA" },
  { value: "jp", label: "Japan (JP)" },
  { value: "kr", label: "Korea (KR)" },
  { value: "tw", label: "HK / MO / TW" },
];

export const NKAS_INTERCEPTION_BOSSES: SelectOption[] = [
  { value: "Kraken", label: "Kraken", sublabel: "Anomaly Interception · Custom Modules" },
  { value: "Indivilia", label: "Indivilia", sublabel: "Anomaly Interception · Head Gear" },
  { value: "Harvester", label: "Harvester", sublabel: "Anomaly Interception · Leg Gear" },
  { value: "MirrorContainer", label: "Mirror Container", sublabel: "Anomaly Interception · Arm Gear" },
  { value: "Ultra", label: "Ultra", sublabel: "Anomaly Interception · Torso Gear" },
];

export const NKAS_SIM_ROOM_DIFFICULTIES: SelectOption[] = [
  { value: "Level_1", label: "Difficulty Level 1" },
  { value: "Level_2", label: "Difficulty Level 2" },
  { value: "Level_3", label: "Difficulty Level 3" },
  { value: "Level_4", label: "Difficulty Level 4" },
  { value: "Level_5", label: "Difficulty Level 5" },
];

/* ===========================
   FATE/GRAND ORDER (MaaFgo)
=========================== */

export const FGO_EVENT_SHOP_NOTICE =
  "Open Event Rewards before starting. MaaFgo spends event currency on all affordable limited items, then follows your After finish setting.";

export const FGO_PRESETS: SelectOption[] = [
  {
    value: "DailyFull",
    label: "Daily Full",
    sublabel: "Auto-login, free FP 10-pull, Cobalt Fruit crafting & daily farming",
  },
  {
    value: "ChaldeaGate",
    label: "Chaldea Gate",
    sublabel: "Ember Gathering, Training Grounds, or Treasure Vault QP runs",
  },
  {
    value: "OrdealCall",
    label: "Bleached Earth (Ordeal Call)",
    sublabel: "Spend daily Storm Pods on Bleached Earth free quests",
  },
  {
    value: "EventFarming",
    label: "Event Farming",
    sublabel: "Farm active limited-time event nodes with configured support & team",
  },
  {
    value: "EventShopExchange",
    label: "Event Shop Exchange",
    sublabel: "Spend event currency on limited items only · Start on Event Rewards",
  },
  {
    value: "BlueAppleOnly",
    label: "Login & Blue Apples only",
    sublabel: "Quick daily login, free FP summon & craft Cobalt Fruit from AP",
  },
  {
    value: "Custom",
    label: "Custom tasks",
    sublabel: "Run only the individual MaaFgo modules toggled below",
  },
];

export const FGO_RESOURCE_PACKS: SelectOption[] = [
  { value: "JP", label: "Japan (JP)", sublabel: "日服资源包" },
  { value: "CN", label: "China (CN — select channel at login)", sublabel: "国服（登录选渠道）" },
];

export const FGO_CN_CHANNELS: SelectOption[] = [
  { value: "B服", label: "Bilibili (B服)", sublabel: "Official CN Bilibili server" },
  { value: "应用宝服", label: "Tencent MyApp (应用宝服)", sublabel: "com.tencent.tmgp.fgo" },
  { value: "小米服", label: "Xiaomi (小米服)", sublabel: "com.bilibili.fgo.mi" },
  { value: "华为服", label: "Huawei (华为服)", sublabel: "com.bilibili.fgo.huawei" },
  { value: "vivo服", label: "vivo (vivo服)", sublabel: "com.bilibili.fgo.vivo" },
  { value: "OPPO服", label: "OPPO (OPPO服)", sublabel: "com.bilibili.fgo.nearme.gamecenter" },
  { value: "360服", label: "360 (360服)", sublabel: "com.bilibili.fgo.qihoo" },
  { value: "9游服", label: "UC / 9Game (9游服)", sublabel: "com.bilibili.fgo.uc" },
  { value: "4399服", label: "4399 (4399服)", sublabel: "com.bilibili.fgo.m4399" },
  { value: "魅族服", label: "Meizu (魅族服)", sublabel: "com.bilibili.fgo.mz" },
  { value: "迁移服", label: "Migrated Channel (迁移服)", sublabel: "Legacy migrated CN package" },
];

export const FGO_BATTLE_MODES: SelectOption[] = [
  {
    value: "Native",
    label: "Native Auto-Battle (Recommended)",
    sublabel: "Built-in MaaFramework strategy or Chaldea / Battle Editor script",
  },
  {
    value: "BBC",
    label: "BBchannel (BBC)",
    sublabel: "External BBchannel script runner (requires BBchannel folder in MaaFgo)",
  },
];

export const FGO_CHALDEA_GATE_TYPES: SelectOption[] = [
  { value: "Ember", label: "Ember Gathering", sublabel: "Daily EXP cards" },
  { value: "Training", label: "Training Ground", sublabel: "Class gems & monuments" },
  { value: "QP", label: "Treasure Vault", sublabel: "QP farming" },
  { value: "None", label: "Free Quest / Event only", sublabel: "Skip Chaldea Gate" },
];

export const FGO_CHALDEA_GATE_EMBER_SUBTYPES: SelectOption[] = [
  { value: "剑骑60", label: "Saber & Rider (剑骑)", sublabel: "Ember Gathering class pairing" },
  { value: "弓术60", label: "Archer & Caster (弓术)", sublabel: "Ember Gathering class pairing" },
  { value: "枪杀60", label: "Lancer & Assassin (枪杀)", sublabel: "Ember Gathering class pairing" },
  { value: "骑剑60", label: "Rider & Saber (骑剑)", sublabel: "Ember Gathering class pairing" },
  { value: "术弓60", label: "Caster & Archer (术弓)", sublabel: "Ember Gathering class pairing" },
  { value: "杀枪60", label: "Assassin & Lancer (杀枪)", sublabel: "Ember Gathering class pairing" },
  { value: "问号60", label: "Random / All Classes (随机问号)", sublabel: "Any available daily class node" },
];

export const FGO_CHALDEA_GATE_EMBER_LEVELS: SelectOption[] = [
  { value: "60", label: "Extreme (Lv.60)", sublabel: "极级 · Highest 5★ Ember yield" },
  { value: "40", label: "Expert (Lv.40)", sublabel: "超级" },
  { value: "25", label: "Advanced (Lv.25)", sublabel: "上级" },
  { value: "10", label: "Intermediate (Lv.10)", sublabel: "中级" },
  { value: "5", label: "Novice (Lv.5)", sublabel: "初级" },
];

export const FGO_RUN_COUNTS: SelectOption[] = [
  { value: "1", label: "1 run" },
  { value: "3", label: "3 runs" },
  { value: "5", label: "5 runs" },
  { value: "10", label: "10 runs" },
  { value: "Unlimited", label: "Until AP depleted" },
];

export const FGO_APPLE_REFILLS: SelectOption[] = [
  { value: "None", label: "Natural AP only (No apples)" },
  { value: "Cobalt", label: "Cobalt Fruit (Blue Apple)" },
  { value: "Bronze", label: "Bronze Fruit" },
  { value: "Silver", label: "Silver Fruit" },
  { value: "Gold", label: "Golden Fruit" },
  {
    value: "Custom",
    label: "Custom priority",
    sublabel: "Try up to four apple types in order, skipping duplicates",
  },
];

export const FGO_APPLE_PRIORITY_TIERS: SelectOption[] = [
  { value: "Bronze", label: "Bronze Fruit" },
  { value: "Cobalt", label: "Cobalt Fruit (Blue Apple)" },
  { value: "Silver", label: "Silver Fruit" },
  { value: "Gold", label: "Golden Fruit" },
  { value: "None", label: "None (Skip this tier)" },
];

export const FGO_EVENT_ENTRY_INDICES: SelectOption[] = [
  { value: "1", label: "1st banner (Top)", sublabel: "Topmost event banner below the home carousel" },
  { value: "2", label: "2nd banner", sublabel: "Second event banner from the top" },
  { value: "3", label: "3rd banner", sublabel: "Third event banner from the top" },
  { value: "4", label: "4th banner", sublabel: "Fourth event banner from the top" },
  { value: "5", label: "5th banner", sublabel: "Fifth event banner from the top" },
  { value: "6", label: "6th banner", sublabel: "Sixth event banner from the top" },
];

export const FGO_CONNECT_METHODS: SelectOption[] = [
  { value: "MuMu", label: "MuMuPlayer 12 (Auto ADB)", sublabel: "Recommended 1280×720 (16:9)" },
  { value: "LDPlayer", label: "LDPlayer 9 (Auto ADB)", sublabel: "Recommended 1280×720 (16:9)" },
  { value: "ManualADB", label: "Manual ADB address", sublabel: "Connect via explicit host:port" },
];

export const FGO_AFTER_FINISH: SelectOption[] = [
  { value: "CloseGame", label: "Close game when done" },
  { value: "DoNothing", label: "Leave game open" },
];

export const FGO_CARD_STRATEGIES: SelectOption[] = [
  {
    value: "balanced",
    label: "Balanced (Mighty + Brave Chains)",
    sublabel: "Prioritizes Mighty Chains and Brave Chains for consistent damage & NP gain",
  },
  {
    value: "mighty",
    label: "Mighty Chain (Buster + Arts + Quick)",
    sublabel: "Always aims for a 3-color Mighty Chain bonus",
  },
  {
    value: "brave",
    label: "Brave Chain (Same Servant)",
    sublabel: "Focuses cards from one Servant to trigger Extra Attack",
  },
  {
    value: "np",
    label: "Arts / NP Gain",
    sublabel: "Prioritizes Arts chains & high NP-gain cards to loop NPs",
  },
  {
    value: "legacy",
    label: "Simple / Legacy",
    sublabel: "Basic card selection without chain weighting",
  },
];

export const FGO_FILL_PRIORITIES: SelectOption[] = [
  {
    value: "chain",
    label: "Prefer Chains",
    sublabel: "Complete Mighty / Brave / Color chains first",
  },
  {
    value: "servant",
    label: "Prefer Main DPS Cards",
    sublabel: "Pick your Main DPS Servant's cards over generic chains",
  },
];

export const FGO_DPS_SLOTS: SelectOption[] = [
  { value: "auto", label: "Auto (follow card strategy)" },
  { value: "1", label: "Front Slot 1 (Left)" },
  { value: "2", label: "Front Slot 2 (Center)" },
  { value: "3", label: "Front Slot 3 (Right)" },
];

export const FGO_SUPPORT_MODES: SelectOption[] = [
  {
    value: "first",
    label: "First available Support",
    sublabel: "Fastest — picks the top friend Support on the list",
  },
  {
    value: "plan",
    label: "Match Battle Plan Support",
    sublabel: "Matches the Support Servant configured in your active Battle Plan",
  },
  {
    value: "custom",
    label: "Custom Support",
    sublabel: "Uses MaaFgo's custom Support defaults with or without a Battle Plan",
  },
];

export const FGO_PARTY_SLOTS: SelectOption[] = [
  { value: "slot1", label: "Slot 1", sublabel: "Starting party position 1 (Front Left)" },
  { value: "slot2", label: "Slot 2", sublabel: "Starting party position 2 (Front Center)" },
  { value: "slot3", label: "Slot 3", sublabel: "Starting party position 3 (Front Right)" },
  { value: "slot4", label: "Slot 4", sublabel: "Starting party position 4 (Back 1)" },
  { value: "slot5", label: "Slot 5", sublabel: "Starting party position 5 (Back 2)" },
  { value: "slot6", label: "Slot 6", sublabel: "Starting party position 6 (Back 3)" },
];

export const FGO_BOND_ROTATION_MODES: SelectOption[] = [
  {
    value: "inherit",
    label: "Inherit from Battle Plan",
    sublabel: "Follow the active Battle Plan's bond rotation settings (no-op if none)",
  },
  {
    value: "custom",
    label: "Custom (Task-level)",
    sublabel: "Configure bond triggers, eligible slots, and replacement candidates here",
  },
  {
    value: "off",
    label: "Off (Disable for task)",
    sublabel: "Disable auto-swap for this run without altering your Battle Plan",
  },
];

export const FGO_BOND_ROTATION_TRIGGERS: SelectOption[] = [
  {
    value: "max",
    label: "Max Bond",
    sublabel: "Swap out a Servant when they hit their Bond cap",
  },
  {
    value: "nine",
    label: "Bond 9",
    sublabel: "Swap out a Servant upon reaching Bond 9",
  },
];

export const FGO_BOND_ROTATION_SOURCES: SelectOption[] = [
  {
    value: "manual",
    label: "Manual candidate list",
    sublabel: "Supply ordered Servant IDs, Collection Nos., or exact names below",
  },
  {
    value: "plan",
    label: "Reuse Battle Plan list",
    sublabel: "Reuse the active Battle Plan's candidate list with custom triggers & slots",
  },
];

export const FGO_MYSTIC_CODES: Array<{
  id: number;
  label: string;
  plugsuit: boolean;
  skills: [string, string, string];
}> = [
  {
    id: 210,
    label: "Decisive-Battle Chaldea Uniform (Plugsuit)",
    plugsuit: true,
    skills: ["ATK & NP Up (All)", "NP +20% (1 Ally)", "Order Change (Swap)"],
  },
  {
    id: 20,
    label: "Chaldea Combat Uniform (OG Plugsuit)",
    plugsuit: true,
    skills: ["ATK Up (All)", "Stun (1 Enemy)", "Order Change (Swap)"],
  },
  {
    id: 50,
    label: "Atlas Academy Uniform",
    plugsuit: false,
    skills: ["Invincible (1 Ally)", "Remove Debuffs (1 Ally)", "Skill CD -2 (1 Ally)"],
  },
  {
    id: 40,
    label: "Mage's Association Uniform",
    plugsuit: false,
    skills: ["Heal (All)", "NP +20% (1 Ally)", "Shuffle Command Cards"],
  },
  {
    id: 110,
    label: "Arctic Region Chaldea Uniform",
    plugsuit: false,
    skills: ["Heal (1 Ally)", "ATK & NP Up (1 Ally)", "Evade (1 Ally)"],
  },
  {
    id: 10,
    label: "Chaldea Uniform",
    plugsuit: false,
    skills: ["Heal (1 Ally)", "ATK Up (1 Ally)", "Evade (1 Ally)"],
  },
];
