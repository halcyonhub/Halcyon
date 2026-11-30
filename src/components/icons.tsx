import { forwardRef, type ComponentType, type SVGProps } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowExpand01Icon,
  ArrowLeft02Icon,
  ArrowRight02Icon,
  ArrowShrink02Icon,
  ArrowUpRight01Icon,
  Award01Icon,
  BatteryCharging01Icon,
  BellIcon,
  BellOffIcon,
  BellRingIcon,
  BoxIcon,
  Building01Icon,
  Building02Icon,
  CalendarCheckIcon,
  CalendarClockIcon,
  Camera01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleArrowDown02Icon,
  ClipboardIcon,
  ClipboardPasteIcon,
  Clock01Icon,
  Coins01Icon,
  CompassIcon,
  Copy01Icon,
  CpuIcon,
  CrosshairIcon,
  Delete02Icon,
  Disc3Icon,
  Download01Icon,
  ExternalLinkIcon,
  EyeOffIcon,
  FactoryIcon,
  FileCodeIcon,
  Flag01Icon,
  FlameIcon,
  FlaskConicalIcon,
  FolderOpenIcon,
  FolderSearchIcon,
  GameController02Icon,
  GiftIcon,
  GitBranchIcon,
  GlobeIcon,
  GraduationCapIcon,
  GripVerticalIcon,
  HandIcon,
  HexagonIcon,
  HistoryIcon,
  Image01Icon,
  InboxIcon,
  InformationCircleIcon,
  KeyboardIcon,
  LanguagesIcon,
  Layers01Icon,
  LayoutGridIcon,
  LayoutTemplateIcon,
  Link02Icon,
  LiveStreaming02Icon,
  LoaderCircleIcon,
  LockIcon,
  LogInIcon,
  Mail01Icon,
  MinusIcon,
  MonitorIcon,
  MoonIcon,
  MoreHorizontalIcon,
  Orbit01Icon,
  PackageIcon,
  PaletteIcon,
  PanelLeftCloseIcon,
  PanelLeftIcon,
  PanelLeftOpenIcon,
  PencilEdit01Icon,
  PlayIcon,
  PlusIcon,
  PowerIcon,
  Pulse01Icon,
  Radar01Icon,
  RefreshCwIcon,
  RepeatIcon,
  RocketIcon,
  RotateCcwIcon,
  SaveIcon,
  ScissorsIcon,
  Search01Icon,
  SendIcon,
  Settings01Icon,
  Shield01Icon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
  SlidersVerticalIcon,
  SparklesIcon,
  SquareIcon,
  StarIcon,
  StickyNote01Icon,
  Sun01Icon,
  SwordsIcon,
  Target02Icon,
  TerminalIcon,
  Tick02Icon,
  Timer01Icon,
  TrophyIcon,
  Unlink01Icon,
  Upload01Icon,
  UsersIcon,
  ViewIcon,
  VolumeHighIcon,
  Wifi01Icon,
  WorkflowIcon,
  Wrench01Icon,
  XIcon,
  ZapIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@hugeicons/core-free-icons";

export interface HalcyonIconProps
  extends Omit<SVGProps<SVGSVGElement>, "strokeWidth" | "color"> {
  size?: number | string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
  color?: string;
}

export type IconComponent = ComponentType<HalcyonIconProps>;

const DEFAULT_STROKE_WIDTH = 2;
const STROKE_CLASS_RE = /\bstroke-(?:\[([\d.]+)\]|([012]))\b/;

function resolveStrokeWidth(
  strokeWidth: number | string | undefined,
  className: string | undefined
): number {
  if (strokeWidth !== undefined) {
    const parsed = typeof strokeWidth === "number" ? strokeWidth : Number(strokeWidth);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (className) {
    const match = STROKE_CLASS_RE.exec(className);
    if (match) {
      const parsed = Number(match[1] ?? match[2]);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return DEFAULT_STROKE_WIDTH;
}

function createIcon(icon: IconSvgElement, displayName: string): IconComponent {
  const Icon = forwardRef<SVGSVGElement, HalcyonIconProps>(
    (
      {
        size = 24,
        strokeWidth,
        color = "currentColor",
        className,
        ...rest
      },
      ref
    ) => (
      <HugeiconsIcon
        ref={ref}
        icon={icon}
        size={size}
        strokeWidth={resolveStrokeWidth(strokeWidth, className)}
        color={color}
        className={className}
        {...rest}
      />
    )
  );
  Icon.displayName = displayName;
  return Icon;
}

export const Activity = createIcon(Pulse01Icon, "Activity");
export const AlertCircle = createIcon(AlertCircleIcon, "AlertCircle");
export const AlertTriangle = createIcon(Alert02Icon, "AlertTriangle");
export const ArrowDownCircle = createIcon(CircleArrowDown02Icon, "ArrowDownCircle");
export const ArrowLeft = createIcon(ArrowLeft02Icon, "ArrowLeft");
export const ArrowRight = createIcon(ArrowRight02Icon, "ArrowRight");
export const ArrowUpRight = createIcon(ArrowUpRight01Icon, "ArrowUpRight");
export const Award = createIcon(Award01Icon, "Award");
export const BatteryCharging = createIcon(BatteryCharging01Icon, "BatteryCharging");
export const Bell = createIcon(BellIcon, "Bell");
export const BellOff = createIcon(BellOffIcon, "BellOff");
export const BellRing = createIcon(BellRingIcon, "BellRing");
export const Box = createIcon(BoxIcon, "Box");
export const Building = createIcon(Building01Icon, "Building");
export const Building2 = createIcon(Building02Icon, "Building2");
export const CalendarCheck = createIcon(CalendarCheckIcon, "CalendarCheck");
export const CalendarClock = createIcon(CalendarClockIcon, "CalendarClock");
export const Camera = createIcon(Camera01Icon, "Camera");
export const Check = createIcon(Tick02Icon, "Check");
export const CheckCircle2 = createIcon(CheckmarkCircle02Icon, "CheckCircle2");
export const ChevronDown = createIcon(ChevronDownIcon, "ChevronDown");
export const ChevronLeft = createIcon(ChevronLeftIcon, "ChevronLeft");
export const ChevronRight = createIcon(ChevronRightIcon, "ChevronRight");
export const Clipboard = createIcon(ClipboardIcon, "Clipboard");
export const ClipboardPaste = createIcon(ClipboardPasteIcon, "ClipboardPaste");
export const Clock = createIcon(Clock01Icon, "Clock");
export const Coins = createIcon(Coins01Icon, "Coins");
export const Compass = createIcon(CompassIcon, "Compass");
export const Copy = createIcon(Copy01Icon, "Copy");
export const Cpu = createIcon(CpuIcon, "Cpu");
export const Crosshair = createIcon(CrosshairIcon, "Crosshair");
export const Disc3 = createIcon(Disc3Icon, "Disc3");
export const Download = createIcon(Download01Icon, "Download");
export const ExternalLink = createIcon(ExternalLinkIcon, "ExternalLink");
export const Eye = createIcon(ViewIcon, "Eye");
export const EyeOff = createIcon(EyeOffIcon, "EyeOff");
export const Factory = createIcon(FactoryIcon, "Factory");
export const FileCode2 = createIcon(FileCodeIcon, "FileCode2");
export const Flag = createIcon(Flag01Icon, "Flag");
export const Flame = createIcon(FlameIcon, "Flame");
export const FlaskConical = createIcon(FlaskConicalIcon, "FlaskConical");
export const FolderOpen = createIcon(FolderOpenIcon, "FolderOpen");
export const FolderSearch = createIcon(FolderSearchIcon, "FolderSearch");
export const Gamepad2 = createIcon(GameController02Icon, "Gamepad2");
export const Gift = createIcon(GiftIcon, "Gift");
export const GitBranch = createIcon(GitBranchIcon, "GitBranch");
export const Globe = createIcon(GlobeIcon, "Globe");
export const GraduationCap = createIcon(GraduationCapIcon, "GraduationCap");
export const GripVertical = createIcon(GripVerticalIcon, "GripVertical");
export const Hand = createIcon(HandIcon, "Hand");
export const Hexagon = createIcon(HexagonIcon, "Hexagon");
export const History = createIcon(HistoryIcon, "History");
export const Image = createIcon(Image01Icon, "Image");
export const Inbox = createIcon(InboxIcon, "Inbox");
export const Info = createIcon(InformationCircleIcon, "Info");
export const Keyboard = createIcon(KeyboardIcon, "Keyboard");
export const Languages = createIcon(LanguagesIcon, "Languages");
export const Layers = createIcon(Layers01Icon, "Layers");
export const LayoutGrid = createIcon(LayoutGridIcon, "LayoutGrid");
export const LayoutTemplate = createIcon(LayoutTemplateIcon, "LayoutTemplate");
export const Link2 = createIcon(Link02Icon, "Link2");
export const Loader2 = createIcon(LoaderCircleIcon, "Loader2");
export const Lock = createIcon(LockIcon, "Lock");
export const LogIn = createIcon(LogInIcon, "LogIn");
export const Mail = createIcon(Mail01Icon, "Mail");
export const Maximize2 = createIcon(ArrowExpand01Icon, "Maximize2");
export const Minimize2 = createIcon(ArrowShrink02Icon, "Minimize2");
export const Minus = createIcon(MinusIcon, "Minus");
export const Monitor = createIcon(MonitorIcon, "Monitor");
export const Moon = createIcon(MoonIcon, "Moon");
export const MoreHorizontal = createIcon(MoreHorizontalIcon, "MoreHorizontal");
export const Orbit = createIcon(Orbit01Icon, "Orbit");
export const Package = createIcon(PackageIcon, "Package");
export const Palette = createIcon(PaletteIcon, "Palette");
export const PanelLeft = createIcon(PanelLeftIcon, "PanelLeft");
export const PanelLeftClose = createIcon(PanelLeftCloseIcon, "PanelLeftClose");
export const PanelLeftOpen = createIcon(PanelLeftOpenIcon, "PanelLeftOpen");
export const Pencil = createIcon(PencilEdit01Icon, "Pencil");
export const Play = createIcon(PlayIcon, "Play");
export const Plus = createIcon(PlusIcon, "Plus");
export const Power = createIcon(PowerIcon, "Power");
export const Radar = createIcon(Radar01Icon, "Radar");
export const Radio = createIcon(LiveStreaming02Icon, "Radio");
export const RefreshCw = createIcon(RefreshCwIcon, "RefreshCw");
export const Repeat = createIcon(RepeatIcon, "Repeat");
export const Rocket = createIcon(RocketIcon, "Rocket");
export const RotateCcw = createIcon(RotateCcwIcon, "RotateCcw");
export const Save = createIcon(SaveIcon, "Save");
export const Scissors = createIcon(ScissorsIcon, "Scissors");
export const Search = createIcon(Search01Icon, "Search");
export const Send = createIcon(SendIcon, "Send");
export const Settings = createIcon(Settings01Icon, "Settings");
export const Shield = createIcon(Shield01Icon, "Shield");
export const ShieldAlert = createIcon(ShieldAlertIcon, "ShieldAlert");
export const ShieldCheck = createIcon(ShieldCheckIcon, "ShieldCheck");
export const SkipForward = createIcon(SkipForwardIcon, "SkipForward");
export const Sliders = createIcon(SlidersVerticalIcon, "Sliders");
export const SlidersHorizontal = createIcon(SlidersHorizontalIcon, "SlidersHorizontal");
export const Sparkles = createIcon(SparklesIcon, "Sparkles");
export const Square = createIcon(SquareIcon, "Square");
export const Star = createIcon(StarIcon, "Star");
export const StickyNote = createIcon(StickyNote01Icon, "StickyNote");
export const Sun = createIcon(Sun01Icon, "Sun");
export const Swords = createIcon(SwordsIcon, "Swords");
export const Target = createIcon(Target02Icon, "Target");
export const Terminal = createIcon(TerminalIcon, "Terminal");
export const Timer = createIcon(Timer01Icon, "Timer");
export const Trash2 = createIcon(Delete02Icon, "Trash2");
export const Trophy = createIcon(TrophyIcon, "Trophy");
export const Unlink = createIcon(Unlink01Icon, "Unlink");
export const Upload = createIcon(Upload01Icon, "Upload");
export const Users = createIcon(UsersIcon, "Users");
export const Volume2 = createIcon(VolumeHighIcon, "Volume2");
export const Wifi = createIcon(Wifi01Icon, "Wifi");
export const Workflow = createIcon(WorkflowIcon, "Workflow");
export const Wrench = createIcon(Wrench01Icon, "Wrench");
export const X = createIcon(XIcon, "X");
export const XCircle = createIcon(CancelCircleIcon, "XCircle");
export const Zap = createIcon(ZapIcon, "Zap");
export const ZoomIn = createIcon(ZoomInIcon, "ZoomIn");
export const ZoomOut = createIcon(ZoomOutIcon, "ZoomOut");
