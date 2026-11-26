import { useEffect, useState } from "react";
import { RotateCcw, Save, AlertCircle, FileCode2, Info, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import {
  DomainPickerField,
  HalcyonSelect,
  type DomainOption,
  type SelectOption,
} from "./HalcyonSelect";
import {
  getBotConfig,
  saveBotConfig,
  type BetterGiSettings,
  type March7thSettings,
  type OneDragonSettings,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";

/* ===========================
   GENSHIN IMPACT DOMAINS (BetterGI)
=========================== */

const GENSHIN_DOMAINS: DomainOption[] = [
  // Artifact Domains
  { value: "虹灵的净土", label: "Sanctum of Rainbow Spirits", drops: "Obsidian Codex · Scroll of the Hero of Cinder City", category: "Artifacts" },
  { value: "山风的荆冕", label: "Derelict Masonry Dock", drops: "Long Night's Oath · Finale of the Deep Galleries", category: "Artifacts" },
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
  // Talent Domains
  { value: "蕴火的幽墟", label: "Blazing Ruins", drops: "Contention · Kindling · Conflict (Natlan Talents)", category: "Talents" },
  { value: "苍白的遗荣", label: "Pale Forgotten Glory", drops: "Equity · Justice · Order (Fontaine Talents)", category: "Talents" },
  { value: "昏识塔", label: "Steeple of Ignorance", drops: "Admonition · Ingenuity · Praxis (Sumeru Talents)", category: "Talents" },
  { value: "堇色之庭", label: "Violet Court", drops: "Transience · Elegance · Light (Inazuma Talents)", category: "Talents" },
  { value: "太山府", label: "Taishan Mansion", drops: "Prosperity · Diligence · Gold (Liyue Talents)", category: "Talents" },
  { value: "忘却之峡", label: "Forsaken Rift", drops: "Freedom · Resistance · Ballad (Mondstadt Talents)", category: "Talents" },
  // Weapon Domains
  { value: "深古瞭望所", label: "Ancient Watchtower", drops: "Natlan Weapon Ascension Materials", category: "Weapons" },
  { value: "深潮的余响", label: "Echoes of the Deep Tides", drops: "Fontaine Weapon Ascension Materials", category: "Weapons" },
  { value: "有顶塔", label: "Tower of Abject Pride", drops: "Sumeru Weapon Ascension Materials", category: "Weapons" },
  { value: "砂流之庭", label: "Court of Flowing Sand", drops: "Inazuma Weapon Ascension Materials", category: "Weapons" },
  { value: "震雷连山密宫", label: "Hidden Palace of Lianshan Formula", drops: "Liyue Weapon Ascension Materials", category: "Weapons" },
  { value: "塞西莉亚苗圃", label: "Cecilia Garden", drops: "Mondstadt Weapon Ascension Materials", category: "Weapons" },
];

/* ===========================
   HONKAI: STAR RAIL DOMAINS (March7thAssistant)
=========================== */

const HSR_INSTANCE_TYPES: SelectOption[] = [
  { value: "拟造花萼（金）", label: "Golden Calyx", sublabel: "Credits, Character EXP, Light Cone EXP" },
  { value: "拟造花萼（赤）", label: "Crimson Calyx", sublabel: "Path Trace & Light Cone materials" },
  { value: "凝滞虚影", label: "Stagnant Shadow", sublabel: "Character Ascension materials" },
  { value: "侵蚀隧洞", label: "Cavern of Corrosion", sublabel: "4-piece Relic sets" },
  { value: "饰品提取", label: "Planar Ornament Extraction", sublabel: "2-piece Planar Ornaments" },
];

const HSR_STAGES_BY_TYPE: Record<string, DomainOption[]> = {
  "拟造花萼（金）": [
    { value: "回忆之蕾", label: "Bud of Memories", drops: "Character EXP (Traveler's Guide)", category: "Golden Calyx" },
    { value: "以太之蕾", label: "Bud of Aether", drops: "Light Cone EXP (Refined Aether)", category: "Golden Calyx" },
    { value: "藏珍之蕾", label: "Bud of Treasures", drops: "Credits", category: "Golden Calyx" },
  ],
  "拟造花萼（赤）": [
    { value: "收容舱段", label: "Storage Zone", drops: "Destruction (Shattered Blade)", category: "Crimson Calyx" },
    { value: "鳞渊境", label: "Scalegorge Waterscape", drops: "Destruction (Borisin Teeth)", category: "Crimson Calyx" },
    { value: "支援舱段", label: "Supply Zone", drops: "Preservation (Endurance of Bronze)", category: "Crimson Calyx" },
    { value: "克劳克影视乐园", label: "Clock Studios Theme Park", drops: "Preservation (Scattered Stardust)", category: "Crimson Calyx" },
    { value: "城郊雪原", label: "Outlying Snow Plains", drops: "The Hunt (Arrow of the Beast Hunter)", category: "Crimson Calyx" },
    { value: "苏乐达™热砂海选会场", label: "Scorchsand Audition Venue", drops: "The Hunt (Meteoric Bullet)", category: "Crimson Calyx" },
    { value: "边缘通路", label: "Backwater Pass", drops: "Abundance (Seed of Abundance)", category: "Crimson Calyx" },
    { value: "绥园", label: "Fyxestroll Garden", drops: "Abundance (Alien Tree Seed)", category: "Crimson Calyx" },
    { value: "铆钉镇", label: "Rivet Town", drops: "Erudition (Key of Inspiration)", category: "Crimson Calyx" },
    { value: "匹诺康尼大剧院", label: "Penacony Grand Theater", drops: "Erudition (Rough Sketch)", category: "Crimson Calyx" },
    { value: "机械聚落", label: "Robot Settlement", drops: "Harmony (Harmonic Tune)", category: "Crimson Calyx" },
    { value: "「白日梦」酒店-梦境", label: "The Reverie (Dreamscape)", drops: "Harmony (Firmament Note)", category: "Crimson Calyx" },
    { value: "大矿区", label: "Great Mine", drops: "Nihility (Obsidian of Dread)", category: "Crimson Calyx" },
    { value: "丹鼎司", label: "Alchemy Commission", drops: "Nihility (Fiery Spirit)", category: "Crimson Calyx" },
    { value: "「纷争荒墟」悬锋城", label: "Strife Ruins Castrum Kremnos", drops: "Remembrance (Bīja of Consciousness)", category: "Crimson Calyx" },
    { value: "「辉痕圣林」神悟树庭", label: "Grove of Epiphany", drops: "Nihility (Amphoreus)", category: "Crimson Calyx" },
  ],
  "侵蚀隧洞": [
    { value: "弦歌之径", label: "Path of Aria", drops: "Hero of Triumphant Song · Poet of Mourning Collapse", category: "Relics" },
    { value: "迷识之径", label: "Path of Uncertainty", drops: "Sacerdos' Relived Ordeal · Scholar Lost in Erudition", category: "Relics" },
    { value: "勇骑之径", label: "Path of Cavalier", drops: "Iron Cavalry Against the Scourge · The Wind-Soaring Valorous", category: "Relics" },
    { value: "梦潜之径", label: "Path of Dreamdive", drops: "Pioneer Diver of Dead Waters · Watchmaker", category: "Relics" },
    { value: "幽冥之径", label: "Path of Darkness", drops: "Ashblazing Grand Duke · Prisoner in Deep Confinement", category: "Relics" },
    { value: "药使之径", label: "Path of Elixir Seekers", drops: "Longevous Disciple · Messenger Traversing Hackerspace", category: "Relics" },
    { value: "睿治之径", label: "Path of Providence", drops: "Guard of Wuthering Snow · Genius of Brilliant Stars", category: "Relics" },
    { value: "漂泊之径", label: "Path of Drifting", drops: "Passerby of Wandering Cloud · Musketeer of Wild Wheat", category: "Relics" },
    { value: "圣颂之径", label: "Path of Holy Hymn", drops: "Knight of Purity Palace · Band of Sizzling Thunder", category: "Relics" },
    { value: "野焰之径", label: "Path of Conflagration", drops: "Firesmith of Lava-Forging · Wastelander of Banditry Desert", category: "Relics" },
    { value: "霜风之径", label: "Path of Gelid Wind", drops: "Hunter of Glacial Forest · Eagle of Twilight Line", category: "Relics" },
    { value: "迅拳之径", label: "Path of Jabbing Punch", drops: "Champion of Streetwise Boxing · Thief of Shooting Meteor", category: "Relics" },
    { value: "雳涌之径", label: "Path of Thunder", drops: "Warrior Goddess · Wavestrider Captain", category: "Relics" },
    { value: "隐救之径", label: "Path of Deliverance", drops: "World-Remaking Deliverer · Self-Enshrouded Recluse", category: "Relics" },
  ],
  "饰品提取": [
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
    { value: "今宵之形", label: "Shape of Gloam", drops: "Feixiao · Anaxa · Hyacine · Saber", category: "Stagnant Shadow" },
    { value: "凛月之形", label: "Shape of Gelid Moon", drops: "Tribbie · Castorice · Cipher · Archer", category: "Stagnant Shadow" },
    { value: "役轮之形", label: "Shape of Mechwolf / Wheel", drops: "Mydei · Silver Wolf", category: "Stagnant Shadow" },
    { value: "弦音之形", label: "Shape of Timbre", drops: "Rappa · Sunday", category: "Stagnant Shadow" },
    { value: "机狼之形", label: "Shape of Mechwolf", drops: "Moze · Aglaea", category: "Stagnant Shadow" },
    { value: "职司之形", label: "Shape of Duty", drops: "Robin · Boothill · Yunli", category: "Stagnant Shadow" },
    { value: "嗔怒之形", label: "Shape of Ire", drops: "Gallagher · Firefly · Jiaoqiu · Lingsha", category: "Stagnant Shadow" },
    { value: "焦炙之形", label: "Shape of Roast", drops: "Sparkle · Jade", category: "Stagnant Shadow" },
    { value: "冰酿之形", label: "Shape of Nectar", drops: "Misha · The Herta", category: "Stagnant Shadow" },
    { value: "燔灼之形", label: "Shape of Scorch", drops: "Topaz & Numby · Guinaifen · Fugue", category: "Stagnant Shadow" },
    { value: "震厄之形", label: "Shape of Doom", drops: "Jing Yuan · Kafka · Acheron", category: "Stagnant Shadow" },
    { value: "偃偶之形", label: "Shape of Puppetry", drops: "Imbibitor Lunae · Dr. Ratio · Aventurine", category: "Stagnant Shadow" },
    { value: "冰棱之形", label: "Shape of Icicle", drops: "Jingliu · Yanqing · Ruan Mei", category: "Stagnant Shadow" },
    { value: "天人之形", label: "Shape of Celestial", drops: "Blade · Huohuo · Black Swan", category: "Stagnant Shadow" },
    { value: "孽兽之形", label: "Shape of Abomination", drops: "Fu Xuan · Lynx · Xueyi", category: "Stagnant Shadow" },
  ],
};

const HSR_CALYX_REGIONS: SelectOption[] = [
  { value: "Jarilo-VI", label: "Jarilo-VI" },
  { value: "XianzhouLuofu", label: "Xianzhou Luofu" },
  { value: "Penacony", label: "Penacony" },
];

const HSR_AFTER_FINISH: SelectOption[] = [
  { value: "None", label: "Do nothing", sublabel: "Leave game open after bot finishes" },
  { value: "Exit", label: "Exit game & bot", sublabel: "Close Star Rail cleanly" },
  { value: "Shutdown", label: "Shut down PC" },
  { value: "Sleep", label: "Sleep PC" },
  { value: "Hibernate", label: "Hibernate PC" },
  { value: "TurnOffDisplay", label: "Turn off display" },
];

const ZZZ_RESTORE_OPTIONS: SelectOption[] = [
  { value: "不使用", label: "Do not restore", sublabel: "Only spend natural Battery Charge" },
  { value: "以太电池", label: "Use Ether Battery", sublabel: "Consume Ether Batteries from inventory" },
  { value: "储备电量", label: "Use Backup Battery", sublabel: "Withdraw overflow Backup Battery" },
];

const ZZZ_APP_LABELS: Record<string, { title: string; info: string }> = {
  daily_signin: {
    title: "Daily sign-in",
    info: "Claims the daily login check-in event rewards automatically when the game opens.",
  },
  coffee: {
    title: "Coffee shop",
    info: "Visits Coff Cafe to order daily coffee for +60 bonus Battery Charge.",
  },
  scratch_card: {
    title: "Newsstand scratch card",
    info: "Teleports to Howl's Newsstand and scratches your daily ticket for Polychromes or Dennies.",
  },
  email: {
    title: "Claim mail",
    info: "Opens the in-game mailbox and collects all unclaimed attachments.",
  },
  charge_plan: {
    title: "Battery charge farming",
    info: "Spends your available Battery Charge running the stages configured in OneDragon's charge plan.",
  },
  commission_assistant: {
    title: "Commission assistant",
    info: "Runs OneDragon's automated commission helper routines when active.",
  },
  city_fund: {
    title: "New Eridu City Fund",
    info: "Claims completed daily/weekly Battle Pass XP and unlocked reward tiers.",
  },
  ridu_weekly: {
    title: "Ridu Weekly",
    info: "Claims weekly Ridu errands & milestone rewards automatically.",
  },
  engagement_reward: {
    title: "Daily engagement rewards",
    info: "Collects all four daily Polychrome chests once 400 Engagement is reached.",
  },
};

/* ===========================
   SHARED SETTING ROW PRIMITIVES WITH (i) COLLAPSIBLE HELP
=========================== */

function LabelWithInfo({
  title,
  info,
  expanded,
  onToggleInfo,
}: {
  title: string;
  info?: string;
  expanded: boolean;
  onToggleInfo: () => void;
}) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </span>
        {info && (
          <button
            type="button"
            onClick={onToggleInfo}
            title={info}
            aria-label={`About ${title}`}
            aria-expanded={expanded}
            className={cn(
              "btn-press inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
              expanded
                ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                : "text-[var(--text-subtle)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-secondary)]"
            )}
          >
            <Info className="h-3 w-3" />
          </button>
        )}
      </div>
      {info && (
        <div className="collapsible-grid" data-open={expanded}>
          <div>
            <p className="m-0 pt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              {info}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function ToggleRow({
  title,
  info,
  checked,
  onToggle,
}: {
  title: string;
  info?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <div className="row-interactive flex items-center justify-between gap-4 px-4 py-3">
      <LabelWithInfo
        title={title}
        info={info}
        expanded={infoOpen}
        onToggleInfo={() => setInfoOpen((o) => !o)}
      />
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={cn(
          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
          checked
            ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] hover:brightness-110"
            : "border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        )}
      >
        <span
          className={cn(
            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
            checked
              ? "translate-x-[18px] bg-[var(--btn-primary-text)]"
              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
          )}
        />
      </button>
    </div>
  );
}

function InputRow({
  title,
  info,
  value,
  type = "text",
  placeholder,
  mono = false,
  onChange,
}: {
  title: string;
  info?: string;
  value: string | number;
  type?: "text" | "number";
  placeholder?: string;
  mono?: boolean;
  onChange: (val: string) => void;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <LabelWithInfo
        title={title}
        info={info}
        expanded={infoOpen}
        onToggleInfo={() => setInfoOpen((o) => !o)}
      />
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-8 w-full sm:w-[268px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]",
          mono ? "font-mono-tech" : ""
        )}
      />
    </div>
  );
}

function SelectRow({
  title,
  info,
  value,
  options,
  onChange,
}: {
  title: string;
  info?: string;
  value: string;
  options: SelectOption[];
  onChange: (val: string) => void;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <LabelWithInfo
        title={title}
        info={info}
        expanded={infoOpen}
        onToggleInfo={() => setInfoOpen((o) => !o)}
      />
      <HalcyonSelect value={value} options={options} onChange={onChange} />
    </div>
  );
}

function DomainRow({
  title,
  info,
  accent,
  pickerTitle,
  value,
  options,
  onChange,
}: {
  title: string;
  info?: string;
  accent: string;
  pickerTitle: string;
  value: string;
  options: DomainOption[];
  onChange: (val: string) => void;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <LabelWithInfo
        title={title}
        info={info}
        expanded={infoOpen}
        onToggleInfo={() => setInfoOpen((o) => !o)}
      />
      <DomainPickerField
        value={value}
        accent={accent}
        title={pickerTitle}
        options={options}
        onChange={onChange}
      />
    </div>
  );
}

function SectionCard({
  title,
  accent,
  children,
}: {
  title: string;
  accent: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
        <span
          className="h-3 w-[2.5px] rounded-full"
          style={{ backgroundColor: accent }}
        />
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </h3>
      </div>
      <div className="divide-y divide-[var(--border-hairline)]">{children}</div>
    </section>
  );
}

function CollapsibleSectionCard({
  title,
  subtitle,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="row-interactive flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
              open ? "" : "-rotate-90"
            )}
          />
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {title}
          </span>
          {subtitle && (
            <span className="text-[11.5px] text-[var(--text-subtle)] truncate">
              · {subtitle}
            </span>
          )}
        </div>
        <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
          {open ? "Hide" : "Show"}
        </span>
      </button>
      <div className="collapsible-grid" data-open={open}>
        <div className="border-t border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
          {children}
        </div>
      </div>
    </section>
  );
}

export function GameSettingsTab({ gameId }: { gameId: GameId }) {
  const meta = GAMES[gameId];
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exists, setExists] = useState(false);
  const [configPath, setConfigPath] = useState("");
  const [original, setOriginal] = useState<unknown>(null);
  const [draft, setDraft] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getBotConfig(gameId)
      .then((res) => {
        if (!active) return;
        setExists(res.exists);
        setConfigPath(res.path);
        setOriginal(res.settings);
        setDraft(res.settings);
      })
      .catch((err) => {
        if (!active) return;
        setError(typeof err === "string" ? err : "Failed to load bot config");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [gameId]);

  const dirty =
    original !== null &&
    draft !== null &&
    JSON.stringify(original) !== JSON.stringify(draft);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await saveBotConfig(gameId, draft);
      setOriginal(draft);
      toast.success(`Saved ${meta.botName} configuration`);
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : `Could not save ${meta.botName} configuration`
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mt-5 space-y-3 pb-6">
        {[0, 1, 2].map((n) => (
          <div
            key={n}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3"
          >
            <div className="skeleton-box h-4 w-36 rounded" />
            <div className="skeleton-box h-3 w-full rounded" />
            <div className="skeleton-box h-3 w-3/4 rounded" />
          </div>
        ))}
      </div>
    );
  }

  if (error || !exists || !draft) {
    return (
      <div className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
        <AlertCircle className="mx-auto h-5 w-5 text-amber-500" />
        <div className="mt-2 text-[13.5px] font-medium text-[var(--text-primary)]">
          {error ? "Could not load bot settings" : `${meta.botName} config not found`}
        </div>
        <p className="font-mono-tech mt-1 text-[11.5px] text-[var(--text-subtle)] break-all">
          {error ?? configPath}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-4 pb-6 animate-panel-enter">
      {/* Config path + Save/Reset bar */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors duration-150",
          dirty
            ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
            : "border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
          <span className="font-mono-tech text-[11.5px] text-[var(--text-muted)] truncate">
            {configPath}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {dirty && (
            <button
              type="button"
              onClick={() => setDraft(original)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={handleSave}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
          >
            <Save className="h-3 w-3" />
            <span>{saving ? "Saving..." : dirty ? "Save changes" : "Saved"}</span>
          </button>
        </div>
      </div>

      {/* BetterGI (Genshin Impact) */}
      {gameId === "GenshinImpact" && (() => {
        const s = draft as BetterGiSettings;
        const patch = (p: Partial<BetterGiSettings>) => setDraft({ ...s, ...p });
        return (
          <div className="space-y-4">
            <SectionCard title="Domains & resin" accent={meta.accent}>
              <DomainRow
                title="Target domain"
                info="Choose which Artifact, Talent, or Weapon domain BetterGI farms when spending your daily resin."
                accent={meta.accent}
                pickerTitle="Choose Genshin Impact Domain"
                value={s.domain_name}
                options={GENSHIN_DOMAINS}
                onChange={(v) => patch({ domain_name: v })}
              />
              <InputRow
                title="Domain party name"
                info="Optional in-game party preset name to switch to before entering the domain. Leave blank to keep your active party."
                value={s.party_name}
                placeholder="Use currently active party"
                onChange={(v) => patch({ party_name: v })}
              />
              <ToggleRow
                title="Calculate runs via Training Guide"
                info="Automatically calculates how many domain runs are needed to fill Encounter Points and stops once Resin or targets are met."
                checked={s.training_guide_calc_runs}
                onToggle={() =>
                  patch({ training_guide_calc_runs: !s.training_guide_calc_runs })
                }
              />
              <ToggleRow
                title="Specify custom resin usage"
                info="Use explicit resin counts configured in BetterGI instead of spending all available Original/Condensed Resin."
                checked={s.specify_resin_use}
                onToggle={() => patch({ specify_resin_use: !s.specify_resin_use })}
              />
              <ToggleRow
                title="Auto-salvage artifacts"
                info="Automatically salvages 1–4★ artifacts when your artifact inventory fills up during domain farming."
                checked={s.auto_artifact_salvage}
                onToggle={() =>
                  patch({ auto_artifact_salvage: !s.auto_artifact_salvage })
                }
              />
              <ToggleRow
                title="Auto-eat healing food"
                info="Triggers your NRE gadget to eat healing food if a party member's HP drops low during combat."
                checked={s.auto_eat}
                onToggle={() => patch({ auto_eat: !s.auto_eat })}
              />
            </SectionCard>

            <SectionCard title="Daily tasks & dialogue" accent={meta.accent}>
              <ToggleRow
                title="Auto-skip dialogue"
                info="Automatically clicks through NPC conversations during daily commissions and Katheryne turn-ins."
                checked={s.auto_skip_enabled}
                onToggle={() => patch({ auto_skip_enabled: !s.auto_skip_enabled })}
              />
              <ToggleRow
                title="Auto-claim Katheryne daily rewards"
                info="Talks to Katheryne to claim the 20 Primogem daily commission bonus automatically."
                checked={s.auto_claim_daily_rewards}
                onToggle={() =>
                  patch({ auto_claim_daily_rewards: !s.auto_claim_daily_rewards })
                }
              />
              <ToggleRow
                title="Auto re-dispatch expeditions"
                info="Claims completed expeditions at Katheryne and immediately sends the same characters back out."
                checked={s.auto_re_explore}
                onToggle={() => patch({ auto_re_explore: !s.auto_re_explore })}
              />
              <ToggleRow
                title="Quick skip conversations"
                info="Advances dialogue lines at maximum speed without waiting for voice lines or text animations."
                checked={s.quick_skip_dialogue}
                onToggle={() =>
                  patch({ quick_skip_dialogue: !s.quick_skip_dialogue })
                }
              />
              <ToggleRow
                title="Auto-submit quest items"
                info="Automatically confirms item submission prompts when an NPC asks for materials."
                checked={s.submit_goods}
                onToggle={() => patch({ submit_goods: !s.submit_goods })}
              />
              <ToggleRow
                title="Auto-close popup pages"
                info="Dismisses event notices, tutorials, and modal popups that could block automation."
                checked={s.close_popups}
                onToggle={() => patch({ close_popups: !s.close_popups })}
              />
            </SectionCard>

            <SectionCard title="Auto-pick & combat" accent={meta.accent}>
              <ToggleRow
                title="Auto-pick drops & interactables"
                info="Automatically presses F to pick up nearby drops, flowers, and interactables."
                checked={s.auto_pick_enabled}
                onToggle={() => patch({ auto_pick_enabled: !s.auto_pick_enabled })}
              />
              <ToggleRow
                title="Fast pick mode"
                info="Skips item-name OCR verification to pick up loot faster (may pick up unwanted items like cooking pots)."
                checked={s.auto_pick_fast_mode}
                onToggle={() =>
                  patch({ auto_pick_fast_mode: !s.auto_pick_fast_mode })
                }
              />
              <ToggleRow
                title="Pick drops after combat"
                info="Briefly sweeps around the arena after enemies are defeated to collect all dropped materials."
                checked={s.pick_drops_after_fight}
                onToggle={() =>
                  patch({ pick_drops_after_fight: !s.pick_drops_after_fight })
                }
              />
              <ToggleRow
                title="Use Kazuha skill to group drops"
                info="If Kazuha is in your party, casts his Elemental Skill after combat to pull scattered loot together."
                checked={s.kazuha_pickup}
                onToggle={() => patch({ kazuha_pickup: !s.kazuha_pickup })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Launch, overlay, capture mode & paths"
            >
              <InputRow
                title="Combat timeout (seconds)"
                info="Maximum duration a single fight can run before BetterGI aborts and recovers."
                type="number"
                mono
                value={s.fight_timeout}
                onChange={(v) => patch({ fight_timeout: Number(v) || 120 })}
              />
              <ToggleRow
                title="Auto-enter game at title screen"
                info="Clicks through the Celestia login door automatically after Genshin launches."
                checked={s.auto_enter_game}
                onToggle={() => patch({ auto_enter_game: !s.auto_enter_game })}
              />
              <ToggleRow
                title="Linked game launch"
                info="Allows BetterGI to launch Genshin Impact automatically when starting a daily run."
                checked={s.linked_start}
                onToggle={() => patch({ linked_start: !s.linked_start })}
              />
              <ToggleRow
                title="Auto-disable Windows HDR"
                info="Temporarily turns off Windows HDR during runs because HDR washes out computer-vision templates."
                checked={s.auto_disable_hdr}
                onToggle={() => patch({ auto_disable_hdr: !s.auto_disable_hdr })}
              />
              <ToggleRow
                title="Enable overlay mask"
                info="Displays BetterGI's transparent HUD overlay on top of the game window."
                checked={s.mask_enabled}
                onToggle={() => patch({ mask_enabled: !s.mask_enabled })}
              />
              <ToggleRow
                title="Show overlay log box"
                info="Shows real-time BetterGI action logs in the corner of the game screen."
                checked={s.show_log_box}
                onToggle={() => patch({ show_log_box: !s.show_log_box })}
              />
              <ToggleRow
                title="Hide UID on overlay"
                info="Masks your bottom-right UID during runs and completion screenshots."
                checked={s.uid_cover_enabled}
                onToggle={() =>
                  patch({ uid_cover_enabled: !s.uid_cover_enabled })
                }
              />
              <SelectRow
                title="Screen capture mode"
                info="BitBlt is lightest and most reliable on Windows; Windows Graphics Capture (WGC) can help if BitBlt captures black frames."
                value={s.capture_mode}
                options={[
                  { value: "BitBlt", label: "BitBlt", sublabel: "Recommended · lowest overhead" },
                  { value: "WindowsGraphicsCapture", label: "Windows Graphics Capture", sublabel: "WGC · fallback for black frames" },
                ]}
                onChange={(v) => patch({ capture_mode: v })}
              />
              <ToggleRow
                title="Auto-fix Windows 11 BitBlt"
                info="Automatically applies the Windows 11 windowed-optimization fix so BitBlt capture works reliably."
                checked={s.auto_fix_win11_bitblt}
                onToggle={() =>
                  patch({ auto_fix_win11_bitblt: !s.auto_fix_win11_bitblt })
                }
              />
              <InputRow
                title="Game executable path"
                info="Full path to GenshinImpact.exe used when launching the game."
                mono
                value={s.install_path}
                onChange={(v) => patch({ install_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* March7thAssistant (Honkai: Star Rail) */}
      {gameId === "StarRail" && (() => {
        const s = draft as March7thSettings;
        const patch = (p: Partial<March7thSettings>) => setDraft({ ...s, ...p });
        const stageOptions = HSR_STAGES_BY_TYPE[s.instance_type] ?? [];

        return (
          <div className="space-y-4">
            <SectionCard title="Trailblaze Power & domains" accent={meta.accent}>
              <ToggleRow
                title="Spend Trailblaze Power"
                info="Master switch for automated farming. When off, March7th skips all stamina-spending domains during daily runs."
                checked={s.power_enable}
                onToggle={() => patch({ power_enable: !s.power_enable })}
              />
              <SelectRow
                title="Farming category"
                info="Choose the type of stamina activity to run with your daily Trailblaze Power."
                value={s.instance_type}
                options={HSR_INSTANCE_TYPES}
                onChange={(v) => {
                  const first = HSR_STAGES_BY_TYPE[v]?.[0]?.value ?? "";
                  patch({ instance_type: v, instance_name: first });
                }}
              />
              {stageOptions.length > 0 && (
                <DomainRow
                  title="Target stage"
                  info="Pick the exact Calyx, Cavern of Corrosion, Stagnant Shadow, or Planar Ornament stage to farm."
                  accent={meta.accent}
                  pickerTitle={`Choose ${
                    HSR_INSTANCE_TYPES.find((t) => t.value === s.instance_type)
                      ?.label ?? "Stage"
                  }`}
                  value={s.instance_name}
                  options={stageOptions}
                  onChange={(v) => patch({ instance_name: v })}
                />
              )}
              <SelectRow
                title="Golden Calyx preferred world"
                info="Which planet's Golden Calyx to teleport to when farming Credits or EXP."
                value={s.calyx_golden_preference}
                options={HSR_CALYX_REGIONS}
                onChange={(v) => patch({ calyx_golden_preference: v })}
              />
              <ToggleRow
                title="Use Reserved Trailblaze Power"
                info="Automatically withdraws overflow Reserved Trailblaze Power when your regular stamina runs out."
                checked={s.use_reserved_trailblaze_power}
                onToggle={() =>
                  patch({
                    use_reserved_trailblaze_power: !s.use_reserved_trailblaze_power,
                  })
                }
              />
              <ToggleRow
                title="Use Fuel items"
                info="Consumes Fuel items from your inventory to keep farming after stamina is empty."
                checked={s.use_fuel}
                onToggle={() => patch({ use_fuel: !s.use_fuel })}
              />
              <ToggleRow
                title="Weekly Echo of War (3×)"
                info="Prioritizes spending stamina on your 3 weekly Echo of War boss runs before normal farming."
                checked={s.echo_of_war_enable}
                onToggle={() =>
                  patch({ echo_of_war_enable: !s.echo_of_war_enable })
                }
              />
              <ToggleRow
                title="Borrow support character"
                info="Selects a friend's support character automatically to clear calyxes and caverns faster."
                checked={s.borrow_enable}
                onToggle={() => patch({ borrow_enable: !s.borrow_enable })}
              />
            </SectionCard>

            <SectionCard title="Daily training & rewards" accent={meta.accent}>
              <ToggleRow
                title="Run daily training tasks"
                info="Completes daily activities to reach 500/500 Daily Training points for 60 Stellar Jades."
                checked={s.daily_enable}
                onToggle={() => patch({ daily_enable: !s.daily_enable })}
              />
              <ToggleRow
                title="Synthesize material for daily task"
                info="Crafts one cheap item in the Omni-Synthesizer whenever that daily objective appears."
                checked={s.daily_material_enable}
                onToggle={() =>
                  patch({ daily_material_enable: !s.daily_material_enable })
                }
              />
              <ToggleRow
                title="Claim rewards (master toggle)"
                info="Master switch controlling whether March7th collects any of the reward categories below."
                checked={s.reward_enable}
                onToggle={() => patch({ reward_enable: !s.reward_enable })}
              />
              <ToggleRow
                title="Assignments"
                info="Collects completed Assignments and immediately re-dispatches them."
                checked={s.reward_dispatch_enable}
                onToggle={() =>
                  patch({ reward_dispatch_enable: !s.reward_dispatch_enable })
                }
              />
              <ToggleRow
                title="Mail rewards"
                info="Opens your mailbox and claims all unread attachments."
                checked={s.reward_mail_enable}
                onToggle={() =>
                  patch({ reward_mail_enable: !s.reward_mail_enable })
                }
              />
              <ToggleRow
                title="Support credit rewards"
                info="Claims Credits earned when friends borrowed your support characters."
                checked={s.reward_assist_enable}
                onToggle={() =>
                  patch({ reward_assist_enable: !s.reward_assist_enable })
                }
              />
              <ToggleRow
                title="Daily Training milestones"
                info="Claims the 500-point Daily Training reward chests automatically."
                checked={s.reward_quest_enable}
                onToggle={() =>
                  patch({ reward_quest_enable: !s.reward_quest_enable })
                }
              />
              <ToggleRow
                title="Nameless Honor (Battle Pass)"
                info="Claims daily/weekly Nameless Honor EXP and unlocked Battle Pass rewards."
                checked={s.reward_srpass_enable}
                onToggle={() =>
                  patch({ reward_srpass_enable: !s.reward_srpass_enable })
                }
              />
              <ToggleRow
                title="Auto-redeem active promo codes"
                info="Checks March7th's active redemption code list and redeems any unclaimed codes for your account."
                checked={s.reward_redemption_code_enable}
                onToggle={() =>
                  patch({
                    reward_redemption_code_enable: !s.reward_redemption_code_enable,
                  })
                }
              />
              <ToggleRow
                title="Daily event check-in"
                info="Claims 7-day / Gift of Odyssey login event passes when active."
                checked={s.activity_dailycheckin_enable}
                onToggle={() =>
                  patch({
                    activity_dailycheckin_enable: !s.activity_dailycheckin_enable,
                  })
                }
              />
            </SectionCard>

            <SectionCard title="Weekly modes & relic cleanup" accent={meta.accent}>
              <ToggleRow
                title="Divergent Universe weekly points"
                info="Automatically runs Divergent Universe once per week until your weekly point cap is maxed out for Stellar Jades and Herta Bonds."
                checked={s.weekly_divergent_enable}
                onToggle={() =>
                  patch({ weekly_divergent_enable: !s.weekly_divergent_enable })
                }
              />
              <ToggleRow
                title="Currency Wars weekly points"
                info="Automates the Currency Wars seasonal mode to farm weekly point milestones automatically."
                checked={s.currencywars_enable}
                onToggle={() =>
                  patch({ currencywars_enable: !s.currencywars_enable })
                }
              />
              <ToggleRow
                title="Memory of Chaos"
                info="Attempts your configured Memory of Chaos endgame floors automatically when a new cycle resets."
                checked={s.forgottenhall_enable}
                onToggle={() =>
                  patch({ forgottenhall_enable: !s.forgottenhall_enable })
                }
              />
              <ToggleRow
                title="Pure Fiction"
                info="Attempts Pure Fiction wave-clear endgame stages automatically on cycle reset."
                checked={s.purefiction_enable}
                onToggle={() =>
                  patch({ purefiction_enable: !s.purefiction_enable })
                }
              />
              <ToggleRow
                title="Apocalyptic Shadow"
                info="Attempts Apocalyptic Shadow boss-rush endgame stages automatically on cycle reset."
                checked={s.apocalyptic_enable}
                onToggle={() =>
                  patch({ apocalyptic_enable: !s.apocalyptic_enable })
                }
              />
              <ToggleRow
                title="Auto-salvage when relic bag is full"
                info="If your relic inventory hits the cap mid-farm, automatically salvages 1–4★ relics so farming can continue."
                checked={s.relic_bag_cleanup_enable}
                onToggle={() =>
                  patch({ relic_bag_cleanup_enable: !s.relic_bag_cleanup_enable })
                }
              />
              <ToggleRow
                title="Weekly 4-star relic salvage"
                info="Once a week, salvages all 4★ and lower relics into Relic EXP materials."
                checked={s.break_down_level_four_relicset}
                onToggle={() =>
                  patch({
                    break_down_level_four_relicset:
                      !s.break_down_level_four_relicset,
                  })
                }
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="After-finish action, overlay, failure handling & paths"
            >
              <SelectRow
                title="Action after run finishes"
                info="Keep set to 'Do nothing' or 'Exit' when using Halcyon's 'Run all dailies' — Halcyon closes Star Rail automatically before moving to ZZZ, whereas Shutdown/Sleep here would power off your PC mid-queue."
                value={s.after_finish}
                options={HSR_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <ToggleRow
                title="In-game live log overlay"
                info="Displays a small floating log window over Star Rail showing what the bot is doing."
                checked={s.log_overlay_enable}
                onToggle={() =>
                  patch({ log_overlay_enable: !s.log_overlay_enable })
                }
              />
              <ToggleRow
                title="Exit immediately on failure"
                info="Closes the bot immediately if an error occurs instead of pausing and waiting for input (recommended for unattended dailies)."
                checked={s.exit_after_failure}
                onToggle={() =>
                  patch({ exit_after_failure: !s.exit_after_failure })
                }
              />
              <ToggleRow
                title="Check for March7th updates"
                info="Checks GitHub for newer March7thAssistant releases when the bot starts."
                checked={s.check_update}
                onToggle={() => patch({ check_update: !s.check_update })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to StarRail.exe used when launching the game."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* OneDragon (Zenless Zone Zero) */}
      {gameId === "ZenlessZoneZero" && (() => {
        const s = draft as OneDragonSettings;
        const patch = (p: Partial<OneDragonSettings>) => setDraft({ ...s, ...p });
        const toggleApp = (appId: string) => {
          patch({
            apps: s.apps.map((a) =>
              a.app_id === appId ? { ...a, enabled: !a.enabled } : a
            ),
          });
        };
        return (
          <div className="space-y-4">
            <SectionCard title="Daily routine modules" accent={meta.accent}>
              {s.apps.map((app) => {
                const info = ZZZ_APP_LABELS[app.app_id] ?? {
                  title: app.app_id.replace(/_/g, " "),
                  info: "OneDragon automated daily module.",
                };
                return (
                  <ToggleRow
                    key={app.app_id}
                    title={info.title}
                    info={info.info}
                    checked={app.enabled}
                    onToggle={() => toggleApp(app.app_id)}
                  />
                );
              })}
            </SectionCard>

            <SectionCard title="Battery & charge plan" accent={meta.accent}>
              <ToggleRow
                title="Loop charge plan"
                info="Repeats your configured OneDragon farming stages until all available Battery Charge is spent."
                checked={s.charge_plan_loop}
                onToggle={() =>
                  patch({ charge_plan_loop: !s.charge_plan_loop })
                }
              />
              <SelectRow
                title="Auto-restore Battery Charge"
                info="Choose whether OneDragon should consume Ether Batteries or overflow Backup Battery when regular charge runs out."
                value={s.restore_charge}
                options={ZZZ_RESTORE_OPTIONS}
                onChange={(v) => patch({ restore_charge: v })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Language, server region & game path"
            >
              <SelectRow
                title="Game language"
                info="Must match the UI text language configured inside Zenless Zone Zero so OCR recognition works."
                value={s.game_language}
                options={[
                  { value: "en", label: "English (en)" },
                  { value: "zh", label: "Chinese (zh)" },
                ]}
                onChange={(v) => patch({ game_language: v })}
              />
              <SelectRow
                title="Server region"
                info="Your Zenless Zone Zero account server region."
                value={s.game_region}
                options={[
                  { value: "asia", label: "Asia" },
                  { value: "europe", label: "Europe" },
                  { value: "america", label: "America" },
                  { value: "cn", label: "China (CN)" },
                ]}
                onChange={(v) => patch({ game_region: v })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to ZenlessZoneZero.exe used when launching the game."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}
    </div>
  );
}
